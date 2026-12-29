// Teste da conta paga de IA (Claude ou ChatGPT) com servidores falsos: não usa chave de verdade nem gasta nada.
//   node florencio-hub/tests/ia-conta.mjs   (a parte de acesso precisa do servidor local ligado)
import { createServer } from 'node:http';
import { askAI, aiAccessRoutes } from '../server/ia.js';
const BASE = (process.env.HUB_URL || 'http://127.0.0.1:8787') + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Rode só no servidor local.'); process.exit(1); }
const RUN = Date.now().toString(36);
let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

// Banco falso: guarda uma linha de ai_access e entende só os comandos que ia.js usa.
function fakeDB(row) {
  const run = (sql, a) => {
    if (sql.startsWith('SELECT')) return row && (sql.includes('JOIN') || row.user_id === a[0]) ? { ...row } : null;
    if (sql.includes('last_error = ?')) Object.assign(row, { last_error: a[0], last_error_at: a[1] });
    else if (sql.includes('SET usd')) Object.assign(row, { usd: row.month === a[0] ? row.usd + a[1] : a[1], month: a[0], last_error: null });
    return { meta: { changes: 1 } };
  };
  return { row, prepare: (sql) => { const st = (a) => ({ bind: (...b) => st(b), first: async () => run(sql, a), run: async () => run(sql, a) }); return st([]); } };
}
let reply; const seen = [];
const server = createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
    seen.push({ url: req.url, headers: req.headers, body: JSON.parse(raw || '{}') });
    const r = reply(req.url); res.writeHead(r.status || 200, { 'content-type': r.sse ? 'text/event-stream' : 'application/json' }); res.end(r.body);
  });
});
const sse = (text, stop = 'end_turn') => ({ sse: true, body: [
  ['message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } }],
  ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
  ['content_block_delta', { index: 0, delta: { type: 'text_delta', text } }],
  ['content_block_stop', { index: 0 }],
  ['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } }],
  ['message_stop', {}],
].map(([t, d]) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`).join('') });
const SCHEMA = { type: 'object', properties: { resposta: { type: 'string' }, itens: { type: 'array', items: { type: 'object', properties: { t: { type: ['string', 'null'] } }, required: ['t'] } } }, required: ['resposta'] };
const MSGS = [{ role: 'system', content: 'Regras' }, { role: 'user', content: 'Oi' }];

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}`;
  let free = 0;
  const AI = { run: async () => { free++; return { response: { resposta: 'gratis' }, usage: { total_tokens: 7 } }; } };
  const make = (row, extra = {}) => ({ AI, DB: fakeDB(row), AI_USER: 'thanize', ANTHROPIC_API_KEY: 'chave-falsa', OPENAI_API_KEY: 'chave-falsa', ANTHROPIC_BASE_URL: at, OPENAI_BASE_URL: at + '/v1', TIMEZONE: 'America/Sao_Paulo', ...extra });
  const row = (p) => ({ user_id: 'thanize', provider: 'claude', model: 'claude-opus-5-6', limit_usd: 20, month: '', usd: 0, last_error: null, ...p });
  const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date()).slice(0, 7);

  step('Claude na conta da dona');
  reply = () => sse('{"resposta":"do claude"}');
  let env = make(row()), meta = {};
  let out = await askAI(env, MSGS, SCHEMA, undefined, meta);
  const b = seen.at(-1)?.body;
  ok(out.resposta === 'do claude' && meta.ia === 'Claude Opus 5.6' && free === 0, 'o pedido da dona vai para o Claude', { out, meta });
  ok(b.model === 'claude-opus-5-6' && b.system === 'Regras' && b.messages.length === 1 && b.output_config.format.type === 'json_schema' && b.output_config.format.schema.additionalProperties === false, 'o pedido segue o formato oficial', b);
  ok(meta.tokens === 1500 && Math.abs(env.DB.row.usd - 0.014) < 1e-9 && env.DB.row.month === month, 'o gasto estimado soma no mês', env.DB.row);

  step('ChatGPT na conta da dona');
  reply = () => ({ body: JSON.stringify({ choices: [{ message: { content: '{"resposta":"do gpt"}' } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } }) });
  env = make(row({ provider: 'openai', model: 'gpt-6.2-sol' })); meta = {};
  out = await askAI(env, MSGS, SCHEMA, undefined, meta);
  ok(out.resposta === 'do gpt' && meta.ia === 'GPT-6.2 Sol' && seen.at(-1).url === '/v1/chat/completions' && Math.abs(env.DB.row.usd - 0.007) < 1e-9, 'o pedido vai para o ChatGPT', { out, meta });

  step('Quem usa a gratuita');
  const calls = seen.length;
  for (const [msg, e] of [['outra administradora', make(row(), { AI_USER: 'will' })], ['rotina automática, sem login', make(row(), { AI_USER: undefined })], ['ligação sem chave no servidor', make(row(), { ANTHROPIC_API_KEY: '' })], ['dona que escolheu a gratuita', make(row({ provider: 'gratis' }))]]) {
    meta = {}; out = await askAI(e, MSGS, SCHEMA, undefined, meta);
    ok(out.resposta === 'gratis' && meta.ia === 'IA gratuita' && !meta.aviso, msg);
  }
  meta = {}; out = await askAI(make(row({ month, usd: 20 })), MSGS, SCHEMA, undefined, meta);
  ok(out.resposta === 'gratis' && /limite do mês/.test(meta.aviso), 'limite do mês atingido volta para a gratuita e avisa', meta);
  out = await askAI(make(row({ month: '2020-01', usd: 99 })), MSGS, SCHEMA, undefined, {}).catch((e) => e);
  ok(seen.length > calls, 'mês novo zera o limite');
  ok(seen.length === calls + 1 || seen.length === calls + 2, 'nenhum pedido dos outros chegou à conta paga', seen.length - calls);

  step('Quando a conta paga falha');
  const cases = [['sem crédito', 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, /sem crédito/], ['chave errada', 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, /não foi aceita/]];
  for (const [msg, status, body, want] of cases) {
    reply = () => ({ status, body: JSON.stringify(body) });
    env = make(row()); meta = {}; out = await askAI(env, MSGS, SCHEMA, undefined, meta);
    ok(out.resposta === 'gratis' && want.test(meta.aviso) && want.test(env.DB.row.last_error) && !env.DB.row.usd, `${msg}: usa a gratuita e diz o motivo`, meta);
  }
  reply = () => sse('{"resposta":"cort', 'max_tokens');
  env = make(row()); meta = {}; out = await askAI(env, MSGS, SCHEMA, undefined, meta);
  ok(out.resposta === 'gratis' && meta.aviso, 'resposta cortada não é aproveitada pela metade', meta);

  step('IA gratuita da equipe');
  const G = '@cf/google/gemma-4-26b-a4b-it';
  const flaky = (bad) => { const st = { chat: 0, spare: 0 }; return { st, AI: { run: async (m) => { if (m === G) { if (++st.chat <= bad) throw new Error('falhou'); return { choices: [{ message: { content: '{"resposta":"boa"}' } }], usage: { total_tokens: 9 } }; } st.spare++; return { response: { resposta: 'reserva' } }; } } }; };
  let f = flaky(1); meta = {}; out = await askAI(make(null, { AI: f.AI }), MSGS, SCHEMA, G, meta);
  ok(out.resposta === 'boa' && f.st.chat === 2 && !f.st.spare && meta.tokens === 9, 'uma falha: tenta a mesma IA de novo');
  f = flaky(9); out = await askAI(make(null, { AI: f.AI }), MSGS, SCHEMA, G, {});
  ok(out.resposta === 'reserva' && f.st.chat === 2, 'duas falhas em um pedido seu: usa a de reserva');
  f = flaky(9); out = await askAI(make(null, { AI: f.AI }), MSGS, SCHEMA, G, { exigente: true }).catch((e) => e);
  ok(out.status === 502 && !f.st.spare, 'na rotina, espera e tenta mais tarde em vez de trazer texto fraco');
  f = { run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } }; out = await askAI(make(null, { AI: f }), MSGS, SCHEMA, G, {}).catch((e) => e);
  ok(out.status === 429 && /21h/.test(out.message), 'cota acabou: diz quando volta', out?.message);

  step('A tela nunca mostra a chave');
  const res = await aiAccessRoutes({ path: '/ia-conta', method: 'GET', env: make(row()), user: { id: 'thanize', role: 'admin' } });
  const text = await res.text();
  ok(!text.includes('chave-falsa') && JSON.parse(text).providers.every((p) => p.pronta === true), 'só diz se a chave está cadastrada');
  const other = await (await aiAccessRoutes({ path: '/ia-conta', method: 'GET', env: make(row()), user: { id: 'will', role: 'admin' } })).json();
  ok(JSON.stringify(other) === '{"mine":false}', 'outra administradora não vê nada da ligação', other);
  for (const [path, method] of [['/ia-conta', 'PUT'], ['/ia-conta/testar', 'POST']]) {
    const s = await aiAccessRoutes({ path, method, env: make(row()), user: { id: 'will', role: 'admin' }, request: new Request('http://x', { method: 'POST', body: '{}' }) }).then(() => 200, (e) => e.status);
    ok(s === 403, `outra administradora não usa nem muda (${method})`, s);
  }

  step('No servidor local: acesso e conector');
  let cookie = '';
  const req = async (path, method = 'GET', body, ck = cookie) => {
    const r = await fetch(BASE + '/api' + path, { method, headers: { 'x-fh': '1', 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const login = await req('/auth/login', 'POST', { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' }).catch(() => ({}));
  if (login.status !== 200) { ok(false, 'servidor local desligado: não deu para testar o acesso'); return; }
  cookie = login.cookie;
  ok((await req('/ia-conta', 'GET', undefined, '')).status === 401, 'sem entrar, fechado');
  const u = await req('/users', 'POST', { email: `ia-eq-${RUN}@teste.local`, name: 'Equipe IA', role: 'equipe' });
  const eq = (await req('/auth/token', 'POST', { token: new URL(u.data.link).searchParams.get('token'), password: 'senha-equipe-teste-1' }, '')).cookie;
  ok((await req('/ia-conta', 'GET', undefined, eq)).status === 403, 'equipe não vê a ligação');
  ok((await req('/ia-conta', 'PUT', { provider: 'gratis', limit_usd: -1 })).status === 400, 'limite inválido é recusado');
  ok((await req('/ia-conta', 'PUT', { provider: 'claude', model: 'inventado', limit_usd: 15 })).status === 200, 'a administradora salva a escolha');
  const saved = (await req('/ia-conta')).data;
  ok(saved.provider === 'claude' && saved.model === 'claude-opus-5-6' && saved.limit_usd === 15, 'modelo desconhecido vira o recomendado', saved);
  await req('/ia-conta', 'PUT', { provider: 'gratis', limit_usd: 20 });

  const client = (await req('/clients', 'POST', { name: `Conector ${RUN}` })).data.id;
  await req('/memorias', 'POST', { client_id: client, category: 'proibida', text: 'barato' });
  const key = async (scope, ck) => (await req('/tokens', 'POST', { name: `teste ${RUN}`, scope }, ck)).data;
  const mcp = async (token, method, params) => (await (await fetch(BASE + '/mcp', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json());
  const [kw, kr, ke] = [await key('tarefas'), await key('leitura'), await key('tarefas', eq)];
  const names = async (t) => (await mcp(t, 'tools/list', {})).result.tools.map((t2) => t2.name);
  const [nw, nr, ne] = [await names(kw.token), await names(kr.token), await names(ke.token)];
  ok(nw.includes('enviar_entrega') && nw.includes('conhecimento_do_cliente') && !nr.includes('enviar_entrega') && !ne.includes('enviar_entrega') && !ne.includes('conhecimento_do_cliente'), 'as ferramentas novas só aparecem para a administradora com permissão');
  ok((await mcp(ke.token, 'tools/call', { name: 'conhecimento_do_cliente', arguments: { cliente: client } })).error, 'equipe não consegue chamar direto');
  const know = (await mcp(kr.token, 'tools/call', { name: 'conhecimento_do_cliente', arguments: { cliente: client } })).result.structuredContent;
  ok(know.palavras_proibidas[0] === 'barato' && know.cliente === `Conector ${RUN}`, 'o assistente lê o conhecimento do cliente', know);
  const sent = (await mcp(kw.token, 'tools/call', { name: 'enviar_entrega', arguments: { profissional: 'copywriter', cliente: client, titulo: 'Legendas', texto: 'Algo barato.', posts: [{ titulo: 'Post do Claude', formato: 'reel' }] } })).result.structuredContent;
  const list = (await req(`/colaboradores/entregas?cliente=${client}`)).data.deliveries;
  ok(sent.ok && list.length === 1 && list[0].status === 'revisao' && list[0].actions.length === 1 && !list[0].created.length, 'a entrega chega esperando aprovação, sem criar nada', { sent, list });
  ok(list[0].alerts[0] === 'barato' && sent.palavras_proibidas_encontradas[0] === 'barato', 'e já avisa das palavras proibidas');
  ok((await req(`/contents?cliente=${client}`)).data.contents?.length === 0, 'nenhum post entrou na Produção');
  for (const k of [kw, kr]) await req(`/tokens/${k.id}`, 'DELETE');
  await req(`/tokens/${ke.id}`, 'DELETE', undefined, eq);
  await req(`/clients/${client}`, 'PATCH', { active: false });
}
main().then(() => { console.log(`\nResultado: ${pass} ok, ${failCount} falha(s).`); process.exit(failCount ? 1 : 0); }).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
