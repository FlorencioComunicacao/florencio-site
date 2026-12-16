// Desenho das artes no navegador, a partir da identidade visual e dos modelos validados de cada cliente.
// Tudo é desenhado num <canvas> e exportado em JPG (o Instagram só publica foto em JPG).
import { mediaUrl } from './api.js';

export const SIZES = { '4:5': [1080, 1350], '1:1': [1080, 1080], '9:16': [1080, 1920] };
export const SIZE_LABEL = { '4:5': 'Feed vertical 4:5 (1080×1350)', '1:1': 'Quadrado 1:1 (1080×1080)', '9:16': 'Stories 9:16 (1080×1920)' };

export const FUNDO = { claro: 'Fundo claro', marca: 'Cor da marca', escuro: 'Fundo escuro', apoio: 'Cor de apoio', foto: 'Foto de fundo' };
export const ALINHAMENTO = { esquerda: 'À esquerda', centro: 'Centralizado' };
export const DETALHE = { linha: 'Linha de destaque', moldura: 'Moldura', faixa: 'Faixa lateral', nenhum: 'Sem detalhe' };
export const CAIXA = { normal: 'Título normal', maiusculas: 'Título em maiúsculas' };
export const PAPEL = { capa: 'Capa', texto: 'Texto', lista: 'Lista', citacao: 'Citação', numero: 'Número / dado', cta: 'Chamada final' };
export const CORES = { fundo: 'Fundo', texto: 'Texto', marca: 'Cor principal', destaque: 'Destaque', apoio: 'Apoio' };

// Fontes do Google com os pesos que existem em cada uma (pedir um peso inexistente quebra o carregamento).
export const GOOGLE_FONTS = {
  'Montserrat': [400, 500, 600, 700, 800, 900], 'Poppins': [400, 500, 600, 700, 800, 900], 'Inter': [400, 500, 600, 700, 800, 900],
  'Raleway': [400, 500, 600, 700, 800, 900], 'Nunito': [400, 500, 600, 700, 800, 900], 'Archivo': [400, 500, 600, 700, 800, 900],
  'Manrope': [400, 500, 600, 700, 800], 'Open Sans': [400, 500, 600, 700, 800], 'Roboto': [400, 500, 700, 900], 'Lato': [400, 700, 900],
  'Josefin Sans': [400, 500, 600, 700], 'Space Grotesk': [400, 500, 600, 700], 'Oswald': [400, 500, 600, 700], 'Bebas Neue': [400],
  'Playfair Display': [400, 500, 600, 700, 800, 900], 'Bodoni Moda': [400, 500, 600, 700, 800, 900], 'Cinzel': [400, 500, 600, 700, 800, 900],
  'Lora': [400, 500, 600, 700], 'Cormorant Garamond': [400, 500, 600, 700], 'Libre Baskerville': [400, 700], 'DM Serif Display': [400],
  'Abril Fatface': [400], 'Dancing Script': [400, 500, 600, 700], 'Great Vibes': [400],
};

export function defaultModels() {
  return [
    { id: 'm1', nome: 'Editorial claro', fundo: 'claro', alinhamento: 'esquerda', detalhe: 'linha', caixa: 'normal', referencia: '', notas: '' },
    { id: 'm2', nome: 'Bloco da marca', fundo: 'marca', alinhamento: 'centro', detalhe: 'moldura', caixa: 'maiusculas', referencia: '', notas: '' },
    { id: 'm3', nome: 'Foto com título', fundo: 'foto', alinhamento: 'esquerda', detalhe: 'faixa', caixa: 'normal', referencia: '', notas: '' },
  ];
}

export function defaultKit(handle = '') {
  return {
    cores: { fundo: '#f6f2ec', texto: '#1d2b26', marca: '#2f5d50', destaque: '#c9a46a', apoio: '#e7ded2' },
    fonte_titulo: { nome: 'Playfair Display', arquivo: '' }, fonte_texto: { nome: 'Montserrat', arquivo: '' }, peso_titulo: 700,
    logo: '', logo_claro: '', arroba: handle || '', modelos: defaultModels(),
  };
}

export const SAMPLE = [
  { papel: 'capa', chamada: 'Guia rápido', titulo: '3 sinais de que é hora de *reformar*', texto: '', foto: '', foco: 'centro' },
  { papel: 'texto', chamada: '01', titulo: 'Rachaduras que *voltam*', texto: 'Quando a trinca reaparece depois da pintura, o problema está na estrutura, não no acabamento.', foto: '', foco: 'centro' },
  { papel: 'cta', chamada: '', titulo: 'Salve e *mande* para quem precisa', texto: 'Ficou com dúvida? Chame no direct.', foto: '', foco: 'centro' },
];

// ---------- Cores ----------
function lum(hex) {
  const n = parseInt(String(hex).slice(1), 16) || 0;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const isDark = (hex) => lum(hex) < 0.3;

function palette(kit, model, hasPhoto) {
  const c = kit.cores;
  let mode = model.fundo;
  if (mode === 'foto' && !hasPhoto) mode = 'marca';
  const bg = { claro: c.fundo, marca: c.marca, escuro: c.texto, apoio: c.apoio, foto: '#111111' }[mode] || c.fundo;
  const fgOptions = mode === 'foto' ? ['#ffffff', c.fundo] : [c.texto, c.fundo];
  let fg = fgOptions.find((x) => contrast(bg, x) >= 4.5) || (isDark(bg) ? '#ffffff' : '#111111');
  if (mode === 'foto') fg = isDark(c.fundo) ? '#ffffff' : (contrast('#111111', c.fundo) >= 4.5 ? c.fundo : '#ffffff');
  const hl = [c.destaque, c.marca, c.apoio].find((x) => x.toLowerCase() !== bg.toLowerCase() && contrast(bg, x) >= 2.4) || fg;
  return { mode, bg, fg, hl, dark: mode === 'foto' || isDark(bg) };
}

// ---------- Fontes e imagens ----------
export const familyOf = (f) => (f?.arquivo ? `fhf-${f.arquivo}` : f?.nome || 'Montserrat');
const loadedLinks = new Map();
const loadedFiles = new Map();

function nearest(list, w) { return list.reduce((p, c) => (Math.abs(c - w) < Math.abs(p - w) ? c : p), list[0]); }
export function weightOf(f, wanted) { return f?.arquivo ? 400 : nearest(GOOGLE_FONTS[f?.nome] || [400, 700], wanted); }

async function loadFont(f, weights) {
  if (f?.arquivo) {
    if (!loadedFiles.has(f.arquivo)) {
      loadedFiles.set(f.arquivo, (async () => {
        const buf = await (await fetch(mediaUrl(f.arquivo))).arrayBuffer();
        const face = new FontFace(familyOf(f), buf);
        await face.load();
        document.fonts.add(face);
      })().catch(() => {}));
    }
    return loadedFiles.get(f.arquivo);
  }
  const name = f?.nome;
  const avail = GOOGLE_FONTS[name];
  if (!avail) return;
  if (!loadedLinks.has(name)) {
    // Espera a folha de estilos da fonte chegar antes de pedir os arquivos de cada peso.
    loadedLinks.set(name, new Promise((resolve) => {
      const link = Object.assign(document.createElement('link'), {
        rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@${avail.join(';')}&display=block`,
      });
      link.onload = link.onerror = () => resolve();
      document.head.append(link);
    }));
  }
  await loadedLinks.get(name);
  await Promise.all(weights.map((w) => document.fonts.load(`${nearest(avail, w)} 40px "${name}"`, 'AaÇçãé 0123').catch(() => {})));
}

const imgCache = new Map();
export function loadImage(id) {
  if (!id) return Promise.resolve(null);
  if (!imgCache.has(id)) {
    imgCache.set(id, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { imgCache.delete(id); resolve(null); };
      img.src = mediaUrl(id);
    }));
  }
  return imgCache.get(id);
}

// Carrega fontes, logos e fotos antes de desenhar (com limite de tempo para não travar a tela).
export async function prepare(kit, slides = [], models = []) {
  const ids = new Set([kit.logo, kit.logo_claro, ...slides.map((s) => s.foto), ...models.map((m) => m.referencia)].filter(Boolean));
  const work = Promise.all([
    loadFont(kit.fonte_titulo, [kit.peso_titulo || 700]),
    loadFont(kit.fonte_texto, [400, 700]),
    ...[...ids].map(loadImage),
  ]);
  await Promise.race([work, new Promise((r) => setTimeout(r, 8000))]);
  const images = new Map();
  for (const id of ids) images.set(id, await Promise.race([loadImage(id), new Promise((r) => setTimeout(() => r(null), 50))]));
  return { images };
}

// ---------- Texto ----------
function richTokens(text, upper) {
  const out = [];
  const src = String(text || '');
  const re = /\*([^*]+)\*/g;
  let last = 0, m;
  const push = (t, hl) => {
    for (const para of (upper ? t.toUpperCase() : t).split('\n').map((x, i) => [x, i])) {
      if (para[1] > 0) out.push({ br: true });
      for (const w of para[0].split(/\s+/).filter(Boolean)) out.push({ t: w, hl });
    }
  };
  while ((m = re.exec(src))) { push(src.slice(last, m.index), false); push(m[1], true); last = re.lastIndex; }
  push(src.slice(last), false);
  return out;
}

function wrap(ctx, tokens, maxW) {
  const space = ctx.measureText(' ').width;
  const lines = [];
  let cur = [], width = 0, widest = 0;
  const flush = () => { lines.push({ words: cur, width }); cur = []; width = 0; };
  for (const tk of tokens) {
    if (tk.br) { flush(); continue; }
    const w = ctx.measureText(tk.t).width;
    widest = Math.max(widest, w);
    if (cur.length && width + space + w > maxW) flush();
    cur.push({ ...tk, w });
    width += (cur.length > 1 ? space : 0) + w;
  }
  if (cur.length) flush();
  return { lines: lines.filter((l, i) => l.words.length || i < lines.length - 1), space, widest };
}

const fontStr = (weight, size, family, italic = false) => `${italic ? 'italic ' : ''}${weight} ${Math.round(size)}px "${family}", sans-serif`;

// Bloco de texto: mede e devolve a altura e a função que desenha.
function textBlock(ctx, L, text, o) {
  ctx.font = fontStr(o.weight, o.size, o.family, o.italic);
  if (o.spacing) ctx.letterSpacing = o.spacing + 'px';
  const { lines, space, widest } = wrap(ctx, richTokens(text, o.upper), L.w - (o.indent || 0));
  if (o.spacing) ctx.letterSpacing = '0px';
  const lh = o.size * (o.lh || 1.15);
  return {
    h: lines.length ? lh * (lines.length - 1) + o.size * 1.05 : 0,
    ok: widest <= L.w - (o.indent || 0) + 1,
    draw(y) {
      ctx.font = fontStr(o.weight, o.size, o.family, o.italic);
      if (o.spacing) ctx.letterSpacing = o.spacing + 'px';
      ctx.textBaseline = 'alphabetic';
      lines.forEach((line, i) => {
        let x = L.x + (o.indent || 0);
        if (L.align === 'centro') x = L.x + (L.w - line.width) / 2;
        const base = y + o.size * 0.88 + i * lh;
        for (const wd of line.words) {
          ctx.fillStyle = wd.hl ? o.hl : o.color;
          ctx.fillText(wd.t, x, base);
          x += wd.w + space;
        }
      });
      if (o.spacing) ctx.letterSpacing = '0px';
    },
  };
}

// ---------- Desenho ----------
function drawCover(ctx, img, x, y, w, h, foco) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const iw = img.naturalWidth * s, ih = img.naturalHeight * s;
  const ox = x + (w - iw) / 2;
  const oy = foco === 'cima' ? y : foco === 'baixo' ? y + h - ih : y + (h - ih) / 2;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(img, ox, oy, iw, ih);
  ctx.restore();
}

function stackFor(ctx, slide, L, kit, model, pal, s) {
  const tf = { family: familyOf(kit.fonte_titulo), weight: weightOf(kit.fonte_titulo, kit.peso_titulo || 700) };
  const bf = { family: familyOf(kit.fonte_texto), weight: weightOf(kit.fonte_texto, 400), bold: weightOf(kit.fonte_texto, 700) };
  const upper = model.caixa === 'maiusculas';
  const items = [];
  const gap = (n) => items.push({ h: n * s, ok: true, draw() {} });
  const kicker = () => {
    if (!slide.chamada) return;
    items.push(textBlock(ctx, L, slide.chamada, { ...bf, weight: bf.bold, size: 32 * s, color: pal.hl, hl: pal.hl, upper: true, spacing: 4 * s }));
    gap(26);
  };
  const line = () => {
    if (model.detalhe !== 'linha') return;
    items.push({ h: 10 * s, ok: true, draw(y) { ctx.fillStyle = pal.hl; const w = 96 * s; ctx.fillRect(L.align === 'centro' ? L.x + (L.w - w) / 2 : L.x, y, w, 10 * s); } });
    gap(34);
  };
  const title = (size, extra = {}) => items.push(textBlock(ctx, L, slide.titulo, { ...tf, size: size * s, color: pal.fg, hl: pal.hl, upper, lh: 1.08, ...extra }));
  const body = (size) => slide.texto && items.push(textBlock(ctx, L, slide.texto, { ...bf, size: size * s, color: pal.fg, hl: pal.hl, lh: 1.35 }));

  switch (slide.papel) {
    case 'capa':
      line(); kicker(); title(124);
      if (slide.texto) { gap(34); body(40); }
      break;
    case 'lista': {
      line(); kicker(); title(88); gap(48);
      const list = String(slide.texto || '').split('\n').map((x) => x.replace(/^\s*[-•*\d.)]+\s*/, '').trim()).filter(Boolean).slice(0, 6);
      list.forEach((it, i) => {
        if (L.align === 'centro') {
          items.push(textBlock(ctx, L, `*•* ${it}`, { ...bf, size: 48 * s, color: pal.fg, hl: pal.hl, lh: 1.3 }));
        } else {
          const tb = textBlock(ctx, L, it, { ...bf, size: 48 * s, color: pal.fg, hl: pal.hl, lh: 1.3, indent: 100 * s });
          items.push({ h: tb.h, ok: tb.ok, draw(y) {
            ctx.font = fontStr(bf.bold, 46 * s, bf.family); ctx.fillStyle = pal.hl; ctx.textBaseline = 'alphabetic';
            ctx.fillText(String(i + 1).padStart(2, '0'), L.x, y + 48 * s * 0.88);
            tb.draw(y);
          } });
        }
        if (i < list.length - 1) gap(30);
      });
      break;
    }
    case 'citacao':
      items.push({ h: 120 * s, ok: true, draw(y) {
        ctx.font = fontStr(tf.weight, 260 * s, tf.family); ctx.fillStyle = pal.hl; ctx.textBaseline = 'alphabetic';
        const w = ctx.measureText('“').width;
        ctx.fillText('“', L.align === 'centro' ? L.x + (L.w - w) / 2 : L.x - 8 * s, y + 200 * s);
      } });
      gap(20); title(72, { italic: false });
      if (slide.texto) { gap(36); items.push(textBlock(ctx, L, '— ' + slide.texto, { ...bf, weight: bf.bold, size: 34 * s, color: pal.hl, hl: pal.hl })); }
      break;
    case 'numero':
      kicker();
      items.push(textBlock(ctx, L, String(slide.titulo || '').replace(/\*/g, ''), { ...tf, size: 230 * s, color: pal.hl, hl: pal.hl, lh: 1 }));
      gap(30); line(); body(46);
      break;
    case 'cta': {
      line(); kicker(); title(100);
      if (slide.texto) { gap(32); body(44); }
      const label = kit.arroba || 'Fale com a gente';
      gap(56);
      const fs = 36 * s, padX = 46 * s, ph = 92 * s;
      items.push({ h: ph, ok: true, draw(y) {
        ctx.font = fontStr(bf.bold, fs, bf.family);
        const tw = ctx.measureText(label).width, pw = tw + padX * 2;
        const x = L.align === 'centro' ? L.x + (L.w - pw) / 2 : L.x;
        ctx.fillStyle = pal.hl;
        ctx.beginPath(); ctx.roundRect(x, y, pw, ph, ph / 2); ctx.fill();
        ctx.fillStyle = contrast(pal.hl, '#ffffff') >= contrast(pal.hl, '#111111') ? '#ffffff' : '#111111';
        ctx.textBaseline = 'middle'; ctx.fillText(label, x + padX, y + ph / 2 + 2 * s); ctx.textBaseline = 'alphabetic';
      } });
      break;
    }
    default:
      line(); kicker(); title(100);
      if (slide.texto) { gap(40); body(48); }
  }
  return items;
}

// Desenha um slide. Devolve avisos (ex.: texto longo demais para caber).
export function drawSlide(canvas, { kit, model, slide, index = 0, total = 1, size = '4:5', images = new Map() }) {
  const [W, H] = SIZES[size] || SIZES['4:5'];
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const photo = slide.foto ? images.get(slide.foto) : null;
  const pal = palette(kit, model, !!photo);
  const warnings = [];
  if (slide.foto && !photo) warnings.push('A foto não carregou.');

  ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H);
  const M = model.detalhe === 'moldura' ? 118 : 96;
  const footerH = 120;
  let top = M, bottom = H - M - footerH + 20, anchor = 'centro';

  if (pal.mode === 'foto' && photo) {
    drawCover(ctx, photo, 0, 0, W, H, slide.foco);
    const shade = isDark(kit.cores.texto) ? kit.cores.texto : '#000000';
    const g = ctx.createLinearGradient(0, H * 0.25, 0, H);
    g.addColorStop(0, shade + '00'); g.addColorStop(0.55, shade + 'b3'); g.addColorStop(1, shade + 'f0');
    ctx.fillStyle = shade + '33'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    top = H * 0.35; anchor = 'baixo';
  } else if (photo) {
    const ph = Math.round(H * (slide.papel === 'capa' ? 0.56 : 0.48));
    drawCover(ctx, photo, 0, 0, W, ph, slide.foco);
    top = ph + 70; anchor = 'cima';
  }

  if (model.detalhe === 'moldura') {
    ctx.strokeStyle = pal.fg; ctx.globalAlpha = 0.35; ctx.lineWidth = 3;
    ctx.strokeRect(48, 48, W - 96, H - 96); ctx.globalAlpha = 1;
  }
  if (model.detalhe === 'faixa') {
    ctx.fillStyle = pal.hl;
    if (model.alinhamento === 'centro') ctx.fillRect(0, 0, W, 22); else ctx.fillRect(0, 0, 26, H);
  }

  const L = { x: M + (model.detalhe === 'faixa' && model.alinhamento !== 'centro' ? 18 : 0), w: 0, align: model.alinhamento };
  L.w = W - L.x - M;
  const areaH = bottom - top;
  let items, total0 = 0;
  for (let s = 1; s >= 0.4; s -= 0.04) {
    items = stackFor(ctx, slide, L, kit, model, pal, s);
    total0 = items.reduce((a, b) => a + b.h, 0);
    if (total0 <= areaH && items.every((x) => x.ok)) break;
    if (s - 0.04 < 0.4) warnings.push('Texto longo para este slide: encurte para ficar mais legível.');
  }
  let y = anchor === 'cima' ? top : anchor === 'baixo' ? bottom - total0 : top + (areaH - total0) / 2;
  for (const it of items) { it.draw(y); y += it.h; }

  // Rodapé: logo, @ e contador
  const fy = H - M + 10;
  const bf = familyOf(kit.fonte_texto);
  const logoId = pal.dark ? (kit.logo_claro || kit.logo) : (kit.logo || kit.logo_claro);
  const logo = logoId ? images.get(logoId) : null;
  ctx.textBaseline = 'middle';
  let lx = L.x;
  if (logo) {
    const lh = 58, lw = Math.min(260, logo.naturalWidth * (lh / logo.naturalHeight));
    const lhh = lw < logo.naturalWidth * (lh / logo.naturalHeight) ? lw * logo.naturalHeight / logo.naturalWidth : lh;
    const x = model.alinhamento === 'centro' ? (W - lw) / 2 : L.x;
    ctx.drawImage(logo, x, fy - lhh / 2 - 6, lw, lhh);
    lx = x + lw + 24;
  }
  ctx.font = fontStr(weightOf(kit.fonte_texto, 600), 28, bf);
  ctx.fillStyle = pal.fg; ctx.globalAlpha = 0.85;
  if (kit.arroba && !(model.alinhamento === 'centro' && logo)) {
    ctx.fillText(kit.arroba, model.alinhamento === 'centro' ? (W - ctx.measureText(kit.arroba).width) / 2 : lx, fy - 6);
  }
  if (total > 1) {
    const label = index === 0 ? 'arraste →' : `${index + 1}/${total}`;
    ctx.fillText(label, W - M - ctx.measureText(label).width, fy - 6);
  }
  ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
  return warnings;
}

export function toJpeg(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Não foi possível gerar a imagem.'))), 'image/jpeg', 0.92));
}
