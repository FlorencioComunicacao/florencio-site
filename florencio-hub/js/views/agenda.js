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

// Agenda de um dia só. Abre em hoje; os outros dias ficam numa barra que rola com o dedo, para a frente e para trás.
// getData(de, ate) devolve { tasks, posts }. Com readOnly, as tarefas aparecem mas não podem ser marcadas.
const BACK = 14, AHEAD = 47, MORE = 28, LIMIT = 370; // dias carregados ao abrir, a cada ponta da barra e no máximo
export async function dayAgenda(getData, { readOnly = false } = {}) {
  let first = addDays(todaySP(), -BACK); // trecho já carregado
  let end = addDays(todaySP(), AHEAD);
  let sel = todaySP(); // dia aberto
  let lead = sel; // primeiro dia visível na barra
  let data = { tasks: [], posts: [] };
  let growing = false;
  const strip = h('div.ad-strip', { role: 'group', 'aria-label': 'Escolher o dia' });
  const month = h('span.ad-month');
  const back = h('button.btn.btn-light.btn-sm', { type: 'button', 'aria-label': 'Voltar para hoje', onclick: () => toToday() }, 'Hoje');
  const arrow = (dir) => h('button.icon-btn', { type: 'button', 'aria-label': dir < 0 ? 'Dias anteriores' : 'Próximos dias', onclick: () => strip.scrollBy({ left: dir * strip.clientWidth, behavior: 'smooth' }) }, icon(dir < 0 ? 'left' : 'right', 18));
  const day = h('div.ad-body', { 'aria-live': 'polite' });
  const el = h('div.ad', h('div.ad-nav', month, back, h('span.ad-arrows', arrow(-1), arrow(1))), strip, day);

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

  const fetchDays = async (a, b) => {
    const got = await getData(a, b);
    const out = (x) => x.date < a || x.date > b;
    data = { tasks: [...data.tasks.filter(out), ...got.tasks], posts: [...data.posts.filter(out), ...got.posts] };
  };
  const refresh = async () => { try { await fetchDays(sel, sel); } catch (x) { toast(x.message, 'erro'); } render(); };
  const pick = (d) => { sel = d; render(); reveal(d); };
  const toToday = () => { sel = todaySP(); render(); align(sel, true); };

  // ----- Barra de dias -----
  const chipOf = (d) => strip.querySelector(`[data-d="${d}"]`);
  const align = (d, smooth) => { const x = chipOf(d); if (x) strip.scrollTo({ left: x.offsetLeft, behavior: smooth ? 'smooth' : 'instant' }); };
  const reveal = (d) => { // só rola se o dia escolhido estiver fora da vista
    const x = chipOf(d);
    if (!x) return;
    if (x.offsetLeft < strip.scrollLeft - 4) align(d, true);
    else if (x.offsetLeft + x.offsetWidth > strip.scrollLeft + strip.clientWidth + 4) strip.scrollTo({ left: x.offsetLeft + x.offsetWidth - strip.clientWidth, behavior: 'smooth' });
  };
  const chip = (d, today) => {
    const x = of(d);
    const kind = x.open ? 'todo' : x.total ? 'ok' : x.any ? 'info' : 'none';
    const said = x.open ? `${x.open} para fazer` : x.total ? 'tudo feito' : x.any ? 'sem tarefas suas' : 'nada programado';
    const top = d === today ? 'hoje' : d.endsWith('-01') ? monthName(Number(d.slice(5, 7))).slice(0, 3) : WD_LONG[weekdayOf(d)].slice(0, 3);
    return h(`button.ad-day${d === sel ? '.on' : ''}${d === today ? '.is-today' : ''}${d < today ? '.past' : ''}`, {
      type: 'button', 'data-d': d, 'aria-pressed': String(d === sel), 'aria-label': `${dayLabel(d, today)}: ${said}`, onclick: () => pick(d),
    }, h('small', top), h('b', String(Number(d.slice(8)))), h(`i.${kind}`));
  };
  const renderStrip = () => {
    const today = todaySP(), chips = [], at = strip.scrollLeft;
    for (let d = first; d <= end; d = addDays(d, 1)) chips.push(chip(d, today));
    clear(strip, chips);
    strip.scrollLeft = at;
  };
  const renderNav = () => {
    const today = todaySP();
    const step = strip.children[1] ? strip.children[1].offsetLeft - strip.children[0].offsetLeft : 0;
    if (step && width) lead = addDays(first, Math.max(0, Math.round(strip.scrollLeft / step)));
    month.textContent = `${monthName(Number(lead.slice(5, 7)))} ${lead.slice(0, 4)}`;
    back.style.visibility = sel !== today || lead !== today ? '' : 'hidden';
  };
  // Perto das pontas, carrega mais dias. Espera a rolagem parar para não dar tranco.
  const grow = async () => {
    if (growing || !strip.clientWidth) return;
    const left = strip.scrollLeft < strip.clientWidth && first > addDays(todaySP(), -LIMIT);
    const right = strip.scrollLeft > strip.scrollWidth - strip.clientWidth * 2 && end < addDays(todaySP(), LIMIT);
    if (!left && !right) return;
    growing = true;
    try {
      if (left) {
        const anchor = first, a = addDays(first, -MORE);
        await fetchDays(a, addDays(first, -1));
        const was = chipOf(anchor).offsetLeft - strip.scrollLeft;
        first = a; renderStrip();
        strip.scrollTo({ left: chipOf(anchor).offsetLeft - was, behavior: 'instant' });
      } else {
        const b = addDays(end, MORE);
        await fetchDays(addDays(end, 1), b);
        end = b; renderStrip();
      }
    } catch { /* sem conexão: tenta de novo na próxima rolagem */ }
    growing = false;
    renderNav();
  };
  let idle, width = 0;
  strip.addEventListener('scroll', () => { renderNav(); clearTimeout(idle); idle = setTimeout(grow, 160); }, { passive: true });
  // Ao entrar na tela (ou girar o celular), encosta o primeiro dia visível na borda.
  new ResizeObserver(() => { if (strip.clientWidth && strip.clientWidth !== width) { width = strip.clientWidth; align(lead); renderNav(); } }).observe(strip);

  // Passar o dedo sobre as tarefas troca de dia.
  let touch = null;
  day.addEventListener('touchstart', (e) => { const t = e.touches[0]; touch = e.touches.length === 1 && t.clientX > 24 && t.clientX < innerWidth - 24 ? [t.clientX, t.clientY] : null; }, { passive: true });
  day.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = e.changedTouches[0], x = t.clientX - touch[0], y = t.clientY - touch[1];
    touch = null;
    const d = addDays(sel, x < 0 ? 1 : -1);
    if (Math.abs(x) > 60 && Math.abs(x) > Math.abs(y) * 2 && d >= first && d <= end) pick(d);
  }, { passive: true });

  const section = (title, rows) => (rows.length ? h('section.ad-sec', h('h3', title), h('div.ag-list', rows)) : null);

  const render = () => {
    const today = todaySP();
    const x = of(sel);
    renderStrip();
    renderNav();

    const name = sel === today ? 'Hoje' : sel === addDays(today, 1) ? 'Amanhã' : sel === addDays(today, -1) ? 'Ontem' : '';
    const date = `${WD_LONG[weekdayOf(sel)]}, ${Number(sel.slice(8))} de ${monthName(Number(sel.slice(5, 7)))}`;
    const made = x.total - x.open;
    const next = data.tasks.filter((t) => t.can_check && t.date > sel).map((t) => t.date).sort()[0];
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
  try { await fetchDays(first, end); render(); } catch (x) { render(); clear(day, h('p.muted', x.message)); }
  return { el, empty: ![...data.tasks, ...data.posts].some((x) => x.date >= todaySP()) };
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
    h('div.appr-head', h('h1', 'Agenda'), h('p.muted', 'O que você tem para fazer no dia. Deslize as datas para ver outros dias.')),
    el);
}
