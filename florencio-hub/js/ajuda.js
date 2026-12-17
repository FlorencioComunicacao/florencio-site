// Ajuda passo a passo: o "?" no canto superior direito abre, para a tela aberta, os assuntos dela
// e cada assunto em passos ("Passo 1 de 4"). Os textos ficam em ajuda-textos.js.
import { h, clear, modal } from './ui.js';
import { GUIAS, COMUM } from './ajuda-textos.js';

const touch = () => matchMedia('(hover: none)').matches;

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
    onclick: () => openGuide(g, opts.current?.()) }, qIcon());
}

// current = parte da tela aberta (ex.: aba do financeiro); o assunto dela aparece primeiro, marcado.
export function openGuide(g, current) {
  let temas = g.temas;
  const here = current ? temas.find((t) => t.parte?.includes(current)) : null;
  if (here) temas = [here, ...temas.filter((t) => t !== here)];
  const root = h('div.help');
  let onKey = null;
  const close = modal(`Como funciona: ${g.titulo}`, () => root, { size: 'help', onClose: () => onKey && document.removeEventListener('keydown', onKey) });

  function list() {
    onKey && document.removeEventListener('keydown', onKey); onKey = null;
    clear(root,
      g.intro ? h('p.help-intro', g.intro) : null,
      h('p.help-hint', `Escolha um assunto. Cada um mostra o passo a passo.`),
      h('div.help-topics', temas.map((t, i) => h('button.help-topic', { type: 'button', onclick: () => steps(i) },
        h('span.help-topic-n', String(i + 1)),
        h('span.help-topic-txt', h('b', t.titulo, t === here ? h('em.help-here', 'Nesta parte') : null), t.resumo ? h('small', t.resumo) : null),
        h('span.help-topic-q', `${t.passos.length} passo${t.passos.length > 1 ? 's' : ''}`)))));
    root.querySelector('.help-topic')?.focus({ preventScroll: true });
  }

  function steps(ti, start = 0) {
    const t = temas[ti];
    const n = t.passos.length;
    let i = start;
    const bar = h('div.help-bar', { role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': n });
    const count = h('p.help-count', { 'aria-live': 'polite' });
    const card = h('div.help-step');
    const prev = h('button.btn.btn-ghost', { type: 'button', onclick: () => go(i - 1) }, 'Anterior');
    const next = h('button.btn.btn-primary', { type: 'button', onclick: () => (i < n - 1 ? go(i + 1) : finish()) });
    const finish = () => (temas.length > 1 ? list() : close());
    function go(k) {
      if (k < 0 || k >= n) return;
      i = k;
      const [titulo, texto, dica] = t.passos[i];
      bar.setAttribute('aria-valuenow', i + 1);
      bar.setAttribute('aria-valuetext', `Passo ${i + 1} de ${n}`);
      clear(bar, t.passos.map((_, j) => h(`button.help-dot${j < i ? '.done' : j === i ? '.on' : ''}`, { type: 'button', tabIndex: -1, 'aria-label': `Ir para o passo ${j + 1}`, onclick: () => go(j) })));
      count.textContent = `Passo ${i + 1} de ${n}`;
      clear(card, h('span.help-num', String(i + 1)), h('div', h('h4', titulo), h('p', texto), dica ? h('p.help-tip', dica) : null));
      card.classList.remove('in'); void card.offsetWidth; card.classList.add('in');
      prev.disabled = i === 0;
      next.textContent = i < n - 1 ? 'Próximo' : temas.length > 1 ? 'Concluir assunto' : 'Concluir';
      if (!touch()) next.focus({ preventScroll: true });
    }
    // Deslizar para o lado no celular e no iPad troca de passo.
    let x0 = null, y0 = null;
    card.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    card.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? i + 1 : i - 1);
      x0 = null;
    }, { passive: true });
    onKey && document.removeEventListener('keydown', onKey);
    onKey = (e) => {
      if (!root.isConnected || e.target.closest?.('input,textarea,select')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    };
    document.addEventListener('keydown', onKey);
    clear(root,
      temas.length > 1 ? h('button.help-back', { type: 'button', onclick: list }, '← Todos os assuntos') : null,
      h('h3.help-title', t.titulo),
      count, bar, card,
      h('div.help-actions', prev, next));
    go(i);
    root.closest('.modal')?.scrollTo?.({ top: 0 });
  }

  if (temas.length === 1) steps(0);
  else if (here) steps(0);
  else list();
}
