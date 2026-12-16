// Arte do post: a IA escreve os slides e o Hub monta as imagens no modelo validado do cliente.
import { api, mediaUrl, Upload } from '../api.js';
import { h, clear, icon, href, field, select, busy, toast, confirmDialog, modal } from '../ui.js';
import { go } from '../state.js';
import { SIZES, SIZE_LABEL, PAPEL, FUNDO, prepare, drawSlide, toJpeg } from '../arte-render.js';
import { agency } from '../agencia.js';

const FOCO = { centro: 'Centro', cima: 'Topo', baixo: 'Base' };
const MAX = 10;

export default async function arte(main, { id }) {
  let d = await api(`/contents/${id}/arte`);
  const c = d.content;
  if (!d.kit?.modelos?.length) {
    clear(main,
      h('a.back', { href: href(`conteudo/${id}`) }, icon('left', 16), c.title),
      h('h1.page-title', 'Arte do post'),
      h('div.card', h('h3', 'Falta a identidade visual'),
        h('p', `Para montar artes, cadastre antes a identidade visual de ${d.client.name}: cores, fontes, logo e os modelos de post validados.`),
        h('a.btn.btn-primary', { href: href(`clientes/${d.client.id}/marca`) }, icon('paleta', 18), 'Cadastrar identidade visual')));
    return;
  }
  const kit = { ...d.kit, arroba: d.kit.arroba || d.handle || '' };
  const defSize = c.format === 'stories' ? '9:16' : '4:5';
  const art = d.art
    ? { ...d.art, modelo: kit.modelos.some((m) => m.id === d.art.modelo) ? d.art.modelo : kit.modelos[0].id }
    : { tamanho: defSize, modelo: kit.modelos[0].id, slides: [], media_ids: [] };
  let dirty = false;
  let assets = { images: new Map() };
  const S = { top: h('div.card'), ai: h('div.card'), slides: h('div.stack'), bar: h('div.mk-bar') };
  const model = () => kit.modelos.find((m) => m.id === art.modelo) || kit.modelos[0];
  const photos = () => [
    ...d.post_images.filter((m) => !art.media_ids.includes(m.id)).map((m) => ({ ...m, from: 'Post' })),
    ...d.files.filter((f) => !f.font && f.id !== kit.logo && f.id !== kit.logo_claro).map((f) => ({ ...f, from: 'Marca' })),
  ];
  const touch = () => { dirty = true; renderBar(); };

  let timer = 0;
  const redraw = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      assets = await prepare(kit, art.slides);
      art.slides.forEach((s, i) => {
        const cv = main.querySelector(`canvas[data-i="${i}"]`);
        if (!cv) return;
        const warn = drawSlide(cv, { kit, model: model(), slide: s, index: i, total: art.slides.length, size: art.tamanho, images: assets.images });
        const w = main.querySelector(`[data-warn="${i}"]`);
        if (w) { w.textContent = warn.join(' '); w.hidden = !warn.length; }
      });
    }, 150);
  };

  // ---------- Modelo e tamanho ----------
  const renderTop = () => {
    const size = select('tamanho', Object.entries(SIZE_LABEL).map(([value, label]) => ({ value, label })), art.tamanho);
    size.addEventListener('change', () => { art.tamanho = size.value; touch(); renderSlides(); });
    const m = model();
    clear(S.top,
      h('h3', 'Modelo validado'),
      h('div.ar-models', kit.modelos.map((x) => h(`button.ar-model${x.id === art.modelo ? '.on' : ''}`, { type: 'button', onclick: () => { art.modelo = x.id; touch(); renderTop(); redraw(); } },
        x.referencia ? h('img', { src: mediaUrl(x.referencia), alt: '' }) : h('span.ar-model-sw', { style: { background: x.fundo === 'claro' ? kit.cores.fundo : x.fundo === 'escuro' ? kit.cores.texto : x.fundo === 'apoio' ? kit.cores.apoio : kit.cores.marca } }),
        h('span', h('b', x.nome), h('small', FUNDO[x.fundo]))))),
      m.notas ? h('p.small.muted', h('b', 'Padrão validado: '), m.notas) : null,
      field('Tamanho', size),
      h('p.small', h('a', { href: href(`clientes/${d.client.id}/marca`) }, 'Editar a identidade visual e os modelos de ', d.client.name)));
  };

  // ---------- IA ----------
  const renderAI = () => {
    const pedido = h('textarea', { rows: 3, maxLength: 1500, placeholder: 'Opcional. Ex.: carrossel educativo sobre os 4 padrões de casa, tom acolhedor, terminar chamando no WhatsApp.' });
    const qtd = h('input', { type: 'number', min: 1, max: MAX, value: art.slides.length || (c.format === 'carrossel' ? 7 : c.format === 'stories' ? 4 : 1) });
    const out = h('div');
    clear(S.ai,
      h('h3', h('span.ar-h', icon('brilho', 18), 'Escrever com IA')),
      h('p.small.muted', 'A IA usa o título, o roteiro e a legenda do post, a ficha do cliente e o seu pedido. Você revisa tudo antes de salvar.'),
      field('Pedido para a IA', pedido),
      h('div.ar-ai-row', field('Slides', qtd),
        h('button.btn.btn-primary', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          if (art.slides.some((s) => s.titulo || s.texto) && !(await confirmDialog('Trocar os textos?', 'Os textos dos slides atuais serão substituídos pelos novos. As fotos escolhidas continuam nos mesmos slides.', 'Trocar'))) return;
          try {
            const r = await api(`/contents/${id}/arte/textos`, { method: 'POST', body: { pedido: pedido.value, quantidade: Number(qtd.value) } });
            art.slides = r.slides.map((s, i) => ({ ...s, foto: art.slides[i]?.foto || '', foco: art.slides[i]?.foco || 'centro' }));
            touch(); renderSlides();
            clear(out, r.legenda ? h('div.ar-caption',
              h('b', 'Legenda sugerida'), h('p', r.legenda),
              h('div.actions',
                h('button.btn.btn-light.btn-sm', { type: 'button', onclick: (ev) => busy(ev.currentTarget, async () => {
                  if (['aprovado', 'programado'].includes(c.status) && !(await confirmDialog('Trocar a legenda?', 'Este post já foi aprovado. Mudar a legenda faz ele voltar para aprovação do cliente.', 'Trocar legenda', true))) return;
                  try { await api(`/contents/${id}`, { method: 'PATCH', body: { caption: r.legenda } }); c.caption = r.legenda; toast('Legenda salva no post.'); } catch (x) { toast(x.message, 'erro'); }
                }) }, 'Usar esta legenda no post'))) : null);
            toast('Slides escritos. Revise os textos.');
          } catch (x) { toast(x.message, 'erro'); }
        }) }, icon('brilho', 18), 'Escrever os slides')),
      out);
  };

  // ---------- Slides ----------
  const choosePhoto = (s) => modal('Foto do slide', (close) => {
    const list = photos();
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true, onchange: async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      await busy(upBtn, async () => {
        try {
          const u = new Upload(f, { client_id: d.client.id, role: 'arquivo' }); u.start();
          const media = await u.done;
          d = await api(`/contents/${id}/arte`);
          s.foto = media.id; touch(); close(); renderSlides();
        } catch (x) { toast(x.message || 'Não foi possível enviar.', 'erro'); }
      });
    } });
    const upBtn = h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => input.click() }, icon('upload', 16), 'Enviar foto');
    return h('div',
      h('p.small.muted', 'Fotos do post e dos Arquivos da marca (JPG, PNG ou WebP). Fotos enviadas aqui ficam nos Arquivos da marca. Use fotos reais do cliente.'),
      h('div.mk-gallery',
        h('button.mk-gal-item.none', { type: 'button', onclick: () => { s.foto = ''; touch(); close(); renderSlides(); } }, 'Sem foto'),
        list.map((f) => h(`button.mk-gal-item${f.id === s.foto ? '.on' : ''}`, { type: 'button', title: `${f.from}: ${f.filename}`, onclick: () => { s.foto = f.id; touch(); close(); renderSlides(); } },
          h('img', { src: mediaUrl(f.id), alt: f.filename, loading: 'lazy' })))),
      h('div.actions', upBtn, input));
  }, { wide: true });

  const download = async (i) => {
    const cv = document.createElement('canvas');
    drawSlide(cv, { kit, model: model(), slide: art.slides[i], index: i, total: art.slides.length, size: art.tamanho, images: assets.images });
    const blob = await toJpeg(cv);
    const a = h('a', { href: URL.createObjectURL(blob), download: `${slug(c.title)}-${String(i + 1).padStart(2, '0')}.jpg` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const renderSlides = () => {
    const [W, H] = SIZES[art.tamanho];
    const card = (s, i) => {
      const inp = (k, el) => { el.addEventListener('input', () => { s[k] = el.value; touch(); redraw(); }); return el; };
      const papel = select('papel', Object.entries(PAPEL).map(([value, label]) => ({ value, label })), s.papel);
      papel.addEventListener('change', () => { s.papel = papel.value; touch(); redraw(); });
      const foco = select('foco', Object.entries(FOCO).map(([value, label]) => ({ value, label })), s.foco);
      foco.addEventListener('change', () => { s.foco = foco.value; touch(); redraw(); });
      const photo = photos().find((p) => p.id === s.foto) || d.files.find((f) => f.id === s.foto);
      const mv = (dir) => { const j = i + dir; [art.slides[i], art.slides[j]] = [art.slides[j], art.slides[i]]; touch(); renderSlides(); };
      return h('article.card.ar-slide',
        h('div.ar-prev', h('canvas', { 'data-i': i, width: W, height: H, style: { aspectRatio: `${W} / ${H}` }, 'aria-label': `Slide ${i + 1}` }),
          h('small.ar-warn', { 'data-warn': i, hidden: true })),
        h('div.ar-fields',
          h('div.ar-slide-head', h('b', `Slide ${i + 1}`),
            h('span.mk-model-ops',
              h('button.icon-btn', { type: 'button', 'aria-label': 'Subir', disabled: i === 0, onclick: () => mv(-1) }, icon('up', 18)),
              h('button.icon-btn', { type: 'button', 'aria-label': 'Descer', disabled: i === art.slides.length - 1, onclick: () => mv(1) }, icon('down', 18)),
              h('button.icon-btn', { type: 'button', 'aria-label': 'Baixar JPG', title: 'Baixar JPG', onclick: () => download(i) }, icon('download', 18)),
              h('button.icon-btn', { type: 'button', 'aria-label': 'Duplicar', disabled: art.slides.length >= MAX, onclick: () => { art.slides.splice(i + 1, 0, { ...s }); touch(); renderSlides(); } }, icon('copy', 18)),
              h('button.icon-btn', { type: 'button', 'aria-label': 'Remover slide', onclick: () => { art.slides.splice(i, 1); touch(); renderSlides(); } }, icon('trash', 18)))),
          h('div.grid-2', field('Tipo', papel), field('Chamada (texto pequeno)', inp('chamada', h('input', { type: 'text', value: s.chamada, maxLength: 80 })))),
          field('Título', inp('titulo', h('textarea', { rows: 2, maxLength: 180 }, s.titulo)), 'Entre asteriscos fica na cor de destaque: *palavra*.'),
          field(s.papel === 'lista' ? 'Itens (um por linha)' : s.papel === 'citacao' ? 'Autor ou fonte' : 'Texto', inp('texto', h('textarea', { rows: s.papel === 'lista' ? 5 : 3, maxLength: 700 }, s.texto))),
          h('div.ar-photo',
            h('span.mk-thumb', photo ? h('img', { src: mediaUrl(photo.id), alt: '' }) : icon('file', 18)),
            h('span.mk-pick-name', photo ? photo.filename : 'Sem foto'),
            h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => choosePhoto(s) }, photo ? 'Trocar foto' : 'Escolher foto'),
            photo ? field('Enquadrar', foco) : null)));
    };
    clear(S.slides,
      art.slides.length ? art.slides.map(card) : h('div.card.empty', h('p', 'Nenhum slide ainda. Peça para a IA escrever ou adicione um slide.')),
      h('button.btn.btn-light', { type: 'button', disabled: art.slides.length >= MAX, onclick: () => {
        art.slides.push({ papel: art.slides.length ? 'texto' : 'capa', chamada: '', titulo: '', texto: '', foto: '', foco: 'centro' });
        touch(); renderSlides();
      } }, icon('plus', 18), 'Adicionar slide'));
    renderBar();
    redraw();
  };

  // ---------- Salvar ----------
  const saveDraft = (btn) => busy(btn, async () => {
    try { await api(`/contents/${id}/arte`, { method: 'PUT', body: { art } }); dirty = false; renderBar(); toast('Rascunho da arte salvo.'); } catch (x) { toast(x.message, 'erro'); }
  });

  const saveImages = (btn) => busy(btn, async () => {
    if (!art.slides.length) { toast('Adicione pelo menos um slide.', 'erro'); return; }
    const approved = ['aprovado', 'programado'].includes(c.status);
    const replacing = art.media_ids.length;
    const msg = `${art.slides.length} imagem(ns) JPG vão para o post${replacing ? ', no lugar das artes salvas antes' : ''}.${approved ? ' O post já foi aprovado: com imagens novas, ele volta para aprovação do cliente.' : ''}`;
    if (!(await confirmDialog('Salvar as imagens no post?', msg, 'Salvar imagens', approved))) return;
    try {
      assets = await prepare(kit, art.slides);
      const ids = [];
      for (let i = 0; i < art.slides.length; i++) {
        btn.textContent = `Enviando ${i + 1} de ${art.slides.length}…`;
        const cv = document.createElement('canvas');
        drawSlide(cv, { kit, model: model(), slide: art.slides[i], index: i, total: art.slides.length, size: art.tamanho, images: assets.images });
        const blob = await toJpeg(cv);
        const file = new File([blob], `${slug(c.title)}-${String(i + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' });
        const u = new Upload(file, { content_id: id, role: 'midia' }); u.start();
        const media = await u.done;
        ids.push(media.id);
      }
      for (const old of art.media_ids) { try { await api(`/media/${old}`, { method: 'DELETE' }); } catch { /* já removida */ } }
      const full = await api(`/contents/${id}`);
      const others = full.media.filter((m) => m.role === 'midia' && !ids.includes(m.id)).map((m) => m.id);
      await api(`/contents/${id}/media-order`, { method: 'POST', body: { ids: [...ids, ...others] } });
      art.media_ids = ids;
      await api(`/contents/${id}/arte`, { method: 'PUT', body: { art, saved_images: true } });
      dirty = false;
      toast('Imagens salvas no post.');
      go(`conteudo/${id}`);
    } catch (x) { toast(x.message || 'Não foi possível salvar as imagens.', 'erro'); }
  });

  const renderBar = () => clear(S.bar,
    h('span.small', dirty ? 'Alterações não salvas' : art.media_ids.length ? 'Imagens salvas no post' : 'Arte ainda não salva no post'),
    h('span.ar-bar-btns',
      h('button.btn.btn-ghost', { type: 'button', onclick: (e) => saveDraft(e.currentTarget) }, 'Salvar rascunho'),
      h('button.btn.btn-primary', { type: 'button', disabled: !art.slides.length, onclick: (e) => saveImages(e.currentTarget) }, 'Salvar imagens no post')));

  renderTop(); renderAI(); renderSlides();
  clear(main,
    h('a.back', { href: href(`conteudo/${id}`) }, icon('left', 16), c.title),
    h('div.page-head', h('div', h('h1.page-title', 'Arte do post'), h('p.muted', `${d.client.name} · ${c.title}`))),
    h('div.ar-grid', h('div.stack', S.top, S.ai), S.slides),
    S.bar);
  document.title = `Arte · ${c.title} · ${agency.hub}`;
  const onLeave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onLeave);
  return () => { window.removeEventListener('beforeunload', onLeave); document.title = `${agency.hub}`; };
}

function slug(t) {
  return String(t || 'arte').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'arte';
}
