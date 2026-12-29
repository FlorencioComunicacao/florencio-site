// Colaboradores IA (Fase 1): central dos profissionais, conversa, entregas com versões e aprovação, e criação de tarefas e posts.
// Nada entra na agenda, na Produção ou na memória sem a direção tocar no botão.
import { requireAdmin } from './auth.js';
import { addDays, body, fail, json, localParts, notFound, nowIso, todayLocal, isDate, uid } from './lib.js';
import { askAI, hasAI } from './ia.js';
import { calendarText, sanitize } from './assistente.js';
import { brandPrompt, getAgency } from './agencia.js';
import { callApi } from './mcp.js';
import { AGENTS, AGENT, AUTONOMY, BASE_RULES } from './colaboradores-def.js';
import { orderFor } from './rotina.js';
import { addMemory, bannedWords, findBanned, memoryLines } from './memoria.js';

export const MODEL = '@cf/google/gemma-4-26b-a4b-it'; // a melhor em português entre as gratuitas testadas em dezembro de 2026, e a que gasta menos cota
const STALE_MS = 4 * 60 * 1000; // pedido que passou disso caiu no meio do caminho: vira erro e pode ser repetido
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const parse = (v, d) => { try { return JSON.parse(v || '') ?? d; } catch { return d; } };
const configured = hasAI;
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const samePlace = (a, b) => Boolean(plain(a)) && plain(a) === plain(b);
const DAILY_TASKS = new Set(['estrategista']); // na rotina, só ele propõe tarefas; senão a lista cresce sem parar
// O que a rotina traz todo dia não vira pendência: só o que alguém pediu fica esperando aprovação.
const ASKED = 'NOT EXISTS (SELECT 1 FROM ai_runs r WHERE r.id = d.run_id AND r.routine_key IS NOT NULL)';

export async function agentRoutes(ctx) {
  const { path, method, request, env, user, url } = ctx;
  const p = path.split('/').filter(Boolean);
  if (p[0] !== 'colaboradores') return null;
  requireAdmin(user);
  const DB = env.DB;
  await expireStale(DB);

  if (p.length === 1 && method === 'GET') return json(await central(env));

  // ----- Pedidos -----
  if (p[1] === 'pedidos' && p[3] === 'repetir' && method === 'POST') {
    const run = await DB.prepare("SELECT * FROM ai_runs WHERE id = ? AND status = 'erro'").bind(p[2]).first();
    if (!run) notFound();
    if (!(await loadAgent(DB, AGENT[run.agent])).active) fail(400, 'Este profissional está pausado. Ative em Configurar.');
    await claim(DB, run.agent, run.client_id, run.id);
    const r = await DB.prepare("UPDATE ai_runs SET status = 'trabalhando', error = '', aviso = '', finished_at = NULL, created_at = ? WHERE id = ? AND status = 'erro'").bind(nowIso(), run.id).run();
    if (!r.meta?.changes) fail(409, 'Este pedido já foi repetido.');
    return json(await keepAlive(ctx, work(env, user, run.id, run.routine_key ? orderFor(run.agent) : '')));
  }

  // ----- Entregas -----
  if (p[1] === 'entregas' && p.length === 2 && method === 'GET') {
    const q = url.searchParams;
    const where = ['1 = 1'], binds = [];
    if (AGENT[q.get('colaborador')]) { where.push('d.agent = ?'); binds.push(q.get('colaborador')); }
    if (q.get('cliente')) { where.push('d.client_id = ?'); binds.push(q.get('cliente')); }
    // Só a versão mais nova de cada entrega; as antigas vêm dentro dela.
    const { results } = await DB.prepare(`SELECT d.*, c.name AS client_name, (SELECT routine_key FROM ai_runs r WHERE r.id = d.run_id) AS routine_key FROM ai_deliveries d LEFT JOIN clients c ON c.id = d.client_id
      WHERE ${where.join(' AND ')} AND d.version = (SELECT MAX(version) FROM ai_deliveries x WHERE x.root_id = d.root_id)
      ORDER BY d.status = 'revisao' DESC, d.created_at DESC LIMIT 60`).bind(...binds).all();
    const old = results.some((d) => d.version > 1)
      ? (await DB.prepare(`SELECT id, root_id, version, title, body, feedback, created_at FROM ai_deliveries WHERE root_id IN (${results.map(() => '?').join(',')}) ORDER BY version DESC`).bind(...results.map((d) => d.root_id)).all()).results : [];
    return json({ deliveries: results.map((d) => ({ ...outDelivery(d), older: old.filter((o) => o.root_id === d.root_id && o.version < d.version) })) });
  }
  if (p[1] === 'entregas' && p[3] && method === 'POST') return deliveryAction(ctx, p[2], p[3]);

  // ----- Profissional -----
  const def = AGENT[p[1]];
  if (!def) return null;
  const agent = await loadAgent(DB, def);
  if (p.length === 2 && method === 'GET') {
    const clientId = url.searchParams.get('cliente') || null;
    const [runs, usage] = await DB.batch([
      DB.prepare(`SELECT r.*, u.name AS user_name FROM ai_runs r LEFT JOIN users u ON u.id = r.user_id WHERE r.agent = ? AND r.client_id IS ? ORDER BY r.created_at DESC LIMIT 30`).bind(def.slug, clientId),
      DB.prepare(`SELECT (SELECT COUNT(*) FROM ai_runs WHERE agent = ?1 AND created_at >= ?2) AS pedidos, (SELECT COALESCE(SUM(tokens),0) FROM ai_runs WHERE agent = ?1 AND created_at >= ?2) AS tokens,
        (SELECT COUNT(*) FROM ai_deliveries WHERE agent = ?1 AND status = 'aprovado' AND created_at >= ?2) AS aprovadas, (SELECT COUNT(*) FROM ai_deliveries WHERE agent = ?1 AND status = 'reprovado' AND created_at >= ?2) AS reprovadas,
        (SELECT COUNT(*) FROM ai_deliveries d WHERE agent = ?1 AND status = 'revisao' AND ${ASKED}) AS revisao`).bind(def.slug, todayLocal(env).slice(0, 8) + '01'),
    ]);
    const ids = runs.results.map((r) => r.id);
    const del = ids.length ? (await DB.prepare(`SELECT id, run_id, title, version, status FROM ai_deliveries WHERE run_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results : [];
    return json({
      agent: outAgent(agent, true), configured: configured(env), autonomy: AUTONOMY, usage: usage.results[0],
      runs: runs.results.reverse().map((r) => ({ ...outRun(r), delivery: del.find((d) => d.run_id === r.id) || null })),
    });
  }
  if (p.length === 2 && method === 'PUT') {
    const b = await body(request);
    const autonomia = [1, 2].includes(Number(b.autonomia)) ? Number(b.autonomia) : 2;
    await DB.prepare(`INSERT INTO ai_agents (slug, nome, instrucoes, autonomia, modelo, active, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET nome = excluded.nome, instrucoes = excluded.instrucoes, autonomia = excluded.autonomia, modelo = excluded.modelo, active = excluded.active, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(def.slug, clip(b.nome, 40), clip(b.instrucoes, 3000), autonomia, '', b.active === false ? 0 : 1, user.id, nowIso()).run();
    return json({ ok: true });
  }
  if (p.length === 3 && p[2] === 'pedidos' && method === 'POST') {
    const b = await body(request);
    const text = clip(b.text, 12000);
    if (!text) fail(400, 'Escreva o que você precisa.');
    return json(await startRun(ctx, agent, { clientId: b.client_id || null, text, mode: b.mode === 'trabalho' ? 'trabalho' : 'conversa' }));
  }
  return null;
}

// ---------- Leitura ----------
export async function loadAgent(DB, def) {
  const row = await DB.prepare('SELECT * FROM ai_agents WHERE slug = ?').bind(def.slug).first();
  return merge(def, row);
}
const merge = (def, row) => ({
  ...def, padrao: def.nome, nome: row?.nome || def.nome, instrucoes: row?.instrucoes || '', autonomia: row?.autonomia || 2,
  active: row ? !!row.active : true,
});
const outAgent = (a, full) => ({
  slug: a.slug, nome: a.nome, padrao: a.padrao, cargo: a.cargo, descricao: a.descricao, icone: a.icone, cor: a.cor, active: a.active, autonomia: a.autonomia,
  ...(full ? { faz: a.faz, depois: a.depois, sugestoes: a.sugestoes, instrucoes: a.instrucoes } : {}),
});
const outRun = (r) => ({ id: r.id, mode: r.mode, request: r.request, answer: r.answer, question: r.question, status: r.status, error: r.error, ia: r.ia, aviso: r.aviso, from_agent: r.from_agent, from_delivery_id: r.from_delivery_id, user_name: r.user_name, created_at: r.created_at });
export const outDelivery = (d) => ({
  id: d.id, rotina: !!d.routine_key, agent: d.agent, client_id: d.client_id, client_name: d.client_name || '', title: d.title, body: d.body, version: d.version, status: d.status,
  feedback: d.feedback, alerts: parse(d.alerts, []), actions: parse(d.actions, []), created: parse(d.created, []), created_at: d.created_at, decided_at: d.decided_at,
});

// Situação de cada profissional, sempre a partir do que aconteceu de verdade.
async function central(env) {
  const DB = env.DB;
  const [rows, last, pend, work] = (await DB.batch([
    DB.prepare('SELECT * FROM ai_agents'),
    DB.prepare(`SELECT r.agent, r.status, r.mode, r.request, r.created_at, r.finished_at, c.name AS client_name FROM ai_runs r LEFT JOIN clients c ON c.id = r.client_id
      WHERE r.id = (SELECT id FROM ai_runs x WHERE x.agent = r.agent ORDER BY x.created_at DESC LIMIT 1)`),
    DB.prepare(`SELECT agent, COUNT(*) AS n FROM ai_deliveries d WHERE status = 'revisao' AND ${ASKED} GROUP BY agent`),
    DB.prepare("SELECT r.agent, c.name AS client_name FROM ai_runs r LEFT JOIN clients c ON c.id = r.client_id WHERE r.status = 'trabalhando' ORDER BY r.created_at DESC"),
  ])).map((r) => r.results);
  const today = todayLocal(env);
  const agents = AGENTS.map((def) => {
    const a = merge(def, rows.find((r) => r.slug === def.slug));
    const l = last.find((r) => r.agent === def.slug);
    const w = work.filter((r) => r.agent === def.slug); // pode estar em mais de um cliente ao mesmo tempo
    const n = pend.find((r) => r.agent === def.slug)?.n || 0;
    let status = ['disponivel', 'Disponível'];
    if (!a.active) status = ['pausado', 'Pausado'];
    else if (w.length) status = ['trabalhando', def.trabalhando || 'Trabalhando'];
    else if (l?.status === 'erro') status = ['erro', 'Erro na execução'];
    else if (l?.status === 'informacao') status = ['informacao', 'Aguardando informações'];
    else if (n) status = ['revisao', 'Aguardando aprovação'];
    else if (l?.mode === 'trabalho' && l.finished_at && localParts(env, new Date(l.finished_at)).date === today) status = ['concluido', 'Concluído'];
    return { ...outAgent(a), status: status[0], status_label: status[1], working_client: w.map((r) => r.client_name || 'Assunto geral').join(', '), pending: n,
      last: l ? { request: clip(l.request, 140), client_name: l.client_name || '', at: l.finished_at || l.created_at } : null };
  });
  return { agents, configured: configured(env), pending: pend.reduce((s, r) => s + r.n, 0) };
}

// ---------- Execução ----------
export async function expireStale(DB) {
  await DB.prepare("UPDATE ai_runs SET status = 'erro', error = 'O pedido foi interrompido antes de terminar. Tente de novo.', finished_at = ? WHERE status = 'trabalhando' AND created_at < ?")
    .bind(nowIso(), new Date(Date.now() - STALE_MS).toISOString()).run();
}
// Um pedido por vez para cada profissional e cliente: evita gastar IA em dobro com toque repetido.
async function claim(DB, agent, clientId, exceptId = '') {
  const busy = await DB.prepare("SELECT id FROM ai_runs WHERE agent = ? AND client_id IS ? AND status = 'trabalhando' AND id != ?").bind(agent, clientId, exceptId).first();
  if (busy) fail(409, 'Este profissional ainda está trabalhando em outro pedido deste cliente. Espere terminar.');
}
// Se a pessoa sair da tela no meio, o servidor tenta terminar mesmo assim.
function keepAlive(ctx, promise) {
  ctx.exec?.waitUntil?.(promise.catch(() => {}));
  return promise;
}

export async function startRun(ctx, agent, { clientId, text, mode, fromDelivery = null, fromAgent = null }) {
  const { env, user } = ctx;
  if (!configured(env)) fail(503, 'A IA precisa estar ativada no servidor.');
  if (!agent.active) fail(400, `${agent.nome} está pausado. Ative em Configurar.`);
  if (mode === 'trabalho' && agent.autonomia < 2) fail(400, `${agent.nome} está no nível Consultivo e só conversa. Mude a autonomia em Configurar.`);
  if (clientId && !(await env.DB.prepare('SELECT id FROM clients WHERE id = ? AND active = 1').bind(clientId).first())) fail(400, 'Escolha um cliente ativo.');
  await claim(env.DB, agent.slug, clientId);
  const id = uid();
  await env.DB.prepare('INSERT INTO ai_runs (id, agent, client_id, user_id, mode, request, from_delivery_id, from_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, agent.slug, clientId, user.id, mode, text, fromDelivery, fromAgent, nowIso()).run();
  return keepAlive(ctx, work(env, user, id));
}

// Faz o pedido e guarda o resultado. Um erro nunca se perde: fica no pedido, com "Tentar de novo".
// Na rotina diária, "pedido" traz a instrução completa; o que fica gravado (e aparece na conversa) é só o nome do trabalho.
export async function work(env, user, runId, pedido = '') {
  const DB = env.DB;
  const run = await DB.prepare('SELECT * FROM ai_runs WHERE id = ?').bind(runId).first();
  const agent = await loadAgent(DB, AGENT[run.agent]);
  try {
    const source = run.from_delivery_id ? await DB.prepare('SELECT * FROM ai_deliveries WHERE id = ?').bind(run.from_delivery_id).first() : null;
    const team = (await DB.prepare("SELECT id, name FROM users WHERE role != 'cliente' AND active = 1 AND deleted_at IS NULL ORDER BY name LIMIT 40").all()).results;
    const full = run.mode === 'trabalho';
    const meta = {};
    const messages = [
      { role: 'system', content: await brandPrompt(env, `Você é ${agent.nome}, ${agent.cargo} da agência {{AGENCIA}}.\n${agent.prompt}\n\n${BASE_RULES}${agent.instrucoes ? `\n\nInstruções da direção para você:\n${agent.instrucoes}` : ''}\n\n${outputRules(agent, full)}`) },
      { role: 'user', content: await context(env, agent, pedido ? { ...run, request: pedido } : run, source, team, user) },
    ];
    const ask = async (msgs) => { const m = { exigente: Boolean(run.routine_key) }; const o = await askAI(env, msgs, schema(agent, full), MODEL, m); meta.tokens = (meta.tokens || 0) + (m.tokens || 0); meta.ia = m.ia; meta.aviso = m.aviso; return o; };
    const written = (o) => (full ? JSON.stringify([o?.entrega_titulo, o?.entrega_texto, (o?.posts || []).map((x) => [x.titulo, script(x), x.legenda])]) : '');
    const banned = full && run.client_id ? await bannedWords(env, run.client_id) : [];
    let out = await ask(messages);
    let alerts = findBanned(written(out), banned);
    if (alerts.length) {
      // Escapou palavra proibida: pede para refazer uma vez. Se ainda sobrar, a entrega mostra o aviso.
      const again = await ask([...messages, { role: 'assistant', content: JSON.stringify(out) }, { role: 'user', content: `O material usou palavras proibidas para este cliente: ${alerts.join(', ')}. Devolva o mesmo JSON completo, reescrevendo só os trechos com essas palavras ou variações delas.` }]).catch(() => null);
      const left = again ? findBanned(written(again), banned) : alerts;
      if (again && clip(again.entrega_texto, 10) && left.length < alerts.length) { out = again; alerts = left; }
    }
    const text = full ? tidy(out?.entrega_texto, 16000) : '';
    let answer = full ? honest(tidy(out?.resposta, 8000)) : tidy(out?.resposta, 8000);
    // Na rotina a resposta é o resumo do cartão: se veio cortada, usa o começo do próprio material.
    if (run.routine_key && answer.length < 60 && text.length > 60) answer = `${text.replace(/\s*\n+\s*/g, ' ').slice(0, 220).replace(/\s+\S*$/, '')}…`;
    const list = (items, tipo) => (Array.isArray(items) ? items : []).map((a) => ({ ...a, tipo, cliente_id: run.client_id }));
    const known = { clients: run.client_id ? [{ id: run.client_id }] : [], team };
    const actions = full ? sanitize([...(run.client_id && agent.posts ? list((out?.posts || []).map((x) => ({ ...x, roteiro: script(x) })), 'post') : []), ...list(run.routine_key && !DAILY_TASKS.has(run.agent) ? [] : out?.tarefas, 'tarefa')], known, todayLocal(env)) : [];
    const question = full && !text && !actions.length ? clip(out?.pergunta, 1500) : '';
    if (!answer && !text && !actions.length && !question) fail(502, 'A IA não devolveu um texto que dê para usar. Tente explicar de outro jeito.');
    const stmts = [];
    const now = nowIso();
    if (text || actions.length) {
      const id = uid();
      const revising = source && source.agent === run.agent;
      stmts.push(DB.prepare(`INSERT INTO ai_deliveries (id, run_id, root_id, version, agent, client_id, title, body, actions, alerts, created_at)
        VALUES (?1, ?2, ?3, CASE WHEN ?4 = 1 THEN (SELECT MAX(version) + 1 FROM ai_deliveries WHERE root_id = ?3) ELSE 1 END, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`)
        .bind(id, run.id, revising ? source.root_id : id, revising ? 1 : 0, run.agent, run.client_id, clip(out?.entrega_titulo, 160) || clip(run.request, 80), text, JSON.stringify(actions), JSON.stringify(alerts), now));
      // A versão antiga só vira "ajuste pedido" quando a nova existe; se a IA falhar, ela continua valendo.
      if (revising) stmts.push(DB.prepare("UPDATE ai_deliveries SET status = 'ajuste', feedback = ?, decided_by = ?, decided_at = ? WHERE id = ?").bind(run.request, run.user_id, now, source.id));
    }
    stmts.push(DB.prepare('UPDATE ai_runs SET status = ?, answer = ?, question = ?, tokens = ?, ia = ?, aviso = ?, finished_at = ? WHERE id = ?')
      .bind(question ? 'informacao' : 'concluido', answer, question, meta.tokens || 0, meta.ia || '', meta.aviso || '', now, run.id));
    await DB.batch(stmts);
    return { id: run.id, status: question ? 'informacao' : 'concluido' };
  } catch (e) {
    const message = e?.status ? e.message : 'A IA não conseguiu responder agora. Tente de novo.';
    if (!e?.status) console.error('Colaborador', run.agent, e && e.stack);
    await DB.prepare("UPDATE ai_runs SET status = 'erro', error = ?, finished_at = ? WHERE id = ?").bind(message, nowIso(), run.id).run();
    return { id: run.id, status: 'erro', error: message };
  }
}

// Tira a marcação que a IA às vezes insiste em usar (títulos com #, negrito com **).
const tidy = (v, n) => clip(v, n).replace(/^#{1,6}\s*/gm, '').replace(/\*\*/g, '').replace(/\n{3,}/g, '\n\n');

// O profissional só prepara: se a IA disser que enviou ou publicou, corrige para não enganar quem lê.
export const honest = (s) => s.replace(/(?<!\p{L})(enviei|publiquei|postei|agendei|programei|enviamos|publicamos|agendamos)(?!\p{L})/giu, (w) => {
  const r = /mos$/i.test(w) ? 'preparamos' : 'preparei';
  return w[0] === w[0].toUpperCase() ? r[0].toUpperCase() + r.slice(1) : r;
});

const STR = { type: 'string' };
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties) });
// As cenas separadas obrigam a IA a escrever a fala de cada uma, em vez de descrever o vídeo.
const POST = obj({ titulo: STR, formato: STR, data: STR, hora: STR, por_que: STR, gancho: STR, cenas: { type: 'array', items: obj({ mostra: STR, texto: STR }) }, legenda: STR });
export const script = (p) => [p.por_que && `Por que agora: ${tidy(p.por_que, 500)}`, p.gancho && `Abertura: ${tidy(p.gancho, 400)}`,
  (Array.isArray(p.cenas) ? p.cenas : []).slice(0, 14).map((c, i) => `${i + 1}. ${tidy(c?.mostra, 300)}\n“${tidy(c?.texto, 500).replace(/^[“"'‘]+|[”"'’]+$/g, '')}”`).join('\n\n')].filter(Boolean).join('\n\n') || clip(p.roteiro, 4000);
const TASK = obj({ titulo: STR, data: STR, hora: STR, responsavel_id: STR, para_cliente: { type: 'boolean' }, notas: STR });
const schema = (agent, full) => (full
  ? obj({ entrega_titulo: STR, entrega_texto: STR, ...(agent.posts ? { posts: { type: 'array', items: POST } } : {}), tarefas: { type: 'array', items: TASK }, resposta: STR, pergunta: STR })
  : obj({ resposta: STR }));

function outputRules(agent, full) {
  if (!full) return 'Responda somente com JSON {resposta}. resposta: sua resposta à direção, em texto simples e direto, com parágrafos curtos e listas com "- ".';
  return `Responda somente com JSON.
entrega_titulo: nome curto do material. entrega_texto: o material completo e pronto para usar, em texto simples (títulos em linha própria, listas com "- "), sem comentários sobre como você fez.
${agent.posts ? 'posts: um item para CADA peça que deve entrar na Produção: titulo, formato (reel, carrossel, post, stories, video ou outro), data (YYYY-MM-DD copiada do CALENDÁRIO, ou ""), hora (HH:mm ou ""), por_que (1 frase), gancho (a primeira frase falada ou escrita, palavra por palavra), cenas (cada cena ou tela: mostra = o que aparece; texto = a fala ou o texto exato), legenda (pronta para publicar). Quando criar posts, o texto da entrega traz só a visão geral.\n' : ''}tarefas: só o que alguém precisa fazer depois disto: titulo (começa com verbo), data (do CALENDÁRIO, ou ""), hora (ou ""), responsavel_id (da EQUIPE, ou ""), para_cliente (true só se é o cliente quem faz), notas. Sem ações concretas, use [].
resposta: 1 a 3 frases à direção dizendo o que entregou e quais suposições fez.
pergunta: se for impossível fazer um bom trabalho sem uma informação, deixe entrega_texto "" e pergunte aqui. Se der para trabalhar com uma suposição razoável, trabalhe e deixe "".`;
}

// O que o profissional recebe para ler. Só entra o cliente escolhido; nenhum outro aparece aqui.
async function context(env, agent, run, source, team, user) {
  const DB = env.DB;
  const today = todayLocal(env);
  const parts = [`QUEM PEDIU: ${user.name}.`, `CALENDÁRIO (use exatamente estas datas):\n${calendarText(today)}`];
  if (team.length) parts.push(`EQUIPE (id = nome):\n${team.map((t) => `${t.id} = ${t.name}`).join('\n')}`);
  const cid = run.client_id;
  if (cid) {
    const [client, contents, tasks, profiles, notes, decided] = (await DB.batch([
      DB.prepare('SELECT name, scope_type, monthly_quota, scope_notes, brand_notes, references_text, language_notes, brand_kit FROM clients WHERE id = ?').bind(cid),
      DB.prepare('SELECT title, format, status, publish_at FROM contents WHERE client_id = ? AND deleted_at IS NULL ORDER BY COALESCE(publish_at, updated_at) DESC LIMIT 25').bind(cid),
      DB.prepare("SELECT title, due_date, side FROM tasks WHERE client_id = ? AND status = 'aberta' AND due_date >= ? ORDER BY due_date LIMIT 20").bind(cid, today.slice(0, 8) + '01'),
      DB.prepare('SELECT name, network, handle FROM profiles WHERE client_id = ? AND active = 1 LIMIT 10').bind(cid),
      DB.prepare('SELECT saved_note FROM marketing_turns WHERE client_id = ? AND saved_note IS NOT NULL ORDER BY created_at DESC LIMIT 10').bind(cid),
      DB.prepare("SELECT title, status, feedback, substr(body,1,500) AS body FROM ai_deliveries WHERE client_id = ? AND agent = ? AND status != 'revisao' ORDER BY decided_at DESC LIMIT 5").bind(cid, agent.slug),
    ])).map((r) => r.results);
    const c = client[0];
    parts.push(`CLIENTE: ${c.name}`);
    const ficha = [['Contrato', c.scope_type === 'flexivel' ? 'escopo flexível' : c.monthly_quota ? `${c.monthly_quota} peças por mês` : ''], ['Escopo', c.scope_notes], ['Marca', c.brand_notes], ['Linguagem', c.language_notes], ['Referências', c.references_text],
      ['Perfis', profiles.map((p) => `${p.name} (${p.network} ${p.handle})`).join('; ')]].filter(([, v]) => clip(v || '', 1));
    if (ficha.length) parts.push(`FICHA:\n${ficha.map(([k, v]) => `- ${k}: ${clip(v, 1500)}`).join('\n')}`);
    const memory = [...await memoryLines(env, cid), ...notes.map((n) => clip(n.saved_note, 500))];
    parts.push(memory.length ? `MEMÓRIA (preferências confirmadas):\n${memory.map((m) => `- ${m}`).join('\n')}` : 'MEMÓRIA: ainda vazia. Não invente preferências do cliente.');
    const banned = await bannedWords(env, cid);
    if (banned.length) parts.push(`PALAVRAS PROIBIDAS (nem variações): ${banned.join(', ')}`);
    parts.push(contents.length ? `CONTEÚDOS RECENTES:\n${contents.map((x) => `- ${x.publish_at ? x.publish_at.slice(0, 10) : 'sem data'} | ${x.format} | ${x.status} | ${x.title}`).join('\n')}` : 'CONTEÚDOS RECENTES: nenhum.');
    if (tasks.length) parts.push(`TAREFAS ABERTAS:\n${tasks.map((t) => `- ${t.due_date} | ${t.side === 'cliente' ? 'do cliente' : 'da equipe'} | ${t.title}`).join('\n')}`);
    if (decided.length) parts.push(`SUAS ENTREGAS JÁ AVALIADAS (aprenda com elas):\n${decided.map((d) => `- ${d.status.toUpperCase()}: ${d.title}${d.feedback ? ` | Direção disse: ${clip(d.feedback, 300)}` : ''}${d.status === 'aprovado' ? ` | Trecho: ${clip(d.body, 300)}` : ''}`).join('\n')}`);
    if (agent.dados.includes('instagram')) parts.push(await instagramText(DB, cid));
    if (agent.dados.includes('marca')) parts.push(brandText(c.brand_kit));
  } else {
    parts.push('CLIENTE: nenhum escolhido. Trate como assunto geral da agência, sem citar clientes.');
  }
  // O radar é notícia de marketing: serve à agência e ao Espião, não vira pauta para o público dos outros clientes.
  const own = cid && samePlace(parts.find((x) => x.startsWith('CLIENTE: ')).slice(9), (await getAgency(env)).nome);
  if (own) parts.push('ESTE CLIENTE É A PRÓPRIA AGÊNCIA: o público são donos de empresas que podem contratar a agência.');
  if (agent.dados.includes('radar') && (!cid || own || agent.slug === 'espiao')) {
    const { results } = await DB.prepare('SELECT title, source, url, summary, published_at FROM market_news WHERE digest_date = (SELECT MAX(digest_date) FROM market_news WHERE digest_date >= ?) ORDER BY published_at DESC LIMIT 14').bind(addDays(today, -1)).all();
    parts.push(results.length ? `RADAR (notícias mais recentes):\n${results.map((n) => `- ${n.source}, ${(n.published_at || today).slice(0, 10)}: ${n.title}. ${clip(n.summary, 260)} ${n.url}`).join('\n')}` : 'RADAR: sem notícias recentes.');
  }
  if (run.routine_key) {
    // Colegas do mesmo dia (só deste cliente ou assunto geral) e o que ele mesmo já trouxe, para não repetir.
    const [mates, mine] = (await DB.batch([
      DB.prepare("SELECT d.agent, d.title, substr(d.body,1,1500) AS body FROM ai_deliveries d JOIN ai_runs r ON r.id = d.run_id WHERE r.routine_key >= ?1 AND r.routine_key < ?2 AND r.id != ?3 AND (d.client_id IS ?4 OR (?5 = 1 AND d.client_id IS NULL)) ORDER BY d.created_at LIMIT 4").bind(`${today}|`, `${today}}`, run.id, cid, own ? 1 : 0),
      DB.prepare('SELECT title, actions FROM ai_deliveries WHERE agent = ? AND client_id IS ? AND created_at >= ? ORDER BY created_at DESC LIMIT 14').bind(agent.slug, cid, addDays(today, -21)),
    ])).map((r) => r.results);
    if (mates.length) parts.push(`TRABALHO DA EQUIPE HOJE:\n${mates.map((m) => `${AGENT[m.agent].nome}, "${m.title}":\n${m.body}`).join('\n\n')}`);
    if (mine.length) parts.push(`JÁ ENTREGUE por você nas últimas semanas (traga coisas novas, não repita temas):\n${mine.map((m) => `- ${[m.title, ...parse(m.actions, []).map((a) => a.titulo)].join('; ')}`).join('\n')}`);
  }
  const { results: turns } = await DB.prepare("SELECT request, answer FROM ai_runs WHERE agent = ? AND client_id IS ? AND id != ? AND status IN ('concluido','informacao') ORDER BY created_at DESC LIMIT 5").bind(agent.slug, cid, run.id).all();
  if (turns.length) parts.push(`CONVERSA ANTERIOR:\n${turns.reverse().map((t) => `Direção: ${clip(t.request, 700)}\nVocê: ${clip(t.answer, 700)}`).join('\n')}`);
  if (source) {
    const who = source.agent === agent.slug ? 'SUA VERSÃO ANTERIOR, a refazer conforme o pedido' : `ENTREGA RECEBIDA de ${AGENT[source.agent].nome}`;
    parts.push(`${who} ("${source.title}"):\n${clip(source.body, 9000)}\n${parse(source.actions, []).map((a) => `- ${a.tipo}: ${a.titulo}${a.data ? ` (${a.data})` : ''}${a.roteiro ? ` | ${clip(a.roteiro, 400)}` : ''}`).join('\n')}`);
  }
  parts.push(`PEDIDO DA DIREÇÃO:\n${run.request}`);
  return parts.join('\n\n');
}

export async function instagramText(DB, clientId) {
  const acc = await DB.prepare('SELECT id, username, followers_count, last_sync_at FROM ig_accounts WHERE client_id = ?').bind(clientId).first();
  if (!acc) return 'INSTAGRAM: a conta deste cliente não está conectada ao Hub. Não há números.';
  const [media, days] = (await DB.batch([
    DB.prepare('SELECT posted_at, product_type, media_type, caption, permalink, views, reach, likes, comments, saved, shares FROM ig_media WHERE client_id = ? ORDER BY posted_at DESC LIMIT 20').bind(clientId),
    DB.prepare('SELECT date, followers, new_followers, reach, views, interactions FROM ig_daily WHERE account_id = ? ORDER BY date DESC LIMIT 28').bind(acc.id),
  ])).map((r) => r.results);
  const n = (v) => (v === null || v === undefined ? 'sem dado' : v);
  const sum = (k) => { const v = days.map((d) => d[k]).filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : 'sem dado'; };
  return `INSTAGRAM @${acc.username} (atualizado em ${(acc.last_sync_at || '').slice(0, 10) || 'data desconhecida'}): ${n(acc.followers_count)} seguidores. Somas dos últimos ${days.length} dias com registro: alcance ${sum('reach')}, visualizações ${sum('views')}, interações ${sum('interactions')}, novos seguidores ${sum('new_followers')}.
Posts recentes:\n${media.map((m) => `- ${m.posted_at.slice(0, 10)} | ${m.product_type || m.media_type} | "${clip(m.caption, 110).replace(/\s+/g, ' ')}" | views ${n(m.views)}, alcance ${n(m.reach)}, curtidas ${n(m.likes)}, comentários ${n(m.comments)}, salvos ${n(m.saved)}, compart. ${n(m.shares)} | ${m.permalink}`).join('\n') || '- nenhum'}`;
}

export function brandText(raw) {
  const k = parse(raw, null);
  if (!k) return 'MARCA: identidade visual ainda não cadastrada na ficha do cliente. Avise e não invente cores.';
  return `MARCA: cores ${Object.entries(k.cores || {}).map(([a, b]) => `${a} ${b}`).join(', ')}; fonte dos títulos ${k.fonte_titulo?.nome || 'não definida'}; fonte dos textos ${k.fonte_texto?.nome || 'não definida'}.`;
}

// ---------- O que a direção faz com uma entrega ----------
async function deliveryAction(ctx, id, action) {
  const { env, request, user, url } = ctx;
  const DB = env.DB;
  const d = await DB.prepare('SELECT * FROM ai_deliveries WHERE id = ?').bind(id).first();
  if (!d) notFound();
  const newest = await DB.prepare('SELECT MAX(version) AS v FROM ai_deliveries WHERE root_id = ?').bind(d.root_id).first();
  if (newest.v !== d.version) fail(409, 'Já existe uma versão mais nova desta entrega. Atualize a tela.');
  const b = await body(request);
  const decide = (status, feedback) => DB.prepare('UPDATE ai_deliveries SET status = ?, feedback = ?, decided_by = ?, decided_at = ? WHERE id = ?').bind(status, feedback, user.id, nowIso(), d.id).run();

  if (action === 'aprovar') { await decide('aprovado', d.feedback); return json({ ok: true }); }
  if (action === 'reprovar') {
    const why = clip(b.motivo, 1500);
    await decide('reprovado', why);
    if (b.lembrar && why && d.client_id) await addMemory(env, { clientId: d.client_id, category: 'criativa', text: why.slice(0, 600), source: 'correcao', agent: d.agent, userId: user.id });
    return json({ ok: true });
  }
  if (action === 'ajustar') {
    const what = clip(b.pedido, 4000);
    if (!what) fail(400, 'Diga o que precisa mudar.');
    if (b.lembrar && d.client_id) await addMemory(env, { clientId: d.client_id, category: 'criativa', text: what.slice(0, 600), source: 'correcao', agent: d.agent, userId: user.id });
    return json(await startRun(ctx, await loadAgent(DB, AGENT[d.agent]), { clientId: d.client_id, text: what, mode: 'trabalho', fromDelivery: d.id }));
  }
  if (action === 'encaminhar') {
    const to = AGENT[b.para];
    if (!to || to.slug === d.agent) fail(400, 'Escolha para quem encaminhar.');
    const what = clip(b.pedido, 4000) || 'Dê continuidade a este trabalho dentro da sua função.';
    return json({ ...(await startRun(ctx, await loadAgent(DB, to), { clientId: d.client_id, text: what, mode: 'trabalho', fromDelivery: d.id, fromAgent: d.agent })), para: to.slug });
  }
  if (action === 'tarefa') {
    if (!isDate(b.data)) fail(400, 'Escolha a data da tarefa.');
    const title = clip(b.titulo, 200) || d.title;
    const r = await callApi(env, url, user, 'POST', '/tasks', null, { title, due_date: b.data, client_id: d.client_id, assignee_id: b.responsavel_id || null, notes: clip(d.body, 1900) });
    await addCreated(DB, d.id, [{ tipo: 'tarefa', titulo: title, id: r.id, data: b.data }]);
    return json({ ok: true });
  }
  if (action === 'criar') return createItems(env, url, user, d, b);
  return null;
}

const addCreated = (DB, id, items) => DB.prepare("UPDATE ai_deliveries SET created = (SELECT json_group_array(json(value)) FROM (SELECT value FROM json_each(created) UNION ALL SELECT value FROM json_each(?))) WHERE id = ?").bind(JSON.stringify(items), id).run();

// Cria no Hub só o que a pessoa conferiu, pelas mesmas rotas (e regras) das telas, sempre no cliente da entrega.
async function createItems(env, url, user, d, b) {
  const DB = env.DB;
  const { results: team } = await DB.prepare("SELECT id FROM users WHERE role != 'cliente' AND active = 1").all();
  const clean = (list) => sanitize((Array.isArray(list) ? list : []).map((a) => ({ ...a, cliente_id: d.client_id })), { clients: d.client_id ? [{ id: d.client_id }] : [], team }, todayLocal(env));
  const items = clean(b.acoes);
  const left = clean(b.restantes); // desmarcados: continuam na entrega para criar depois
  if (!items.length) fail(400, 'Marque pelo menos um item para criar.');
  if (!d.client_id && items.some((a) => a.tipo === 'post')) fail(400, 'Um post precisa de cliente.');
  // Trava contra toque duplo: só o primeiro pedido esvazia a lista de propostas.
  const lock = await DB.prepare("UPDATE ai_deliveries SET actions = '[]' WHERE id = ? AND actions = ? AND actions != '[]'").bind(d.id, d.actions).run();
  if (!lock.meta?.changes) fail(409, 'Os itens desta entrega já foram criados no Hub.');
  const created = [];
  for (const a of items) {
    try {
      const r = a.tipo === 'post'
        ? await callApi(env, url, user, 'POST', '/contents', null, { client_id: d.client_id, title: a.titulo, format: a.formato, briefing: a.roteiro, caption: a.legenda, publish_at: a.data ? `${a.data}T${a.hora || '10:00'}` : null })
        : await callApi(env, url, user, 'POST', '/tasks', null, { title: a.titulo, due_date: a.data, due_time: a.hora || '', due_time_end: a.hora_fim || '', client_id: d.client_id, side: a.para_cliente ? 'cliente' : 'equipe', assignee_id: a.responsavel_id, notes: a.notas });
      created.push({ tipo: a.tipo, titulo: a.titulo, id: r.id, data: a.data });
    } catch (e) { left.push(a); created.push({ tipo: a.tipo, titulo: a.titulo, erro: clip(e?.message, 200) || 'Não foi possível criar.' }); }
  }
  const ok = created.filter((c) => c.id);
  if (!ok.length) { // nada foi criado: devolve as propostas para tentar de novo
    await DB.prepare('UPDATE ai_deliveries SET actions = ? WHERE id = ?').bind(d.actions, d.id).run();
    return json({ ok: 0, created });
  }
  await addCreated(DB, d.id, ok);
  await DB.prepare("UPDATE ai_deliveries SET status = 'aprovado', actions = ?, decided_by = ?, decided_at = ? WHERE id = ?").bind(JSON.stringify(left), user.id, nowIso(), d.id).run();
  return json({ ok: ok.length, created });
}

// ---------- Para o assistente conectado (Claude ou ChatGPT da própria administradora, pelo conector MCP) ----------
export async function clientKnowledge(env, clientId) {
  const c = await env.DB.prepare('SELECT name, scope_type, monthly_quota, scope_notes, brand_notes, references_text, language_notes, brand_kit FROM clients WHERE id = ?').bind(clientId).first();
  if (!c) notFound();
  return { cliente: c.name, contrato: c.scope_type === 'flexivel' ? 'escopo flexível' : c.monthly_quota ? `${c.monthly_quota} peças por mês` : '', escopo: c.scope_notes || '', marca: c.brand_notes || '', linguagem: c.language_notes || '',
    referencias: c.references_text || '', identidade: brandText(c.brand_kit), memoria: await memoryLines(env, clientId), palavras_proibidas: await bannedWords(env, clientId) };
}
// Material feito fora do Hub entra como entrega "Esperando você": nada é criado sem a aprovação na tela.
export async function receiveDelivery(env, user, { agent, clientId, title, text, posts, tasks }) {
  const DB = env.DB;
  if (!AGENT[agent]) fail(400, `Profissional inválido. Use um destes: ${AGENTS.map((a) => a.slug).join(', ')}.`);
  if (clientId && !(await DB.prepare('SELECT id FROM clients WHERE id = ? AND active = 1').bind(clientId).first())) fail(400, 'Este cliente não está ativo.');
  const team = (await DB.prepare("SELECT id FROM users WHERE role != 'cliente' AND active = 1").all()).results;
  const list = (items, tipo) => (Array.isArray(items) ? items : []).map((a) => ({ ...a, tipo, cliente_id: clientId }));
  const actions = sanitize([...(clientId ? list(posts, 'post') : []), ...list(tasks, 'tarefa')], { clients: clientId ? [{ id: clientId }] : [], team }, todayLocal(env));
  const full = String(text || '').trim();
  if (full.length > 16000) fail(400, 'O texto passa de 16.000 caracteres. Divida em mais de uma entrega.');
  if (!clip(title, 160)) fail(400, 'Dê um título à entrega.');
  if (!full && !actions.length) fail(400, 'Envie o texto da entrega, os posts ou as tarefas.');
  const alerts = clientId ? findBanned(JSON.stringify([title, full, actions]), await bannedWords(env, clientId)) : [];
  const runId = uid(), id = uid(), now = nowIso();
  await DB.batch([
    DB.prepare("INSERT INTO ai_runs (id, agent, client_id, user_id, mode, request, status, answer, ia, created_at, finished_at) VALUES (?, ?, ?, ?, 'trabalho', ?, 'concluido', ?, 'Assistente conectado', ?, ?)")
      .bind(runId, agent, clientId, user.id, clip(title, 160), 'Entrega recebida do seu assistente conectado. Confira antes de aprovar.', now, now),
    DB.prepare('INSERT INTO ai_deliveries (id, run_id, root_id, version, agent, client_id, title, body, actions, alerts, created_at) VALUES (?1, ?2, ?1, 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
      .bind(id, runId, agent, clientId, clip(title, 160), full, JSON.stringify(actions), JSON.stringify(alerts), now),
  ]);
  return { id, alerts, itens: actions.length };
}
