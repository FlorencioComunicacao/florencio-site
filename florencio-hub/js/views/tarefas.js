// Editor de tarefa da equipe: criar, editar, concluir, pular ou excluir.
// Uma tarefa pode ser da Florêncio ou do cliente, e aparecer (ou não) na agenda do cliente.
import { api } from '../api.js';
import { h, field, select, formData, busy, modal, toast, todaySP, fmtDay } from '../ui.js';
import { state, loadBoot } from '../state.js';
import { agency, na } from '../agencia.js';

export const SIDE = { equipe: agency.curto, cliente: 'Cliente', ambos: 'Ambos' };
export const sideLabel = (t) => SIDE[t.shared ? 'ambos' : t.side];

export async function taskEditor(task, preset = {}, onDone) {
  await loadBoot();
  const boot = state.boot;
  modal(task ? 'Tarefa' : 'Nova tarefa', (close) => {
    const err = h('div.form-error', { hidden: true });
    const sideSel = select('side', [{ value: 'equipe', label: `${agency.curto} (equipe)` }, { value: 'cliente', label: 'Cliente' }, { value: 'ambos', label: `${agency.curto} e cliente` }], (task?.shared ? 'ambos' : task?.side) || preset.side || 'equipe');
    const clientSel = select('client_id', [{ value: '', label: 'Sem cliente' }, ...boot.clients.filter((c) => c.active || c.id === task?.client_id).map((c) => ({ value: c.id, label: c.name }))], task?.client_id || preset.client_id || '');
    const visible = h('input', { type: 'checkbox', name: 'visible_client', checked: task ? task.visible_client : true });
    const visibleRow = h('label.check', visible, 'Mostrar na agenda do cliente');
    const assigneeRow = field(`Responsável ${na()}`, select('assignee_id', [{ value: '', label: 'Sem responsável' }, ...boot.team.map((u) => ({ value: u.id, label: u.name }))], task ? task.assignee_id || '' : (preset.side === 'cliente' ? '' : state.user.id)));
    const sync = () => {
      const isClient = sideSel.value === 'cliente';
      visibleRow.hidden = sideSel.value !== 'equipe' || !clientSel.value;
      assigneeRow.hidden = isClient;
    };
    if (task) clientSel.disabled = true;
    sideSel.addEventListener('change', sync);
    clientSel.addEventListener('change', sync);

    const setStatus = (status, label) => async (e) => busy(e.currentTarget, async () => {
      try { await api(`/tasks/${task.id}`, { method: 'PATCH', body: { status } }); toast(label); close(); onDone?.(); } catch (x) { toast(x.message, 'erro'); }
    });

    const form = h('form', err,
      task && task.status !== 'aberta' ? h('p.small.muted', { style: { marginBottom: '.8rem' } },
        `${task.status === 'feita' ? 'Concluída' : 'Pulada'}${task.done_by_name ? ' por ' + task.done_by_name : ''}${task.done_at ? ' em ' + fmtDay(task.done_at.slice(0, 10)) : ''}.`) : null,
      field('Tarefa', h('input', { type: 'text', name: 'title', required: true, maxLength: 200, value: task?.title || '', placeholder: 'Ex.: Publicar projeto 3D' })),
      h('div.grid-2', field('Cliente', clientSel), field('Quem faz', sideSel)),
      visibleRow,
      field('Data', h('input', { type: 'date', name: 'due_date', required: true, value: task?.date || preset.date || todaySP() })),
      h('div.grid-2',
        field('Início', h('input', { type: 'time', name: 'due_time', value: task?.time || '' })),
        field('Fim', h('input', { type: 'time', name: 'due_time_end', value: task?.time_end || '' }))),
      assigneeRow,
      field(`Prioridade ${na()}`, select('priority', [{ value: '', label: 'Sem prioridade' }, { value: 'alta', label: 'Alta' }, { value: 'media', label: 'Média' }, { value: 'baixa', label: 'Baixa' }], task?.priority || ''), 'Só a equipe vê.'),
      field('Observação', h('textarea', { name: 'notes', rows: task?.notes?.length > 160 ? 8 : 2, maxLength: 2000, placeholder: 'Detalhes, links, combinados…' }, task?.notes || '')),
      task?.routine ? h('p.small.muted', 'Esta tarefa vem de uma rotina. Mudanças aqui valem só para este dia.') : null,
      task?.radar ? h('p.small.muted', 'Esta tarefa nasceu no Radar de Inteligência.') : null,
      h('div.actions',
        task && task.status === 'aberta' ? h('button.btn.btn-ghost', { type: 'button', onclick: setStatus('feita', 'Tarefa concluída.') }, 'Concluir') : null,
        task && task.status !== 'aberta' ? h('button.btn.btn-ghost', { type: 'button', onclick: setStatus('aberta', 'Tarefa reaberta.') }, 'Reabrir') : null,
        task?.routine && task.status === 'aberta' ? h('button.btn.btn-ghost', { type: 'button', onclick: setStatus('pulada', 'Ocorrência pulada.') }, 'Pular esta vez') : null,
        task && !task.routine ? h('button.btn.btn-ghost', { type: 'button', onclick: async (e) => {
          if (!confirm('Excluir esta tarefa?')) return;
          await busy(e.currentTarget, async () => { try { await api(`/tasks/${task.id}`, { method: 'DELETE' }); toast('Tarefa excluída.'); close(); onDone?.(); } catch (x) { toast(x.message, 'erro'); } });
        } }, 'Excluir') : null,
        h('button.btn.btn-primary', { type: 'submit' }, task ? 'Salvar' : 'Criar tarefa')));
    sync();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const d = formData(form);
          const bodyData = {
            title: d.title, due_date: d.due_date, due_time: d.due_time || '', due_time_end: d.due_time ? d.due_time_end || '' : '', side: d.side === 'cliente' ? 'cliente' : 'equipe', shared: d.side === 'ambos', notes: d.notes || '',
            visible_client: !!d.visible_client || d.side === 'ambos', assignee_id: d.side === 'cliente' ? '' : (d.assignee_id || ''),
          };
          if (task) await api(`/tasks/${task.id}`, { method: 'PATCH', body: bodyData });
          else await api('/tasks', { method: 'POST', body: { ...bodyData, client_id: d.client_id || '' } });
          toast(task ? 'Tarefa salva.' : 'Tarefa criada.');
          close(); onDone?.();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}
