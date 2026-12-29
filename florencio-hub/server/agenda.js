// Agenda: tarefas no calendário da equipe e a agenda do cliente
// (posts programados + tarefas do cliente + o que a Florêncio está fazendo).
import { fail, notFound, forbidden, json, body, nowIso, isDate } from './lib.js';
import { requireTeam, requireUser, canSeeClient, teamClientFilter } from './auth.js';
import { generateRoutineTasks } from './data.js';

const MAX_DAYS = 62;

function range(url) {
  const from = url.searchParams.get('de'), to = url.searchParams.get('ate');
  if (!isDate(from) || !isDate(to) || to < from) fail(400, 'Período inválido.');
  if ((Date.parse(to) - Date.parse(from)) / 86400e3 > MAX_DAYS) fail(400, 'Período longo demais.');
  return { from, to };
}

const taskOut = (t) => ({
  id: t.id, title: t.title, date: t.due_date, time: t.due_time || '', time_end: t.due_time_end || '', status: t.status, side: t.side, shared: !!t.shared, kind: t.kind || '',
  visible_client: !!t.visible_client, notes: t.notes || '', routine: !!t.routine_id,
  client_id: t.client_id, client_name: t.client_name || '', assignee_id: t.assignee_id, assignee_name: t.assignee_name || '',
  done_by_name: t.done_by_name || '', done_at: t.done_at, priority: t.priority || '', radar: !!t.intel_report_id,
});

// Como o cliente vê a situação de um post.
const CLIENT_POST = {
  ideia: 'Em produção', producao: 'Em produção', revisao: 'Em produção', aguardando: 'Para você aprovar',
  ajustes: 'Em ajuste', aprovado: 'Aprovado', programado: 'Programado', publicado: 'Publicado',
};

export async function agendaRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  const DB = env.DB;
  let m;

  // Tarefas do período, para o calendário da equipe.
  if (path === '/tasks' && method === 'GET') {
    requireTeam(user);
    const { from, to } = range(url);
    await generateRoutineTasks(env);
    const [w, b] = teamClientFilter(user, 't.client_id');
    const conds = ['t.due_date BETWEEN ? AND ?', "t.status != 'pulada'", `(t.client_id IS NULL OR ${w})`];
    const binds = [from, to, ...b];
    const client = url.searchParams.get('cliente');
    if (client) { conds.push('t.client_id = ?'); binds.push(client); }
    const resp = url.searchParams.get('responsavel');
    if (resp === 'nenhum') conds.push("t.assignee_id IS NULL AND t.side = 'equipe'");
    else if (resp) { conds.push('t.assignee_id = ?'); binds.push(resp); }
    const { results } = await DB.prepare(
      `SELECT t.*, cl.name AS client_name, u.name AS assignee_name, d.name AS done_by_name FROM tasks t
       LEFT JOIN clients cl ON cl.id = t.client_id LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users d ON d.id = t.done_by
       WHERE ${conds.join(' AND ')} ORDER BY t.due_date, CASE WHEN t.due_time = '' THEN '99' ELSE t.due_time END, t.side, t.title`
    ).bind(...binds).all();
    return json({ tasks: results.map(taskOut) });
  }

  // Excluir tarefa avulsa (ocorrências de rotina são puladas, não excluídas).
  if ((m = path.match(/^\/tasks\/([\w-]+)$/)) && method === 'DELETE') {
    requireTeam(user);
    const t = await DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(m[1]).first();
    if (!t || (t.client_id && !canSeeClient(user, t.client_id))) notFound();
    if (t.routine_id) fail(400, 'Esta tarefa vem de uma rotina. Use "Pular esta vez" ou edite a rotina na ficha do cliente.');
    await DB.prepare('DELETE FROM tasks WHERE id = ?').bind(t.id).run();
    return json({ ok: true });
  }

  // Agenda do cliente: posts do período + tarefas visíveis para ele.
  if (path === '/client/agenda' && method === 'GET') {
    requireUser(user);
    if (user.role !== 'cliente') forbidden();
    const { from, to } = range(url);
    await generateRoutineTasks(env);
    const [{ results: tasks }, { results: posts }] = await Promise.all([
      DB.prepare(
        `SELECT t.*, u.name AS assignee_name, d.name AS done_by_name FROM tasks t
         LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN users d ON d.id = t.done_by
         WHERE t.client_id = ? AND t.visible_client = 1 AND t.status != 'pulada' AND t.due_date BETWEEN ? AND ?
         ORDER BY t.due_date, CASE WHEN t.due_time = '' THEN '99' ELSE t.due_time END, t.side DESC, t.title`
      ).bind(user.client_id, from, to).all(),
      DB.prepare(
        `SELECT c.id, c.title, c.format, c.status, c.publish_at, p.name AS profile_name, p.color AS profile_color,
                (SELECT v.id FROM versions v WHERE v.content_id = c.id AND v.status = 'pendente' ORDER BY v.number DESC LIMIT 1) AS pending_version
         FROM contents c LEFT JOIN profiles p ON p.id = c.profile_id
         WHERE c.client_id = ? AND c.deleted_at IS NULL AND c.publish_at IS NOT NULL AND substr(c.publish_at, 1, 10) BETWEEN ? AND ?
         ORDER BY c.publish_at`
      ).bind(user.client_id, from, to).all(),
    ]);
    return json({
      tasks: tasks.map((t) => {
        const o = taskOut(t);
        delete o.client_id; delete o.client_name; delete o.assignee_id; delete o.priority; delete o.radar; // organização interna
        return { ...o, can_check: t.side === 'cliente' || !!t.shared };
      }),
      posts: posts.map((c) => ({
        id: c.id, title: c.title, format: c.format, date: c.publish_at.slice(0, 10), time: c.publish_at.slice(11, 16),
        status: c.status, label: CLIENT_POST[c.status] || c.status, approve_version_id: c.pending_version || null,
        profile: c.profile_name ? { name: c.profile_name, color: c.profile_color } : null,
      })),
    });
  }

  // O cliente marca as tarefas dele como feitas.
  if ((m = path.match(/^\/client\/tasks\/([\w-]+)$/)) && method === 'PATCH') {
    requireUser(user);
    if (user.role !== 'cliente') forbidden();
    const t = await DB.prepare('SELECT * FROM tasks WHERE id = ?').bind(m[1]).first();
    if (!t || t.client_id !== user.client_id || !t.visible_client) notFound();
    if (t.side !== 'cliente' && !t.shared) forbidden(); // as compartilhadas podem ser marcadas pelos dois
    const b = await body(request);
    if (!['feita', 'aberta'].includes(b.status)) fail(400, 'Situação inválida.');
    const done = b.status === 'feita';
    await DB.prepare('UPDATE tasks SET status = ?, done_by = ?, done_at = ? WHERE id = ?')
      .bind(b.status, done ? user.id : null, done ? nowIso() : null, t.id).run();
    return json({ ok: true });
  }

  return null;
}
