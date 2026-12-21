// Prévia do feed: os posts em grade, como vão aparecer no perfil (mais novo primeiro).
import { api, mediaUrl } from '../api.js';
import { h, clear, icon, href, toast, confirmDialog, fmtDateTime, FORMAT, PILLAR } from '../ui.js';
import { dragger } from '../arrastar.js';
import { state } from '../state.js';

const CLIENT_LABEL = { pendente: 'Para aprovar', aprovado: 'Aprovado', ajustes: 'Em ajuste', substituida: 'Atualizado' };
const ddmm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : 'sem data');

// items: { id, title, format, thumb, date, label, tone, link, pillar, published }
export function feedGrid(items, { note } = {}) {
  if (!items.length) return h('div.empty', h('p', 'Nenhum post com data de publicação ainda.'));
  return h('div.feed-wrap',
    note ? h('p.small.muted', note) : null,
    h('div.feed-phone',
      h('div.feed-grid', items.map(cell))));
}

function cell(i) {
  const el = h(`a.feed-cell${i.published ? '.is-pub' : ''}${i.plan ? '.is-plan' : ''}${i.drag ? '.kmove' : ''}`, { href: i.link, title: `${i.title} · ${ddmm(i.date)} · ${i.label}`, ...(i.drag ? { draggable: 'false', 'data-id': i.id } : {}), ...(i.external ? { target: '_blank', rel: 'noopener' } : {}) },
    i.thumb ? h('img', { src: i.thumb, alt: '', loading: 'lazy', draggable: 'false', referrerpolicy: 'no-referrer' }) : h('span.feed-ph', icon(['reel', 'video'].includes(i.format) ? 'play' : 'file', 22), h('small', i.title)),
    ['reel', 'video'].includes(i.format) ? h('span.feed-kind', icon('play', 14)) : i.format === 'carrossel' ? h('span.feed-kind', '▣') : null,
    h('span.feed-info', h('b', ddmm(i.date)), h(`span.feed-st.t-${i.tone}`, i.label)));
  i.drag?.(el);
  return el;
}

const toneFor = (status) => (['publicado', 'programado', 'aprovado'].includes(status) ? 'ok' : ['aguardando', 'pendente'].includes(status) ? 'wait' : status === 'ajustes' ? 'warn' : 'draft');

// Cabeçalho de perfil (como no Instagram) e posts reais já publicados.
const fmtN = (n) => (n === null || n === undefined ? '—' : n >= 10000 ? (n / 1000).toFixed(1).replace('.', ',') + ' mil' : n.toLocaleString('pt-BR'));
function profileHead(acc) {
  return h('div.feed-profile',
    acc.picture_url ? h('img', { src: acc.picture_url, alt: '', referrerpolicy: 'no-referrer' }) : h('span.feed-av', icon('usuarios', 22)),
    h('div', h('b', '@' + acc.username), acc.name ? h('span.small.muted', acc.name) : null,
      h('div.feed-counts', h('span', h('b', fmtN(acc.media_count)), ' posts'), h('span', h('b', fmtN(acc.followers_count)), ' seguidores'), h('span', h('b', fmtN(acc.follows_count)), ' seguindo'))));
}
const liveItems = (media) => media.map((m) => ({ id: m.id, title: m.caption || 'Post', format: m.type, thumb: m.thumb || null, date: m.date,
  label: m.views !== null && m.views !== undefined ? `▶ ${fmtN(m.views)}` : `♥ ${fmtN(m.likes)}`, tone: 'live', link: m.permalink, published: true, external: true }));

// Junta o que está planejado (ainda não publicado) com os posts reais do perfil.
function mergedFeed(planned, live, note) {
  if (!live) return feedGrid(planned, { note });
  const items = [...planned.map((i) => ({ ...i, plan: true })), ...liveItems(live.media)];
  return h('div.feed-wrap',
    h('p.small.muted', note),
    h('div.feed-legend', h('span', h('i', { style: { background: '#9A6A12' } }), 'Planejado (ainda não publicado)'), h('span', h('i', { style: { background: '#041314' } }), 'Já está no perfil')),
    h('div.feed-phone', profileHead(live.account),
      items.length ? h('div.feed-grid', items.map(cell)) : h('p.small.muted', { style: { padding: '1rem' } }, 'Nenhum post ainda.')));
}

// Equipe: posts planejados do cliente com filtro por perfil + o perfil real do Instagram, quando conectado.
export async function teamFeed(clientId, { STATUS }) {
  const box = h('div');
  const profiles = (state.boot?.profiles || []).filter((p) => p.client_id === clientId && p.network !== 'tiktok');
  // O perfil escolhido fica no histórico: ao voltar de um post, o feed reabre com o mesmo filtro.
  const kept = history.state?.perfil;
  let profile = profiles.length === 1 ? profiles[0].id : profiles.some((p) => p.id === kept) ? kept : '';
  const pick = (id) => { profile = id; history.replaceState({ ...history.state, perfil: id }, ''); draw(); };
  let live = null;
  try { const r = await api(`/clients/${clientId}/instagram/feed`); if (r.connected) live = r; } catch { /* sem Instagram */ }
  let byId = {};
  // Trocar de lugar = trocar as datas de publicação dos dois posts (a ordem do feed vem da data).
  const swap = async (a, b) => {
    if (a.publish_at === b.publish_at) { toast('Os dois posts estão com a mesma data e hora. Mude a data dentro de um deles.', 'erro'); return; }
    const sent = [a, b].filter((c) => ['aguardando', 'aprovado'].includes(c.status));
    if (sent.length && !(await confirmDialog('Trocar as datas?', `${sent.map((c) => `"${c.title}" ${c.status === 'aprovado' ? 'já foi aprovado pelo cliente' : 'está com o cliente para aprovar'}`).join(' e ')}. A etapa não muda, mas o cliente continua vendo no Hub dele a data antiga. Avise o cliente sobre a troca.`, 'Trocar as datas'))) return;
    try {
      await api(`/contents/${a.id}/trocar-data`, { method: 'POST', body: { com: b.id, data: a.publish_at, data_com: b.publish_at } });
      toast(`Datas trocadas: "${a.title}" em ${fmtDateTime(b.publish_at)} e "${b.title}" em ${fmtDateTime(a.publish_at)}.`);
    } catch (x) { toast(x.message || 'Não foi possível trocar as datas.', 'erro'); }
    await draw();
  };
  const arrastar = dragger({
    ghost: 'feed-cell',
    target: (el) => { const t = el.closest('.feed-cell.kmove'); return t && box.contains(t) ? t : null; },
    mark: (t, c) => (t.dataset.id === c.id ? '' : 'kdrop'),
    drop: (c, t) => { const other = byId[t.dataset.id]; if (other && other.id !== c.id) swap(c, other); },
  });
  const draw = async () => {
    const { contents } = await api(`/contents?cliente=${clientId}${profile ? '&perfil=' + profile : ''}`);
    byId = Object.fromEntries(contents.map((c) => [c.id, c]));
    const items = contents.filter((c) => c.publish_at && c.format !== 'stories' && !(live && c.status === 'publicado'))
      .sort((a, b) => b.publish_at.localeCompare(a.publish_at)).slice(0, 45)
      .map((c) => ({ id: c.id, title: c.title, format: c.format, thumb: c.thumb_id ? mediaUrl(c.thumb_id) : null, date: c.publish_at.slice(0, 10),
        label: STATUS[c.status] || c.status, tone: toneFor(c.status), link: href(`conteudo/${c.id}`), pillar: c.pillar, published: c.status === 'publicado',
        // Programado e publicado ficam presos: a data deles já vale na fila ou no perfil.
        drag: ['programado', 'publicado'].includes(c.status) ? null : (el) => arrastar.enable(el, c) }));
    clear(box,
      profiles.length > 1 ? h('div.seg.no-print', { style: { marginBottom: '.8rem' } },
        h(`button${!profile ? '.on' : ''}`, { type: 'button', onclick: () => pick('') }, 'Todos os perfis'),
        profiles.map((p) => h(`button${profile === p.id ? '.on' : ''}`, { type: 'button', onclick: () => pick(p.id) }, p.name))) : null,
      items.filter((i) => i.drag).length > 1 ? h('p.small.feed-hint.no-print', h('b', 'Mudar a ordem: '), 'arraste um post para cima de outro (no celular, segure e arraste) e os dois trocam de data. Programados e publicados não se movem.') : null,
      mergedFeed(items, live, live
        ? 'Como o perfil vai ficar: no topo, os próximos posts planejados; abaixo, os posts que já estão no Instagram (com as visualizações). Clique para abrir.'
        : 'Como o perfil vai ficar, do post mais novo para o mais antigo. Stories não entram no feed. Conecte o Instagram (aba Resultados) para ver também os posts que já estão no perfil.'));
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
  let live = null;
  try { const r = await api('/client/instagram/feed'); if (r.connected) live = r; } catch { /* sem Instagram */ }
  clear(main,
    h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.appr-head', h('h1', 'Prévia do feed'), h('p.muted', 'Como o seu perfil vai ficar com os próximos posts. Toque num quadro para ver o conteúdo.')),
    mergedFeed(live ? list.filter((i) => !['publicado'].includes(i.status)) : list, live, 'No topo, os próximos posts; abaixo, o que já está no seu Instagram.'));
}

export const pillarLabel = (k) => PILLAR[k] || '';
