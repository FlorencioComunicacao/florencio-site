// Planos e programação por cliente: um HTML (ex.: plano de ação comercial) que a equipe e o cliente
// abrem dentro do Hub. O que o plano guardaria no navegador (marcações, números) passa a ser
// guardado aqui, compartilhado entre todos que têm acesso.
import { fail, notFound, json, body, uid, nowIso, str, hex } from './lib.js';
import { requireUser, requireAdmin, canSeeClient, isTeam } from './auth.js';
import { storage } from './storage.js';

const MAX_HTML_MB = 15;
const MAX_STATE = 200000;
const KEY_RE = /^[\w.:\- ]{1,120}$/;

async function sha256Bytes(bytes) { return hex(await crypto.subtle.digest('SHA-256', bytes)); }

function planOut(p, names = {}) {
  return {
    id: p.id, client_id: p.client_id, title: p.title, period: p.period, filename: p.filename, size: p.size, sha256: p.sha256,
    visible_client: !!p.visible_client, archived: !!p.archived_at, created_at: p.created_at, updated_at: p.updated_at,
    state_updated_at: p.state_updated_at, state_updated_by: names[p.state_updated_by] || null,
  };
}

async function userNames(env, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const { results } = await env.DB.prepare(`SELECT id, name FROM users WHERE id IN (${list.map(() => '?').join(',')})`).bind(...list).all();
  return Object.fromEntries(results.map((r) => [r.id, r.name]));
}

// Quem pode abrir: equipe com acesso ao cliente; o próprio cliente, se o plano estiver visível e ativo.
async function loadPlan(env, user, id) {
  requireUser(user);
  const p = await env.DB.prepare('SELECT * FROM client_plans WHERE id = ?').bind(id).first();
  if (!p || !canSeeClient(user, p.client_id)) notFound();
  if (!isTeam(user) && (!p.visible_client || p.archived_at)) notFound();
  return p;
}

async function readHtml(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_HTML_MB * 1048576) fail(413, `O arquivo passa de ${MAX_HTML_MB} MB.`);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_HTML_MB * 1048576) fail(400, 'Arquivo vazio ou grande demais.');
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fail(400, 'O arquivo precisa ser um HTML em UTF-8.'); }
  if (!/<html[\s>]/i.test(text) || !/<body[\s>]/i.test(text)) fail(400, 'Envie o arquivo HTML completo (com <html> e <body>).');
  const filename = (decodeURIComponent(request.headers.get('x-filename') || 'plano.html').replace(/[^\w.\- ]+/g, '_').slice(0, 120)) || 'plano.html';
  const title = (text.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1] || '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return { bytes, text, filename, title, hash: await sha256Bytes(bytes) };
}

// Substitui o localStorage da página por um armazenamento compartilhado: lê o estado salvo no Hub
// e envia cada alteração para a tela do Hub (janela pai), que grava no servidor.
function storageShim(state) {
  const data = JSON.stringify(state).replace(/[<\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return `<script>(function(){var S=${data};var P=window.parent!==window?window.parent:null;var own=Object.prototype.hasOwnProperty;
function send(op,k,v){if(P)P.postMessage({fhPlan:1,op:op,key:k,value:v},'*');}
var store={getItem:function(k){k=String(k);return own.call(S,k)?S[k]:null;},setItem:function(k,v){k=String(k);v=String(v);S[k]=v;send('set',k,v);},
removeItem:function(k){k=String(k);delete S[k];send('remove',k);},clear:function(){S={};send('clear');},key:function(i){return Object.keys(S)[i]||null;}};
Object.defineProperty(store,'length',{get:function(){return Object.keys(S).length;}});
try{Object.defineProperty(window,'localStorage',{value:store,configurable:true});}catch(e){}
try{Object.defineProperty(window,'sessionStorage',{value:{getItem:function(){return null;},setItem:function(){},removeItem:function(){},clear:function(){},key:function(){return null;},length:0},configurable:true});}catch(e){}
})();</script>`;
}

export async function planRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  if (!path.startsWith('/plans') && !/^\/clients\/[\w-]+\/plans$/.test(path)) return null;
  const DB = env.DB;
  let m;

  // Lista: cliente vê os seus (visíveis); equipe filtra por cliente.
  if (path === '/plans' && method === 'GET') {
    requireUser(user);
    let rows;
    if (isTeam(user)) {
      const clientId = url.searchParams.get('client') || '';
      if (!clientId || !canSeeClient(user, clientId)) notFound();
      const all = url.searchParams.get('todos') === '1';
      ({ results: rows } = await DB.prepare(`SELECT * FROM client_plans WHERE client_id = ? ${all ? '' : 'AND archived_at IS NULL'} ORDER BY created_at DESC`).bind(clientId).all());
    } else {
      ({ results: rows } = await DB.prepare('SELECT * FROM client_plans WHERE client_id = ? AND visible_client = 1 AND archived_at IS NULL ORDER BY created_at DESC').bind(user.client_id).all());
    }
    const names = await userNames(env, rows.map((r) => r.state_updated_by));
    return json({ plans: rows.map((r) => planOut(r, names)) });
  }

  if ((m = path.match(/^\/clients\/([\w-]+)\/plans$/)) && method === 'POST') {
    requireAdmin(user);
    const client = await DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(m[1]).first();
    if (!client) notFound();
    const f = await readHtml(request);
    const id = uid();
    const key = `planos/${client.id}/${id}-${f.hash.slice(0, 16)}.html`;
    await storage(env).put(key, f.bytes, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
    const now = nowIso();
    const title = str(decodeURIComponent(request.headers.get('x-title') || ''), 160) || f.title || 'Plano';
    const period = str(decodeURIComponent(request.headers.get('x-period') || ''), 80);
    await DB.prepare('INSERT INTO client_plans (id, client_id, title, period, filename, storage_key, size, sha256, visible_client, state, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)')
      .bind(id, client.id, title, period, f.filename, key, f.bytes.length, f.hash, '{}', user.id, now, now).run();
    return json({ ok: true, id });
  }

  if ((m = path.match(/^\/plans\/([\w-]+)$/))) {
    const p = await loadPlan(env, user, m[1]);
    if (method === 'GET') {
      const names = await userNames(env, [p.state_updated_by]);
      const client = await DB.prepare('SELECT name FROM clients WHERE id = ?').bind(p.client_id).first();
      return json({ plan: { ...planOut(p, names), client_name: client?.name || '' } });
    }
    if (method === 'PATCH') {
      requireAdmin(user);
      const b = await body(request);
      const f = {};
      if (b.title !== undefined) { f.title = str(b.title, 160); if (!f.title) fail(400, 'Informe o título.'); }
      if (b.period !== undefined) f.period = str(b.period, 80);
      if (b.visible_client !== undefined) f.visible_client = b.visible_client ? 1 : 0;
      if (b.archived !== undefined) f.archived_at = b.archived ? (p.archived_at || nowIso()) : null;
      if (b.reset_state) { f.state = '{}'; f.state_updated_at = nowIso(); f.state_updated_by = user.id; }
      if (!Object.keys(f).length) return json({ ok: true });
      f.updated_at = nowIso();
      const keys = Object.keys(f);
      await DB.prepare(`UPDATE client_plans SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...keys.map((k) => f[k]), p.id).run();
      return json({ ok: true });
    }
  }

  // Troca o arquivo do plano (nova versão do HTML), mantendo o acompanhamento.
  if ((m = path.match(/^\/plans\/([\w-]+)\/arquivo$/)) && method === 'PUT') {
    requireAdmin(user);
    const p = await loadPlan(env, user, m[1]);
    const f = await readHtml(request);
    const key = `planos/${p.client_id}/${p.id}-${f.hash.slice(0, 16)}.html`;
    if (key !== p.storage_key) await storage(env).put(key, f.bytes, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
    await DB.prepare('UPDATE client_plans SET storage_key = ?, filename = ?, size = ?, sha256 = ?, updated_at = ? WHERE id = ?')
      .bind(key, f.filename, f.bytes.length, f.hash, nowIso(), p.id).run();
    return json({ ok: true });
  }

  // A página do plano, isolada (sem acesso à sessão do Hub) e só exibível dentro do próprio Hub.
  if ((m = path.match(/^\/plans\/([\w-]+)\/ver$/)) && method === 'GET') {
    const p = await loadPlan(env, user, m[1]);
    const obj = await storage(env).get(p.storage_key);
    if (!obj) notFound();
    let html = await new Response(obj.body).text();
    let state = {};
    try { state = JSON.parse(p.state || '{}'); } catch { /* */ }
    const shim = storageShim(state);
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + shim) : shim + html;
    return new Response(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "sandbox allow-scripts allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads; frame-ancestors 'self'",
        'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      },
    });
  }

  // Acompanhamento compartilhado (marcações e números do plano). Equipe e cliente podem alterar.
  if ((m = path.match(/^\/plans\/([\w-]+)\/estado$/)) && method === 'PUT') {
    const p = await loadPlan(env, user, m[1]);
    if (p.archived_at) fail(409, 'Este plano foi arquivado.');
    const b = await body(request);
    const op = b.op;
    const now = nowIso();
    let sql, args;
    if (op === 'clear') {
      sql = "UPDATE client_plans SET state = '{}', state_updated_at = ?, state_updated_by = ? WHERE id = ?";
      args = [now, user.id, p.id];
    } else {
      const key = String(b.key ?? '');
      if (!KEY_RE.test(key)) fail(400, 'Chave inválida.');
      const pathExpr = `$."${key}"`;
      if (op === 'set') {
        const value = String(b.value ?? '');
        if (value.length > MAX_STATE) fail(413, 'Dados grandes demais.');
        sql = `UPDATE client_plans SET state = json_set(state, ?, ?), state_updated_at = ?, state_updated_by = ?
               WHERE id = ? AND length(json_set(state, ?, ?)) <= ${MAX_STATE}`;
        args = [pathExpr, value, now, user.id, p.id, pathExpr, value];
      } else if (op === 'remove') {
        sql = 'UPDATE client_plans SET state = json_remove(state, ?), state_updated_at = ?, state_updated_by = ? WHERE id = ?';
        args = [pathExpr, now, user.id, p.id];
      } else fail(400, 'Operação inválida.');
    }
    const r = await DB.prepare(sql).bind(...args).run();
    if (!r.meta?.changes) fail(413, 'O acompanhamento deste plano passou do tamanho permitido.');
    return json({ ok: true, state_updated_at: now, state_updated_by: user.name });
  }

  return null;
}
