// Edição de vídeo: a equipe registra o pedido no Hub (qual vídeo bruto do iCloud e o que fazer) e o Claude,
// no computador da agência, edita com o agente "editor-audiovisual-profissional" e devolve o arquivo final na
// pasta do iCloud. O Hub guarda só o pedido (texto) — os vídeos nunca passam por aqui.
import { fail, notFound, forbidden, json, body, uid, nowIso, str } from './lib.js';
import { requireTeam, canSeeClient, teamClientFilter } from './auth.js';

export const EDIT_STATUS = { pendente: 'Na fila', editando: 'Editando', pronto: 'Pronto', erro: 'Não deu certo', cancelado: 'Cancelado' };
const SPEEDS = ['1', '1.1', '1.2', '1.25', '1.3', '1.5'];

const out = (r) => ({
  id: r.id, title: r.title, source: r.source, instructions: r.instructions || '', speed: r.speed || '1.2', subtitles: !!r.subtitles,
  status: r.status, status_label: EDIT_STATUS[r.status] || r.status, result_file: r.result_file || '', report: r.report || '',
  result_link: r.result_link || '', client_id: r.client_id, client_name: r.client_name || '', content_id: r.content_id,
  content_title: r.content_title || '', created_by_name: r.created_by_name || '', created_at: r.created_at, updated_at: r.updated_at,
  started_at: r.started_at, done_at: r.done_at,
});

const SELECT = `SELECT e.*, c.name AS client_name, ct.title AS content_title, u.name AS created_by_name
  FROM edit_requests e LEFT JOIN clients c ON c.id = e.client_id LEFT JOIN contents ct ON ct.id = e.content_id LEFT JOIN users u ON u.id = e.created_by`;

async function load(env, user, id) {
  const r = await env.DB.prepare(`${SELECT} WHERE e.id = ?`).bind(id).first();
  if (!r) notFound();
  if (user.role !== 'admin' && r.created_by !== user.id && !(r.client_id && canSeeClient(user, r.client_id))) forbidden();
  return r;
}

const httpsLink = (v) => {
  const s = String(v || '').trim().slice(0, 1000);
  if (s && !/^https:\/\/[^\s]+$/i.test(s)) fail(400, 'Cole um link completo, começando com https://');
  return s;
};

export async function editRoutes({ request, env, path, method, user, url }) {
  if (!path.startsWith('/edits')) return null;
  requireTeam(user);
  const DB = env.DB;

  if (path === '/edits' && method === 'GET') {
    const [cf, binds] = teamClientFilter(user, 'e.client_id');
    const status = url.searchParams.get('status');
    const where = [`(${cf} OR e.created_by = ?)`];
    const b = [...binds, user.id];
    if (status && EDIT_STATUS[status]) { where.push('e.status = ?'); b.push(status); }
    else if (status === 'abertos') where.push("e.status IN ('pendente','editando')");
    const { results } = await DB.prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY CASE e.status WHEN 'editando' THEN 0 WHEN 'pendente' THEN 1 ELSE 2 END, e.created_at DESC LIMIT 200`).bind(...b).all();
    return json({ edits: results.map(out), statuses: EDIT_STATUS });
  }

  if (path === '/edits' && method === 'POST') {
    const b = await body(request);
    const title = str(b.title, 160)?.trim();
    const source = str(b.source, 500)?.trim();
    if (!title) fail(400, 'Dê um nome para o pedido (ex.: Reels Horizonte — obra semana 2).');
    if (!source) fail(400, 'Informe onde está o vídeo bruto no iCloud (pasta e nome do arquivo).');
    let clientId = b.client_id || null, contentId = b.content_id || null;
    if (contentId) {
      const c = await DB.prepare('SELECT id, client_id FROM contents WHERE id = ? AND deleted_at IS NULL').bind(contentId).first();
      if (!c || !canSeeClient(user, c.client_id)) fail(400, 'Conteúdo não encontrado.');
      clientId = c.client_id;
    }
    if (clientId && !canSeeClient(user, clientId)) fail(400, 'Cliente não encontrado.');
    const id = uid(), now = nowIso();
    await DB.prepare(`INSERT INTO edit_requests (id, client_id, content_id, title, source, instructions, speed, subtitles, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?, ?, ?)`)
      .bind(id, clientId, contentId, title, source, str(b.instructions, 4000) || '', SPEEDS.includes(String(b.speed)) ? String(b.speed) : '1.2', b.subtitles === false ? 0 : 1, user.id, now, now).run();
    return json(out(await load(env, user, id)), 201);
  }

  let m;
  if ((m = path.match(/^\/edits\/([\w-]+)$/))) {
    const r = await load(env, user, m[1]);
    if (method === 'GET') return json(out(r));
    if (method === 'DELETE') {
      if (r.status === 'editando') fail(400, 'Este vídeo está sendo editado agora. Espere terminar.');
      await DB.prepare('DELETE FROM edit_requests WHERE id = ?').bind(r.id).run();
      return json({ ok: true });
    }
    if (method === 'PATCH') {
      const b = await body(request);
      const set = {};
      if (b.title !== undefined) set.title = str(b.title, 160).trim() || r.title;
      if (b.source !== undefined) set.source = str(b.source, 500).trim() || r.source;
      if (b.instructions !== undefined) set.instructions = str(b.instructions, 4000);
      if (b.speed !== undefined && SPEEDS.includes(String(b.speed))) set.speed = String(b.speed);
      if (b.subtitles !== undefined) set.subtitles = b.subtitles ? 1 : 0;
      if (b.result_file !== undefined) set.result_file = str(b.result_file, 500);
      if (b.report !== undefined) set.report = str(b.report, 8000);
      if (b.status !== undefined) {
        if (!EDIT_STATUS[b.status]) fail(400, 'Situação inválida.');
        set.status = b.status;
        if (b.status === 'editando') set.started_at = nowIso();
        if (b.status === 'pronto' || b.status === 'erro') set.done_at = nowIso();
        if (b.status === 'pendente') { set.started_at = null; set.done_at = null; }
      }
      const stmts = [];
      if (b.result_link !== undefined) {
        set.result_link = httpsLink(b.result_link);
        // O link do vídeo final vai direto para o conteúdo, pronto para enviar ao cliente aprovar.
        if (r.content_id && set.result_link) stmts.push(DB.prepare('UPDATE contents SET media_link = ?, updated_at = ? WHERE id = ?').bind(set.result_link, nowIso(), r.content_id));
      }
      const keys = Object.keys(set);
      if (!keys.length) return json(out(r));
      set.updated_at = nowIso();
      const cols = Object.keys(set);
      stmts.unshift(DB.prepare(`UPDATE edit_requests SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map((k) => set[k]), r.id));
      await DB.batch(stmts);
      return json(out(await load(env, user, r.id)));
    }
  }
  return null;
}
