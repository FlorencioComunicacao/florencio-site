// Florêncio Hub — ponto de entrada do Worker da Cloudflare.
// O site institucional continua estático; este código só atende /florencio-hub/*.
import { BASE, API, HttpError, json } from './lib.js';
import { loadUser, authRoutes } from './auth.js';
import { dataRoutes } from './data.js';
import { fileRoutes } from './files.js';
import { demoRoutes } from './demo.js';
import { marketingRoutes } from './marketing.js';
import { publicRoutes, proposalRoutes, servePublicPage } from './proposals.js';
import { planRoutes } from './plans.js';
import { agendaRoutes } from './agenda.js';
import { handleMcp, tokenRoutes } from './mcp.js';
import { instagramRoutes, syncDue } from './instagram.js';
import { analysisRoutes, weeklyAnalyses } from './analysis.js';
import { editRoutes } from './edicao.js';
import { importRoutes } from './importar.js';
import { noticeRoutes, dailyNotices } from './avisos.js';
import { presentationRoutes, servePresentation } from './apresentacoes.js';
import { assistantRoutes } from './assistente.js';
import { publishRoutes, publishDue } from './publicar.js';
import { artRoutes } from './arte.js';
import { financeRoutes } from './financeiro.js';
import { agencyRoutes, getAgency, faviconData, themeCss, inkOf, escHtml } from './agencia.js';
import { marketRoutes, marketDaily } from './mercado.js';
import { agentRoutes } from './colaboradores.js';
import { memoryRoutes } from './memoria.js';
import { aiAccessRoutes } from './ia.js';
import { dailyRoutine, routineRoutes } from './rotina.js';
import { intelRoutes } from './inteligencia.js';
import { radarTick } from './intel-motor.js';

const SECURITY_HEADERS = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  // Microfone só no próprio Hub (gestor de projetos IA por áudio).
  'permissions-policy': 'camera=(), microphone=(self), geolocation=()',
};

const RADAR_CRONS = ['0 11,17 * * *', '*/2 * * * *'];

export default {
  async fetch(request, env, exec) {
    const url = new URL(request.url);
    const p = url.pathname;
    // No ar, só HTTPS (login, propostas e links privados). Endereço local continua em http.
    if (url.protocol === 'http:' && !/^(localhost$|[\d.]+$|\[)/.test(url.hostname)) { url.protocol = 'https:'; return Response.redirect(url.href, 308); }

    if (p === BASE) return Response.redirect(`${url.origin}${BASE}/${url.search}`, 301);
    if (p.startsWith(API + '/')) return handleApi(request, env, url, exec);
    // Conector para assistentes de IA (Muse da Meta e outros clientes MCP).
    if (p === BASE + '/mcp' || p.startsWith(BASE + '/mcp/')) {
      try { return await handleMcp(request, env, url); } catch (e) { console.error('MCP', e && e.stack); return json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Erro no servidor.' } }, 500); }
    }
    if (p.startsWith(BASE + '/')) return handleApp(request, env, url);
    // Apresentações de clientes, por link privado (ex.: /apresentacoes/catanho/planejamento-2027/?t=…).
    const presentation = await servePresentation(request, env, url);
    if (presentation) return presentation;
    // Propostas publicadas pelo Hub (ex.: /catanho/). Só chega aqui o que não é arquivo estático do site.
    const proposal = await servePublicPage(request, env, url);
    if (proposal) return proposal;
    return env.ASSETS.fetch(request);
  },

  // A cada 10 minutos: resumo do dia no celular. De hora em hora: números do Instagram (uma conta por rodada), às segundas a análise da IA
  // e, às 9h e às 14h, o radar do mercado.
  // Radar de Inteligência: 11h e 17h UTC (8h e 14h em Brasília) e a cada 2 minutos, para terminar o que começou e respeitar horários mudados na tela.
  async scheduled(event, env, ctx) {
    if (RADAR_CRONS.includes(event.cron)) return ctx.waitUntil(radarTick(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('Radar de Inteligência', e && e.stack)));
    if (event.cron !== '17 * * * *') {
      ctx.waitUntil(publishDue(env, ctx).catch((e) => console.error('Publicação', e && e.stack)));
      ctx.waitUntil(dailyRoutine(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('Rotina da equipe', e && e.stack)));
      return ctx.waitUntil(dailyNotices(env, new Date(event.scheduledTime || Date.now())).catch((e) => console.error('Avisos', e && e.stack)));
    }
    ctx.waitUntil(syncDue(env).then(() => weeklyAnalyses(env)));
    ctx.waitUntil(marketDaily(env).catch((e) => console.error('Radar', e && e.stack)));
  },
};

async function handleApi(request, env, url, exec) {
  const method = request.method;
  const path = url.pathname.slice(API.length);
  try {
    if (!['GET', 'HEAD'].includes(method)) {
      // Proteção contra requisições de outros sites (CSRF): exige cabeçalho próprio e mesma origem.
      const origin = request.headers.get('origin');
      if (request.headers.get('x-fh') !== '1' || (origin && origin !== url.origin)) {
        return json({ error: 'Requisição recusada.' }, 403);
      }
    }
    const user = await loadUser(request, env);
    // Quem fez o pedido: a conta paga de IA vale só para a dona dela (server/ia.js).
    if (user?.role === 'admin') env = Object.assign(Object.create(env), { AI_USER: user.id });
    const ctx = { request, env, url, path, method, user, exec };
    for (const routes of [agencyRoutes, financeRoutes, marketRoutes, intelRoutes, agentRoutes, routineRoutes, memoryRoutes, aiAccessRoutes, publicRoutes, publishRoutes, authRoutes, noticeRoutes, proposalRoutes, planRoutes, agendaRoutes, tokenRoutes, editRoutes, importRoutes, presentationRoutes, analysisRoutes, instagramRoutes, fileRoutes, dataRoutes, demoRoutes, marketingRoutes, assistantRoutes, artRoutes]) {
      const res = await routes(ctx);
      if (res) return res;
    }
    return json({ error: 'Rota não encontrada.' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
    const msg = String(e && e.message || e);
    console.error('Erro no Hub:', method, path, msg, e && e.stack);
    if (msg.includes('no such table')) {
      return json({ error: 'O banco do Hub ainda não foi preparado. Rode as migrações (veja o README).' }, 503);
    }
    return json({ error: 'Algo deu errado no servidor. Tente de novo em instantes.' }, 500);
  }
}

// Nome, cores e símbolo da agência no index.html, antes de o JavaScript carregar (sem piscar a marca errada).
async function brandHtml(res, env) {
  if (typeof HTMLRewriter === 'undefined') return res;
  const a = await getAgency(env);
  const flor = a.simbolo === 'flor';
  const data = JSON.stringify(a).replace(/</g, '\\u003c');
  const css = themeCss(a);
  const out = new Response(res.body, res);
  out.headers.delete('etag');
  out.headers.delete('content-length');
  return new HTMLRewriter()
    .on('title', { element: (el) => el.setInnerContent(a.hub) })
    .on('meta[name="apple-mobile-web-app-title"]', { element: (el) => el.setAttribute('content', a.hub) })
    .on('meta[name="theme-color"]', { element: (el) => el.setAttribute('content', inkOf(a)) })
    .on('link[rel="icon"]', { element: (el) => { if (!flor) el.setAttribute('href', faviconData(a)); } })
    .on('head', { element: (el) => el.append(`<script>window.FH_AGENCIA=${data}</script>${css ? `<style>${css}</style>` : ''}`, { html: true }) })
    // A abertura com a flor é da Florêncio; as outras agências entram direto.
    .on('#abertura', { element: (el) => { if (flor) el.setAttribute('aria-label', `Abrindo o ${escHtml(a.hub)}`); else el.remove(); } })
    .on('.ab-nome', { element: (el) => el.setInnerContent(a.curto) })
    .on('noscript', { element: (el) => el.setInnerContent(`<style>.abertura { display: none; }</style>Ative o JavaScript para usar o ${escHtml(a.hub)}.`, { html: true }) })
    .transform(out);
}

// Arquivos versionados: /florencio-hub/v/<versão>/js/app.js serve js/app.js com cache longo.
// A versão muda a cada publicação, então o navegador guarda os arquivos e só baixa de novo quando há deploy.
const VERSIONED = /^\/florencio-hub\/v\/[\w-]{1,64}\/((?:js|css|img)\/[\w./-]+)$/;

function assetVersion(env, url) {
  if (['localhost', '127.0.0.1'].includes(url.hostname)) return ''; // no desenvolvimento, sempre o arquivo novo
  return ((env.CF_VERSION && env.CF_VERSION.id) || '').replace(/[^\w-]/g, '').slice(0, 64);
}

async function handleApp(request, env, url) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método não permitido', { status: 405 });
  const vm = url.pathname.match(VERSIONED);
  if (vm && !vm[1].includes('..')) {
    const res = await env.ASSETS.fetch(new Request(`${url.origin}${BASE}/${vm[1]}`, { method: request.method, headers: request.headers }));
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    if (res.ok) out.headers.set('cache-control', 'public, max-age=31536000, immutable');
    return out;
  }
  // Manifesto do app (nome que aparece ao instalar no celular) com o nome da agência.
  if (url.pathname === BASE + '/manifest.webmanifest') {
    const a = await getAgency(env);
    const base = await (await env.ASSETS.fetch(request)).json();
    return new Response(JSON.stringify({ ...base, name: a.hub, short_name: a.hub.slice(0, 24), background_color: inkOf(a), theme_color: inkOf(a) }),
      { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache', ...SECURITY_HEADERS } });
  }
  let res = await env.ASSETS.fetch(request);
  const last = url.pathname.split('/').pop();
  if (res.status === 404 && !last.includes('.')) {
    // Rotas internas do aplicativo (ex.: /florencio-hub/aprovar/...): entrega o index.html.
    res = await env.ASSETS.fetch(new Request(`${url.origin}${BASE}/`, { headers: request.headers }));
  }
  let out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if (url.pathname === BASE + '/sw.js') out.headers.set('cache-control', 'no-cache');
  if ((out.headers.get('content-type') || '').includes('text/html')) {
    out.headers.set('cache-control', 'no-cache');
    out = await brandHtml(out, env);
    const ver = assetVersion(env, url);
    if (ver && res.ok && typeof HTMLRewriter !== 'undefined') {
      const v = `${BASE}/v/${ver}/`;
      out.headers.delete('etag');
      out = new HTMLRewriter()
        .on('link[rel="stylesheet"][href="css/hub.css"]', { element: (el) => el.setAttribute('href', v + 'css/hub.css') })
        .on('script[type="module"][src="js/app.js"]', { element: (el) => el.setAttribute('src', v + 'js/app.js') })
        .on('head', { element: (el) => el.append(['ui', 'api', 'state'].map((m) => `<link rel="modulepreload" href="${v}js/${m}.js">`).join(''), { html: true }) })
        .transform(out);
    }
  }
  return out;
}
