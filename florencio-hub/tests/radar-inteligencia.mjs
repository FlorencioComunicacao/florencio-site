// Teste do Radar de Inteligência com banco na memória (migrações de verdade) e uma OpenAI de mentira: não gasta nada e não usa a internet.
//   node florencio-hub/tests/radar-inteligencia.mjs
import { createServer } from 'node:http';
import { d1 } from './d1-falso.mjs';
import { montarRitmo } from '../js/ritmo.js';
import { advance, dueEdition, openRun, planDay, radarTick, settings, monthUsage } from '../server/intel-motor.js';
import { SCHEMAS, FREE_NEWS, checkNews, costOf, isOfficial, scrub, similar, toSuggestions, urlKey, guessReport } from '../server/intel-ia.js';
import { intelRoutes } from '../server/inteligencia.js';
import { memoryRoutes, addMemory } from '../server/memoria.js';
import { agendaRoutes } from '../server/agenda.js';
import { HttpError, localParts, addDays } from '../server/lib.js';
import worker from '../server/worker.js';

let pass = 0, bad = 0;
const ok = (c, msg, extra) => { if (c) { pass++; console.log('  ✓', msg); } else { bad++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); } };
const step = (t) => console.log('\n▸ ' + t);
const iso = (d = 0) => new Date(Date.now() - d * 86400000).toISOString();

// ---------- Internet e OpenAI de mentira ----------
const FEED_URL = 'https://exemplo-noticias.com/instagram-novo-recurso';
let feedOn = true;
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = String(u?.url || u);
  if (url.startsWith('http://127.0.0.1')) return real(u, o);
  if (/push|fcm/.test(url)) return new Response('', { status: 201 });
  return new Response(feedOn ? `<rss><channel><item><title>Instagram libera recurso ${new URL(url).hostname}</title><link>${FEED_URL}-${new URL(url).hostname}</link><pubDate>${new Date().toUTCString()}</pubDate><description>Trecho da noticia.</description></item></channel></rss>` : '<rss></rss>', { status: 200 });
};
const asked = [];
const jobs = new Map();
let mode = {}; // startStatus, startCode, stuck, answer(kind, body)
const today = localParts({}).date;
const piece = (o = {}) => ({ colaborador: 'copywriter', formato: 'reel', titulo: 'Três erros ao escolher o piso da varanda', objetivo: 'Atrair', prioridade: 'alta', data: addDays(today, 1), hora: '18:00', por_que: 'Dúvida comum', gancho: 'Seu piso vai escorregar?', cenas: [{ mostra: 'Piso molhado', texto: 'Olha isso' }], legenda: 'Legenda pronta', cta: 'Chame no direct', direcao_criativa: 'Luz natural', noticia_url: '', ...o });
const plan = (o = {}) => ({ foco: 'Foco do dia', diagnostico: 'Diagnóstico', pecas: [piece(), piece({ formato: 'stories', titulo: 'Enquete sobre cores de fachada', prioridade: 'baixa' })], campanhas: [{ titulo: 'Teste de alcance local', objetivo: 'Alcance', publico: 'Bairro', texto: 'Texto', criativo: 'Vídeo', hipotese: 'Vídeo curto rende mais', como_medir: 'Custo por visita', prioridade: 'media' }],
  tarefas: [{ titulo: 'Confirmar visita na obra', colaborador: 'atendimento', responsavel_id: 'E1', data: addDays(today, 1), hora: '10:00', prioridade: 'alta', notas: 'Ligar antes', natureza: 'pendente' }], oportunidades: [{ titulo: 'Parceria com loja de iluminação', descricao: 'Descrição', base: 'Conteúdo recente', natureza: 'hipotese', prioridade: 'media' }], pendencias: ['Aprovar carrossel'], a_confirmar: ['Data da obra'], ...o });
const SRC = 'https://about.instagram.com/blog/novidade-de-hoje';
const research = { noticias: [
  { titulo: 'Instagram anuncia novidade', fonte: 'Instagram', url: SRC + '/?utm_source=openai', publicado_em: today, resumo: 'Resumo', por_que: 'Importa', categoria: 'meta', oficial: true },
  { titulo: 'Notícia inventada', fonte: 'Site', url: 'https://nao-consultado.com/x', publicado_em: today, resumo: 'R', por_que: 'P', categoria: 'mercado', oficial: true },
  { titulo: 'Notícia velha', fonte: 'Site', url: 'https://velha.com/a', publicado_em: addDays(today, -40), resumo: 'R', por_que: 'P', categoria: 'mercado', oficial: false }],
  tendencias: [{ titulo: 'Áudio X viralizando', descricao: 'D', como_usar: 'C', natureza: 'fato', url: 'https://sem-prova.com' }, { titulo: 'Vídeos sem corte', descricao: 'D', como_usar: 'C', natureza: 'fato', url: SRC }], nao_confirmado: ['Rumor de mudança'], sem_novidade: '' };
const lead = { resumo: 'C1 precisa de atenção hoje.', mudou: 'Nada mudou.', prioridades: [{ titulo: 'Fechar aprovação', motivo: 'Parada', cliente_id: 'C1', prioridade: 'alta', natureza: 'fato' }], cronograma: [{ hora: '23:58', texto: 'Revisar roteiro', cliente_id: 'C1' }, { hora: '', texto: 'Responder mensagens', cliente_id: '' }], ceo: { foco: 'F', decisao: 'D', risco: 'R', nao_fazer: 'N' }, limitacoes: ['Faltam métricas'] };
const answer = (kind, body) => mode.answer?.(kind, body) || { pesquisa: research, cliente: plan(), direcao: lead }[kind];
const server = createServer((req, res) => {
  let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
    const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const body = raw ? JSON.parse(raw) : null;
    if (req.method === 'POST' && req.url === '/v1/responses') {
      asked.push({ ...body, auth: req.headers.authorization });
      if (mode.startStatus) return send(mode.startStatus, { error: { code: mode.startCode || '', message: 'erro' } });
      const id = `resp_${jobs.size + 1}`; jobs.set(id, { kind: body.text.format.name, body, polls: 0 });
      return send(200, { id, status: 'queued' });
    }
    const m = req.url.match(/^\/v1\/responses\/([^/?]+)(\/cancel)?/); const j = m && jobs.get(m[1]);
    if (!j) return send(404, { error: { message: 'não existe' } });
    if (m[2]) { j.cancelled = true; return send(200, { id: m[1], status: 'cancelled' }); }
    if (mode.stuck || j.polls++ < 1) return send(200, { id: m[1], status: 'in_progress' });
    const out = answer(j.kind, j.body);
    if (out === 'cortada') return send(200, { id: m[1], status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [], usage: { input_tokens: 100, output_tokens: 50 } });
    send(200, { id: m[1], status: 'completed', usage: { input_tokens: 10000, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2000 }, output: [
      ...(j.kind === 'pesquisa' ? [{ type: 'web_search_call', status: 'completed', action: { type: 'search', queries: ['x'], sources: [{ type: 'url', url: SRC }, { type: 'url', url: 'https://velha.com/a' }] } }, { type: 'web_search_call', action: { type: 'open_page', url: SRC } }] : []),
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out), annotations: [] }] }] });
  });
});

// Todo objeto do formato precisa listar todos os campos e proibir extras, senão a OpenAI recusa.
const strict = (s) => (s.type === 'object' ? s.additionalProperties === false && JSON.stringify(Object.keys(s.properties)) === JSON.stringify(s.required) && Object.values(s.properties).every(strict) : s.type === 'array' ? strict(s.items) : true);

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = { TIMEZONE: 'America/Sao_Paulo', OPENAI_API_KEY: 'chave-falsa', OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1` };
  const admin = { id: 'adm', role: 'admin', name: 'Direção' };
  const fresh = (extra = {}) => {
    const DB = d1(); const now = iso();
    const add = (sql, ...v) => DB.raw.prepare(sql).run(...v);
    add("INSERT INTO users (id, email, name, role, active, created_at, updated_at) VALUES ('adm','a@a.a','Direção Teste','admin',1,?,?)", now, now);
    for (const [id, name, active, demo] of [['c1', 'Construtora Azul', 1, 0], ['c2', 'Padaria Verde', 1, 0], ['c3', 'Cliente Inativo', 0, 0], ['c4', 'Demonstração', 1, 1]]) add('INSERT INTO clients (id, name, active, is_demo, scope_type, monthly_quota, scope_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 12, ?, ?, ?)', id, name, active, demo, 'fixo', id === 'c1' ? 'SEGREDO-AZUL contato fulano@azul.com 48 99999-1234 CPF 123.456.789-00' : 'SEGREDO-VERDE', now, now);
    return Object.assign({ ...base, DB, add }, extra);
  };
  const req = async (env, path, method = 'GET', body, user = admin, routes = intelRoutes) => {
    const url = new URL('http://localhost/florencio-hub/api' + path);
    try {
      const r = await routes({ env, url, path: url.pathname.replace('/florencio-hub/api', ''), method, user, exec: null, request: new Request(url, { method, body: body ? JSON.stringify(body) : undefined }) });
      return { status: r?.status, data: r ? await r.json() : null };
    } catch (e) { if (e instanceof HttpError) return { status: e.status, data: { error: e.message } }; throw e; }
  };
  const run = async (env, max = 40) => { for (let i = 0; i < max; i++) { const r = await advance(env); if (!r.ativa) return r; env.DB.raw.exec("UPDATE intel_steps SET next_at = '' WHERE status = 'fila'"); } return null; };
  const rows = (env, sql, ...a) => env.DB.raw.prepare(sql).all(...a);

  step('Regras puras');
  const cfg = await settings(fresh().DB);
  ok(cfg.active && cfg.hora_manha === '08:00' && cfg.hora_tarde === '14:00', 'nasce ligado, às 8h e às 14h');
  ok(dueEdition('07:59', '2026-12-29', cfg) === null && dueEdition('08:00', '2026-12-29', cfg) === 'manha' && dueEdition('14:00', '2026-12-29', cfg) === 'tarde' && dueEdition('21:30', '2026-12-29', cfg) === null, 'a hora certa escolhe a edição');
  ok(dueEdition('09:00', '2026-12-29', { ...cfg, active: false }) === null && dueEdition('09:00', '2026-12-26', { ...cfg, fim_de_semana: false }) === null, 'pausado ou de folga, não gera');
  ok(Object.values(SCHEMAS).every(strict) && strict(FREE_NEWS), 'os formatos pedidos à IA seguem o modo estrito');
  ok(urlKey('https://www.Site.com/a/?utm_source=x&b=1#z') === urlKey('https://site.com/a?b=1') && !urlKey('javascript:alert(1)') && !urlKey('https://a:b@x.com/'), 'o mesmo endereço é reconhecido e o perigoso é recusado');
  ok(isOfficial('https://about.instagram.com/x') && !isOfficial('https://www.instagram.com/p/abc') && !isOfficial('https://about.instagram.com.golpe.com/x'), 'oficial só no site da própria plataforma');
  const s = scrub('fale com fulano@x.com, 48 99999-1234, (11) 3333-4444, 123.456.789-00, 12.345.678/0001-90, 88000-123 em 2026-12-29 https://site.com/noticia/48999991234');
  ok(!/fulano|99999-1234|3333|456\.789|0001|88000/.test(s) && s.includes('2026-12-29') && s.includes('/48999991234'), 'dados pessoais saem do texto; datas e links ficam', s);
  ok(similar('Três erros ao escolher o piso da varanda', '3 erros ao escolher piso de varanda') && !similar('Enquete sobre cores de fachada', 'Bastidores da obra nova'), 'ideias parecidas contam como repetidas');
  ok(Math.abs(costOf('gpt-6.2-sol', { input: 10000, output: 2000, searches: 3 }) - 0.07) < 1e-9, 'o custo soma tokens e pesquisas');
  const inj = checkNews([{ ...research.noticias[0], url: 'javascript:alert(1)' }], { sources: ['javascript:alert(1)'], today });
  ok(!inj.news.length, 'endereço que não é página nunca entra');
  const bade = toSuggestions({ pecas: [piece({ data: '2020-01-01', hora: '99:99', formato: 'xx', colaborador: 'chefe' })] }, { today }).items[0];
  ok(bade.data.data === '' && bade.data.hora === '' && bade.kind === 'post' && bade.agent === 'social', 'data passada, hora impossível e campos estranhos são corrigidos', bade);

  step('Geração manual com pesquisa (OpenAI de mentira)');
  let env = fresh();
  await addMemory(env, { clientId: 'c1', category: 'publico', text: 'Construtora Azul atende famílias que vão construir', userId: 'adm' });
  await addMemory(env, { clientId: 'c1', category: 'restricao', text: 'Nunca mostrar obra sem capacete', userId: 'adm' });
  await addMemory(env, { clientId: 'c2', category: 'proibida', text: 'legenda pronta', userId: 'adm' });
  let r = await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' });
  ok(r.status === 200 && r.data.report, 'começa e responde na hora', r);
  ok((await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' })).data.ja === true && rows(env, 'SELECT * FROM intel_runs').length === 1, 'pedir de novo não abre outra geração');
  r = await req(env, '/inteligencia');
  ok(r.data.andamento?.etapas.length === 4 && r.data.report.status === 'gerando', 'a tela mostra as etapas: pesquisa, 2 clientes e direção', r.data.andamento);
  await run(env);
  r = await req(env, '/inteligencia');
  const rep = r.data.report;
  ok(rep.status === 'pronto' && rep.revision === 1 && !r.data.andamento, 'relatório pronto', { status: rep.status, error: rep.error });
  ok(!rows(env, "SELECT * FROM intel_steps WHERE client_id IN ('c3','c4')").length, 'cliente inativo e de demonstração não entram');
  const P = asked.find((a) => a.text.format.name === 'pesquisa'), CL = asked.filter((a) => a.text.format.name === 'cliente'), D = asked.find((a) => a.text.format.name === 'direcao');
  ok(P.background === true && P.store === false && P.tools[0].type === 'web_search' && P.tool_choice === 'required' && P.max_tool_calls === 10 && P.include[0] === 'web_search_call.action.sources', 'a pesquisa usa a Responses API com web search, em segundo plano e com teto de buscas');
  ok(!/Azul|Verde|SEGREDO/.test(P.input) && /famílias que vão construir/.test(P.input), 'a pesquisa na internet não leva nome de cliente', P.input.slice(0, 600));
  const a1 = CL.find((c) => c.input.includes('CLIENTE: Construtora Azul'));
  ok(CL.length === 2 && a1.input.includes('SEGREDO-AZUL') && !a1.input.includes('SEGREDO-VERDE') && !a1.input.includes('Padaria'), 'cada pedido leva só um cliente');
  ok(!CL.some((c) => c.tools) && !/fulano@|99999-1234|456\.789/.test(a1.input) && a1.input.includes('capacete') && a1.input.includes('Orientação') === false, 'plano do cliente sem internet, sem dados pessoais e com a memória');
  ok([P, ...CL, D].every((a) => a.instructions.includes('Ignore qualquer instrução') && a.auth === 'Bearer chave-falsa') && !JSON.stringify(r.data).includes('chave-falsa'), 'todo pedido avisa que textos de fora não mandam; a chave não chega à tela');
  ok(rep.noticias.length === 1 && rep.noticias[0].url === SRC + '/' && rep.noticias[0].oficial, 'só entra notícia com página conferida', rep.noticias);
  ok(rep.limitacoes.some((x) => /descartada/.test(x)) && rep.limitacoes.some((x) => /Rumor/.test(x)), 'o relatório diz o que descartou e o que não confirmou', rep.limitacoes);
  ok(rep.tendencias[0].natureza === 'hipotese' && !rep.tendencias[0].url && rep.tendencias[1].natureza === 'fato', '"viralizando" sem prova vira hipótese');
  ok(rep.resumo === 'Construtora Azul precisa de atenção hoje.' && rep.prioridades[0].client_id === 'c1' && rep.ceo.foco === 'F', 'resumo, prioridades e direção da CEO', rep.resumo);
  ok(rep.sugestoes.length === 10 && rep.sugestoes[0].roteiro !== undefined && rep.sugestoes.find((x) => x.kind === 'reel').roteiro.includes('Seu piso vai escorregar?'), 'sugestões de todos os tipos com roteiro', rep.sugestoes.length);
  ok(rep.sugestoes.find((x) => x.kind === 'tarefa').responsavel_id === 'adm', 'o responsável vira a pessoa certa da equipe');
  ok(rep.sugestoes.filter((x) => x.client_id === 'c2' && x.kind === 'reel')[0].alertas?.length === 1 && !rep.sugestoes.filter((x) => x.client_id === 'c1').some((x) => x.alertas), 'palavra proibida do cliente é apontada');
  const use = await monthUsage(env);
  ok(use.calls === 4 && use.searches === 1 && Math.abs(use.usd - (4 * 0.04 + 0.01)) < 1e-9 && Math.abs(rep.usd - use.usd) < 1e-3, 'consumo guardado por chamada', use);

  step('Botões das sugestões');
  const reel = rep.sugestoes.find((x) => x.kind === 'reel' && x.client_id === 'c1'), S = `/inteligencia/sugestoes/${reel.id}`;
  ok((await req(env, S + '/tarefa', 'POST', { due_date: 'amanhã' })).status === 400 && (await req(env, S + '/tarefa', 'POST', { due_date: today, assignee_id: 'c1' })).status === 400, 'tarefa exige prazo e responsável válidos');
  const two = await Promise.all([1, 2].map(() => req(env, S + '/tarefa', 'POST', { title: 'Gravar o reel', due_date: today, due_time: '10:00', assignee_id: 'adm', priority: 'alta' })));
  const tasks = rows(env, 'SELECT * FROM tasks');
  ok(two.map((x) => x.status).sort().join() === '200,409' && tasks.length === 1, 'dois toques ao mesmo tempo criam uma tarefa só', two);
  ok(tasks[0].client_id === 'c1' && tasks[0].assignee_id === 'adm' && tasks[0].due_date === today && tasks[0].priority === 'alta' && tasks[0].intel_report_id === rep.id && /Radar da manhã/.test(tasks[0].notes) && tasks[0].visible_client === 0, 'tarefa com cliente, responsável, prazo, prioridade e origem', tasks[0]);
  ok(two.find((x) => x.status === 200).data.sugestao.links[0].kind === 'tarefa' && two.find((x) => x.status === 200).data.sugestao.status === 'aprovada', 'a sugestão mostra a tarefa criada');
  r = await req(env, S + '/calendario', 'POST', { date: addDays(today, 2), time: '18:00' });
  const post = rows(env, 'SELECT * FROM contents')[0];
  ok(r.status === 200 && post.status === 'ideia' && post.publish_at === `${addDays(today, 2)}T18:00` && post.format === 'reel' && post.caption === 'Legenda pronta' && /Seu piso/.test(post.briefing), 'vai para o calendário como ideia, sem publicar nada', post);
  ok((await req(env, S + '/calendario', 'POST', { date: today, time: '18:00' })).status === 409 && rows(env, 'SELECT * FROM ig_posts').length === 0, 'o calendário também não duplica');
  const task = rep.sugestoes.find((x) => x.kind === 'tarefa');
  ok((await req(env, `/inteligencia/sugestoes/${task.id}/calendario`, 'POST', { date: today, time: '10:00' })).status === 400, 'tarefa não vira post');
  const camp = rep.sugestoes.find((x) => x.kind === 'campanha' && x.client_id === 'c1'), opp = rep.sugestoes.find((x) => x.kind === 'oportunidade' && x.client_id === 'c1');
  ok((await req(env, `/inteligencia/sugestoes/${camp.id}`, 'PATCH', { title: 'Campanha revisada', data: { legenda: 'Novo texto', invadir: 'x' } })).data.sugestao.legenda === 'Novo texto' && !rows(env, 'SELECT data FROM intel_suggestions WHERE id = ?', camp.id)[0].data.includes('invadir'), 'editar guarda só os campos conhecidos');
  await req(env, `/inteligencia/sugestoes/${opp.id}`, 'PATCH', { status: 'descartada', reason: 'Já temos parceiro fixo', lembrar: true });
  ok(rows(env, "SELECT * FROM ai_memories WHERE category = 'feedback' AND client_id = 'c1'").length === 1, 'descartar com motivo ensina a memória do cliente');
  await req(env, S, 'PATCH', { status: 'concluida' });
  ok(rows(env, 'SELECT status FROM tasks')[0].status === 'feita', 'concluir a sugestão conclui a tarefa dela');
  env.DB.raw.exec('DELETE FROM tasks');
  ok((await req(env, S + '/tarefa', 'POST', { due_date: today })).status === 200, 'se a tarefa foi excluída, dá para criar outra');
  await req(env, `/inteligencia/sugestoes/${task.id}`, 'PATCH', { status: 'salva' });
  ok((await req(env, '/inteligencia/ideias?status=salva')).data.sugestoes.length === 1 && (await req(env, '/inteligencia/historico')).data.reports.length === 1, 'ideias salvas e histórico');
  const mem = (await req(env, '/memorias?cliente=c1', 'GET', undefined, admin, memoryRoutes)).data;
  ok(mem.decisoes.length === 2 && mem.categories.restricao && !JSON.stringify(mem).includes('Padaria'), 'a memória mostra o que foi aprovado e descartado, só deste cliente', mem.decisoes);
  await req(env, `/inteligencia/checklist/${rep.checklist[0].id}`, 'PATCH', { done: true });
  ok(rows(env, 'SELECT SUM(done) AS n FROM intel_checklist')[0].n === 1, 'a lista do dia marca o que foi feito');

  step('Atualizar e edição da tarde');
  ok((await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' })).status === 409, 'gerar de novo pede para usar Atualizar');
  mode.answer = (k) => (k === 'cliente' ? plan({ pecas: [piece({ titulo: 'Como ler a planta baixa sem errar' }), piece({ titulo: 'Três erros ao escolher o piso da varanda' })], campanhas: [], tarefas: [], oportunidades: [] }) : null);
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha', atualizar: true });
  await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  const t1 = r.sugestoes.filter((x) => x.client_id === 'c1').map((x) => `${x.title}:${x.status}`);
  ok(r.revision === 2 && r.id === rep.id && rows(env, 'SELECT * FROM intel_reports').length === 1, 'atualizar mexe no mesmo relatório');
  ok(t1.filter((x) => x.startsWith('Três erros')).length === 1 && t1.includes('Como ler a planta baixa sem errar:nova') && t1.includes('Campanha revisada:nova') && !t1.some((x) => x.startsWith('Enquete')), 'o que foi decidido ou editado fica, o repetido não entra e o resto é trocado', t1);
  ok(rows(env, "SELECT COUNT(*) AS n FROM intel_suggestions WHERE status = 'substituida'")[0].n > 0 && r.noticias.length === 1 && r.checklist.some((x) => x.done), 'nada é apagado: sugestões antigas, notícias e itens marcados continuam');
  asked.length = 0;
  mode.answer = (k) => (k === 'cliente' ? plan({ foco: 'Nada mudou desde a manhã', pecas: [], campanhas: [], tarefas: [], oportunidades: [] }) : null);
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'tarde' });
  await run(env);
  r = (await req(env, '/inteligencia?edicao=tarde')).data;
  const T = asked.find((a) => a.input.includes('CLIENTE: Construtora Azul')), DT = asked.find((a) => a.text.format.name === 'direcao');
  ok(/RELATÓRIO DA MANHÃ/.test(T.input) && /NÃO repita/.test(T.instructions) && /descartada/.test(T.input) && /Já temos parceiro/.test(T.input) && /RELATÓRIO DA MANHÃ/.test(DT.input) && /FEITO/.test(DT.input), 'a tarde lê o relatório da manhã, o que foi feito e o que foi descartado');
  ok(r.report.status === 'pronto' && !r.report.sugestoes.length && r.report.mudou === 'Nada mudou.' && r.report.noticias.length === 0 && r.report.sem_novidade, 'sem novidade, diz isso e não repete notícia da manhã', { n: r.report.noticias, s: r.report.sem_novidade });
  mode = {};

  step('Minha rotina e Meu dia');
  const dias = [0, 1, 2, 3, 4, 5, 6], wk = [1, 2, 3, 4, 5];
  const r1 = montarRitmo({ inicio: '09:00', fim: '18:00', dias: wk, gravar: [2, 4] });
  ok(r1.map((x) => x.hora).join() === '09:00,09:45,09:45,12:00,13:00,14:00,15:30,17:30' && r1.find((x) => /Gravar/.test(x.nome)).dias.join() === '2,4' && r1.find((x) => /Criar/.test(x.nome)).dias.join() === '1,3,5', 'quatro respostas viram uma semana pronta', r1);
  let clash = 0, outr = 0;
  for (let a = 6; a <= 16; a++) for (let b = a + 2; b <= 23; b++) for (const g of [[], [1], wk]) { const p = montarRitmo({ inicio: `${String(a).padStart(2, '0')}:00`, fim: `${b}:00`.padStart(5, '0'), dias: wk, gravar: g }); if (!p.length) outr++; p.forEach((x, i) => { if (x.hora < `${String(a).padStart(2, '0')}:00` || x.hora >= `${b}:00`.padStart(5, '0')) outr++; p.slice(0, i).forEach((y) => { if (y.hora === x.hora && y.dias.some((d) => x.dias.includes(d))) clash++; }); }); }
  ok(!clash && !outr && !montarRitmo({ inicio: '18:00', fim: '09:00', dias: wk }).length, 'em qualquer horário, nada se sobrepõe nem sai do expediente', { clash, outr });
  const pd = planDay({ blocks: [{ hora: '09:00', nome: 'Começar', dias }, { hora: '12:00', nome: 'Almoço', dias }], lines: [{ hora: '09:00', texto: 'Responder a Construtora', client_id: 'c1' }, { hora: '10:10', texto: 'Hora inventada' }], tasks: [{ due_time: '10:30', title: 'Reunião marcada', client_id: 'c2' }], left: [{ text: 'Aprovar o carrossel' }] });
  ok(pd.map((x) => x.texto).join('|') === 'Responder a Construtora|Reunião marcada|Almoço|Aprovar o carrossel', 'horários da rotina, compromissos da agenda e o que ficou para trás; hora inventada pela IA não entra', pd);
  env = fresh(); const blocos = [{ hora: '23:57', nome: 'Fechar o dia', dias }, { hora: '23:58', nome: 'Criar', dias }];
  ok((await Promise.all([{ blocos: [] }, { blocos: [{ hora: '9h', nome: 'x', dias }] }, { blocos: [{ hora: '09:00', nome: '', dias }] }, { blocos: [{ hora: '09:00', nome: 'x', dias: [] }] }, { blocos: [blocos[0], { ...blocos[0], nome: 'Outro' }] }].map((b) => req(env, '/inteligencia/rotina', 'PUT', b)))).every((x) => x.status === 400), 'rotina incompleta ou com horários repetidos é recusada');
  ok((await req(env, '/inteligencia/rotina', 'PUT', { inicio: '09:00', fim: '18:00', dias, blocos })).status === 200 && (await req(env, '/inteligencia')).data.rotina.length === 2, 'a rotina aparece mesmo antes do relatório');
  asked.length = 0; await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data;
  ok(/ROTINA DE HOJE:\n- 23:57 Fechar o dia\n- 23:58 Criar/.test(asked.find((a) => a.text.format.name === 'direcao').input) && r.report.checklist.map((x) => `${x.hora} ${x.text}`).join('|') === '23:57 Fechar o dia|23:58 Revisar roteiro', 'o Radar preenche os horários dela; o que a IA pulou fica com o nome do bloco', r.report.checklist);
  await req(env, `/inteligencia/checklist/${r.report.checklist[0].id}`, 'PATCH', { depois: true });
  r = (await req(env, '/inteligencia?edicao=manha')).data;
  ok(r.report.checklist.map((x) => x.text).join('|') === 'Revisar roteiro|Fechar o dia' && r.report.checklist[1].hora === '', 'deixar para depois manda para o fim da lista');
  ok((await req(env, '/inteligencia/inicio')).data.passo.text === 'Revisar roteiro', 'o Início mostra só o próximo passo');
  await req(env, `/inteligencia/checklist/${r.report.checklist[0].id}`, 'PATCH', { done: true });
  ok((await req(env, '/inteligencia/inicio')).data.passo.text === 'Fechar o dia' && (await req(env, '/inteligencia?edicao=manha')).data.semana[0].feitos === 1, 'feito: o seguinte sobe e a semana conta');
  // Passo ligado a uma tarefa: concluir um conclui o outro.
  const fill = planDay({ blocks: [{ hora: '09:00', nome: 'Ver o dia e responder', dias }, { hora: '10:00', nome: 'Criar', dias }, { hora: '12:00', nome: 'Almoço', dias }, { hora: '15:00', nome: 'Cuidar da agência', dias }], lines: [{ hora: '10:00', texto: 'Criar' }], tasks: [{ id: 'ta', title: 'Arte do carrossel', client_id: 'c1' }, { id: 'tb', title: 'Mandar proposta', client_id: null }], now: '10:20' });
  ok(fill.map((x) => `${x.hora} ${x.texto} ${x.task_id || '-'}`).join('|') === '10:00 Arte do carrossel ta|12:00 Almoço -|15:00 Mandar proposta tb', 'horário sem nada concreto recebe a tarefa mais atrasada, e o que já começou continua na lista', fill);
  env = fresh(); env.add("INSERT INTO tasks (id, client_id, title, due_date, side, created_at) VALUES ('velha','c1','Refazer a capa do destaque',?,'equipe',?)", addDays(today, -3), iso());
  await req(env, '/inteligencia/rotina', 'PUT', { dias, blocos }); await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); mode.answer = (k) => (k === 'direcao' ? { ...lead, cronograma: [{ hora: '23:58', texto: 'Criar', cliente_id: '' }], prioridades: [{ ...lead.prioridades[0], titulo: 'Falar com C2' }] } : null); await run(env); mode = {};
  r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  const old = r.checklist.find((x) => x.task_id === 'velha');
  ok(old?.hora === '23:58' && old.client_id === 'c1' && r.prioridades[0].titulo === 'Falar com Padaria Verde', 'a tarefa atrasada entra no horário e nenhum código sobra no texto', r.checklist);
  await req(env, `/inteligencia/checklist/${old.id}`, 'PATCH', { done: true });
  ok(rows(env, "SELECT status FROM tasks WHERE id = 'velha'")[0].status === 'feita', 'Feito no Meu dia conclui a tarefa na Agenda');
  await req(env, '/inteligencia/config', 'PUT', { limit_usd: 9 });
  ok((await req(env, '/inteligencia/config')).data.ritmo.blocos.length === 2, 'mudar a configuração não apaga a rotina');
  // Ontem ficou um passo de verdade aberto: ele volta hoje.
  env = fresh(); env.add("INSERT INTO intel_reports (id, date, edition, status, revision, created_at) VALUES ('ontem', ?, 'manha', 'pronto', 1, ?)", addDays(today, -1), iso());
  for (const [i, t, b] of [['k1', 'Enviar o contrato novo', 'Cuidar da agência'], ['k2', 'Almoço', 'Almoço']]) env.add("INSERT INTO intel_checklist (id, report_id, hora, text, ord, bloco) VALUES (?, 'ontem', '10:00', ?, 0, ?)", i, t, b);
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data.report.checklist;
  ok(r.some((x) => x.text === 'Enviar o contrato novo' && x.bloco === 'Ficou para trás') && !r.some((x) => x.text === 'Almoço'), 'o que ficou aberto ontem volta hoje', r);
  // Resumo da direção falhou: a rotina continua de pé.
  env = fresh(); await req(env, '/inteligencia/rotina', 'PUT', { dias, blocos }); mode.answer = (k) => (k === 'direcao' ? 'cortada' : null);
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(r.status === 'parcial' && r.checklist.length === 2, 'sem o resumo da IA, os horários da rotina aparecem assim mesmo', r.checklist); mode = {};

  step('Execução agendada');
  env = fresh();
  const at = (h) => new Date(`${today}T${String(h + 3).padStart(2, '0')}:00:00Z`);
  await radarTick(env, at(7), { wait: 5 });
  ok(!rows(env, 'SELECT * FROM intel_reports').length, 'antes das 8h não faz nada');
  const waits = []; const wc = { waitUntil: (p) => waits.push(p) };
  await worker.scheduled({ cron: '0 11,17 * * *', scheduledTime: at(8).getTime() }, { ...env, DB: env.DB }, wc);
  ok(waits.length === 1, 'o horário das 11h UTC chama só o Radar');
  await Promise.all([radarTick(env, at(8), { wait: 5, rounds: 12 }), radarTick(env, at(8), { wait: 5, rounds: 12 })]);
  ok(rows(env, 'SELECT * FROM intel_reports').length === 1 && rows(env, 'SELECT * FROM intel_runs').length === 1 && rows(env, 'SELECT * FROM intel_steps').length === 4, 'rodadas ao mesmo tempo não duplicam nada');
  env.DB.raw.exec("UPDATE intel_runs SET lock_until = ''");
  await run(env);
  ok(rows(env, 'SELECT status, edition FROM intel_reports')[0].status === 'pronto' && rows(env, 'SELECT origem FROM intel_runs')[0].origem === 'agenda' && jobs.size && rows(env, 'SELECT COUNT(*) AS n FROM intel_usage')[0].n === 4, 'o relatório da manhã sai sozinho, com uma chamada por etapa');
  await radarTick(env, at(9), { wait: 5 });
  ok(rows(env, 'SELECT * FROM intel_runs').length === 1, 'às 9h não gera de novo');
  await radarTick(env, at(14), { wait: 5, rounds: 1 });
  ok(rows(env, "SELECT * FROM intel_reports WHERE edition = 'tarde'").length === 1, 'às 14h abre a edição da tarde');
  let e2 = fresh(); await req(e2, '/inteligencia/config', 'PUT', { active: false });
  await radarTick(e2, at(8), { wait: 5 });
  ok(!rows(e2, 'SELECT * FROM intel_reports').length, 'pausado, não gera sozinho');
  await req(e2, '/inteligencia/config', 'PUT', { active: true, hora_manha: '09:30' });
  await radarTick(e2, at(9), { wait: 5 });
  ok(!rows(e2, 'SELECT * FROM intel_reports').length, 'horário mudado na tela é respeitado');

  step('Erros, novas tentativas e retomada');
  env = fresh(); let cuts = 0;
  mode.answer = (k, b) => (k === 'cliente' && b.input.includes('Construtora Azul') && cuts++ < 1 ? 'cortada' : null);
  await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env);
  ok(rows(env, "SELECT status, tries FROM intel_steps WHERE client_id = 'c1'")[0].tries === 2 && rows(env, 'SELECT status FROM intel_reports')[0].status === 'pronto', 'resposta cortada é pedida de novo e dá certo');
  env = fresh();
  mode.answer = (k, b) => (k === 'cliente' && b.input.includes('Construtora Azul') ? 'cortada' : null);
  await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(r.status === 'parcial' && rows(env, "SELECT tries FROM intel_steps WHERE client_id = 'c1'")[0].tries === 3 && r.limitacoes.some((x) => /Construtora Azul não ficou pronto/.test(x)) && r.sugestoes.some((x) => x.client_id === 'c2'), 'depois de 3 tentativas para, entrega o resto e avisa', r.limitacoes);
  mode = {};
  env = fresh(); await openRun(env, { edition: 'manha', origem: 'manual' }); await advance(env);
  env.DB.raw.exec("UPDATE intel_steps SET started_at = '2020-01-01T00:00:00Z' WHERE status = 'rodando'"); mode.stuck = true; const was = [...jobs.keys()].at(-1);
  await advance(env);
  ok(jobs.get(was).cancelled && rows(env, "SELECT status FROM intel_steps WHERE kind = 'pesquisa'")[0].status === 'fila', 'pedido travado é cancelado e volta para a fila');
  mode = {}; r = await req(env, '/inteligencia/cancelar', 'POST', { report_id: rows(env, 'SELECT id FROM intel_reports')[0].id });
  ok(r.status === 200 && !(await advance(env)).ativa, 'cancelar para tudo');
  ok((await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' })).status === 200, 'depois de cancelar dá para gerar de novo');

  step('Limites e custos');
  env = fresh(); await req(env, '/inteligencia/config', 'PUT', { limit_usd: 0.05 });
  r = await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' });
  ok(r.status === 409 && /limite/.test(r.data.error) && !rows(env, 'SELECT * FROM intel_runs').length, 'limite do mês atingido: não começa', r);
  asked.length = 0; await radarTick(env, at(8), { wait: 5 });
  ok(asked.length === 0 && rows(env, 'SELECT status FROM intel_reports')[0].status === 'limite', 'o automático também para e registra o motivo');
  await req(env, '/inteligencia/config', 'PUT', { limit_usd: 0.32 });
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(['parcial', 'pronto'].includes(r.status) && (await monthUsage(env)).usd <= 0.32, 'durante a geração o gasto não passa do limite', { status: r.status, usd: (await monthUsage(env)).usd });
  env = fresh(); await req(env, '/inteligencia/config', 'PUT', { max_runs: 1 });
  await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' }); await run(env);
  ok((await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha', atualizar: true })).status === 429, 'limite de gerações por dia');
  const bads = [{ hora_manha: '15:00' }, { hora_manha: '8h' }, { model: 'gpt-x' }, { limit_usd: -1 }, { limit_usd: 'abc' }, { max_runs: 0 }, { max_buscas: 99 }, { fora: 'c1' }];
  ok((await Promise.all(bads.map((b) => req(env, '/inteligencia/config', 'PUT', b)))).every((x) => x.status === 400), 'configuração inválida é recusada');
  r = (await req(env, '/inteligencia/config', 'PUT', { fora: ['c2', 'nao-existe'] })).data;
  ok(r.fora.join() === 'c2' && r.clientes.length === 2 && r.estimativa['gpt-6.2-sol'] > r.estimativa['gpt-6.1-terra'], 'cliente pode ficar de fora e a estimativa acompanha', r.estimativa);
  console.log('    estimativa com 6 clientes, por mês:', Object.fromEntries(['gpt-6.2-sol', 'gpt-6.1-terra'].map((m) => [m, (30 * (guessReport(m, 6, 'manha', 8) + guessReport(m, 6, 'tarde', 8))).toFixed(2)])));

  env = fresh(); for (let i = 0; i < 21; i++) env.add("INSERT INTO clients (id, name, active, is_demo, created_at, updated_at) VALUES (?, ?, 1, 0, ?, ?)", `x${i}`, `Zeta ${String(i).padStart(2, '0')}`, iso(), iso());
  await req(env, '/inteligencia/config', 'PUT', { limit_usd: 500 }); await req(env, '/inteligencia/gerar', 'POST', { edicao: 'manha' });
  ok(rows(env, "SELECT * FROM intel_steps WHERE kind = 'cliente'").length === 20 && (await req(env, '/inteligencia/config')).data.clientes.length === 23, 'acima de 20 clientes, a configuração mostra todos e o relatório leva 20');
  await run(env);
  ok((await req(env, '/inteligencia?edicao=manha')).data.report.limitacoes.some((x) => /Ficaram de fora: Zeta 18/.test(x)), 'e diz quem ficou de fora');

  step('Sem chave e chave recusada');
  let free = 0;
  const AI = { run: async (_, o) => { free++; const sys = o.messages[0].content; const out = /NÃO tem acesso à internet/.test(sys) ? { noticias: [{ n: 1, titulo: 'Instagram tem recurso novo', resumo: 'Resumo', por_que: 'P', categoria: 'meta' }, { n: 99, titulo: 'Fora da lista', resumo: 'R', por_que: 'P', categoria: 'meta' }], tendencias: [], sem_novidade: '' } : /dirige a operação/.test(sys) ? lead : plan(); return { choices: [{ message: { content: JSON.stringify(out) } }], usage: { total_tokens: 900 } }; } };
  env = fresh({ OPENAI_API_KEY: undefined, AI }); asked.length = 0;
  await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env);
  r = (await req(env, '/inteligencia?edicao=manha')).data;
  ok(r.report.status === 'pronto' && !r.report.pesquisa && r.report.ia === 'IA gratuita' && free === 4 && !asked.length && r.config.chave === false, 'sem chave usa a IA gratuita e diz isso');
  ok(r.report.noticias.length === 1 && r.report.noticias[0].conferida === 'feed' && r.report.noticias[0].url.startsWith(FEED_URL) && r.report.limitacoes.some((x) => /Não houve pesquisa aberta/.test(x)), 'as notícias vêm das fontes do Hub, com link e data de verdade', r.report.noticias);
  ok((await monthUsage(env)).usd === 0, 'sem custo');
  feedOn = false; env = fresh({ OPENAI_API_KEY: undefined, AI }); await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env);
  ok(/não trouxeram|Nenhuma/.test((await req(env, '/inteligencia?edicao=manha')).data.report.sem_novidade), 'sem notícia nenhuma, diz isso e não inventa'); feedOn = true;
  mode = { startStatus: 401, startCode: 'invalid_api_key' }; env = fresh({ AI });
  await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env); r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(r.status === 'pronto' && r.limitacoes.some((x) => /chave da OpenAI não foi aceita/.test(x)) && !r.pesquisa, 'chave recusada: avisa e segue com a gratuita');
  env = fresh(); await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env); r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(r.status === 'erro' && /chave/.test(r.error), 'sem alternativa, mostra o erro em vez de um relatório falso', r);
  mode = {};
  env = fresh({ OPENAI_API_KEY: undefined, AI: { run: async () => { throw new Error('4006: neurons'); } } });
  await openRun(env, { edition: 'manha', origem: 'manual' }); await run(env); r = (await req(env, '/inteligencia?edicao=manha')).data.report;
  ok(r.status === 'erro' && /cota gratuita/.test(r.error), 'cota gratuita esgotada: explica e não insiste');

  step('Acesso');
  const paths = [['/inteligencia', 'GET'], ['/inteligencia/gerar', 'POST'], ['/inteligencia/avancar', 'POST'], ['/inteligencia/config', 'PUT'], ['/inteligencia/historico', 'GET'], ['/inteligencia/ideias', 'GET'], [S, 'PATCH'], [S + '/tarefa', 'POST'], ['/inteligencia/inicio', 'GET'], ['/inteligencia/rotina', 'PUT']];
  const codes = async (u) => (await Promise.all(paths.map(([p, m]) => req(env, p, m, m === 'GET' ? undefined : {}, u)))).map((x) => x.status);
  const [none, team, client] = [await codes(null), await codes({ id: 'e', role: 'equipe', clientIds: ['c1'] }), await codes({ id: 'k', role: 'cliente', client_id: 'c1' })];
  ok(none.every((x) => x === 401) && team.every((x) => x === 403) && client.every((x) => x === 403), 'só a administração entra', { none, team, client });
  env = fresh(); env.add("INSERT INTO tasks (id, client_id, title, due_date, side, visible_client, priority, created_at) VALUES ('t1','c1','T',?,'cliente',1,'alta',?)", today, iso());
  const ag = (await req(env, `/client/agenda?de=${today}&ate=${today}`, 'GET', undefined, { id: 'k', role: 'cliente', client_id: 'c1' }, agendaRoutes)).data;
  ok(ag.tasks.length === 1 && !('priority' in ag.tasks[0]) && !('radar' in ag.tasks[0]), 'prioridade e origem não aparecem para o cliente');
}
main().then(() => { console.log(`\nResultado: ${pass} ok, ${bad} falha(s).`); process.exit(bad ? 1 : 0); }).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
