// Ajuda passo a passo em forma de tour: o "?" do topo escurece a tela, destaca a função de cada passo
// com um quadro e mostra um balão com seta e o botão "Ir para o passo 2", e assim por diante.
// Os textos e os alvos ficam em ajuda-textos.js. Passo = [título, texto, alvo?, dica?].
// Alvo: seletor CSS, com "|texto" para exigir esse texto no elemento e "@seletor" para destacar o
// bloco em volta (closest). Várias opções separadas por " || ": vale a primeira visível.
import { h, clear, modal } from './ui.js';
import { GUIAS, COMUM } from './ajuda-textos.js';

const touch = () => matchMedia('(hover: none)').matches;
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Ícone "?" desenhado (não depende de fonte, fica nítido em qualquer tela).
function qIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '22'); svg.setAttribute('height', '22');
  svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = '<circle cx="12" cy="12" r="10"/><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.6-2.8 4.2"/><circle cx="12" cy="17.6" r=".6" fill="currentColor"/>';
  return svg;
}

// Guia da tela: chave = alvo do roteador; o cliente tem textos próprios ("c:" na frente).
export function guideFor(target, { client = false, admin = false } = {}) {
  // O cliente só vê os textos escritos para ele (nunca os da equipe).
  const g = GUIAS[client ? `c:${target}` : target];
  if (!g) return null;
  const temas = [...g.temas, ...(g.comum || []).map((k) => COMUM[k])].filter((t) => t && (!t.admin || admin));
  return temas.length ? { ...g, temas } : null;
}

export function helpButton(target, opts = {}) {
  const g = guideFor(target, opts);
  if (!g) return null;
  return h('button.mh-help', { type: 'button', title: `Como funciona: ${g.titulo}`, 'aria-label': `Como funciona esta tela: ${g.titulo}`, 'aria-haspopup': 'dialog',
    onclick: () => openGuide(g, { current: opts.current?.(), goPart: opts.goPart }) }, qIcon());
}

// Visível de verdade: com tamanho, sem estar escondido e não coberto por uma janela aberta.
function visible(el) {
  if (!el || !el.isConnected || el.closest('[hidden]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
}
export function resolveTarget(alvo) {
  if (!alvo) return null;
  for (const opt of alvo.split(' || ')) {
    const [main, up] = opt.split('@');
    const [sel, txt] = main.split('|');
    let list;
    try { list = [...document.querySelectorAll(sel.trim())]; } catch { continue; }
    const want = txt ? norm(txt) : '';
    const el = list.find((e) => (!want || norm(e.textContent).includes(want) || norm(e.getAttribute('aria-label')).includes(want) || norm(e.getAttribute('placeholder')).includes(want)) && visible(e) && !e.closest('.tour'));
    if (!el) continue;
    const box = up ? el.closest(up.trim()) || el : el;
    if (visible(box)) return box;
  }
  return null;
}

// Abre o tour: no assunto da parte aberta da tela, ou no primeiro.
export function openGuide(g, { current, goPart, topic } = {}) {
  const here = current ? g.temas.find((t) => t.parte?.includes(current)) : null;
  const start = topic ?? (here ? g.temas.indexOf(here) : 0);
  tour(g, start, { goPart, here });
}

// Lista de assuntos da tela (botão "Outros assuntos" do balão).
function topics(g, opts) {
  const close = modal(`Ajuda: ${g.titulo}`, () => h('div.help',
    g.intro ? h('p.help-intro', g.intro) : null,
    h('p.help-hint', 'Escolha um assunto. A tela mostra cada passo no lugar certo.'),
    h('div.help-topics', g.temas.map((t, i) => h('button.help-topic', { type: 'button', onclick: () => { close(); tour(g, i, opts); } },
      h('span.help-topic-n', String(i + 1)),
      h('span.help-topic-txt', h('b', t.titulo, t === opts.here ? h('em.help-here', 'Nesta parte') : null), t.resumo ? h('small', t.resumo) : null),
      h('span.help-topic-q', `${t.passos.length} passo${t.passos.length > 1 ? 's' : ''}`))))), { size: 'help' });
}

let active = null; // um tour por vez

function tour(g, ti, opts = {}) {
  active?.();
  const t = g.temas[ti];
  const n = t.passos.length;
  let i = 0, raf = 0, token = 0, el = null;
  const prevFocus = document.activeElement;

  const hole = h('div.tour-hole', { hidden: true });
  const shade = h('div.tour-shade');
  const arrow = h('div.tour-arrow');
  const count = h('span.tour-count');
  const bar = h('div.tour-bar', { role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': n });
  const title = h('h4.tour-title');
  const text = h('p.tour-text');
  const tipEl = h('p.tour-tipnote', { hidden: true });
  const prev = h('button.btn.btn-ghost.btn-sm.tour-prev', { type: 'button', onclick: () => go(i - 1) }, '← Voltar');
  const next = h('button.btn.btn-primary.tour-next', { type: 'button', onclick: () => (i < n - 1 ? go(i + 1) : end()) });
  const others = g.temas.length > 1 ? h('button.tour-link', { type: 'button', onclick: () => { stop(); topics(g, opts); } }, 'Outros assuntos') : null;
  const tip = h('div.tour-tip', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `Ajuda: ${t.titulo}`, tabIndex: -1 },
    arrow,
    h('div.tour-head', h('span', h('small.tour-topic', t.titulo), count),
      h('button.tour-x', { type: 'button', 'aria-label': 'Fechar ajuda', onclick: () => stop() }, '×')),
    bar, h('div.tour-body', { 'aria-live': 'polite' }, title, text, tipEl),
    h('div.tour-foot', others || h('span'), h('div.tour-nav', prev, next)));
  const layer = h('div.tour', shade, hole, tip);
  document.body.append(layer);
  document.body.classList.add('tour-on');

  function stop() {
    cancelAnimationFrame(raf); token++;
    removeEventListener('resize', onMove); removeEventListener('scroll', onMove, true);
    document.removeEventListener('keydown', onKey, true);
    layer.remove();
    document.body.classList.remove('tour-on');
    if (active === stop) active = null;
    if (!touch()) prevFocus?.focus?.({ preventScroll: true });
  }
  active = stop;
  function end() {
    if (g.temas.length > 1) { stop(); topics(g, opts); } else stop();
  }

  // Posiciona o quadro em volta da função e o balão perto dela, com a seta apontando.
  function place() {
    const vw = innerWidth, vh = innerHeight, m = 12;
    const tw = Math.min(380, vw - 2 * m);
    tip.style.width = `${tw}px`;
    if (!el || !el.isConnected) {
      hole.hidden = true; shade.hidden = false; arrow.hidden = true;
      tip.classList.add('is-center');
      tip.style.left = `${(vw - tw) / 2}px`;
      tip.style.top = `${Math.max(m, (vh - tip.offsetHeight) / 2)}px`;
      return;
    }
    tip.classList.remove('is-center');
    const r = el.getBoundingClientRect(), pad = 6;
    const top = Math.max(r.top - pad, 4), left = Math.max(r.left - pad, 4);
    const bottom = Math.min(r.bottom + pad, vh - 4), right = Math.min(r.right + pad, vw - 4);
    shade.hidden = true; hole.hidden = false;
    Object.assign(hole.style, { top: `${top}px`, left: `${left}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px` });
    const th = tip.offsetHeight;
    const cx = Math.min(Math.max((left + right) / 2, m + 20), vw - m - 20);
    let y, dir;
    if (vh - bottom >= th + 22) { y = bottom + 14; dir = 'up'; }
    else if (top >= th + 22) { y = top - 14 - th; dir = 'down'; }
    else { y = vh - th - m - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-b')) || 0); dir = ''; }
    const x = Math.min(Math.max(cx - tw / 2, m), vw - tw - m);
    tip.style.left = `${x}px`; tip.style.top = `${Math.max(m, y)}px`;
    arrow.hidden = !dir;
    arrow.className = `tour-arrow ${dir}`;
    arrow.style.left = `${Math.min(Math.max(cx - x, 18), tw - 18)}px`;
  }
  const onMove = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };

  // Leva a função para o meio da tela antes de destacar.
  function bringIntoView(target) {
    target.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    const r = target.getBoundingClientRect();
    const head = document.querySelector('.masthead')?.getBoundingClientRect().bottom || 0;
    const room = innerHeight - head;
    if (r.top >= head + 8 && r.bottom <= innerHeight - 8) return;
    const y = r.height < room * 0.6 ? scrollY + r.top - head - (room - r.height) / 2 : scrollY + r.top - head - 16;
    scrollTo({ top: Math.max(0, y), behavior: 'auto' });
  }

  async function go(k) {
    if (k < 0 || k >= n) return;
    i = k;
    const my = ++token;
    const [titulo, texto, alvo, dica] = t.passos[i];
    count.textContent = `Passo ${i + 1} de ${n}`;
    bar.setAttribute('aria-valuenow', i + 1);
    bar.setAttribute('aria-valuetext', `Passo ${i + 1} de ${n}`);
    clear(bar, t.passos.map((_, j) => h(`button.tour-dot${j < i ? '.done' : j === i ? '.on' : ''}`, { type: 'button', tabIndex: -1, 'aria-label': `Ir para o passo ${j + 1}`, onclick: () => go(j) })));
    title.textContent = titulo; text.textContent = texto;
    tipEl.hidden = !dica; tipEl.textContent = dica || '';
    prev.hidden = i === 0;
    clear(next, i < n - 1 ? [`Ir para o passo ${i + 2}`, h('span.tour-go', { 'aria-hidden': 'true' }, '→')] : [g.temas.length > 1 ? 'Concluir assunto' : 'Concluir', h('span.tour-go', { 'aria-hidden': 'true' }, '✓')]);
    tip.classList.remove('in'); void tip.offsetWidth; tip.classList.add('in');
    // Parte de outra aba (ex.: financeiro): troca a aba antes de mostrar.
    if (i === 0 && t.parte && opts.goPart && opts.current !== t.parte[0] && !t.parte.includes(opts.current)) {
      opts.current = t.parte[0];
      opts.goPart(t.parte[0]);
    }
    // A tela pode estar carregando: espera a função aparecer (até ~3 s no 1º passo); se não aparecer, o balão fica no centro.
    el = resolveTarget(alvo);
    if (!el) place(); // não deixa o quadro parado no passo anterior enquanto espera
    const max = i === 0 ? 20 : 4;
    for (let tries = 0; alvo && !el && tries < max; tries++) {
      await new Promise((r) => setTimeout(r, 150));
      if (my !== token) return;
      el = resolveTarget(alvo);
    }
    if (el) bringIntoView(el);
    place();
    requestAnimationFrame(place);
    if (!touch()) next.focus({ preventScroll: true });
  }

  const onKey = (e) => {
    if (!layer.isConnected || document.querySelector('.overlay')) return;
    if (e.key === 'Escape') { e.preventDefault(); stop(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (i < n - 1) go(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    else if (e.key === 'Tab') { // foco fica dentro do balão
      const f = [...tip.querySelectorAll('button:not([hidden]):not([tabindex="-1"])')];
      if (!f.length) return;
      const idx = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(idx + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  };
  // Deslizar o balão para o lado troca de passo (celular e iPad).
  let x0 = null, y0 = null;
  tip.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  tip.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? Math.min(i + 1, n - 1) : i - 1);
    x0 = null;
  }, { passive: true });
  addEventListener('resize', onMove);
  addEventListener('scroll', onMove, true);
  document.addEventListener('keydown', onKey, true);
  if (touch()) tip.focus({ preventScroll: true });
  go(0);
}
