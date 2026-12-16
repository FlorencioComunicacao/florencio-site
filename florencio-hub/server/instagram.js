// Integração com o Instagram (API oficial da Meta, login unificado: Login do Facebook para Empresas com configuração).
// - Conectar: a equipe gera um link de autorização; quem tem a senha do Instagram (a equipe ou o cliente) autoriza.
// - Números: visualizações, alcance, curtidas, comentários, salvamentos, compartilhamentos e interações por post;
//   alcance, visualizações, visitas ao perfil, cliques no link e seguidores do perfil.
// - Atualização: automática (cron de hora em hora, uma conta por vez) e pelo botão "Atualizar agora".
// Configuração: IG_APP_ID (ID do app da Meta) e IG_CONFIG_ID (ID da configuração do login) nas vars do wrangler.jsonc;
// IG_APP_SECRET (chave secreta do app, em Configurações do app › Básico): npx wrangler secret put IG_APP_SECRET.
// O token é de "usuário do sistema" da empresa do cliente e não expira; a chamada vai para graph.facebook.com.
// Desenvolvimento: IG_MOCK=1 no .dev.vars usa dados simulados (sem falar com a Meta).
import { BASE, json, body, uid, nowIso, randomToken, fail, notFound, isDate, addDays, todayLocal, localParts, HttpError } from './lib.js';
import { requireTeam, requireUser, canSeeClient, appOrigin } from './auth.js';
import { getAgency, aA } from './agencia.js';

const PROFILE_FIELDS = 'id,username,name,profile_picture_url,followers_count,follows_count,media_count';
const MEDIA_FIELDS = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count';
const STATE_DAYS = 7;

export const isMock = (env) => env.IG_MOCK === '1';
export const igConfigured = (env) => isMock(env) || !!(env.IG_APP_ID && env.IG_CONFIG_ID && env.IG_APP_SECRET);
const version = (env) => env.IG_API_VERSION || 'v24.0';
const redirectUri = (env, url) => `${appOrigin(env, url)}${BASE}/api/instagram/callback`;

export class IgError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// ---------- Cifra do token (AES-GCM, chave derivada do segredo do app) ----------
async function tokenKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${(env.IG_APP_SECRET || 'mock-dev').trim()}:florencio-hub:ig-tokens`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function encrypt(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), new TextEncoder().encode(text)));
  return b64(iv) + '.' + b64(ct);
}
export async function decrypt(env, enc) {
  const [iv, ct] = String(enc).split('.');
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await tokenKey(env), unb64(ct)));
  } catch { throw new IgError('Não foi possível ler a conexão salva. Conecte o Instagram de novo.', 'token'); }
}

// ---------- Chamadas à Meta ----------
export async function igGet(env, path, params) {
  if (isMock(env)) return mockApi(path, params);
  const q = new URLSearchParams(params);
  const res = await fetch(`https://graph.facebook.com/${version(env)}${path}?${q}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    const expired = e.code === 190;
    throw new IgError(expired ? 'A conexão com o Instagram foi removida ou expirou. Conecte de novo.' : (e.message || `Instagram respondeu ${res.status}.`), expired ? 'token' : (e.code || res.status));
  }
  return data;
}

// Publicação (criar contêiner e publicar). A Meta recebe os parâmetros no corpo do POST.
export async function igPost(env, path, params) {
  if (isMock(env)) return mockApi(path, params, 'POST');
  const res = await fetch(`https://graph.facebook.com/${version(env)}${path}`, { method: 'POST', body: new URLSearchParams(params) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    throw new IgError(e.error_user_msg || e.message || `Instagram respondeu ${res.status}.`, e.code === 190 ? 'token' : (e.code || res.status));
  }
  return data;
}

async function exchangeCode(env, url, code) {
  if (isMock(env)) return { access_token: 'mock-token', expires_in: null };
  const q = new URLSearchParams({ client_id: env.IG_APP_ID, client_secret: String(env.IG_APP_SECRET || '').trim(), redirect_uri: redirectUri(env, url), code });
  const res = await fetch(`https://graph.facebook.com/${version(env)}/oauth/access_token?${q}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new IgError(data.error?.message || 'A Meta recusou a autorização. Tente de novo.');
  return { access_token: data.access_token, expires_in: data.expires_in || null };
}

// Contas do Instagram que a pessoa liberou para o app no login.
async function grantedAccounts(env, token) {
  const r = await igGet(env, '/me/assigned_instagram_accounts', { fields: 'id,username', limit: '25', access_token: token });
  return (r.data || []).filter((a) => a && a.id);
}

// ---------- Rotas ----------
export async function instagramRoutes(ctx) {
  const { request, env, url, path, method, user, exec } = ctx;
  const DB = env.DB;
  let m;

  // Situação da conexão de um cliente
  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram$/)) && method === 'GET') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    const acc = await DB.prepare('SELECT * FROM ig_accounts WHERE client_id = ?').bind(m[1]).first();
    let secret_check;
    if (user.role === 'admin' && url.searchParams.get('check') === '1' && !isMock(env)) {
      // Diagnóstico sem expor a chave: tamanho, formato e se a Meta a aceita.
      const s = String(env.IG_APP_SECRET || '').trim();
      const q = new URLSearchParams({ client_id: env.IG_APP_ID, client_secret: s, grant_type: 'client_credentials' });
      const r = await fetch(`https://graph.facebook.com/${version(env)}/oauth/access_token?${q}`);
      const d = await r.json().catch(() => ({}));
      secret_check = { length: s.length, hex32: /^[0-9a-f]{32}$/.test(s), app_id: env.IG_APP_ID, meta_accepts: !!d.access_token, meta_error: d.error?.message || null };
    }
    return json({ configured: igConfigured(env), mock: isMock(env), redirect_uri: redirectUri(env, url), account: acc ? accountOut(acc) : null, secret_check });
  }

  // Gera o link de autorização (a equipe abre ou manda para o cliente)
  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram\/connect$/)) && method === 'POST') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    if (!igConfigured(env)) fail(400, 'A integração com o Instagram ainda não foi configurada (app da Meta).');
    const state = randomToken(24);
    await DB.batch([
      DB.prepare('DELETE FROM ig_oauth_states WHERE expires_at < ?').bind(nowIso()),
      DB.prepare('INSERT INTO ig_oauth_states (state, client_id, user_id, expires_at) VALUES (?, ?, ?, ?)').bind(state, m[1], user.id, new Date(Date.now() + STATE_DAYS * 86400e3).toISOString()),
    ]);
    const link = isMock(env)
      ? `${redirectUri(env, url)}?code=mock&state=${state}`
      : `https://www.facebook.com/${version(env)}/dialog/oauth?${new URLSearchParams({ client_id: env.IG_APP_ID, config_id: env.IG_CONFIG_ID, redirect_uri: redirectUri(env, url), response_type: 'code', override_default_response_type: 'true', state })}`;
    return json({ url: link, expires_days: STATE_DAYS });
  }

  // Volta da autorização do Instagram (página aberta no navegador de quem autorizou)
  if (path === '/instagram/callback' && method === 'GET') {
    const state = url.searchParams.get('state') || '';
    const st = state && await DB.prepare('SELECT * FROM ig_oauth_states WHERE state = ?').bind(state).first();
    if (!st || st.expires_at < nowIso()) return page(await getAgency(env), 'Link expirado', `Este link de conexão expirou ou já foi usado. Peça um novo link ${aA(await getAgency(env))}.`, false);
    if (url.searchParams.get('error')) {
      return page(await getAgency(env), 'Conexão cancelada', 'A autorização não foi concluída. Se foi sem querer, abra o link de novo e toque em "Permitir".', false);
    }
    const code = (url.searchParams.get('code') || '').replace(/#_$/, '');
    if (!code) return page(await getAgency(env), 'Conexão não concluída', 'O Instagram não enviou a autorização. Tente de novo.', false);
    try {
      const tok = await exchangeCode(env, url, code);
      const granted = await grantedAccounts(env, tok.access_token);
      if (!granted.length) return page(await getAgency(env), 'Nenhuma conta liberada', 'Na autorização, marque a conta do Instagram da empresa (perfil profissional) e conclua de novo.', false);
      // Um mesmo portfólio pode liberar várias contas (ex.: a da agência e a de um cliente): usa a que ainda não é de outro cliente.
      const { results: taken } = await DB.prepare('SELECT ig_user_id FROM ig_accounts WHERE client_id != ?').bind(st.client_id).all();
      const accounts = granted.filter((a) => !taken.some((t) => t.ig_user_id === String(a.id)));
      if (!accounts.length) return page(await getAgency(env), 'Conta já ligada a outro cliente', 'A conta marcada já está conectada a outro cliente do Hub. Abra o link de novo e marque também a conta deste cliente.', false);
      const me = await igGet(env, `/${accounts[0].id}`, { fields: PROFILE_FIELDS, access_token: tok.access_token });
      me.account_type = 'BUSINESS';
      const enc = await encrypt(env, tok.access_token);
      const exp = tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000).toISOString() : null;
      const existing = await DB.prepare('SELECT id, ig_user_id FROM ig_accounts WHERE client_id = ?').bind(st.client_id).first();
      const accId = existing?.id || uid();
      const stmts = [DB.prepare('DELETE FROM ig_oauth_states WHERE state = ?').bind(state)];
      if (existing && existing.ig_user_id !== String(me.id)) {
        // Outra conta: limpa os números da conta anterior.
        stmts.push(DB.prepare('DELETE FROM ig_media WHERE account_id = ?').bind(accId), DB.prepare('DELETE FROM ig_daily WHERE account_id = ?').bind(accId));
      }
      stmts.push(DB.prepare(`INSERT INTO ig_accounts (id, client_id, ig_user_id, username, name, account_type, picture_url, token_enc, token_expires_at, followers_count, follows_count, media_count, connected_by, connected_at, last_error)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')
        ON CONFLICT(client_id) DO UPDATE SET ig_user_id = excluded.ig_user_id, username = excluded.username, name = excluded.name, account_type = excluded.account_type,
          picture_url = excluded.picture_url, token_enc = excluded.token_enc, token_expires_at = excluded.token_expires_at, followers_count = excluded.followers_count,
          follows_count = excluded.follows_count, media_count = excluded.media_count, connected_by = excluded.connected_by, connected_at = excluded.connected_at, last_error = ''`)
        .bind(accId, st.client_id, String(me.id), me.username || '', me.name || '', me.account_type || '', me.profile_picture_url || '', enc, exp,
          me.followers_count ?? null, me.follows_count ?? null, me.media_count ?? null, st.user_id, nowIso()));
      await DB.batch(stmts);
      // Primeira leitura dos números em segundo plano.
      const job = syncAccount(env, accId).catch((e) => console.error('IG primeira sincronização', e && e.message));
      if (exec && exec.waitUntil) exec.waitUntil(job); else await job;
      return page(await getAgency(env), 'Instagram conectado', `Pronto! @${me.username || 'conta'} está ligado ao ${(await getAgency(env)).hub}. Os números começam a aparecer em alguns minutos. Você já pode fechar esta página.`, true);
    } catch (e) {
      console.error('IG callback', e && e.message);
      return page(await getAgency(env), 'Não foi possível conectar', e instanceof IgError ? e.message : 'Algo deu errado ao falar com o Instagram. Tente de novo em instantes.', false);
    }
  }

  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram\/sync$/)) && method === 'POST') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    const acc = await DB.prepare('SELECT id FROM ig_accounts WHERE client_id = ?').bind(m[1]).first();
    if (!acc) fail(400, 'Conecte o Instagram deste cliente primeiro.');
    try { await syncAccount(env, acc.id); } catch (e) { fail(502, e instanceof IgError ? e.message : 'Não foi possível atualizar agora.'); }
    return json({ ok: true });
  }

  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram$/)) && method === 'DELETE') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    const acc = await DB.prepare('SELECT id FROM ig_accounts WHERE client_id = ?').bind(m[1]).first();
    if (!acc) notFound();
    await DB.batch([
      DB.prepare('DELETE FROM ig_media WHERE account_id = ?').bind(acc.id),
      DB.prepare('DELETE FROM ig_daily WHERE account_id = ?').bind(acc.id),
      DB.prepare('DELETE FROM ig_accounts WHERE id = ?').bind(acc.id),
    ]);
    return json({ ok: true });
  }

  // Resultados (equipe)
  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram\/results$/)) && method === 'GET') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    return json(await results(env, m[1], url, true));
  }
  // Resultados (cliente: só a própria empresa)
  if (path === '/client/instagram' && method === 'GET') {
    requireUser(user);
    if (user.role !== 'cliente') fail(403, 'Só para clientes.');
    return json(await results(env, user.client_id, url, false));
  }
  // Prévia do feed: os posts reais que já estão no perfil (equipe e cliente).
  if ((m = path.match(/^\/clients\/([\w-]+)\/instagram\/feed$/)) && method === 'GET') {
    requireTeam(user);
    if (!canSeeClient(user, m[1])) notFound();
    return json(await liveFeed(env, m[1]));
  }
  if (path === '/client/instagram/feed' && method === 'GET') {
    requireUser(user);
    if (user.role !== 'cliente') fail(403, 'Só para clientes.');
    return json(await liveFeed(env, user.client_id));
  }
  return null;
}

async function liveFeed(env, clientId) {
  const acc = await env.DB.prepare('SELECT * FROM ig_accounts WHERE client_id = ?').bind(clientId).first();
  if (!acc) return { connected: false };
  const { results: media } = await env.DB.prepare(
    "SELECT id, media_type, product_type, permalink, caption, thumbnail_url, posted_at, views, reach, likes, comments FROM ig_media WHERE account_id = ? AND product_type != 'STORY' ORDER BY posted_at DESC LIMIT 36"
  ).bind(acc.id).all();
  return {
    connected: true,
    account: { username: acc.username, name: acc.name, picture_url: acc.picture_url, followers_count: acc.followers_count, follows_count: acc.follows_count, media_count: acc.media_count },
    media: media.map((x) => ({
      id: x.id, type: x.product_type === 'REELS' ? 'reel' : x.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : x.media_type === 'VIDEO' ? 'video' : 'post',
      permalink: x.permalink, caption: x.caption.slice(0, 120), thumb: x.thumbnail_url, date: localParts(env, new Date(x.posted_at)).date,
      views: x.views, reach: x.reach, likes: x.likes, comments: x.comments,
    })),
  };
}

function accountOut(a) {
  return {
    username: a.username, name: a.name, account_type: a.account_type, picture_url: a.picture_url, followers_count: a.followers_count,
    follows_count: a.follows_count, media_count: a.media_count, connected_at: a.connected_at, last_sync_at: a.last_sync_at, last_error: a.last_error,
    token_expires_at: a.token_expires_at,
  };
}

function page(a, title, text, ok) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)} · ${esc(a.hub)}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#041314;font-family:Montserrat,system-ui,sans-serif;padding:1rem}
.c{background:#F7F5F1;border-radius:18px;padding:2rem;max-width:420px;text-align:center;color:#041314}.i{width:56px;height:56px;border-radius:50%;margin:0 auto 1rem;display:grid;place-items:center;font-size:1.6rem;color:#fff;background:${ok ? '#2F6E4F' : '#A13D2D'}}
h1{font-size:1.3rem;margin:.2rem 0 .6rem}p{line-height:1.5;color:#3d4a48}a{display:inline-block;margin-top:1rem;color:#0F3D3E;font-weight:600}</style></head>
<body><div class="c"><div class="i">${ok ? '✓' : '!'}</div><h1>${esc(title)}</h1><p>${esc(text)}</p><a href="${BASE}/">Abrir o ${esc(a.hub)}</a></div></body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
}

// ---------- Sincronização ----------
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);

async function mediaInsights(env, token, media) {
  const story = media.media_product_type === 'STORY';
  const sets = story
    ? [['views', 'reach', 'shares', 'total_interactions'], ['reach']]
    : [['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions'], ['reach', 'likes', 'comments', 'saved', 'shares'], ['reach']];
  for (const metrics of sets) {
    try {
      const r = await igGet(env, `/${media.id}/insights`, { metric: metrics.join(','), access_token: token });
      const out = {};
      for (const d of r.data || []) out[d.name] = num(d.values?.[0]?.value ?? d.total_value?.value);
      return out;
    } catch (e) {
      if (e.code === 'token') throw e;
      // métrica não suportada para este tipo de post: tenta um conjunto menor
    }
  }
  return {};
}

export async function syncAccount(env, accountId) {
  const DB = env.DB;
  const acc = await DB.prepare('SELECT * FROM ig_accounts WHERE id = ?').bind(accountId).first();
  if (!acc) return;
  try {
    const token = await decrypt(env, acc.token_enc);
    const ig = `/${acc.ig_user_id}`;
    const [me, media, stories] = await Promise.all([
      igGet(env, ig, { fields: PROFILE_FIELDS, access_token: token }),
      igGet(env, `${ig}/media`, { fields: MEDIA_FIELDS, limit: '50', access_token: token }),
      igGet(env, `${ig}/stories`, { fields: MEDIA_FIELDS, access_token: token }).catch(() => ({ data: [] })),
    ]);
    const items = [...(media.data || []), ...(stories.data || []).map((s) => ({ ...s, media_product_type: 'STORY' }))];
    const now = nowIso();
    const stmts = [DB.prepare('UPDATE ig_accounts SET username = ?, name = ?, picture_url = ?, followers_count = ?, follows_count = ?, media_count = ? WHERE id = ?')
      .bind(me.username || acc.username, me.name || acc.name, me.profile_picture_url || '', me.followers_count ?? null, me.follows_count ?? null, me.media_count ?? null, acc.id)];
    for (const x of items) {
      stmts.push(DB.prepare(`INSERT INTO ig_media (id, account_id, client_id, media_type, product_type, permalink, caption, thumbnail_url, posted_at, likes, comments, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET permalink = excluded.permalink, caption = excluded.caption, thumbnail_url = excluded.thumbnail_url,
          likes = COALESCE(excluded.likes, ig_media.likes), comments = COALESCE(excluded.comments, ig_media.comments)`)
        .bind(String(x.id), acc.id, acc.client_id, x.media_type || '', x.media_product_type || '', x.permalink || '', String(x.caption || '').slice(0, 2200),
          x.thumbnail_url || (x.media_type !== 'VIDEO' ? x.media_url || '' : ''), String(x.timestamp || now), num(x.like_count), num(x.comments_count), now));
    }
    await DB.batch(stmts);

    // Números dos posts: os dos últimos 45 dias e os stories, começando pelos mais desatualizados (limite por rodada).
    const since = new Date(Date.now() - 45 * 86400e3).toISOString();
    const { results: due } = await DB.prepare(
      `SELECT id, product_type FROM ig_media WHERE account_id = ? AND (posted_at >= ? OR product_type = 'STORY' AND insights_at IS NULL)
       ORDER BY CASE WHEN product_type = 'STORY' THEN 0 ELSE 1 END, COALESCE(insights_at, '') LIMIT 20`
    ).bind(acc.id, since).all();
    const upd = [];
    for (let i = 0; i < due.length; i += 6) {
      const chunk = due.slice(i, i + 6);
      const got = await Promise.all(chunk.map((d) => mediaInsights(env, token, { id: d.id, media_product_type: d.product_type }).catch((e) => { if (e.code === 'token') throw e; return {}; })));
      chunk.forEach((d, k) => {
        const g = got[k];
        upd.push(DB.prepare(`UPDATE ig_media SET views = COALESCE(?, views), reach = COALESCE(?, reach), likes = COALESCE(?, likes), comments = COALESCE(?, comments),
          saved = COALESCE(?, saved), shares = COALESCE(?, shares), interactions = COALESCE(?, interactions), insights_at = ? WHERE id = ?`)
          .bind(g.views ?? null, g.reach ?? null, g.likes ?? null, g.comments ?? null, g.saved ?? null, g.shares ?? null, g.total_interactions ?? null, now, d.id));
      });
    }
    if (upd.length) await DB.batch(upd);

    // Perfil: alcance diário dos últimos 30 dias e totais de ontem.
    const today = todayLocal(env);
    const yesterday = addDays(today, -1);
    const ts = (d) => String(Math.floor(Date.parse(d + 'T03:00:00Z') / 1000)); // meia-noite em São Paulo
    const daily = {};
    const put = (date, col, v) => { if (v === null || v === undefined) return; (daily[date] ||= {})[col] = v; };
    try {
      const r = await igGet(env, `${ig}/insights`, { metric: 'reach', period: 'day', since: ts(addDays(today, -29)), until: ts(today), access_token: token });
      // end_time marca o fim do dia medido: o dia é o anterior a ele.
      for (const d of r.data || []) if (d.name === 'reach') for (const v of d.values || []) put(localParts(env, new Date(Date.parse(v.end_time) - 12 * 3600e3)).date, 'reach', num(v.value));
    } catch (e) { if (e.code === 'token') throw e; }
    try {
      // Novos seguidores por dia (a Meta guarda só os últimos 30 dias).
      const r = await igGet(env, `${ig}/insights`, { metric: 'follower_count', period: 'day', since: ts(addDays(today, -29)), until: ts(today), access_token: token });
      for (const d of r.data || []) if (d.name === 'follower_count') for (const v of d.values || []) put(localParts(env, new Date(Date.parse(v.end_time) - 12 * 3600e3)).date, 'new_followers', num(v.value));
    } catch (e) { if (e.code === 'token') throw e; }
    // Totais por dia (visualizações, visitas ao perfil, contas engajadas, interações, cliques no link):
    // ontem sempre; e os dias dos últimos 30 que ainda faltam, alguns por rodada.
    const { results: have } = await DB.prepare('SELECT date FROM ig_daily WHERE account_id = ? AND date >= ? AND views IS NOT NULL').bind(acc.id, addDays(today, -30)).all();
    const got = new Set(have.map((x) => x.date));
    const todo = [yesterday];
    for (let i = 2; i <= 30 && todo.length < 10; i++) { const d = addDays(today, -i); if (!got.has(d)) todo.push(d); }
    const map = { views: 'views', profile_views: 'profile_views', accounts_engaged: 'accounts_engaged', total_interactions: 'interactions', website_clicks: 'link_clicks' };
    await Promise.all(todo.map(async (day) => {
      try {
        const r = await igGet(env, `${ig}/insights`, { metric: Object.keys(map).join(','), period: 'day', metric_type: 'total_value', since: ts(day), until: ts(addDays(day, 1)), access_token: token });
        for (const d of r.data || []) put(day, map[d.name], num(d.total_value?.value));
      } catch (e) { if (e.code === 'token') throw e; }
    }));
    put(today, 'followers', num(me.followers_count));
    const dstmts = Object.entries(daily).map(([date, v]) => DB.prepare(
      `INSERT INTO ig_daily (account_id, date, followers, reach, views, profile_views, accounts_engaged, interactions, link_clicks, new_followers) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id, date) DO UPDATE SET followers = COALESCE(excluded.followers, followers), reach = COALESCE(excluded.reach, reach), views = COALESCE(excluded.views, views),
         profile_views = COALESCE(excluded.profile_views, profile_views), accounts_engaged = COALESCE(excluded.accounts_engaged, accounts_engaged),
         interactions = COALESCE(excluded.interactions, interactions), link_clicks = COALESCE(excluded.link_clicks, link_clicks), new_followers = COALESCE(excluded.new_followers, new_followers)`
    ).bind(acc.id, date, v.followers ?? null, v.reach ?? null, v.views ?? null, v.profile_views ?? null, v.accounts_engaged ?? null, v.interactions ?? null, v.link_clicks ?? null, v.new_followers ?? null));
    if (dstmts.length) await DB.batch(dstmts);

    await linkContents(env, acc);
    await DB.prepare("UPDATE ig_accounts SET last_sync_at = ?, last_error = '' WHERE id = ?").bind(nowIso(), acc.id).run();
  } catch (e) {
    await DB.prepare('UPDATE ig_accounts SET last_sync_at = ?, last_error = ? WHERE id = ?').bind(nowIso(), String(e.message || e).slice(0, 300), acc.id).run();
    throw e;
  }
}

// Liga cada post do Instagram ao post do Hub: pelo link publicado ou, se só houver um, pela data de publicação.
async function linkContents(env, acc) {
  const DB = env.DB;
  const norm = (u) => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const { results: open } = await DB.prepare("SELECT id, permalink, posted_at, product_type FROM ig_media WHERE account_id = ? AND content_id IS NULL AND product_type != 'STORY'").bind(acc.id).all();
  if (!open.length) return;
  const { results: contents } = await DB.prepare(
    `SELECT c.id, c.published_url, c.publish_at, c.status, c.format FROM contents c WHERE c.client_id = ? AND c.deleted_at IS NULL AND c.format != 'stories'
       AND c.id NOT IN (SELECT content_id FROM ig_media WHERE content_id IS NOT NULL)`
  ).bind(acc.client_id).all();
  const used = new Set();
  const stmts = [];
  for (const md of open) {
    let hit = contents.find((c) => !used.has(c.id) && c.published_url && norm(c.published_url) === norm(md.permalink));
    if (!hit) {
      const day = localParts(env, new Date(md.posted_at)).date;
      const same = contents.filter((c) => !used.has(c.id) && (c.publish_at || '').slice(0, 10) === day && ['aprovado', 'programado', 'publicado'].includes(c.status));
      if (same.length === 1) hit = same[0];
    }
    if (!hit) continue;
    used.add(hit.id);
    stmts.push(DB.prepare('UPDATE ig_media SET content_id = ? WHERE id = ?').bind(hit.id, md.id));
    if (!hit.published_url) stmts.push(DB.prepare("UPDATE contents SET published_url = ?, updated_at = ? WHERE id = ? AND COALESCE(published_url, '') = ''").bind(md.permalink, nowIso(), hit.id));
  }
  if (stmts.length) await DB.batch(stmts);
}

// Cron: atualiza a conta mais desatualizada (uma por rodada, para caber nos limites do plano gratuito).
export async function syncDue(env) {
  if (!igConfigured(env)) return;
  const acc = await env.DB.prepare('SELECT id FROM ig_accounts WHERE last_sync_at IS NULL OR last_sync_at < ? ORDER BY COALESCE(last_sync_at, \'\') LIMIT 1')
    .bind(new Date(Date.now() - 3 * 3600e3).toISOString()).first();
  if (acc) await syncAccount(env, acc.id).catch((e) => console.error('IG cron', e && e.message));
}

// ---------- Resultados ----------
const sum = (list, k) => list.reduce((s, x) => s + (x[k] || 0), 0);

export async function results(env, clientId, url, team) {
  const DB = env.DB;
  const acc = await DB.prepare('SELECT * FROM ig_accounts WHERE client_id = ?').bind(clientId).first();
  if (!acc) return { connected: false, configured: igConfigured(env) };
  const today = todayLocal(env);
  let to = url.searchParams.get('ate'); let from = url.searchParams.get('de');
  if (!isDate(to)) to = today;
  if (!isDate(from)) from = addDays(to, -29);
  if (from > to) fail(400, 'Período inválido.');
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3) + 1;
  if (len > 400) fail(400, 'Escolha até 400 dias.');
  const pFrom = addDays(from, -len), pTo = addDays(from, -1);
  // Datas de post em UTC: pega uma margem e filtra pelo dia local.
  const { results: media } = await DB.prepare(
    `SELECT m.*, c.title AS content_title, c.pillar, c.funnel FROM ig_media m LEFT JOIN contents c ON c.id = m.content_id
     WHERE m.account_id = ? AND m.posted_at >= ? AND m.posted_at < ? ORDER BY m.posted_at DESC`
  ).bind(acc.id, pFrom + 'T00:00:00Z', addDays(to, 1) + 'T06:00:00Z').all();
  const localDay = (iso) => localParts(env, new Date(iso)).date;
  const inRange = (d, a, b) => d >= a && d <= b;
  const all = media.map((x) => {
    const lp = localParts(env, new Date(x.posted_at));
    // Interações: o total da Meta; se vier vazio, a soma de curtidas, comentários, salvamentos e compartilhamentos.
    const parts = (x.likes || 0) + (x.comments || 0) + (x.saved || 0) + (x.shares || 0);
    return { ...x, day: lp.date, hour: Number(lp.time.slice(0, 2)), interactions: x.interactions || parts || x.interactions };
  });
  const cur = all.filter((x) => inRange(x.day, from, to));
  const prev = all.filter((x) => inRange(x.day, pFrom, pTo));
  const { results: daily } = await DB.prepare('SELECT * FROM ig_daily WHERE account_id = ? AND date BETWEEN ? AND ? ORDER BY date').bind(acc.id, pFrom, to).all();
  const dCur = daily.filter((d) => inRange(d.date, from, to));
  const dPrev = daily.filter((d) => inRange(d.date, pFrom, pTo));
  const followers = acc.followers_count || null;
  const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const avg = (a, n) => (n ? Math.round(a / n) : null);
  const has = (list, k) => list.some((d) => d[k] !== null && d[k] !== undefined);
  const totals = (posts, days) => {
    const feed = posts.filter((x) => x.product_type !== 'STORY');
    const stories = posts.filter((x) => x.product_type === 'STORY');
    const reach = sum(feed, 'reach');
    const inter = sum(feed, 'interactions');
    const views = sum(feed, 'views');
    const n = feed.length;
    return {
      posts: n, stories: stories.length,
      views, reach, interactions: inter, likes: sum(feed, 'likes'), comments: sum(feed, 'comments'), saved: sum(feed, 'saved'), shares: sum(feed, 'shares'),
      story_views: sum(stories, 'views'), story_reach: sum(stories, 'reach'),
      // Taxas usadas por agências: engajamento sobre alcance e sobre seguidores (média por post).
      engagement: rate(inter, reach),
      engagement_followers: followers && n ? rate(inter / n, followers) : null,
      avg_views: avg(views, n), avg_reach: avg(reach, n), avg_interactions: avg(inter, n),
      save_rate: rate(sum(feed, 'saved'), reach), share_rate: rate(sum(feed, 'shares'), reach), comment_rate: rate(sum(feed, 'comments'), reach),
      reach_followers: followers && n ? rate(reach / n, followers) : null,       // alcance médio por post ÷ seguidores
      per_week: len ? Math.round((n / len) * 7 * 10) / 10 : null,
      profile_reach: has(days, 'reach') ? sum(days, 'reach') : null,
      profile_views: has(days, 'profile_views') ? sum(days, 'profile_views') : null,
      accounts_engaged: has(days, 'accounts_engaged') ? sum(days, 'accounts_engaged') : null,
      link_clicks: has(days, 'link_clicks') ? sum(days, 'link_clicks') : null,
      account_views: has(days, 'views') ? sum(days, 'views') : null,
      new_followers: has(days, 'new_followers') ? sum(days, 'new_followers') : null,
    };
  };
  const t = totals(cur, dCur); const p = totals(prev, dPrev);
  t.follow_conversion = t.new_followers !== null && t.profile_views ? rate(t.new_followers, t.profile_views) : null; // visitas que viraram seguidores
  t.link_conversion = t.link_clicks !== null && t.profile_views ? rate(t.link_clicks, t.profile_views) : null;
  if (t.new_followers === null) {
    const f = dCur.filter((d) => d.followers !== null && d.followers !== undefined);
    if (f.length > 1) t.new_followers = f[f.length - 1].followers - f[0].followers;
  }
  const out = (x) => ({
    id: x.id, type: x.product_type === 'REELS' ? 'reel' : x.product_type === 'STORY' ? 'story' : x.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : x.media_type === 'VIDEO' ? 'video' : 'post',
    permalink: x.permalink, caption: x.caption.slice(0, 140), thumb: x.thumbnail_url, date: x.day, views: x.views, reach: x.reach, likes: x.likes, comments: x.comments,
    saved: x.saved, shares: x.shares, interactions: x.interactions, content_id: team ? x.content_id : undefined, content_title: x.content_title || null, pillar: x.pillar || '', funnel: x.funnel || '',
  });
  const feedCur = cur.filter((x) => x.product_type !== 'STORY');
  const score = (x) => x.views ?? x.reach ?? 0;
  const byPillar = {};
  for (const x of feedCur.filter((y) => y.pillar)) {
    const b = (byPillar[x.pillar] ||= { posts: 0, views: 0, reach: 0, interactions: 0, saved: 0 });
    b.posts++; b.views += x.views || 0; b.reach += x.reach || 0; b.interactions += x.interactions || 0; b.saved += x.saved || 0;
  }
  // Desempenho por formato, dia da semana e horário (média por post).
  const group = (keyFn) => {
    const g = {};
    for (const x of feedCur) {
      const k = keyFn(x); const b = (g[k] ||= { posts: 0, views: 0, reach: 0, interactions: 0, saved: 0, shares: 0 });
      b.posts++; b.views += x.views || 0; b.reach += x.reach || 0; b.interactions += x.interactions || 0; b.saved += x.saved || 0; b.shares += x.shares || 0;
    }
    return Object.fromEntries(Object.entries(g).map(([k, b]) => [k, { posts: b.posts, avg_views: avg(b.views, b.posts), avg_reach: avg(b.reach, b.posts), avg_interactions: avg(b.interactions, b.posts), engagement: rate(b.interactions, b.reach), saves: b.saved, shares: b.shares }]));
  };
  const fmtKey = (x) => (x.product_type === 'REELS' ? 'reel' : x.media_type === 'CAROUSEL_ALBUM' ? 'carrossel' : x.media_type === 'VIDEO' ? 'video' : 'post');
  const weekday = (x) => String(new Date(x.day + 'T12:00:00Z').getUTCDay());
  const slot = (x) => (x.hour < 12 ? 'manha' : x.hour < 18 ? 'tarde' : 'noite');
  return {
    connected: true, configured: igConfigured(env), mock: isMock(env),
    account: { username: acc.username, name: acc.name, picture_url: acc.picture_url, followers_count: acc.followers_count, media_count: acc.media_count, last_sync_at: acc.last_sync_at, last_error: team ? acc.last_error : (acc.last_error ? 'Atualização pendente' : '') },
    period: { from, to, prev_from: pFrom, prev_to: pTo },
    totals: t, previous: p,
    daily: dCur.map((d) => ({ date: d.date, reach: d.reach, views: d.views, followers: d.followers, profile_views: d.profile_views, link_clicks: d.link_clicks, new_followers: d.new_followers, accounts_engaged: d.accounts_engaged })),
    top: [...feedCur].sort((a, b) => score(b) - score(a)).slice(0, 6).map(out),
    bottom: feedCur.length > 6 ? [...feedCur].sort((a, b) => score(a) - score(b)).slice(0, 3).map(out) : [],
    media: cur.map(out),
    by_pillar: byPillar,
    by_format: group(fmtKey),
    by_weekday: group(weekday),
    by_slot: group(slot),
  };
}

// ---------- Dados simulados (IG_MOCK=1, só para desenvolvimento) ----------
function mockApi(path, params, method = 'GET') {
  // Publicação simulada: contêiner pronto na hora, publica e devolve um link de teste.
  if (method === 'POST' && /\/media$/.test(path)) return { id: 'mock_c_' + Math.random().toString(36).slice(2, 10) };
  if (method === 'POST' && /\/media_publish$/.test(path)) return { id: 'mock_p_' + String(params.creation_id).slice(7) };
  if (/^\/mock_c_/.test(path)) return { id: path.slice(1), status_code: 'FINISHED' };
  if (/^\/mock_p_/.test(path)) return { id: path.slice(1), permalink: `https://www.instagram.com/p/${path.slice(8)}/` };
  // Simula um portfólio com a conta de sempre e mais uma nova a cada conexão (testa a escolha da conta livre).
  if (path === '/me/assigned_instagram_accounts') return { data: [{ id: 'mock-ig', username: 'catanho.engenharia' }, { id: 'mock-ig-' + Math.random().toString(36).slice(2, 8), username: 'conta.teste' }] };
  path = path.replace(/^\/mock-ig[\w-]*(?=\/|$)/, '/me');
  const day = 86400e3;
  const seed = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  if (path === '/me') return { id: 'mock-ig', username: 'catanho.engenharia', name: 'Catanho Engenharia', account_type: 'BUSINESS', profile_picture_url: '', followers_count: 1840 + Math.floor((Date.now() / day) % 7) * 3, follows_count: 312, media_count: 48 };
  if (path === '/me/media') {
    const kinds = [['VIDEO', 'REELS'], ['CAROUSEL_ALBUM', 'FEED'], ['IMAGE', 'FEED']];
    return { data: Array.from({ length: 14 }, (_, i) => { const [mt, pt] = kinds[i % 3]; return { id: `mock_m${i + 1}`, caption: `Post de teste ${i + 1} da Catanho`, media_type: mt, media_product_type: pt, permalink: `https://www.instagram.com/p/mock${i + 1}/`, thumbnail_url: '', timestamp: new Date(Date.now() - (i * 3 + 1) * day).toISOString() }; }) };
  }
  if (path === '/me/stories') return { data: [{ id: 'mock_s1', media_type: 'IMAGE', media_product_type: 'STORY', permalink: 'https://www.instagram.com/stories/mock/', timestamp: new Date(Date.now() - 3 * 3600e3).toISOString() }] };
  const ins = path.match(/^\/(mock_[\w]+)\/insights$/);
  if (ins) {
    const s = seed(ins[1]);
    const v = { views: 800 + (s % 4000), reach: 500 + (s % 2500), likes: 30 + (s % 180), comments: 2 + (s % 25), saved: 5 + (s % 60), shares: 3 + (s % 40) };
    v.total_interactions = v.likes + v.comments + v.saved + v.shares;
    return { data: params.metric.split(',').map((name) => ({ name, values: [{ value: v[name] ?? 0 }] })) };
  }
  if (path === '/me/insights') {
    if (params.metric_type === 'total_value') return { data: params.metric.split(',').map((name) => ({ name, total_value: { value: { views: 2400, profile_views: 96, accounts_engaged: 140, total_interactions: 210, website_clicks: 18 }[name] ?? 0 } })) };
    const since = Number(params.since) * 1000, until = Number(params.until) * 1000;
    const values = (k) => { const out = []; for (let t = since + day; t <= until; t += day) out.push({ value: k + (seed(t) % 400), end_time: new Date(t).toISOString() }); return out; };
    return { data: [{ name: 'reach', values: values(600) }, { name: 'follower_count', values: values(2).map((v) => ({ ...v, value: v.value % 9 })) }] };
  }
  throw new HttpError(404, 'mock: rota desconhecida ' + path);
}
