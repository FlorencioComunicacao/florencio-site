// Dados da agência dona desta cópia do Hub: nome, contato, cores e símbolo.
// Cada agência que compra o Hub preenche isto em Configurações da agência; nada da Florêncio fica fixo no código.
import { body, fail, json, nowIso } from './lib.js';
import { requireAdmin } from './auth.js';

// Valores de uma cópia nova, antes de a agência preencher os dela.
export const AGENCY_DEFAULTS = {
  nome: 'Sua agência',
  curto: 'Agência',
  genero: 'a', // a: "da Agência", "à Agência"; o: "do Studio", "ao Studio"
  hub: '',
  slogan: '',
  whatsapp: '',
  email: '',
  site: '',
  cor: '#0F3D3E',
  destaque: '#9CCBC3',
  simbolo: 'inicial', // flor (símbolo da Florêncio) | logo | inicial
  logo: '',
};

const LOGO_MAX = 200 * 1024; // caracteres do data URL
const HEX = /^#[0-9a-f]{6}$/i;
let cache = null; // { at, data }: guardado por 30 s em cada cópia do Worker

export function cleanAgency(b) {
  const s = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const a = {};
  a.nome = s(b.nome, 80);
  if (a.nome.length < 2) fail(400, 'Escreva o nome da agência.');
  a.curto = s(b.curto, 30) || a.nome.split(' ')[0];
  a.genero = b.genero === 'o' ? 'o' : 'a';
  a.hub = s(b.hub, 40);
  a.slogan = s(b.slogan, 90);
  a.whatsapp = String(b.whatsapp || '').replace(/\D/g, '').slice(0, 15);
  if (a.whatsapp && a.whatsapp.length < 10) fail(400, 'Confira o WhatsApp: use DDI + DDD + número, como 5517999998888.');
  a.email = s(b.email, 120).toLowerCase();
  if (a.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email)) fail(400, 'Confira o e-mail de contato.');
  a.site = s(b.site, 200);
  if (a.site && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(a.site)) fail(400, 'O site precisa começar com https://');
  a.cor = HEX.test(b.cor) ? b.cor : AGENCY_DEFAULTS.cor;
  a.destaque = HEX.test(b.destaque) ? b.destaque : AGENCY_DEFAULTS.destaque;
  a.logo = String(b.logo || '');
  if (a.logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(a.logo) || a.logo.length > LOGO_MAX)) fail(400, 'Use um logo PNG, JPG ou WebP de até 150 KB.');
  a.simbolo = ['flor', 'logo', 'inicial'].includes(b.simbolo) ? b.simbolo : 'inicial';
  if (a.simbolo === 'logo' && !a.logo) a.simbolo = 'inicial';
  return a;
}

// Completa com os padrões e calcula o nome do Hub.
function finish(saved) {
  const a = { ...AGENCY_DEFAULTS, ...(saved || {}) };
  a.hub = a.hub || `${a.curto} Hub`;
  a.configurada = !!saved;
  return a;
}

export async function getAgency(env) {
  if (cache && Date.now() - cache.at < 30000) return cache.data;
  let saved = null;
  try {
    const row = await env.DB.prepare('SELECT data FROM agency_settings WHERE id = 1').first();
    if (row) saved = JSON.parse(row.data);
  } catch { /* tabela ainda não criada: usa os padrões */ }
  cache = { at: Date.now(), data: finish(saved) };
  return cache.data;
}

// Concordância com o nome da agência: "da Florêncio", "à Florêncio", "A Florêncio".
export const da = (a, full) => `${a.genero === 'o' ? 'do' : 'da'} ${full ? a.nome : a.curto}`;
export const aA = (a, full) => `${a.genero === 'o' ? 'ao' : 'à'} ${full ? a.nome : a.curto}`;
export const pela = (a, full) => `${a.genero === 'o' ? 'pelo' : 'pela'} ${full ? a.nome : a.curto}`;
export const com = (a, full) => `com ${a.genero === 'o' ? 'o' : 'a'} ${full ? a.nome : a.curto}`;
export const art = (a, full) => `${a.genero === 'o' ? 'O' : 'A'} ${full ? a.nome : a.curto}`;
export const waLink = (a, text) => (a.whatsapp ? `https://wa.me/${a.whatsapp}${text ? '?text=' + encodeURIComponent(text) : ''}` : '');
export const waShow = (a) => {
  const d = a.whatsapp;
  if (!d) return '';
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+55 ${m[1]} ${m[2]}-${m[3]}` : '+' + d;
};
// Como falar com a agência, para textos de ajuda e aviso de privacidade.
export const contato = (a) => (a.whatsapp ? `pelo WhatsApp ${waShow(a)}` : a.email ? `pelo e-mail ${a.email}` : `falando ${com(a, true)}`);

export async function agencyRoutes(ctx) {
  const { request, env, path, method, user } = ctx;
  if (path !== '/agencia') return null;
  // Público: nome, contato e marca aparecem também na tela de entrada e nas páginas de proposta.
  if (method === 'GET') return json({ agencia: await getAgency(env) });
  if (method === 'PUT') {
    requireAdmin(user);
    const a = cleanAgency(await body(request));
    await env.DB.prepare(`INSERT INTO agency_settings (id, data, updated_at, updated_by) VALUES (1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(JSON.stringify(a), nowIso(), user.id).run();
    cache = null;
    return json({ agencia: await getAgency(env) });
  }
  return null;
}

// ---------- Marca em páginas do servidor (bloqueio, conexão do Instagram, favicon) ----------
export const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PETALS = (len = 96) => [0, 60, 120, 180, 240, 300].map((r) => `<path transform="rotate(${r})" d="M0,-${len} C${len * .31},-${len * .75} ${len * .31},-${len * .375} 0,-${len * .125} C-${len * .31},-${len * .375} -${len * .31},-${len * .75} 0,-${len}Z"/>`).join('');
const initial = (a) => (a.curto || a.nome || '?').trim().charAt(0).toUpperCase();

// Símbolo da agência em HTML: a flor (Florêncio), o logo enviado ou a inicial do nome.
export function markHtml(a, size = 54) {
  if (a.simbolo === 'logo' && a.logo) return `<img src="${escHtml(a.logo)}" alt="" style="height:${size}px;width:auto;max-width:${size * 3}px;object-fit:contain">`;
  if (a.simbolo === 'flor') return `<svg viewBox="-100 -100 200 200" width="${size}" height="${size}" aria-hidden="true" style="fill:${a.destaque}">${PETALS()}</svg>`;
  return `<span aria-hidden="true" style="display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:50%;background:${a.destaque};color:${a.cor};font-weight:700;font-size:${Math.round(size * .48)}px">${escHtml(initial(a))}</span>`;
}

// Ícone da aba (favicon) em SVG, nas cores da agência.
export function faviconData(a) {
  const inner = a.simbolo === 'flor'
    ? `<g fill="${a.destaque}">${PETALS(84)}</g>`
    : `<text x="0" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="120" fill="${a.destaque}">${escHtml(initial(a))}</text>`;
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-110 -110 220 220"><rect x="-110" y="-110" width="220" height="220" rx="48" fill="${a.cor}"/>${inner}</svg>`);
}

// Página curta de aviso (link inválido, expirado, conectado...) com a marca da agência.
export function brandedPage(a, { title, heading, message, link = null, status = 200, headers = {} }) {
  const wa = waLink(a);
  const action = link || (wa ? { href: wa, label: `Falar ${com(a)}` } : null);
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escHtml(title)} · ${escHtml(a.nome)}</title>
<link rel="icon" href="${faviconData(a)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:${a.cor};color:#F7F5F1;font:16px/1.6 Montserrat,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;padding:24px;box-sizing:border-box}main{max-width:440px;text-align:center}h1{font-size:22px;margin:16px 0 8px}p{color:rgba(247,245,241,.82);margin:0 0 18px}a{color:#fff;display:inline-block;border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:10px 20px;text-decoration:none;font-weight:600}a:hover{background:rgba(255,255,255,.1)}</style></head>
<body><main>${markHtml(a)}<h1>${escHtml(heading || a.nome)}</h1><p>${escHtml(message)}</p>${action ? `<a href="${escHtml(action.href)}"${/^https:\/\/wa\.me\//.test(action.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escHtml(action.label)}</a>` : ''}</main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
}

// Instruções da IA: {{AGENCIA}} vira o nome da agência e {{IA}} o nome da IA (ex.: "IA Florêncio").
export async function brandPrompt(env, text) {
  const a = await getAgency(env);
  return String(text).replaceAll('{{AGENCIA}}', a.nome).replaceAll('{{IA}}', `IA ${a.curto}`);
}

// ---------- Cores da tela ----------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexOf = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => hexOf(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));

// Variáveis de cor do hub.css a partir das duas cores da agência. Vazio quando são as cores originais.
export function themeCss(a) {
  if (a.cor.toLowerCase() === AGENCY_DEFAULTS.cor.toLowerCase() && a.destaque.toLowerCase() === AGENCY_DEFAULTS.destaque.toLowerCase()) return '';
  const ink = mix(a.cor, '#000000', .72);
  return `:root{--petroleo:${a.cor};--petroleo-light:${mix(a.cor, '#ffffff', .14)};--ink:${ink};--ink-2:${mix(a.cor, '#000000', .55)};--mint:${a.destaque};--mint-soft:${mix(a.destaque, '#ffffff', .72)}}`;
}
export const inkOf = (a) => (themeCss(a) ? mix(a.cor, '#000000', .72) : '#041314');
