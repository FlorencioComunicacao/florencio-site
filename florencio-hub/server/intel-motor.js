// Radar de Inteligência, parte 2: quem gera os relatórios. Uma geração é uma sequência de etapas guardadas no banco:
// pesquisa → plano de cada cliente (um pedido por cliente, sem misturar dados) → direção.
// Se algo cair no meio, a próxima rodada continua de onde parou. Índices únicos impedem relatório, etapa ou tarefa em dobro.
import { addDays, fail, localParts, nowIso, uid, weekday } from './lib.js';
import { askAI } from './ia.js';
import { calendarText } from './assistente.js';
import { brandPrompt } from './agencia.js';
import { MODEL as FREE_MODEL, brandText, honest, instagramText } from './colaboradores.js';
import { bannedWords, findBanned, memoryLines } from './memoria.js';
import { collectNews, pickNews } from './mercado.js';
import { generateRoutineTasks } from './data.js';
import { notifyAdmins } from './avisos.js';
import { FREE_NEWS, PROMPTS, RULES, SCHEMAS, aiError, cancelAI, capped, checkNews, checkTrends, clip, costOf, guessCost, pickModel, pollAI, readResponse, requestFor, scrub, similar, startAI, toReport, toSuggestions, urlKey } from './intel-ia.js';

const MAX_TRIES = 3;
const PARALLEL = 4;               // clientes ao mesmo tempo na OpenAI
const LOCK_MS = 3 * 60 * 1000;
const SLOW_MS = 15 * 60 * 1000;   // pedido que passou disso é cancelado e refeito
export const MAX_CLIENTS = 20;
export const parse = (v, d) => { try { return JSON.parse(v || '') ?? d; } catch { return d; } };
const later = (ms) => new Date(Date.now() + ms).toISOString();
export const EDITIONS = { manha: 'Radar da manhã', tarde: 'Radar da tarde' };

// ---------- Configuração e consumo ----------
export async function settings(DB) {
  const r = await DB.prepare('SELECT * FROM intel_config WHERE id = 1').first();
  return { active: r ? !!r.active : true, hora_manha: r?.hora_manha || '08:00', hora_tarde: r?.hora_tarde || '14:00', fim_de_semana: r ? !!r.fim_de_semana : true,
    model: pickModel(r?.model), limit_usd: r?.limit_usd ?? 20, max_runs: r?.max_runs ?? 6, max_buscas: r?.max_buscas ?? 10, fora: parse(r?.fora, []), ritmo: parse(r?.ritmo, null) };
}
export const blocksOf = (cfg, date) => (cfg.ritmo?.blocos || []).filter((b) => b.dias.includes(weekday(date)));

// O dia em passos. Os horários vêm da rotina e as tarefas com hora marcada vêm da agenda; a IA só escreve o que fazer em cada um.
// Se a IA falhar ou pular um horário, ele aparece assim mesmo, com o nome do bloco: a rotina nunca some.
export function planDay({ blocks, lines = [], tasks = [], left = [], now = '00:00' }) {
  const out = [], timed = tasks.filter((t) => t.due_time), pool = tasks.filter((t) => !t.due_time);
  const add = (x) => { if (!out.some((y) => (x.task_id && y.task_id === x.task_id) || (y.hora === x.hora && y.texto === x.texto) || (x.texto.length > 12 && similar(y.texto, x.texto)))) out.push(x); };
  const ofTask = (t, hora, bloco) => ({ hora, texto: t.title, client_id: t.client_id || '', bloco, task_id: t.id || '' });
  timed.filter((t) => t.due_time >= now).forEach((t) => add(ofTask(t, t.due_time, 'Compromisso')));
  if (blocks.length) fromNow(blocks, now).forEach((b) => {
    const l = lines.find((x) => x.hora === b.hora), vague = !l || similar(l.texto, b.nome);
    if (!vague) {
      // A linha fala de uma tarefa da agenda: ficam ligadas.
      const i = pool.findIndex((t) => similar(t.title, l.texto) && (t.client_id || '') === (l.client_id || ''));
      return out.push({ hora: b.hora, texto: l.texto, client_id: l.client_id || '', bloco: b.nome, task_id: i < 0 ? '' : pool.splice(i, 1)[0].id });
    }
    // Horário sem nada concreto: entra a tarefa mais atrasada. No tempo da agência, primeiro as que não são de cliente.
    if (!FIXED.test(b.nome) && pool.length) {
      const own = /agência|agencia/i.test(b.nome) ? pool.findIndex((t) => !t.client_id) : -1;
      return out.push(ofTask(pool.splice(Math.max(own, 0), 1)[0], b.hora, b.nome));
    }
    out.push({ hora: b.hora, texto: b.nome, client_id: '', bloco: b.nome });
  });
  else lines.forEach((l) => add({ ...l, bloco: '' }));
  out.sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));
  left.forEach((l) => add({ hora: '', texto: l.text, client_id: l.client_id || '', bloco: 'Ficou para trás', task_id: l.task_id || '' }));
  return out.slice(0, 18);
}
const FIXED = /almo[cç]o|pausa|fechar o dia|ver o dia/i;
// Da hora atual em diante, contando o horário que já começou e ainda está valendo.
export const fromNow = (blocks, now) => blocks.slice(Math.max(0, blocks.filter((b) => b.hora <= now).length - 1));
// Clientes ativos do banco (sem os de demonstração). Um cliente novo entra sozinho.
export async function radarClients(DB, cfg) {
  const { results } = await DB.prepare('SELECT id, name FROM clients WHERE active = 1 AND is_demo = 0 ORDER BY name').all();
  return results.filter((c) => !cfg.fora.includes(c.id));
}
export async function monthUsage(env, month = localParts(env).date.slice(0, 7)) {
  return env.DB.prepare(`SELECT COALESCE(SUM(usd),0) AS usd, COALESCE(SUM(tokens_in),0) AS tokens_in, COALESCE(SUM(tokens_out),0) AS tokens_out, COALESCE(SUM(searches),0) AS searches,
    COUNT(*) AS calls, COUNT(DISTINCT run_id) AS runs FROM intel_usage WHERE month = ? AND provider = 'openai'`).bind(month).first();
}
const addUsage = (env, run, step, provider, model, u) => env.DB.prepare('INSERT INTO intel_usage (id, run_id, step, month, provider, model, tokens_in, tokens_out, searches, usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(uid(), run.id, step.kind, localParts(env).date.slice(0, 7), provider, model, u.input || 0, u.output || 0, u.searches || 0, provider === 'openai' ? costOf(model, u) : 0, nowIso()).run();

// ---------- Abrir uma geração ----------
// Qual edição está na hora. Depois das 21h não começa mais nada.
export function dueEdition(time, date, cfg) {
  if (!cfg.active || time >= '21:00' || (!cfg.fim_de_semana && [0, 6].includes(weekday(date)))) return null;
  if (time >= cfg.hora_tarde) return 'tarde';
  return time >= cfg.hora_manha ? 'manha' : null;
}

export async function openRun(env, { edition, origem, userId = null }) {
  const DB = env.DB;
  const auto = origem === 'agenda';
  const { date } = localParts(env);
  const cfg = await settings(DB);
  const provider = env.OPENAI_API_KEY ? 'openai' : env.AI ? 'gratis' : '';
  const old = await DB.prepare('SELECT * FROM intel_reports WHERE date = ? AND edition = ?').bind(date, edition).first();
  if (auto && old) return null;
  if (!provider) { if (auto) return null; fail(503, 'A IA precisa estar ativada no servidor.'); }
  if (old) {
    const going = await DB.prepare("SELECT id FROM intel_runs WHERE report_id = ? AND status = 'ativa'").bind(old.id).first();
    if (going) return { report: old.id, run: going.id, ja: true };
    if (origem === 'manual' && ['pronto', 'parcial'].includes(old.status)) fail(409, 'Este relatório já existe. Use Atualizar para buscar novidades.', { report: old.id });
  } else if (origem === 'atualizar') fail(400, 'Ainda não há relatório para atualizar. Use Gerar agora.');
  if (!auto) {
    const day = await DB.prepare('SELECT COUNT(*) AS n FROM intel_runs r JOIN intel_reports p ON p.id = r.report_id WHERE p.date = ?').bind(date).first();
    if (day.n >= cfg.max_runs) fail(429, `O limite de ${cfg.max_runs} gerações por dia foi atingido. Você pode mudar isso em Configurar.`);
  }
  const model = provider === 'openai' ? cfg.model : '';
  const now = nowIso(), rid = old?.id || uid(), run = uid();
  if (provider === 'openai') {
    const { usd } = await monthUsage(env);
    if (usd + guessCost(model, 'pesquisa', edition, cfg.max_buscas) > cfg.limit_usd) {
      const text = `O limite de US$ ${cfg.limit_usd} deste mês foi atingido. Nenhuma geração nova começa até você aumentar o limite ou o mês virar.`;
      if (!auto) fail(409, text);
      await DB.prepare("INSERT OR IGNORE INTO intel_reports (id, date, edition, status, error, created_at, finished_at) VALUES (?, ?, ?, 'limite', ?, ?, ?)").bind(rid, date, edition, text, now, now).run();
      return null;
    }
  }
  await generateRoutineTasks(env);
  const clients = (await radarClients(DB, cfg)).slice(0, MAX_CLIENTS);
  const step = (kind, clientId = '') => DB.prepare('INSERT INTO intel_steps (id, run_id, kind, client_id) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM intel_runs WHERE id = ?)').bind(uid(), run, kind, clientId, run);
  // Tudo num lote só: ou a geração nasce inteira, ou não nasce. No automático, só quem criou o relatório cria a geração.
  await DB.batch([
    DB.prepare('INSERT OR IGNORE INTO intel_reports (id, date, edition, created_at) VALUES (?, ?, ?, ?)').bind(rid, date, edition, now),
    DB.prepare(`INSERT OR IGNORE INTO intel_runs (id, report_id, origem, provider, model, user_id, started_at) SELECT ?1, p.id, ?2, ?3, ?4, ?5, ?6 FROM intel_reports p WHERE p.date = ?7 AND p.edition = ?8 AND (?2 != 'agenda' OR p.id = ?9)`)
      .bind(run, origem, provider, model, userId, now, date, edition, rid),
    step('pesquisa'), ...clients.map((c) => step('cliente', c.id)), step('direcao'),
    DB.prepare("UPDATE intel_reports SET status = 'gerando', error = '' WHERE id = (SELECT report_id FROM intel_runs WHERE id = ?)").bind(run),
  ]);
  const made = await DB.prepare("SELECT id, report_id FROM intel_runs WHERE status = 'ativa' AND (id = ?1 OR report_id = ?2) ORDER BY id = ?1 DESC LIMIT 1").bind(run, rid).first();
  return made ? { report: made.report_id, run: made.id, ja: made.id !== run } : null;
}

export async function cancelRun(env, reportId) {
  const run = await env.DB.prepare("SELECT * FROM intel_runs WHERE report_id = ? AND status = 'ativa'").bind(reportId).first();
  if (!run) fail(409, 'Este relatório não está sendo gerado agora.');
  const { results } = await env.DB.prepare("SELECT response_id FROM intel_steps WHERE run_id = ? AND status = 'rodando' AND response_id != ''").bind(run.id).all();
  if (env.OPENAI_API_KEY) await Promise.all(results.map((s) => cancelAI(env, s.response_id)));
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE intel_steps SET status = 'erro', error = 'Cancelada', finished_at = ? WHERE run_id = ? AND status IN ('fila','rodando')").bind(now, run.id),
    env.DB.prepare("UPDATE intel_runs SET status = 'cancelada', finished_at = ? WHERE id = ?").bind(now, run.id),
    env.DB.prepare("UPDATE intel_reports SET status = CASE WHEN revision > 0 THEN 'pronto' ELSE 'erro' END, error = 'A geração foi cancelada.' WHERE id = ?").bind(reportId),
  ]);
}

// ---------- Rodada ----------
// Chamado pelos agendamentos (11h e 17h UTC, e a cada 2 minutos para continuar o que está aberto e respeitar horários mudados na tela).
export async function radarTick(env, now = new Date(), { wait = 20000, rounds = 4 } = {}) {
  const { date, time } = localParts(env, now);
  const edition = dueEdition(time, date, await settings(env.DB));
  if (edition && !(await env.DB.prepare('SELECT 1 AS x FROM intel_reports WHERE date = ? AND edition = ?').bind(date, edition).first())) await openRun(env, { edition, origem: 'agenda' });
  for (let i = 0; i < rounds; i++) {
    const r = await advance(env);
    if (!r.ativa) return r;
    if (r.esperando && i < rounds - 1) await new Promise((ok) => setTimeout(ok, wait));
  }
  return { ativa: true };
}

// Dá um passo na geração aberta. A trava impede duas rodadas de mexerem na mesma geração ao mesmo tempo.
export async function advance(env) {
  const DB = env.DB;
  const run = await DB.prepare(`SELECT r.*, p.date, p.edition, p.data AS report_data, p.revision, p.created_at AS report_created FROM intel_runs r JOIN intel_reports p ON p.id = r.report_id
    WHERE r.status = 'ativa' ORDER BY r.lock_until < ? DESC, r.started_at LIMIT 1`).bind(nowIso()).first();
  if (!run) return { ativa: false };
  const mine = later(LOCK_MS);
  const got = await DB.prepare("UPDATE intel_runs SET lock_until = ? WHERE id = ? AND status = 'ativa' AND lock_until = ? AND lock_until < ?").bind(mine, run.id, run.lock_until, nowIso()).run();
  if (!got.meta?.changes) return { ativa: true, esperando: true };
  try { return await move(env, run); } catch (e) {
    console.error('Radar de Inteligência', run.id, e && e.stack);
    return { ativa: true, esperando: true };
  } finally { await DB.prepare("UPDATE intel_runs SET lock_until = '' WHERE id = ? AND lock_until = ?").bind(run.id, mine).run(); }
}

const stepsOf = async (DB, runId) => (await DB.prepare("SELECT * FROM intel_steps WHERE run_id = ? ORDER BY CASE kind WHEN 'pesquisa' THEN 0 WHEN 'cliente' THEN 1 ELSE 2 END, rowid").bind(runId).all()).results;
const over = (s) => s.status === 'pronto' || s.status === 'erro';

async function move(env, run) {
  const DB = env.DB;
  let steps = await stepsOf(DB, run.id);
  const cfg = await settings(DB);
  let moved = false;

  // 1. Busca o que já ficou pronto.
  for (const s of steps.filter((x) => x.status === 'rodando')) {
    const age = Date.now() - Date.parse(s.started_at || 0);
    if (!s.response_id) { if (age > LOCK_MS) { await failStep(env, run, s, { text: 'A etapa foi interrompida.' }); moved = true; } continue; }
    let r;
    try { r = await pollAI(env, s.response_id); } catch (e) {
      if (e?.status === 404 || age > SLOW_MS) { await failStep(env, run, s, { text: 'O pedido se perdeu na OpenAI.' }); moved = true; }
      continue; // falha de rede ao consultar não gasta tentativa: a próxima rodada pergunta de novo
    }
    if (['queued', 'in_progress'].includes(r.status)) {
      if (age > SLOW_MS) { await cancelAI(env, s.response_id); await failStep(env, run, s, { text: 'A OpenAI demorou demais.' }); moved = true; }
      continue;
    }
    moved = true;
    const read = readResponse(r);
    if (read.usage.input || read.usage.output) await addUsage(env, run, s, 'openai', run.model, read.usage);
    if (read.problem) { await failStep(env, run, s, r.error ? aiError(r.error) : { text: read.problem }); continue; }
    await accept(env, run, s, read.data, read.urls).catch((e) => { console.error('Radar: gravar', e && e.stack); return failStep(env, run, s, { text: 'Não consegui guardar a resposta.' }); });
  }

  // 2. Começa o que já pode começar.
  if (moved) steps = await stepsOf(DB, run.id);
  const now = nowIso();
  const can = (s) => s.status === 'fila' && s.next_at <= now && (s.kind === 'pesquisa' || (s.kind === 'cliente' ? over(steps[0]) : steps.every((x) => x === s || over(x))));
  const running = steps.filter((s) => s.status === 'rodando');
  const free = run.provider === 'gratis';
  const next = steps.filter(can).slice(0, free ? 1 : Math.max(0, PARALLEL - running.length));
  if (next.length && !free) {
    let spent = (await monthUsage(env)).usd + running.reduce((n, s) => n + guessCost(run.model, s.kind, run.edition, cfg.max_buscas), 0);
    for (const s of next) {
      const cost = guessCost(run.model, s.kind, run.edition, cfg.max_buscas);
      if (spent + cost > cfg.limit_usd) {
        await DB.prepare("UPDATE intel_steps SET status = 'erro', error = ?, finished_at = ? WHERE run_id = ? AND status = 'fila'").bind(LIMIT_TEXT, nowIso(), run.id).run();
        moved = true;
        break;
      }
      spent += cost;
      await begin(env, run, s, cfg);
      moved = true;
    }
  } else if (next.length) { await begin(env, run, next[0], cfg); moved = true; }

  // 3. Terminou?
  if (moved) steps = await stepsOf(DB, run.id);
  if (steps.every(over)) { await finish(env, run, steps); return { ativa: false, pronto: run.report_id }; }
  return { ativa: true, esperando: !free || !steps.some((s) => s.status === 'fila' && s.next_at <= nowIso()) };
}
const LIMIT_TEXT = 'O limite de gasto do mês foi atingido.';

async function failStep(env, run, s, why) {
  const DB = env.DB;
  if (why.fatal && run.provider === 'openai' && env.AI) {
    // Problema na conta, não no pedido: segue com a IA gratuita e deixa isso escrito no relatório.
    run.provider = 'gratis';
    await DB.batch([
      DB.prepare("UPDATE intel_runs SET provider = 'gratis', aviso = ? WHERE id = ?").bind(`${why.text} Este relatório foi feito com a IA gratuita.`, run.id),
      DB.prepare("UPDATE intel_steps SET status = 'fila', response_id = '', next_at = '' WHERE run_id = ? AND status = 'rodando'").bind(run.id),
    ]);
    return;
  }
  const last = why.fatal || s.tries >= MAX_TRIES;
  await DB.prepare("UPDATE intel_steps SET status = ?, response_id = '', error = ?, next_at = ?, finished_at = ? WHERE id = ?")
    .bind(last ? 'erro' : 'fila', why.text, last ? '' : later(s.tries * s.tries * 60000), last ? nowIso() : null, s.id).run();
}

async function begin(env, run, s, cfg) {
  const DB = env.DB;
  const took = await DB.prepare("UPDATE intel_steps SET status = 'rodando', tries = tries + 1, started_at = ?, error = '', response_id = '' WHERE id = ? AND status = 'fila'").bind(nowIso(), s.id).run();
  if (!took.meta?.changes) return;
  s.tries++;
  try {
    const job = await BUILD[s.kind](env, run, s);
    if (job.keep) await DB.prepare('UPDATE intel_steps SET data = ? WHERE id = ?').bind(JSON.stringify(job.keep), s.id).run();
    s.data = JSON.stringify(job.keep || {});
    const system = await brandPrompt(env, `${job.system}\n\n${RULES}`);
    if (run.provider === 'openai') {
      const r = await startAI(env, requestFor(s.kind, run.model, { system, user: job.user }, { searches: cfg.max_buscas, timezone: env.TIMEZONE || 'America/Sao_Paulo' }));
      if (!r?.id) throw new Error('sem número do pedido');
      await DB.prepare('UPDATE intel_steps SET response_id = ? WHERE id = ?').bind(r.id, s.id).run();
      return;
    }
    const meta = { exigente: true, prazo: 120000, maximo: 4500 };
    const own = Object.assign(Object.create(env), { AI_USER: null }); // o Radar tem limite próprio: nunca usa a conta ligada em "Conectar IA"
    const data = job.empty || await askAI(own, [{ role: 'system', content: `${system}\nResponda somente com o JSON pedido, compacto, numa linha só, sem quebras de linha entre os campos.` }, { role: 'user', content: job.user }], capped(job.schema || SCHEMAS[s.kind]), FREE_MODEL, meta);
    await addUsage(env, run, s, 'gratis', FREE_MODEL, { output: meta.tokens || 0 });
    await accept(env, run, s, data, []);
  } catch (e) {
    if (!e?.status) console.error('Radar de Inteligência', s.kind, e && e.stack);
    if (run.provider === 'openai') return failStep(env, run, s, aiError(e));
    return failStep(env, run, s, { fatal: /cota gratuita/i.test(e?.message || ''), text: /não respondeu agora/.test(e?.message || '') ? 'A IA gratuita não respondeu a tempo.' : e?.status ? e.message : 'A IA não respondeu a este pedido.' });
  }
}

// ---------- O que a IA recebe ----------
const day = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const teamOf = async (DB) => (await DB.prepare("SELECT id, name FROM users WHERE role != 'cliente' AND active = 1 AND deleted_at IS NULL ORDER BY name LIMIT 30").all()).results.map((t, i) => ({ ...t, ref: `E${i + 1}` }));
const newsOf = async (DB, reportId) => (await DB.prepare('SELECT url, source, title, summary, why, category, published_at FROM intel_news WHERE report_id = ? ORDER BY created_at DESC, oficial DESC, published_at DESC LIMIT 14').bind(reportId).all()).results;
const newsText = (news) => (news.length ? news.map((n) => `- [${n.published_at ? day(n.published_at) : 'sem data'}] ${n.source}: ${n.title}. ${n.why || clip(n.summary, 200)} ${n.url}`).join('\n') : 'nenhuma notícia conferida');
const morningOf = (DB, run) => (run.edition === 'tarde' ? DB.prepare("SELECT id, data, finished_at FROM intel_reports WHERE date = ? AND edition = 'manha' AND revision > 0").bind(run.date).first() : null);

const BUILD = {
  async pesquisa(env, run) {
    const DB = env.DB;
    const { results: seen } = await DB.prepare('SELECT n.url_key, n.title FROM intel_news n JOIN intel_reports p ON p.id = n.report_id WHERE p.date >= ? ORDER BY n.created_at DESC LIMIT 200').bind(addDays(run.date, -7)).all();
    const keys = new Set(seen.map((n) => n.url_key));
    const feeds = pickNews((await collectNews()).filter((n) => !keys.has(urlKey(n.url)))).map(({ url, source, title, published_at, excerpt }) => ({ url, source, title, published_at, excerpt: clip(excerpt, 260) }));
    const keep = { feeds: feeds.map(({ excerpt, ...f }) => f) };
    const head = `HOJE: ${run.date}, ${localParts(env).time} (horário de Brasília). Edição da ${run.edition === 'tarde' ? 'TARDE' : 'MANHÃ'}.`;
    const before = seen.length ? `\n\nJÁ PUBLICADAS NO RADAR (não repita):\n${seen.slice(0, 40).map((n) => `- ${n.title}`).join('\n')}` : '';
    if (run.provider === 'gratis') {
      return { keep, schema: FREE_NEWS, system: PROMPTS.gratis, empty: feeds.length ? null : { noticias: [], tendencias: [], sem_novidade: 'As fontes públicas do Hub não trouxeram notícias novas.' },
        user: `${head}\n\nNOTÍCIAS:\n${feeds.map((f, i) => `${i + 1}. [${f.published_at ? f.published_at.slice(0, 10) : 'sem data'}] ${f.source}: ${f.title}. ${f.excerpt}`).join('\n')}${before}` };
    }
    // A pesquisa sai para a internet: não leva nome nem dado de cliente, só os temas de público e objetivo já registrados na memória.
    const { results: topics } = await DB.prepare(`SELECT m.text, c.name FROM ai_memories m JOIN clients c ON c.id = m.client_id JOIN intel_steps s ON s.client_id = c.id AND s.run_id = ? WHERE m.category IN ('publico','objetivos') ORDER BY m.updated_at DESC LIMIT 12`).bind(run.id).all();
    const hide = (t, name) => String(name).split(/\s+/).filter((w) => w.length > 2).reduce((x, w) => x.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…'), scrub(t));
    return { keep, system: PROMPTS.pesquisa,
      user: `${head}${topics.length ? `\n\nPÚBLICOS E OBJETIVOS ATENDIDOS PELA AGÊNCIA (para saber o que é útil):\n${topics.map((t) => `- ${clip(hide(t.text, t.name), 220)}`).join('\n')}` : ''}${feeds.length ? `\n\nPISTAS que o Hub já coletou (você pode usar, com este endereço):\n${feeds.map((f) => `- [${f.published_at ? f.published_at.slice(0, 10) : 'sem data'}] ${f.source}: ${f.title} ${f.url}`).join('\n')}` : ''}${before}` };
  },

  async cliente(env, run, s) {
    const DB = env.DB, cid = s.client_id;
    const c = await DB.prepare('SELECT name, scope_type, monthly_quota, scope_notes, brand_notes, references_text, language_notes, brand_kit FROM clients WHERE id = ?').bind(cid).first();
    const [team, morning, news, memory, banned, insta] = [await teamOf(DB), await morningOf(DB, run), await newsOf(DB, run.report_id), await memoryLines(env, cid, 80), await bannedWords(env, cid), await instagramText(DB, cid)];
    const [contents, tasks, waiting, asked, past, profiles, month] = (await DB.batch([
      DB.prepare('SELECT title, format, status, publish_at, updated_at FROM contents WHERE client_id = ? AND deleted_at IS NULL ORDER BY COALESCE(publish_at, updated_at) DESC LIMIT 40').bind(cid),
      DB.prepare("SELECT t.title, t.due_date, t.due_time, t.side, t.status, t.done_at, u.name AS who FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.client_id = ? AND ((t.status = 'aberta' AND t.due_date BETWEEN ? AND ?) OR (t.status = 'feita' AND t.done_at >= ?)) ORDER BY t.due_date LIMIT 40").bind(cid, addDays(run.date, -45), addDays(run.date, 14), addDays(run.date, -2)),
      DB.prepare("SELECT c.title, v.created_at FROM versions v JOIN contents c ON c.id = v.content_id WHERE c.client_id = ? AND c.deleted_at IS NULL AND v.status = 'pendente' ORDER BY v.created_at LIMIT 15").bind(cid),
      DB.prepare("SELECT c.title, v.status, v.decision_note FROM versions v JOIN contents c ON c.id = v.content_id WHERE c.client_id = ? AND v.status IN ('aprovado','ajustes') AND v.decided_at IS NOT NULL ORDER BY v.decided_at DESC LIMIT 12").bind(cid),
      DB.prepare("SELECT id, report_id, title, kind, status, reason FROM intel_suggestions WHERE client_id = ? AND created_at >= ? AND status != 'substituida' ORDER BY created_at DESC LIMIT 60").bind(cid, addDays(run.date, -30)),
      DB.prepare('SELECT name, network, handle FROM profiles WHERE client_id = ? AND active = 1 LIMIT 10').bind(cid),
      DB.prepare('SELECT COUNT(*) AS n FROM contents WHERE client_id = ? AND deleted_at IS NULL AND substr(publish_at, 1, 7) = ?').bind(cid, run.date.slice(0, 7)),
    ])).map((r) => r.results);
    // Numa atualização, o que ainda não foi decidido vai ser trocado: não conta como repetido.
    const kept = past.filter((p) => !(p.report_id === run.report_id && p.status === 'nova'));
    const full = run.edition === 'manha' || !morning;
    const T = [`HOJE: ${run.date}, ${localParts(env).time}.`, `CALENDÁRIO:\n${calendarText(run.date)}`, `EQUIPE (id = nome):\n${team.map((t) => `${t.ref} = ${t.name}`).join('\n') || 'só a direção'}`, `CLIENTE: ${c.name}`];
    const ficha = [['Contrato', c.scope_type === 'flexivel' ? 'escopo flexível' : c.monthly_quota ? `${c.monthly_quota} peças por mês; ${month[0]?.n || 0} já têm data neste mês` : 'quantidade não cadastrada'], ['Escopo', c.scope_notes], ['Marca e posicionamento', c.brand_notes], ['Linguagem', c.language_notes], ['Referências', c.references_text], ['Perfis', profiles.map((p) => `${p.name} (${p.network} ${p.handle})`).join('; ')]].filter(([, v]) => clip(v || '', 1));
    T.push(`FICHA:\n${ficha.map(([k, v]) => `- ${k}: ${clip(v, 1500)}`).join('\n')}`, brandText(c.brand_kit));
    T.push(memory.length ? `MEMÓRIA (decisões e preferências confirmadas pela direção):\n${memory.map((m) => `- ${m}`).join('\n')}` : 'MEMÓRIA: vazia. Não invente preferências; coloque em a_confirmar o que falta saber.');
    if (banned.length) T.push(`PALAVRAS PROIBIDAS (nem variações): ${banned.join(', ')}`);
    T.push(`CONTEÚDOS (histórico e calendário):\n${contents.map((x) => `- ${x.publish_at ? day(x.publish_at) : 'sem data'} | ${x.format} | ${x.status} | ${x.title}`).join('\n') || '- nenhum'}`);
    T.push(`TAREFAS:\n${tasks.map((t) => `- ${day(t.due_date)}${t.due_time ? ` ${t.due_time}` : ''} | ${t.side === 'cliente' ? 'do cliente' : t.who || 'sem responsável'} | ${t.status === 'feita' ? 'FEITA' : t.due_date < run.date ? 'ATRASADA' : 'aberta'} | ${t.title}`).join('\n') || '- nenhuma'}`);
    T.push(`APROVAÇÕES esperando o cliente:\n${waiting.map((w) => `- ${w.title} (enviado em ${day(w.created_at)})`).join('\n') || '- nenhuma'}`);
    if (asked.length) T.push(`APROVADO E AJUSTADO PELO CLIENTE:\n${asked.map((a) => `- ${a.status === 'aprovado' ? 'aprovou' : 'pediu ajuste em'}: ${a.title}${a.decision_note ? ` | disse: ${clip(a.decision_note, 200)}` : ''}`).join('\n')}`);
    if (kept.length) T.push(`JÁ SUGERIDO PELO RADAR (não repita; o que foi descartado não combina com o cliente):\n${kept.map((p) => `- ${p.kind}, ${p.status}: ${p.title}${p.reason ? ` | motivo: ${clip(p.reason, 160)}` : ''}`).join('\n')}`);
    T.push(insta, `NOTÍCIAS CONFERIDAS DE HOJE:\n${newsText(news)}`);
    if (run.edition === 'tarde') {
      const plan = morning ? parse(morning.data, {}).clientes?.[cid] : null;
      const mudou = morning ? [...tasks.filter((t) => t.status === 'feita' && t.done_at >= morning.finished_at).map((t) => `concluída: ${t.title}`), ...contents.filter((x) => x.updated_at >= morning.finished_at).map((x) => `post alterado: ${x.title} (${x.status})`)] : [];
      T.push(plan ? `RELATÓRIO DA MANHÃ:\n- foco: ${plan.foco}\nMUDOU DESDE ENTÃO:\n${mudou.map((x) => `- ${x}`).join('\n') || '- nada'}` : 'RELATÓRIO DA MANHÃ: não houve hoje. Faça o planejamento completo.');
    }
    return { system: `${PROMPTS.cliente}\n\n${full ? PROMPTS.manha : PROMPTS.tarde}${run.provider === 'gratis' ? `\n${PROMPTS.curto}` : ''}`, user: T.map(scrub).join('\n\n'),
      keep: { full, known: [...kept.map((p) => p.title), ...contents.map((x) => x.title), ...tasks.filter((t) => t.status === 'aberta').map((t) => t.title)] } };
  },

  async direcao(env, run) {
    const DB = env.DB;
    const steps = await stepsOf(DB, run.id);
    const names = await clientRefs(DB, steps);
    const ref = (id) => names.find((c) => c.id === id)?.ref || '';
    const { results: sug } = await DB.prepare("SELECT client_id, kind, title, priority, status FROM intel_suggestions WHERE report_id = ? AND status IN ('nova','salva','aprovada') ORDER BY client_id, ord").bind(run.report_id).all();
    const f = await facts(env, run.date);
    const morning = await morningOf(DB, run);
    const m = morning && parse(morning.data, {});
    const { results: done } = morning ? await DB.prepare('SELECT text, done FROM intel_checklist WHERE report_id = ? ORDER BY ord').bind(morning.id).all() : { results: [] };
    const T = [`HOJE: ${run.date}, ${localParts(env).time}. Edição da ${run.edition === 'tarde' ? 'TARDE' : 'MANHÃ'}.`,
      `CLIENTES ATIVOS (id = nome):\n${names.map((c) => `${c.ref} = ${c.name}`).join('\n') || 'nenhum cadastrado'}`,
      `TAREFAS DA AGÊNCIA (atrasadas, de hoje e dos próximos dias):\n${f.tarefas.map((t) => `- ${t.due_date < run.date ? 'ATRASADA ' : ''}${day(t.due_date)}${t.due_time ? ` ${t.due_time}` : ''} | ${ref(t.client_id) || 'agência'} | ${t.side === 'cliente' ? 'do cliente' : t.who || 'sem responsável'} | ${t.title}`).join('\n') || '- nenhuma'}`,
      `POSTS DE HOJE E DOS PRÓXIMOS DIAS:\n${f.posts.map((p) => `- ${day(p.publish_at)} ${p.publish_at.slice(11, 16)} | ${ref(p.client_id)} | ${p.status} | ${p.title}`).join('\n') || '- nenhum'}`,
      `ESPERANDO APROVAÇÃO DO CLIENTE: ${f.numeros.aguardando}. AJUSTES PEDIDOS: ${f.numeros.ajustes}.`,
      `NOTÍCIAS CONFERIDAS:\n${newsText((await newsOf(DB, run.report_id)).slice(0, 8))}`,
      `PLANO DA EQUIPE POR CLIENTE:\n${steps.filter((s) => s.kind === 'cliente').map((s) => { const d = parse(s.data, {}); return `${ref(s.client_id)}: ${s.status === 'erro' ? 'o plano não ficou pronto' : `${d.foco || ''} ${d.diagnostico || ''}`}\n${sug.filter((x) => x.client_id === s.client_id).map((x) => `  - ${x.kind} (${x.priority}): ${x.title}`).join('\n')}${(d.a_confirmar || []).length ? `\n  - a confirmar: ${d.a_confirmar.join('; ')}` : ''}`; }).join('\n') || 'sem clientes'}`];
    const cfg = await settings(DB), time = localParts(env).date === run.date ? localParts(env).time : '00:00';
    const blocks = fromNow(blocksOf(cfg, run.date), time);
    if (blocks.length) T.push(`ROTINA DE HOJE:\n${blocks.map((b) => `- ${b.hora} ${b.nome}`).join('\n')}`);
    const { results: old } = m ? { results: [] } : await DB.prepare(LEFT).bind(run.date).all();
    if (old.length) T.push(`FICOU PARA TRÁS NO ÚLTIMO DIA:\n${old.map((x) => `- ${x.text}`).join('\n')}`);
    if (m) T.push(`RELATÓRIO DA MANHÃ:\n${m.resumo || ''}\nPrioridades: ${(m.prioridades || []).map((p) => p.titulo).join('; ')}\nLista do dia: ${done.map((x) => `${x.done ? 'FEITO' : 'aberto'}: ${x.text}`).join('; ')}`);
    return { system: blocks.length ? `${PROMPTS.direcao}\n\n${PROMPTS.rotina}` : PROMPTS.direcao, user: T.map(scrub).join('\n\n') };
  },
};
// Passos abertos do último dia com lista (só o que era trabalho de verdade, sem os nomes dos blocos).
const LEFT = `SELECT k.text, k.client_id, k.task_id FROM intel_checklist k JOIN intel_reports p ON p.id = k.report_id WHERE k.done = 0 AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = k.task_id AND t.status != 'aberta') AND k.text != k.bloco AND k.text != 'Pausa'
  AND p.id = (SELECT id FROM intel_reports WHERE date < ? AND revision > 0 ORDER BY date DESC, edition DESC LIMIT 1) ORDER BY k.ord LIMIT 5`;
// Se a IA citar o código (C1) num texto, troca pelo nome. O campo do cliente continua com o código.
const swapRefs = (v, names, key = '') => (Array.isArray(v) ? v.map((x) => swapRefs(x, names)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapRefs(x, names, k)]))
  : typeof v === 'string' && key !== 'cliente_id' ? v.replace(/\bC(\d{1,2})\b/g, (m) => names.find((c) => c.ref === m)?.name || m) : v);
async function clientRefs(DB, steps) {
  const ids = steps.filter((s) => s.kind === 'cliente').map((s) => s.client_id);
  if (!ids.length) return [];
  const { results } = await DB.prepare(`SELECT id, name FROM clients WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
  return ids.map((id, i) => ({ id, ref: `C${i + 1}`, name: results.find((c) => c.id === id)?.name || '' }));
}

// Números e listas do dia, direto do banco: não passam pela IA e por isso nunca são inventados.
export async function facts(env, date) {
  const active = (t) => `(${t}.client_id IS NULL OR ${t}.client_id IN (SELECT id FROM clients WHERE active = 1 AND is_demo = 0))`;
  const [tasks, posts, wait, adj, done] = (await env.DB.batch([
    env.DB.prepare(`SELECT t.id, t.title, t.due_date, t.due_time, t.side, t.client_id, u.name AS who FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.status = 'aberta' AND t.due_date BETWEEN ? AND ? AND ${active('t')} ORDER BY t.due_date, t.due_time LIMIT 60`).bind(addDays(date, -60), addDays(date, 2)),
    env.DB.prepare(`SELECT id, title, status, format, publish_at, client_id FROM contents c WHERE deleted_at IS NULL AND status != 'publicado' AND substr(publish_at,1,10) BETWEEN ? AND ? AND ${active('c')} ORDER BY publish_at LIMIT 40`).bind(addDays(date, -7), addDays(date, 3)),
    env.DB.prepare(`SELECT COUNT(DISTINCT c.id) AS n FROM contents c JOIN versions v ON v.content_id = c.id AND v.status = 'pendente' WHERE c.deleted_at IS NULL AND ${active('c')}`),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM contents c WHERE deleted_at IS NULL AND status = 'ajustes' AND ${active('c')}`),
    env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE status = 'feita' AND due_date = ? AND side != 'cliente'").bind(date),
  ])).map((r) => r.results);
  const ours = tasks.filter((t) => t.side !== 'cliente');
  return { tarefas: tasks, posts, numeros: { hoje: ours.filter((t) => t.due_date === date).length, atrasadas: ours.filter((t) => t.due_date < date).length, feitas: done[0].n,
    posts_hoje: posts.filter((p) => p.publish_at.slice(0, 10) === date).length, aguardando: wait[0].n, ajustes: adj[0].n } };
}

// ---------- Guardar o que a IA devolveu ----------
async function accept(env, run, s, raw, sources) {
  const DB = env.DB, now = nowIso(), keep = parse(s.data, {});
  if (!raw || typeof raw !== 'object') return failStep(env, run, s, { text: 'A resposta da IA veio vazia.' });
  const end = (data, extra = []) => DB.batch([...extra, DB.prepare("UPDATE intel_steps SET status = 'pronto', error = '', response_id = '', data = ?, finished_at = ? WHERE id = ?").bind(JSON.stringify(data), now, s.id)]);

  if (s.kind === 'pesquisa') {
    const feeds = keep.feeds || [];
    const at = (n) => (run.provider === 'gratis' ? { ...n, url: feeds[Number(n?.n) - 1]?.url || '', natureza: 'fato' } : n);
    const { results: seen } = await DB.prepare('SELECT n.url_key FROM intel_news n JOIN intel_reports p ON p.id = n.report_id WHERE p.date >= ? AND p.id != ?').bind(addDays(run.date, -7), run.report_id).all();
    const { news, drop } = checkNews((raw.noticias || []).map(at), { sources, feeds, seen: new Set(seen.map((n) => n.url_key)), today: run.date });
    const trends = checkTrends((raw.tendencias || []).map(at), { sources, feeds });
    return end({ tendencias: trends, nao_confirmado: (Array.isArray(raw.nao_confirmado) ? raw.nao_confirmado : []).map((x) => clip(x, 300)).filter(Boolean).slice(0, 6),
      sem_novidade: news.some((n) => n.category === 'meta') ? '' : clip(raw.sem_novidade, 400) || 'Nenhuma novidade confirmada do Instagram e do Facebook nesta edição.', drop }, news.map((n) =>
      DB.prepare('INSERT OR IGNORE INTO intel_news (id, report_id, url, url_key, source, title, summary, why, category, published_at, oficial, conferida, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), run.report_id, n.url, n.key, n.source, n.title, n.summary, n.why, n.category, n.published_at, n.oficial ? 1 : 0, n.conferida, now)));
  }

  if (s.kind === 'cliente') {
    const team = await teamOf(DB);
    const real = (v) => team.find((t) => t.ref === v)?.id || '';
    const { items, repeated } = toSuggestions({ ...raw, tarefas: (raw.tarefas || []).map((t) => ({ ...t, responsavel_id: real(t?.responsavel_id) })) },
      { today: run.date, team, newsUrls: (await newsOf(DB, run.report_id)).map((n) => n.url), known: keep.known || [], edition: keep.full === false ? 'tarde' : 'manha' });
    const banned = await bannedWords(env, s.client_id);
    const texts = (v) => (Array.isArray(v) ? v : []).map((x) => honest(clip(x, 300))).filter(Boolean).slice(0, 8);
    const stmts = items.map((x, i) => {
      const data = parse(honest(JSON.stringify(x.data)), x.data), alerts = banned.length ? findBanned(JSON.stringify([x.title, data]), banned) : [];
      return DB.prepare('INSERT INTO intel_suggestions (id, report_id, run_id, client_id, agent, kind, title, data, nature, priority, fingerprint, ord, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), run.report_id, run.id, s.client_id, x.agent, x.kind, honest(x.title), JSON.stringify(alerts.length ? { ...data, alertas: alerts } : data), x.nature, x.priority, x.fingerprint, i, now, now);
    });
    // Troca só o que ninguém decidiu nem usou. O que virou tarefa, post ou foi salvo continua no relatório.
    if (items.length) stmts.unshift(DB.prepare(`UPDATE intel_suggestions SET status = 'substituida', updated_at = ? WHERE report_id = ? AND client_id = ? AND run_id != ? AND status = 'nova' AND edited = 0
      AND NOT EXISTS (SELECT 1 FROM intel_links l WHERE l.suggestion_id = intel_suggestions.id)`).bind(now, run.report_id, s.client_id, run.id));
    return end({ foco: honest(clip(raw.foco, 500)), diagnostico: honest(clip(raw.diagnostico, 900)), pendencias: texts(raw.pendencias), a_confirmar: texts(raw.a_confirmar), repetidas: repeated, itens: items.length }, stmts);
  }

  const names = await clientRefs(DB, await stepsOf(DB, run.id));
  const real = (v) => names.find((c) => c.ref === v)?.id || '';
  // Se a IA citar o código (C1) no texto, troca pelo nome.
  const named = swapRefs(raw, names);
  const swap = (l) => (Array.isArray(l) ? l : []).map((x) => ({ ...x, cliente_id: real(x?.cliente_id) }));
  const out = toReport({ ...named, prioridades: swap(named.prioridades), cronograma: swap(named.cronograma) }, { clients: names, edition: run.edition, now: run.date === localParts(env).date ? fromNow(blocksOf(await settings(DB), run.date), localParts(env).time)[0]?.hora || localParts(env).time : '00:00' });
  if (!out.resumo && !out.prioridades.length) return failStep(env, run, s, { text: 'O resumo veio vazio.' });
  return end(out);
}

// ---------- Fechar o relatório ----------
async function finish(env, run, steps) {
  const DB = env.DB, now = nowIso();
  const old = parse(run.report_data, {});
  const by = (k) => steps.filter((s) => s.kind === k);
  const [search, lead] = [by('pesquisa')[0], by('direcao')[0]];
  const refs = await clientRefs(DB, steps);
  const chosen = await radarClients(DB, await settings(DB));
  const good = steps.filter((s) => s.status === 'pronto');
  const limit = steps.some((s) => s.error === LIMIT_TEXT);
  const web = run.provider === 'openai' && search?.status === 'pronto';
  const sd = search?.status === 'pronto' ? parse(search.data, {}) : {};
  const ld = lead?.status === 'pronto' ? parse(lead.data, {}) : null;
  const plans = { ...(old.clientes || {}) };
  by('cliente').forEach((s) => { const c = refs.find((x) => x.id === s.client_id); if (s.status === 'pronto') { const d = parse(s.data, {}); plans[s.client_id] = { nome: c?.name || '', foco: d.foco, diagnostico: d.diagnostico, pendencias: d.pendencias, a_confirmar: d.a_confirmar }; } else if (!plans[s.client_id]) plans[s.client_id] = { nome: c?.name || '', falhou: s.error }; });
  const drop = sd.drop || {};
  const notes = [
    run.aviso, limit ? `${LIMIT_TEXT} O relatório ficou incompleto.` : '',
    search?.status === 'pronto' && !web ? 'Não houve pesquisa aberta na internet: as notícias vêm só das fontes públicas que o Hub acompanha. Para pesquisar de verdade, falta a chave da OpenAI.' : '',
    search?.status === 'erro' && !limit ? `A pesquisa de notícias não ficou pronta (${search.error})` : '',
    drop.sem_fonte ? `${drop.sem_fonte} ${drop.sem_fonte === 1 ? 'notícia foi descartada' : 'notícias foram descartadas'} por não ter uma página conferida.` : '',
    ...by('cliente').filter((s) => s.status === 'erro' && !limit).map((s) => `O plano de ${refs.find((c) => c.id === s.client_id)?.name || 'um cliente'} não ficou pronto (${s.error})`),
    !ld && !limit ? `O resumo da direção não ficou pronto (${lead?.error || 'sem resposta'})` : '',
    ...(chosen.length > MAX_CLIENTS ? [`O Radar atende até ${MAX_CLIENTS} clientes por relatório. Ficaram de fora: ${chosen.slice(MAX_CLIENTS).map((c) => c.name).join(', ').slice(0, 300)}.`] : []),
    ...(sd.nao_confirmado || []).map((x) => `Não confirmado: ${x}`), ...(ld?.limitacoes || []),
  ].filter(Boolean);
  const data = { ...old, ...(ld || {}), ...(search?.status === 'pronto' ? { tendencias: sd.tendencias || [], sem_novidade: sd.sem_novidade || '' } : {}), clientes: plans, limitacoes: [...new Set(notes)].slice(0, 16), numeros: (await facts(env, run.date)).numeros };
  const any = good.length > 0, was = run.revision > 0;
  const status = good.length === steps.length ? 'pronto' : any ? 'parcial' : was ? 'pronto' : limit ? 'limite' : 'erro';
  const error = any ? '' : limit ? LIMIT_TEXT : steps.find((s) => s.error)?.error || 'A IA não respondeu.';
  const stmts = [
    any ? DB.prepare('UPDATE intel_reports SET status = ?, data = ?, revision = revision + 1, ia = ?, pesquisa = MAX(pesquisa, ?), error = ?, finished_at = ? WHERE id = ?').bind(status, JSON.stringify(data), run.provider === 'openai' ? run.model : 'IA gratuita', web ? 1 : 0, error, now, run.report_id)
      : DB.prepare('UPDATE intel_reports SET status = ?, error = ?, finished_at = COALESCE(finished_at, ?) WHERE id = ?').bind(status, error, now, run.report_id),
    DB.prepare('UPDATE intel_runs SET status = ?, error = ?, finished_at = ? WHERE id = ?').bind(good.length === steps.length ? 'pronta' : any ? 'parcial' : limit ? 'limite' : 'erro', error, now, run.id),
  ];
  const cfg = await settings(DB), blocks = blocksOf(cfg, run.date);
  if (ld || (any && blocks.length)) {
    // Lista do dia: o que já foi marcado fica; o resto é trocado pela versão nova.
    const now2 = localParts(env).date === run.date ? localParts(env).time : '00:00';
    const morning = await morningOf(DB, run);
    const { results: left } = morning ? await DB.prepare("SELECT text, client_id, task_id FROM intel_checklist WHERE report_id = ? AND done = 0 AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND t.status != 'aberta') AND text != bloco AND text != 'Pausa' AND (hora = '' OR hora < ?) ORDER BY ord LIMIT 5").bind(morning.id, now2).all()
      : run.edition === 'manha' ? await DB.prepare(LEFT).bind(run.date).all() : { results: [] };
    const day = planDay({ blocks, lines: ld?.cronograma || [], left, now: now2, tasks: (await facts(env, run.date)).tarefas.filter((t) => t.side !== 'cliente' && t.due_date <= run.date).map((t) => (t.due_date < run.date ? { ...t, due_time: '' } : t)) });
    const { results: done } = await DB.prepare('SELECT text FROM intel_checklist WHERE report_id = ? AND done = 1').bind(run.report_id).all();
    stmts.push(DB.prepare('DELETE FROM intel_checklist WHERE report_id = ? AND done = 0').bind(run.report_id));
    day.filter((c) => !done.some((d) => similar(d.text, c.texto))).forEach((c, i) => stmts.push(DB.prepare('INSERT INTO intel_checklist (id, report_id, client_id, hora, text, ord, bloco, task_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), run.report_id, c.client_id || null, c.hora, c.texto, i, c.bloco || '', c.task_id || '')));
  }
  await DB.batch(stmts);
  if (any) {
    const n = (await DB.prepare("SELECT COUNT(*) AS n FROM intel_suggestions WHERE report_id = ? AND status = 'nova'").bind(run.report_id).first()).n;
    await notifyAdmins(env, { title: `${EDITIONS[run.edition]} ${run.origem === 'atualizar' ? 'atualizado' : 'pronto'}`, body: data.resumo || `${n} sugestões para você decidir.`, url: `radar?data=${run.date}&edicao=${run.edition}`, tag: `radar-${run.edition}` }).catch((e) => console.error('Aviso do Radar', e && e.stack));
  }
}
