// Abertura do Hub: as pétalas chegam, formam a flor e ela gira enquanto o Hub carrega.
// Passar o dedo (ou o mouse) faz a flor girar junto. O desenho e o movimento inicial ficam no index.html e no hub.css.
// Script comum (não é módulo) para responder ao toque antes de o resto carregar.
(() => {
  const el = document.getElementById('abertura');
  if (!el) return;
  const hand = el.querySelector('.ab-mao');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const start = performance.now();
  const MIN = calm ? 0 : 1300; // tempo para a flor se formar
  const MAX = 8000; // nunca prende a pessoa: depois disso o Hub aparece, mesmo com a internet lenta
  let angle = 0, speed = 0, last = null, frame = 0, ready = false, gone = false;

  const turn = (deg) => { angle += deg; hand.setAttribute('transform', `rotate(${angle.toFixed(2)})`); };
  const glide = () => { // solta o dedo: continua girando e vai parando
    frame = 0;
    if (last || gone || Math.abs(speed) < .05) return;
    turn(speed); speed *= .95;
    frame = requestAnimationFrame(glide);
  };
  el.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; speed = 0; try { el.setPointerCapture(e.pointerId); } catch { /* */ } });
  el.addEventListener('pointermove', (e) => {
    if (!last || gone) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1], dist = Math.hypot(dx, dy);
    if (!dist) return;
    const rx = last[0] - innerWidth / 2, ry = last[1] - innerHeight / 2, r = Math.hypot(rx, ry);
    const cross = rx * dy - ry * dx;
    let deg = cross / Math.max(r * r, 4900) * 57.3; // acompanha o dedo em volta do centro
    if (Math.abs(cross) < r * dist * .35 || r < 20) deg = dist * .4 * (Math.sign(speed) || 1); // passou reto pelo meio: gira mesmo assim
    last = [e.clientX, e.clientY];
    speed = Math.max(-14, Math.min(14, deg));
    turn(deg);
  });
  const release = () => {
    if (!last) return;
    last = null;
    if (!frame) frame = requestAnimationFrame(glide);
    if (ready) setTimeout(close, 450);
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);

  function close() {
    if (gone || last) return; // enquanto a pessoa gira a flor, espera ela soltar
    gone = true;
    el.classList.add('is-done');
    setTimeout(() => el.remove(), calm ? 0 : 600);
  }
  const finish = () => { ready = true; setTimeout(close, Math.max(0, MIN - (performance.now() - start))); };
  window.fhAberturaFim = finish; // o app.js chama quando a primeira tela está pronta
  setTimeout(finish, MAX);
})();
