// Identidade visual do cliente: paleta, fontes, logo, @ e os modelos de post validados.
// As artes do Hub só são montadas a partir destes modelos, para manter o padrão de cada marca.
import { api, mediaUrl, Upload } from '../api.js';
import { h, clear, icon, href, field, select, busy, toast, confirmDialog, modal } from '../ui.js';
import {
  CORES, FUNDO, ALINHAMENTO, DETALHE, CAIXA, GOOGLE_FONTS, SAMPLE,
  defaultKit, defaultModels, prepare, drawSlide,
} from '../arte-render.js';
import { agency } from '../agencia.js';

export default async function marca(main, { id }) {
  let d = await api(`/clients/${id}/marca`);
  const fresh = !d.kit;
  let kit = structuredClone(d.kit || defaultKit(d.handle));
  let dirty = fresh;
  let assets = { images: new Map() };
  const S = { colors: h('div.card'), fonts: h('div.card'), logo: h('div.card'), models: h('div.stack'), bar: h('div.mk-bar') };

  const images = () => d.files.filter((f) => !f.font);
  const fonts = () => d.files.filter((f) => f.font);
  const samplePhoto = () => images().find((f) => f.id !== kit.logo && f.id !== kit.logo_claro && !kit.modelos.some((m) => m.referencia === f.id))?.id || '';
  const touch = () => { dirty = true; renderBar(); };

  // Redesenha as prévias dos modelos (fontes e imagens carregadas antes).
  let drawTimer = 0;
  const redraw = () => {
    clearTimeout(drawTimer);
    drawTimer = setTimeout(async () => {
      const photo = samplePhoto();
      const slides = SAMPLE.map((s) => ({ ...s, foto: s.papel === 'capa' ? photo : '' }));
      assets = await prepare(kit, slides, kit.modelos);
      for (const cv of main.querySelectorAll('canvas[data-model]')) {
        const model = kit.modelos.find((m) => m.id === cv.dataset.model);
        const i = Number(cv.dataset.slide);
        if (model) drawSlide(cv, { kit, model, slide: slides[i], index: i, total: slides.length, size: '4:5', images: assets.images });
      }
    }, 120);
  };

  const upload = async (file, btn) => busy(btn, async () => {
    try {
      const u = new Upload(file, { client_id: id, role: 'arquivo' });
      u.start();
      const media = await u.done;
      d = await api(`/clients/${id}/marca`);
      return media;
    } catch (x) { toast(x.message || 'Não foi possível enviar.', 'erro'); return null; }
  });
  const filePicker = (accept, onFile) => h('input', { type: 'file', accept, hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFile(f); } });

  // ---------- Paleta ----------
  const renderColors = () => {
    clear(S.colors,
      h('h3', 'Paleta de cores'),
      h('p.small.muted', 'As artes usam só estas cores. O Hub escolhe sozinho a cor do texto que dá leitura em cada fundo.'),
      h('div.mk-colors', Object.entries(CORES).map(([k, label]) => {
        const hex = h('input', { type: 'text', value: kit.cores[k], maxLength: 7, 'aria-label': `${label} (código)`, spellcheck: false });
        const pick = h('input', { type: 'color', value: kit.cores[k], 'aria-label': label });
        const set = (v) => { if (!/^#[0-9a-f]{6}$/i.test(v)) return; kit.cores[k] = v.toLowerCase(); pick.value = v; hex.value = v.toLowerCase(); touch(); redraw(); };
        pick.addEventListener('input', () => set(pick.value));
        hex.addEventListener('change', () => set(hex.value.startsWith('#') ? hex.value : '#' + hex.value));
        return h('label.mk-color', pick, h('span', h('b', label), hex));
      })));
  };

  // ---------- Fontes ----------
  const fontSelect = (key) => {
    const cur = kit[key];
    const opts = [
      ...fonts().map((f) => ({ value: 'file:' + f.id, label: `Arquivo da marca: ${f.filename}` })),
      ...Object.keys(GOOGLE_FONTS).map((n) => ({ value: 'g:' + n, label: n })),
    ];
    const sel = select(key, opts, cur.arquivo ? 'file:' + cur.arquivo : 'g:' + cur.nome);
    sel.addEventListener('change', () => {
      const v = sel.value;
      if (v.startsWith('file:')) { const f = fonts().find((x) => x.id === v.slice(5)); kit[key] = { nome: (f?.filename || 'Fonte').replace(/\.\w+$/, ''), arquivo: v.slice(5) }; }
      else kit[key] = { nome: v.slice(2), arquivo: '' };
      touch(); renderFonts(); redraw();
    });
    return sel;
  };
  const renderFonts = () => {
    const pesos = kit.fonte_titulo.arquivo ? [400] : GOOGLE_FONTS[kit.fonte_titulo.nome] || [400, 700];
    const peso = select('peso_titulo', pesos.map((p) => ({ value: p, label: { 400: 'Normal', 500: 'Médio', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extranegrito', 900: 'Black' }[p] })), pesos.includes(kit.peso_titulo) ? kit.peso_titulo : pesos[pesos.length > 3 ? 3 : pesos.length - 1]);
    peso.addEventListener('change', () => { kit.peso_titulo = Number(peso.value); touch(); redraw(); });
    const input = filePicker('.ttf,.otf,.woff,.woff2', async (f) => {
      if (!/\.(ttf|otf|woff2?)$/i.test(f.name)) { toast('Envie a fonte em .ttf, .otf, .woff ou .woff2.', 'erro'); return; }
      const m = await upload(f, upBtn);
      if (m) { kit.fonte_titulo = { nome: f.name.replace(/\.\w+$/, ''), arquivo: m.id }; touch(); renderFonts(); redraw(); toast('Fonte enviada e escolhida para os títulos.'); }
    });
    const upBtn = h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => input.click() }, icon('upload', 16), 'Enviar fonte da marca');
    clear(S.fonts,
      h('h3', 'Tipografia'),
      h('div.grid-2',
        field('Fonte dos títulos', fontSelect('fonte_titulo')),
        field('Peso dos títulos', peso)),
      field('Fonte dos textos', fontSelect('fonte_texto')),
      h('div', upBtn, input),
      h('p.small.muted', 'Se a marca usa uma fonte própria, envie o arquivo (.ttf, .otf ou .woff). Confira se a licença da fonte permite usar nas peças do cliente.'));
  };

  // ---------- Logo e @ ----------
  const imageChoice = (label, value, onPick, hint) => {
    const cur = images().find((f) => f.id === value);
    return h('div.mk-pick',
      h('span.field-label', label),
      h('div.mk-pick-row',
        h('span.mk-thumb', cur ? h('img', { src: mediaUrl(cur.id), alt: '' }) : icon('file', 20)),
        h('span.mk-pick-name', cur ? cur.filename : 'Nenhum'),
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => chooseImage(label, value, onPick) }, cur ? 'Trocar' : 'Escolher')),
      hint ? h('small.hint', hint) : null);
  };
  const chooseImage = (title, value, onPick) => modal(title, (close) => {
    const input = filePicker('image/jpeg,image/png,image/webp', async (f) => {
      const m = await upload(f, upBtn);
      if (m) { close(); onPick(m.id); }
    });
    const upBtn = h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => input.click() }, icon('upload', 16), 'Enviar imagem');
    return h('div',
      h('p.small.muted', 'Imagens dos Arquivos da marca (JPG, PNG ou WebP). Logo de preferência em PNG com fundo transparente.'),
      h('div.mk-gallery',
        h('button.mk-gal-item.none', { type: 'button', onclick: () => { close(); onPick(''); } }, 'Nenhuma'),
        images().map((f) => h(`button.mk-gal-item${f.id === value ? '.on' : ''}`, { type: 'button', title: f.filename, onclick: () => { close(); onPick(f.id); } },
          h('img', { src: mediaUrl(f.id), alt: f.filename, loading: 'lazy' })))),
      h('div.actions', upBtn, input));
  }, { wide: true });

  const renderLogo = () => {
    const handle = h('input', { type: 'text', value: kit.arroba, maxLength: 60, placeholder: '@perfil' });
    handle.addEventListener('input', () => { kit.arroba = handle.value.trim(); touch(); redraw(); });
    clear(S.logo,
      h('h3', 'Logo e @'),
      h('div.grid-2',
        imageChoice('Logo (fundos claros)', kit.logo, (v) => { kit.logo = v; touch(); renderLogo(); redraw(); }),
        imageChoice('Logo para fundos escuros', kit.logo_claro, (v) => { kit.logo_claro = v; touch(); renderLogo(); redraw(); }, 'Versão branca ou clara. Sem ela, o Hub usa a logo normal.')),
      field('@ que aparece nas artes', handle));
  };

  // ---------- Modelos validados ----------
  const renderModels = () => {
    const card = (m, i) => {
      const set = (k, v) => { m[k] = v; touch(); redraw(); };
      const sel = (k, opts) => { const s = select(k, Object.entries(opts).map(([value, label]) => ({ value, label })), m[k]); s.addEventListener('change', () => set(k, s.value)); return s; };
      const name = h('input', { type: 'text', value: m.nome, maxLength: 60, 'aria-label': 'Nome do modelo' });
      name.addEventListener('input', () => { m.nome = name.value; touch(); });
      const notes = h('textarea', { rows: 2, maxLength: 400, placeholder: 'O que foi validado: ex. foto sempre de obra real, título curto, sem fundo branco…' }, m.notas);
      notes.addEventListener('input', () => { m.notas = notes.value; touch(); });
      return h('article.card.mk-model',
        h('div.mk-model-head',
          h('span.badge', `Modelo ${i + 1}`), name,
          h('span.mk-model-ops',
            h('button.icon-btn', { type: 'button', title: 'Duplicar', 'aria-label': 'Duplicar modelo', disabled: kit.modelos.length >= 8, onclick: () => {
              const copy = { ...structuredClone(m), id: 'm' + Date.now().toString(36), nome: m.nome + ' (cópia)', referencia: '' };
              kit.modelos.splice(i + 1, 0, copy); touch(); renderModels(); redraw();
            } }, icon('copy', 18)),
            h('button.icon-btn', { type: 'button', title: 'Remover', 'aria-label': 'Remover modelo', disabled: kit.modelos.length <= 1, onclick: async () => {
              if (!(await confirmDialog('Remover modelo?', `"${m.nome}" deixa de aparecer nas artes novas. Artes já salvas como imagem não mudam.`, 'Remover', true))) return;
              kit.modelos.splice(i, 1); touch(); renderModels(); redraw();
            } }, icon('trash', 18)))),
        h('div.mk-previews', [0, 1, 2].map((n) => h('canvas', { 'data-model': m.id, 'data-slide': n, width: 1080, height: 1350, 'aria-label': `Prévia ${n + 1} do ${m.nome}` }))),
        h('div.grid-2', field('Fundo', sel('fundo', FUNDO)), field('Alinhamento', sel('alinhamento', ALINHAMENTO))),
        h('div.grid-2', field('Detalhe gráfico', sel('detalhe', DETALHE)), field('Títulos', sel('caixa', CAIXA))),
        imageChoice('Post de referência validado', m.referencia, (v) => { m.referencia = v; touch(); renderModels(); redraw(); }, 'A imagem do post que o cliente aprovou como padrão. Fica de guia para a equipe.'),
        field('Observações do padrão', notes));
    };
    clear(S.models,
      h('div.mk-section-head',
        h('div', h('h2', 'Modelos de post validados'),
          h('p.small.muted', 'Cada modelo é um padrão de montagem. As artes do Hub só usam estes modelos, com a paleta e as fontes acima. Recomendado: pelo menos 3.')),
        h('button.btn.btn-light', { type: 'button', disabled: kit.modelos.length >= 8, onclick: () => {
          const base = defaultModels()[kit.modelos.length % 3];
          kit.modelos.push({ ...base, id: 'm' + Date.now().toString(36), nome: `Modelo ${kit.modelos.length + 1}` }); touch(); renderModels(); redraw();
        } }, icon('plus', 18), 'Novo modelo')),
      kit.modelos.length < 3 ? h('div.notice.notice-warn', icon('alert', 18), h('span', `Este cliente tem ${kit.modelos.length} modelo(s). O combinado é ter pelo menos 3 variações.`)) : null,
      kit.modelos.map(card));
  };

  const save = (btn) => busy(btn, async () => {
    try {
      const r = await api(`/clients/${id}/marca`, { method: 'PUT', body: { kit } });
      kit = r.kit; d.kit = r.kit; dirty = false; renderBar();
      toast('Identidade visual salva.');
    } catch (x) { toast(x.message, 'erro'); }
  });
  const renderBar = () => clear(S.bar,
    h('span.small', dirty ? (fresh && !d.kit ? 'Identidade ainda não salva. Ajuste e salve.' : 'Alterações não salvas') : 'Tudo salvo'),
    h('button.btn.btn-primary', { type: 'button', disabled: !dirty, onclick: (e) => save(e.currentTarget) }, 'Salvar identidade visual'));

  renderColors(); renderFonts(); renderLogo(); renderModels(); renderBar();
  clear(main,
    h('a.back', { href: href(`clientes/${id}`) }, icon('left', 16), d.client.name),
    h('div.page-head', h('div', h('h1.page-title', 'Identidade visual'), h('p.muted', `Padrão das artes de ${d.client.name}`))),
    fresh ? h('div.notice', icon('paleta', 18), h('span', 'Começamos com uma paleta e 3 modelos de exemplo. Troque pelas cores, fontes e logo do cliente e salve.')) : null,
    h('div.mk-grid', h('div.stack', S.colors, S.fonts, S.logo), S.models),
    S.bar);
  redraw();
  document.title = `Identidade visual · ${d.client.name} · ${agency.hub}`;
  const onLeave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onLeave);
  return () => { window.removeEventListener('beforeunload', onLeave); document.title = `${agency.hub}`; };
}
