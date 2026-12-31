// Radar do mercado (Início, só administradoras): notícias de hoje sobre marketing, redes e tecnologia, com resumo e ideias.
// Chega às 9h e às 14h; a rodada da tarde soma à da manhã e no dia seguinte começa do zero.
import { api } from '../api.js';
import { h, clear, icon, busy, toast } from '../ui.js';
import { remember } from '../state.js';

const SHOW = 4; // notícias antes de "ver mais"
const ago = (iso) => {
  if (!iso) return '';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 60) return min <= 1 ? 'agora' : `há ${min} min`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `há ${hr} h`;
  const d = Math.round(hr / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
};
const safe = (u) => { try { return new URL(u).protocol === 'https:' ? u : null; } catch { return null; } };

export function radarPanel() {
  const box = h('section.card.radar', { 'aria-labelledby': 'radar-t' });
  let cat = '';
  let all = false;
  let collapsed = remember('radar-fechado') === '1';
  const head = (small, tools) => h('div.radar-head',
    h('span.radar-ic', { 'aria-hidden': 'true' }, icon('brilho', 20)),
    h('div.radar-tt', h('h2#radar-t', 'Radar do mercado'), h('small', small)),
    tools ? h('div.radar-tools', tools) : null);

  const render = (data) => {
    const { digest, news, categories, slots, next, pending } = data;
    const counts = news.reduce((m, n) => ((m[n.category] = (m[n.category] || 0) + 1), m), {});
    if (cat && !counts[cat]) cat = '';
    const list = news.filter((n) => !cat || n.category === cat);
    const shown = all ? list : list.slice(0, SHOW);
    const tarde = news.filter((n) => n.slot === '14').length;

    const status = [
      'Hoje',
      slots.includes('9') ? '9h ✓' : null,
      slots.includes('14') ? '14h ✓' : null,
      next ? `próxima às ${next}h` : null,
    ].filter(Boolean).join(' · ');
    const fetchNow = pending || data.local ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: async (e) => {
      await busy(e.currentTarget, async () => {
        try { const r = await api('/mercado/buscar', { method: 'POST' }); await load(); toast(r.waiting ? 'A IA não conseguiu traduzir as notícias agora. O Hub tenta de novo na próxima hora.' : r.news ? `${r.news} notícia(s) nova(s) no radar.` : 'Nenhuma notícia nova nas fontes agora.'); } catch (x) { toast(x.message, 'erro'); }
      });
    } }, icon('refresh', 16), 'Buscar agora') : null;
    const toggle = h('button.icon-btn', { type: 'button', 'aria-expanded': String(!collapsed), 'aria-controls': 'radar-body', 'aria-label': collapsed ? 'Abrir o radar' : 'Recolher o radar',
      onclick: () => { collapsed = !collapsed; remember('radar-fechado', collapsed ? '1' : ''); render(data); } }, icon(collapsed ? 'down' : 'up', 18));

    clear(box,
      head(status, [collapsed ? null : fetchNow, toggle]),
      collapsed ? null : h('div#radar-body.radar-body',
        !news.length ? h('div.radar-empty',
          h('p', slots.length ? 'As fontes não trouxeram novidades desde a última busca.' : 'As notícias de hoje chegam às 9h, e as da tarde às 14h.'),
          h('p.small.muted', 'Novidades da Meta, do Google, de IA e do mercado de marketing, com resumo e ideias para aplicar. A cada dia a lista começa do zero.')) : [
          digest?.panorama ? h('p.radar-pan', digest.panorama) : null,
          digest?.ideas?.length ? h('div.radar-ideas',
            h('h3', 'Ideias para esta semana'),
            h('ol', digest.ideas.map((t) => h('li', t)))) : null,
          h('div.radar-chips', { role: 'group', 'aria-label': 'Filtrar por tipo' },
            h(`button${!cat ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(!cat), onclick: () => { cat = ''; all = false; render(data); } }, `Todas · ${news.length}`),
            Object.entries(categories).filter(([k]) => counts[k]).map(([k, label]) => h(`button${cat === k ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(cat === k), onclick: () => { cat = k; all = false; render(data); } }, `${label} · ${counts[k]}`))),
          tarde && slots.includes('9') ? h('p.small.muted.radar-note', `${tarde} notícia(s) nova(s) na busca das 14h, marcadas abaixo.`) : null,
          h('div.radar-list', shown.map((n) => {
            const link = safe(n.url);
            return h('article.radar-item',
              h('div.radar-meta',
                n.category ? h(`span.radar-cat.rc-${n.category}`, categories[n.category] || n.category) : null,
                n.slot === '14' && slots.includes('9') ? h('span.radar-new', 'nova à tarde') : null,
                h('span', n.source), n.published_at ? h('span', ago(n.published_at)) : null),
              h('h3', link ? h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, n.title, h('span.radar-ext', { 'aria-hidden': 'true' }, ' ↗')) : n.title),
              n.summary ? h('p', n.summary) : null,
              n.why ? h('p.radar-why', h('b', 'Por que importa: '), n.why) : null);
          })),
          list.length > SHOW ? h('button.btn.btn-light.btn-sm.radar-more', { type: 'button', onclick: () => { all = !all; render(data); } }, all ? 'Mostrar menos' : `Ver mais ${list.length - SHOW} notícia(s)`) : null,
          digest && !digest.ai ? h('p.small.muted', 'A IA não resumiu estas notícias agora; aparece o trecho original da fonte.') : null,
          h('p.small.muted.radar-src', 'Fontes públicas: ', data.sources.join(', '), '. Os links abrem o site da fonte, que pode estar em inglês.'),
        ]));
  };

  const load = async () => {
    try { render({ ...(await api('/mercado')), local: ['localhost', '127.0.0.1'].includes(location.hostname) }); } catch { clear(box, head('Não foi possível carregar agora.')); }
  };
  clear(box, head('Carregando…'));
  load();
  return box;
}
