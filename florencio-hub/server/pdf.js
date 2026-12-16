// Gerador de PDF mínimo, sem dependências: texto (Helvetica), linhas, retângulos e traços vetoriais.
// Feito para gastar pouca CPU no Cloudflare Workers (o plano gratuito permite ~10 ms por requisição).

const PAGE_W = 595.28; // A4 em pontos
const PAGE_H = 841.89;

// Larguras (em 1/1000 do tamanho da fonte) dos caracteres ASCII 32–126 das fontes padrão do PDF.
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const W_EXTRA = { '–': [556, 556], '—': [1000, 1000], '•': [350, 350], '·': [278, 278], '“': [333, 500], '”': [333, 500], '‘': [222, 278], '’': [222, 278], '…': [1000, 1000], 'º': [365, 365], 'ª': [370, 370], '°': [400, 400], '§': [556, 556], '€': [556, 556], '«': [556, 556], '»': [556, 556], '×': [584, 584], ' ': [278, 278] };
const WIN_ANSI = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };

// Deixa o texto só com caracteres que as fontes padrão do PDF sabem desenhar.
export function clean(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[→➜⟶]/g, '->')
    .replace(/[←-⇿✀-➿⬀-⯿]/g, '')
    .replace(/[‐‑]/g, '-')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/[^\x20-\x7E -ÿ€‚„…‘’“”•–—™]/gu, '')
    .replace(/ {2,}/g, ' ');
}

function charWidth(ch, bold) {
  const c = ch.charCodeAt(0);
  if (c >= 32 && c <= 126) return (bold ? W_BOLD : W_REG)[c - 32];
  if (W_EXTRA[ch]) return W_EXTRA[ch][bold ? 1 : 0];
  const base = ch.normalize('NFD')[0];
  const b = base.charCodeAt(0);
  if (b >= 32 && b <= 126) return (bold ? W_BOLD : W_REG)[b - 32];
  return 556;
}

export function textWidth(text, size, bold = false) {
  let w = 0;
  for (const ch of text) w += charWidth(ch, bold);
  return (w * size) / 1000;
}

function encodeHex(text) {
  let out = '';
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    const code = WIN_ANSI[ch] ?? (c < 256 ? c : 63);
    out += code.toString(16).padStart(2, '0');
  }
  return `<${out}>`;
}

function pdfString(text) {
  // Texto de metadados (Title etc.) em UTF-16BE, para aceitar acentos.
  let hex = 'FEFF';
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp > 0xffff) continue;
    hex += cp.toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

const n = (v) => (Math.round(v * 100) / 100).toString();
export function rgb(hex) {
  const v = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
}

export function wrap(text, width, size, bold = false) {
  const words = clean(text).trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const tryLine = line ? line + ' ' + word : word;
    if (textWidth(tryLine, size, bold) <= width) { line = tryLine; continue; }
    if (line) lines.push(line);
    // Palavra maior que a linha (ex.: hash): quebra por caracteres.
    if (textWidth(word, size, bold) > width) {
      let part = '';
      for (const ch of word) {
        if (textWidth(part + ch, size, bold) > width) { lines.push(part); part = ''; }
        part += ch;
      }
      line = part;
    } else line = word;
  }
  if (line) lines.push(line);
  return lines;
}

// ---------- Documento ----------
export class PdfDoc {
  constructor({ title = '', author = '', subject = '', producer = 'Hub' } = {}) {
    this.meta = { title, author, subject, producer };
    this.pages = [];
  }

  addPage() {
    const page = { ops: [] };
    this.pages.push(page);
    return page;
  }

  // ---- Primitivas de desenho (coordenadas com origem no topo, como numa tela) ----
  text(page, str, x, top, { size = 10, bold = false, color = '#19201e' } = {}) {
    const t = clean(str);
    if (!t) return;
    const [r, g, b] = rgb(color);
    page.ops.push(`BT ${n(r)} ${n(g)} ${n(b)} rg /${bold ? 'F2' : 'F1'} ${n(size)} Tf ${n(x)} ${n(PAGE_H - top - size * 0.8)} Td ${encodeHex(t)} Tj ET`);
  }

  rect(page, x, top, w, h, color) {
    const [r, g, b] = rgb(color);
    page.ops.push(`${n(r)} ${n(g)} ${n(b)} rg ${n(x)} ${n(PAGE_H - top - h)} ${n(w)} ${n(h)} re f`);
  }

  line(page, x1, top1, x2, top2, { width = 0.6, color = '#dcded8' } = {}) {
    const [r, g, b] = rgb(color);
    page.ops.push(`${n(r)} ${n(g)} ${n(b)} RG ${n(width)} w ${n(x1)} ${n(PAGE_H - top1)} m ${n(x2)} ${n(PAGE_H - top2)} l S`);
  }

  // Flor de 6 pétalas (símbolo da Florêncio, usado quando a agência escolhe a flor), centrada em (cx, ctop), com raio r.
  flower(page, cx, ctop, r, color) {
    const [cr, cg, cb] = rgb(color);
    const s = r / 100;
    const ops = [`q ${n(cr)} ${n(cg)} ${n(cb)} rg ${n(s)} 0 0 ${n(-s)} ${n(cx)} ${n(PAGE_H - ctop)} cm`];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const c = Math.cos(a), sn = Math.sin(a);
      ops.push(`q ${n(c)} ${n(sn)} ${n(-sn)} ${n(c)} 0 0 cm 0 -96 m 30 -72 30 -36 0 -12 c -30 -36 -30 -72 0 -96 c f Q`);
    }
    ops.push('Q');
    page.ops.push(ops.join(' '));
  }

  // Assinatura manuscrita em vetor: strokes com pontos normalizados (0–1) numa caixa de proporção `aspect`.
  signature(page, sig, x, top, w, h, color = '#123D36') {
    const aspect = sig.aspect || 3;
    let bw = w, bh = w / aspect;
    if (bh > h) { bh = h; bw = h * aspect; }
    const ox = x + (w - bw) / 2;
    const oy = top + (h - bh) / 2;
    const [r, g, b] = rgb(color);
    const ops = [`q ${n(r)} ${n(g)} ${n(b)} RG 1.4 w 1 J 1 j`];
    for (const stroke of sig.strokes || []) {
      if (!stroke.length) continue;
      const pt = ([px, py]) => `${n(ox + px * bw)} ${n(PAGE_H - (oy + py * bh))}`;
      ops.push(`${pt(stroke[0])} m`);
      if (stroke.length === 1) ops.push(`${pt(stroke[0])} l`);
      for (let i = 1; i < stroke.length; i++) ops.push(`${pt(stroke[i])} l`);
      ops.push('S');
    }
    ops.push('Q');
    page.ops.push(ops.join(' '));
  }

  build() {
    const objs = [];
    const add = (body) => { objs.push(body); return objs.length; };
    const catalog = add(null);
    const pagesObj = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    for (const page of this.pages) {
      const content = page.ops.join('\n');
      const cid = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cid} 0 R >>`));
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    const d = new Date();
    const stamp = `D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;
    const info = add(`<< /Title ${pdfString(this.meta.title)} /Author ${pdfString(this.meta.author)} /Subject ${pdfString(this.meta.subject)} /Producer ${pdfString(this.meta.producer || 'Hub')} /CreationDate (${stamp}) >>`);

    // Todo o conteúdo é ASCII (o texto vai em hexadecimal), então 1 caractere = 1 byte.
    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets = [];
    objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}

// ---------- Layout em fluxo (com quebra de página, cabeçalho e rodapé) ----------
export const COLORS = { green: '#123d36', ink: '#19201e', muted: '#64706a', line: '#dcded8', paper: '#f7f6f2', mint: '#b9cebc', off: '#f7f5f1' };

export class Flow {
  // agency: { nome, slogan, simbolo, cor, destaque } da agência dona do Hub (cabeçalho da primeira página).
  constructor(doc, { headerTitle = '', footer = '', agency = null } = {}) {
    this.doc = doc;
    this.agency = agency || { nome: '', slogan: '', simbolo: '', cor: COLORS.green, destaque: COLORS.mint };
    this.headerTitle = headerTitle;
    this.footer = footer;
    this.left = 56;
    this.right = PAGE_W - 56;
    this.width = this.right - this.left;
    this.bottom = PAGE_H - 64;
    this.newPage(true);
  }

  newPage(first = false) {
    const d = this.doc;
    this.page = d.addPage();
    if (first) {
      const ag = this.agency;
      const flor = ag.simbolo === 'flor';
      const x = this.left + (flor ? 42 : 0);
      d.rect(this.page, 0, 0, PAGE_W, 92, ag.cor);
      if (flor) d.flower(this.page, this.left + 16, 46, 16, ag.destaque);
      d.text(this.page, ag.nome, x, ag.slogan ? 33 : 41, { size: 15, bold: true, color: COLORS.off });
      if (ag.slogan) d.text(this.page, ag.slogan, x, 53, { size: 8, color: ag.destaque });
      this.y = 122;
    } else {
      if (this.agency.simbolo === 'flor') d.flower(this.page, this.left + 6, 34, 6, this.agency.cor);
      d.text(this.page, this.headerTitle, this.left + (this.agency.simbolo === 'flor' ? 18 : 0), 29, { size: 8, color: COLORS.muted });
      d.line(this.page, this.left, 46, this.right, 46);
      this.y = 66;
    }
  }

  ensure(h) { if (this.y + h > this.bottom) this.newPage(); }
  space(h) { this.y += h; }

  para(text, { size = 10, bold = false, color = COLORS.ink, indent = 0, gap = 4, lineHeight = 1.42, bullet = null } = {}) {
    const lines = wrap(text, this.width - indent, size, bold);
    const lh = size * lineHeight;
    lines.forEach((ln, i) => {
      this.ensure(lh);
      if (bullet && i === 0) this.doc.text(this.page, bullet, this.left + indent - 11, this.y, { size, bold, color: COLORS.muted });
      this.doc.text(this.page, ln, this.left + indent, this.y, { size, bold, color });
      this.y += lh;
    });
    this.y += gap;
  }

  heading(text, level = 2) {
    const size = level === 1 ? 22 : level === 2 ? 16 : 12;
    this.ensure(size * 3);
    this.y += level === 1 ? 4 : level === 2 ? 10 : 6;
    this.para(text, { size, bold: true, color: level === 3 ? COLORS.ink : COLORS.green, gap: level === 3 ? 3 : 6, lineHeight: 1.2 });
  }

  label(text) {
    this.ensure(30);
    this.y += 8;
    this.para(text.toUpperCase(), { size: 7.5, bold: true, color: COLORS.muted, gap: 2 });
  }

  rule() { this.ensure(12); this.doc.line(this.page, this.left, this.y + 4, this.right, this.y + 4); this.y += 12; }

  // Par rótulo/valor em duas colunas.
  kv(label, value, { labelWidth = 150, size = 9 } = {}) {
    const lines = wrap(String(value ?? '—') || '—', this.width - labelWidth, size, false);
    const lh = size * 1.4;
    this.ensure(lh * Math.min(lines.length, 3) + 4);
    const labelLines = wrap(label, labelWidth - 10, size, true);
    const startY = this.y;
    labelLines.forEach((ln, i) => this.doc.text(this.page, ln, this.left, startY + i * lh, { size, bold: true, color: COLORS.muted }));
    lines.forEach((ln, i) => {
      if (i > 0) this.ensure(lh);
      this.doc.text(this.page, ln, this.left + labelWidth, this.y, { size, color: COLORS.ink });
      this.y += lh;
    });
    this.y = Math.max(this.y, startY + labelLines.length * lh) + 4;
  }

  // Rodapé com número de página, aplicado no fim (quando o total já é conhecido).
  finish() {
    const pages = this.doc.pages;
    pages.forEach((page, i) => {
      this.doc.line(page, this.left, PAGE_H - 46, this.right, PAGE_H - 46);
      const lines = wrap(this.footer, this.width - 70, 7, false).slice(0, 2);
      lines.forEach((ln, j) => this.doc.text(page, ln, this.left, PAGE_H - 40 + j * 9, { size: 7, color: COLORS.muted }));
      const label = `Página ${i + 1} de ${pages.length}`;
      this.doc.text(page, label, this.right - textWidth(label, 7), PAGE_H - 40, { size: 7, color: COLORS.muted });
    });
    return this.doc.build();
  }
}

export const PAGE = { W: PAGE_W, H: PAGE_H };
