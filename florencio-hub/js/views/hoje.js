// Tela "Hoje": o que precisa ser feito, por quem e até quando.
import { api } from '../api.js';
import { h, clear, icon, href, field, select, formData, busy, modal, toast, empty, todaySP, addDays, WD_LONG, weekdayOf, monthName, fmtDay, firstName } from '../ui.js';
import { state, loadBoot, remember } from '../state.js';
import { contentRow, filterBar, qs, newButton, fab } from './common.js';
import { noticeCard } from '../avisos.js';

const BUCKETS = [
  { key: 'atrasadas', label: 'Atrasadas ou em risco', hot: true, emptyText: 'Nada atrasado.' },
  { key: 'hoje', label: 'Para hoje', emptyText: 'Nada marcado para hoje.' },
  { key: 'ajustes', label: 'Ajustes pedidos pelos clientes', emptyText: 'Nenhum ajuste pendente.' },
  { key: 'aguardando', label: 'Aguardando aprovação', emptyText: 'Nada aguardando o cliente.' },
  { key: 'proximas', label: 'Aprovados com publicação próxima', emptyText: 'Nada para os próximos 7 dias.' },
];

export default async function hoje(main) {
  await loadBoot();
  const values = remember('hoje') || { cliente: '', responsavel: '' };
  if (values.cliente && !state.boot.clients.some((c) => c.id === values.cliente)) values.cliente = '';
  const body = h('div');
  const head = h('div.page-head');
  let lastLoad = 0;

  const load = async () => {
    lastLoad = Date.now();
    const data = await api('/today' + qs(values));
    render(data);
  };

  const render = ({ today, buckets }) => {
    const d = today;
    const [y, m, day] = d.split('-').map(Number);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(new Date()));
    const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    const n = (k) => buckets[k].length;
    clear(head,
      h('div',
        h('div.eyebrow', `${WD_LONG[weekdayOf(d)]}, ${day} de ${monthName(m)}${y !== new Date().getFullYear() ? ' de ' + y : ''}`),
        h('h1.page-title', `${greet}, ${firstName(state.user.name)}`),
        h('p.sub', summaryText(buckets))),
      h('div.tools.hide-mobile',
        h('button.btn.btn-ghost', { type: 'button', onclick: () => taskModal(null, load) }, icon('plus', 18), 'Tarefa'),
        newButton(() => ({ client_id: values.cliente }))));

    const summary = h('div.summary', BUCKETS.map((b) =>
      h(`a${b.hot && n(b.key) ? '.hot' : ''}`, { href: '#b-' + b.key, onclick: (e) => { e.preventDefault(); document.getElementById('b-' + b.key)?.scrollIntoView({ behavior: 'smooth' }); } },
        h('b', n(b.key)), h('span', b.label.replace(' pedidos pelos clientes', '').replace(' com publicação próxima', ': próximos')))));

    const section = (b) => h(`section.bucket${b.hot && n(b.key) ? '.hot' : ''}`, { id: 'b-' + b.key },
      h('h2.section-title', b.label, h('span.count', n(b.key))),
      h('div.items', n(b.key) ? buckets[b.key].map((it) => it.type === 'tarefa' ? taskRow(it, load, b.hot) : contentRow(it, { reason: it.reason, hot: b.hot })) : h('div.empty-line', b.emptyText)));

    clear(body,
      summary,
      h('div.today-grid',
        h('div', section(BUCKETS[0]), section(BUCKETS[1]), section(BUCKETS[2])),
        h('div', section(BUCKETS[3]), section(BUCKETS[4]))),
      Object.values(buckets).every((x) => !x.length) && !values.cliente && !values.responsavel && !state.boot.clients.length
        ? empty('Comece cadastrando um cliente.', h('a.btn.btn-primary', { href: href('clientes') }, 'Ir para Clientes'))
        : null);
  };

  clear(main, head, noticeCard(state.user.role), filterBar({ keys: ['cliente', 'responsavel'], values, store: 'hoje', onChange: load }), body,
    h('div.only-mobile', { style: { marginTop: '1rem' } }, h('button.btn.btn-ghost.btn-block', { type: 'button', onclick: () => taskModal(null, load) }, icon('plus', 18), 'Nova tarefa')),
    fab(() => ({ client_id: values.cliente })));
  await load();

  // Atualiza ao virar o dia e ao voltar para a aba.
  const onDay = () => load();
  const onVis = () => { if (document.visibilityState === 'visible' && Date.now() - lastLoad > 60000) load(); };
  window.addEventListener('fh:dia', onDay);
  document.addEventListener('visibilitychange', onVis);
  return () => { window.removeEventListener('fh:dia', onDay); document.removeEventListener('visibilitychange', onVis); };
}

function summaryText(b) {
  const parts = [];
  if (b.atrasadas.length) parts.push(`${b.atrasadas.length} em atraso ou risco`);
  if (b.hoje.length) parts.push(`${b.hoje.length} para hoje`);
  if (b.ajustes.length) parts.push(`${b.ajustes.length} com ajustes`);
  if (b.aguardando.length) parts.push(`${b.aguardando.length} aguardando aprovação`);
  return parts.length ? parts.join(' · ') : 'Tudo em dia.';
}

function taskRow(t, reload, hot) {
  const done = async (status, btn) => busy(btn, async () => {
    try {
      await api(`/tasks/${t.id}`, { method: 'PATCH', body: { status } });
      toast(status === 'feita' ? 'Tarefa concluída.' : 'Ocorrência pulada.');
      reload();
    } catch (x) { toast(x.message, 'erro'); }
  });
  const check = h('button.taskcheck', { type: 'button', title: 'Concluir', 'aria-label': `Concluir: ${t.title}`, onclick: (e) => done('feita', e.currentTarget) }, icon('check', 16));
  return h(`div.item${hot ? '.hot' : ''}`,
    check,
    h('span', { style: { minWidth: 0 } },
      h('div.t', t.title),
      h('div.meta',
        t.client_name ? h('span', t.client_name) : null,
        t.time ? h('span', icon('clock', 13), ' ', t.time) : null,
        t.assignee_name ? h('span', '· ' + t.assignee_name) : h('span', '· sem responsável'),
        t.routine ? h('span.badge', 'Rotina') : null),
      h('div.reason', t.date < todaySP() ? `Era para ${fmtDay(t.date)}` : t.reason)),
    h('span.side',
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => taskModal(t, reload) }, 'Reagendar'),
      t.routine ? h('button.btn.btn-ghost.btn-sm.hide-mobile', { type: 'button', onclick: (e) => done('pulada', e.currentTarget) }, 'Pular') : null));
}

// Criar tarefa avulsa ou reagendar/pular uma ocorrência
function taskModal(task, reload) {
  const boot = state.boot;
  modal(task ? 'Reagendar tarefa' : 'Nova tarefa', (close) => {
    const err = h('div.form-error', { hidden: true });
    const form = h('form', err,
      task ? h('p.muted', { style: { marginBottom: '1rem' } }, task.title) :
        field('Tarefa', h('input', { type: 'text', name: 'title', required: true, maxLength: 200, placeholder: 'Ex.: Enviar pauta da semana' })),
      task ? null : field('Cliente', select('client_id', [{ value: '', label: 'Sem cliente' }, ...boot.clients.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))], '')),
      h('div.grid-2',
        field('Data', h('input', { type: 'date', name: 'due_date', required: true, value: task ? (task.date < todaySP() ? todaySP() : addDays(task.date, 1)) : todaySP() })),
        field('Horário', h('input', { type: 'time', name: 'due_time', value: task?.time || '' }))),
      field('Responsável', select('assignee_id', [{ value: '', label: 'Sem responsável' }, ...boot.team.map((u) => ({ value: u.id, label: u.name }))], task ? task.assignee_id || '' : state.user.id)),
      h('div.actions',
        task?.routine ? h('button.btn.btn-ghost', { type: 'button', onclick: async (e) => {
          await busy(e.currentTarget, async () => {
            try { await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status: 'pulada' } }); toast('Ocorrência pulada.'); close(); reload(); } catch (x) { toast(x.message, 'erro'); }
          });
        } }, 'Pular esta vez') : null,
        h('button.btn.btn-primary', { type: 'submit' }, task ? 'Reagendar' : 'Criar tarefa')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const d = formData(form);
          if (task) await api(`/tasks/${task.id}`, { method: 'PATCH', body: { due_date: d.due_date, due_time: d.due_time, assignee_id: d.assignee_id } });
          else await api('/tasks', { method: 'POST', body: d });
          toast(task ? 'Tarefa reagendada.' : 'Tarefa criada.');
          close();
          reload();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}
