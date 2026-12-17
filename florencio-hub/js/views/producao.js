// Produção: quadro por etapa (no celular, uma etapa por vez). Os cards podem ser arrastados entre as etapas.
import { api, mediaUrl } from '../api.js';
import { h, clear, href, isMobile, profileTag, FORMAT, STATUS, STATUS_ORDER, fmtDateTime, fmtDay, todaySP, toast, confirmDialog } from '../ui.js';
import { loadBoot, remember } from '../state.js';
import { filterBar, qs, newButton, fab } from './common.js';

// Etapas que a equipe muda à mão (o servidor aceita só estas). As outras dependem do cliente ou de ações do post.
const MANUAL = ['ideia', 'producao', 'revisao'];
// De onde dá para arrastar: aprovado, programado e publicado só voltam pelo "Desfazer" do post.
const MOVABLE = [...MANUAL, 'aguardando', 'ajustes'];

export default async function producao(main) {
  await loadBoot();
  const values = { cliente: '', perfil: '', responsavel: '', formato: '', ...(remember('producao') || {}) };
  let tab = remember('producao-tab') || 'producao';
  let showPublished = false;
  const body = h('div');
  let byId = {};

  const openPost = async (id) => (await import('../app.js')).navigate(href(`conteudo/${id}`));

  // Solta o card numa etapa: muda no servidor e só então confirma.
  const moveTo = async (id, to) => {
    const c = byId[id];
    if (!c || c.status === to) return;
    if (to === 'aguardando') {
      if (await confirmDialog('Enviar para aprovação', 'O envio ao cliente é feito dentro do post, depois de conferir arquivos, legenda e data. Abrir o post agora?', 'Abrir o post')) openPost(id);
      return;
    }
    if (to === 'ajustes' || to === 'aprovado') { toast(`"${STATUS[to]}" muda quando o cliente responde no Hub dele.`, 'erro'); return; }
    if (to === 'programado' || to === 'publicado') {
      if (await confirmDialog(STATUS[to], 'A programação e a publicação são feitas dentro do post, depois da aprovação do cliente. Abrir o post agora?', 'Abrir o post')) openPost(id);
      return;
    }
    if (c.status === 'aguardando' && !(await confirmDialog('Cancelar o envio?', `"${c.title}" está com o cliente para aprovar. Movendo para "${STATUS[to]}", o envio é cancelado e o cliente deixa de ver este conteúdo para aprovar.`, `Mover para ${STATUS[to]}`, true))) return;
    const from = c.status;
    c.status = to;
    render(); // mostra já no lugar novo; volta se o servidor recusar
    try {
      await api(`/contents/${id}`, { method: 'PATCH', body: { status: to } });
      toast(`"${c.title}" foi para ${STATUS[to]}.`);
    } catch (x) {
      c.status = from;
      render();
      toast(x.message || 'Não foi possível mudar a etapa.', 'erro');
    }
  };

  const card = (c) => {
    const movable = MOVABLE.includes(c.status);
    const el = h(`a.kcard${movable ? '.kmove' : ''}`, {
      href: href(`conteudo/${c.id}`), draggable: 'false', 'data-id': c.id,
      title: movable ? 'Arraste para outra etapa ou toque para abrir' : null,
    },
    c.thumb_id ? h('div.cv', { style: { backgroundImage: `url("${mediaUrl(c.thumb_id)}")` } }) : null,
    h('b', c.title),
    h('div.meta', h('span', c.client_name), profileTag(c.profile_name, c.profile_color)),
    h('div.meta', { style: { marginTop: '.3rem' } },
      h('span', FORMAT[c.format]),
      c.assignee_name ? h('span', c.assignee_name) : null,
      c.publish_at ? h('span', { style: c.publish_at.slice(0, 10) < todaySP() && c.status !== 'publicado' ? { color: 'var(--danger)' } : null }, '▶ ' + fmtDateTime(c.publish_at)) : null,
      c.due_production && ['ideia', 'producao', 'revisao', 'ajustes'].includes(c.status) ? h('span', { style: c.due_production < todaySP() ? { color: 'var(--danger)', fontWeight: 600 } : null }, (c.due_production < todaySP() ? 'Em risco · prazo ' : 'Prazo ') + fmtDay(c.due_production))
        : c.due_approval && c.status === 'aguardando' ? h('span', { style: c.due_approval < todaySP() ? { color: 'var(--danger)', fontWeight: 600 } : null }, 'Aprovar até ' + fmtDay(c.due_approval)) : null,
      c.is_demo ? h('span.badge.demo-tag', 'Exemplo') : null));
    if (movable) dragCard(el, c);
    return el;
  };

  const render = () => {
    const contents = Object.values(byId);
    const statuses = STATUS_ORDER.filter((s) => s !== 'publicado' || showPublished);
    const by = Object.fromEntries(STATUS_ORDER.map((s) => [s, contents.filter((c) => c.status === s)]));
    if (isMobile()) {
      clear(body,
        h('div.status-tabs', { role: 'tablist' }, statuses.map((s) => h(`button${tab === s ? '.on' : ''}`, {
          type: 'button', role: 'tab', 'aria-selected': String(tab === s), 'data-drop': s,
          onclick: () => { tab = s; remember('producao-tab', s); render(); },
        }, `${STATUS[s]} (${by[s].length})`))),
        by[tab]?.length ? h('div', by[tab].map(card)) : h('div.empty', 'Nada nesta etapa.'),
        by[tab]?.length && MOVABLE.includes(tab) ? h('p.small.muted.kmove-hint', 'Para mudar de etapa, segure o card e arraste até a etapa no topo.') : null);
    } else {
      clear(body, h('div.board', statuses.map((s) => h('div.column', { 'data-drop': s },
        h('h3', h('span', STATUS[s]), h('span.muted', by[s].length)), by[s].map(card)))));
    }
  };

  const load = async () => {
    const { contents } = await api('/contents' + qs(values));
    byId = Object.fromEntries(contents.map((c) => [c.id, c]));
    render();
  };

  // ---- Arrastar: mouse (depois de mexer um pouco) e dedo (segurando ~0,3 s) ----
  let drag = null;
  function dragCard(el, c) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag) return;
      const start = { x: e.clientX, y: e.clientY };
      const touch = e.pointerType !== 'mouse';
      let timer = null;
      const pending = { el, c, id: e.pointerId, x: e.clientX, y: e.clientY };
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
    ghost.className = 'kcard kghost';
    Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.append(ghost);
    p.el.classList.add('kdragging');
    document.body.classList.add('kdrag-on');
    drag = { ...p, ghost, dx: p.x - r.left, dy: p.y - r.top, over: null, raf: 0 };
    addEventListener('pointermove', dragMove);
    addEventListener('pointerup', dragEnd);
    addEventListener('pointercancel', dragEnd);
    addEventListener('touchmove', stopScroll, { passive: false });
    addEventListener('keydown', dragKey);
    dragMove({ clientX: p.x, clientY: p.y });
    autoScroll();
  }
  const stopScroll = (e) => { if (drag) e.preventDefault(); };
  const dragKey = (e) => { if (e.key === 'Escape') dragEnd(null); };

  function dragMove(e) {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx - parseFloat(drag.ghost.style.left)}px, ${e.clientY - drag.dy - parseFloat(drag.ghost.style.top)}px) rotate(2deg)`;
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-drop]');
    const over = target && body.contains(target) ? target : null;
    if (over !== drag.over) {
      drag.over?.classList.remove('kdrop', 'kdrop-no');
      drag.over = over;
      if (over) over.classList.add(MANUAL.includes(over.dataset.drop) || over.dataset.drop === drag.c.status ? 'kdrop' : 'kdrop-no');
    }
  }

  // Perto da borda, rola o quadro (para os lados) e a página (para cima e para baixo).
  function autoScroll() {
    if (!drag) return;
    const board = body.querySelector('.board, .status-tabs');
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

  function dragEnd(e) {
    if (!drag) return;
    const d = drag;
    drag = null;
    cancelAnimationFrame(d.raf);
    removeEventListener('pointermove', dragMove);
    removeEventListener('pointerup', dragEnd);
    removeEventListener('pointercancel', dragEnd);
    removeEventListener('touchmove', stopScroll);
    removeEventListener('keydown', dragKey);
    d.ghost.remove();
    d.el.classList.remove('kdragging');
    d.over?.classList.remove('kdrop', 'kdrop-no');
    document.body.classList.remove('kdrag-on');
    // O soltar não abre o post (o clique que vem depois do arrasto é ignorado).
    const eat = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    d.el.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => d.el.removeEventListener('click', eat, { capture: true }), 400);
    if (e && e.type === 'pointerup' && d.over) moveTo(d.c.id, d.over.dataset.drop);
  }

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Andamento'), h('h1.page-title', 'Produção')),
      h('div.tools',
        h('label.check.small', h('input', { type: 'checkbox', onchange: (e) => { showPublished = e.target.checked; if (showPublished) tab = 'publicado'; load(); } }), 'Mostrar publicados'),
        h('span.hide-mobile', newButton(() => ({ client_id: values.cliente }))))),
    filterBar({ keys: ['cliente', 'perfil', 'responsavel', 'formato'], values, store: 'producao', onChange: load }),
    body,
    fab(() => ({ client_id: values.cliente })));
  await load();
  const onResize = () => render();
  const mq = matchMedia('(max-width: 899px)');
  mq.addEventListener('change', onResize);
  return () => { mq.removeEventListener('change', onResize); dragEnd(null); };
}
