// Edição de vídeo: a equipe pede aqui e o Claude edita no computador da agência, com o agente
// "editor-audiovisual-profissional" (cortes, 1.2x, luz, legendas). Os vídeos ficam no iCloud, nunca no Hub.
import { api } from '../api.js';
import { h, clear, icon, href, field, select, formData, busy, modal, toast, empty, copyText, fmtStamp, confirmDialog } from '../ui.js';
import { state, loadBoot } from '../state.js';
import { agency, da } from '../agencia.js';

const STATUS_CLASS = { pendente: 'st-pendente', editando: 'st-producao', pronto: 'st-aprovado', erro: 'st-erro', cancelado: 'st-substituida' };
const COMANDO = `Edite os vídeos pendentes do ${agency.hub}`;

export default async function edicao(main) {
  await loadBoot();
  let filter = 'todos';

  const load = async () => {
    const { edits } = await api('/edits');
    const shown = filter === 'todos' ? edits : edits.filter((e) => (filter === 'abertos' ? ['pendente', 'editando'].includes(e.status) : e.status === filter));
    const count = (f) => edits.filter((e) => (f === 'abertos' ? ['pendente', 'editando'].includes(e.status) : e.status === f)).length;
    const tab = (key, label, n) => h(`button${filter === key ? '.active' : ''}`, { type: 'button', role: 'tab', 'aria-selected': filter === key, onclick: () => { filter = key; load(); } }, label, n != null ? h('small', ` ${n}`) : null);
    clear(main,
      h('div.page-head',
        h('div', h('div.eyebrow', 'Vídeo'), h('h1.page-title', 'Edição de vídeo'),
          h('p.sub', `Peça a edição aqui. O Claude edita no computador da agência, no padrão ${da()} (sem vícios de linguagem e pausas, 1.2x, luz corrigida e legendas), e salva o vídeo final na pasta do iCloud.`)),
        h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: () => requestModal(load) }, icon('plus', 18), 'Novo pedido'))),
      h('div.two-col',
        h('div.stack',
          h('div.seg', { role: 'tablist', 'aria-label': 'Filtrar pedidos' },
            tab('todos', 'Todos', edits.length), tab('abertos', 'Na fila', count('abertos')), tab('pronto', 'Prontos', count('pronto')), tab('erro', 'Com problema', count('erro'))),
          shown.length ? h('div.stack.edit-list', shown.map((e) => card(e, load)))
            : h('div.card', empty(filter === 'todos' ? 'Nenhum pedido de edição ainda. Clique em “Novo pedido”.' : 'Nada por aqui.'))),
        howCard()));
  };
  await load();
}

function card(e, reload) {
  const linkInput = h('input', { type: 'url', inputMode: 'url', value: e.result_link, placeholder: 'Cole o link do iCloud do vídeo final', 'aria-label': 'Link do vídeo final' });
  const patch = (btn, payload, msg) => busy(btn, async () => {
    try { await api(`/edits/${e.id}`, { method: 'PATCH', body: payload }); toast(msg); reload(); } catch (x) { toast(x.message, 'erro'); }
  });
  return h('div.card.edit-card',
    h('div.ec-head',
      h('div', h('b', e.title), h('small.muted', [e.client_name, e.content_title ? `post: ${e.content_title}` : '', `pedido por ${e.created_by_name || '—'} ${fmtStamp(e.created_at)}`].filter(Boolean).join(' · '))),
      h(`span.badge.${STATUS_CLASS[e.status] || 'st-ideia'}`, e.status_label)),
    h('dl.ec-info',
      h('dt', 'Vídeo bruto no iCloud'), h('dd', h('code', e.source)),
      h('dt', 'Padrão'), h('dd', `${e.speed}x · ${e.subtitles ? 'com legendas' : 'sem legendas'}`),
      e.instructions ? [h('dt', 'Instruções'), h('dd', e.instructions)] : null,
      e.result_file ? [h('dt', 'Vídeo final salvo em'), h('dd', h('code', e.result_file))] : null),
    e.report ? h('details.ec-report', h('summary', e.status === 'erro' ? 'O que aconteceu' : 'Relatório da edição'), h('p', e.report)) : null,
    e.status === 'editando' ? h('p.small.muted', `O Claude começou a editar ${fmtStamp(e.started_at)}.`) : null,
    e.status === 'pronto' ? h('div.ec-link',
      h('small.muted', e.content_id
        ? 'No iPhone, abra o vídeo final no app Arquivos › Compartilhar › Copiar link e cole aqui. O link vai direto para o post, pronto para enviar ao cliente aprovar.'
        : 'No iPhone, abra o vídeo final no app Arquivos › Compartilhar › Copiar link e cole aqui para guardar.'),
      h('div.linkbox', linkInput,
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (ev) => patch(ev.currentTarget, { result_link: linkInput.value.trim() }, e.content_id ? 'Link salvo e colocado no post.' : 'Link salvo.') }, 'Salvar link'),
        e.content_id ? h('a.btn.btn-ghost.btn-sm', { href: href(`conteudo/${e.content_id}`) }, 'Abrir post') : null)) : null,
    h('div.ec-actions',
      e.status === 'erro' || e.status === 'pronto' ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (ev) => patch(ev.currentTarget, { status: 'pendente' }, 'Pedido voltou para a fila.') }, 'Editar de novo') : null,
      e.status === 'editando' ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (ev) => patch(ev.currentTarget, { status: 'pendente' }, 'Pedido voltou para a fila.') }, 'Voltar para a fila') : null,
      e.status !== 'editando' ? h('button.btn.btn-ghost.btn-sm.btn-del', { type: 'button', onclick: (ev) => busy(ev.currentTarget, async () => {
        if (!(await confirmDialog('Excluir este pedido?', 'Só o pedido sai do Hub. Os vídeos no iCloud continuam lá.', 'Excluir', true))) return;
        try { await api(`/edits/${e.id}`, { method: 'DELETE' }); toast('Pedido excluído.'); reload(); } catch (x) { toast(x.message, 'erro'); }
      }) }, 'Excluir') : null));
}

function howCard() {
  return h('div.card', h('h3', 'Como funciona'),
    h('ol.steps',
      h('li', 'Coloque o vídeo bruto na pasta do iCloud Drive (a mesma compartilhada com o cliente).'),
      h('li', 'Clique em ', h('b', 'Novo pedido'), ' e diga onde está o vídeo e o que precisa.'),
      h('li', 'No Claude, no computador da agência, peça:', h('div.linkbox', { style: { marginTop: '.4rem' } }, h('input', { type: 'text', readOnly: true, value: COMANDO }), h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(COMANDO) }, icon('copy', 16), 'Copiar'))),
      h('li', 'O Claude edita, salva o vídeo final na pasta ', h('b', 'Editados'), ' (ao lado do original, sem apagar nada) e marca o pedido como ', h('b', 'Pronto'), ' aqui.'),
      h('li', 'Copie o link do iCloud do vídeo final e cole no pedido: ele vai direto para o post, pronto para enviar ao cliente aprovar.')),
    h('p.small.muted', { style: { marginTop: '.6rem' } }, 'O Hub guarda só o pedido. Os vídeos ficam no iCloud. O Claude não inventa falas, não muda o rosto nem a voz e avisa no relatório o que não conseguiu fazer.'));
}

function requestModal(onDone) {
  const clients = (state.boot?.clients || []).filter((c) => c.active !== 0 && c.active !== false);
  modal('Novo pedido de edição', (close) => {
    const err = h('div.form-error', { hidden: true });
    const contentSel = select('content_id', [{ value: '', label: '— nenhum —' }], '');
    const loadContents = async (clientId) => {
      clear(contentSel, h('option', { value: '' }, '— nenhum —'));
      if (!clientId) return;
      try {
        const { contents } = await api(`/contents?cliente=${encodeURIComponent(clientId)}`);
        contents.filter((c) => ['reel', 'video', 'stories', 'outro'].includes(c.format) && !['publicado', 'programado'].includes(c.status))
          .forEach((c) => contentSel.append(h('option', { value: c.id }, `${c.title}${c.publish_at ? ' · ' + c.publish_at.slice(8, 10) + '/' + c.publish_at.slice(5, 7) : ''}`)));
      } catch { /* lista opcional */ }
    };
    const clientSel = select('client_id', [{ value: '', label: '— escolha —' }, ...clients.map((c) => ({ value: c.id, label: c.name }))], '', { onchange: (ev) => loadContents(ev.target.value) });
    const form = h('form', err,
      field('Nome do pedido', h('input', { type: 'text', name: 'title', maxLength: 160, required: true, placeholder: 'Ex.: Reels Horizonte — obra semana 2' })),
      field('Cliente', clientSel),
      field('Post (opcional)', contentSel, 'Quando o vídeo ficar pronto, o link vai direto para este post.'),
      field('Onde está o vídeo bruto no iCloud Drive', h('input', { type: 'text', name: 'source', maxLength: 500, required: true, placeholder: 'Ex.: Horizonte/Brutos/IMG_1234.MOV' }), 'Pasta e nome do arquivo dentro do iCloud Drive. Se forem vários, informe a pasta.'),
      field('Instruções (opcional)', h('textarea', { name: 'instructions', rows: 4, maxLength: 4000, placeholder: 'Ex.: começar no “Bom dia”, cortar o final, destacar “entrega em 12 meses” na legenda.' })),
      h('div.grid-2',
        field('Velocidade', select('speed', ['1', '1.1', '1.2', '1.25', '1.3', '1.5'].map((v) => ({ value: v, label: v === '1' ? 'Normal (1x)' : `${v}x` })), '1.2')),
        h('label.check', { style: { alignSelf: 'end', marginBottom: '.9rem' } }, h('input', { type: 'checkbox', name: 'subtitles', checked: true }), ' Legendas')),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Pedir edição')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const b = formData(form);
          await api('/edits', { method: 'POST', body: { ...b, client_id: b.client_id || null, content_id: b.content_id || null } });
          close(); toast('Pedido criado. Agora é só pedir ao Claude: “' + COMANDO + '”.'); onDone();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}
