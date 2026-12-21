// Teste da troca de datas entre dois posts (arrastar no Feed). Rode com o servidor local ligado.
//   node florencio-hub/tests/feed-datas.mjs
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const res = await fetch(BASE + '/api' + path, {
      method, headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    return { status: res.status, data: await res.json().catch(() => null) };
  }
}

async function main() {
  const admin = new Client();
  if ((await admin.req('/auth/login', { method: 'POST', body: ADMIN })).status !== 200) throw new Error('Não entrou: o servidor local está ligado?');
  const client = async (n) => (await admin.req('/clients', { method: 'POST', body: { name: `Feed ${n} ${RUN}` } })).data;
  const A = await client('A'), B = await client('B');
  const idOf = (r) => r.id || r.client?.id;
  const post = async (cid, title, publish_at) => { const r = await admin.req('/contents', { method: 'POST', body: { client_id: cid, title, format: 'post', publish_at } }); return idOf(r.data) || r.data.content?.id; };
  const get = async (id) => (await admin.req('/contents/' + id)).data.content;
  const swap = (c, a, b, da, db) => c.req(`/contents/${a}/trocar-data`, { method: 'POST', body: { com: b, data: da, data_com: db } });
  const D1 = '2027-03-01T12:00', D2 = '2027-03-05T18:30';
  const p1 = await post(idOf(A), 'Um', D1), p2 = await post(idOf(A), 'Dois', D2), pb = await post(idOf(B), 'Outro cliente', D2);

  step('Troca');
  const r = await swap(admin, p1, p2, D1, D2);
  ok(r.status === 200, 'dois posts do mesmo cliente trocam', r);
  ok((await get(p1)).publish_at === D2 && (await get(p2)).publish_at === D1, 'cada um ficou com a data e a hora do outro');
  const hist = JSON.stringify((await admin.req('/contents/' + p1)).data);
  ok(/Trocou de data com/.test(hist), 'a troca aparece no histórico do post');

  step('Bloqueios');
  ok((await swap(admin, p1, p2, D1, D2)).status === 409, 'data que já mudou: não troca');
  ok((await swap(admin, p1, pb, D2, D2)).status === 400, 'posts de clientes diferentes: não troca');
  ok((await swap(admin, p1, p1, D2, D2)).status === 400, 'o mesmo post: não troca');
  const semData = await post(idOf(A), 'Sem data', null);
  ok((await swap(admin, p1, semData, D2, null)).status === 400, 'post sem data: não troca');
  const s = await admin.req(`/contents/${p2}/schedule`, { method: 'POST', body: { publish_at: D1, sem_aprovacao: true } });
  const st = (await get(p2)).status;
  ok(st === 'programado', 'preparo: post marcado como programado', { s, st });
  ok((await swap(admin, p1, p2, D2, D1)).status === 409, 'programado fica travado');
  ok((await get(p1)).publish_at === D2 && (await get(p2)).publish_at === D1, 'depois das recusas, as datas seguem iguais');

  step('Acesso');
  ok((await swap(new Client(), p1, p2, D2, D1)).status === 401, 'sem entrar, não troca');
  const u = await admin.req('/users', { method: 'POST', body: { email: `feed-cl-${RUN}@teste.local`, name: 'Cliente Feed', role: 'cliente', client_id: idOf(A) } });
  const cl = new Client();
  await cl.req('/auth/token', { method: 'POST', body: { token: new URL(u.data.link).searchParams.get('token'), password: 'senha-cliente-teste-1' } });
  ok((await swap(cl, p1, p2, D2, D1)).status === 403, 'cliente não troca datas');
}

main().then(() => {
  console.log(`\nResultado: ${pass} ok, ${failCount} falha(s).`);
  process.exit(failCount ? 1 : 0);
}).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
