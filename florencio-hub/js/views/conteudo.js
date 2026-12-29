// Cartão único do conteúdo: peça, textos, datas, aprovação, comentários e histórico.
import { api, mediaUrl, Upload, uploadsFor, onUploadsChange, getUploadConfig } from '../api.js';
import {
  h, clear, icon, href, field, select, formData, busy, modal, toast, confirmDialog, copyText,
  FORMAT, STATUS, VERSION_STATUS, PILLAR, FUNNEL, statusBadge, fmtDay, fmtStamp, fmtDateTime, fmtSize, todaySP,
} from '../ui.js';
import { state, loadBoot, profilesOf } from '../state.js';
import { viewer, videoLink } from './viewer.js';
import { deadlines } from '../prazos.js';
import { agency } from '../agencia.js';
import { copyAsJpg } from '../foto-jpg.js';
import { leavePost } from '../app.js';

const EDITABLE = ['title', 'profile_id', 'format', 'pillar', 'funnel', 'assignee_id', 'due_production', 'due_approval', 'publish_at', 'briefing', 'caption', 'internal_notes'];
const CAPTION_LIMIT = 2200;

export default async function conteudo(main, { id }) {
  await loadBoot();
  let data = await api(`/contents/${id}`);
  let original = pickFields(data.content);
  let dirty = false;
  const draftKey = `fh:draft:${id}`;

  const S = {
    head: h('div'), notices: h('div'), viewer: h('div'), media: h('div.card'), cover: h('div.card'),
    actions: h('div.card'), versions: h('div.card'), comments: h('div.card'), history: h('details.card'),
  };
  const saveBar = h('div.savebar', { hidden: true },
    h('span', 'Alterações não salvas'),
    h('span', { style: { display: 'flex', gap: '.5rem' } },
      h('button.btn.btn-ghost.btn-sm', { type: 'button', style: { color: 'var(--off)', borderColor: 'rgba(255,255,255,.3)' }, onclick: () => discard() }, 'Descartar'),
      h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => save(e.currentTarget) }, 'Salvar')));

  // ---------- Formulário ----------
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); save(saveBar.querySelector('.btn-primary')); } });
  const markDirty = () => {
    const cur = currentFields();
    dirty = EDITABLE.some((k) => (cur[k] ?? '') !== (original[k] ?? ''));
    saveBar.hidden = !dirty;
    try {
      if (dirty) localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), fields: cur }));
      else localStorage.removeItem(draftKey);
    } catch { /* */ }
  };
  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);
  form.addEventListener('input', () => showDeadlines());

  const currentFields = () => {
    const d = formData(form);
    const out = {};
    for (const k of EDITABLE) if (k in d) out[k] = d[k];
    if ('title' in titleInput) out.title = titleInput.value;
    return out;
  };

  const titleInput = h('input.title-input', { type: 'text', name: 'title', 'aria-label': 'Título', maxLength: 200, value: data.content.title });
  titleInput.addEventListener('input', markDirty);

  // Prazo em branco = automático, calculado pela data de publicação. Mostra a data que está valendo.
  const showDeadlines = () => {
    const v = (n) => form.querySelector(`[name=${n}]`)?.value || '';
    const d = deadlines({ publish_at: v('publish_at'), format: v('format'), due_production: v('due_production'), due_approval: v('due_approval') });
    for (const [name, k] of [['due_production', 'production'], ['due_approval', 'approval']]) {
      const hint = form.querySelector(`[name=${name}]`)?.parentElement.querySelector('.hint');
      if (hint) hint.textContent = d.auto[k] ? `Automático: ${fmtDay(d[k])}. Preencha para mudar.` : d[k] ? 'Definido pela equipe. Apague para voltar ao automático.' : 'Calculado quando houver data de publicação.';
    }
  };
  const renderForm = () => {
    const c = data.content;
    const profiles = profilesOf(c.client_id);
    const caption = h('textarea.tall', { name: 'caption', placeholder: 'Legenda do post…' }, c.caption || '');
    const counter = h('div.counter');
    const upd = () => { counter.textContent = `${caption.value.length} / ${CAPTION_LIMIT}`; counter.classList.toggle('over', caption.value.length > CAPTION_LIMIT); };
    caption.addEventListener('input', upd); upd();
    clear(form,
      h('div.card',
        h('h3', 'Dados'),
        h('div.grid-2',
          field('Perfil de destino', select('profile_id', [{ value: '', label: profiles.length ? 'Escolha o perfil' : 'Sem perfis' }, ...profiles.map((p) => ({ value: p.id, label: p.name }))], c.profile_id || '')),
          field('Formato', select('format', Object.entries(FORMAT).map(([value, label]) => ({ value, label })), c.format))),
        h('div.grid-2',
          field('Pilar de conteúdo', select('pillar', [{ value: '', label: 'Sem pilar' }, ...Object.entries(PILLAR).map(([value, label]) => ({ value, label }))], c.pillar || ''), 'Sobre o que é o post.'),
          field('Etapa do funil', select('funnel', [{ value: '', label: 'Sem etapa' }, ...Object.entries(FUNNEL).map(([value, label]) => ({ value, label }))], c.funnel || ''), 'Para que serve: atrair, nutrir ou vender.')),
        field('Responsável', select('assignee_id', [{ value: '', label: 'Sem responsável' }, ...state.boot.team.map((t) => ({ value: t.id, label: t.name }))], c.assignee_id || '')),
        h('div.grid-3',
          field('Publicação prevista', h('input', { type: 'datetime-local', name: 'publish_at', value: c.publish_at || '' })),
          field('Prazo interno de produção', h('input', { type: 'date', name: 'due_production', value: c.due_production || '' }), ' '),
          field('Prazo de aprovação', h('input', { type: 'date', name: 'due_approval', value: c.due_approval || '' }), ' '))),
      h('div.card',
        h('h3', 'Roteiro ou briefing'),
        h('textarea.tall', { name: 'briefing', placeholder: 'Roteiro, ideia, referências…', 'aria-label': 'Roteiro ou briefing' }, c.briefing || '')),
      h('div.card',
        h('h3', 'Legenda', h('span.badge.st-aguardando', 'O cliente vê')),
        caption, counter),
      h('div.card',
        h('h3', 'Notas internas', h('span.badge', 'Só a equipe vê')),
        h('textarea', { name: 'internal_notes', placeholder: 'Combinados, observações da produção…', 'aria-label': 'Notas internas' }, c.internal_notes || '')),
      h('button', { type: 'submit', hidden: true }));
    showDeadlines();
  };

  const applyDraft = () => {
    let draft;
    try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { /* */ }
    if (!draft?.fields) return;
    const differs = EDITABLE.some((k) => k in draft.fields && (draft.fields[k] ?? '') !== (original[k] ?? ''));
    if (!differs) { localStorage.removeItem(draftKey); return; }
    for (const [k, v] of Object.entries(draft.fields)) {
      if (k === 'title') titleInput.value = v;
      else if (form.elements[k]) form.elements[k].value = v;
    }
    form.elements.caption?.dispatchEvent(new Event('input'));
    markDirty();
    S.notices.prepend(h('div.notice.notice-warn', icon('alert'), h('span', 'Recuperamos alterações que ainda não tinham sido salvas neste aparelho. Revise e toque em Salvar.')));
  };

  const save = (btn) => busy(btn, async () => {
    const cur = currentFields();
    const changed = {};
    for (const k of EDITABLE) if ((cur[k] ?? '') !== (original[k] ?? '')) changed[k] = cur[k];
    if (!Object.keys(changed).length) { markDirty(); return; }
    try {
      await api(`/contents/${id}`, { method: 'PATCH', body: changed });
      try { localStorage.removeItem(draftKey); } catch { /* */ }
      toast('Salvo.');
      await refresh({ form: true });
    } catch (x) {
      toast(x.message, 'erro'); // o texto continua nos campos e no rascunho local
    }
  });

  const discard = async () => {
    if (!(await confirmDialog('Descartar alterações?', 'O texto que não foi salvo será perdido.', 'Descartar', true))) return;
    try { localStorage.removeItem(draftKey); } catch { /* */ }
    titleInput.value = data.content.title;
    renderForm();
    markDirty();
  };

  // ---------- Recarregar ----------
  const refresh = async ({ form: withForm = false } = {}) => {
    data = await api(`/contents/${id}`);
    if (withForm) {
      original = pickFields(data.content);
      titleInput.value = data.content.title;
      renderForm();
      markDirty();
    }
    renderAll();
  };

  // ---------- Cabeçalho e avisos ----------
  const renderHead = () => {
    const c = data.content;
    const last = data.versions[0];
    clear(S.head,
      h('a.back', { href: href('producao') }, icon('left', 16), 'Produção'),
      titleInput,
      h('div.statusbar',
        statusBadge(c.status),
        h('a.small', { href: href(`clientes/${c.client_id}`) }, c.client_name),
        c.profile ? h('span.ptag', h('i', { style: { background: c.profile.color } }), `${c.profile.name}${c.profile.handle ? ' · ' + c.profile.handle : ''}`) : null,
        last ? h('span.small.muted', `Versão ${last.number}: ${VERSION_STATUS[last.status].toLowerCase()}`) : null,
        c.is_demo ? h('span.badge.demo-tag', 'Exemplo') : null));
    const n = [];
    if (last && data.unsent_changes && !['publicado'].includes(c.status)) {
      n.push(last.status === 'aprovado'
        ? h('div.notice.notice-warn', icon('alert'), h('span', h('b', 'Alterado depois da aprovação. '), 'A versão aprovada não é mais a atual: envie a nova versão para o cliente aprovar.'))
        : h('div.notice.notice-info', icon('alert'), h('span', `Há alterações que o cliente ainda não viu (versão ${last.number} foi enviada antes delas).`)));
    }
    if (c.status === 'ajustes') {
      const req = [...data.comments].reverse().find((x) => x.kind === 'ajuste');
      n.push(h('div.notice.notice-danger', icon('chat'), h('span', h('b', 'Ajuste pedido pelo cliente: '), req?.body || '')));
    }
    clear(S.notices, n);
  };

  // ---------- Peça ----------
  const renderViewer = () => {
    const media = data.media.filter((m) => m.role === 'midia' && m.status === 'pronto')
      .map((m) => ({ ...m, preview: data.media.find((p) => p.role === 'previa' && p.preview_of === m.id && p.status === 'pronto') || null }));
    const cover = data.media.find((m) => m.id === data.content.cover_media_id);
    const link = data.content.media_link;
    clear(S.viewer, link && !media.length ? videoLink(link, { cover }) : viewer(media, { cover }));
  };

  let limits = { maxMb: 5120, partMb: 10 };
  getUploadConfig().then((l) => { limits = l; renderMedia(); }).catch(() => {});
  const limitText = () => `Até ${limits.maxMb >= 1024 ? (limits.maxMb / 1024).toLocaleString('pt-BR') + ' GB' : limits.maxMb + ' MB'} por arquivo · enviado em partes, pode retomar se a conexão cair${limits.modoTeste ? ' · modo de teste: espaço total limitado até ativar o armazenamento R2' : ''}`;

  const startUploads = (files, meta) => {
    for (const f of files) new Upload(f, { content_id: id, ...meta }).start();
    renderMedia();
  };

  const picker = (accept, multiple, onFiles) => {
    const input = h('input', { type: 'file', accept, multiple, hidden: true, onchange: () => { onFiles([...input.files]); input.value = ''; } });
    return input;
  };

  const renderMedia = () => {
    const main = data.media.filter((m) => m.role === 'midia');
    const ups = uploadsFor('content_id', id).filter((u) => u.meta.role === 'midia');
    // Vídeos são sempre por link (iCloud). Upload só de imagens.
    const isVideoFormat = ['reel', 'video'].includes(data.content.format);
    const onlyImages = (files) => {
      const ok = files.filter((f) => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name));
      if (ok.length < files.length) toast('Vídeos vão por link: cole o link do iCloud no campo "Link do vídeo".', 'erro');
      if (ok.length) startUploads(ok, { role: 'midia' });
    };
    const input = picker('image/*,.heic', true, onlyImages);
    const drop = h('div.dropzone', { tabIndex: 0, role: 'button', onclick: () => input.click(), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } } },
      icon('upload', 22), h('span', h('b', 'Adicionar imagens'), ' — toque ou arraste aqui'), h('small', limitText()), input);
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); onlyImages([...e.dataTransfer.files]); });

    const row = (m, i) => {
      const preview = data.media.find((p) => p.role === 'previa' && p.preview_of === m.id);
      const pUps = uploadsFor('content_id', id).filter((u) => u.meta.role === 'previa' && u.meta.preview_of === m.id && u.state !== 'pronto');
      const isMov = m.kind === 'video' && (m.mime === 'video/quicktime' || /\.mov$/i.test(m.filename));
      const pInput = picker('video/mp4,.mp4', false, (files) => startUploads(files, { role: 'previa', preview_of: m.id }));
      let sub = null;
      if (m.kind === 'video') {
        sub = h('div.sub',
          preview ? h('span', icon('check', 14), ` Prévia para o cliente: ${preview.filename} (${fmtSize(preview.size)}) `, h('button.link-btn', { type: 'button', onclick: () => pInput.click() }, 'trocar'))
            : isMov ? h('div.notice.notice-warn', { style: { margin: '.4rem 0 0' } }, icon('alert', 16), h('span',
              'Vídeo .MOV do iPhone: o original fica guardado. Ele abre no iPhone, mas pode não tocar em Android e Windows. ',
              h('button.link-btn', { type: 'button', onclick: () => pInput.click() }, 'Enviar prévia MP4 (H.264)'), ' para garantir.'))
              : h('button.link-btn', { type: 'button', onclick: () => pInput.click() }, 'Enviar prévia MP4 opcional'),
          pUps.map(uploadRow), pInput);
      }
      return h('div.mrow',
        h('span.mt', m.kind === 'image' ? h('img', { src: mediaUrl(m.id), alt: '', loading: 'lazy' }) : icon(m.kind === 'video' ? 'play' : 'file', 20), main.length > 1 ? h('em', i + 1) : null),
        h('span', { style: { minWidth: 0 } }, h('div.nm', m.filename), h('div.sz', `${m.kind === 'video' ? 'Vídeo' : m.kind === 'image' ? 'Imagem' : 'Arquivo'} · ${fmtSize(m.size)}`)),
        h('span.ops',
          main.length > 1 ? h('button.icon-btn', { type: 'button', 'aria-label': 'Mover para cima', disabled: i === 0, onclick: () => move(i, -1) }, icon('up', 18)) : null,
          main.length > 1 ? h('button.icon-btn', { type: 'button', 'aria-label': 'Mover para baixo', disabled: i === main.length - 1, onclick: () => move(i, 1) }, icon('down', 18)) : null,
          h('a.icon-btn', { href: mediaUrl(m.id, true), download: m.filename, 'aria-label': 'Baixar original', title: 'Baixar original' }, icon('download', 18)),
          h('button.icon-btn', { type: 'button', 'aria-label': 'Remover', title: 'Remover', onclick: () => remove(m) }, icon('trash', 18))),
        sub);
    };
    const listed = h('div.media-list', main.map(row), ups.filter((u) => u.state !== 'pronto').map(uploadRow));
    clear(S.media, isVideoFormat
      ? [h('h3', 'Vídeo', data.content.media_link ? h('span.badge.st-aguardando', 'O cliente vê') : null), linkBox(true), main.length ? listed : null]
      : [h('h3', data.content.format === 'carrossel' ? 'Imagens do carrossel (em ordem)' : 'Imagens', h('span.muted.small', main.length ? `${main.length} arquivo(s)` : '')),
        h('a.btn.btn-light.art-cta', { href: href(`conteudo/${id}/arte`) }, icon('paleta', 18), data.content.art_json ? 'Editar arte com a marca' : 'Criar arte com a marca do cliente'),
        listed, h('div', { style: { marginTop: '.8rem' } }, drop), linkBox(false)]);

    // Capa
    const cover = data.media.find((m) => m.id === data.content.cover_media_id);
    const cUps = uploadsFor('content_id', id).filter((u) => u.meta.role === 'capa' && u.state !== 'pronto');
    const cInput = picker('image/*', false, (files) => startUploads(files, { role: 'capa' }));
    clear(S.cover,
      h('h3', 'Capa', h('span.badge.st-aguardando', 'O cliente vê')),
      cover ? h('div.mrow',
        h('span.mt', h('img', { src: mediaUrl(cover.id), alt: '' })),
        h('span', { style: { minWidth: 0 } }, h('div.nm', cover.filename), h('div.sz', fmtSize(cover.size))),
        h('span.ops',
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => cInput.click() }, 'Trocar'),
          h('button.icon-btn', { type: 'button', 'aria-label': 'Remover capa', onclick: () => remove(cover) }, icon('trash', 18))))
        : h('button.btn.btn-light', { type: 'button', onclick: () => cInput.click() }, icon('upload', 18), 'Enviar capa'),
      cUps.map(uploadRow), cInput);
  };

  // Link externo do vídeo (iCloud, Drive, Dropbox): para vídeos grandes, sem enviar o arquivo ao Hub.
  const linkBox = (primary) => {
    const cur = data.content.media_link || '';
    const input = h('input', { type: 'url', inputMode: 'url', value: cur, placeholder: 'Cole aqui o link do iCloud', 'aria-label': 'Link do vídeo' });
    const save = (value, btn) => busy(btn, async () => {
      try {
        await api(`/contents/${id}`, { method: 'PATCH', body: { media_link: value } });
        toast(value ? 'Link do vídeo salvo. O cliente vê o botão "Assistir o vídeo".' : 'Link removido.');
        await refresh();
      } catch (x) { toast(x.message, 'erro'); }
    });
    return h(`div.media-link${primary ? '.primary' : ''}`,
      h('div.ml-head', icon('link', 18), h('b', primary ? 'Link do vídeo no iCloud' : 'Tem vídeo? Cole o link do iCloud'), !primary && cur ? h('span.badge.st-aguardando', 'O cliente vê') : null),
      h('p.small.muted', 'No iPhone, abra o vídeo, toque em Compartilhar › Copiar link do iCloud e cole aqui. Na aprovação, o cliente toca em "Assistir o vídeo", o vídeo abre no iPhone dele e depois ele volta para aprovar.'),
      h('div.linkbox', input,
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => save(input.value.trim(), e.currentTarget) }, cur ? 'Salvar' : 'Salvar link'),
        cur ? h('a.btn.btn-ghost.btn-sm', { href: cur, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir') : null,
        cur ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => save('', e.currentTarget) }, 'Remover') : null));
  };

  const uploadRow = (u) => {
    const pct = Math.round(u.progress * 100);
    return h('div.mrow',
      h('span.mt', icon(u.state === 'erro' ? 'alert' : 'upload', 20)),
      h('span', { style: { minWidth: 0 } },
        h('div.nm', u.file.name),
        h('div.sz', u.state === 'erro' ? h('span', { style: { color: 'var(--danger)' } }, u.error) : `${fmtSize(u.file.size)} · ${u.state === 'aguardando' ? 'preparando…' : pct + '%'}`),
        h(`div.progress${u.state === 'erro' ? '.err' : ''}`, h('i', { style: { width: pct + '%' } }))),
      h('span.ops',
        u.state === 'erro' && !u.fatal ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => u.retry() }, icon('refresh', 16), 'Tentar novamente') : null,
        u.state === 'erro' && u.fatal ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => u.dismiss() }, 'Fechar') : null,
        u.state !== 'erro' ? h('button.icon-btn', { type: 'button', 'aria-label': 'Cancelar envio', onclick: () => u.cancel() }, icon('x', 18)) : null));
  };

  // Atualiza a lista quando um envio progride/termina (sem mexer no texto do formulário)
  let raf = 0;
  const offUploads = onUploadsChange((list) => {
    const mine = list.filter((u) => u.meta.content_id === id);
    if (mine.some((u) => u.state === 'pronto' && !u._seen)) {
      mine.filter((u) => u.state === 'pronto').forEach((u) => { u._seen = true; });
      refresh().catch(() => {});
      return;
    }
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(renderMedia);
  });

  const move = async (i, dir) => {
    const main = data.media.filter((m) => m.role === 'midia').map((m) => m.id);
    [main[i], main[i + dir]] = [main[i + dir], main[i]];
    try { await api(`/contents/${id}/media-order`, { method: 'POST', body: { ids: main } }); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  };
  const remove = async (m) => {
    if (!(await confirmDialog('Remover arquivo?', `"${m.filename}" sai do cartão. Versões já enviadas ao cliente continuam com o arquivo.`, 'Remover', true))) return;
    try { await api(`/media/${m.id}`, { method: 'DELETE' }); toast('Arquivo removido.'); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  };

  // ---------- Aprovação e publicação ----------
  const renderActions = () => {
    const c = data.content;
    const last = data.versions[0];
    const pendingSame = last && last.status === 'pendente' && !data.unsent_changes;
    const approvedCurrent = last && last.status === 'aprovado' && !data.unsent_changes;
    const stepSel = ['ideia', 'producao', 'revisao'].includes(c.status)
      ? select('status', ['ideia', 'producao', 'revisao'].map((s) => ({ value: s, label: STATUS[s] })), c.status, { 'aria-label': 'Etapa', onchange: (e) => setStep(e.target.value) })
      : null;
    const btns = [];
    if (c.status !== 'publicado') {
      if (pendingSame) btns.push(h('button.btn.btn-light', { type: 'button', onclick: (e) => send(e.currentTarget) }, icon('link', 18), 'Ver link de aprovação'));
      else if (!approvedCurrent) btns.push(h('button.btn.btn-primary', { type: 'button', onclick: (e) => send(e.currentTarget) }, icon('check', 18), last ? 'Enviar nova versão para aprovação' : 'Enviar para aprovação'));
    }
    if (approvedCurrent && c.status === 'aprovado') btns.push(h('button.btn.btn-primary', { type: 'button', onclick: () => scheduleModal() }, icon('clock', 18), 'Confirmar programação'));
    if (['aprovado', 'programado'].includes(c.status)) btns.push(h('button.btn.btn-light', { type: 'button', onclick: () => publishModal() }, icon('check', 18), 'Registrar publicação'));
    if (['programado', 'publicado'].includes(c.status)) btns.push(h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => reopen(e.currentTarget) }, c.status === 'programado' ? 'Desfazer programação' : 'Desfazer publicação'));

    clear(S.actions,
      h('h3', 'Aprovação e publicação'),
      stepSel ? field('Etapa', stepSel) : h('p', { style: { marginBottom: '.8rem' } }, statusBadge(c.status),
        c.status === 'programado' && c.publish_at ? h('span.small.muted', ` para ${fmtDateTime(c.publish_at)}`) : null),
      c.status === 'publicado' ? h('p.small', { style: { marginBottom: '.8rem' } },
        `Publicado ${fmtDateTime(c.published_at)}. `,
        c.published_url ? h('a', { href: c.published_url, target: '_blank', rel: 'noopener' }, 'Abrir publicação') : h('span.muted', 'Sem link registrado.'),
        ' ', h('button.link-btn', { type: 'button', onclick: () => publishModal() }, c.published_url ? 'editar link' : 'registrar link')) : null,
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '.5rem' } }, btns),
      igBox(approvedCurrent),
      !['aprovado', 'programado', 'publicado'].includes(c.status)
        ? h('p.small.muted', { style: { marginTop: '.8rem' } }, 'Já foi publicado por outro caminho? ', h('button.link-btn', { type: 'button', onclick: () => publishModal() }, 'Registrar publicação'))
        : null);
  };

  // ---------- Instagram: programar e publicar pelo Hub ----------
  const igBox = (approvedCurrent) => {
    const box = h('div.ig-pub', { hidden: true });
    api(`/contents/${id}/instagram`).then((ig) => {
      const c = data.content;
      const p = ig.post;
      const who = ig.account ? `@${ig.account.username}` : '';
      const head = (text) => h('div.ig-pub-h', icon('grid', 18), h('b', text));
      let inner = null;
      if (p && ['agendado', 'preparando'].includes(p.status)) {
        inner = [head(`Programado no Instagram ${who}`),
          h('p', `${p.kind_label} · ${fmtDateTime(p.publish_at)}`, p.status === 'preparando' ? h('span.ig-pub-s', ' · a Meta está preparando') : null),
          p.error ? h('p.small.muted', `Última tentativa: ${p.error} O Hub tenta de novo sozinho.`) : null,
          h('p.small.muted', 'Sai sozinho em até 10 minutos depois do horário, com a mídia e a legenda aprovadas pelo cliente.'),
          h('div.ig-pub-a',
            h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => igNow(e.currentTarget) }, 'Publicar agora'),
            p.status === 'agendado' ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => igCancel(e.currentTarget) }, 'Cancelar publicação') : null)];
      } else if (p && p.status === 'erro') {
        inner = [head(`Não publicado no Instagram ${who}`), h('p.ig-pub-err', p.error),
          h('div.ig-pub-a',
            h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => igNow(e.currentTarget) }, 'Tentar de novo agora'),
            h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => igCancel(e.currentTarget) }, 'Cancelar publicação'))];
      } else if (p && p.status === 'publicado') {
        inner = [head(`Publicado no Instagram ${who} pelo Hub`),
          p.permalink ? h('p', h('a', { href: p.permalink, target: '_blank', rel: 'noopener' }, 'Ver no Instagram')) : null];
      } else if (c.status === 'aprovado' && approvedCurrent) {
        if (!ig.account) inner = [head('Publicar no Instagram pelo Hub'), h('p.small.muted', 'Conecte o Instagram deste cliente em Resultados para programar daqui.')];
        else {
          const probs = ig.check.problems;
          inner = [head(`Publicar no Instagram ${who}`),
            probs.length ? h('ul.ig-pub-err', probs.map((x) => h('li', x))) : h('p.small.muted', `${ig.check.kind_label}: sai com a mídia e a legenda que o cliente aprovou.`),
            h('div.ig-pub-a', h('button.btn.btn-primary.btn-sm', { type: 'button', disabled: probs.length > 0, onclick: () => igModal(ig) }, icon('clock', 16), 'Programar no Instagram'))];
        }
      }
      if (inner) { box.hidden = false; box.append(...inner.filter(Boolean)); }
    }).catch(() => {});
    return box;
  };

  const igModal = (ig) => modal('Programar no Instagram', (close) => {
    const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(Date.now() + 3600e3)).replace(' ', 'T');
    const at = data.content.publish_at && data.content.publish_at > now.slice(0, 16) ? data.content.publish_at : now;
    const form = h('form',
      h('p', h('b', `@${ig.account.username}`), ` · ${ig.check.kind_label}`),
      h('ol.ig-pub-list', ig.check.items.map((m) => h('li', `${m.kind === 'video' ? 'Vídeo' : 'Foto'}: ${m.filename}`))),
      field('Dia e hora da publicação', h('input', { type: 'datetime-local', name: 'publish_at', value: at, required: true }), 'Horário de Brasília. Sai em até 10 minutos depois.'),
      ig.check.items.some((m) => m.convert) ? h('p.small.muted', 'O Instagram só aceita JPG: o Hub converte a foto sozinho ao programar. A arte do post continua a mesma.') : null,
      h('p.small.muted', 'Vai a legenda aprovada pelo cliente. Se o post mudar depois da aprovação, ele não é publicado e você recebe um aviso.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-primary', { type: 'submit' }, 'Programar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          for (const m of ig.check.items) if (m.convert) { await copyAsJpg(id, m); m.convert = false; }
          const r = await api(`/contents/${id}/instagram`, { method: 'POST', body: formData(form) });
          close(); toast(`Programado para ${fmtDateTime(r.post.publish_at)}.`); await refresh({ form: !dirty });
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const igNow = async (btn) => {
    if (!(await confirmDialog('Publicar agora no Instagram?', 'O post sai na conta do cliente em instantes, com a mídia e a legenda aprovadas.', 'Publicar agora'))) return;
    busy(btn, async () => {
      btn.textContent = 'Publicando…';
      try {
        const r = await api(`/contents/${id}/instagram/agora`, { method: 'POST' });
        const st = r.post?.status;
        toast(st === 'publicado' ? 'Publicado no Instagram.' : st === 'erro' ? 'Não foi publicado. Veja o motivo no post.' : 'A Meta ainda está processando. Sai em alguns minutos.', st === 'erro' ? 'erro' : 'ok');
        await refresh({ form: !dirty });
      } catch (x) { toast(x.message, 'erro'); }
    });
  };

  const igCancel = async (btn) => {
    if (!(await confirmDialog('Cancelar a publicação?', 'O post sai da fila do Instagram e volta para "Aprovado".', 'Cancelar publicação', true))) return;
    busy(btn, async () => {
      try { await api(`/contents/${id}/instagram/cancelar`, { method: 'POST' }); toast('Publicação cancelada.'); await refresh({ form: !dirty }); } catch (x) { toast(x.message, 'erro'); }
    });
  };

  const setStep = async (s) => {
    try { await api(`/contents/${id}`, { method: 'PATCH', body: { status: s } }); toast(`Etapa: ${STATUS[s]}.`); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  };

  const send = (btn) => busy(btn, async () => {
    if (dirty) {
      toast('Salve as alterações antes de enviar.', 'erro');
      return;
    }
    if (uploadsFor('content_id', id).some((u) => u.state === 'enviando' || u.state === 'aguardando')) {
      toast('Aguarde o envio dos arquivos terminar.', 'erro');
      return;
    }
    try {
      const r = await api(`/contents/${id}/send`, { method: 'POST' });
      await refresh();
      sendModal(r);
    } catch (x) { toast(x.message, 'erro'); }
  });

  const sendModal = (r) => {
    modal(`Versão ${r.number} pronta para aprovação`, () => {
      const msg = h('textarea', { 'aria-label': 'Mensagem', rows: 5 }, r.message);
      const waLink = h('a.btn.btn-wa', { href: r.whatsapp, target: '_blank', rel: 'noopener' }, 'Abrir no WhatsApp');
      msg.addEventListener('input', () => {
        const u = new URL(r.whatsapp);
        u.searchParams.set('text', msg.value);
        waLink.href = u.toString();
      });
      return h('div',
        h('p.muted.small', { style: { marginBottom: '1rem' } }, 'O Hub não envia nada sozinho: copie a mensagem ou abra o WhatsApp e envie quando quiser.'),
        field('Link direto da peça', h('div.linkbox', h('input', { type: 'text', readOnly: true, value: r.link, onfocus: (e) => e.target.select() }),
          h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(r.link) }, icon('copy', 16), 'Copiar'))),
        field('Mensagem', msg, r.has_phone ? null : 'Cadastre o WhatsApp do contato na ficha do cliente para abrir a conversa direto.'),
        h('div.actions',
          h('button.btn.btn-light', { type: 'button', onclick: () => copyText(msg.value) }, icon('copy', 18), 'Copiar mensagem'),
          waLink));
    });
  };

  const withOverride = async (path, payload) => {
    try {
      await api(path, { method: 'POST', body: payload });
      return true;
    } catch (x) {
      if (x.data?.needs_override) {
        const ok = await confirmDialog('Sem aprovação do cliente', 'A versão atual deste conteúdo não foi aprovada pelo cliente. Deseja registrar mesmo assim? Isso fica anotado no histórico.', 'Registrar mesmo assim', true);
        if (!ok) return false;
        await api(path, { method: 'POST', body: { ...payload, sem_aprovacao: true } });
        return true;
      }
      throw x;
    }
  };

  const scheduleModal = () => modal('Confirmar programação', (close) => {
    const form = h('form',
      h('p.muted.small', { style: { marginBottom: '1rem' } }, 'Use depois de agendar o post na rede social (Meta Business Suite, por exemplo).'),
      field('Data e hora da publicação', h('input', { type: 'datetime-local', name: 'publish_at', value: data.content.publish_at || '', required: true })),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Confirmar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try { if (await withOverride(`/contents/${id}/schedule`, formData(form))) { close(); toast('Marcado como programado.'); await refresh({ form: !dirty }); } } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const publishModal = () => modal('Registrar publicação', (close) => {
    const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(' ', 'T');
    const form = h('form',
      field('Link da publicação', h('input', { type: 'url', name: 'url', value: data.content.published_url || '', placeholder: 'https://www.instagram.com/p/…', inputMode: 'url' }), 'Opcional, mas ajuda no relatório do mês.'),
      field('Publicado em', h('input', { type: 'datetime-local', name: 'published_at', value: data.content.published_at || now })),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Registrar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try { if (await withOverride(`/contents/${id}/publish`, formData(form))) { close(); toast('Publicação registrada.'); await refresh(); } } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const reopen = (btn) => busy(btn, async () => {
    try { await api(`/contents/${id}/reopen`, { method: 'POST' }); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  });

  // ---------- Versões, comentários e histórico ----------
  const renderVersions = () => {
    clear(S.versions, h('h3', 'Versões enviadas'),
      data.versions.length ? h('div.versions', data.versions.map((v) => h('div.v',
        h('span', h('b', `Versão ${v.number}`), ' ', h(`span.badge.st-${v.status}`, VERSION_STATUS[v.status]),
          !v.matches_current && v.status !== 'substituida' ? h('span.badge', { style: { marginLeft: '.3rem' } }, 'diferente da atual') : null),
        h('span.small.muted', `${fmtStamp(v.created_at)}${v.created_by_name ? ' · ' + v.created_by_name : ''}`),
        h('a.small', { href: href(`aprovar/${v.id}`) }, 'Ver como o cliente vê'),
        v.decided_at ? h('div.note', `${v.status === 'aprovado' ? 'Aprovada' : 'Ajustes pedidos'} por ${v.decided_by_name || 'cliente'} em ${fmtStamp(v.decided_at)}${v.decision_note && v.status !== 'aprovado' ? ':\n' + v.decision_note : ''}`) : null)))
        : h('p.small.muted', 'Nenhuma versão enviada ainda.'));
  };

  const renderComments = () => {
    const ta = h('textarea', { rows: 3, placeholder: 'Responder ao cliente…', 'aria-label': 'Comentário' });
    clear(S.comments,
      h('h3', 'Comentários', h('span.badge.st-aguardando', 'O cliente vê')),
      data.comments.length ? h('div.comments', data.comments.map((cm) => h(`div.cmt.${cm.user_role === 'cliente' ? 'client' : 'team'}.k-${cm.kind}`,
        h('div.by', `${cm.user_name || '—'} · ${fmtStamp(cm.created_at)}`), h('p', cm.body)))) : h('p.small.muted', { style: { marginBottom: '.8rem' } }, 'Sem comentários.'),
      ta,
      h('div.actions', { style: { marginTop: '.6rem' } }, h('button.btn.btn-light.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
        if (!ta.value.trim()) return;
        try { await api(`/contents/${id}/comments`, { method: 'POST', body: { body: ta.value } }); await refresh(); } catch (x) { toast(x.message, 'erro'); }
      }) }, 'Comentar')));
  };

  const renderHistory = () => {
    clear(S.history, h('summary', 'Histórico de alterações', icon('down', 18)),
      h('ul.hist', data.history.map((x) => h('li', h('span', x.action), x.detail ? h('span.muted', ` — ${x.detail.slice(0, 140)}`) : null,
        h('small', `${x.user_name || 'Sistema'} · ${fmtStamp(x.created_at)}`)))));
  };

  const renderAll = () => {
    renderHead(); renderViewer(); renderMedia(); renderActions(); renderVersions(); renderComments(); renderHistory();
    if (!dirty) titleInput.value = data.content.title;
  };

  renderForm();
  renderAll();
  clear(main,
    S.head, S.notices,
    h('div.content-grid',
      h('div.left.stack', S.viewer, S.media, S.cover),
      h('div.stack', S.actions, form, S.comments, S.versions, S.history,
        h('p', { style: { textAlign: 'right' } }, h('button.link-btn', { type: 'button', style: { color: 'var(--danger)' }, onclick: archive }, 'Arquivar conteúdo')))),
    saveBar);
  applyDraft();
  document.title = `${data.content.title} · ${agency.hub}`;

  async function archive() {
    if (!(await confirmDialog('Arquivar conteúdo?', 'Ele sai do calendário e das listas. Os arquivos continuam guardados.', 'Arquivar', true))) return;
    try { await api(`/contents/${id}`, { method: 'DELETE' }); toast('Conteúdo arquivado.'); leavePost(); } catch (x) { toast(x.message, 'erro'); }
  }

  const onLeave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onLeave);
  return () => { offUploads(); window.removeEventListener('beforeunload', onLeave); document.title = `${agency.hub}`; };
}

function pickFields(c) {
  const o = {};
  for (const k of EDITABLE) o[k] = c[k] ?? '';
  return o;
}

export { todaySP };
