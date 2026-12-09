// Teste de ponta a ponta de Planos e programação (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/planos.mjs
// Variáveis opcionais: HUB_URL, ADMIN_EMAIL, ADMIN_PASSWORD, PLANO_HTML=C:\caminho\plano.html
import { readFileSync, existsSync } from 'node:fs';

const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);
const HTML = process.env.PLANO_HTML && existsSync(process.env.PLANO_HTML)
  ? readFileSync(process.env.PLANO_HTML)
  : Buffer.from(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Plano teste &amp; ação</title></head><body>
<div id="out"></div><script>var v=localStorage.getItem('k');document.getElementById('out').textContent=v||'vazio';</script></body></html>`);

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body, raw, headers = {} } = {}) {
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, res };
  }
}

async function clientUser(admin, clientId, label) {
  const email = `${label}-${RUN}@teste.local`;
  const r = await admin.req('/users', { method: 'POST', body: { email, name: `Cliente ${label}`, role: 'cliente', client_id: clientId } });
  const token = new URL(r.data.link).searchParams.get('token');
  const c = new Client();
  await c.req('/auth/token', { method: 'POST', body: { token, password: 'senha-cliente-teste-1' } });
  return c;
}

async function main() {
  const admin = new Client();
  step('Login e clientes');
  ok((await admin.req('/auth/login', { method: 'POST', body: ADMIN })).status === 200, 'administradora entra');
  const ca = (await admin.req('/clients', { method: 'POST', body: { name: `Plano A ${RUN}` } })).data.id;
  const cb = (await admin.req('/clients', { method: 'POST', body: { name: `Plano B ${RUN}` } })).data.id;
  const userA = await clientUser(admin, ca, 'a');
  const userB = await clientUser(admin, cb, 'b');

  step('Enviar plano');
  ok((await userA.req(`/clients/${ca}/plans`, { method: 'POST', raw: HTML, headers: { 'content-type': 'text/html' } })).status === 403, 'cliente não envia plano');
  ok((await admin.req(`/clients/${ca}/plans`, { method: 'POST', raw: Buffer.from('oi'), headers: { 'content-type': 'text/html' } })).status === 400, 'recusa arquivo que não é HTML');
  const up = await admin.req(`/clients/${ca}/plans`, { method: 'POST', raw: HTML, headers: { 'content-type': 'text/html', 'x-filename': encodeURIComponent('plano teste.html'), 'x-period': encodeURIComponent('10 a 22/12/2026') } });
  ok(up.status === 200 && up.data.id, 'plano enviado', up.data);
  const id = up.data.id;
  const meta = (await admin.req(`/plans/${id}`)).data.plan;
  ok(meta.title && meta.period === '10 a 22/12/2026' && meta.visible_client, 'título do arquivo, período e visível', meta);

  step('Acesso');
  ok((await userA.req('/plans')).data.plans.some((p) => p.id === id), 'cliente A vê o plano na lista');
  ok(!(await userB.req('/plans')).data.plans.some((p) => p.id === id), 'cliente B não vê');
  ok((await userB.req(`/plans/${id}`)).status === 404, 'cliente B não abre os dados');
  ok((await userB.req(`/plans/${id}/ver`)).status === 404, 'cliente B não abre a página');
  ok((await userB.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'k', value: '1' } })).status === 404, 'cliente B não altera');
  ok((await new Client().req(`/plans/${id}/ver`)).status === 401, 'sem login não abre');
  ok((await userA.req(`/plans?client=${cb}`)).data.plans.every((p) => p.client_id === ca), 'cliente não lista outro cliente pelo filtro');
  ok((await admin.req(`/plans?client=${ca}`)).data.plans.length === 1, 'equipe lista os planos do cliente');

  step('Página isolada');
  const ver = await userA.req(`/plans/${id}/ver`);
  const csp = ver.res.headers.get('content-security-policy') || '';
  ok(ver.status === 200 && csp.includes('sandbox allow-scripts') && !csp.includes('allow-same-origin') && csp.includes("frame-ancestors 'self'"), 'página em sandbox, só dentro do Hub', csp);
  ok(ver.data.includes("defineProperty(window,'localStorage'") && ver.data.indexOf('localStorage') < ver.data.indexOf('</head>'), 'armazenamento compartilhado injetado no início');

  step('Acompanhamento compartilhado');
  const st = await userA.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'catanho-operacao-2026', value: '{"done":[0,2],"values":[3,1,0,0,0,0]}' } });
  ok(st.status === 200 && st.data.state_updated_by === 'Cliente a', 'cliente marca ação', st.data);
  const ver2 = await admin.req(`/plans/${id}/ver`);
  ok(ver2.data.includes('{\\"done\\":[0,2],\\"values\\":[3,1,0,0,0,0]}'), 'equipe vê o que o cliente marcou');
  ok((await admin.req(`/plans/${id}`)).data.plan.state_updated_by === 'Cliente a', 'mostra quem atualizou');
  ok((await userA.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'x"]; DROP', value: '1' } })).status === 400, 'recusa chave inválida');
  ok((await userA.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'grande', value: 'x'.repeat(210000) } })).status === 413, 'recusa dados grandes');
  ok((await userA.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'remove', key: 'catanho-operacao-2026' } })).status === 200, 'remove item');
  ok(!(await admin.req(`/plans/${id}/ver`)).data.includes('"catanho-operacao-2026":'), 'item removido some');
  const xss = await userA.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'k', value: '</script><script>alert(1)</script>' } });
  ok(xss.status === 200 && !(await admin.req(`/plans/${id}/ver`)).data.includes('</script><script>alert(1)'), 'texto salvo não quebra a página');

  step('Configuração (só administradora)');
  ok((await userA.req(`/plans/${id}`, { method: 'PATCH', body: { title: 'x' } })).status === 403, 'cliente não edita');
  ok((await admin.req(`/plans/${id}`, { method: 'PATCH', body: { visible_client: false } })).status === 200, 'oculta do cliente');
  ok((await userA.req(`/plans/${id}`)).status === 404 && !(await userA.req('/plans')).data.plans.length, 'cliente deixa de ver');
  await admin.req(`/plans/${id}`, { method: 'PATCH', body: { visible_client: true } });
  const rep = await admin.req(`/plans/${id}/arquivo`, { method: 'PUT', raw: Buffer.from(String(HTML).replace('</body>', '<p>v2</p></body>')), headers: { 'content-type': 'text/html', 'x-filename': 'v2.html' } });
  ok(rep.status === 200 && (await admin.req(`/plans/${id}/ver`)).data.includes('<p>v2</p>'), 'troca o arquivo mantendo o plano');
  ok((await admin.req(`/plans/${id}/ver`)).data.includes('alert(1)'), 'acompanhamento mantido após trocar o arquivo');
  await admin.req(`/plans/${id}`, { method: 'PATCH', body: { reset_state: true } });
  ok((await admin.req(`/plans/${id}/ver`)).data.includes('var S={}'), 'zerar acompanhamento');
  await admin.req(`/plans/${id}`, { method: 'PATCH', body: { archived: true } });
  ok((await userA.req(`/plans/${id}`)).status === 404, 'arquivado some para o cliente');
  ok((await admin.req(`/plans/${id}/estado`, { method: 'PUT', body: { op: 'set', key: 'k', value: '1' } })).status === 409, 'arquivado não aceita marcações');

  console.log(`\n${pass} ok, ${failCount} com falha`);
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
