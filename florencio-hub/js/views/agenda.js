// Agenda do cliente: por dia, os posts programados, as tarefas dele (que ele marca como feitas)
// e o que a Florêncio está fazendo.
import { api } from '../api.js';
import { h, clear, icon, href, toast, todaySP, addDays, weekdayOf, onNewDay, WD_LONG, FORMAT } from '../ui.js';

// Como o cliente vê a situação de um post (igual ao servidor).
export const CLIENT_POST = {
  ideia: 'Em produção', producao: 'Em produção', revisao: 'Em produção', aguardando: 'Para você aprovar',
  ajustes: 'Em ajuste', aprovado: 'Aprovado', programado: 'Programado', publicado: 'Publicado',
};

const dayLabel = (d, today) => `${d === today ? 'Hoje · ' : d === addDays(today, 1) ? 'Amanhã · ' : ''}${WD_LONG[weekdayOf(d)]}, ${Number(d.slice(8))}/${d.slice(5, 7)}`;

async function load(from, to) {
  return api(`/client/agenda?de=${from}&ate=${to}`);
}

function postRow(p) {
  const tag = h(`span.ag-tag${p.approve_version_id ? '.warn' : ''}`, p.label);
  const inner = [
    h('span.ic', p.time && ['aprovado', 'programado', 'publicado'].includes(p.status) ? p.time : icon(p.format === 'reel' || p.format === 'video' ? 'play' : 'file', 16)),
    h('span', { style: { minWidth: 0 } },
      h('div.t', p.title),
      h('div.meta', h('span', `Post · ${FORMAT[p.format] || p.format}`), p.profile ? h('span', p.profile.name) : null)),
    tag,
  ];
  return p.approve_version_id ? h('a.ag-row', { href: href(`aprovar/${p.approve_version_id}`) }, inner) : h('div.ag-row', inner);
}

const when = (t) => (t.time ? h('span', t.time_end ? `${t.time} às ${t.time_end}` : `às ${t.time}`) : null);
// Orientações longas (roteiros, mensagens) ficam recolhidas para a agenda continuar fácil de ler.
const notes = (t) => {
  if (!t.notes) return null;
  if (t.notes.length <= 90 && !t.notes.includes('\n')) return h('p.ag-notes', t.notes);
  return h('details.ag-notes', h('summary', 'Ver orientações'), h('p', t.notes));
};

function taskRow(t, refresh) {
  if (t.can_check) {
    const done = t.status === 'feita';
    const btn = h(`button.ag-check${done ? '.on' : ''}`, {
      type: 'button', 'aria-pressed': String(done), 'aria-label': `${done ? 'Desmarcar' : 'Marcar como feita'}: ${t.title}`,
      disabled: !refresh, title: refresh ? null : 'Visualização: só o cliente marca as tarefas dele',
      onclick: async () => {
        if (!refresh) return;
        btn.disabled = true;
        try { await api(`/client/tasks/${t.id}`, { method: 'PATCH', body: { status: done ? 'aberta' : 'feita' } }); if (!done) toast('Boa! Tarefa concluída.'); refresh(); }
        catch (x) { toast(x.message, 'erro'); btn.disabled = false; }
      },
    }, icon('check', 16));
    return h(`div.ag-row.mine${done ? '.done' : ''}`,
      btn,
      h('span', { style: { minWidth: 0 } },
        h('div.t', t.title),
        h('div.meta', h('span', t.shared ? 'Você e a Florêncio' : 'Sua tarefa'), when(t)), notes(t)),
      done ? h('span.ag-tag', 'Feito') : h('span'));
  }
  const done = t.status === 'feita';
  return h(`div.ag-row${done ? '.done' : ''}`,
    h('span.ic', done ? icon('check', 16) : 'F'),
    h('span', { style: { minWidth: 0 } },
      h('div.t', t.title),
      h('div.meta', h('span', 'Florêncio'), when(t)), notes(t)),
    h('span.ag-tag', done ? 'Feito' : 'Florêncio'));
}

export function daysView(from, to, data, refresh, { skipEmpty = false } = {}) {
  const today = todaySP();
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const posts = data.posts.filter((p) => p.date === d);
    const mine = data.tasks.filter((t) => t.date === d && t.can_check);
    const ours = data.tasks.filter((t) => t.date === d && !t.can_check);
    if (skipEmpty && !posts.length && !mine.length && !ours.length && d !== today) continue;
    out.push(h(`div.ag-day${d === today ? '.is-today' : ''}`, dayLabel(d, today)),
      h('div.ag-list', posts.length || mine.length || ours.length
        ? [...posts.map(postRow), ...mine.map((t) => taskRow(t, refresh)), ...ours.map((t) => taskRow(t, refresh))]
        : h('div.ag-empty', 'Nada programado.')));
  }
  return out;
}

// Seção da tela inicial: hoje e os próximos 6 dias.
export async function homeSection() {
  const wrap = h('section');
  const today = todaySP();
  const to = addDays(today, 6);
  const render = async () => {
    let data;
    try { data = await load(today, to); } catch { clear(wrap); return; }
    if (!data.posts.length && !data.tasks.length) { clear(wrap); return; }
    const pendingMine = data.tasks.filter((t) => t.can_check && t.status === 'aberta' && t.date === today).length;
    clear(wrap,
      h('h2.section-title', { style: { margin: '1rem 0 .2rem' } }, 'Sua agenda'),
      h('p.small.muted', pendingMine ? `Hoje você tem ${pendingMine} tarefa${pendingMine > 1 ? 's' : ''} para marcar.` : 'Posts programados, suas tarefas e o que a Florêncio está fazendo.'),
      h('div.ag-week', daysView(today, to, data, render, { skipEmpty: true })),
      h('p', { style: { marginTop: '.7rem' } }, h('a.btn.btn-light.btn-sm', { href: href('agenda') }, icon('calendario', 16), 'Ver agenda completa')));
  };
  await render();
  return wrap;
}

// Página completa: sempre de hoje em diante, 7 dias por vez. Os dias passados aparecem só quando a pessoa pede.
export default async function agenda(main) {
  let start = todaySP();
  let past = false;
  const nav = h('div.ag-nav');
  const menu = h('div.ag-menu');
  const body = h('div');
  const render = async () => {
    const today = todaySP();
    if (!past && start < today) start = today;
    const atToday = !past && start === today;
    const end = addDays(start, 6);
    clear(nav,
      h('button.icon-btn', { type: 'button', 'aria-label': '7 dias anteriores', disabled: atToday, onclick: () => { start = addDays(start, -7); render(); } }, icon('left')),
      h('span.period', `${Number(start.slice(8))}/${start.slice(5, 7)} a ${Number(end.slice(8))}/${end.slice(5, 7)}`),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Próximos 7 dias', onclick: () => { start = addDays(start, 7); render(); } }, icon('right')),
      start !== today ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { start = todaySP(); render(); } }, 'Hoje') : null);
    clear(menu, h(`button.ftoggle${past ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(past), onclick: () => { past = !past; start = past ? addDays(todaySP(), -7) : todaySP(); render(); } },
      icon(past ? 'check' : 'clock', 14), 'Mostrar dias passados'));
    let data;
    try { data = await load(start, end); } catch (x) { clear(body, h('p.muted', x.message)); return; }
    clear(body, daysView(start, end, data, render));
  };
  clear(main,
    h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.appr-head', h('h1', 'Agenda'), h('p.muted', 'Posts programados, suas tarefas e o que a Florêncio está fazendo, dia a dia.')),
    nav, menu, body);
  onNewDay(body, () => { start = todaySP(); render(); });
  await render();
}
