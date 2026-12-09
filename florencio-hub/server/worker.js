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

const SECURITY_HEADERS = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

export default {
  async fetch(request, env, exec) {
    const url = new URL(request.url);
    const p = url.pathname;

    if (p === BASE) return Response.redirect(`${url.origin}${BASE}/${url.search}`, 301);
    if (p.startsWith(API + '/')) return handleApi(request, env, url, exec);
    if (p.startsWith(BASE + '/')) return handleApp(request, env, url);
    // Propostas publicadas pelo Hub (ex.: /catanho/). Só chega aqui o que não é arquivo estático do site.
    const proposal = await servePublicPage(request, env, url);
    if (proposal) return proposal;
    return env.ASSETS.fetch(request);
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
    const ctx = { request, env, url, path, method, user, exec };
    for (const routes of [publicRoutes, authRoutes, proposalRoutes, planRoutes, agendaRoutes, fileRoutes, dataRoutes, demoRoutes, marketingRoutes]) {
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

async function handleApp(request, env, url) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método não permitido', { status: 405 });
  let res = await env.ASSETS.fetch(request);
  const last = url.pathname.split('/').pop();
  if (res.status === 404 && !last.includes('.')) {
    // Rotas internas do aplicativo (ex.: /florencio-hub/aprovar/...): entrega o index.html.
    res = await env.ASSETS.fetch(new Request(`${url.origin}${BASE}/`, { headers: request.headers }));
  }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  if ((out.headers.get('content-type') || '').includes('text/html')) out.headers.set('cache-control', 'no-cache');
  return out;
}
