// Avisos no celular (Web Push): resumo do dia, conteúdo para aprovar, decisões e comentários.
// Sem serviço externo contratado: o Hub cifra a mensagem (RFC 8291) e entrega ao serviço de avisos do próprio aparelho.
import { BASE, fail, json, body, uid, nowIso, str, b64url, localParts } from './lib.js';
import { requireUser } from './auth.js';
import { today, generateRoutineTasks } from './data.js';
import { readyToday } from './rotina.js';
import { getAgency } from './agencia.js';

const enc = new TextEncoder();
// Contato que os serviços de aviso (Apple, Google) exigem: o endereço do próprio Hub.
const SITE = 'https://hub.invalid';
const MAX_DEVICES = 8;
const PER_RUN = 3; // pessoas por rodada (o agendador roda a cada 10 minutos)

// Só aceita endereços dos serviços de avisos dos navegadores (evita usar o Hub para chamar outros sites).
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
function validEndpoint(env, endpoint) {
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  if (env.PUSH_TEST === '1' && ['127.0.0.1', 'localhost'].includes(u.hostname)) return true; // só em testes locais
  return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
}

const fromB64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

// ---------- Chave do Hub (VAPID) ----------
async function vapid(env) {
  const read = () => env.DB.prepare("SELECT value FROM app_keys WHERE name = 'vapid'").first();
  let row = await read();
  if (!row) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const value = JSON.stringify({ jwk: await crypto.subtle.exportKey('jwk', pair.privateKey), pub: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))) });
    await env.DB.prepare("INSERT OR IGNORE INTO app_keys (name, value, created_at) VALUES ('vapid', ?, ?)").bind(value, nowIso()).run();
    row = await read(); // se duas requisições criarem ao mesmo tempo, vale a primeira
  }
  return JSON.parse(row.value);
}

async function authorization(keys, endpoint) {
  const part = (o) => b64url(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE })}`;
  const { kty, crv, x, y, d } = keys.jwk;
  const key = await crypto.subtle.importKey('jwk', { kty, crv, x, y, d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
  return `vapid t=${head}.${b64url(sig)}, k=${keys.pub}`;
}

// ---------- Cifra da mensagem (aes128gcm) ----------
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}
export async function encrypt(text, p256dh, authSecret) {
  const theirs = fromB64(p256dh);
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const ikm = await hkdf(fromB64(authSecret), shared, concat(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(text), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, data); // sal, tamanho do registro (4096), chave, dados
}

// ---------- Envio ----------
async function deliver(env, keys, sub, payload) {
  try {
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { authorization: await authorization(keys, sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '43200', urgency: 'normal' },
      body: await encrypt(payload, sub.p256dh, sub.auth),
      redirect: 'manual',
    });
    if (res.ok) { await env.DB.prepare('UPDATE push_subscriptions SET fails = 0, last_ok_at = ? WHERE id = ?').bind(nowIso(), sub.id).run(); return true; }
    // 404/410: a pessoa desligou os avisos ou removeu o aplicativo. Outras falhas repetidas também liberam o registro.
    if (res.status === 404 || res.status === 410 || sub.fails >= 9) await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(sub.id).run();
    else await env.DB.prepare('UPDATE push_subscriptions SET fails = fails + 1 WHERE id = ?').bind(sub.id).run();
    console.error('Aviso recusado', res.status, new URL(sub.endpoint).hostname);
  } catch (e) { console.error('Aviso não enviado', String(e && e.message || e)); }
  return false;
}

async function push(env, subs, { title, body: text = '', url = '', tag = '', badge }) {
  if (!subs.length) return 0;
  const keys = await vapid(env);
  const cut = (s, n) => { const v = String(s).replace(/\s+/g, ' ').trim(); return v.length > n ? v.slice(0, n - 1) + '…' : v; };
  const payload = JSON.stringify({ title: cut(title, 90), body: cut(text, 220), url: `${BASE}/${url}`, tag, badge });
  const done = await Promise.all(subs.map((s) => deliver(env, keys, s, payload)));
  return done.filter(Boolean).length;
}

// Um aviso nunca pode atrapalhar a ação que o gerou (aprovar, comentar…): roda depois da resposta e engole erros.
async function later(ctx, fn) {
  const run = fn().catch((e) => console.error('Aviso:', e && e.stack));
  if (ctx.exec?.waitUntil) ctx.exec.waitUntil(run); else await run;
}
const SUBS = `SELECT s.* FROM push_subscriptions s JOIN users u ON u.id = s.user_id LEFT JOIN notify_prefs p ON p.user_id = u.id
  WHERE u.active = 1 AND u.deleted_at IS NULL AND COALESCE(p.events, 1) = 1 AND u.id != ?`;

export const notifyClient = (ctx, clientId, msg) => later(ctx, async () => {
  const { results } = await ctx.env.DB.prepare(`${SUBS} AND u.role = 'cliente' AND u.client_id = ?`).bind(ctx.user.id, clientId).all();
  await push(ctx.env, results, msg);
});
export const notifyTeam = (ctx, clientId, msg) => later(ctx, async () => {
  const { results } = await ctx.env.DB.prepare(`${SUBS} AND (u.role = 'admin' OR (u.role = 'equipe' AND u.id IN (SELECT user_id FROM client_team WHERE client_id = ?)))`).bind(ctx.user.id, clientId).all();
  await push(ctx.env, results, msg);
});

// Aviso para a direção gerado pelo próprio Hub (sem ninguém logado): por exemplo, relatório do Radar pronto.
export async function notifyAdmins(env, msg) {
  const { results } = await env.DB.prepare(`${SUBS} AND u.role = 'admin'`).bind('').all();
  return push(env, results, msg);
}

// ---------- Resumo do dia ----------
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const first = (name) => String(name || '').trim().split(/\s+/)[0];

async function clientDigest(env, u, day) {
  const [{ results: tasks }, wait] = await Promise.all([
    env.DB.prepare(`SELECT title, due_time FROM tasks WHERE client_id = ? AND visible_client = 1 AND (side = 'cliente' OR shared = 1) AND status = 'aberta' AND due_date = ?
      ORDER BY CASE WHEN due_time = '' THEN '99' ELSE due_time END, title`).bind(u.client_id, day).all(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM versions v JOIN contents c ON c.id = v.content_id WHERE c.client_id = ? AND c.deleted_at IS NULL AND v.status = 'pendente'`).bind(u.client_id).first(),
  ]);
  if (!tasks.length && !wait.n) return null;
  const list = tasks.slice(0, 3).map((t) => (t.due_time ? `${t.due_time} ${t.title}` : t.title)).join(' · ') + (tasks.length > 3 ? ` e mais ${tasks.length - 3}` : '');
  const approve = wait.n ? `${plural(wait.n, 'conteúdo espera', 'conteúdos esperam')} sua aprovação` : '';
  return {
    title: tasks.length ? `${first(u.name)}, ${plural(tasks.length, 'tarefa', 'tarefas')} para hoje` : `${first(u.name)}, ${approve}`,
    body: [list, tasks.length ? approve : 'Toque para ver e aprovar.'].filter(Boolean).join('. '),
    url: tasks.length ? 'agenda' : '', tag: 'resumo', badge: tasks.length + wait.n,
  };
}

async function teamDigest(env, u) {
  const user = { id: u.id, role: u.role, name: u.name };
  if (u.role === 'equipe') user.clientIds = (await env.DB.prepare('SELECT client_id FROM client_team WHERE user_id = ?').bind(u.id).all()).results.map((r) => r.client_id);
  const { buckets: b } = await (await today(env, user, new URL(`${SITE}/`))).json();
  const risk = b.atrasadas.filter((x) => x.type === 'conteudo').length;
  const late = b.atrasadas.length - risk;
  const ia = u.role === 'admin' ? await readyToday(env) : 0;
  const parts = [
    b.hoje.length && `${b.hoje.length} para hoje`, risk && plural(risk, 'post em risco', 'posts em risco'), late && plural(late, 'tarefa atrasada', 'tarefas atrasadas'),
    b.ajustes.length && plural(b.ajustes.length, 'ajuste pedido', 'ajustes pedidos'), b.aguardando.length && plural(b.aguardando.length, 'aguardando o cliente', 'aguardando o cliente'),
    ia && plural(ia, 'novidade da equipe de IA', 'novidades da equipe de IA'),
  ].filter(Boolean);
  if (!parts.length) return null;
  const next = [...b.atrasadas.filter((x) => x.type === 'conteudo'), ...b.hoje].slice(0, 2).map((x) => x.title).join(' · ');
  return { title: `${first(u.name)}, seu dia ${(await getAgency(env)).genero === 'o' ? 'no' : 'na'} ${(await getAgency(env)).curto}`, body: `${parts.join(', ')}. ${next}`, url: '', tag: 'resumo', badge: b.hoje.length + b.atrasadas.length };
}

// Roda a cada 10 minutos: manda o resumo a quem já passou da hora escolhida e ainda não recebeu hoje.
// A janela é de 3 horas, para ninguém receber "bom dia" à noite se algo falhar.
export async function dailyNotices(env, now = new Date()) {
  const { date, time } = localParts(env, now);
  const hour = Number(time.slice(0, 2));
  const key = `dia:${date}`;
  const { results: users } = await env.DB.prepare(
    `SELECT u.id, u.name, u.role, u.client_id FROM users u LEFT JOIN notify_prefs p ON p.user_id = u.id
     WHERE u.active = 1 AND u.deleted_at IS NULL AND COALESCE(p.daily, 1) = 1 AND COALESCE(p.hour, 8) BETWEEN ? AND ?
       AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM notify_log l WHERE l.user_id = u.id AND l.key = ?) LIMIT ?`
  ).bind(hour - 2, hour, key, PER_RUN).all();
  if (!users.length) return 0;
  await generateRoutineTasks(env);
  let sent = 0;
  for (const u of users) {
    const claim = await env.DB.prepare('INSERT OR IGNORE INTO notify_log (user_id, key, sent_at) VALUES (?, ?, ?)').bind(u.id, key, nowIso()).run();
    if (!claim.meta.changes) continue; // outra rodada já pegou
    try {
      const msg = u.role === 'cliente' ? await clientDigest(env, u, date) : await teamDigest(env, u);
      if (!msg) continue;
      const { results: subs } = await env.DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').bind(u.id).all();
      sent += await push(env, subs, msg);
    } catch (e) { console.error('Resumo do dia:', e && e.stack); }
  }
  if (hour === 12) await env.DB.prepare('DELETE FROM notify_log WHERE sent_at < ?').bind(new Date(now - 30 * 86400e3).toISOString()).run();
  return sent;
}

// ---------- Rotas ----------
export async function noticeRoutes(ctx) {
  const { request, env, path, method, user } = ctx;
  if (!path.startsWith('/push')) return null;
  requireUser(user);
  const DB = env.DB;

  if (path === '/push' && method === 'GET') {
    const [keys, prefs, { results: devices }] = await Promise.all([
      vapid(env), DB.prepare('SELECT daily, hour, events FROM notify_prefs WHERE user_id = ?').bind(user.id).first(),
      DB.prepare('SELECT device, created_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at').bind(user.id).all(),
    ]);
    const p = prefs || { daily: 1, hour: 8, events: 1 };
    return json({ key: keys.pub, prefs: { daily: !!p.daily, hour: p.hour, events: !!p.events }, devices });
  }
  if (path === '/push/subscribe' && method === 'POST') {
    const b = await body(request);
    const s = b.subscription || {};
    const endpoint = String(s.endpoint || '');
    let ok = endpoint.length <= 1000 && validEndpoint(env, endpoint);
    try { ok = ok && fromB64(s.keys.p256dh).length === 65 && fromB64(s.keys.auth).length === 16; } catch { ok = false; }
    if (!ok) fail(400, 'Este navegador enviou um registro de avisos inválido.');
    // O aparelho pertence a quem entrou por último nele.
    await DB.prepare(`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, fails = 0`)
      .bind(uid(), user.id, endpoint, s.keys.p256dh, s.keys.auth, str(b.device, 40) || '', nowIso()).run();
    await DB.prepare(`DELETE FROM push_subscriptions WHERE user_id = ? AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id = ? ORDER BY COALESCE(last_ok_at, created_at) DESC LIMIT ${MAX_DEVICES})`).bind(user.id, user.id).run();
    return json({ ok: true });
  }
  if (path === '/push/unsubscribe' && method === 'POST') {
    const b = await body(request);
    await DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').bind(user.id, String(b.endpoint || '')).run();
    return json({ ok: true });
  }
  if (path === '/push/prefs' && method === 'PATCH') {
    const b = await body(request);
    const hour = Number(b.hour);
    if (!Number.isInteger(hour) || hour < 6 || hour > 20) fail(400, 'Escolha um horário entre 6h e 20h.');
    await DB.prepare('INSERT INTO notify_prefs (user_id, daily, hour, events) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET daily = excluded.daily, hour = excluded.hour, events = excluded.events')
      .bind(user.id, b.daily ? 1 : 0, hour, b.events ? 1 : 0).run();
    return json({ ok: true });
  }
  if (path === '/push/test' && method === 'POST') {
    const { results } = await DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').bind(user.id).all();
    if (!results.length) fail(400, 'Ative os avisos neste aparelho primeiro.');
    const sent = await push(env, results, { title: 'Avisos ativados', body: `É assim que o ${(await getAgency(env)).hub} vai falar com você.`, url: user.role === 'cliente' ? 'agenda' : '', tag: 'teste' });
    if (!sent) fail(502, 'O aviso não foi entregue. Desative e ative de novo neste aparelho.');
    return json({ ok: true, sent });
  }
  return null;
}
