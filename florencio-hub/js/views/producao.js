// Produção: quadro por etapa (no celular, uma etapa por vez).
import { api, mediaUrl } from '../api.js';
import { h, clear, href, isMobile, profileTag, FORMAT, STATUS, STATUS_ORDER, fmtDateTime, fmtDay, todaySP } from '../ui.js';
import { loadBoot, remember } from '../state.js';
import { filterBar, qs, newButton, fab } from './common.js';

export default async function producao(main) {
  await loadBoot();
  const values = { cliente: '', perfil: '', responsavel: '', formato: '', ...(remember('producao') || {}) };
  let tab = remember('producao-tab') || 'producao';
  let showPublished = false;
  const body = h('div');

  const load = async () => {
    const { contents } = await api('/contents' + qs(values));
    const statuses = STATUS_ORDER.filter((s) => s !== 'publicado' || showPublished);
    const by = Object.fromEntries(STATUS_ORDER.map((s) => [s, contents.filter((c) => c.status === s)]));
    const card = (c) => h('a.kcard', { href: href(`conteudo/${c.id}`) },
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

    if (isMobile()) {
      clear(body,
        h('div.status-tabs', { role: 'tablist' }, statuses.map((s) => h(`button${tab === s ? '.on' : ''}`, {
          type: 'button', role: 'tab', 'aria-selected': String(tab === s),
          onclick: () => { tab = s; remember('producao-tab', s); load(); },
        }, `${STATUS[s]} (${by[s].length})`))),
        by[tab]?.length ? h('div', by[tab].map(card)) : h('div.empty', 'Nada nesta etapa.'));
    } else {
      clear(body, h('div.board', statuses.map((s) => h('div.column', h('h3', h('span', STATUS[s]), h('span.muted', by[s].length)), by[s].map(card)))));
    }
  };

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
  const onResize = () => load();
  const mq = matchMedia('(max-width: 899px)');
  mq.addEventListener('change', onResize);
  return () => mq.removeEventListener('change', onResize);
}
