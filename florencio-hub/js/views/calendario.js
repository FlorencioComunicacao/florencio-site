// Calendário: mês, semana e agenda em lista (celular).
import { api } from '../api.js';
import { h, clear, icon, href, todaySP, addDays, weekdayOf, monthName, WD_LONG, isMobile, statusBadge, profileTag, FORMAT, STATUS } from '../ui.js';
import { state, loadBoot, remember } from '../state.js';
import { filterBar, qs, newButton, fab, openNewContent } from './common.js';

const KINDS = {
  publicacao: { label: 'Publicação', short: '' },
  producao: { label: 'Prazo de produção', short: 'Produção' },
  aprovacao: { label: 'Prazo de aprovação', short: 'Aprovação' },
};
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export default async function calendario(main) {
  await loadBoot();
  const saved = remember('calendario') || {};
  const values = { cliente: '', perfil: '', responsavel: '', formato: '', status: '', ...saved.f };
  const kinds = { publicacao: true, producao: true, aprovacao: true, ...saved.k };
  let mode = saved.mode && !isMobile() ? saved.mode : (isMobile() ? 'lista' : 'mes');
  let anchor = todaySP();

  const toolbar = h('div.cal-toolbar');
  const legend = h('div.legend');
  const body = h('div');

  const range = () => {
    if (mode === 'semana') {
      const start = addDays(anchor, -weekdayOf(anchor));
      return { from: start, to: addDays(start, 6) };
    }
    const first = anchor.slice(0, 8) + '01';
    const [y, m] = anchor.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (mode === 'lista') return { from: first, to: last };
    return { from: addDays(first, -weekdayOf(first)), to: addDays(last, 6 - weekdayOf(last)) };
  };

  const save = () => remember('calendario', { f: values, k: kinds, mode });

  const load = async () => {
    save();
    renderToolbar();
    const { from, to } = range();
    const data = await api('/contents' + qs({ ...values, de: from, ate: to }));
    const events = [];
    for (const c of data.contents) {
      const push = (kind, date, time) => { if (kinds[kind] && date && date >= from && date <= to) events.push({ kind, date, time, c }); };
      push('publicacao', c.publish_at?.slice(0, 10), c.publish_at?.slice(11, 16));
      push('producao', c.due_production, '');
      push('aprovacao', c.due_approval, '');
    }
    events.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
    const byDay = {};
    for (const e of events) (byDay[e.date] ||= []).push(e);
    if (mode === 'mes') renderMonth(from, to, byDay);
    else if (mode === 'semana') renderWeek(from, byDay);
    else renderList(from, to, byDay);
  };

  const renderToolbar = () => {
    const [y, m] = anchor.split('-').map(Number);
    const { from, to } = range();
    const label = mode === 'semana'
      ? `${Number(from.slice(8))}/${from.slice(5, 7)} – ${Number(to.slice(8))}/${to.slice(5, 7)}`
      : `${monthName(m)} ${y}`;
    const step = (dir) => {
      if (mode === 'semana') anchor = addDays(anchor, 7 * dir);
      else { const d = new Date(Date.UTC(y, m - 1 + dir, 1)); anchor = d.toISOString().slice(0, 10); }
      load();
    };
    const segBtn = (id, text) => h(`button${mode === id ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(mode === id), onclick: () => { mode = id; load(); } }, text);
    clear(toolbar,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Anterior', onclick: () => step(-1) }, icon('left')),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo', onclick: () => step(1) }, icon('right')),
      h('span.period', label),
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { anchor = todaySP(); load(); } }, 'Hoje'),
      h('span', { style: { flex: 1 } }),
      h('div.seg', { role: 'group', 'aria-label': 'Visualização' }, segBtn('mes', 'Mês'), segBtn('semana', 'Semana'), segBtn('lista', 'Lista')));
    clear(legend, Object.entries(KINDS).map(([k, v]) =>
      h('label.chip-check', h('input', { type: 'checkbox', checked: kinds[k], onchange: (e) => { kinds[k] = e.target.checked; load(); } }), h('span', v.label))));
  };

  const ev = (e, { long = false } = {}) => {
    const c = e.c;
    const tip = `${KINDS[e.kind].label}: ${c.title} · ${c.client_name}${c.profile_name ? ' · ' + c.profile_name : ''} · ${STATUS[c.status]}`;
    return h(`a.ev.k-${e.kind}`, { href: href(`conteudo/${c.id}`), title: tip, style: { '--c': c.profile_color || '#0F3D3E' } },
      e.kind !== 'publicacao' ? h('span.k', KINDS[e.kind].short + ':') : (e.time ? h('span.k', e.time) : null),
      c.title,
      long ? h('div.small.muted', { style: { marginTop: '2px' } }, `${c.client_name}${c.profile_name ? ' · ' + c.profile_name : ''}`) : null,
      long ? h('div', { style: { marginTop: '4px' } }, statusBadge(c.status)) : null);
  };

  const addBtn = (d) => h('button.add', { type: 'button', 'aria-label': `Novo conteúdo em ${d}`, onclick: () => openNewContent({ client_id: values.cliente, publish_at: d + 'T12:00' }) }, icon('plus', 14));

  const renderMonth = (from, to, byDay) => {
    const today = todaySP();
    const month = anchor.slice(0, 7);
    const cells = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const list = byDay[d] || [];
      cells.push(h(`div.day${d.slice(0, 7) !== month ? '.out' : ''}${d === today ? '.is-today' : ''}`,
        h('div.n', h('span', Number(d.slice(8))), addBtn(d)),
        list.slice(0, 4).map((e) => ev(e)),
        list.length > 4 ? h('button.link-btn.small', { type: 'button', onclick: () => { anchor = d; mode = 'semana'; load(); } }, `+${list.length - 4} mais`) : null));
    }
    clear(body, h('div.month', DOW.map((d) => h('div.dow', d)), cells));
  };

  const renderWeek = (from, byDay) => {
    const today = todaySP();
    const cols = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(from, i);
      cols.push(h(`div.col${d === today ? '.is-today' : ''}`,
        h('h4', h('span', `${DOW[i]} ${Number(d.slice(8))}`), ' ', addBtn(d)),
        (byDay[d] || []).map((e) => ev(e, { long: true }))));
    }
    clear(body, h('div.week', cols));
  };

  const renderList = (from, to, byDay) => {
    const today = todaySP();
    const out = [];
    let todayEl = null;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const list = byDay[d] || [];
      if (!list.length && d !== today) continue;
      const head = h(`div.dayhead${d === today ? '.is-today' : ''}`, `${d === today ? 'Hoje · ' : ''}${WD_LONG[weekdayOf(d)]}, ${Number(d.slice(8))}/${d.slice(5, 7)}`);
      if (d === today) todayEl = head;
      out.push(head, h('div.items', list.length ? list.map((e) => listRow(e)) : h('div.empty-line', 'Nada neste dia.')));
    }
    clear(body, out.length ? h('div.agenda', out) : h('div.empty', 'Nada neste mês com os filtros escolhidos.'));
    if (todayEl && mode === 'lista') setTimeout(() => todayEl.scrollIntoView({ block: 'start' }), 50);
  };

  const listRow = (e) => {
    const c = e.c;
    return h('a.item', { href: href(`conteudo/${c.id}`) },
      h('span.thumb', { style: { background: c.profile_color || 'var(--mint-soft)', color: '#fff', fontSize: '.72rem', fontWeight: 600 } }, e.kind === 'publicacao' ? (e.time || '—') : icon(e.kind === 'producao' ? 'producao' : 'check', 18)),
      h('span', { style: { minWidth: 0 } },
        h('div.t', c.title),
        h('div.meta', h('span', c.client_name), profileTag(c.profile_name, c.profile_color), h('span', FORMAT[c.format])),
        h('div.reason', e.kind === 'publicacao' ? 'Publicação prevista' : KINDS[e.kind].label)),
      h('span.side', statusBadge(c.status)));
  };

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Planejamento'), h('h1.page-title', 'Calendário')),
      h('div.tools.hide-mobile', newButton(() => ({ client_id: values.cliente })))),
    toolbar,
    filterBar({ keys: ['cliente', 'perfil', 'responsavel', 'formato', 'status'], values, onChange: load }),
    legend,
    body,
    fab(() => ({ client_id: values.cliente })));
  await load();
}
