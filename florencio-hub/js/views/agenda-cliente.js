// Agenda do cliente para a equipe: visão geral editável (posts, tarefas da Florêncio e do cliente),
// "como o cliente vê" e relatório com estatísticas do período.
import { api } from '../api.js';
import { h, clear, icon, href, toast, todaySP, addDays, weekdayOf, onNewDay, FORMAT, STATUS, PILLAR, FUNNEL, statusBadge, copyText } from '../ui.js';
import { teamFeed } from './feed.js';
import { resultsPanel } from './resultados.js';
import { aiPanel } from './analise.js';
import { loadBoot } from '../state.js';
import { qs, openNewContent } from './common.js';
import { taskEditor } from './tarefas.js';
import { dayAgenda, CLIENT_POST } from './agenda.js';
import { agency, da } from '../agencia.js';

const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const ddmm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const monday = (d) => addDays(d, -((weekdayOf(d) + 6) % 7));
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const DONE_POST = ['publicado', 'programado'];

// O período guarda a semana (ou o mês) inteira, para o relatório e as atrasadas, e vai sempre além de hoje.
function periodFor(preset, base) {
  if (preset === 'semana') return [monday(base), addDays(base, 6)];
  if (preset === 'mes') {
    const [y, m] = base.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), ahead = addDays(base, 13);
    return [`${base.slice(0, 7)}-01`, last > ahead ? last : ahead];
  }
  if (preset === '2meses') return [monday(base), addDays(base, 55)];
  return [monday(base), addDays(base, 13)];
}

function computeStats(tasks, posts, today) {
  const grp = (list) => ({
    total: list.length,
    feitas: list.filter((t) => t.status === 'feita').length,
    atrasadas: list.filter((t) => t.status === 'aberta' && t.date < today),
    hoje: list.filter((t) => t.date === today),
  });
  const byStatus = {};
  for (const p of posts) byStatus[p.status] = (byStatus[p.status] || 0) + 1;
  return {
    cliente: grp(tasks.filter((t) => t.side === 'cliente')),
    florencio: grp(tasks.filter((t) => t.side !== 'cliente')),
    posts: {
      total: posts.length, byStatus,
      prontos: posts.filter((p) => DONE_POST.includes(p.status)).length,
      atrasados: posts.filter((p) => p.date < today && !DONE_POST.includes(p.status)),
      hoje: posts.filter((p) => p.date === today),
    },
  };
}

export default async function agendaCliente(main, { id }) {
  await loadBoot();
  const { client, routines } = await api(`/clients/${id}`);
  let today = todaySP();
  let preset = '2semanas';
  let [from, to] = periodFor(preset, today);
  let tab = 'geral';
  let hideEmpty = false;
  let past = false; // dias passados ficam ocultos, a não ser que a pessoa peça ou escolha um período antigo
  const firstDay = () => (past || to < today || from > today ? from : today);
  let data = { tasks: [], posts: [] };

  const statsBox = h('div.ac-stats');
  const tabsBox = h('div.seg.no-print', { role: 'tablist' });
  // No celular as abas deslizam: tira o esmaecido da borda quando chega ao fim.
  tabsBox.addEventListener('scroll', () => tabsBox.classList.toggle('at-end', tabsBox.scrollLeft + tabsBox.clientWidth >= tabsBox.scrollWidth - 4), { passive: true });
  const periodBox = h('div.ac-period.no-print');
  const body = h('div');

  const fetchRange = async (a, b) => {
    const [t, c] = await Promise.all([
      api('/tasks' + qs({ cliente: id, de: a, ate: b })),
      api('/contents' + qs({ cliente: id, de: a, ate: b })),
    ]);
    return {
      tasks: t.tasks,
      posts: c.contents.filter((x) => x.publish_at && x.publish_at.slice(0, 10) >= a && x.publish_at.slice(0, 10) <= b)
        .map((x) => ({ ...x, date: x.publish_at.slice(0, 10), time: x.publish_at.slice(11, 16) })),
    };
  };

  const load = async () => {
    renderPeriod();
    clear(body, h('p.muted', 'Carregando…'));
    try { data = await fetchRange(from, to); } catch (x) { clear(body, h('p.muted', x.message)); return; }
    render();
  };

  const shift = (dir) => {
    const len = preset === 'semana' ? 7 : preset === '2semanas' ? 14 : preset === '2meses' ? 56 : (Date.parse(to) - Date.parse(from)) / 86400e3 + 1;
    if (preset === 'mes') {
      const [y, m] = from.split('-').map(Number);
      [from, to] = periodFor('mes', new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10));
    } else {
      [from, to] = dir > 0 ? [addDays(to, 1), addDays(to, len)] : [addDays(from, -len), addDays(from, -1)];
      if (preset !== 'custom' && from <= today && to >= today) [from, to] = periodFor(preset, today);
    }
    load();
  };

  const renderPeriod = () => {
    const presetBtn = (k, label) => h(`button${preset === k ? '.on' : ''}`, { type: 'button', onclick: () => { preset = k; [from, to] = periodFor(k, today); load(); } }, label);
    const fromIn = h('input', { type: 'date', value: from, 'aria-label': 'De' });
    const toIn = h('input', { type: 'date', value: to, 'aria-label': 'Até' });
    const apply = () => {
      if (!fromIn.value || !toIn.value || toIn.value < fromIn.value) return toast('Período inválido.', 'erro');
      if ((Date.parse(toIn.value) - Date.parse(fromIn.value)) / 86400e3 > 62) return toast('Escolha até 62 dias.', 'erro');
      preset = 'custom'; from = fromIn.value; to = toIn.value; past = from < today; load();
    };
    clear(periodBox,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Período anterior', onclick: () => shift(-1) }, icon('left')),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo período', onclick: () => shift(1) }, icon('right')),
      h('div.seg', presetBtn('semana', 'Semana'), presetBtn('2semanas', '2 semanas'), presetBtn('mes', 'Mês'), presetBtn('2meses', '2 meses')),
      h('span.ac-dates', fromIn, h('span', 'até'), toIn, h('button.btn.btn-light.btn-sm', { type: 'button', onclick: apply }, 'Ver')));
  };

  const renderTabs = () => {
    const t = (k, label) => h(`button${tab === k ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; render(); } }, label);
    const left = tabsBox.scrollLeft;
    clear(tabsBox, t('geral', 'Visão geral'), t('resultados', 'Resultados'), t('feed', 'Prévia do feed'), t('estrategia', 'Estratégia'), t('cliente', 'Como o cliente vê'), t('relatorio', 'Relatório'));
    tabsBox.scrollLeft = left;
    requestAnimationFrame(() => {
      const on = tabsBox.querySelector('.on');
      if (!on) return;
      if (on.offsetLeft + on.offsetWidth > tabsBox.scrollLeft + tabsBox.clientWidth) tabsBox.scrollLeft = on.offsetLeft + on.offsetWidth - tabsBox.clientWidth + 24;
      else if (on.offsetLeft < tabsBox.scrollLeft) tabsBox.scrollLeft = Math.max(0, on.offsetLeft - 8);
    });
  };

  const card = (title, big, sub, bar, extra) => h('div.ac-card',
    h('span.ac-card-t', title), h('b', big), bar !== null ? h('div.ac-bar', h('i', { style: { width: bar + '%' } })) : null,
    h('span.small.muted', sub), extra || null);

  const renderStats = (s) => {
    const late = (n) => (n ? `${n} atrasada${n > 1 ? 's' : ''}` : 'nenhuma atrasada');
    clear(statsBox,
      card(`Tarefas de ${client.contact_name || client.name}`, `${s.cliente.feitas} de ${s.cliente.total}`, `${pct(s.cliente.feitas, s.cliente.total)}% feitas · ${late(s.cliente.atrasadas.length)}`, pct(s.cliente.feitas, s.cliente.total)),
      card(`Tarefas ${da()}`, `${s.florencio.feitas} de ${s.florencio.total}`, `${pct(s.florencio.feitas, s.florencio.total)}% feitas · ${late(s.florencio.atrasadas.length)}`, pct(s.florencio.feitas, s.florencio.total)),
      card('Posts no período', String(s.posts.total), `${s.posts.prontos} programados ou publicados${s.posts.atrasados.length ? ` · ${s.posts.atrasados.length} com data vencida` : ''}`, pct(s.posts.prontos, s.posts.total),
        h('div.ac-chips', Object.entries(s.posts.byStatus).map(([k, n]) => h(`span.badge.st-${k}`, `${n} ${STATUS[k] || k}`)))),
      card(`Hoje · ${ddmm(today)}`, String(s.posts.hoje.length + s.cliente.hoje.length + s.florencio.hoje.length),
        `${s.posts.hoje.length} post${s.posts.hoje.length === 1 ? '' : 's'} · ${s.cliente.hoje.filter((t) => t.status === 'feita').length}/${s.cliente.hoje.length} do cliente · ${s.florencio.hoje.filter((t) => t.status === 'feita').length}/${s.florencio.hoje.length} ${da()}`, null));
  };

  // ----- Visão geral (editável) -----
  const taskChip = (t) => h(`button.mac-chip${t.status === 'feita' ? '.done' : ''}${t.status === 'aberta' && t.date < today ? '.late' : ''}`, {
    type: 'button', title: 'Abrir tarefa', onclick: () => taskEditor(t, {}, load),
  },
  h('span.mk', t.status === 'feita' ? '✓' : '○'),
  h('span.tx', `${t.time ? t.time + ' · ' : ''}${t.title}`),
  t.routine ? h('span.tag', 'rotina') : null,
  t.shared ? h('span.tag', 'com o cliente') : t.side !== 'cliente' && !t.visible_client ? h('span.tag', 'interna') : null);

  const postChip = (p) => h(`a.mac-chip.post${p.date < today && !DONE_POST.includes(p.status) ? '.late' : ''}`, { href: href(`conteudo/${p.id}`), title: 'Abrir post' },
    h('span.mk', icon(p.format === 'reel' || p.format === 'video' ? 'play' : 'file', 13)),
    h('span.tx', `${['aprovado', 'programado', 'publicado'].includes(p.status) && p.time ? p.time + ' · ' : ''}${p.title}`),
    h('span.tag', FORMAT[p.format] || p.format), statusBadge(p.status));

  const addBtn = (label, fn) => h('button.mac-add.no-print', { type: 'button', onclick: fn, title: label, 'aria-label': label }, icon('plus', 14));

  const renderOverview = () => {
    const rows = [];
    for (let d = firstDay(); d <= to; d = addDays(d, 1)) {
      const posts = data.posts.filter((p) => p.date === d);
      const flo = data.tasks.filter((t) => t.date === d && t.side !== 'cliente');
      const cli = data.tasks.filter((t) => t.date === d && t.side === 'cliente');
      if (hideEmpty && !posts.length && !flo.length && !cli.length && d !== today) continue;
      rows.push(h(`div.mac-row${d === today ? '.is-today' : ''}${d < today ? '.past' : ''}`,
        h('div.mac-day', h('b', DOW[weekdayOf(d)]), h('span', ddmm(d)), d === today ? h('span.tag', 'hoje') : null),
        h('div.mac-col', h('span.mac-lbl', 'Posts'), posts.map(postChip), addBtn(`Novo post em ${ddmm(d)}`, () => openNewContent({ client_id: id, publish_at: d + 'T12:00' }))),
        h('div.mac-col', h('span.mac-lbl', agency.curto), flo.map(taskChip), addBtn(`Nova tarefa ${da()} em ${ddmm(d)}`, () => taskEditor(null, { client_id: id, date: d, side: 'equipe' }, load))),
        h('div.mac-col', h('span.mac-lbl', 'Cliente'), cli.map(taskChip), addBtn(`Nova tarefa do cliente em ${ddmm(d)}`, () => taskEditor(null, { client_id: id, date: d, side: 'cliente' }, load)))));
    }
    const active = routines.filter((r) => r.active && (!r.end_date || r.end_date >= from));
    return [
      h('div.ac-tools.no-print',
        from < today && to >= today ? h('label.check', h('input', { type: 'checkbox', checked: past, onchange: (e) => { past = e.target.checked; render(); } }), 'Mostrar dias passados') : null,
        h('label.check', h('input', { type: 'checkbox', checked: hideEmpty, onchange: (e) => { hideEmpty = e.target.checked; render(); } }), 'Ocultar dias vazios'),
        h('span.small.muted', 'Clique num item para editar, concluir ou mudar a data. O + cria um item naquele dia.')),
      h('div.mac',
        h('div.mac-row.mac-head', h('div', 'Dia'), h('div', 'Posts'), h('div', agency.curto), h('div', client.contact_name ? `Cliente (${client.contact_name})` : 'Cliente')),
        rows.length ? rows : h('p.muted', { style: { padding: '1rem' } }, 'Nada neste período.')),
      h('div.card.ac-routines',
        h('h3', 'Rotinas', h('a.btn.btn-ghost.btn-sm.no-print', { href: href(`clientes/${id}`) }, 'Editar na ficha')),
        active.length ? h('div.rowlist', active.map((r) => h('div', h('span.r-main', h('b', r.title),
          h('small', `${r.side === 'cliente' ? 'Cliente' : agency.curto} · ${r.weekdays.split(',').map((x) => DOW[x]).join(', ')}${r.time ? ' · ' + r.time : ''}${r.start_date ? ' · de ' + ddmm(r.start_date) : ''}${r.end_date ? ' até ' + ddmm(r.end_date) : ''}`)))))
          : h('p.small.muted', 'Nenhuma rotina ativa neste período.')),
    ];
  };

  // ----- Como o cliente vê -----
  const renderClientView = () => {
    const asClient = async (a, b) => {
      const got = await fetchRange(a, b);
      return {
        tasks: got.tasks.filter((t) => t.visible_client || t.side === 'cliente').map((t) => ({ ...t, can_check: t.side === 'cliente' || t.shared })),
        posts: got.posts.map((p) => ({ ...p, label: CLIENT_POST[p.status] || p.status, approve_version_id: null, profile: p.profile_name ? { name: p.profile_name, color: p.profile_color } : null })),
      };
    };
    const phone = h('div.phone-in', h('p.muted', 'Carregando…'));
    dayAgenda(asClient, { readOnly: true }).then(({ el }) => clear(phone, el));
    return h('div.ac-preview',
      h('p.small.muted', `É assim que o cliente vê a agenda dele no celular: um dia por vez, começando por hoje. Tarefas internas ${da()} não aparecem. Aqui é só visualização.`),
      h('div.phone', phone));
  };

  // ----- Relatório -----
  const summaryText = (s) => {
    const L = [];
    L.push(`Relatório · ${client.name} · ${ddmm(from)} a ${ddmm(to)}/${to.slice(0, 4)}`);
    L.push(`Gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
    L.push('');
    L.push(`Tarefas do cliente: ${s.cliente.feitas} de ${s.cliente.total} feitas (${pct(s.cliente.feitas, s.cliente.total)}%) · ${s.cliente.atrasadas.length} atrasadas`);
    L.push(`Tarefas ${da()}: ${s.florencio.feitas} de ${s.florencio.total} feitas (${pct(s.florencio.feitas, s.florencio.total)}%) · ${s.florencio.atrasadas.length} atrasadas`);
    L.push(`Posts: ${s.posts.total} no período · ${Object.entries(s.posts.byStatus).map(([k, n]) => `${n} ${(STATUS[k] || k).toLowerCase()}`).join(' · ') || 'nenhum'}`);
    const todayItems = [...s.posts.hoje.map((p) => `Post: ${p.title} (${STATUS[p.status]})`), ...s.florencio.hoje.map((t) => `${agency.curto}: ${t.title}${t.status === 'feita' ? ' ✓' : ''}`), ...s.cliente.hoje.map((t) => `Cliente: ${t.title}${t.status === 'feita' ? ' ✓' : ''}`)];
    if (today >= from && today <= to) { L.push(''); L.push(`Hoje (${ddmm(today)}):`); L.push(...(todayItems.length ? todayItems.map((x) => '- ' + x) : ['- nada programado'])); }
    const late = [...s.cliente.atrasadas.map((t) => `${ddmm(t.date)} · Cliente · ${t.title}`), ...s.florencio.atrasadas.map((t) => `${ddmm(t.date)} · ${agency.curto} · ${t.title}`), ...s.posts.atrasados.map((p) => `${ddmm(p.date)} · Post · ${p.title} (${STATUS[p.status]})`)].sort();
    if (late.length) { L.push(''); L.push('Pendências atrasadas:'); L.push(...late.map((x) => '- ' + x)); }
    return L.join('\n');
  };

  const csv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Data', 'Horário', 'Tipo', 'Quem', 'Título', 'Situação', 'Concluído por', 'Concluído em', 'Visível ao cliente']];
    for (const p of data.posts) rows.push([ddmm(p.date) + '/' + p.date.slice(0, 4), p.time, `Post (${FORMAT[p.format] || p.format})`, agency.curto, p.title, STATUS[p.status] || p.status, '', '', 'sim']);
    for (const t of data.tasks) rows.push([ddmm(t.date) + '/' + t.date.slice(0, 4), t.time, t.routine ? 'Rotina' : 'Tarefa', t.side === 'cliente' ? 'Cliente' : agency.curto, t.title,
      t.status === 'feita' ? 'Feita' : (t.date < today ? 'Atrasada' : 'Aberta'), t.done_by_name, t.done_at ? new Date(t.done_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '', t.side === 'cliente' || t.visible_client ? 'sim' : 'não']);
    rows.sort((a, b) => (a === rows[0] ? -1 : b === rows[0] ? 1 : a[0].split('/').reverse().join('').localeCompare(b[0].split('/').reverse().join('')) || a[1].localeCompare(b[1])));
    const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `relatorio-${client.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${from}-a-${to}.csv` });
    document.body.append(a); a.click(); a.remove();
  };

  const renderReport = (s) => {
    const text = summaryText(s);
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const c = data.tasks.filter((t) => t.date === d && t.side === 'cliente');
      const f = data.tasks.filter((t) => t.date === d && t.side !== 'cliente');
      const p = data.posts.filter((x) => x.date === d);
      if (!c.length && !f.length && !p.length) continue;
      const cell = (list) => (list.length ? `${list.filter((t) => t.status === 'feita').length}/${list.length}` : '—');
      days.push(h(`tr${d === today ? '.is-today' : ''}`, h('td', `${DOW[weekdayOf(d)]} ${ddmm(d)}`), h('td', p.length ? p.map((x) => STATUS[x.status]).join(', ') : '—'), h('td', cell(f)), h('td', cell(c))));
    }
    const late = [...s.cliente.atrasadas, ...s.florencio.atrasadas].sort((a, b) => a.date.localeCompare(b.date));
    const done = data.tasks.filter((t) => t.status === 'feita').sort((a, b) => (b.done_at || '').localeCompare(a.done_at || ''));
    return [
      h('div.ac-tools.no-print',
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => copyText(text, 'Resumo copiado. Cole no WhatsApp ou e-mail.') }, icon('copy', 16), 'Copiar resumo'),
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: csv }, icon('download', 16), 'Baixar planilha (CSV)'),
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => window.print() }, icon('file', 16), 'Imprimir ou salvar PDF')),
      h('div.card', h('h3', 'Resumo'), h('pre.ac-summary', text)),
      h('div.card', h('h3', 'Dia a dia'), days.length ? h('table.ac-table', h('thead', h('tr', h('th', 'Dia'), h('th', 'Posts'), h('th', `${agency.curto} (feitas)`), h('th', 'Cliente (feitas)'))), h('tbody', days)) : h('p.small.muted', 'Nada no período.')),
      h('div.two-col',
        h('div.card', h('h3', `Atrasadas (${late.length})`), late.length ? h('div.rowlist', late.map((t) => h('div', h('span.r-main', h('b', t.title), h('small', `${ddmm(t.date)} · ${t.side === 'cliente' ? 'Cliente' : agency.curto}`))))) : h('p.small.muted', 'Nada atrasado.')),
        h('div.card', h('h3', `Concluídas (${done.length})`), done.length ? h('div.rowlist', done.slice(0, 40).map((t) => h('div', h('span.r-main', h('b', t.title), h('small', `${ddmm(t.date)} · ${t.side === 'cliente' ? 'Cliente' : agency.curto}${t.done_by_name ? ' · por ' + t.done_by_name : ''}`))))) : h('p.small.muted', 'Nenhuma ainda.'))),
    ];
  };

  // ----- Estratégia: equilíbrio de pilares e funil no período -----
  const bars = (title, map, key, hint) => {
    const total = data.posts.length;
    const counts = Object.keys(map).map((k) => [k, data.posts.filter((p) => p[key] === k).length]);
    const none = data.posts.filter((p) => !p[key]).length;
    return h('div.card',
      h('h3', title, h('span.small.muted', hint)),
      total ? h('div.sbars',
        counts.map(([k, n]) => h('div.sbar', h('span.sbar-l', map[k]), h('span.sbar-t', h('i', { style: { width: pct(n, total) + '%' } })), h('b', `${n}`))),
        none ? h('div.sbar.none', h('span.sbar-l', 'Sem marcação'), h('span.sbar-t', h('i', { style: { width: pct(none, total) + '%' } })), h('b', `${none}`)) : null)
        : h('p.small.muted', 'Nenhum post no período.'));
  };
  const strategyTips = () => {
    const total = data.posts.length;
    if (!total) return null;
    const share = (key, k) => pct(data.posts.filter((p) => p[key] === k).length, total);
    const tips = [];
    const marked = data.posts.filter((p) => p.pillar).length;
    if (marked < total) tips.push(`${total - marked} post(s) sem pilar: marque em cada post para a análise ficar completa.`);
    if (share('pillar', 'oferta') > 40) tips.push('Mais de 40% dos posts são de oferta. O público tende a cansar; equilibre com educação, prova social e bastidores.');
    if (marked && share('pillar', 'prova_social') === 0) tips.push('Nenhum post de prova social no período: depoimentos, obras entregues e resultados geram confiança para vender.');
    if (data.posts.some((p) => p.funnel) && share('funnel', 'fundo') === 0) tips.push('Nenhum post de conversão (fundo do funil): inclua chamadas claras para o WhatsApp ou orçamento.');
    if (data.posts.some((p) => p.funnel) && share('funnel', 'topo') === 0) tips.push('Nenhum post para atrair gente nova (topo do funil): sem isso, o público para de crescer.');
    if (!tips.length) tips.push('Boa distribuição de conteúdo no período.');
    return h('div.card', h('h3', 'Leitura rápida'), h('ul.tips', tips.map((t) => h('li', t))));
  };
  const renderStrategy = () => [
    (() => { const slot = h('div', h('p.muted', { style: { marginTop: '1rem' } }, 'Carregando análise da IA…')); aiPanel(id).then((el) => clear(slot, el)).catch((x) => clear(slot, h('p.muted', x.message))); return slot; })(),
    h('h3.rs-sec', 'Equilíbrio dos posts planejados'),
    h('p.small.muted', { style: { margin: '0 0 .6rem' } }, 'Equilíbrio dos posts do período. Marque o pilar e a etapa do funil em cada post (na tela do post, em Dados).'),
    h('div.two-col', bars('Pilares de conteúdo', PILLAR, 'pillar', 'sobre o que falamos'), bars('Etapa do funil', FUNNEL, 'funnel', 'para que serve')),
    strategyTips(),
  ];

  const render = () => {
    const s = computeStats(data.tasks, data.posts, today);
    renderTabs();
    renderStats(s);
    if (tab === 'resultados') {
      clear(body, h('p.muted', 'Carregando…'));
      resultsPanel(id, { team: true }).then((el) => { if (tab === 'resultados') clear(body, h('div', { style: { marginTop: '1rem' } }, el)); }).catch((x) => clear(body, h('p.muted', x.message)));
      return;
    }
    if (tab === 'feed') {
      clear(body, h('p.muted', 'Carregando…'));
      teamFeed(id, { STATUS }).then((el) => { if (tab === 'feed') clear(body, h('div', { style: { marginTop: '1rem' } }, el)); }).catch((x) => clear(body, h('p.muted', x.message)));
      return;
    }
    clear(body, ...(tab === 'geral' ? renderOverview() : tab === 'estrategia' ? renderStrategy() : tab === 'cliente' ? [renderClientView()] : renderReport(s)));
  };

  clear(main,
    h('a.back.no-print', { href: href(`clientes/${id}`) }, icon('left', 16), client.name),
    h('div.page-head',
      h('div', h('div.eyebrow', client.name), h('h1.page-title', 'Agenda do cliente'), h('p.small.muted.print-only', '')),
      h('div.tools.no-print',
        h('a.btn.btn-ghost', { href: href('calendario'), onclick: () => { try { const st = JSON.parse(localStorage.getItem('fh:calendario') || '{}'); st.f = { ...(st.f || {}), cliente: id, perfil: '' }; localStorage.setItem('fh:calendario', JSON.stringify(st)); } catch { /* */ } } }, icon('calendario', 18), 'Calendário'))),
    periodBox, statsBox, tabsBox, body);
  onNewDay(body, () => { today = todaySP(); if (preset !== 'custom') [from, to] = periodFor(preset, today); load(); });
  await load();
}
