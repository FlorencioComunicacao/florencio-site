// Radar de Inteligência, parte 3: o que a tela pede. Só administradoras.
// Nada é publicado em rede social: os botões criam tarefas, posts na Produção ou pedidos para um colaborador, sempre com toque da direção.
import { requireAdmin } from './auth.js';
import { addDays, body, fail, isDate, isTime, json, localParts, notFound, nowIso, str, uid } from './lib.js';
import { callApi } from './mcp.js';
import { AGENT } from './colaboradores-def.js';
import { loadAgent, startRun } from './colaboradores.js';
import { addMemory } from './memoria.js';
import { MODELS, KINDS, NEWS_CATEGORIES, PIECES, clip, guessReport, scriptOf } from './intel-ia.js';
import { EDITIONS, MAX_CLIENTS, advance, cancelRun, blocksOf, facts, fromNow, monthUsage, openRun, parse, radarClients, settings } from './intel-motor.js';

const STATUS = ['nova', 'salva', 'aprovada', 'descartada', 'concluida'];
const outSug = (s, links = []) => ({ id: s.id, report_id: s.report_id, client_id: s.client_id, client_name: s.client_name || '', agent: s.agent, kind: s.kind, title: s.title, nature: s.nature, priority: s.priority, status: s.status, reason: s.reason, edited: !!s.edited,
  ...parse(s.data, {}), roteiro: PIECES.includes(s.kind) ? scriptOf(parse(s.data, {})) : '', date: s.date, edition: s.edition,
  links: links.filter((l) => l.suggestion_id === s.id && l.target_id && l.existe).map((l) => ({ kind: l.kind, id: l.target_id, feita: !!l.feita })) });
const LINKS = `SELECT l.*, CASE WHEN l.kind = 'tarefa' THEN EXISTS (SELECT 1 FROM tasks t WHERE t.id = l.target_id) WHEN l.kind = 'calendario' THEN EXISTS (SELECT 1 FROM contents c WHERE c.id = l.target_id AND c.deleted_at IS NULL) ELSE 1 END AS existe,
  CASE WHEN l.kind = 'tarefa' THEN EXISTS (SELECT 1 FROM tasks t WHERE t.id = l.target_id AND t.status = 'feita') ELSE 0 END AS feita FROM intel_links l`;

// Passos concluídos por dia. Num dia com manhã e tarde, contam os feitos das duas listas e os abertos só da última.
const WEEK = `SELECT p.date, SUM(k.done) AS feitos, SUM(CASE WHEN k.done = 1 OR p.id = (SELECT q.id FROM intel_reports q WHERE q.date = p.date AND q.revision > 0 ORDER BY q.edition DESC LIMIT 1) THEN 1 ELSE 0 END) AS total
  FROM intel_checklist k JOIN intel_reports p ON p.id = k.report_id WHERE p.date BETWEEN ? AND ? AND k.text != 'Pausa' GROUP BY p.date ORDER BY p.date`;

async function configOut(env) {
  const DB = env.DB, cfg = await settings(DB);
  const { date } = localParts(env);
  const [clients, usage, last, real] = [await radarClients(DB, { fora: [] }), await monthUsage(env), await DB.prepare("SELECT COUNT(*) AS n FROM intel_runs r JOIN intel_reports p ON p.id = r.report_id WHERE p.date = ?").bind(date).first(),
    // Média do que cada relatório custou de verdade, quando já há uso suficiente.
    await DB.prepare("SELECT AVG(usd) AS usd, COUNT(*) AS n FROM (SELECT SUM(usd) AS usd FROM intel_usage WHERE provider = 'openai' AND created_at >= ? GROUP BY run_id)").bind(addDays(date, -14)).first()];
  const on = Math.min(MAX_CLIENTS, clients.filter((c) => !cfg.fora.includes(c.id)).length), days = cfg.fim_de_semana ? 30 : 22;
  const guess = Object.fromEntries(Object.keys(MODELS).map((m) => [m, Number((days * (guessReport(m, on, 'manha', cfg.max_buscas) + guessReport(m, on, 'tarde', cfg.max_buscas))).toFixed(2))]));
  return { ...cfg, max_clientes: MAX_CLIENTS, chave: Boolean(env.OPENAI_API_KEY), ia: Boolean(env.OPENAI_API_KEY || env.AI), clientes: clients.map((c) => ({ ...c, on: !cfg.fora.includes(c.id) })), modelos: Object.entries(MODELS).map(([value, m]) => ({ value, label: m.nome })),
    consumo: { ...usage, usd: Number(usage.usd.toFixed(4)), mes: date.slice(0, 7), hoje: last.n }, estimativa: guess, media_real: real.n >= 4 ? Number((real.usd * days * 2).toFixed(2)) : null };
}

export async function intelRoutes(ctx) {
  const { path, method, request, env, user, url } = ctx;
  const p = path.split('/').filter(Boolean);
  if (p[0] !== 'inteligencia') return null;
  requireAdmin(user);
  const DB = env.DB;
  const { date: today, time } = localParts(env);
  const q = url.searchParams;

  if (p.length === 1 && method === 'GET') {
    const date = isDate(q.get('data')) ? q.get('data') : today;
    const { results: day } = await DB.prepare('SELECT * FROM intel_reports WHERE date = ?').bind(date).all();
    const cfg = await configOut(env);
    const edition = EDITIONS[q.get('edicao')] ? q.get('edicao') : day.some((r) => r.edition === 'tarde') || (date === today && time >= cfg.hora_tarde && !day.length) ? 'tarde' : 'manha';
    const near = await DB.prepare('SELECT (SELECT MAX(date) FROM intel_reports WHERE date < ?1) AS prev, (SELECT MIN(date) FROM intel_reports WHERE date > ?1) AS next').bind(date).first();
    const r = day.find((x) => x.edition === edition);
    const base = { date, today, time, edition, edicoes: day.map((x) => ({ edition: x.edition, status: x.status })), prev: near.prev, next: near.next || (date < today ? today : null), config: cfg, kinds: KINDS, categorias: NEWS_CATEGORIES,
      agora: date === today ? (await facts(env, today)).numeros : null, rotina: blocksOf(cfg, date),
      semana: (await DB.prepare(WEEK).bind(addDays(date, -6), date).all()).results };
    if (!r) return json({ ...base, report: null });
    const [news, sug, links, check, run] = (await DB.batch([
      DB.prepare('SELECT id, url, source, title, summary, why, category, published_at, oficial, conferida FROM intel_news WHERE report_id = ? ORDER BY oficial DESC, published_at DESC').bind(r.id),
      DB.prepare(`SELECT s.*, c.name AS client_name FROM intel_suggestions s LEFT JOIN clients c ON c.id = s.client_id WHERE s.report_id = ? AND s.status != 'substituida' ORDER BY c.name, CASE s.status WHEN 'descartada' THEN 1 ELSE 0 END, s.ord`).bind(r.id),
      DB.prepare(`${LINKS} JOIN intel_suggestions s ON s.id = l.suggestion_id WHERE s.report_id = ?`).bind(r.id),
      DB.prepare('SELECT k.id, k.client_id, k.hora, k.text, k.bloco, k.task_id, (k.done = 1 OR EXISTS (SELECT 1 FROM tasks t WHERE t.id = k.task_id AND t.status = \'feita\')) AS done, c.name AS client_name FROM intel_checklist k LEFT JOIN clients c ON c.id = k.client_id WHERE k.report_id = ? ORDER BY CASE WHEN k.hora = \'\' THEN \'99\' ELSE k.hora END, k.ord').bind(r.id),
      DB.prepare('SELECT * FROM intel_runs WHERE report_id = ? ORDER BY started_at DESC LIMIT 1').bind(r.id),
    ])).map((x) => x.results);
    let andamento = null;
    if (run[0]?.status === 'ativa') {
      const { results: steps } = await DB.prepare("SELECT s.kind, s.status, s.tries, s.error, c.name AS client_name FROM intel_steps s LEFT JOIN clients c ON c.id = s.client_id WHERE s.run_id = ? ORDER BY CASE s.kind WHEN 'pesquisa' THEN 0 WHEN 'cliente' THEN 1 ELSE 2 END, s.rowid").bind(run[0].id).all();
      andamento = { origem: run[0].origem, provider: run[0].provider, etapas: steps };
    }
    const cost = await DB.prepare("SELECT COALESCE(SUM(u.usd),0) AS usd FROM intel_usage u JOIN intel_runs r ON r.id = u.run_id WHERE r.report_id = ? AND u.provider = 'openai'").bind(r.id).first();
    const like = await DB.prepare('SELECT value FROM intel_feedback WHERE report_id = ? AND suggestion_id IS NULL AND user_id = ? ORDER BY created_at DESC LIMIT 1').bind(r.id, user.id).first();
    return json({ ...base, andamento, report: { id: r.id, status: r.status, error: r.error, revision: r.revision, ia: MODELS[r.ia]?.nome.replace(/ \(.*/, '') || r.ia, pesquisa: !!r.pesquisa, finished_at: r.finished_at, usd: Number(cost.usd.toFixed(4)), feedback: like?.value || '', ...parse(r.data, {}),
      noticias: news.map((n) => ({ ...n, oficial: !!n.oficial })), sugestoes: sug.map((s) => outSug({ ...s, date: r.date, edition: r.edition }, links)), checklist: check.map((k) => ({ ...k, done: !!k.done })) } });
  }

  // Resumo curto para o Início.
  if (p[1] === 'inicio' && method === 'GET') {
    const r = await DB.prepare("SELECT id, date, edition, status, data, revision, finished_at FROM intel_reports WHERE date >= ? AND revision > 0 ORDER BY date DESC, edition DESC LIMIT 1").bind(addDays(today, -1)).first();
    const cfg = await settings(DB);
    const making = await DB.prepare("SELECT 1 AS x FROM intel_runs WHERE status = 'ativa'").first();
    if (!r) return json({ report: null, fazendo: !!making, config: { active: cfg.active, hora_manha: cfg.hora_manha, hora_tarde: cfg.hora_tarde }, time });
    const d = parse(r.data, {});
    const n = await DB.prepare("SELECT COUNT(*) AS n FROM intel_suggestions WHERE report_id = ? AND status = 'nova'").bind(r.id).first();
    const { results: steps } = await DB.prepare("SELECT text, hora, (done = 1 OR EXISTS (SELECT 1 FROM tasks t WHERE t.id = task_id AND t.status = 'feita')) AS done FROM intel_checklist WHERE report_id = ? ORDER BY CASE WHEN hora = '' THEN '99' ELSE hora END, ord").bind(r.id).all();
    return json({ rotina: !!cfg.ritmo, passo: r.date === today ? steps.find((s) => !s.done) || null : null, passos: steps.length, feitos: steps.filter((s) => s.done).length, report: { id: r.id, date: r.date, edition: r.edition, revision: r.revision, finished_at: r.finished_at, resumo: d.resumo || '', prioridades: (d.prioridades || []).slice(0, 3), para_decidir: n.n }, today, time, fazendo: !!making });
  }

  if (p[1] === 'gerar' && method === 'POST') {
    const b = await body(request);
    const edition = EDITIONS[b.edicao] ? b.edicao : fail(400, 'Escolha a edição: manhã ou tarde.');
    const made = await openRun(env, { edition, origem: b.atualizar ? 'atualizar' : 'manual', userId: user.id });
    return json(made || fail(500, 'Não consegui começar agora. Tente de novo.'));
  }
  if (p[1] === 'avancar' && method === 'POST') return json(await advance(env));
  if (p[1] === 'cancelar' && method === 'POST') { const b = await body(request); await cancelRun(env, String(b.report_id || '')); return json({ ok: true }); }

  if (p[1] === 'config' && method === 'GET') return json(await configOut(env));
  if (p[1] === 'config' && method === 'PUT') {
    const b = await body(request), cfg = await settings(DB);
    const v = { active: b.active === undefined ? cfg.active : !!b.active, hora_manha: b.hora_manha ?? cfg.hora_manha, hora_tarde: b.hora_tarde ?? cfg.hora_tarde, fim_de_semana: b.fim_de_semana === undefined ? cfg.fim_de_semana : !!b.fim_de_semana,
      model: b.model ?? cfg.model, limit_usd: Number(b.limit_usd ?? cfg.limit_usd), max_runs: Number(b.max_runs ?? cfg.max_runs), max_buscas: Number(b.max_buscas ?? cfg.max_buscas), fora: b.fora ?? cfg.fora };
    if (!isTime(v.hora_manha) || !isTime(v.hora_tarde) || v.hora_manha < '05:00' || v.hora_tarde > '20:00') fail(400, 'Os horários vão das 5h às 20h.');
    if (v.hora_manha >= v.hora_tarde) fail(400, 'O horário da manhã precisa vir antes do horário da tarde.');
    if (!MODELS[v.model]) fail(400, 'Escolha um dos modelos da lista.');
    if (!(v.limit_usd >= 0 && v.limit_usd <= 1000)) fail(400, 'O limite do mês vai de 0 a 1000 dólares.');
    if (!Number.isInteger(v.max_runs) || v.max_runs < 1 || v.max_runs > 20) fail(400, 'Escolha de 1 a 20 gerações por dia.');
    if (!Number.isInteger(v.max_buscas) || v.max_buscas < 2 || v.max_buscas > 25) fail(400, 'Escolha de 2 a 25 pesquisas por relatório.');
    if (!Array.isArray(v.fora)) fail(400, 'Lista de clientes inválida.');
    const known = new Set((await DB.prepare('SELECT id FROM clients').all()).results.map((c) => c.id));
    await DB.prepare(`INSERT INTO intel_config (id, active, hora_manha, hora_tarde, fim_de_semana, model, limit_usd, max_runs, max_buscas, fora, updated_by, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET active = excluded.active, hora_manha = excluded.hora_manha, hora_tarde = excluded.hora_tarde, fim_de_semana = excluded.fim_de_semana, model = excluded.model, limit_usd = excluded.limit_usd,
      max_runs = excluded.max_runs, max_buscas = excluded.max_buscas, fora = excluded.fora, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(v.active ? 1 : 0, v.hora_manha, v.hora_tarde, v.fim_de_semana ? 1 : 0, v.model, v.limit_usd, v.max_runs, v.max_buscas, JSON.stringify([...new Set(v.fora)].filter((id) => known.has(id))), user.id, nowIso()).run();
    return json(await configOut(env));
  }

  // Rotina da semana: os horários que o Radar preenche todo dia.
  if (p[1] === 'rotina' && method === 'PUT') {
    const b = await body(request);
    const days = (v) => [...new Set(Array.isArray(v) ? v : [])].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
    if (!Array.isArray(b.blocos) || !b.blocos.length) fail(400, 'Deixe pelo menos um horário na rotina.');
    if (b.blocos.length > 14) fail(400, 'A rotina vai até 14 horários. Junte alguns.');
    const blocos = b.blocos.map((x) => ({ hora: isTime(x?.hora) ? x.hora : fail(400, 'Preencha a hora de cada linha.'), nome: clip(x?.nome, 80) || fail(400, 'Escreva o que fazer em cada horário.'), dias: days(x?.dias) })).sort((x, y) => x.hora.localeCompare(y.hora));
    if (blocos.some((x) => !x.dias.length)) fail(400, 'Marque pelo menos um dia em cada horário.');
    if (blocos.some((x, i) => blocos.some((y, j) => j > i && y.hora === x.hora && y.dias.some((d) => x.dias.includes(d))))) fail(400, 'Há dois itens na mesma hora do mesmo dia. Mude um deles.');
    const ritmo = JSON.stringify({ inicio: isTime(b.inicio) ? b.inicio : '09:00', fim: isTime(b.fim) ? b.fim : '18:00', dias: days(b.dias), gravar: days(b.gravar), blocos });
    await DB.prepare("INSERT INTO intel_config (id, ritmo, updated_by, updated_at) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET ritmo = ?1, updated_by = ?2, updated_at = ?3").bind(ritmo, user.id, nowIso()).run();
    // O dia de hoje já entra na rotina nova, sem gastar IA: o que foi feito fica e os outros horários aparecem com o nome do bloco.
    const cur = await DB.prepare('SELECT id FROM intel_reports WHERE date = ? AND revision > 0 ORDER BY edition DESC LIMIT 1').bind(today).first();
    if (cur) {
      const { results: have } = await DB.prepare('SELECT hora FROM intel_checklist WHERE report_id = ?').bind(cur.id).all();
      const add = fromNow(blocksOf({ ritmo: { blocos } }, today), time).filter((x) => !have.some((h) => h.hora === x.hora));
      await DB.batch([DB.prepare('DELETE FROM intel_checklist WHERE report_id = ? AND done = 0 AND text = bloco').bind(cur.id), ...add.map((x, i) => DB.prepare('INSERT INTO intel_checklist (id, report_id, hora, text, ord, bloco) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), cur.id, x.hora, x.nome, 50 + i, x.nome))]);
    }
    return json({ ok: true });
  }

  if (p[1] === 'historico' && method === 'GET') {
    const [reports, use] = (await DB.batch([
      DB.prepare(`SELECT p.id, p.date, p.edition, p.status, p.error, p.finished_at, substr(json_extract(p.data, '$.resumo'), 1, 220) AS resumo, (SELECT COUNT(*) FROM intel_suggestions s WHERE s.report_id = p.id AND s.status != 'substituida') AS sugestoes,
        (SELECT COALESCE(SUM(u.usd),0) FROM intel_usage u JOIN intel_runs r ON r.id = u.run_id WHERE r.report_id = p.id) AS usd FROM intel_reports p ORDER BY p.date DESC, p.edition DESC LIMIT 60`),
      DB.prepare("SELECT month, SUM(usd) AS usd, SUM(searches) AS searches, SUM(tokens_in + tokens_out) AS tokens, COUNT(DISTINCT run_id) AS runs FROM intel_usage WHERE provider = 'openai' GROUP BY month ORDER BY month DESC LIMIT 12"),
    ])).map((r) => r.results);
    return json({ reports: reports.map((r) => ({ ...r, usd: Number(r.usd.toFixed(4)) })), consumo: use });
  }
  if (p[1] === 'ideias' && method === 'GET') {
    const st = STATUS.includes(q.get('status')) ? q.get('status') : 'salva', client = q.get('cliente') || '';
    const { results } = await DB.prepare(`SELECT s.*, c.name AS client_name, p.date, p.edition FROM intel_suggestions s JOIN intel_reports p ON p.id = s.report_id LEFT JOIN clients c ON c.id = s.client_id WHERE s.status = ?1 AND (?2 = '' OR s.client_id = ?2) ORDER BY s.updated_at DESC LIMIT 80`).bind(st, client).all();
    const { results: links } = results.length ? await DB.prepare(`${LINKS} WHERE l.suggestion_id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(results.map((s) => s.id))).all() : { results: [] };
    return json({ sugestoes: results.map((s) => outSug(s, links)) });
  }

  if (p[1] === 'checklist' && p[2] && method === 'PATCH') {
    const b = await body(request);
    if (b.depois) { // vai para o fim da lista de hoje, sem hora
      const r = await DB.prepare("UPDATE intel_checklist SET hora = '', ord = (SELECT MAX(k.ord) + 1 FROM intel_checklist k WHERE k.report_id = intel_checklist.report_id) WHERE id = ? AND done = 0").bind(p[2]).run();
      if (!r.meta?.changes) notFound();
      return json({ ok: true });
    }
    // O passo que é uma tarefa da Agenda conclui (ou reabre) a tarefa também.
    const t = await DB.prepare('SELECT t.id, t.status FROM intel_checklist k JOIN tasks t ON t.id = k.task_id WHERE k.id = ?').bind(p[2]).first();
    if (t && t.status !== (b.done ? 'feita' : 'aberta')) await callApi(env, url, user, 'PATCH', `/tasks/${t.id}`, null, { status: b.done ? 'feita' : 'aberta' });
    const r = await DB.prepare('UPDATE intel_checklist SET done = ?, done_by = ?, done_at = ? WHERE id = ?').bind(b.done ? 1 : 0, b.done ? user.id : null, b.done ? nowIso() : null, p[2]).run();
    if (!r.meta?.changes) notFound();
    return json({ ok: true });
  }
  if (p[1] === 'feedback' && method === 'POST') {
    const b = await body(request);
    if (!['util', 'nao'].includes(b.value)) fail(400, 'Resposta inválida.');
    if (!(await DB.prepare('SELECT id FROM intel_reports WHERE id = ?').bind(String(b.report_id || '')).first())) notFound();
    await DB.prepare('INSERT INTO intel_feedback (id, report_id, value, text, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), b.report_id, b.value, str(b.text, 600) || '', user.id, nowIso()).run();
    return json({ ok: true });
  }

  if (p[1] === 'sugestoes' && p[2]) return suggestion(ctx, p[2], p[3]);
  return null;
}

// ---------- O que a direção faz com uma sugestão ----------
async function suggestion(ctx, id, action) {
  const { env, method, request, user, url } = ctx;
  const DB = env.DB;
  const s = await DB.prepare('SELECT s.*, c.name AS client_name, p.date, p.edition FROM intel_suggestions s JOIN intel_reports p ON p.id = s.report_id LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?').bind(id).first();
  if (!s) notFound();
  const again = async () => json({ sugestao: outSug(await DB.prepare('SELECT s.*, c.name AS client_name, p.date, p.edition FROM intel_suggestions s JOIN intel_reports p ON p.id = s.report_id LEFT JOIN clients c ON c.id = s.client_id WHERE s.id = ?').bind(id).first(),
    (await DB.prepare(`${LINKS} WHERE l.suggestion_id = ?`).bind(id).all()).results) });
  const b = await body(request);
  const now = nowIso();
  const data = parse(s.data, {});

  if (!action && method === 'PATCH') {
    const set = {}, extra = [];
    if (b.title !== undefined || b.data !== undefined) {
      const title = clip(b.title ?? s.title, 180);
      if (!title) fail(400, 'Escreva um título.');
      const d = b.data && typeof b.data === 'object' ? b.data : {};
      const max = { objetivo: 300, por_que: 500, gancho: 400, legenda: 2200, cta: 300, direcao: 900, publico: 500, hipotese: 400, medir: 400, notas: 1200, base: 500 };
      for (const [k, n] of Object.entries(max)) if (typeof d[k] === 'string') data[k] = clip(d[k], n);
      if (Array.isArray(d.cenas)) data.cenas = d.cenas.slice(0, 14).map((c) => ({ mostra: clip(c?.mostra, 400), texto: clip(c?.texto, 700) })).filter((c) => c.mostra || c.texto);
      delete data.alertas; // a direção reescreveu: o aviso de palavra proibida deixa de valer
      Object.assign(set, { title, data: JSON.stringify(data), edited: 1 });
    }
    if (b.priority !== undefined) set.priority = ['alta', 'media', 'baixa'].includes(b.priority) ? b.priority : s.priority;
    if (b.status !== undefined) {
      if (!STATUS.includes(b.status)) fail(400, 'Situação inválida.');
      const reason = b.status === 'descartada' ? clip(b.reason, 400) : '';
      Object.assign(set, { status: b.status, reason, decided_by: user.id, decided_at: now });
      if (['descartada', 'aprovada'].includes(b.status)) extra.push(DB.prepare('INSERT INTO intel_feedback (id, report_id, suggestion_id, client_id, value, text, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(uid(), s.report_id, s.id, s.client_id, b.status, reason, user.id, now));
      if (b.status === 'descartada' && b.lembrar && reason && s.client_id) await addMemory(env, { clientId: s.client_id, category: 'feedback', text: reason, source: 'radar', userId: user.id });
      // Concluir a sugestão conclui também a tarefa que nasceu dela.
      if (b.status === 'concluida') {
        const t = await DB.prepare("SELECT t.id FROM intel_links l JOIN tasks t ON t.id = l.target_id WHERE l.suggestion_id = ? AND l.kind = 'tarefa' AND t.status = 'aberta'").bind(s.id).first();
        if (t) await callApi(env, url, user, 'PATCH', `/tasks/${t.id}`, null, { status: 'feita' });
      }
    }
    const keys = Object.keys(set);
    if (!keys.length) fail(400, 'Nada para mudar.');
    await DB.batch([DB.prepare(`UPDATE intel_suggestions SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => set[k]), now, s.id), ...extra]);
    return again();
  }
  if (method !== 'POST') return null;

  const origin = `Origem: ${EDITIONS[s.edition]} de ${s.date.slice(8, 10)}/${s.date.slice(5, 7)}/${s.date.slice(0, 4)}.`;
  const material = PIECES.includes(s.kind) ? [data.objetivo && `Objetivo: ${data.objetivo}`, data.por_que && `Por que agora: ${data.por_que}`, scriptOf(data)] : [data.notas, data.base && `Base: ${data.base}`, data.objetivo && `Objetivo: ${data.objetivo}`, data.publico && `Público: ${data.publico}`, data.direcao && `Criativo: ${data.direcao}`, data.hipotese && `Hipótese: ${data.hipotese}`, data.medir && `Como medir: ${data.medir}`];

  if (action === 'tarefa') {
    if (!isDate(b.due_date)) fail(400, 'Escolha o prazo da tarefa.');
    if (b.assignee_id && !(await DB.prepare("SELECT id FROM users WHERE id = ? AND role != 'cliente' AND active = 1").bind(b.assignee_id).first())) fail(400, 'Escolha alguém da equipe.');
    const priority = ['alta', 'media', 'baixa'].includes(b.priority) ? b.priority : s.priority;
    await once(DB, s.id, 'tarefa', user, 'Esta sugestão já virou tarefa.', async () => {
      const { id: task } = await callApi(env, url, user, 'POST', '/tasks', null, { title: clip(b.title, 180) || s.title, due_date: b.due_date, due_time: isTime(b.due_time) ? b.due_time : '', client_id: s.client_id || '', side: 'equipe', assignee_id: b.assignee_id || '', priority,
        notes: [...material.filter(Boolean), origin].join('\n\n').slice(-2000) });
      await DB.prepare('UPDATE tasks SET intel_report_id = ? WHERE id = ?').bind(s.report_id, task).run();
      return task;
    });
    return again();
  }
  if (action === 'calendario') {
    if (!PIECES.includes(s.kind)) fail(400, 'Só peças de conteúdo entram no calendário de posts.');
    if (!s.client_id) fail(400, 'Esta sugestão não tem cliente.');
    if (!isDate(b.date) || !isTime(b.time)) fail(400, 'Escolha a data e a hora.');
    await once(DB, s.id, 'calendario', user, 'Esta sugestão já está no calendário.', async () => (await callApi(env, url, user, 'POST', '/contents', null, { client_id: s.client_id, title: s.title, format: s.kind, briefing: [...material, data.fonte && `Fonte: ${data.fonte}`, origin].filter(Boolean).join('\n\n'), caption: data.legenda || '', publish_at: `${b.date}T${b.time}` })).id);
    return again();
  }
  if (action === 'colaborador') {
    const def = AGENT[b.agent] || fail(400, 'Escolha o colaborador.');
    const agent = await loadAgent(DB, def);
    let bad = '';
    await once(DB, s.id, `colaborador:${def.slug}`, user, `${agent.nome} já recebeu esta sugestão.`, async () => {
      const text = [clip(b.text, 1500) || 'Desenvolva esta sugestão do Radar e entregue o material pronto.', `SUGESTÃO: ${s.title} (${KINDS[s.kind]})`, ...material.filter(Boolean), data.legenda && `Legenda: ${data.legenda}`].filter(Boolean).join('\n\n').slice(0, 7000);
      const r = await startRun(ctx, agent, { clientId: s.client_id, text, mode: 'trabalho' });
      if (r.status === 'erro') { bad = r.error; throw Object.assign(new Error('falhou'), { quiet: true }); }
      return r.id;
    });
    if (bad) fail(502, `${agent.nome} recebeu o pedido, mas não conseguiu fazer agora: ${bad} Você pode tentar de novo na sala do colaborador.`);
    return again();
  }
  return null;
}

// Reserva a ação antes de criar: dois toques seguidos (ou duas abas) nunca criam duas vezes. Se a criação falhar, a reserva é desfeita.
async function once(DB, sid, kind, user, text, make) {
  const now = nowIso();
  // Se o que foi criado antes não existe mais (tarefa excluída), ou se uma reserva ficou presa, libera.
  await DB.prepare(`DELETE FROM intel_links WHERE suggestion_id = ?1 AND kind = ?2 AND ((target_id = '' AND created_at < ?3) OR (?2 = 'tarefa' AND target_id != '' AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = target_id))
    OR (?2 = 'calendario' AND target_id != '' AND NOT EXISTS (SELECT 1 FROM contents WHERE id = target_id AND deleted_at IS NULL)))`).bind(sid, kind, new Date(Date.now() - 5 * 60000).toISOString()).run();
  const got = await DB.prepare('INSERT OR IGNORE INTO intel_links (suggestion_id, kind, created_by, created_at) VALUES (?, ?, ?, ?)').bind(sid, kind, user.id, now).run();
  if (!got.meta?.changes) fail(409, text);
  try {
    const id = await make();
    await DB.prepare('UPDATE intel_links SET target_id = ? WHERE suggestion_id = ? AND kind = ?').bind(id, sid, kind).run();
    // Usar uma sugestão é aceitar: ela deixa de esperar decisão.
    await DB.prepare("UPDATE intel_suggestions SET status = 'aprovada', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status IN ('nova','salva')").bind(user.id, now, now, sid).run();
  } catch (e) {
    await DB.prepare('DELETE FROM intel_links WHERE suggestion_id = ? AND kind = ?').bind(sid, kind).run();
    if (!e?.quiet) throw e;
  }
}
