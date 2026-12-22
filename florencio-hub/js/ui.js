// Utilidades de interface do Hub (sem dependências externas).
import { agency } from './agencia.js';

export const BASE = new URL(document.baseURI).pathname.replace(/\/$/, ''); // "/florencio-hub"
export const TZ = 'America/Sao_Paulo';

// Cria elementos: h('div.classe#id', {atributos}, ...filhos)
export function h(tag, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const [, name = 'div', rest = ''] = tag.match(/^([a-z0-9-]*)(.*)$/i);
  const el = document.createElement(name || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
    else if (k === 'value' || k === 'checked' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

export const href = (p = '') => `${BASE}/${p.replace(/^\//, '')}`;

// ---------- Ícones (traço simples, 24px) ----------
const ICONS = {
  casa: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-6h4v6',
  dinheiro: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6.5 9.5v.01M17.5 14.5v.01',
  paleta: 'M12 3a9 9 0 100 18c1.1 0 1.8-.9 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 004-4c0-4.4-4-8-9-8zM7.5 12.5a1 1 0 100-2 1 1 0 000 2zM9.5 8a1 1 0 100-2 1 1 0 000 2zM14.5 8a1 1 0 100-2 1 1 0 000 2z',
  olho: 'M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  alvo: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7.500a4.500 4.500 0 100 9 4.500 4.500 0 000-9zM12 11.500a.5.5 0 100 1 .5.5 0 000-1z',
  lapis: 'M4 20l1-4.500L16.500 4a2 2 0 013 0l.5.5a2 2 0 010 3L8.500 19zM14.500 6l3.500 3.500',
  lampada: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.500 10.900c.6.500 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0012 3z',
  camera: 'M4 7h3.500l1.500-2.500h6L16.500 7H20v12H4zM12 9.500a3.500 3.500 0 100 7 3.500 3.500 0 000-7z',
  tesoura: 'M6 4a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM6 15a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM8 8l12 10M8 16L20 6',
  megafone: 'M4 10v4h3l9 5V5L7 10zM19 9.500a4 4 0 010 5M8 14.500V20h3v-4',
  memoria: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11M9 8h6',
  ajustes: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4',
  brilho: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  hoje: 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z',
  calendario: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  producao: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z',
  clientes: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 100-6M22 21c0-3-2-5-5-5.5',
  entregas: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  usuarios: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  mais: 'M4 12a1 1 0 102 0 1 1 0 10-2 0M11 12a1 1 0 102 0 1 1 0 10-2 0M18 12a1 1 0 102 0 1 1 0 10-2 0',
  marketing: 'M12 3l1.9 5.6a2 2 0 001.3 1.3L21 12l-5.800 2.100a2 2 0 00-1.300 1.300L12 21l-1.900-5.600a2 2 0 00-1.300-1.300L3 12l5.800-2.100a2 2 0 001.300-1.300z',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3M8 21h8',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6L6 18',
  sino: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  up: 'M18 15l-6-6-6 6',
  down: 'M6 9l6 6 6-6',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  link: 'M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  clock: 'M12 7v5l3 2M12 21a9 9 0 110-18 9 9 0 010 18z',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  sair: 'M15 4h4v16h-4M10 17l5-5-5-5M15 12H3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  play: 'M7 4l13 8-13 8z',
  video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
  download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  file: 'M6 2h9l5 5v15H6zM14 2v6h6',
  refresh: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7',
  chat: 'M4 5h16v11H8l-4 4z',
  filter: 'M4 5h16l-6 8v6l-4-2v-4z',
  propostas: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h6M9 17h3M14 19l2-2 3 3',
};
export function icon(name, size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.mais);
  svg.append(p);
  return svg;
}
// Símbolo da agência: a flor (Florêncio), o logo enviado ou a inicial do nome.
// Mantém a classe .flower para herdar tamanho, cor e animação de carregamento.
export function flower(size = 28) {
  if (agency.simbolo === 'logo' && agency.logo) {
    const img = document.createElement('img');
    img.src = agency.logo; img.alt = ''; img.className = 'flower mark-logo';
    img.style.height = size + 'px';
    return img;
  }
  if (agency.simbolo !== 'flor') {
    const span = document.createElement('span');
    span.className = 'flower mark-ini'; span.setAttribute('aria-hidden', 'true');
    span.style.width = span.style.height = size + 'px';
    span.style.fontSize = Math.round(size * .5) + 'px';
    const b = document.createElement('b');
    b.textContent = (agency.curto || agency.nome || '?').trim().charAt(0).toUpperCase();
    span.append(b);
    return span;
  }
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-100 -100 200 200');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('flower');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#flower');
  use.setAttribute('x', '-100'); use.setAttribute('y', '-100');
  use.setAttribute('width', '200'); use.setAttribute('height', '200');
  svg.append(use);
  return svg;
}

// ---------- Datas (fuso de São Paulo) ----------
export function todaySP() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function addDays(d, n) {
  const x = new Date(d + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export const weekdayOf = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const WD_LONG = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthName = (m) => MONTHS[m - 1];
// Se a tela ficou aberta de um dia para o outro, recarrega ao voltar: os calendários partem sempre de hoje.
export function onNewDay(el, fn) {
  let day = todaySP();
  const check = () => {
    if (!el.isConnected) { document.removeEventListener('visibilitychange', check); return; }
    if (document.hidden || todaySP() === day) return;
    day = todaySP(); fn();
  };
  document.addEventListener('visibilitychange', check);
}

export function fmtDay(d, opts = {}) {
  if (!d) return '';
  const date = d.slice(0, 10);
  const t = todaySP();
  if (!opts.full) {
    if (date === t) return 'hoje';
    if (date === addDays(t, 1)) return 'amanhã';
    if (date === addDays(t, -1)) return 'ontem';
  }
  const [, m, day] = date.split('-');
  return `${WD[weekdayOf(date)]}, ${day}/${m}`;
}
export function fmtDateTime(dt) {
  if (!dt) return '';
  return fmtDay(dt) + (dt.length > 10 ? ` às ${dt.slice(11, 16)}` : '');
}
export function fmtStamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(d).replace(',', ' às');
}
export function fmtSize(b) {
  if (b >= 1024 ** 3) return (b / 1024 ** 3).toFixed(2).replace('.', ',') + ' GB';
  if (b >= 1024 ** 2) return (b / 1024 ** 2).toFixed(1).replace('.', ',') + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
}

// ---------- Rótulos ----------
export const STATUS = {
  ideia: 'Ideia', producao: 'Em produção', revisao: 'Revisão interna', aguardando: 'Aguardando aprovação',
  ajustes: 'Ajustes solicitados', aprovado: 'Aprovado', programado: 'Programado', publicado: 'Publicado',
};
export const STATUS_ORDER = Object.keys(STATUS);
export const PILLAR = { autoridade: 'Autoridade', educacao: 'Educação', prova_social: 'Prova social', bastidores: 'Bastidores', relacionamento: 'Relacionamento', oferta: 'Oferta' };
export const FUNNEL = { topo: 'Atrair (topo)', meio: 'Nutrir (meio)', fundo: 'Converter (fundo)' };
export const FORMAT = { reel: 'Reel', carrossel: 'Carrossel', post: 'Post', stories: 'Stories', video: 'Vídeo', outro: 'Outro' };
export const NETWORK = { instagram: 'Instagram', tiktok: 'TikTok', linkedin: 'LinkedIn', facebook: 'Facebook', youtube: 'YouTube', outro: 'Outra' };
export const VERSION_STATUS = { pendente: 'Aguardando aprovação', aprovado: 'Aprovada', ajustes: 'Ajustes pedidos', substituida: 'Substituída' };

export const statusBadge = (s) => h(`span.badge.st-${s}`, STATUS[s] || s);
export function profileTag(name, color) {
  if (!name) return null;
  return h('span.ptag', h('i', { style: { background: color || '#0F3D3E' } }), name);
}

// ---------- Avisos e janelas ----------
let toastBox;
export function toast(msg, kind = 'ok') {
  if (!toastBox) toastBox = document.body.appendChild(h('div.toasts', { role: 'status', 'aria-live': 'polite' }));
  const t = h(`div.toast.toast-${kind}`, msg);
  toastBox.append(t);
  setTimeout(() => t.classList.add('out'), kind === 'erro' ? 6000 : 3500);
  setTimeout(() => t.remove(), kind === 'erro' ? 6500 : 4000);
}

const touch = () => matchMedia('(pointer: coarse)').matches;
// Fecha as janelas abertas (usado ao voltar de tela com o gesto do iPhone).
export const closeModals = () => document.querySelectorAll('.overlay').forEach((w) => w.dispatchEvent(new Event('fecharjanela')));

export function modal(title, content, { wide = false, size = '', sticky = false, onClose } = {}) {
  const prev = document.activeElement;
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey);
    if (!document.querySelector('.overlay')) document.body.classList.remove('has-modal');
    if (!touch()) prev?.focus?.();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape' && !sticky && wrap === [...document.querySelectorAll('.overlay')].pop()) close(); };
  const box = h(`div.modal${wide ? '.modal-wide' : ''}${size ? '.modal-' + size : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabIndex: -1 },
    h('div.modal-head', h('h2', title), h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar', onclick: close }, icon('x'))),
    h('div.modal-body', typeof content === 'function' ? content(close) : content));
  const wrap = h('div.overlay', { onfecharjanela: close, onclick: (e) => { if (e.target === wrap && !sticky) close(); } }, box);
  document.body.append(wrap);
  document.body.classList.add('has-modal');
  document.addEventListener('keydown', onKey);
  // No toque, focar um campo sozinho faria o iPhone abrir o teclado por cima da janela.
  if (touch()) box.focus({ preventScroll: true });
  else setTimeout(() => box.querySelector('input,textarea,select,button.btn')?.focus(), 30);
  return close;
}

export function confirmDialog(title, text, okLabel = 'Confirmar', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const close = modal(title, (cl) => h('div',
      h('p.muted', text),
      h('div.actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: () => { cl(); } }, 'Cancelar'),
        h(`button.btn${danger ? '.btn-danger' : '.btn-primary'}`, { type: 'button', onclick: () => { done = true; cl(); resolve(true); } }, okLabel))),
    { onClose: () => { if (!done) resolve(false); } });
    void close;
  });
}

// ---------- Formulários ----------
export function field(label, input, hint) {
  return h('label.field', h('span.field-label', label), input, hint ? h('small.hint', hint) : null);
}
export function select(name, options, value, attrs = {}) {
  return h('select', { name, ...attrs },
    options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value ?? '') }, o.label)));
}
export function formData(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (el.dataset.multi) { (out[el.name] ||= []); if (el.checked) out[el.name].push(el.value); }
      else out[el.name] = el.checked;
    } else out[el.name] = el.value;
  }
  return out;
}
export async function busy(btn, fn) {
  if (btn.disabled) return;
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.classList.add('is-busy');
  try { return await fn(); } finally { btn.disabled = false; btn.classList.remove('is-busy'); btn.innerHTML = label; }
}

// Copia um texto. O iPhone só deixa copiar logo depois do toque: se não der (ex.: após criar um link), mostra o texto para copiar.
export async function copyText(text, msg = 'Copiado.') {
  let ok = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { readOnly: true, style: { position: 'fixed', top: 0, opacity: 0 } }, text);
    document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  if (ok) { toast(msg); return; }
  modal('Copiar', (close) => h('div',
    h('textarea', { readOnly: true, 'aria-label': 'Texto para copiar', onclick: (e) => e.target.select() }, text),
    h('div.actions', h('button.btn.btn-primary', { type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(text); close(); toast(msg); } catch { toast('Toque e segure no texto para copiar.', 'erro'); }
    } }, icon('copy', 18), 'Copiar'))));
}

export const empty = (text, action) => h('div.empty', flower(36), h('p', text), action || null);
export const loading = () => h('div.loading', flower(32), h('span', 'Carregando…'));
export const isMobile = () => matchMedia('(max-width: 899px)').matches;
export const firstName = (n) => String(n || '').trim().split(/\s+/)[0];
