// Arrastar cartões: mouse (depois de mexer um pouco) e dedo (segurando ~0,3 s). Usado na Produção e no Feed.
//   const arrastar = dragger({ ghost, target, mark, scroller, drop });
//   arrastar.enable(el, item) em cada cartão que pode ser arrastado; arrastar.stop() ao sair da tela.
//   target(elementoSobOPonteiro) → onde soltar (ou null); mark(alvo, item) → classe de destaque; drop(item, alvo).
export function dragger({ ghost: ghostClass, target: findTarget, mark, scroller, drop }) {
  let drag = null;
  const MARKS = ['kdrop', 'kdrop-no'];

  function enable(el, item) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag) return;
      const start = { x: e.clientX, y: e.clientY };
      const touch = e.pointerType !== 'mouse';
      let timer = null;
      const pending = { el, item, x: e.clientX, y: e.clientY };
      const cancel = () => { clearTimeout(timer); el.classList.remove('kpress'); off(); };
      const onMove = (ev) => {
        pending.x = ev.clientX; pending.y = ev.clientY;
        const dist = Math.hypot(ev.clientX - start.x, ev.clientY - start.y);
        if (touch) { if (dist > 10) cancel(); } // mexeu antes de segurar: é rolagem
        else if (dist > 6) { off(); begin(pending); }
      };
      const off = () => { removeEventListener('pointermove', onMove); removeEventListener('pointerup', cancel); removeEventListener('pointercancel', cancel); };
      addEventListener('pointermove', onMove);
      addEventListener('pointerup', cancel);
      addEventListener('pointercancel', cancel);
      if (touch) {
        el.classList.add('kpress');
        timer = setTimeout(() => { off(); el.classList.remove('kpress'); navigator.vibrate?.(15); begin(pending); }, 320);
      }
    });
    el.addEventListener('contextmenu', (e) => { if (drag || el.classList.contains('kpress')) e.preventDefault(); });
  }

  function begin(p) {
    const r = p.el.getBoundingClientRect();
    const ghost = p.el.cloneNode(true);
    ghost.className = `${ghostClass} kghost`;
    Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    p.el.classList.add('kdragging');
    document.body.classList.add('kdrag-on');
    drag = { ...p, ghost, dx: p.x - r.left, dy: p.y - r.top, over: null, raf: 0 };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    addEventListener('touchmove', stopScroll, { passive: false });
    addEventListener('keydown', onKey);
    move({ clientX: p.x, clientY: p.y });
    autoScroll();
  }
  const stopScroll = (e) => { if (drag) e.preventDefault(); };
  const onKey = (e) => { if (e.key === 'Escape') end(null); };

  function move(e) {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx - parseFloat(drag.ghost.style.left)}px, ${e.clientY - drag.dy - parseFloat(drag.ghost.style.top)}px) rotate(2deg)`;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const over = (under && findTarget(under)) || null;
    if (over !== drag.over) {
      drag.over?.classList.remove(...MARKS);
      drag.over = over;
      const cls = over && mark(over, drag.item);
      if (cls) over.classList.add(cls);
    }
  }

  // Perto da borda, rola o quadro (para os lados, quando a tela tem um) e a página (para cima e para baixo).
  function autoScroll() {
    if (!drag) return;
    const board = scroller?.();
    if (board) {
      const b = board.getBoundingClientRect();
      const edge = 60;
      if (drag.y > b.top - 40 && drag.y < b.bottom + 40) {
        if (drag.x > b.right - edge) board.scrollLeft += 14;
        else if (drag.x < b.left + edge) board.scrollLeft -= 14;
      }
    }
    if (drag.y < 90) scrollBy(0, -12);
    else if (drag.y > innerHeight - 70) scrollBy(0, 12);
    drag.raf = requestAnimationFrame(autoScroll);
  }

  function end(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    removeEventListener('touchmove', stopScroll);
    removeEventListener('keydown', onKey);
    d.ghost.remove();
    d.el.classList.remove('kdragging');
    d.over?.classList.remove(...MARKS);
    document.body.classList.remove('kdrag-on');
    // O soltar não abre o post (o clique que vem depois do arrasto é ignorado).
    const eat = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    d.el.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => d.el.removeEventListener('click', eat, { capture: true }), 400);
    if (e && e.type === 'pointerup' && d.over?.isConnected) drop(d.item, d.over);
  }

  return { enable, stop: () => end(null) };
}
