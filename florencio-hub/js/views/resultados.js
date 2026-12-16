// Resultados do Instagram: números reais (visualizações, alcance, interações, seguidores), gráfico e melhores posts.
import { api, ApiError } from '../api.js';
import { h, clear, icon, href, busy, toast, copyText, confirmDialog, fmtStamp, todaySP, addDays, PILLAR } from '../ui.js';
import { da, art } from '../agencia.js';

const fmt = (n) => (n === null || n === undefined ? '—' : n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.', ',') + ' mil' : n.toLocaleString('pt-BR'));
const ddmm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const TYPE = { reel: 'Reels', carrossel: 'Carrossel', post: 'Post', video: 'Vídeo', story: 'Story' };

const WEEKDAY = { 0: 'Domingo', 1: 'Segunda', 2: 'Terça', 3: 'Quarta', 4: 'Quinta', 5: 'Sexta', 6: 'Sábado' };
const SLOT = { manha: 'Manhã (até 12h)', tarde: 'Tarde (12h–18h)', noite: 'Noite (após 18h)' };
const pctTxt = (v) => (v === null || v === undefined ? null : v.toLocaleString('pt-BR') + '%');

// Taxa com faixa de referência: [bom, ótimo]
function rateKpi(label, v, prev, hint, [good, great]) {
  const level = v === null || v === undefined ? null : v >= great ? ['ótimo', 'ok'] : v >= good ? ['bom', 'ok'] : ['abaixo do ideal', 'warn'];
  return h('div.ac-card.rs-kpi', h('span.ac-card-t', label), h('b', pctTxt(v) ?? '—'),
    h('span.small.muted', level ? h(`span.rs-level.${level[1]}`, level[0]) : '', prev !== null && prev !== undefined && v !== null && v !== undefined ? ` · antes ${pctTxt(prev)}` : ''),
    h('span.small.muted', `${hint} · referência: bom a partir de ${good.toLocaleString('pt-BR')}%`));
}

// Tabela de desempenho por grupo (formato, dia, horário), ordenada pela média de visualizações.
function breakdown(title, map, label, compact = false) {
  const rows = Object.entries(map || {}).sort((a, b) => (b[1].avg_views || 0) - (a[1].avg_views || 0));
  if (!rows.length) return h('div.card', h('h3', title), h('p.small.muted', 'Sem posts no período.'));
  const max = Math.max(...rows.map((r) => r[1].avg_views || 0)) || 1;
  return h('div.card', h('h3', title, h('span.small.muted', 'média por post')),
    h('div.sbars.rs-break', rows.map(([k, b], i) => h('div.sbar', h('span.sbar-l', label(k), i === 0 && rows.length > 1 ? h('span.tag', 'melhor') : null),
      h('span.sbar-t', h('i', { style: { width: Math.round(((b.avg_views || 0) / max) * 100) + '%' } })),
      h('b', `${fmt(b.avg_views)} views`),
      h('small.muted.rs-det', compact ? `${b.posts} post${b.posts > 1 ? 's' : ''} · alcance ${fmt(b.avg_reach)}` : `alcance ${fmt(b.avg_reach)} · ${fmt(b.avg_interactions)} interações · engajamento ${pctTxt(b.engagement) ?? '—'} · ${b.posts} post${b.posts > 1 ? 's' : ''}`)))));
}

function delta(cur, prev) {
  if (cur === null || cur === undefined || !prev) return null;
  const p = Math.round(((cur - prev) / prev) * 100);
  return h(`span.rs-delta${p >= 0 ? '.up' : '.down'}`, `${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%`);
}

// Gráfico diário: desenhado na largura real do cartão (o texto não cresce nem encolhe com a tela),
// com escala de valores, datas ao longo do eixo e o valor exato de cada dia ao passar o mouse ou o dedo.
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const dow = (d) => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];
function niceMax(max) {
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || raw;
  return { step: Math.max(1, step), top: Math.max(1, step) * Math.ceil(max / Math.max(1, step) || 1) };
}
function chart(daily, key, label, { unit = '', big = false, total = false } = {}) {
  const pts = daily.filter((d) => d[key] !== null && d[key] !== undefined);
  if (pts.length < 2) return h('p.small.muted', 'O gráfico aparece depois de alguns dias de leitura.');
  const vals = pts.map((d) => d[key]);
  const max = Math.max(...vals), sum = vals.reduce((a, b) => a + b, 0), best = pts[vals.indexOf(max)];
  const avg = sum / pts.length;
  const half = Math.floor(pts.length / 2);
  const avgA = vals.slice(0, half).reduce((a, b) => a + b, 0) / (half || 1), avgB = vals.slice(half).reduce((a, b) => a + b, 0) / (pts.length - half || 1);
  const trend = avgA ? Math.round(((avgB - avgA) / avgA) * 100) : null;
  const fact = (t, v, extra) => h('span.rs-fact', h('small', t), h('b', v), extra || null);
  const facts = h('div.rs-facts',
    total ? fact('No período', fmt(sum)) : null,
    fact('Média por dia', fmt(Math.round(avg))),
    fact('Melhor dia', fmt(max), h('small', `${dow(best.date)}, ${ddmm(best.date)}`)),
    trend !== null ? fact('2ª metade x 1ª', h(`span.rs-delta${trend >= 0 ? '.up' : '.down'}`, `${trend >= 0 ? '▲' : '▼'} ${Math.abs(trend)}%`)) : null);

  const H = big ? 240 : 170, L = 44, R = 14, T = 14, B = 26;
  const { step, top } = niceMax(max);
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const tip = h('div.rs-tip', { hidden: true });
  const box = h('div.rs-cbox', { style: { height: H + 'px' }, role: 'img', 'aria-label': `${label} por dia: média ${fmt(Math.round(avg))}, melhor dia ${ddmm(best.date)} com ${fmt(max)}` });
  let geo = null, drawn = 0, cur = null;
  const draw = (W) => {
    const pw = W - L - R, ph = H - T - B;
    const x = (i) => L + (i * pw) / (pts.length - 1);
    const y = (v) => T + ph - (v / top) * ph;
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'rs-chart', 'aria-hidden': 'true' });
    const grad = el('linearGradient', { id: 'rsg-' + key, x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.append(el('stop', { offset: '0', 'stop-color': '#0F3D3E', 'stop-opacity': '.22' }), el('stop', { offset: '1', 'stop-color': '#0F3D3E', 'stop-opacity': '0' }));
    const defs = el('defs', {}); defs.append(grad); svg.append(defs);
    // Escala de valores
    for (let v = 0; v <= top + 1e-9; v += step) {
      svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v ? 'rs-gl' : 'rs-gl base' }),
        el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'rs-axis' }, fmt(Math.round(v))));
    }
    // Média do período
    svg.append(el('line', { x1: L, x2: W - R, y1: y(avg), y2: y(avg), class: 'rs-avg' }),
      el('text', { x: W - R, y: y(avg) - 5, 'text-anchor': 'end', class: 'rs-axis rs-avg-t' }, `média ${fmt(Math.round(avg))}`));
    // Datas: uma a cada tantos dias, sem encavalar
    const gap = pw / (pts.length - 1), every = Math.max(1, Math.ceil(52 / gap));
    for (let i = pts.length - 1; i >= 0; i -= every) {
      svg.append(el('line', { x1: x(i), x2: x(i), y1: T + ph, y2: T + ph + 4, class: 'rs-gl base' }),
        el('text', { x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle', class: 'rs-axis' }, ddmm(pts[i].date)));
    }
    const line = pts.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
    svg.append(el('path', { d: `${line} L${x(pts.length - 1).toFixed(1)},${T + ph} L${x(0).toFixed(1)},${T + ph} Z`, fill: `url(#rsg-${key})` }),
      el('path', { d: line, fill: 'none', stroke: '#0F3D3E', 'stroke-width': big ? 2.4 : 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: drawn ? '' : 'rs-line' }));
    const r = gap >= 14 ? 3 : 0; // com muitos dias juntos, só a linha
    pts.forEach((d, i) => { if (r || d === best) svg.append(el('circle', { cx: x(i), cy: y(d[key]), r: d === best ? 4.5 : r, class: d === best ? 'rs-dot best' : 'rs-dot' })); });
    const bi = pts.indexOf(best);
    svg.append(el('text', { x: Math.min(Math.max(x(bi), L + 24), W - R - 24), y: Math.max(y(max) - 9, 11), 'text-anchor': 'middle', class: 'rs-axis rs-best' }, fmt(max)));
    const guide = el('line', { x1: 0, x2: 0, y1: T, y2: T + ph, class: 'rs-guide', visibility: 'hidden' });
    const dot = el('circle', { r: 5, class: 'rs-dot on', visibility: 'hidden' });
    svg.append(guide, dot);
    geo = { x, y, gap, guide, dot, W };
    clear(box, svg, tip);
    drawn++;
    if (cur !== null) show(cur);
  };
  const show = (i) => {
    cur = i;
    const d = pts[i], px = geo.x(i), py = geo.y(d[key]);
    for (const [k, v] of [['x1', px], ['x2', px]]) geo.guide.setAttribute(k, v);
    geo.guide.setAttribute('visibility', 'visible');
    geo.dot.setAttribute('cx', px); geo.dot.setAttribute('cy', py); geo.dot.setAttribute('visibility', 'visible');
    const prev = i ? pts[i - 1][key] : null;
    const diff = prev === null ? '' : d[key] === prev ? 'igual ao dia anterior' : `${d[key] > prev ? '+' : '−'}${fmt(Math.abs(d[key] - prev))} que o dia anterior`;
    clear(tip, h('small', `${dow(d.date)}, ${ddmm(d.date)}`), h('b', `${fmt(d[key])}${unit ? ' ' + unit : ''}`), diff ? h('small', diff) : null);
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(px - tw / 2, 0), geo.W - tw) + 'px';
    tip.style.top = Math.max(py - tip.offsetHeight - 12, 0) + 'px';
  };
  const hide = () => { cur = null; tip.hidden = true; geo?.guide.setAttribute('visibility', 'hidden'); geo?.dot.setAttribute('visibility', 'hidden'); };
  const at = (e) => {
    if (!geo) return;
    const rx = e.clientX - box.getBoundingClientRect().left;
    show(Math.min(pts.length - 1, Math.max(0, Math.round((rx - L) / geo.gap))));
  };
  box.addEventListener('pointermove', at);
  box.addEventListener('pointerdown', at);
  box.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  new ResizeObserver(() => { const w = Math.round(box.clientWidth); if (w && (!geo || geo.W !== w)) draw(w); }).observe(box);
  return h('div.rs-cw', facts, box);
}

function postCard(p, team) {
  const link = team && p.content_id ? href(`conteudo/${p.content_id}`) : p.permalink;
  return h('a.rs-post', { href: link, target: team && p.content_id ? null : '_blank', rel: 'noopener' },
    h('span.rs-thumb', p.thumb ? h('img', { src: p.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : icon(['reel', 'video'].includes(p.type) ? 'play' : 'file', 22), h('span.rs-type', TYPE[p.type] || p.type)),
    h('span.rs-pbody',
      h('b', p.content_title || p.caption || 'Sem legenda'),
      h('span.small.muted', `${ddmm(p.date)}${p.pillar ? ' · ' + (PILLAR[p.pillar] || p.pillar) : ''}`),
      h('span.rs-nums',
        h('span', { title: 'Visualizações' }, icon('play', 13), fmt(p.views)),
        h('span', { title: 'Alcance' }, '◎ ', fmt(p.reach)),
        h('span', { title: 'Curtidas' }, '♥ ', fmt(p.likes)),
        h('span', { title: 'Salvamentos' }, '⚑ ', fmt(p.saved)),
        h('span', { title: 'Compartilhamentos' }, '↗ ', fmt(p.shares)))));
}

// Painel de resultados. team: mostra conectar/atualizar/desconectar.
export async function resultsPanel(clientId, { team = true } = {}) {
  const box = h('div.rs');
  let range = 30;
  const draw = async () => {
    clear(box, h('p.muted', 'Carregando resultados…'));
    const to = todaySP(); const from = addDays(to, -(range - 1));
    let d;
    try { d = await api(team ? `/clients/${clientId}/instagram/results?de=${from}&ate=${to}` : `/client/instagram?de=${from}&ate=${to}`); }
    catch (x) { clear(box, h('p.muted', x.message)); return; }
    if (!d.connected) { clear(box, team ? await connectBox(clientId, draw) : h('div.empty', h('p', 'Os resultados do Instagram aparecem aqui quando a conta estiver conectada.'))); return; }
    const t = d.totals, p = d.previous, a = d.account;
    const kpi = (label, v, prev, hint) => h('div.ac-card.rs-kpi', h('span.ac-card-t', label), h('b', fmt(v)), h('span.small.muted', delta(v, prev) || '', prev ? ` vs. ${fmt(prev)} antes` : (hint || '')));
    const pillars = Object.entries(d.by_pillar);
    clear(box,
      h('div.rs-head',
        h('div.rs-acc', a.picture_url ? h('img', { src: a.picture_url, alt: '', referrerpolicy: 'no-referrer' }) : h('span.rs-avatar', icon('usuarios', 18)),
          h('div', h('b', '@' + a.username), h('span.small.muted', `${fmt(a.followers_count)} seguidores · atualizado ${a.last_sync_at ? fmtStamp(a.last_sync_at) : 'agora há pouco'}${d.mock ? ' · dados simulados' : ''}`))),
        h('div.rs-tools',
          h('div.seg', [7, 30, 90].map((n) => h(`button${range === n ? '.on' : ''}`, { type: 'button', onclick: () => { range = n; draw(); } }, `${n} dias`))),
          team ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
            try { await api(`/clients/${clientId}/instagram/sync`, { method: 'POST' }); toast('Números atualizados.'); draw(); } catch (x) { toast(x.message, 'erro'); }
          }) }, icon('refresh', 16), 'Atualizar agora') : null)),
      team && a.last_error ? h('div.notice.notice-warn', icon('alert'), h('span', h('b', 'Última atualização falhou: '), a.last_error, ' ', h('button.link-btn', { type: 'button', onclick: async () => clear(box, await connectBox(clientId, draw, true)) }, 'Conectar de novo'))) : null,
      h('h3.rs-sec', 'Perfil'),
      h('div.ac-stats',
        kpi('Contas alcançadas', t.profile_reach, p.profile_reach, 'pessoas únicas que viram o perfil'),
        kpi('Visualizações totais', t.account_views, p.account_views, 'posts, reels e stories'),
        kpi('Novos seguidores', t.new_followers, p.new_followers, t.new_followers === null ? 'aparece após alguns dias' : 'no período'),
        kpi('Visitas ao perfil', t.profile_views, p.profile_views),
        kpi('Contas engajadas', t.accounts_engaged, p.accounts_engaged, 'pessoas que interagiram'),
        kpi('Cliques no link da bio', t.link_clicks, p.link_clicks),
        kpi('Visita → seguidor', pctTxt(t.follow_conversion), null, 'das visitas viraram seguidores'),
        kpi('Visita → clique no link', pctTxt(t.link_conversion), null, 'das visitas clicaram no link')),
      h('h3.rs-sec', 'Posts e reels'),
      h('div.ac-stats',
        kpi('Visualizações dos posts', t.views, p.views),
        kpi('Alcance dos posts', t.reach, p.reach),
        kpi('Interações', t.interactions, p.interactions, 'curtidas, comentários, salvos e compartilhamentos'),
        kpi('Posts publicados', t.posts, p.posts, `${t.stories} stories · ${t.per_week ?? '—'} posts/semana`),
        kpi('Média de views por post', t.avg_views, p.avg_views),
        kpi('Alcance médio por post', t.avg_reach, p.avg_reach, t.reach_followers !== null ? `${pctTxt(t.reach_followers)} dos seguidores` : ''),
        kpi('Interações por post', t.avg_interactions, p.avg_interactions),
        kpi('Stories: visualizações', t.story_views, p.story_views, `${t.stories} stories`)),
      h('h3.rs-sec', 'Taxas (o que o mercado acompanha)'),
      h('div.ac-stats',
        rateKpi('Engajamento sobre alcance', t.engagement, p.engagement, 'interações ÷ alcance', [3, 6]),
        rateKpi('Engajamento sobre seguidores', t.engagement_followers, p.engagement_followers, 'interações por post ÷ seguidores', [1, 3]),
        rateKpi('Taxa de salvamento', t.save_rate, p.save_rate, 'salvos ÷ alcance: conteúdo útil', [0.5, 1.5]),
        rateKpi('Taxa de compartilhamento', t.share_rate, p.share_rate, 'compart. ÷ alcance: viralização', [0.5, 1.5]),
        rateKpi('Taxa de comentários', t.comment_rate, p.comment_rate, 'comentários ÷ alcance: conversa', [0.3, 1]),
        rateKpi('Alcance sobre seguidores', t.reach_followers, p.reach_followers, 'alcance médio por post ÷ seguidores', [20, 40])),
      h('div.card', h('h3', 'Alcance do perfil por dia', h('span.small.muted', `${ddmm(d.period.from)} a ${ddmm(d.period.to)}`)), chart(d.daily, 'reach', 'Alcance', { unit: 'contas alcançadas', big: true })),
      h('div.two-col',
        h('div.card', h('h3', 'Visitas ao perfil por dia'), chart(d.daily, 'profile_views', 'Visitas', { unit: 'visitas', total: true })),
        h('div.card', h('h3', 'Novos seguidores por dia'), chart(d.daily, 'new_followers', 'Novos seguidores', { unit: 'novos seguidores', total: true }))),
      breakdown('Desempenho por formato', d.by_format, (k) => TYPE[k] || k),
      h('div.two-col',
        breakdown('Melhor dia da semana', d.by_weekday, (k) => WEEKDAY[k], true),
        breakdown('Melhor horário', d.by_slot, (k) => SLOT[k], true)),
      h('div.card', h('h3', 'Melhores posts do período', h('span.small.muted', 'por visualizações')),
        d.top.length ? h('div.rs-grid', d.top.map((x) => postCard(x, team))) : h('p.small.muted', 'Nenhum post publicado no período.')),
      d.bottom && d.bottom.length ? h('div.card', h('h3', 'Posts com menor desempenho', h('span.small.muted', 'para entender o que evitar')),
        h('div.rs-grid', d.bottom.map((x) => postCard(x, team)))) : null,
      pillars.length ? h('div.card', h('h3', 'Desempenho por pilar', h('span.small.muted', 'média por post')),
        h('div.sbars', (() => {
          const rows = pillars.map(([k, b]) => [k, Math.round(b.views / b.posts), b]);
          const max = Math.max(...rows.map((r) => r[1])) || 1;
          return rows.sort((x, y) => y[1] - x[1]).map(([k, v, b]) => h('div.sbar', h('span.sbar-l', PILLAR[k] || k), h('span.sbar-t', h('i', { style: { width: Math.round((v / max) * 100) + '%' } })), h('b', { style: { minWidth: '70px' } }, `${fmt(v)} views`, h('small.muted', ` (${b.posts})`))));
        })())) : null,
      d.media.length ? h('details.card', h('summary', `Todos os posts e stories do período (${d.media.length})`, icon('down', 18)),
        h('div.rs-table-wrap', h('table.ac-table',
          h('thead', h('tr', ['Data', 'Tipo', 'Post', 'Views', 'Alcance', 'Curtidas', 'Coment.', 'Salv.', 'Compart.'].map((x) => h('th', x)))),
          h('tbody', d.media.map((x) => h('tr', h('td', ddmm(x.date)), h('td', TYPE[x.type] || x.type), h('td', h('a', { href: x.permalink, target: '_blank', rel: 'noopener' }, (x.content_title || x.caption || '—').slice(0, 60))),
            ...['views', 'reach', 'likes', 'comments', 'saved', 'shares'].map((k) => h('td', fmt(x[k]))))))))) : null,
      team ? h('p.small.muted', { style: { marginTop: '1rem' } }, 'Os números se atualizam sozinhos ao longo do dia. Posts do Hub são ligados ao post do Instagram pelo link publicado ou pela data. ',
        h('button.link-btn', { type: 'button', onclick: async () => clear(box, await connectBox(clientId, draw, true)) }, 'Conectar de novo (atualizar permissões)'), ' · ',
        h('button.link-btn', { type: 'button', onclick: async () => {
          if (!(await confirmDialog('Desconectar o Instagram?', 'Os números guardados deste cliente serão apagados do Hub. Dá para conectar de novo depois.', 'Desconectar', true))) return;
          try { await api(`/clients/${clientId}/instagram`, { method: 'DELETE' }); toast('Instagram desconectado.'); draw(); } catch (x) { toast(x.message, 'erro'); }
        } }, 'Desconectar')) : null);
  };
  await draw();
  return box;
}

async function connectBox(clientId, onDone, reconnect = false) {
  const st = await api(`/clients/${clientId}/instagram`);
  if (!st.configured) {
    return h('div.card.rs-setup',
      h('h3', 'Conectar o Instagram'),
      h('p', `Falta configurar o app ${da()} na Meta (uma vez só, para todos os clientes). Depois disso aparece aqui o botão para conectar a conta do cliente.`),
      h('p.small.muted', 'Endereço de retorno para cadastrar no app da Meta:'),
      h('div.linkbox', h('input', { type: 'text', readOnly: true, value: st.redirect_uri }), h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(st.redirect_uri) }, icon('copy', 16), 'Copiar')));
  }
  const gen = async (btn, open) => busy(btn, async () => {
    try {
      const r = await api(`/clients/${clientId}/instagram/connect`, { method: 'POST' });
      if (open) { location.href = r.url; return; }
      await copyText(r.url, `Link copiado. Vale por ${r.expires_days} dias: mande para o cliente autorizar.`);
    } catch (x) { toast(x.message, 'erro'); }
  });
  return h('div.card.rs-setup',
    h('h3', reconnect ? 'Conectar o Instagram de novo' : 'Conectar o Instagram do cliente'),
    h('p', 'Traz os números reais do perfil: visualizações, alcance, interações, salvamentos, compartilhamentos e seguidores. A conta precisa ser profissional (Comercial ou Criador de conteúdo).'),
    h('div.actions', { style: { justifyContent: 'flex-start' } },
      h('button.btn.btn-primary', { type: 'button', onclick: (e) => gen(e.currentTarget, true) }, icon('link', 18), 'Conectar agora (tenho a senha)'),
      h('button.btn.btn-light', { type: 'button', onclick: (e) => gen(e.currentTarget, false) }, icon('copy', 18), 'Copiar link para o cliente autorizar')),
    h('p.small.muted', `O Hub lê os números e publica só os posts que o cliente aprovou e ${art()} programou. Não comenta e não vê mensagens. A conexão pode ser removida a qualquer momento.`),
    st.mock ? h('p.small.muted', '(Ambiente de teste: usa dados simulados.)') : null);
}

// Página do cliente
export default async function resultadosCliente(main) {
  const { state } = await import('../state.js');
  clear(main,
    h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.appr-head', h('h1', 'Resultados'), h('p.muted', 'Os números reais do seu Instagram, atualizados todos os dias.')),
    await resultsPanel(state.user.client_id, { team: false }));
}
export { ApiError };
