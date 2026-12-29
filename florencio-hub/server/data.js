// Clientes, perfis, conteúdos, versões/aprovação, tarefas e rotinas, painel "Hoje" e entregas.
import {
  BASE, fail, notFound, forbidden, json, body, uid, nowIso, str, sha256, updateRow,
  todayLocal, localParts, addDays, weekday, isDate, isTime, optDate, optDateTime,
  STATUSES, FORMATS, PILLARS, FUNNEL, STATUS_LABEL,
} from './lib.js';
import { getAgency, da } from './agencia.js';
import { requireTeam, requireAdmin, requireUser, canSeeClient, teamClientFilter, isTeam, appOrigin } from './auth.js';
import { mediaOut } from './files.js';
import { deadlines } from '../js/prazos.js';
import { notifyClient, notifyTeam } from './avisos.js';

// ---------- Auxiliares ----------
export async function logHistory(env, contentId, userId, action, detail = '') {
  await env.DB.prepare('INSERT INTO history (id, content_id, user_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(uid(), contentId, userId, action, String(detail || '').slice(0, 500), nowIso()).run();
}

export async function contentForTeam(env, user, id) {
  requireTeam(user);
  const c = await env.DB.prepare('SELECT * FROM contents WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!c || !canSeeClient(user, c.client_id)) notFound();
  return c;
}

async function clientForTeam(env, user, id) {
  requireTeam(user);
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first();
  if (!c || !canSeeClient(user, c.client_id || c.id)) notFound();
  return c;
}

// A cópia em JPG (role 'jpg') é só para o Instagram: não aparece no post nem muda o que o cliente aprovou.
export async function activeMedia(env, contentId) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM media WHERE content_id = ? AND removed_at IS NULL AND role != 'jpg' ORDER BY position, created_at"
  ).bind(contentId).all();
  return results;
}

// Monta o "retrato" exato do que o cliente aprova: texto + arquivos.
async function buildSnapshot(env, content) {
  const media = (await activeMedia(env, content.id)).filter((m) => m.status === 'pronto');
  const main = media.filter((m) => m.role === 'midia');
  const previews = media.filter((m) => m.role === 'previa');
  const cover = content.cover_media_id ? media.find((m) => m.id === content.cover_media_id && m.role === 'capa') : null;
  const profile = content.profile_id
    ? await env.DB.prepare('SELECT id, name, network, handle, color FROM profiles WHERE id = ?').bind(content.profile_id).first()
    : null;
  const client = await env.DB.prepare('SELECT name FROM clients WHERE id = ?').bind(content.client_id).first();
  const snapshot = {
    title: content.title,
    format: content.format,
    caption: content.caption || '',
    media_link: content.media_link || '',
    publish_at: content.publish_at || null,
    client_name: client?.name || '',
    profile: profile || null,
    cover: cover ? mediaOut(cover) : null,
    media: main.map((m) => {
      const p = previews.find((x) => x.preview_of === m.id);
      return { ...mediaOut(m), preview: p ? mediaOut(p) : null };
    }),
  };
  const fp = await sha256(JSON.stringify({
    t: snapshot.title, f: snapshot.format, c: snapshot.caption, p: profile?.id || null, cv: cover?.id || null,
    m: snapshot.media.map((x) => [x.id, x.preview?.id || null]),
    // só entra no cálculo quando existe, para não mudar a assinatura das versões antigas
    ...(snapshot.media_link ? { ml: snapshot.media_link } : {}),
  }));
  const mediaIds = [...(cover ? [cover.id] : []), ...snapshot.media.flatMap((x) => [x.id, ...(x.preview ? [x.preview.id] : [])])];
  return { snapshot, fingerprint: fp, mediaIds, uploading: media.some((m) => m.status === 'enviando') };
}

async function lastVersion(env, contentId) {
  return env.DB.prepare('SELECT * FROM versions WHERE content_id = ? ORDER BY number DESC LIMIT 1').bind(contentId).first();
}

// Depois de qualquer alteração: se o conteúdo já estava aprovado e mudou, volta para revisão.
export async function afterChange(env, contentId, userId) {
  const c = await env.DB.prepare('SELECT * FROM contents WHERE id = ?').bind(contentId).first();
  if (!c || !['aprovado', 'programado'].includes(c.status)) return;
  const v = await lastVersion(env, contentId);
  if (!v) return;
  const { fingerprint } = await buildSnapshot(env, c);
  if (fingerprint !== v.fingerprint) {
    await env.DB.prepare("UPDATE contents SET status = 'revisao', scheduled_at = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), contentId).run();
    await logHistory(env, contentId, userId, 'Alterado depois da aprovação', 'Precisa de nova aprovação do cliente');
    // Se estava na fila do Instagram, sai da fila: só publica o que o cliente aprovou.
    const q = await env.DB.prepare("UPDATE ig_posts SET status = 'cancelado', updated_at = ? WHERE content_id = ? AND status = 'agendado'").bind(nowIso(), contentId).run();
    if (q.meta?.changes) await logHistory(env, contentId, userId, 'Saiu da fila do Instagram', 'Mudou depois da aprovação');
  }
}

const CONTENT_LIST_SQL = `
  SELECT c.*, cl.name AS client_name, p.name AS profile_name, p.network AS profile_network, p.color AS profile_color,
         u.name AS assignee_name,
         (SELECT status FROM versions v WHERE v.content_id = c.id ORDER BY number DESC LIMIT 1) AS last_version_status,
         (SELECT number FROM versions v WHERE v.content_id = c.id ORDER BY number DESC LIMIT 1) AS last_version_number,
         COALESCE(c.cover_media_id, (SELECT id FROM media m WHERE m.content_id = c.id AND m.removed_at IS NULL
            AND m.status = 'pronto' AND m.role = 'midia' AND m.mime LIKE 'image/%' ORDER BY position LIMIT 1)) AS thumb_id
  FROM contents c
  JOIN clients cl ON cl.id = c.client_id
  LEFT JOIN profiles p ON p.id = c.profile_id
  LEFT JOIN users u ON u.id = c.assignee_id
  WHERE c.deleted_at IS NULL`;

function listItem(r) {
  const due = deadlines(r);
  return {
    id: r.id, title: r.title, format: r.format, status: r.status, client_id: r.client_id, client_name: r.client_name,
    profile_id: r.profile_id, profile_name: r.profile_name, profile_network: r.profile_network, profile_color: r.profile_color,
    assignee_id: r.assignee_id, assignee_name: r.assignee_name, due_production: due.production,
    due_approval: due.approval, due_auto: due.auto, publish_at: r.publish_at, published_url: r.published_url, thumb_id: r.thumb_id,
    last_version_status: r.last_version_status, last_version_number: r.last_version_number, is_demo: !!r.is_demo,
    pillar: r.pillar || '', funnel: r.funnel || '', publish_end: r.publish_end || '',
  };
}

function approvalLink(env, url, versionId) {
  return `${appOrigin(env, url)}${BASE}/aprovar/${versionId}`;
}

function waPhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d;
}

function fmtDateBr(dt) {
  if (!dt) return '';
  const [d, t] = dt.split('T');
  const [y, m, day] = d.split('-');
  return `${day}/${m}` + (t ? ` às ${t}` : '');
}

// ---------- Rotinas: gera as ocorrências sem duplicar ----------
export async function generateRoutineTasks(env) {
  const today = todayLocal(env);
  const { results: routines } = await env.DB.prepare('SELECT * FROM routines WHERE active = 1').all();
  const stmts = [];
  for (const r of routines) {
    const days = r.weekdays.split(',').map(Number);
    const from = r.start_date > addDays(today, -7) ? r.start_date : addDays(today, -7);
    const to = r.end_date && r.end_date < addDays(today, 14) ? r.end_date : addDays(today, 14);
    if (from > to) continue;
    const { results: existing } = await env.DB.prepare(
      'SELECT occurrence_date FROM tasks WHERE routine_id = ? AND occurrence_date BETWEEN ? AND ?'
    ).bind(r.id, from, to).all();
    const have = new Set(existing.map((e) => e.occurrence_date));
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!days.includes(weekday(d)) || have.has(d)) continue;
      stmts.push(env.DB.prepare(
        `INSERT OR IGNORE INTO tasks (id, routine_id, occurrence_date, client_id, title, due_date, due_time, assignee_id, side, visible_client, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(uid(), r.id, d, r.client_id, r.title, d, r.time || '', r.side === 'cliente' ? null : r.assignee_id, r.side || 'equipe', r.side === 'cliente' ? 1 : (r.visible_client || 0), r.is_demo, nowIso()));
    }
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
}

async function resetFutureOccurrences(env, routineId) {
  // Apaga ocorrências futuras ainda abertas e não reagendadas (serão recriadas com a nova regra).
  // As que receberam texto próprio pela importação de planejamento ficam como estão.
  await env.DB.prepare(
    "DELETE FROM tasks WHERE routine_id = ? AND status = 'aberta' AND due_date = occurrence_date AND import_id IS NULL AND occurrence_date >= ?"
  ).bind(routineId, todayLocal(env)).run();
}

function parseRoutine(b, partial = false) {
  const f = {};
  if (!partial || b.title !== undefined) {
    f.title = str(b.title, 160)?.trim();
    if (!f.title) fail(400, 'Dê um nome para a rotina.');
  }
  if (!partial || b.weekdays !== undefined) {
    const days = (Array.isArray(b.weekdays) ? b.weekdays : String(b.weekdays || '').split(','))
      .map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (!days.length) fail(400, 'Escolha pelo menos um dia da semana.');
    f.weekdays = [...new Set(days)].sort().join(',');
  }
  if (b.time !== undefined) {
    if (b.time && !isTime(b.time)) fail(400, 'Horário inválido.');
    f.time = b.time || '';
  }
  if (b.assignee_id !== undefined) f.assignee_id = b.assignee_id || null;
  if (b.profile_id !== undefined) f.profile_id = b.profile_id || null;
  if (b.active !== undefined) f.active = b.active ? 1 : 0;
  if (b.side !== undefined) f.side = b.side === 'cliente' ? 'cliente' : 'equipe';
  if (b.visible_client !== undefined) f.visible_client = b.visible_client ? 1 : 0;
  if (f.side === 'cliente') { f.visible_client = 1; f.assignee_id = null; }
  if (b.start_date !== undefined && b.start_date !== '') { if (!isDate(b.start_date)) fail(400, 'Data de início inválida.'); f.start_date = b.start_date; }
  if (b.end_date !== undefined) { if (b.end_date && !isDate(b.end_date)) fail(400, 'Data de fim inválida.'); f.end_date = b.end_date || null; }
  if (f.start_date && f.end_date && f.end_date < f.start_date) fail(400, 'A data de fim vem antes do início.');
  return f;
}

// ---------- Painel "Hoje" ----------
export async function today(env, user, url) {
  requireTeam(user);
  await generateRoutineTasks(env);
  const t = todayLocal(env);
  const now = localParts(env);
  const soon = addDays(t, 7);
  const fClient = url.searchParams.get('cliente') || '';
  const fAssignee = url.searchParams.get('responsavel') || '';
  const [where, binds] = teamClientFilter(user, 'c.client_id');

  const { results: contents } = await env.DB.prepare(`${CONTENT_LIST_SQL} AND ${where} AND c.status != 'publicado'`).bind(...binds).all();
  const [twhere, tbinds] = teamClientFilter(user, 't.client_id');
  const { results: tasks } = await env.DB.prepare(
    `SELECT t.*, cl.name AS client_name, u.name AS assignee_name FROM tasks t
     LEFT JOIN clients cl ON cl.id = t.client_id LEFT JOIN users u ON u.id = t.assignee_id
     WHERE t.status = 'aberta' AND (t.side = 'equipe' OR t.shared = 1) AND t.due_date <= ? AND (t.client_id IS NULL OR ${twhere})
     ORDER BY t.due_date, t.due_time`
  ).bind(t, ...tbinds).all();

  const keep = (x) => (!fClient || x.client_id === fClient) &&
    (!fAssignee || (fAssignee === 'nenhum' ? !x.assignee_id : x.assignee_id === fAssignee));

  const buckets = { atrasadas: [], hoje: [], ajustes: [], aguardando: [], proximas: [] };
  const used = new Set();
  const put = (bucket, item) => {
    const key = item.type + item.id;
    if (used.has(key)) return;
    used.add(key);
    buckets[bucket].push(item);
  };
  const production = ['ideia', 'producao', 'revisao', 'ajustes'];

  for (const r of tasks.filter(keep)) {
    const item = {
      type: 'tarefa', id: r.id, title: r.title, client_id: r.client_id, client_name: r.client_name,
      assignee_id: r.assignee_id, assignee_name: r.assignee_name, date: r.due_date, time: r.due_time,
      routine: !!r.routine_id, reason: r.due_date < t ? 'Tarefa atrasada' : (r.due_time ? `Hoje às ${r.due_time}` : 'Para hoje'),
    };
    put(r.due_date < t ? 'atrasadas' : 'hoje', item);
  }

  const items = contents.filter(keep).map((r) => ({ ...listItem(r), type: 'conteudo' }));
  const pubDate = (c) => (c.publish_at || '').slice(0, 10);
  // Ordem de prioridade: atrasadas > hoje > ajustes > aguardando > próximas
  for (const c of items) {
    // Em risco: a publicação está perto e o conteúdo ainda não foi produzido ou aprovado.
    const risk = pubDate(c) >= t && (pubDate(c) <= soon || c.due_auto.production) ? `Em risco: publica ${pubDate(c) === t ? 'hoje' : fmtDateBr(c.publish_at)} e ` : '';
    const lateProduction = production.includes(c.status) && c.due_production && c.due_production < t && !(c.status === 'ajustes' && c.due_auto.production) && !(c.due_auto.production && pubDate(c) < t);
    if (lateProduction) put('atrasadas', { ...c, risk: !!risk, reason: risk ? `${risk}ainda está em ${STATUS_LABEL[c.status]}` : `Produção atrasada (prazo ${fmtDateBr(c.due_production)})`, date: c.due_production });
    else if (c.status === 'aguardando' && c.due_approval && c.due_approval < t) put('atrasadas', { ...c, risk: !!risk, reason: risk ? `${risk}o cliente ainda não aprovou` : `Aprovação atrasada (prazo ${fmtDateBr(c.due_approval)})`, date: c.due_approval });
    else if (c.status === 'aprovado' && c.publish_at && pubDate(c) < t) put('atrasadas', { ...c, reason: 'Publicação atrasada: ainda não programado', date: pubDate(c) });
    else if (c.status === 'programado' && c.publish_at && c.publish_at < `${now.date}T${now.time}`) put('atrasadas', { ...c, reason: 'Confirmar publicação', date: pubDate(c) });
    else if (production.includes(c.status) && c.publish_at && pubDate(c) < t) put('atrasadas', { ...c, reason: 'Data de publicação passou', date: pubDate(c) });
    else if (c.status === 'ajustes') continue; // pedido do cliente vai sempre para "Ajustes" (com o prazo no motivo)
    else if (production.includes(c.status) && c.due_production === t) put('hoje', { ...c, reason: 'Prazo de produção hoje', date: t });
    else if (c.status === 'aguardando' && c.due_approval === t) put('hoje', { ...c, reason: 'Prazo de aprovação hoje', date: t });
    else if (['aprovado', 'programado'].includes(c.status) && pubDate(c) === t) put('hoje', { ...c, reason: c.status === 'aprovado' ? 'Publica hoje: falta programar' : `Publica hoje às ${c.publish_at.slice(11)}`, date: t });
    else if (production.includes(c.status) && pubDate(c) === t) put('hoje', { ...c, reason: 'Publicação prevista para hoje', date: t });
  }
  for (const c of items) {
    if (c.status !== 'ajustes') continue;
    const due = c.due_production === t ? ' · prazo de produção hoje' : (pubDate(c) === t ? ' · publica hoje' : (c.publish_at ? ` · publica ${fmtDateBr(c.publish_at)}` : ''));
    put('ajustes', { ...c, reason: 'O cliente pediu ajustes' + due, date: c.due_production || pubDate(c) });
  }
  for (const c of items) if (c.status === 'aguardando') put('aguardando', { ...c, reason: c.due_approval ? `Aprovar até ${fmtDateBr(c.due_approval)}` : 'Aguardando o cliente', date: c.due_approval || pubDate(c) });
  for (const c of items) {
    if (['aprovado', 'programado'].includes(c.status) && pubDate(c) > t && pubDate(c) <= soon) {
      put('proximas', { ...c, reason: c.status === 'aprovado' ? `Publica ${fmtDateBr(c.publish_at)}: falta programar` : `Programado para ${fmtDateBr(c.publish_at)}`, date: pubDate(c) });
    }
  }
  const byDate = (a, b) => (a.date || '9999').localeCompare(b.date || '9999');
  for (const k of Object.keys(buckets)) buckets[k].sort(byDate);
  return json({ today: t, now: now.time, buckets });
}

// ---------- Rotas ----------
const PRIORITIES = ['alta', 'media', 'baixa'];
export async function dataRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  const DB = env.DB;
  let m;

  if (path === '/today' && method === 'GET') return today(env, user, url);

  // Dados de apoio para filtros e formulários
  if (path === '/bootstrap' && method === 'GET') {
    requireTeam(user);
    const [w, b] = teamClientFilter(user, 'id');
    const { results: clients } = await DB.prepare(`SELECT id, name, active, is_demo, scope_type, monthly_quota FROM clients WHERE ${w} ORDER BY active DESC, name`).bind(...b).all();
    const [pw, pb] = teamClientFilter(user, 'client_id');
    const { results: profiles } = await DB.prepare(`SELECT id, client_id, name, network, handle, color, active FROM profiles WHERE ${pw} ORDER BY name`).bind(...pb).all();
    const { results: team } = await DB.prepare("SELECT id, name, role FROM users WHERE role != 'cliente' AND active = 1 ORDER BY name").all();
    return json({ clients, profiles, team, statuses: STATUSES.map((s) => ({ id: s, label: STATUS_LABEL[s] })), formats: FORMATS });
  }

  // ----- Clientes -----
  if (path === '/clients' && method === 'GET') {
    requireTeam(user);
    const [w, b] = teamClientFilter(user, 'cl.id');
    const { results } = await DB.prepare(
      `SELECT cl.*, (SELECT COUNT(*) FROM contents c WHERE c.client_id = cl.id AND c.deleted_at IS NULL AND c.status != 'publicado') AS open_count
       FROM clients cl WHERE ${w} ORDER BY cl.active DESC, cl.name`
    ).bind(...b).all();
    return json({ clients: results });
  }

  if (path === '/clients' && method === 'POST') {
    requireAdmin(user);
    const b = await body(request);
    const name = str(b.name, 160)?.trim();
    if (!name) fail(400, 'Informe o nome do cliente.');
    const id = uid();
    await DB.prepare('INSERT INTO clients (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').bind(id, name, nowIso(), nowIso()).run();
    return json({ id });
  }

  if ((m = path.match(/^\/clients\/([\w-]+)$/)) && method === 'GET') {
    const c = await clientForTeam(env, user, m[1]);
    const [profiles, team, routines, files, clientUsers] = await Promise.all([
      DB.prepare('SELECT * FROM profiles WHERE client_id = ? ORDER BY active DESC, name').bind(c.id).all(),
      DB.prepare('SELECT u.id, u.name FROM client_team t JOIN users u ON u.id = t.user_id WHERE t.client_id = ? ORDER BY u.name').bind(c.id).all(),
      DB.prepare('SELECT r.*, u.name AS assignee_name, p.name AS profile_name FROM routines r LEFT JOIN users u ON u.id = r.assignee_id LEFT JOIN profiles p ON p.id = r.profile_id WHERE r.client_id = ? ORDER BY r.active DESC, r.title').bind(c.id).all(),
      DB.prepare("SELECT * FROM media WHERE client_id = ? AND role = 'arquivo' AND removed_at IS NULL AND status = 'pronto' ORDER BY created_at DESC").bind(c.id).all(),
      DB.prepare("SELECT id, name, email, phone, active, last_login_at, (password_hash IS NOT NULL) AS has_password FROM users WHERE role = 'cliente' AND client_id = ? AND deleted_at IS NULL ORDER BY name").bind(c.id).all(),
    ]);
    return json({
      client: c, profiles: profiles.results, team: team.results, routines: routines.results,
      files: files.results.map(mediaOut), users: clientUsers.results,
    });
  }

  if ((m = path.match(/^\/clients\/([\w-]+)$/)) && method === 'PATCH') {
    const c = await clientForTeam(env, user, m[1]);
    const b = await body(request);
    const adminFields = ['name', 'contact_name', 'contact_phone', 'contact_email', 'scope_type', 'monthly_quota', 'scope_notes', 'active'];
    const teamFields = ['brand_notes', 'references_text', 'language_notes'];
    const f = {};
    for (const k of [...adminFields, ...teamFields]) {
      if (b[k] === undefined) continue;
      if (adminFields.includes(k) && user.role !== 'admin') forbidden();
      if (k === 'monthly_quota') f[k] = Math.max(0, parseInt(b[k], 10) || 0);
      else if (k === 'active') f[k] = b[k] ? 1 : 0;
      else if (k === 'scope_type') f[k] = b[k] === 'flexivel' ? 'flexivel' : 'pacote';
      else f[k] = str(b[k], 20000);
    }
    if (f.name !== undefined && !f.name.trim()) fail(400, 'Informe o nome do cliente.');
    f.updated_at = nowIso();
    await updateRow(DB, 'clients', c.id, f);
    if (Array.isArray(b.teamIds)) {
      requireAdmin(user);
      const stmts = [DB.prepare('DELETE FROM client_team WHERE client_id = ?').bind(c.id)];
      for (const uidv of b.teamIds) stmts.push(DB.prepare("INSERT OR IGNORE INTO client_team (client_id, user_id) SELECT ?, id FROM users WHERE id = ? AND role != 'cliente'").bind(c.id, uidv));
      await DB.batch(stmts);
    }
    return json({ ok: true });
  }

  // ----- Perfis -----
  if ((m = path.match(/^\/clients\/([\w-]+)\/profiles$/)) && method === 'POST') {
    requireAdmin(user);
    const c = await clientForTeam(env, user, m[1]);
    const b = await body(request);
    const name = str(b.name, 120)?.trim();
    if (!name) fail(400, 'Dê um nome ao perfil.');
    const id = uid();
    await DB.prepare('INSERT INTO profiles (id, client_id, name, network, handle, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, c.id, name, str(b.network, 30) || 'instagram', str(b.handle, 80) || '', /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : '#0F3D3E', nowIso()).run();
    return json({ id });
  }
  if ((m = path.match(/^\/profiles\/([\w-]+)$/)) && method === 'PATCH') {
    requireAdmin(user);
    const p = await DB.prepare('SELECT * FROM profiles WHERE id = ?').bind(m[1]).first();
    if (!p) notFound();
    const b = await body(request);
    const f = {};
    if (b.name !== undefined) f.name = str(b.name, 120).trim() || p.name;
    if (b.network !== undefined) f.network = str(b.network, 30);
    if (b.handle !== undefined) f.handle = str(b.handle, 80);
    if (b.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(b.color)) f.color = b.color;
    if (b.active !== undefined) f.active = b.active ? 1 : 0;
    await updateRow(DB, 'profiles', p.id, f);
    return json({ ok: true });
  }

  // ----- Rotinas -----
  if ((m = path.match(/^\/clients\/([\w-]+)\/routines$/)) && method === 'POST') {
    requireAdmin(user);
    const c = await clientForTeam(env, user, m[1]);
    const b = await body(request);
    const f = parseRoutine(b);
    const id = uid();
    await DB.prepare(
      'INSERT INTO routines (id, client_id, profile_id, title, weekdays, time, assignee_id, start_date, end_date, side, visible_client, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(id, c.id, f.profile_id || null, f.title, f.weekdays, f.time || '', f.assignee_id || null, f.start_date || todayLocal(env), f.end_date || null, f.side || 'equipe', f.visible_client || 0, nowIso()).run();
    await generateRoutineTasks(env);
    return json({ id });
  }
  if ((m = path.match(/^\/routines\/([\w-]+)$/)) && method === 'PATCH') {
    requireAdmin(user);
    const r = await DB.prepare('SELECT * FROM routines WHERE id = ?').bind(m[1]).first();
    if (!r) notFound();
    const f = parseRoutine(await body(request), true);
    await updateRow(DB, 'routines', r.id, f);
    await resetFutureOccurrences(env, r.id);
    await generateRoutineTasks(env);
    return json({ ok: true });
  }

  // ----- Tarefas -----
  if (path === '/tasks' && method === 'POST') {
    requireTeam(user);
    const b = await body(request);
    const title = str(b.title, 200)?.trim();
    if (!title) fail(400, 'Descreva a tarefa.');
    if (!isDate(b.due_date)) fail(400, 'Escolha a data.');
    if (b.client_id && !canSeeClient(user, b.client_id)) forbidden();
    const side = b.side === 'cliente' ? 'cliente' : 'equipe';
    if (side === 'cliente' && !b.client_id) fail(400, 'Escolha o cliente da tarefa.');
    const shared = side === 'equipe' && b.client_id && b.shared ? 1 : 0;
    const visible = side === 'cliente' || shared || (b.client_id && b.visible_client) ? 1 : 0;
    const endTime = isTime(b.due_time_end) && isTime(b.due_time) && b.due_time_end > b.due_time ? b.due_time_end : '';
    const id = uid();
    await DB.prepare('INSERT INTO tasks (id, client_id, title, due_date, due_time, due_time_end, assignee_id, side, visible_client, shared, notes, priority, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, b.client_id || null, title, b.due_date, isTime(b.due_time) ? b.due_time : '', endTime, side === 'cliente' ? null : (b.assignee_id || null), side, visible, shared, str(b.notes, 2000) || '', PRIORITIES.includes(b.priority) ? b.priority : '', nowIso()).run();
    return json({ id });
  }
  if ((m = path.match(/^\/tasks\/([\w-]+)$/)) && method === 'PATCH') {
    requireTeam(user);
    const t = await DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(m[1]).first();
    if (!t || (t.client_id && !canSeeClient(user, t.client_id))) notFound();
    const b = await body(request);
    const f = {};
    if (b.status !== undefined) {
      if (!['aberta', 'feita', 'pulada'].includes(b.status)) fail(400, 'Situação inválida.');
      f.status = b.status;
      f.done_by = b.status === 'aberta' ? null : user.id;
      f.done_at = b.status === 'aberta' ? null : nowIso();
    }
    if (b.due_date !== undefined) { if (!isDate(b.due_date)) fail(400, 'Data inválida.'); f.due_date = b.due_date; }
    if (b.due_time !== undefined) { if (b.due_time && !isTime(b.due_time)) fail(400, 'Horário inválido.'); f.due_time = b.due_time || ''; }
    if (b.due_time_end !== undefined) {
      const start = f.due_time ?? t.due_time;
      if (b.due_time_end && (!isTime(b.due_time_end) || !start || b.due_time_end <= start)) fail(400, 'O horário de fim precisa vir depois do início.');
      f.due_time_end = b.due_time_end || '';
    }
    if (b.assignee_id !== undefined) f.assignee_id = b.assignee_id || null;
    if (b.title !== undefined) f.title = str(b.title, 200).trim() || t.title;
    if (b.notes !== undefined) f.notes = str(b.notes, 2000) || '';
    if (b.priority !== undefined) f.priority = PRIORITIES.includes(b.priority) ? b.priority : '';
    if (b.side !== undefined) {
      f.side = b.side === 'cliente' ? 'cliente' : 'equipe';
      if (f.side === 'cliente' && !t.client_id) fail(400, 'Tarefa sem cliente não pode ser do cliente.');
      if (f.side === 'cliente') { f.visible_client = 1; f.assignee_id = null; f.shared = 0; }
    }
    if (b.shared !== undefined) f.shared = b.shared && t.client_id && (f.side || t.side) !== 'cliente' ? 1 : 0;
    if (b.visible_client !== undefined && (f.side || t.side) !== 'cliente') f.visible_client = (b.visible_client || f.shared) && t.client_id ? 1 : 0;
    await updateRow(DB, 'tasks', t.id, f);
    return json({ ok: true });
  }

  // ----- Conteúdos -----
  if (path === '/contents' && method === 'GET') {
    requireTeam(user);
    const [w, b] = teamClientFilter(user, 'c.client_id');
    const conds = [w];
    const binds = [...b];
    const sp = url.searchParams;
    const add = (col, key) => { const v = sp.get(key); if (v) { conds.push(`${col} = ?`); binds.push(v); } };
    add('c.client_id', 'cliente'); add('c.profile_id', 'perfil'); add('c.format', 'formato'); add('c.status', 'status');
    const resp = sp.get('responsavel');
    if (resp === 'nenhum') conds.push('c.assignee_id IS NULL');
    else if (resp) { conds.push('c.assignee_id = ?'); binds.push(resp); }
    const from = sp.get('de'), to = sp.get('ate');
    if (from && to && isDate(from) && isDate(to)) {
      // Qualquer uma das três datas no intervalo
      conds.push(`(substr(c.publish_at,1,10) BETWEEN ? AND ? OR c.due_production BETWEEN ? AND ? OR c.due_approval BETWEEN ? AND ?)`);
      binds.push(from, to, from, to, from, to);
    }
    const ids = sp.get('ids');
    if (ids) {
      const list = ids.split(',').slice(0, 200);
      conds.push(`c.id IN (${list.map(() => '?').join(',')})`);
      binds.push(...list);
    }
    const { results } = await DB.prepare(`${CONTENT_LIST_SQL} AND ${conds.join(' AND ')} ORDER BY COALESCE(c.publish_at, c.due_production, c.created_at)`).bind(...binds).all();
    return json({ contents: results.map(listItem) });
  }

  if (path === '/contents' && method === 'POST') {
    requireTeam(user);
    const b = await body(request);
    if (!canSeeClient(user, b.client_id)) fail(400, 'Escolha o cliente.');
    const title = str(b.title, 200)?.trim();
    if (!title) fail(400, 'Dê um título ao conteúdo.');
    let profileId = null;
    if (b.profile_id) {
      const p = await DB.prepare('SELECT id FROM profiles WHERE id = ? AND client_id = ?').bind(b.profile_id, b.client_id).first();
      if (!p) fail(400, 'Perfil não pertence a este cliente.');
      profileId = p.id;
    }
    const id = uid();
    await DB.prepare(
      `INSERT INTO contents (id, client_id, profile_id, title, format, status, briefing, caption, assignee_id, due_production, due_approval, publish_at, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'ideia', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, b.client_id, profileId, title, FORMATS.includes(b.format) ? b.format : 'reel', str(b.briefing) || '', str(b.caption) || '',
      b.assignee_id || null, optDate(b.due_production, 'prazo de produção') || null, optDate(b.due_approval, 'prazo de aprovação') || null,
      optDateTime(b.publish_at, 'publicação') || null, user.id, nowIso(), nowIso()).run();
    await logHistory(env, id, user.id, 'Conteúdo criado', title);
    return json({ id });
  }

  if ((m = path.match(/^\/contents\/([\w-]+)$/)) && method === 'GET') {
    const c = await contentForTeam(env, user, m[1]);
    const [media, versions, comments, history, cl, prof, assignee] = await Promise.all([
      activeMedia(env, c.id),
      DB.prepare('SELECT v.id, v.number, v.status, v.created_at, v.decided_at, v.decision_note, v.fingerprint, u.name AS created_by_name, d.name AS decided_by_name FROM versions v LEFT JOIN users u ON u.id = v.created_by LEFT JOIN users d ON d.id = v.decided_by WHERE v.content_id = ? ORDER BY v.number DESC').bind(c.id).all(),
      DB.prepare('SELECT cm.*, u.name AS user_name, u.role AS user_role FROM comments cm LEFT JOIN users u ON u.id = cm.user_id WHERE cm.content_id = ? ORDER BY cm.created_at').bind(c.id).all(),
      DB.prepare('SELECT h.*, u.name AS user_name FROM history h LEFT JOIN users u ON u.id = h.user_id WHERE h.content_id = ? ORDER BY h.created_at DESC LIMIT 200').bind(c.id).all(),
      DB.prepare('SELECT id, name, contact_name, contact_phone FROM clients WHERE id = ?').bind(c.client_id).first(),
      c.profile_id ? DB.prepare('SELECT * FROM profiles WHERE id = ?').bind(c.profile_id).first() : null,
      c.assignee_id ? DB.prepare('SELECT id, name FROM users WHERE id = ?').bind(c.assignee_id).first() : null,
    ]);
    const { fingerprint } = await buildSnapshot(env, c);
    const last = versions.results[0];
    return json({
      content: { ...c, deadlines: deadlines(c), client_name: cl?.name, profile: prof, assignee_name: assignee?.name || null },
      client: cl,
      media: media.map(mediaOut),
      versions: versions.results.map(({ fingerprint: f, ...v }) => ({ ...v, matches_current: f === fingerprint, link: approvalLink(env, url, v.id) })),
      unsent_changes: last ? last.fingerprint !== fingerprint : false,
      comments: comments.results,
      history: history.results,
    });
  }

  if ((m = path.match(/^\/contents\/([\w-]+)$/)) && method === 'PATCH') {
    const c = await contentForTeam(env, user, m[1]);
    const b = await body(request);
    const f = {};
    const changes = [];
    if (b.title !== undefined) { f.title = str(b.title, 200).trim(); if (!f.title) fail(400, 'Dê um título ao conteúdo.'); }
    if (b.format !== undefined) { if (!FORMATS.includes(b.format)) fail(400, 'Formato inválido.'); f.format = b.format; }
    if (b.pillar !== undefined) { if (b.pillar && !PILLARS.includes(b.pillar)) fail(400, 'Pilar inválido.'); f.pillar = b.pillar || ''; }
    if (b.funnel !== undefined) { if (b.funnel && !FUNNEL.includes(b.funnel)) fail(400, 'Etapa do funil inválida.'); f.funnel = b.funnel || ''; }
    if (b.briefing !== undefined) f.briefing = str(b.briefing);
    if (b.caption !== undefined) f.caption = str(b.caption);
    if (b.internal_notes !== undefined) f.internal_notes = str(b.internal_notes);
    if (b.assignee_id !== undefined) f.assignee_id = b.assignee_id || null;
    if (b.due_production !== undefined) f.due_production = optDate(b.due_production, 'prazo de produção');
    if (b.due_approval !== undefined) f.due_approval = optDate(b.due_approval, 'prazo de aprovação');
    if (b.publish_at !== undefined) f.publish_at = optDateTime(b.publish_at, 'publicação');
    if (b.published_url !== undefined) {
      f.published_url = str(b.published_url, 500).trim();
      if (f.published_url && !/^https?:\/\//i.test(f.published_url)) fail(400, 'O link precisa começar com https://');
    }
    if (b.media_link !== undefined) {
      f.media_link = str(b.media_link, 1000).trim();
      if (f.media_link && !/^https:\/\/[^\s]+$/i.test(f.media_link)) fail(400, 'Cole um link completo, começando com https://');
    }
    if (b.profile_id !== undefined) {
      if (b.profile_id) {
        const p = await DB.prepare('SELECT id FROM profiles WHERE id = ? AND client_id = ?').bind(b.profile_id, c.client_id).first();
        if (!p) fail(400, 'Perfil não pertence a este cliente.');
      }
      f.profile_id = b.profile_id || null;
    }
    if (b.cover_media_id !== undefined) {
      if (b.cover_media_id) {
        const cm = await DB.prepare("SELECT id FROM media WHERE id = ? AND content_id = ? AND role = 'capa' AND removed_at IS NULL").bind(b.cover_media_id, c.id).first();
        if (!cm) fail(400, 'Capa inválida.');
      }
      f.cover_media_id = b.cover_media_id || null;
    }
    if (b.status !== undefined && b.status !== c.status) {
      // Mudanças manuais permitidas: etapas internas. Aprovação e publicação têm ações próprias.
      if (!['ideia', 'producao', 'revisao'].includes(b.status)) fail(400, 'Use os botões de aprovação e publicação para essa etapa.');
      f.status = b.status;
      f.scheduled_at = null;
      if (c.status === 'aguardando') {
        await DB.prepare("UPDATE versions SET status = 'substituida' WHERE content_id = ? AND status = 'pendente'").bind(c.id).run();
        changes.push('Envio para aprovação cancelado');
      }
      changes.push(`Etapa: ${STATUS_LABEL[c.status]} → ${STATUS_LABEL[b.status]}`);
    }
    const labels = { title: 'título', format: 'formato', briefing: 'roteiro/briefing', caption: 'legenda', internal_notes: 'notas internas', assignee_id: 'responsável', due_production: 'prazo de produção', due_approval: 'prazo de aprovação', publish_at: 'data de publicação', profile_id: 'perfil', cover_media_id: 'capa', published_url: 'link da publicação', media_link: 'link do vídeo' };
    const changed = Object.keys(f).filter((k) => labels[k] && (f[k] ?? null) !== (c[k] ?? null));
    if (changed.length) changes.push('Editou ' + changed.map((k) => labels[k]).join(', '));
    if (!Object.keys(f).length) return json({ ok: true });
    f.updated_at = nowIso();
    await updateRow(DB, 'contents', c.id, f);
    if (changes.length) await logHistory(env, c.id, user.id, changes.join(' · '));
    await afterChange(env, c.id, user.id);
    return json({ ok: true });
  }

  // Trocar as datas de dois posts (arrastar no Feed). As duas mudam juntas, ou nenhuma muda.
  if ((m = path.match(/^\/contents\/([\w-]+)\/trocar-data$/)) && method === 'POST') {
    const b = await body(request);
    const a = await contentForTeam(env, user, m[1]);
    const o = await contentForTeam(env, user, str(b.com, 60));
    if (a.id === o.id || a.client_id !== o.client_id) fail(400, 'Escolha dois posts do mesmo cliente.');
    for (const x of [a, o]) {
      if (!x.publish_at) fail(400, `"${x.title}" ainda não tem data de publicação.`);
      if (['programado', 'publicado'].includes(x.status)) fail(409, `"${x.title}" já está ${x.status}. A data dele só muda dentro do post.`);
    }
    // A tela manda as datas que mostrou: se alguém mudou uma delas (ou programou o post) antes, nada é trocado.
    const r = await DB.prepare(`UPDATE contents SET updated_at = ?1,
        publish_at = CASE id WHEN ?2 THEN ?5 ELSE ?3 END, publish_end = CASE id WHEN ?2 THEN ?7 ELSE ?6 END
      WHERE id IN (?2, ?4) AND (SELECT COUNT(*) FROM contents
        WHERE ((id = ?2 AND publish_at = ?3) OR (id = ?4 AND publish_at = ?5)) AND deleted_at IS NULL AND status NOT IN ('programado', 'publicado')) = 2`)
      .bind(nowIso(), a.id, str(b.data, 30), o.id, str(b.data_com, 30), a.publish_end || '', o.publish_end || '').run();
    if (!r.meta?.changes) fail(409, 'As datas mudaram enquanto você arrastava. Confira o feed e tente de novo.');
    await logHistory(env, a.id, user.id, 'Editou data de publicação', `Trocou de data com "${o.title}": ${fmtDateBr(a.publish_at)} → ${fmtDateBr(o.publish_at)}`);
    await logHistory(env, o.id, user.id, 'Editou data de publicação', `Trocou de data com "${a.title}": ${fmtDateBr(o.publish_at)} → ${fmtDateBr(a.publish_at)}`);
    return json({ ok: true });
  }

  if ((m = path.match(/^\/contents\/([\w-]+)$/)) && method === 'DELETE') {
    const c = await contentForTeam(env, user, m[1]);
    await DB.prepare('UPDATE contents SET deleted_at = ? WHERE id = ?').bind(nowIso(), c.id).run();
    await logHistory(env, c.id, user.id, 'Conteúdo arquivado');
    return json({ ok: true });
  }

  if ((m = path.match(/^\/contents\/([\w-]+)\/media-order$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    const b = await body(request);
    const ids = Array.isArray(b.ids) ? b.ids : [];
    await DB.batch(ids.map((id, i) => DB.prepare('UPDATE media SET position = ? WHERE id = ? AND content_id = ?').bind(i + 1, id, c.id)));
    await logHistory(env, c.id, user.id, 'Reordenou as mídias');
    await afterChange(env, c.id, user.id);
    return json({ ok: true });
  }

  // Enviar para aprovação: cria a versão, gera link e mensagem
  if ((m = path.match(/^\/contents\/([\w-]+)\/send$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    const snap = await buildSnapshot(env, c);
    if (snap.uploading) fail(409, 'Aguarde terminar o envio dos arquivos.');
    if (!snap.snapshot.media.length && !snap.snapshot.media_link && !snap.snapshot.caption.trim()) fail(400, 'Adicione a mídia (ou o link do vídeo) ou a legenda antes de enviar.');
    const last = await lastVersion(env, c.id);
    let version = last;
    if (last && last.fingerprint === snap.fingerprint && last.status === 'pendente') {
      // Já enviada e sem alterações: reaproveita o mesmo link (evita versões duplicadas).
    } else if (last && last.fingerprint === snap.fingerprint && last.status === 'aprovado') {
      fail(409, 'Esta versão já foi aprovada pelo cliente.');
    } else {
      const id = uid();
      const number = (last?.number || 0) + 1;
      const stmts = [
        DB.prepare("UPDATE versions SET status = 'substituida' WHERE content_id = ? AND status = 'pendente'").bind(c.id),
        DB.prepare('INSERT INTO versions (id, content_id, number, snapshot, fingerprint, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, c.id, number, JSON.stringify(snap.snapshot), snap.fingerprint, 'pendente', user.id, nowIso()),
        ...snap.mediaIds.map((mid) => DB.prepare('INSERT OR IGNORE INTO version_media (version_id, media_id) VALUES (?, ?)').bind(id, mid)),
        DB.prepare("UPDATE contents SET status = 'aguardando', scheduled_at = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), c.id),
      ];
      try {
        await DB.batch(stmts);
      } catch (e) {
        if (String(e).includes('UNIQUE')) fail(409, 'Outra pessoa acabou de enviar este conteúdo. Recarregue a página.');
        throw e;
      }
      await logHistory(env, c.id, user.id, `Enviado para aprovação (versão ${number})`);
      await notifyClient(ctx, c.client_id, { title: 'Conteúdo novo para aprovar', body: c.title, url: `aprovar/${id}`, tag: `aprovar-${c.id}` });
      version = { id, number };
    }
    const client = await DB.prepare('SELECT contact_name, contact_phone FROM clients WHERE id = ?').bind(c.client_id).first();
    const link = approvalLink(env, url, version.id);
    const first = (client?.contact_name || '').trim().split(/\s+/)[0];
    const where = snap.snapshot.profile ? ` para ${snap.snapshot.profile.name}` : '';
    const when = c.publish_at ? `, previsto para ${fmtDateBr(c.publish_at)}` : '';
    const message = `Olá${first ? ', ' + first : ''}! O conteúdo “${c.title}”${where}${when} está pronto para sua aprovação:\n${link}`;
    const phone = waPhone(client?.contact_phone);
    const whatsapp = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
    return json({ version_id: version.id, number: version.number, link, message, whatsapp, has_phone: !!phone });
  }

  // Confirma que foi programado na rede social
  if ((m = path.match(/^\/contents\/([\w-]+)\/schedule$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    const b = await body(request);
    const ok = await approvedAndCurrent(env, c);
    if (!ok && !b.sem_aprovacao) fail(409, 'A versão atual ainda não foi aprovada pelo cliente.', { needs_override: true });
    if (!['aprovado', 'revisao', 'aguardando', 'ajustes', 'producao', 'ideia'].includes(c.status)) fail(400, 'Este conteúdo já está programado ou publicado.');
    if (b.publish_at !== undefined && b.publish_at) {
      await DB.prepare('UPDATE contents SET publish_at = ? WHERE id = ?').bind(optDateTime(b.publish_at, 'publicação'), c.id).run();
    }
    await DB.prepare("UPDATE contents SET status = 'programado', scheduled_at = ?, updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), c.id).run();
    await logHistory(env, c.id, user.id, 'Confirmou que está programado' + (ok ? '' : ' (sem aprovação do cliente)'));
    return json({ ok: true });
  }

  // Registra a publicação (link real)
  if ((m = path.match(/^\/contents\/([\w-]+)\/publish$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    const b = await body(request);
    const link = str(b.url, 500)?.trim() || '';
    if (link && !/^https?:\/\//i.test(link)) fail(400, 'O link precisa começar com https://');
    const ok = await approvedAndCurrent(env, c) || c.status === 'programado';
    if (!ok && !b.sem_aprovacao) fail(409, 'A versão atual ainda não foi aprovada pelo cliente.', { needs_override: true });
    await dropInstagramQueue(env, c.id);
    const { date, time } = localParts(env);
    await DB.prepare("UPDATE contents SET status = 'publicado', published_url = ?, published_at = ?, updated_at = ? WHERE id = ?")
      .bind(link, optDateTime(b.published_at, 'publicação') || `${date}T${time}`, nowIso(), c.id).run();
    await logHistory(env, c.id, user.id, 'Registrou a publicação' + (ok ? '' : ' (sem aprovação do cliente)'), link);
    return json({ ok: true });
  }

  // Desfaz "programado"/"publicado" (correção manual)
  if ((m = path.match(/^\/contents\/([\w-]+)\/reopen$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    if (!['programado', 'publicado'].includes(c.status)) fail(400, 'Nada para desfazer.');
    await dropInstagramQueue(env, c.id);
    const next = (await approvedAndCurrent(env, c)) ? 'aprovado' : 'revisao';
    await DB.prepare('UPDATE contents SET status = ?, scheduled_at = NULL, published_at = NULL, updated_at = ? WHERE id = ?').bind(next, nowIso(), c.id).run();
    await logHistory(env, c.id, user.id, `Desfez ${STATUS_LABEL[c.status].toLowerCase()}`);
    return json({ ok: true });
  }

  if ((m = path.match(/^\/contents\/([\w-]+)\/comments$/)) && method === 'POST') {
    const c = await contentForTeam(env, user, m[1]);
    const b = await body(request);
    const text = str(b.body, 4000)?.trim();
    if (!text) fail(400, 'Escreva o comentário.');
    const last = await lastVersion(env, c.id);
    await DB.prepare('INSERT INTO comments (id, content_id, version_id, user_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uid(), c.id, last?.id || null, user.id, 'comentario', text, nowIso()).run();
    if (last) await notifyClient(ctx, c.client_id, { title: `Comentário ${da(await getAgency(ctx.env))}: ${c.title}`, body: text, url: `aprovar/${last.id}`, tag: `comentario-${c.id}` });
    return json({ ok: true });
  }

  // ----- Visão do cliente -----
  if (path === '/client/items' && method === 'GET') {
    requireUser(user);
    if (user.role !== 'cliente') forbidden();
    const { results } = await DB.prepare(
      `SELECT v.id, v.number, v.status, v.created_at, v.decided_at, v.snapshot, c.id AS content_id
       FROM versions v JOIN contents c ON c.id = v.content_id
       WHERE c.client_id = ? AND c.deleted_at IS NULL
         AND v.number = (SELECT MAX(number) FROM versions v2 WHERE v2.content_id = v.content_id)
       ORDER BY v.created_at DESC LIMIT 200`
    ).bind(user.client_id).all();
    return json({
      items: results.map((r) => {
        const s = JSON.parse(r.snapshot);
        const thumb = s.cover || s.media.find((x) => x.kind === 'image') || null;
        return {
          version_id: r.id, number: r.number, status: r.status, created_at: r.created_at, decided_at: r.decided_at,
          title: s.title, format: s.format, profile: s.profile, publish_at: s.publish_at, thumb_id: thumb?.id || null,
          has_video: s.media.some((x) => x.kind === 'video') || !!s.media_link,
        };
      }),
    });
  }

  if ((m = path.match(/^\/versions\/([\w-]+)$/)) && method === 'GET') {
    const { v, c } = await versionForUser(env, user, m[1]);
    const latest = await lastVersion(env, c.id);
    const { results: comments } = await DB.prepare(
      'SELECT cm.id, cm.kind, cm.body, cm.created_at, cm.version_id, u.name AS user_name, u.role AS user_role FROM comments cm LEFT JOIN users u ON u.id = cm.user_id WHERE cm.content_id = ? ORDER BY cm.created_at'
    ).bind(c.id).all();
    const decider = v.decided_by ? await DB.prepare('SELECT name FROM users WHERE id = ?').bind(v.decided_by).first() : null;
    return json({
      version: {
        id: v.id, number: v.number, status: v.status, created_at: v.created_at, decided_at: v.decided_at,
        decided_by_name: decider?.name || null, decision_note: v.decision_note, snapshot: JSON.parse(v.snapshot),
      },
      content_id: isTeam(user) ? c.id : undefined,
      latest_version_id: latest.id,
      latest_status: latest.status,
      comments: comments.map((x) => ({ ...x, mine: false })),
      can_decide: user.role === 'cliente' && v.status === 'pendente',
    });
  }

  if ((m = path.match(/^\/versions\/([\w-]+)\/decision$/)) && method === 'POST') {
    requireUser(user);
    if (user.role !== 'cliente') fail(403, 'Somente o cliente aprova ou pede ajustes.');
    const { v, c } = await versionForUser(env, user, m[1]);
    const b = await body(request);
    const decision = b.decision === 'aprovar' ? 'aprovado' : b.decision === 'ajuste' ? 'ajustes' : null;
    if (!decision) fail(400, 'Decisão inválida.');
    const note = str(b.note, 4000)?.trim() || '';
    if (decision === 'ajustes' && !note) fail(400, 'Conte o que você quer ajustar.');
    // Atualização atômica: só a primeira decisão vale (toques repetidos não duplicam).
    const res = await DB.prepare("UPDATE versions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'pendente'")
      .bind(decision, user.id, nowIso(), note, v.id).run();
    if (!res.meta.changes) {
      const cur = await DB.prepare('SELECT status FROM versions WHERE id = ?').bind(v.id).first();
      if (cur.status === 'substituida') fail(409, 'Esta versão foi substituída por uma mais nova.', { superseded: true });
      return json({ ok: true, already: true, status: cur.status });
    }
    await DB.batch([
      DB.prepare("UPDATE contents SET status = ?, updated_at = ? WHERE id = ? AND status = 'aguardando'").bind(decision, nowIso(), c.id),
      DB.prepare('INSERT INTO comments (id, content_id, version_id, user_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(uid(), c.id, v.id, user.id, decision === 'aprovado' ? 'aprovacao' : 'ajuste', note || 'Conteúdo aprovado.', nowIso()),
    ]);
    await logHistory(env, c.id, user.id, decision === 'aprovado' ? `Cliente aprovou a versão ${v.number}` : `Cliente pediu ajustes na versão ${v.number}`, note);
    await notifyTeam(ctx, c.client_id, { title: decision === 'aprovado' ? `Aprovado: ${c.title}` : `Ajuste pedido: ${c.title}`, body: note || `${user.name} aprovou a versão ${v.number}.`, url: `conteudo/${c.id}`, tag: `decisao-${c.id}` });
    return json({ ok: true, status: decision });
  }

  if ((m = path.match(/^\/versions\/([\w-]+)\/comments$/)) && method === 'POST') {
    const { v, c } = await versionForUser(env, user, m[1]);
    const b = await body(request);
    const text = str(b.body, 4000)?.trim();
    if (!text) fail(400, 'Escreva o comentário.');
    await DB.prepare('INSERT INTO comments (id, content_id, version_id, user_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uid(), c.id, v.id, user.id, 'comentario', text, nowIso()).run();
    if (user.role === 'cliente') await notifyTeam(ctx, c.client_id, { title: `Comentário de ${user.name}: ${c.title}`, body: text, url: `conteudo/${c.id}`, tag: `comentario-${c.id}` });
    else await notifyClient(ctx, c.client_id, { title: `Comentário ${da(await getAgency(ctx.env))}: ${c.title}`, body: text, url: `aprovar/${v.id}`, tag: `comentario-${c.id}` });
    return json({ ok: true });
  }

  // ----- Entregas do mês -----
  if (path === '/deliveries' && method === 'GET') {
    requireTeam(user);
    const month = url.searchParams.get('mes') || todayLocal(env).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) fail(400, 'Mês inválido.');
    const [w, b] = teamClientFilter(user, 'c.client_id');
    const { results } = await DB.prepare(
      `${CONTENT_LIST_SQL} AND ${w} AND (substr(c.publish_at,1,7) = ? OR (c.publish_at IS NULL AND substr(c.created_at,1,7) = ?))`
    ).bind(...b, month, month).all();
    const [cw, cb] = teamClientFilter(user, 'id');
    const { results: clients } = await DB.prepare(`SELECT id, name, scope_type, monthly_quota, is_demo FROM clients WHERE active = 1 AND ${cw} ORDER BY name`).bind(...cb).all();
    const groups = { producao: ['ideia', 'producao', 'revisao', 'aguardando', 'ajustes'], aprovadas: ['aprovado', 'programado'], publicadas: ['publicado'] };
    const rows = clients.map((cl) => {
      const mine = results.filter((r) => r.client_id === cl.id).map(listItem);
      const pick = (sts) => mine.filter((x) => sts.includes(x.status));
      return {
        client: cl,
        previstas: mine,
        producao: pick(groups.producao),
        aprovadas: pick(groups.aprovadas),
        publicadas: pick(groups.publicadas),
      };
    });
    return json({ month, rows });
  }

  return null;
}

// Tirou o post de "programado" à mão (desfez ou registrou outra publicação): sai da fila do Instagram.
async function dropInstagramQueue(env, contentId) {
  const busy = await env.DB.prepare("SELECT 1 FROM ig_posts WHERE content_id = ? AND status = 'preparando'").bind(contentId).first();
  if (busy) fail(409, 'A Meta está preparando a publicação deste post agora. Espere alguns minutos ou veja o resultado no Instagram.');
  await env.DB.prepare("UPDATE ig_posts SET status = 'cancelado', updated_at = ? WHERE content_id = ? AND status IN ('agendado','erro')").bind(nowIso(), contentId).run();
}

export async function approvedAndCurrent(env, c) {
  const last = await lastVersion(env, c.id);
  if (!last || last.status !== 'aprovado') return false;
  const { fingerprint } = await buildSnapshot(env, c);
  return fingerprint === last.fingerprint;
}

async function versionForUser(env, user, id) {
  requireUser(user);
  const v = await env.DB.prepare('SELECT * FROM versions WHERE id = ?').bind(id).first();
  if (!v) notFound();
  const c = await env.DB.prepare('SELECT * FROM contents WHERE id = ? AND deleted_at IS NULL').bind(v.content_id).first();
  // Mesmo erro para "não existe" e "não é seu": não revela a existência de conteúdos de outros clientes.
  if (!c || !canSeeClient(user, c.client_id)) notFound();
  return { v, c };
}
