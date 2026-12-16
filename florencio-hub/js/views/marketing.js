import { api } from '../api.js';
import { go, loadBoot } from '../state.js';
import { busy, clear, field, h, href, select, toast } from '../ui.js';
import { agency } from '../agencia.js';

export default async function marketing(main, { id }) {
  const { clients } = await loadBoot();
  const account = select('client', [{ value: '', label: 'Escolha um cliente' },
    ...clients.map(client => ({ value: client.id, label: client.name }))], id || '');
  account.addEventListener('change', () => go(account.value ? 'ia/' + account.value : 'ia'));
  const workspace = h('div.stack');
  clear(main, h('h1.page-title', `IA ${agency.curto}`), h('div.card', field('Cliente', account)), workspace);
  if (!id) return;

  const path = '/marketing/' + id;
  const data = await api(path);
  const prompt = h('textarea', { required: true, maxLength: 4000, rows: 4, placeholder: 'Ex.: Planeje a próxima semana de conteúdo para este cliente.' });
  const send = h('button.btn.btn-primary', { type: 'submit', disabled: !data.configured }, 'Enviar pedido');
  const weekly = h('button.btn.btn-light', {
    type: 'button', onclick: () => {
      prompt.value = 'Planeje a próxima semana de segunda a domingo. Considere o escopo contratado e o calendário existente. Sugira os temas, formatos, datas, roteiros, legendas e chamadas para ação.';
      prompt.focus();
    },
  }, 'Planejar próxima semana');
  const form = h('form.card', h('h2', data.client), field('O que vamos criar?', prompt),
    data.configured ? null : h('p.small.muted', 'O provedor de IA precisa ser configurado para responder aos pedidos.'),
    h('div.actions', weekly, send));
  const history = h('div.stack', { 'aria-live': 'polite' });
  workspace.append(form, history);

  const renderHistory = turns => clear(history, h('h2', 'Conversas do cliente'), turns.length
    ? turns.map(turn => renderTurn(turn, path, refresh))
    : h('p.small.muted', 'Os pedidos e materiais deste cliente ficam guardados aqui.'));
  async function refresh() { renderHistory((await api(path)).turns); }
  renderHistory(data.turns);
  form.addEventListener('submit', event => {
    event.preventDefault();
    busy(send, async () => {
      prompt.readOnly = true;
      weekly.disabled = true;
      send.textContent = 'Preparando resposta…';
      try {
        await api(path, { method: 'POST', body: { prompt: prompt.value } });
        prompt.value = '';
        await refresh();
      } catch (error) { toast(error.message, 'erro'); }
      finally {
        prompt.readOnly = false;
        weekly.disabled = false;
        send.textContent = 'Enviar pedido';
      }
    });
  });
}

function renderTurn(turn, path, refresh) {
  const run = (button, action, body) => busy(button, async () => {
    try {
      await api(path + '/' + turn.id + '/' + action, { method: 'POST', body });
      await refresh();
      toast(action === 'note' ? 'Orientação salva.' : 'Ideias adicionadas à produção.');
    } catch (error) { toast(error.message, 'erro'); }
  });
  const note = h('textarea', { rows: 3, maxLength: 2000 }, turn.saved_note ?? turn.suggested_note);
  const noteButton = h('button.btn.btn-light', { type: 'button', onclick: () => run(noteButton, 'note', { note: note.value }) }, 'Salvar na base do cliente');
  const drafts = h('button.btn.btn-primary', { type: 'button', onclick: () => run(drafts, 'drafts', {}) }, 'Criar ideias na produção');
  return h('article.card.stack',
    h('h3', 'Seu pedido'), h('p.ai-text', turn.request),
    h('h3', `IA ${agency.curto}`), h('p.ai-text', turn.answer),
    turn.posts.map(post => h('details', h('summary', [post.title, post.format, post.publish_at?.replace('T', ' às ')].filter(Boolean).join(' · ')),
      h('p.ai-text', post.briefing), h('p.ai-text', post.caption))),
    turn.posts.length ? (turn.drafts_created_at
      ? h('p', 'Ideias criadas. ', h('a.back', { href: href('producao') }, 'Abrir Produção'))
      : drafts) : null,
    h('details', { open: Boolean(turn.suggested_note || turn.saved_note) },
      h('summary', 'Orientação para futuros planejamentos'), field('Orientação do cliente', note), noteButton));
}
