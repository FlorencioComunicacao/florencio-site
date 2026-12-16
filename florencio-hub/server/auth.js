// Login, sessões, primeira administradora, convites, recuperação de senha e usuários.
import {
  BASE, fail, forbidden, notFound, json, body, uid, nowIso, randomToken, sha256, safeEqual,
  hashPassword, validatePassword, normEmail, DEFAULT_ITER, iterFor, str, updateRow,
} from './lib.js';
import { clientHasInvoices } from './financeiro.js';
import { getAgency, aA } from './agencia.js';

const COOKIE = 'fh_sessao';
const SESSION_DAYS = 30;
const INVITE_DAYS = 7;
const RESET_HOURS = 24;

export function appOrigin(env, url) {
  return (env.APP_ORIGIN || url.origin).replace(/\/$/, '');
}

function cookieValue(request) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === COOKIE) return part.slice(i + 1);
  }
  return null;
}

function sessionCookie(url, token, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${token}; Path=${BASE}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function loadUser(request, env) {
  const token = cookieValue(request);
  if (!token || token.length > 100) return null;
  const sid = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT s.id AS sid, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`
  ).bind(sid).first();
  if (!row || !row.active) return null;
  if (row.expires_at < nowIso()) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
    return null;
  }
  // Sessão deslizante: renova quando faltar menos de 20 dias.
  const left = new Date(row.expires_at) - Date.now();
  if (left < 20 * 86400e3) {
    const exp = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(exp, sid).run();
  }
  const user = publicUser(row);
  user.sid = sid;
  if (user.role === 'equipe') {
    const { results } = await env.DB.prepare('SELECT client_id FROM client_team WHERE user_id = ?').bind(user.id).all();
    user.clientIds = results.map((r) => r.client_id);
  }
  return user;
}

export function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, phone: u.phone || '', role: u.role,
    client_id: u.client_id || null, active: !!u.active, is_demo: !!u.is_demo,
    created_at: u.created_at, last_login_at: u.last_login_at || null,
    has_password: !!u.password_hash,
  };
}

// ---------- Regras de acesso (sempre no servidor) ----------
export const isTeam = (u) => u && (u.role === 'admin' || u.role === 'equipe');
export function requireUser(u) { if (!u) fail(401, 'Faça login para continuar.'); return u; }
export function requireTeam(u) { requireUser(u); if (!isTeam(u)) forbidden(); return u; }
export function requireAdmin(u) { requireUser(u); if (u.role !== 'admin') forbidden(); return u; }

export function canSeeClient(u, clientId) {
  if (!u || !clientId) return false;
  if (u.role === 'admin') return true;
  if (u.role === 'equipe') return (u.clientIds || []).includes(clientId);
  return u.client_id === clientId;
}
export function teamClientFilter(u, column = 'client_id') {
  // Retorna [sql, binds] para restringir consultas da equipe às contas atribuídas.
  if (u.role === 'admin') return ['1=1', []];
  const ids = u.clientIds || [];
  if (!ids.length) return ['0=1', []];
  return [`${column} IN (${ids.map(() => '?').join(',')})`, ids];
}

// ---------- Sessão ----------
async function createSession(env, request, url, userId) {
  const token = randomToken(32);
  const sid = await sha256(token);
  const exp = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
      .bind(sid, userId, nowIso(), exp, (request.headers.get('user-agent') || '').slice(0, 200)),
    env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowIso(), userId),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()),
  ]);
  return sessionCookie(url, token, SESSION_DAYS * 86400);
}

async function tooManyAttempts(env, keys) {
  const since = new Date(Date.now() - 15 * 60e3).toISOString();
  for (const key of keys) {
    const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, since).first();
    if (r.n >= 10) return true;
  }
  return false;
}

async function issueToken(env, userId, kind) {
  const token = randomToken(24);
  const ms = kind === 'convite' ? INVITE_DAYS * 86400e3 : RESET_HOURS * 3600e3;
  await env.DB.batch([
    env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(nowIso(), userId),
    env.DB.prepare('INSERT INTO auth_tokens (id, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(token), userId, kind, nowIso(), new Date(Date.now() + ms).toISOString()),
  ]);
  return token;
}

function tokenLink(env, url, kind, token) {
  const page = kind === 'convite' ? 'convite' : 'redefinir-senha';
  return `${appOrigin(env, url)}${BASE}/${page}?token=${encodeURIComponent(token)}`;
}

async function findToken(env, token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const row = await env.DB.prepare(
    `SELECT t.*, u.email, u.name, u.role, u.active FROM auth_tokens t JOIN users u ON u.id = t.user_id WHERE t.id = ?`
  ).bind(await sha256(token)).first();
  if (!row || row.used_at || row.expires_at < nowIso() || !row.active) return null;
  return row;
}

// Envio de e-mail pelo Resend (segredos RESEND_API_KEY e MAIL_FROM). Em desenvolvimento,
// MAIL_DEV_LOG=1 mostra o e-mail no terminal em vez de enviar.
export async function sendMail(env, to, subject, text, html) {
  if (env.MAIL_DEV_LOG === '1' && !env.RESEND_API_KEY) {
    console.log(`
[e-mail de teste] Para: ${to}
Assunto: ${subject}
${text}
`);
    return true;
  }
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text, ...(html ? { html } : {}) }),
    });
    if (!r.ok) console.error('Resend recusou o e-mail:', r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) {
    console.error('Falha ao enviar e-mail:', e?.message);
    return false;
  }
}

// ---------- Rotas ----------
export async function authRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  const DB = env.DB;

  if (path === '/auth/me' && method === 'GET') {
    if (!user) return json({ user: null });
    let client = null;
    if (user.role === 'cliente') {
      client = await DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(user.client_id).first();
      if (client) client.faturas = await clientHasInvoices(env, client.id);
    }
    return json({ user: { ...user, sid: undefined }, client });
  }

  if (path === '/auth/login' && method === 'POST') {
    const b = await body(request);
    const email = String(b.email || '').trim().toLowerCase();
    const ip = request.headers.get('cf-connecting-ip') || 'local';
    if (await tooManyAttempts(env, ['e:' + email, 'i:' + ip])) {
      fail(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    }
    const u = await DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    let ok = false;
    if (u && u.active && u.password_hash && typeof b.password === 'string') {
      const h = await hashPassword(b.password, u.password_salt, u.password_iter || DEFAULT_ITER);
      ok = safeEqual(h.hash, u.password_hash);
    }
    if (!ok) {
      await DB.batch([
        DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind('e:' + email, nowIso()),
        DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind('i:' + ip, nowIso()),
      ]);
      fail(401, 'E-mail ou senha incorretos.');
    }
    await DB.prepare("DELETE FROM login_attempts WHERE key = ?").bind('e:' + email).run();
    const cookie = await createSession(env, request, url, u.id);
    return json({ ok: true, user: publicUser(u) }, 200, { 'set-cookie': cookie });
  }

  if (path === '/auth/logout' && method === 'POST') {
    if (user) await DB.prepare('DELETE FROM sessions WHERE id = ?').bind(user.sid).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(url, '', 0) });
  }

  // Primeira administradora: só funciona com o código SETUP_TOKEN e enquanto não houver administradora.
  if (path === '/auth/setup' && method === 'GET') {
    const r = await DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
    return json({ needed: r.n === 0, configured: !!env.SETUP_TOKEN });
  }
  if (path === '/auth/setup' && method === 'POST') {
    const b = await body(request);
    if (!env.SETUP_TOKEN) fail(503, 'Defina o segredo SETUP_TOKEN no servidor antes de configurar.');
    const r = await DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
    if (r.n > 0) fail(409, 'A administradora já foi configurada. Use a tela de login.');
    if (!safeEqual(String(b.setup_token || ''), env.SETUP_TOKEN)) fail(403, 'Código de configuração incorreto.');
    const email = normEmail(b.email);
    validatePassword(b.password);
    const name = str(b.name, 120).trim();
    if (!name) fail(400, 'Informe o nome.');
    const h = await hashPassword(b.password, null, iterFor(env));
    const id = uid();
    await DB.prepare(
      `INSERT INTO users (id, email, name, role, password_hash, password_salt, password_iter, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', ?, ?, ?, ?, ?)`
    ).bind(id, email, name, h.hash, h.salt, h.iterations, nowIso(), nowIso()).run();
    const cookie = await createSession(env, request, url, id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }

  if (path === '/auth/forgot' && method === 'POST') {
    const b = await body(request);
    const email = String(b.email || '').trim().toLowerCase();
    const u = await DB.prepare('SELECT * FROM users WHERE email = ? AND active = 1').bind(email).first();
    let mailed = false;
    if (u) {
      const ip = request.headers.get('cf-connecting-ip') || 'local';
      if (!(await tooManyAttempts(env, ['r:' + email, 'r:' + ip]))) {
        await DB.batch([
          DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind('r:' + email, nowIso()),
          DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind('r:' + ip, nowIso()),
        ]);
        const token = await issueToken(env, u.id, 'senha');
        const a = await getAgency(env);
        mailed = await sendMail(env, u.email, `${a.hub} — redefinir senha`,
          `Olá, ${u.name}!\n\nPara criar uma nova senha, abra o link abaixo (válido por ${RESET_HOURS} horas):\n${tokenLink(env, url, 'senha', token)}\n\nSe você não pediu, ignore este e-mail.\n\n${a.nome}`);
      }
    }
    // Resposta sempre igual, para não revelar quais e-mails existem.
    void mailed;
    return json({ ok: true, email_enabled: !!(env.RESEND_API_KEY && env.MAIL_FROM) });
  }

  if (path === '/auth/token' && method === 'GET') {
    const t = await findToken(env, url.searchParams.get('token'));
    if (!t) fail(410, `Este link expirou ou já foi usado. Peça um novo link ${aA(await getAgency(env))}.`);
    return json({ kind: t.kind, name: t.name, email: t.email });
  }

  if (path === '/auth/token' && method === 'POST') {
    const b = await body(request);
    const t = await findToken(env, b.token);
    if (!t) fail(410, `Este link expirou ou já foi usado. Peça um novo link ${aA(await getAgency(env))}.`);
    validatePassword(b.password);
    const h = await hashPassword(b.password, null, iterFor(env));
    const name = str(b.name, 120)?.trim();
    await DB.batch([
      DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iter = ?, updated_at = ?' + (name ? ', name = ?' : '') + ' WHERE id = ?')
        .bind(...[h.hash, h.salt, h.iterations, nowIso(), ...(name ? [name] : []), t.user_id]),
      DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').bind(nowIso(), t.id),
      DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.user_id),
    ]);
    const cookie = await createSession(env, request, url, t.user_id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }

  if (path === '/auth/password' && method === 'POST') {
    requireUser(user);
    const b = await body(request);
    const u = await DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
    const cur = await hashPassword(String(b.current || ''), u.password_salt, u.password_iter || DEFAULT_ITER);
    if (!safeEqual(cur.hash, u.password_hash)) fail(400, 'Senha atual incorreta.');
    validatePassword(b.password);
    const h = await hashPassword(b.password, null, iterFor(env));
    await DB.batch([
      DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iter = ?, updated_at = ? WHERE id = ?')
        .bind(h.hash, h.salt, h.iterations, nowIso(), user.id),
      DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, user.sid),
    ]);
    return json({ ok: true });
  }

  // ---------- Usuários (administradora) ----------
  if (path === '/users' && method === 'GET') {
    requireTeam(user);
    const { results } = await DB.prepare('SELECT * FROM users WHERE deleted_at IS NULL ORDER BY role, name').all();
    const { results: team } = await DB.prepare('SELECT * FROM client_team').all();
    const list = results.map((u) => ({
      ...publicUser(u),
      clientIds: team.filter((t) => t.user_id === u.id).map((t) => t.client_id),
    }));
    // A equipe vê só nomes da equipe (para atribuir responsáveis); a administradora vê tudo.
    if (user.role !== 'admin') {
      return json({ users: list.filter((u) => u.role !== 'cliente' && u.active).map((u) => ({ id: u.id, name: u.name, role: u.role })) });
    }
    return json({ users: list });
  }

  if (path === '/users' && method === 'POST') {
    requireAdmin(user);
    const b = await body(request);
    const email = normEmail(b.email);
    const name = str(b.name, 120).trim();
    if (!name) fail(400, 'Informe o nome.');
    const role = b.role;
    if (!['admin', 'equipe', 'cliente'].includes(role)) fail(400, 'Escolha o nível de acesso.');
    let clientId = null;
    if (role === 'cliente') {
      const c = await DB.prepare('SELECT id FROM clients WHERE id = ?').bind(b.client_id || '').first();
      if (!c) fail(400, 'Escolha a empresa do cliente.');
      clientId = c.id;
    }
    const exists = await DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (exists) fail(409, 'Já existe um usuário com este e-mail.');
    const id = uid();
    const stmts = [
      DB.prepare(`INSERT INTO users (id, email, name, phone, role, client_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, email, name, str(b.phone, 40) || '', role, clientId, nowIso(), nowIso()),
    ];
    if (role === 'equipe' && Array.isArray(b.clientIds)) {
      for (const cid of b.clientIds) stmts.push(DB.prepare('INSERT OR IGNORE INTO client_team (client_id, user_id) SELECT id, ? FROM clients WHERE id = ?').bind(id, cid));
    }
    await DB.batch(stmts);
    const token = await issueToken(env, id, 'convite');
    return json({ ok: true, id, link: tokenLink(env, url, 'convite', token) });
  }

  let m;
  if ((m = path.match(/^\/users\/([\w-]+)$/)) && method === 'DELETE') {
    requireAdmin(user);
    const target = await DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').bind(m[1]).first();
    if (!target) notFound();
    if (target.id === user.id) fail(400, 'Você não pode excluir o próprio usuário.');
    if (target.role === 'admin') {
      const r = await DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND deleted_at IS NULL AND id != ?").bind(target.id).first();
      if (!r || !r.n) fail(400, 'É preciso manter pelo menos uma administradora ativa.');
    }
    // Tira o acesso e as responsabilidades em aberto.
    await DB.batch([
      DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id),
      DB.prepare('DELETE FROM auth_tokens WHERE user_id = ?').bind(target.id),
      DB.prepare('DELETE FROM client_team WHERE user_id = ?').bind(target.id),
      DB.prepare('UPDATE contents SET assignee_id = NULL WHERE assignee_id = ?').bind(target.id),
      DB.prepare('UPDATE routines SET assignee_id = NULL WHERE assignee_id = ?').bind(target.id),
      DB.prepare("UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ? AND status = 'aberta'").bind(target.id),
    ]);
    // Sem histórico ligado a ele: apaga de vez. Com histórico (comentários, pedidos à IA...): remove os dados pessoais e o acesso.
    try {
      await DB.prepare('DELETE FROM users WHERE id = ?').bind(target.id).run();
      return json({ ok: true, mode: 'apagado' });
    } catch {
      await DB.prepare(`UPDATE users SET active = 0, deleted_at = ?, updated_at = ?, email = ?, phone = '',
        password_hash = NULL, password_salt = NULL, password_iter = NULL WHERE id = ?`)
        .bind(nowIso(), nowIso(), `removido-${target.id}@removido.invalid`, target.id).run();
      return json({ ok: true, mode: 'anonimizado' });
    }
  }

  if ((m = path.match(/^\/users\/([\w-]+)$/)) && method === 'PATCH') {
    requireAdmin(user);
    const b = await body(request);
    const target = await DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').bind(m[1]).first();
    if (!target) notFound();
    const f = {};
    if (b.name !== undefined) f.name = str(b.name, 120).trim() || target.name;
    if (b.phone !== undefined) f.phone = str(b.phone, 40);
    if (b.email !== undefined) {
      f.email = normEmail(b.email);
      const dup = await DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(f.email, target.id).first();
      if (dup) fail(409, 'Já existe um usuário com este e-mail.');
    }
    if (b.role !== undefined) {
      if (!['admin', 'equipe', 'cliente'].includes(b.role)) fail(400, 'Nível de acesso inválido.');
      f.role = b.role;
    }
    if (b.client_id !== undefined) f.client_id = b.client_id || null;
    if (b.active !== undefined) f.active = b.active ? 1 : 0;
    const role = f.role || target.role;
    if (role === 'cliente') {
      const cid = f.client_id !== undefined ? f.client_id : target.client_id;
      const c = cid && (await DB.prepare('SELECT id FROM clients WHERE id = ?').bind(cid).first());
      if (!c) fail(400, 'Escolha a empresa do cliente.');
    } else f.client_id = null;
    if (target.id === user.id && (f.role && f.role !== 'admin' || f.active === 0)) fail(400, 'Você não pode remover o próprio acesso de administradora.');
    f.updated_at = nowIso();
    await updateRow(DB, 'users', target.id, f);
    const stmts = [];
    if (f.active === 0 || (f.role && f.role !== target.role)) stmts.push(DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id));
    if (Array.isArray(b.clientIds) || role !== 'equipe') {
      stmts.push(DB.prepare('DELETE FROM client_team WHERE user_id = ?').bind(target.id));
      if (role === 'equipe') for (const cid of b.clientIds || []) {
        stmts.push(DB.prepare('INSERT OR IGNORE INTO client_team (client_id, user_id) SELECT id, ? FROM clients WHERE id = ?').bind(target.id, cid));
      }
    }
    if (stmts.length) await DB.batch(stmts);
    return json({ ok: true });
  }

  if ((m = path.match(/^\/users\/([\w-]+)\/link$/)) && method === 'POST') {
    requireAdmin(user);
    const target = await DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').bind(m[1]).first();
    if (!target) notFound();
    const kind = target.password_hash ? 'senha' : 'convite';
    const token = await issueToken(env, target.id, kind);
    return json({ ok: true, kind, link: tokenLink(env, url, kind, token) });
  }

  return null;
}
