// Teste dos Colaboradores IA: acesso, memória por cliente, situação, versões e criação no Hub.
//   node florencio-hub/tests/colaboradores.mjs        (com o servidor local ligado; não gasta IA)
//   node florencio-hub/tests/colaboradores.mjs --ia   (faz também um pedido e um ajuste de verdade à IA)
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBanned } from '../server/memoria.js';
import { honest } from '../server/colaboradores.js';
import { AGENTS } from '../server/colaboradores-def.js';
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');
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
    const m = (res.headers.get('set-cookie') || '').match(/fh_sessao=([^;]*)/);
    if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : '';
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  post(path, body = {}) { return this.req(path, { method: 'POST', body }); }
}
const q = (s) => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
// Coloca entregas prontas no banco local, para testar tudo sem gastar a cota de IA.
function seed(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'colab-'));
  try {
    writeFileSync(join(dir, 'seed.sql'), sql);
    execSync(`npx wrangler d1 execute florencio-hub --local --file "${join(dir, 'seed.sql')}"`, { cwd: ROOT, stdio: 'pipe' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function main() {
  step('Profissionais e palavras proibidas');
  ok(AGENTS.length === 11 && new Set(AGENTS.map((a) => a.slug)).size === 11, 'os 11 profissionais existem, sem repetir');
  ok(AGENTS.every((a) => a.nome && a.cargo && a.descricao && a.prompt && a.faz.length && a.sugestoes.length), 'todos têm função, o que fazem e sugestões');
  ok(findBanned('A casa dos seus SONHOS', ['sonho']).length === 1 && findBanned('Realização', ['realizacao']).length === 1, 'acha plural, maiúscula e sem acento');
  ok(!findBanned('um iate novo', ['ia']).length && findBanned('feito com IA.', ['ia']).length === 1, 'palavra curta só vale inteira');
  ok(honest('Enviei a mensagem e agendei o post.') === 'Preparei a mensagem e preparei o post.' && honest('Reenviei') === 'Reenviei', 'nunca diz que enviou ou publicou algo que só escreveu');
  ok(!findBanned('acordo medonho', ['sonho']).length, 'não pega no meio de outra palavra');

  const admin = new Client();
  const login = await admin.post('/auth/login', ADMIN);
  if (login.status !== 200) { console.log('  Servidor local desligado: não dá para testar o resto.'); failCount++; return; }
  const [a, b] = [(await admin.post('/clients', { name: `Colab A ${RUN}` })).data.id, (await admin.post('/clients', { name: `Colab B ${RUN}` })).data.id];

  step('Acesso: só administradoras');
  const u = await admin.post('/users', { email: `colab-eq-${RUN}@teste.local`, name: 'Equipe Colab', role: 'equipe' });
  const eq = new Client();
  await eq.post('/auth/token', { token: new URL(u.data.link).searchParams.get('token'), password: 'senha-equipe-teste-1' });
  const anon = new Client();
  for (const [m, p] of [['GET', '/colaboradores'], ['GET', '/colaboradores/social'], ['GET', '/colaboradores/entregas'], ['GET', `/memorias?cliente=${a}`], ['POST', '/colaboradores/social/pedidos'], ['POST', '/memorias']]) {
    const [r1, r2] = [await anon.req(p, { method: m, ...(m === 'POST' ? { body: {} } : {}) }), await eq.req(p, { method: m, ...(m === 'POST' ? { body: {} } : {}) })];
    ok(r1.status === 401 && r2.status === 403, `${m} ${p.split('?')[0]}: fechado para quem não é da direção`, [r1.status, r2.status]);
  }

  step('Memória do cliente');
  const mem = (await admin.post('/memorias', { client_id: a, category: 'operacional', text: `Só grava depois das 18h ${RUN}` })).data;
  await admin.post('/memorias', { client_id: a, category: 'proibida', text: 'barato, promoção' });
  const again = (await admin.post('/memorias', { client_id: a, category: 'operacional', text: `Só grava depois das 18h ${RUN}` })).data;
  ok(mem.id && again.id === mem.id, 'a mesma informação não entra duas vezes');
  let ma = (await admin.req(`/memorias?cliente=${a}`)).data;
  ok(ma.memories.length === 2 && ma.memories.every((m) => m.created_at && m.source && m.user_name), 'cada fato mostra origem, autoria e data', ma);
  ok((await admin.req(`/memorias?cliente=${b}`)).data.memories.length === 0, 'a memória de um cliente não aparece no outro');
  ok((await admin.post('/memorias', { client_id: 'nao-existe', text: 'x' })).status === 400, 'memória sem cliente é recusada');
  ok((await admin.post('/memorias', { client_id: a, text: 'x'.repeat(601) })).status === 400, 'texto longo demais é recusado, sem cortar');
  await admin.req(`/memorias/${mem.id}`, { method: 'PATCH', body: { text: 'Só grava aos sábados', category: 'operacional' } });
  ok((await admin.req(`/memorias?cliente=${a}`)).data.memories.some((m) => m.text === 'Só grava aos sábados'), 'editar troca o texto');
  ok((await admin.req(`/memorias/${mem.id}`, { method: 'DELETE' })).status === 200 && (await admin.req(`/memorias?cliente=${a}`)).data.memories.length === 1, 'excluir tira da memória');

  step('Configuração');
  const before = (await admin.req('/colaboradores/editor')).data.agent;
  const put = (body) => admin.req('/colaboradores/editor', { method: 'PUT', body });
  await put({ nome: 'Edi', instrucoes: 'Cortes rápidos.', autonomia: 1, modelo: 'economico', active: true });
  let ed = (await admin.req('/colaboradores/editor')).data.agent;
  ok(ed.nome === 'Edi' && ed.instrucoes === 'Cortes rápidos.' && ed.autonomia === 1, 'nome, instruções e autonomia ficam salvos', ed);
  ok((await admin.post('/colaboradores/editor/pedidos', { client_id: a, text: 'Oi', mode: 'trabalho' })).status === 400, 'nível Consultivo não gera entrega');
  await put({ autonomia: 4, active: false });
  ed = (await admin.req('/colaboradores/editor')).data.agent;
  ok(ed.autonomia === 2, 'autonomia acima do nível liberado não é aceita', ed.autonomia);
  ok((await admin.post('/colaboradores/editor/pedidos', { client_id: a, text: 'Oi' })).status === 400, 'profissional pausado não trabalha');
  ok((await admin.req('/colaboradores')).data.agents.find((x) => x.slug === 'editor').status === 'pausado', 'a central mostra Pausado');
  await put({ nome: before.nome === before.padrao ? '' : before.nome, instrucoes: before.instrucoes, autonomia: before.autonomia, modelo: before.modelo, active: before.active });
  ok((await admin.req('/colaboradores/inventado')).status === 404, 'profissional que não existe dá 404');
  ok((await admin.post('/colaboradores/social/pedidos', { client_id: a, text: '  ' })).status === 400, 'pedido vazio é recusado');
  ok((await admin.post('/colaboradores/social/pedidos', { client_id: 'nao-existe', text: 'Oi' })).status === 400, 'cliente que não existe é recusado');

  step('Situação, versões e isolamento das entregas');
  const uid = login.data.user?.id || (await admin.req('/users')).data.users?.find((x) => x.email === ADMIN.email)?.id || 'teste';
  const now = Date.now();
  const iso = (ms) => new Date(now + ms).toISOString();
  const day = new Date(now + 5 * 864e5).toISOString().slice(0, 10);
  const run = (id, agent, client, status, at) => `INSERT INTO ai_runs (id, agent, client_id, user_id, mode, request, status, answer, created_at, finished_at) VALUES (${[id, agent, client, uid, 'trabalho', `Pedido ${id}`, status, status === 'concluido' ? 'Pronto.' : '', iso(at), status === 'trabalhando' ? null : iso(at)].map(q).join(', ')});`;
  const del = (id, runId, root, version, agent, client, status, actions) => `INSERT INTO ai_deliveries (id, run_id, root_id, version, agent, client_id, title, body, actions, status, created_at) VALUES (${q(id)}, ${q(runId)}, ${q(root)}, ${version}, ${q(agent)}, ${q(client)}, ${q(`Entrega ${id}`)}, 'Texto da entrega', ${q(JSON.stringify(actions))}, ${q(status)}, ${q(iso(version))});`;
  const acts = [{ tipo: 'post', titulo: `Post ${RUN}`, cliente_id: a, data: day, hora: '10:00', formato: 'reel', roteiro: 'Cena 1', legenda: 'Oi' }, { tipo: 'tarefa', titulo: `Tarefa ${RUN}`, cliente_id: a, data: day, hora: null }, { tipo: 'tarefa', titulo: `Depois ${RUN}`, cliente_id: a, data: day, hora: null }];
  const id = (s) => `${s}-${RUN}`;
  seed([
    run(id('r1'), 'social', a, 'concluido', -3000), del(id('d1'), id('r1'), id('d1'), 1, 'social', a, 'ajuste', []),
    run(id('r2'), 'social', a, 'concluido', -2000), del(id('d2'), id('r2'), id('d1'), 2, 'social', a, 'revisao', acts),
    run(id('r3'), 'designer', b, 'concluido', -1000), del(id('d3'), id('r3'), id('d3'), 1, 'designer', b, 'revisao', []),
    run(id('r4'), 'criativo', a, 'trabalhando', 0),
    run(id('r5'), 'trafego', a, 'trabalhando', -10 * 60e3),
  ].join('\n'));
  const all = (await admin.req('/colaboradores')).data;
  const st = (s) => all.agents.find((x) => x.slug === s);
  ok(st('criativo').status === 'trabalhando' && st('criativo').working_client.includes(`Colab A ${RUN}`), 'mostra em qual cliente está trabalhando', st('criativo'));
  ok(st('trafego').status === 'erro', 'pedido interrompido vira erro, não fica "trabalhando" para sempre', st('trafego'));
  ok(st('social').status === 'revisao' && st('social').pending >= 1, 'entrega pronta fica como aguardando aprovação', st('social'));
  ok((await admin.post('/colaboradores/criativo/pedidos', { client_id: a, text: 'Outro' })).status === 409, 'não aceita dois pedidos ao mesmo tempo para o mesmo cliente');
  const la = (await admin.req(`/colaboradores/entregas?cliente=${a}`)).data.deliveries;
  ok(la.length === 1 && la[0].version === 2 && la[0].older.length === 1, 'a lista traz a versão nova, com a antiga guardada dentro', la.map((d) => d.id));
  ok(la.every((d) => d.client_id === a), 'entregas de um cliente não aparecem no outro');
  ok((await admin.req(`/colaboradores/social?cliente=${b}`)).data.runs.length === 0, 'a conversa é separada por cliente');

  step('Aprovar, reprovar e criar no Hub');
  const act = (d, what, body) => admin.post(`/colaboradores/entregas/${id(d)}/${what}`, body);
  ok((await act('d1', 'aprovar')).status === 409, 'versão antiga não pode ser aprovada');
  ok((await act('d2', 'criar', { acoes: [] })).status === 400, 'sem nada marcado, não cria');
  const created = await act('d2', 'criar', { acoes: [{ ...acts[0], cliente_id: b }, acts[1]], restantes: [acts[2]] });
  ok(created.data.ok === 2, 'cria o post e a tarefa marcados', created.data);
  const post = (await admin.req(`/contents/${created.data.created.find((c) => c.tipo === 'post').id}`)).data;
  const content = post.content || post;
  ok(content.client_id === a, 'o post entra no cliente da entrega, mesmo se a tela mandar outro', content.client_id);
  ok(content.status === 'ideia', 'o post entra como Ideia, sem publicar nada', content.status);
  let d2 = (await admin.req(`/colaboradores/entregas?cliente=${a}`)).data.deliveries[0];
  ok(d2.status === 'aprovado' && d2.created.length === 2 && d2.actions.length === 1, 'guarda o que criou e mantém o que ficou desmarcado', d2);
  await act('d2', 'tarefa', { titulo: 'Conferir', data: day });
  d2 = (await admin.req(`/colaboradores/entregas?cliente=${a}`)).data.deliveries[0];
  ok(d2.created.length === 3 && d2.created[2].titulo === 'Conferir', '"Virar tarefa" cria na Agenda', d2.created);
  ok((await act('d2', 'tarefa', { titulo: 'x', data: '31/12/2026' })).status === 400, 'data inválida é recusada');
  await act('d3', 'reprovar', { motivo: `Muito escuro ${RUN}`, lembrar: true });
  const d3 = (await admin.req(`/colaboradores/entregas?cliente=${b}`)).data.deliveries[0];
  const mb = (await admin.req(`/memorias?cliente=${b}`)).data.memories;
  ok(d3.status === 'reprovado' && d3.feedback.startsWith('Muito escuro'), 'reprovar guarda o motivo');
  ok(mb.length === 1 && mb[0].source === 'correcao' && mb[0].agent === 'designer', '"Lembrar disto" vira memória, com a origem', mb);
  ok((await act('d3', 'encaminhar', { para: 'designer' })).status === 400, 'não encaminha para si mesmo');
  ok((await eq.post(`/colaboradores/entregas/${id('d3')}/aprovar`)).status === 403, 'equipe não aprova entrega');

  if (process.argv.includes('--ia')) {
    step('Pedido e ajuste de verdade (usa a cota de IA)');
    const r = (await admin.post('/colaboradores/copywriter/pedidos', { client_id: a, mode: 'trabalho', text: 'Escreva 3 ganchos curtos para um reel sobre organização da casa.' })).data;
    ok(r.status === 'concluido', 'o pedido termina', r);
    const get = async () => (await admin.req(`/colaboradores/entregas?colaborador=copywriter&cliente=${a}`)).data.deliveries;
    const [v1] = await get();
    ok(v1?.body.length > 20 && v1.status === 'revisao', 'a entrega fica esperando aprovação', v1);
    const j = (await admin.post(`/colaboradores/entregas/${v1.id}/ajustar`, { pedido: 'Mais curtos, com até 6 palavras.', lembrar: true })).data;
    const after = await get();
    ok(j.status === 'concluido' && after.length === 1 && after[0].version === 2 && after[0].older.length === 1, 'o ajuste gera a versão 2 e guarda a 1', after.map((d) => d.version));
    ok((await admin.req('/colaboradores/copywriter?cliente=' + a)).data.usage.tokens > 0, 'o uso da IA é contado');
  }
  // Os clientes de teste saem da lista.
  for (const c of [a, b]) await admin.req(`/clients/${c}`, { method: 'PATCH', body: { active: false } });
}

main().then(() => {
  console.log(`\nResultado: ${pass} ok, ${failCount} falha(s).`);
  process.exit(failCount ? 1 : 0);
}).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
