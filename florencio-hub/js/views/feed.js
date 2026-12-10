// Prévia do feed: os posts em grade, como vão aparecer no perfil (mais novo primeiro).
import { api, mediaUrl } from '../api.js';
import { h, clear, icon, href, FORMAT, PILLAR } from '../ui.js';
import { state } from '../state.js';

const CLIENT_LABEL = { pendente: 'Para aprovar', aprovado: 'Aprovado', ajustes: 'Em ajuste', substituida: 'Atualizado' };
const ddmm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : 'sem data');

// items: { id, title, format, thumb, date, label, tone, link, pillar, published }
export function feedGrid(items, { note } = {}) {
  if (!items.length) return h('div.empty', h('p', 'Nenhum post com data de publicação ainda.'));
  return h('div.feed-wrap',
    note ? h('p.small.muted', note) : null,
    h('div.feed-phone',
      h('div.feed-grid', items.map((i) => h(`a.feed-cell${i.published ? '.is-pub' : ''}`, { href: i.link, title: `${i.title} · ${ddmm(i.date)} · ${i.label}` },
        i.thumb ? h('img', { src: i.thumb, alt: '', loading: 'lazy' }) : h('span.feed-ph', icon(['reel', 'video'].includes(i.format) ? 'play' : 'file', 22), h('small', i.title)),
        ['reel', 'video'].includes(i.format) ? h('span.feed-kind', icon('play', 14)) : i.format === 'carrossel' ? h('span.feed-kind', '▣') : null,
        h('span.feed-info', h('b', ddmm(i.date)), h(`span.feed-st.t-${i.tone}`, i.label)))))));
}

const toneFor = (status) => (['publicado', 'programado', 'aprovado'].includes(status) ? 'ok' : ['aguardando', 'pendente'].includes(status) ? 'wait' : status === 'ajustes' ? 'warn' : 'draft');

// Equipe: todos os posts do cliente que têm data, com filtro por perfil.
export async function teamFeed(clientId, { STATUS }) {
  const box = h('div');
  const profiles = (state.boot?.profiles || []).filter((p) => p.client_id === clientId && p.network !== 'tiktok');
  let profile = profiles.length === 1 ? profiles[0].id : '';
  const draw = async () => {
    const { contents } = await api(`/contents?cliente=${clientId}${profile ? '&perfil=' + profile : ''}`);
    const items = contents.filter((c) => c.publish_at && c.format !== 'stories')
      .sort((a, b) => b.publish_at.localeCompare(a.publish_at)).slice(0, 45)
      .map((c) => ({ id: c.id, title: c.title, format: c.format, thumb: c.thumb_id ? mediaUrl(c.thumb_id) : null, date: c.publish_at.slice(0, 10),
        label: STATUS[c.status] || c.status, tone: toneFor(c.status), link: href(`conteudo/${c.id}`), pillar: c.pillar, published: c.status === 'publicado' }));
    clear(box,
      profiles.length > 1 ? h('div.seg.no-print', { style: { marginBottom: '.8rem' } },
        h(`button${!profile ? '.on' : ''}`, { type: 'button', onclick: () => { profile = ''; draw(); } }, 'Todos os perfis'),
        profiles.map((p) => h(`button${profile === p.id ? '.on' : ''}`, { type: 'button', onclick: () => { profile = p.id; draw(); } }, p.name))) : null,
      feedGrid(items, { note: 'Como o perfil vai ficar, do post mais novo para o mais antigo. Stories não entram no feed. Clique num quadro para abrir o post.' }));
  };
  await draw();
  return box;
}

// Cliente: só o que já foi enviado para ele.
export default async function clientFeed(main) {
  const { items } = await api('/client/items');
  const list = items.filter((i) => i.publish_at && i.format !== 'stories')
    .sort((a, b) => b.publish_at.localeCompare(a.publish_at))
    .map((i) => ({ id: i.version_id, title: i.title, format: i.format, thumb: i.thumb_id ? mediaUrl(i.thumb_id) : null, date: i.publish_at.slice(0, 10),
      label: CLIENT_LABEL[i.status] || i.status, tone: toneFor(i.status), link: href(`aprovar/${i.version_id}`) }));
  clear(main,
    h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.appr-head', h('h1', 'Prévia do feed'), h('p.muted', 'Como o seu perfil vai ficar com os próximos posts. Toque num quadro para ver o conteúdo.')),
    feedGrid(list));
}

export const pillarLabel = (k) => PILLAR[k] || '';
