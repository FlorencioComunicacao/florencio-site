// Agenda do cliente: um dia por vez, com as tarefas dele primeiro (que ele marca como feitas),
// depois os posts programados e o que a Florêncio está fazendo.
import { api } from '../api.js';
import { h, clear, icon, href, toast, todaySP, addDays, weekdayOf, monthName, onNewDay, WD_LONG, FORMAT } from '../ui.js';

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

// Agenda de um dia só. Abre em hoje; os outros dias ficam no seletor (7 por vez, para a frente ou para trás).
// getData(de, ate) devolve { tasks, posts }. Com readOnly, as tarefas aparecem mas não podem ser marcadas.
export async function dayAgenda(getData, { readOnly = false } = {}) {
  let start = todaySP(); // primeiro dia do seletor
  let sel = start; // dia aberto
  let data = { tasks: [], posts: [] };
  let last = 0;
  const strip = h('div.ad-strip', { role: 'group', 'aria-label': 'Escolher o dia' });
  const nav = h('div.ad-nav');
  const day = h('div.ad-body', { 'aria-live': 'polite' });
  const el = h('div.ad', nav, strip, day);

  const of = (d) => {
    const tasks = data.tasks.filter((t) => t.date === d);
    const posts = data.posts.filter((p) => p.date === d);
    const mine = tasks.filter((t) => t.can_check);
    const approve = posts.filter((p) => p.approve_version_id);
    return {
      mine, approve, posts: posts.filter((p) => !p.approve_version_id), ours: tasks.filter((t) => !t.can_check),
      total: mine.length + approve.length, open: mine.filter((t) => t.status === 'aberta').length + approve.length, any: tasks.length + posts.length,
    };
  };

  const show = async (from, d) => {
    const turn = ++last;
    start = from; sel = d;
    strip.classList.add('loading');
    try {
      const got = await getData(from, addDays(from, 6));
      if (turn !== last) return;
      data = got; render();
    } catch (x) { if (turn === last) { data = { tasks: [], posts: [] }; render(); clear(day, h('p.muted', x.message)); } }
    strip.classList.remove('loading');
  };
  const refresh = () => show(start, sel);
  const pick = (d) => { sel = d; render(); };
  const toToday = () => show(todaySP(), todaySP());

  const chip = (d, today) => {
    const x = of(d);
    const state = x.open ? 'todo' : x.total ? 'ok' : x.any ? 'info' : 'none';
    const said = x.open ? `${x.open} para fazer` : x.total ? 'tudo feito' : x.any ? 'sem tarefas suas' : 'nada programado';
    return h(`button.ad-day${d === sel ? '.on' : ''}${d === today ? '.is-today' : ''}${d < today ? '.past' : ''}`, {
      type: 'button', 'aria-pressed': String(d === sel), 'aria-label': `${dayLabel(d, today)}: ${said}`, onclick: () => pick(d),
    }, h('small', d === today ? 'hoje' : WD_LONG[weekdayOf(d)].slice(0, 3)), h('b', String(Number(d.slice(8)))), h(`i.${state}`));
  };

  const section = (title, rows) => (rows.length ? h('section.ad-sec', h('h3', title), h('div.ag-list', rows)) : null);

  const render = () => {
    const today = todaySP();
    const x = of(sel);
    clear(nav,
      h('button.link-btn.small', { type: 'button', onclick: () => show(addDays(start, -7), addDays(start, -1)) }, icon('left', 14), 'Dias anteriores'),
      sel !== today || start !== today ? h('button.btn.btn-light.btn-sm', { type: 'button', 'aria-label': 'Voltar para hoje', onclick: toToday }, 'Hoje') : null,
      h('button.link-btn.small', { type: 'button', onclick: () => show(addDays(start, 7), addDays(start, 7)) }, 'Próximos dias', icon('right', 14)));
    clear(strip, [0, 1, 2, 3, 4, 5, 6].map((n) => chip(addDays(start, n), today)));

    const name = sel === today ? 'Hoje' : sel === addDays(today, 1) ? 'Amanhã' : sel === addDays(today, -1) ? 'Ontem' : '';
    const date = `${WD_LONG[weekdayOf(sel)]}, ${Number(sel.slice(8))} de ${monthName(Number(sel.slice(5, 7)))}`;
    const made = x.total - x.open;
    const next = [1, 2, 3, 4, 5, 6].map((n) => addDays(sel, n)).find((d) => d <= addDays(start, 6) && of(d).total);
    clear(day,
      h('div.ad-head',
        h('div', h('h2', name || date), name ? h('p.small.muted', date) : null),
        x.total ? h('span.ad-count', { class: x.open ? '' : 'ok' }, x.open ? `${made} de ${x.total} ${x.total === 1 ? 'feita' : 'feitas'}` : 'Tudo feito') : null),
      x.total ? h('div.ac-bar', h('i', { style: { width: `${Math.round((made / x.total) * 100)}%` } })) : null,
      section('Para você fazer', [...x.approve.map(postRow), ...x.mine.map((t) => taskRow(t, readOnly ? null : refresh))]),
      !x.total ? h('div.ad-empty', h('p', sel < today ? 'Você não tinha tarefas neste dia.' : `Nada para você fazer ${name ? name.toLowerCase() : 'neste dia'}.`),
        next ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => pick(next) }, `Ver ${next === today ? 'hoje' : next === addDays(today, 1) ? 'amanhã' : `${WD_LONG[weekdayOf(next)]}, ${Number(next.slice(8))}/${next.slice(5, 7)}`}`) : null) : null,
      section('Posts do dia', x.posts.map(postRow)),
      section('A Florêncio está cuidando de', x.ours.map((t) => taskRow(t, null))));
  };

  onNewDay(el, toToday);
  await show(start, sel);
  return { el, empty: !data.tasks.length && !data.posts.length };
}

// Seção da tela inicial: o que o cliente tem para hoje, com os outros dias no seletor.
export async function homeSection() {
  const { el, empty } = await dayAgenda(load);
  return empty ? h('section') : h('section', h('h2.section-title', { style: { margin: '1rem 0 .2rem' } }, 'Sua agenda'), el);
}

// Página completa.
export default async function agenda(main) {
  const { el } = await dayAgenda(load);
  clear(main,
    h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.appr-head', h('h1', 'Agenda'), h('p.muted', 'O que você tem para fazer no dia. Toque em outra data para ver os próximos dias.')),
    el);
}
