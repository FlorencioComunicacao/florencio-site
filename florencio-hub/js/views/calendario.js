// Calendário: mês, semana e agenda em lista (celular).
import { api } from '../api.js';
import { h, clear, icon, href, select, todaySP, addDays, weekdayOf, monthName, WD_LONG, isMobile, onNewDay, statusBadge, profileTag, FORMAT, STATUS } from '../ui.js';
import { state, loadBoot, remember } from '../state.js';
import { qs, newButton, fab, openNewContent } from './common.js';
import { taskEditor, sideLabel } from './tarefas.js';
import { datesBetween } from '../datas.js';
import { openImport } from './importar.js';
import { agency, da } from '../agencia.js';

const KINDS = {
  data: { label: 'Datas comemorativas', short: '' },
  publicacao: { label: 'Publicação', short: '' },
  producao: { label: 'Prazo de produção', short: 'Produção' },
  aprovacao: { label: 'Prazo de aprovação', short: 'Aprovação' },
  tarefa: { label: `Tarefas ${da()}`, short: '' },
  tarefa_cliente: { label: 'Tarefas do cliente', short: '' },
};
const ORDER = { data: -1, publicacao: 0, producao: 1, aprovacao: 2, tarefa: 3, tarefa_cliente: 4 };
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export default async function calendario(main) {
  await loadBoot();
  const saved = remember('calendario') || {};
  const values = { cliente: '', perfil: '', responsavel: '', formato: '', status: '', ...saved.f };
  const kinds = { data: true, publicacao: true, producao: true, aprovacao: true, tarefa: true, tarefa_cliente: true, ...saved.k };
  let mode = saved.mode && !isMobile() ? saved.mode : (isMobile() ? 'lista' : 'mes');
  let anchor = todaySP();
  let past = false; // dias passados: ocultos sempre que o calendário abre; aparecem em "Mais filtros"

  const toolbar = h('div.cal-toolbar');
  const filtersBox = h('div.cal-filters');
  let panelOpen = false;
  const body = h('div');

  // Com o passado oculto, o período atual começa hoje e segue para a frente.
  const current = () => !past && (mode === 'semana' ? anchor <= todaySP() : anchor.slice(0, 7) <= todaySP().slice(0, 7));
  const later = (a, b) => (a > b ? a : b);

  const range = () => {
    const today = todaySP();
    if (mode === 'semana' && !past) { const start = later(anchor, today); return { from: start, to: addDays(start, 6) }; }
    if (mode === 'semana') {
      const start = addDays(anchor, -weekdayOf(anchor));
      return { from: start, to: addDays(start, 6) };
    }
    if (current()) anchor = today;
    const first = anchor.slice(0, 8) + '01';
    const [y, m] = anchor.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (mode === 'lista') return current() ? { from: today, to: new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10) } : { from: first, to: last }; // de hoje ao fim do mês seguinte
    if (current()) { // da semana atual em diante; no fim do mês, avança para o seguinte
      const start = addDays(today, -weekdayOf(today));
      return { from: start, to: later(addDays(last, 6 - weekdayOf(last)), addDays(start, 27)) };
    }
    return { from: addDays(first, -weekdayOf(first)), to: addDays(last, 6 - weekdayOf(last)) };
  };

  const save = () => remember('calendario', { f: values, k: kinds, mode });

  const load = async () => {
    save();
    renderToolbar();
    const { from: start, to } = range();
    const from = past ? start : later(start, todaySP()); // o que passou nem é buscado
    const [data, tdata] = await Promise.all([
      api('/contents' + qs({ ...values, de: from, ate: to })),
      kinds.tarefa || kinds.tarefa_cliente ? api('/tasks' + qs({ cliente: values.cliente, responsavel: values.responsavel, de: from, ate: to })) : { tasks: [] },
    ]);
    const events = [];
    if (kinds.data) for (const d of datesBetween(from, to)) events.push({ kind: 'data', date: d.date, time: '', d });
    for (const t of tdata.tasks) {
      const kind = t.side === 'cliente' ? 'tarefa_cliente' : 'tarefa';
      if (kinds[kind]) events.push({ kind, date: t.date, time: t.time, t });
    }
    for (const c of data.contents) {
      const push = (kind, date, time) => { if (kinds[kind] && date && date >= from && date <= to) events.push({ kind, date, time, c }); };
      push('publicacao', c.publish_at?.slice(0, 10), c.publish_at?.slice(11, 16));
      // Só os prazos definidos à mão: os automáticos aparecem em Hoje e na Produção, para não lotar o calendário.
      if (!c.due_auto?.production) push('producao', c.due_production, '');
      if (!c.due_auto?.approval) push('aprovacao', c.due_approval, '');
    }
    events.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.time || '99').localeCompare(b.time || '99'));
    const byDay = {};
    for (const e of events) (byDay[e.date] ||= []).push(e);
    if (mode === 'mes') renderMonth(start, to, byDay);
    else if (mode === 'semana') renderWeek(from, byDay);
    else renderList(from, to, byDay);
  };

  const renderToolbar = () => {
    const [y, m] = anchor.split('-').map(Number);
    const { from, to } = range();
    const dm = (d) => `${Number(d.slice(8))}/${d.slice(5, 7)}`;
    const now = current();
    const label = mode === 'semana' ? `${dm(from)} – ${dm(to)}`
      : mode === 'lista' && now ? `Hoje – ${dm(to)}`
        : `${monthName(m)} ${y}`;
    const step = (dir) => {
      if (mode === 'semana') anchor = addDays(past ? anchor : from, 7 * dir);
      else { const d = new Date(Date.UTC(y, m - 1 + dir * (mode === 'lista' && now ? 2 : 1), 1)); anchor = d.toISOString().slice(0, 10); }
      load();
    };
    const segBtn = (id, text) => h(`button${mode === id ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(mode === id), onclick: () => { mode = id; load(); } }, text);
    clear(toolbar,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Anterior', disabled: now, title: now ? 'Para ver dias passados, use Mais filtros' : null, onclick: () => step(-1) }, icon('left')),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo', onclick: () => step(1) }, icon('right')),
      h('span.period', label),
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { anchor = todaySP(); load(); } }, 'Hoje'),
      h('span', { style: { flex: 1 } }),
      h('div.seg', { role: 'group', 'aria-label': 'Visualização' }, segBtn('mes', 'Mês'), segBtn('semana', 'Semana'), segBtn('lista', 'Lista')));
    renderFilters();
  };

  // Filtros: só Cliente e Responsável à vista; o resto fica em "Mais filtros".
  const boot = state.boot;
  const optsFor = {
    cliente: () => [{ value: '', label: 'Todos os clientes' }, ...boot.clients.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))],
    responsavel: () => [{ value: '', label: 'Todos os responsáveis' }, { value: state.user.id, label: 'Eu' },
      ...boot.team.filter((t) => t.id !== state.user.id).map((t) => ({ value: t.id, label: t.name })), { value: 'nenhum', label: 'Sem responsável' }],
    perfil: () => [{ value: '', label: 'Todos' }, ...boot.profiles.filter((p) => !values.cliente || p.client_id === values.cliente).map((p) => ({ value: p.id, label: p.name }))],
    formato: () => [{ value: '', label: 'Todos' }, ...Object.entries(FORMAT).map(([value, label]) => ({ value, label }))],
    status: () => [{ value: '', label: 'Todas' }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))],
  };
  const LBL = { cliente: 'Cliente', responsavel: 'Responsável', perfil: 'Perfil', formato: 'Formato', status: 'Etapa' };
  const setF = (k, v) => { values[k] = v; if (k === 'cliente') values.perfil = ''; load(); };
  const sel = (k) => {
    const el = select(k, optsFor[k](), values[k] || '', { 'aria-label': LBL[k] });
    el.addEventListener('change', () => setF(k, el.value));
    return el;
  };
  const optLabel = (k) => optsFor[k]().find((o) => o.value === values[k])?.label || '';
  const extraCount = () => ['perfil', 'formato', 'status'].filter((k) => values[k]).length + Object.values(kinds).filter((v) => !v).length + (past ? 1 : 0);
  const setPast = (on) => { past = on; anchor = todaySP(); load(); };

  const renderFilters = () => {
    const n = extraCount();
    const chips = [
      past ? h('button.fchip', { type: 'button', title: 'Ocultar de novo', onclick: () => setPast(false) }, 'Com dias passados', h('span', { 'aria-hidden': 'true' }, '×')) : null,
      ...['perfil', 'formato', 'status'].filter((k) => values[k]).map((k) => h('button.fchip', { type: 'button', onclick: () => setF(k, '') }, `${LBL[k]}: ${optLabel(k)}`, h('span', { 'aria-hidden': 'true' }, '×'))),
      ...Object.entries(KINDS).filter(([k]) => !kinds[k]).map(([k, v]) => h('button.fchip', { type: 'button', title: 'Mostrar de novo', onclick: () => { kinds[k] = true; load(); } }, `Sem ${v.label.toLowerCase()}`, h('span', { 'aria-hidden': 'true' }, '×'))),
    ];
    const toggle = (k, label) => h(`button.ftoggle${kinds[k] ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(kinds[k]), onclick: () => { kinds[k] = !kinds[k]; load(); } },
      h(`i.dot.dk-${k}`), label);
    const anyActive = n || values.cliente || values.responsavel;
    clear(filtersBox,
      h('div.cf-row',
        h('label.cf-sel', icon('clientes', 16), sel('cliente')),
        h('label.cf-sel', icon('usuarios', 16), sel('responsavel')),
        h(`button.btn.btn-light.btn-sm.cf-more${panelOpen ? '.open' : ''}`, { type: 'button', 'aria-expanded': String(panelOpen), onclick: () => { panelOpen = !panelOpen; renderFilters(); } },
          icon('filter', 16), 'Mais filtros', n ? h('span.cf-count', String(n)) : null),
        anyActive ? h('button.link-btn.small', { type: 'button', onclick: () => {
          Object.keys(values).forEach((k) => { values[k] = ''; }); Object.keys(kinds).forEach((k) => { kinds[k] = true; }); setPast(false);
        } }, 'Limpar') : null,
        values.cliente ? h('a.btn.btn-ghost.btn-sm.cf-agenda', { href: href(`clientes/${values.cliente}/agenda`) }, 'Agenda e relatório do cliente') : null),
      panelOpen ? h('div.cf-panel',
        h('div.cf-group', h('span.cf-title', 'Dias passados'),
          h('div.cf-toggles', h(`button.ftoggle${past ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(past), onclick: () => setPast(!past) }, icon(past ? 'check' : 'clock', 14), 'Mostrar dias passados'))),
        h('div.cf-group', h('span.cf-title', 'Mostrar no calendário'),
          h('div.cf-toggles', toggle('data', 'Datas comemorativas'), toggle('publicacao', 'Publicações'), toggle('producao', 'Prazos de produção'), toggle('aprovacao', 'Prazos de aprovação'), toggle('tarefa', `Tarefas ${da()}`), toggle('tarefa_cliente', 'Tarefas do cliente'))),
        h('div.cf-group.cf-grid',
          h('label.field', h('span.field-label', 'Perfil'), sel('perfil')),
          h('label.field', h('span.field-label', 'Formato'), sel('formato')),
          h('label.field', h('span.field-label', 'Etapa'), sel('status')))) : null,
      !panelOpen && chips.some(Boolean) ? h('div.cf-chips', chips) : null);
  };

  const taskEv = (e, { long = false } = {}) => {
    const t = e.t;
    const tip = `Tarefa (${sideLabel(t)}): ${t.title}${t.time ? ` · ${t.time}${t.time_end ? ' às ' + t.time_end : ''}` : ''}${t.client_name ? ' · ' + t.client_name : ''}${t.status === 'feita' ? ' · concluída' : ''}`;
    return h(`button.ev.k-tarefa.side-${t.side}${t.status === 'feita' ? '.done' : ''}`, { type: 'button', title: tip, onclick: () => taskEditor(t, {}, load) },
      h('span.k', `${t.status === 'feita' ? '✓' : '○'}${t.time ? ' ' + t.time : ''}`),
      t.title,
      long ? h('div.small.muted', { style: { marginTop: '2px' } }, [values.cliente ? '' : t.client_name, t.shared ? `${agency.curto} e cliente` : t.side === 'cliente' ? 'Cliente' : (t.assignee_name || agency.curto)].filter(Boolean).join(' · ')) : null);
  };

  const ev = (e, opts = {}) => {
    if (e.t) return taskEv(e, opts);
    if (e.d) return h('div.ev.k-data', { title: `Data comemorativa: ${e.d.name}` }, '✦ ', e.d.name);
    const { long = false } = opts;
    const c = e.c;
    const tip = `${KINDS[e.kind].label}: ${c.title} · ${c.client_name}${c.profile_name ? ' · ' + c.profile_name : ''} · ${STATUS[c.status]}${e.kind === 'publicacao' && c.publish_end > e.time ? ` · ${e.time} às ${c.publish_end}` : ''}`;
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
    const now = current();
    const cells = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const list = byDay[d] || [];
      const gone = !past && d < today;
      const num = d.slice(8) === '01' && d.slice(0, 7) !== month ? `1/${d.slice(5, 7)}` : Number(d.slice(8));
      cells.push(h(`div.day${gone || (d.slice(0, 7) !== month && !now) ? '.out' : ''}${d === today ? '.is-today' : ''}`,
        h('div.n', h('span', num), gone ? null : addBtn(d)),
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
        h('h4', h('span', `${d === today ? 'hoje, ' : ''}${DOW[weekdayOf(d)]} ${Number(d.slice(8))}`), ' ', addBtn(d)),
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
    if (todayEl && past && mode === 'lista') setTimeout(() => todayEl.scrollIntoView({ block: 'start' }), 50);
  };

  const listRow = (e) => {
    if (e.d) return h('div.item.date-row', h('span.thumb', '✦'), h('span', h('div.t', e.d.name), h('div.reason', 'Data comemorativa: vale um post?')), h('span'));
    if (e.t) {
      const t = e.t;
      return h(`button.item.task-row.side-${t.side}${t.status === 'feita' ? '.done' : ''}`, { type: 'button', onclick: () => taskEditor(t, {}, load) },
        h('span.thumb', t.status === 'feita' ? icon('check', 18) : (t.time || icon('clock', 18))),
        h('span', { style: { minWidth: 0 } },
          h('div.t', t.title),
          h('div.meta', t.client_name ? h('span', t.client_name) : null, h('span', t.shared ? `Com o cliente${t.assignee_name ? ' · ' + t.assignee_name : ''}` : t.side === 'cliente' ? 'Tarefa do cliente' : (t.assignee_name || agency.curto)), t.routine ? h('span.badge', 'Rotina') : null),
          h('div.reason', t.status === 'feita' ? `Concluída${t.done_by_name ? ' por ' + t.done_by_name : ''}` : (t.time ? (t.time_end ? `${t.time} às ${t.time_end}` : `Às ${t.time}`) : 'Tarefa do dia'))),
        h('span.side', h(`span.badge${t.side === 'cliente' ? '.st-aguardando' : ''}`, sideLabel(t))));
    }
    const c = e.c;
    return h('a.item', { href: href(`conteudo/${c.id}`) },
      h('span.thumb', { style: c.profile_color ? { background: c.profile_color, color: '#fff' } : null }, e.kind === 'publicacao' ? (e.time || '—') : icon(e.kind === 'producao' ? 'producao' : 'check', 18)),
      h('span', { style: { minWidth: 0 } },
        h('div.t', c.title),
        h('div.meta', h('span', c.client_name), profileTag(c.profile_name, c.profile_color), h('span', FORMAT[c.format])),
        h('div.reason', e.kind === 'publicacao' ? 'Publicação prevista' : KINDS[e.kind].label)),
      h('span.side', statusBadge(c.status)));
  };

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Planejamento'), h('h1.page-title', 'Calendário')),
      h('div.tools',
        h('button.btn.btn-ghost', { type: 'button', onclick: () => openImport({ clientId: values.cliente, onDone: load }) }, icon('upload', 18), 'Importar planejamento'),
        h('button.btn.btn-ghost', { type: 'button', onclick: () => taskEditor(null, { client_id: values.cliente }, load) }, icon('check', 18), 'Tarefa'),
        h('span.hide-mobile', newButton(() => ({ client_id: values.cliente }))))),
    toolbar,
    filtersBox,
    body,
    fab(() => ({ client_id: values.cliente })));
  onNewDay(body, () => { anchor = todaySP(); load(); });
  await load();
}
