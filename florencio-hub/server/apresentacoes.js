// Apresentações por cliente: a equipe cadastra o HTML no Hub e compartilha por um link privado e revogável.
//   Página do cliente:  /apresentacoes/<cliente>/<apresentacao>/?t=<token>
// O HTML roda isolado (CSP "sandbox", sem allow-same-origin): não lê cookies, sessão, dados nem rotas do Hub.
import { BASE, fail, notFound, json, body, uid, nowIso, str, hex, randomToken, updateRow, isDate } from './lib.js';
import { requireTeam, requireAdmin, canSeeClient, appOrigin } from './auth.js';
import { storage } from './storage.js';

const ROOT = '/apresentacoes';
const MAX_HTML_MB = 15;
const MAX_COVER_MB = 2;
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const BOTS = /bot|crawl|spider|whatsapp|facebookexternalhit|telegram|slack|twitter|linkedin|discord|skype|preview|curl|wget/i;

const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sha = async (bytes) => hex(await crypto.subtle.digest('SHA-256', bytes));

// O que a página pode fazer: scripts e estilos dela mesma, imagens e fontes embutidas (ou Google Fonts),
// baixar arquivos e abrir links. Não pode chamar nenhum servidor, nem enviar formulários.
const csp = (ancestors) => ["sandbox allow-scripts allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox",
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline' https://fonts.googleapis.com", "font-src data: https://fonts.gstatic.com",
  'img-src data: blob:', 'media-src data: blob:', "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", `frame-ancestors ${ancestors}`].join('; ');

function pageHeaders(ancestors = "'none'") {
  return {
    'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp(ancestors), 'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()', 'strict-transport-security': 'max-age=31536000',
  };
}

function lockPage(message, status) {
  const petals = [0, 60, 120, 180, 240, 300].map((r) => `<path transform="rotate(${r})" d="M0,-96 C30,-72 30,-36 0,-12 C-30,-36 -30,-72 0,-96Z"/>`).join('');
  return new Response(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Apresentação · Florêncio Comunicação</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0F3D3E;color:#F7F5F1;font:16px/1.6 Montserrat,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;padding:24px;box-sizing:border-box}main{max-width:440px;text-align:center}svg{width:54px;height:54px;fill:#9CCBC3}h1{font-size:22px;margin:16px 0 8px}p{color:#CFDCD8;margin:0 0 18px}a{color:#fff;display:inline-block;padding:12px 18px;border:1px solid #9CCBC3;border-radius:99px;text-decoration:none}</style></head>
<body><main><svg viewBox="-100 -100 200 200" aria-hidden="true">${petals}</svg><h1>Florêncio Comunicação</h1><p>${esc(message)}</p><a href="https://wa.me/5517981613939">Falar com a Florêncio</a></main></body></html>`, { status, headers: pageHeaders() });
}

// Título, descrição, imagem para o WhatsApp e bloqueio de buscadores vêm do cadastro, não do arquivo.
function withMeta(response, p, { origin = '', token = '', preview = false } = {}) {
  const url = `${origin}${ROOT}/${p.client_slug}/${p.slug}/`;
  const image = p.cover_key ? `${url}capa${p.cover_type === 'image/png' ? '.png' : '.jpg'}?t=${token}` : `${origin}${BASE}/img/icon-512.png`;
  const tags = preview ? `<title>${esc(p.title)}</title>` : `<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}"><meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer">
<meta property="og:type" content="website"><meta property="og:locale" content="pt_BR"><meta property="og:site_name" content="Florêncio Comunicação">
<meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${esc(`${url}?t=${token}`)}">
<meta property="og:image" content="${esc(image)}">${p.cover_key ? '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' : ''}<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-110 -110 220 220"><rect x="-110" y="-110" width="220" height="220" rx="48" fill="#0F3D3E"/><g fill="#9CCBC3">' + [0, 60, 120, 180, 240, 300].map((r) => `<path transform="rotate(${r})" d="M0,-84 C26,-63 26,-32 0,-11 C-26,-32 -26,-63 0,-84Z"/>`).join('') + '</g></svg>')}">`;
  const drop = { element(el) { el.remove(); } };
  let r = new HTMLRewriter().on('head', { element(el) { el.prepend(`<meta charset="utf-8">${tags}`, { html: true }); } });
  for (const s of ['head > title', 'head > meta[charset]', 'head > meta[name="description"]', 'head > meta[name="robots"]', 'head > meta[name="referrer"]', 'head > meta[property^="og:"]', 'head > meta[name^="twitter:"]', 'head > link[rel="icon"]']) r = r.on(s, drop);
  return r.transform(response);
}

// ---------- Página privada do cliente ----------
export async function servePresentation(request, env, url) {
  if (url.pathname !== ROOT && !url.pathname.startsWith(ROOT + '/')) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método não permitido', { status: 405 });
  const m = url.pathname.match(/^\/apresentacoes\/([a-z0-9-]{1,60})\/([a-z0-9-]{1,60})(\/|\/capa\.(?:jpg|png))?$/);
  if (!m) return lockPage('Página não encontrada. Confira se o link foi copiado por inteiro.', 404);
  if (!m[3]) return Response.redirect(`${url.origin}${url.pathname}/${url.search}`, 301);
  const token = url.searchParams.get('t') || '';
  const invalid = () => lockPage('Este link não é válido ou foi desativado. Confira se ele foi copiado por inteiro ou peça um novo à Florêncio Comunicação.', 404);
  if (!/^[\w-]{30,100}$/.test(token)) return lockPage('Esta apresentação é acessada somente pelo link individual enviado pela Florêncio Comunicação.', 403);

  // A resposta é a mesma para link errado, revogado, arquivado ou de outra apresentação.
  const p = await env.DB.prepare(`SELECT p.*, l.id AS link_id, v.client_key FROM presentation_links l JOIN presentations p ON p.id = l.presentation_id
    LEFT JOIN presentation_versions v ON v.id = p.current_version_id AND v.presentation_id = p.id
    WHERE l.token = ? AND l.revoked_at IS NULL AND p.archived_at IS NULL AND p.client_slug = ? AND p.slug = ?`).bind(token, m[1], m[2]).first();
  if (!p || !p.client_key) return invalid();

  if (m[3] !== '/') {
    const obj = p.cover_key && await storage(env).get(p.cover_key);
    if (!obj) return new Response('Não encontrado', { status: 404 });
    return new Response(obj.body, { headers: { 'content-type': p.cover_type, 'cache-control': 'private, max-age=3600', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } });
  }
  const obj = await storage(env).get(p.client_key);
  if (!obj) return lockPage('Não foi possível abrir a apresentação agora. Tente de novo em instantes.', 503);
  if (request.method === 'GET' && !BOTS.test(request.headers.get('user-agent') || '')) {
    const now = nowIso();
    await env.DB.prepare('UPDATE presentation_links SET views = views + 1, first_viewed_at = COALESCE(first_viewed_at, ?), last_viewed_at = ? WHERE id = ?').bind(now, now, p.link_id).run();
  }
  return withMeta(new Response(obj.body, { headers: pageHeaders() }), p, { origin: appOrigin(env, url), token });
}

// ---------- Arquivos enviados pela equipe ----------
async function readHtml(file, label) {
  if (!file || typeof file === 'string' || !file.size) return null;
  if (file.size > MAX_HTML_MB * 1048576) fail(413, `${label}: o arquivo passa de ${MAX_HTML_MB} MB.`);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); } catch { fail(400, `${label}: o arquivo precisa ser um HTML em UTF-8.`); }
  if (!/<html[\s>]/i.test(text.slice(0, 5000))) fail(400, `${label}: envie o arquivo HTML completo (com a etiqueta <html>).`);
  if (!/<head[\s>]/i.test(text)) text = text.replace(/<html[^>]*>/i, (x) => x + '<head>'); // o navegador fecha o <head> sozinho
  const bytes = new TextEncoder().encode(text);
  return { text, bytes, hash: await sha(bytes) };
}

async function readCover(file) {
  if (!file || typeof file === 'string' || !file.size) return null;
  if (file.size > MAX_COVER_MB * 1048576) fail(413, `A imagem de compartilhamento passa de ${MAX_COVER_MB} MB.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : null;
  if (!type) fail(400, 'A imagem de compartilhamento precisa ser JPG ou PNG.');
  return { bytes, type, hash: await sha(bytes) };
}

// Sinais de conteúdo administrativo na versão que o cliente vai abrir.
function internalSigns(text) {
  const out = [];
  if (/data:text\/csv/i.test(text)) out.push('um arquivo CSV embutido');
  if (/\/florencio-hub\//i.test(text)) out.push('um link para o Hub');
  if (/localizar no hub|t[ií]tulo no hub/i.test(text)) out.push('instruções internas de importação');
  return out;
}

async function saveFiles(env, user, p, form) {
  const client = await readHtml(form.get('client'), 'Versão do cliente');
  const internal = await readHtml(form.get('internal'), 'Versão completa da agência');
  const cover = await readCover(form.get('cover'));
  if (client && form.get('confirm') !== '1') {
    const signs = internalSigns(client.text);
    if (signs.length) fail(422, `A versão do cliente tem ${signs.join(', ')}.`, { signs });
  }
  const DB = env.DB;
  const now = nowIso();
  const last = await DB.prepare('SELECT * FROM presentation_versions WHERE presentation_id = ? ORDER BY number DESC LIMIT 1').bind(p.id).first();
  if (!client && !last) fail(400, 'Envie o HTML que o cliente vai ver.');
  const put = async (kind, f, type) => {
    const key = `apresentacoes/${p.client_id}/${p.id}/${kind}-${f.hash.slice(0, 20)}`;
    await storage(env).put(key, f.bytes, { httpMetadata: { contentType: type } });
    return key;
  };
  const fields = { updated_at: now };
  if (cover) { fields.cover_key = await put('capa', cover, cover.type); fields.cover_type = cover.type; }
  if (client || internal) {
    const v = {
      id: uid(), number: (last?.number || 0) + 1,
      client_key: client ? await put('cliente', client, 'text/html') : last.client_key, client_size: client ? client.bytes.length : last.client_size, client_sha256: client ? client.hash : last.client_sha256,
      internal_key: internal ? await put('interna', internal, 'text/html') : last?.internal_key || null, internal_size: internal ? internal.bytes.length : last?.internal_size || 0, internal_sha256: internal ? internal.hash : last?.internal_sha256 || null,
    };
    await DB.prepare('INSERT INTO presentation_versions (id, presentation_id, number, client_key, client_size, client_sha256, internal_key, internal_size, internal_sha256, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(v.id, p.id, v.number, v.client_key, v.client_size, v.client_sha256, v.internal_key, v.internal_size, v.internal_sha256, user.id, now).run();
    fields.current_version_id = v.id;
  }
  await updateRow(DB, 'presentations', p.id, fields);
}

function parseFields(get, partial) {
  const f = {};
  const has = (k) => get(k) !== undefined && get(k) !== null;
  if (!partial || has('title')) { f.title = str(get('title') || '', 160).trim(); if (!f.title) fail(400, 'Informe o título.'); }
  if (!partial || has('description')) f.description = str(get('description') || '', 300).trim();
  for (const k of ['period_start', 'period_end']) {
    if (partial && !has(k)) continue;
    const v = get(k) || '';
    if (v && !isDate(v)) fail(400, 'Período inválido.');
    f[k] = v || null;
  }
  if (f.period_start && f.period_end && f.period_end < f.period_start) fail(400, 'O fim do período vem antes do início.');
  return f;
}

function readSlug(v, label) {
  const s = slugify(v);
  if (!SLUG.test(s)) fail(400, `${label}: use letras, números e hífens.`);
  return s;
}

const linkUrl = (env, url, p, token) => `${appOrigin(env, url)}${ROOT}/${p.client_slug}/${p.slug}/?t=${token}`;
const presOut = (p) => ({
  id: p.id, client_id: p.client_id, client_slug: p.client_slug, slug: p.slug, title: p.title, description: p.description, period_start: p.period_start, period_end: p.period_end,
  has_cover: !!p.cover_key, archived: !!p.archived_at, created_at: p.created_at, updated_at: p.updated_at, current_version_id: p.current_version_id,
});

// ---------- Rotas do Hub (só equipe; mudanças só administradoras) ----------
export async function presentationRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  if (!/^\/(presentations|presentation-links)(\/|$)/.test(path) && !/^\/clients\/[\w-]+\/presentations$/.test(path)) return null;
  requireTeam(user);
  const DB = env.DB;
  let m;

  if (path === '/presentations' && method === 'GET') {
    const clientId = url.searchParams.get('client') || '';
    if (!canSeeClient(user, clientId)) notFound();
    const { results } = await DB.prepare(`SELECT p.*, v.number AS version,
      (SELECT COUNT(*) FROM presentation_links l WHERE l.presentation_id = p.id AND l.revoked_at IS NULL) AS links,
      (SELECT SUM(views) FROM presentation_links l WHERE l.presentation_id = p.id) AS views
      FROM presentations p LEFT JOIN presentation_versions v ON v.id = p.current_version_id WHERE p.client_id = ? ORDER BY p.archived_at IS NOT NULL, p.created_at DESC`).bind(clientId).all();
    return json({ presentations: results.map((p) => ({ ...presOut(p), version: p.version || 0, links: p.links, views: p.views || 0 })) });
  }

  if ((m = path.match(/^\/clients\/([\w-]+)\/presentations$/)) && method === 'POST') {
    requireAdmin(user);
    const client = await DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(m[1]).first();
    if (!client) notFound();
    const form = await request.formData().catch(() => fail(400, 'Envio inválido.'));
    const f = parseFields((k) => form.get(k), false);
    const used = await DB.prepare('SELECT client_slug FROM presentations WHERE client_id = ? ORDER BY created_at DESC LIMIT 1').bind(client.id).first();
    const p = { id: uid(), client_id: client.id, client_slug: readSlug(form.get('client_slug') || used?.client_slug || client.name, 'Endereço do cliente'), slug: readSlug(form.get('slug') || f.title, 'Endereço da apresentação'), ...f };
    // O endereço de um cliente não pode ser usado por outro.
    if (await DB.prepare('SELECT 1 FROM presentations WHERE client_slug = ? AND client_id != ?').bind(p.client_slug, client.id).first()) fail(409, 'Este endereço já é de outro cliente.');
    if (await DB.prepare('SELECT 1 FROM presentations WHERE client_slug = ? AND slug = ?').bind(p.client_slug, p.slug).first()) fail(409, 'Este cliente já tem uma apresentação neste endereço. Escolha outro.');
    const now = nowIso();
    await DB.prepare('INSERT INTO presentations (id, client_id, client_slug, slug, title, description, period_start, period_end, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(p.id, p.client_id, p.client_slug, p.slug, p.title, p.description, p.period_start, p.period_end, user.id, now, now).run();
    try { await saveFiles(env, user, p, form); } catch (e) {
      await DB.prepare('DELETE FROM presentations WHERE id = ? AND current_version_id IS NULL').bind(p.id).run(); // não deixa cadastro sem arquivo
      throw e;
    }
    return json({ ok: true, id: p.id });
  }

  if ((m = path.match(/^\/presentation-links\/([\w-]+)\/revoke$/)) && method === 'POST') {
    requireAdmin(user);
    const r = await DB.prepare('UPDATE presentation_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL').bind(nowIso(), user.id, m[1]).run();
    if (!r.meta?.changes) notFound();
    return json({ ok: true });
  }

  if (!(m = path.match(/^\/presentations\/([\w-]+)(?:\/(files|links|ver|capa))?$/))) return null;
  const p = await DB.prepare('SELECT p.*, c.name AS client_name FROM presentations p JOIN clients c ON c.id = p.client_id WHERE p.id = ?').bind(m[1]).first();
  if (!p || !canSeeClient(user, p.client_id)) notFound();

  if (!m[2] && method === 'GET') {
    const [vs, ls] = await DB.batch([
      DB.prepare('SELECT v.*, u.name AS user_name FROM presentation_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.presentation_id = ? ORDER BY v.number DESC').bind(p.id),
      DB.prepare('SELECT l.*, u.name AS user_name FROM presentation_links l LEFT JOIN users u ON u.id = l.created_by WHERE l.presentation_id = ? ORDER BY l.created_at DESC').bind(p.id),
    ]);
    return json({
      presentation: { ...presOut(p), client_name: p.client_name, address: `${appOrigin(env, url)}${ROOT}/${p.client_slug}/${p.slug}/` },
      versions: vs.results.map((v) => ({ id: v.id, number: v.number, client_size: v.client_size, internal_size: v.internal_size, has_internal: !!v.internal_key, user_name: v.user_name || '', created_at: v.created_at, current: v.id === p.current_version_id })),
      links: ls.results.map((l) => ({ id: l.id, url: l.revoked_at ? null : linkUrl(env, url, p, l.token), views: l.views, last_viewed_at: l.last_viewed_at, user_name: l.user_name || '', created_at: l.created_at, revoked_at: l.revoked_at })),
    });
  }

  if (!m[2] && method === 'PATCH') {
    requireAdmin(user);
    const b = await body(request);
    const f = parseFields((k) => b[k], true);
    if (b.archived !== undefined) f.archived_at = b.archived ? (p.archived_at || nowIso()) : null;
    if (b.slug !== undefined && readSlug(b.slug, 'Endereço da apresentação') !== p.slug) {
      f.slug = readSlug(b.slug, 'Endereço da apresentação');
      if (await DB.prepare('SELECT 1 FROM presentations WHERE client_slug = ? AND slug = ? AND id != ?').bind(p.client_slug, f.slug, p.id).first()) fail(409, 'Este cliente já tem uma apresentação neste endereço.');
    }
    if (b.current_version_id !== undefined) {
      if (!await DB.prepare('SELECT 1 FROM presentation_versions WHERE id = ? AND presentation_id = ?').bind(b.current_version_id, p.id).first()) fail(400, 'Versão não encontrada.');
      f.current_version_id = b.current_version_id;
    }
    if (Object.keys(f).length) await updateRow(DB, 'presentations', p.id, { ...f, updated_at: nowIso() });
    return json({ ok: true });
  }

  if (m[2] === 'files' && method === 'POST') {
    requireAdmin(user);
    await saveFiles(env, user, p, await request.formData().catch(() => fail(400, 'Envio inválido.')));
    return json({ ok: true });
  }

  if (m[2] === 'links' && method === 'POST') {
    requireAdmin(user);
    if (p.archived_at) fail(409, 'Esta apresentação está arquivada. Reative antes de compartilhar.');
    const token = randomToken(32);
    const id = uid();
    await DB.prepare('INSERT INTO presentation_links (id, presentation_id, token, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, p.id, token, user.id, nowIso()).run();
    return json({ ok: true, id, url: linkUrl(env, url, p, token) });
  }

  if (m[2] === 'capa' && method === 'GET') {
    const obj = p.cover_key && await storage(env).get(p.cover_key);
    if (!obj) notFound();
    return new Response(obj.body, { headers: { 'content-type': p.cover_type, 'cache-control': 'private, max-age=60', 'x-content-type-options': 'nosniff' } });
  }

  // Visualização dentro do Hub, com o mesmo isolamento da página pública.
  if (m[2] === 'ver' && method === 'GET') {
    const v = await DB.prepare('SELECT * FROM presentation_versions WHERE presentation_id = ? AND id = ?').bind(p.id, url.searchParams.get('v') || p.current_version_id || '').first();
    const key = v && (url.searchParams.get('tipo') === 'interna' ? v.internal_key : v.client_key);
    const obj = key && await storage(env).get(key);
    if (!obj) notFound();
    return withMeta(new Response(obj.body, { headers: pageHeaders("'self'") }), p, { preview: true });
  }
  return null;
}
