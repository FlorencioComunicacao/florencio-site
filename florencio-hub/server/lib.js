// Utilidades compartilhadas do servidor do Florêncio Hub.

export const BASE = '/florencio-hub';
export const API = BASE + '/api';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };
export const notFound = () => fail(404, 'Não encontrado.');
export const forbidden = () => fail(403, 'Você não tem acesso a este item.');

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export async function body(request) {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    fail(400, 'Requisição inválida.');
  }
}

export const uid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export function randomToken(bytes = 32) {
  const arr = crypto.getRandomValues(new Uint8Array(bytes));
  return b64url(arr);
}

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export function safeEqual(a, b) {
  const ea = new TextEncoder().encode(String(a));
  const eb = new TextEncoder().encode(String(b));
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] || 0) ^ (eb[i] || 0);
  return diff === 0;
}

// ---------- Senhas (PBKDF2-SHA256, nativo do Workers) ----------
export const DEFAULT_ITER = 100000; // máximo aceito pelo PBKDF2 do Cloudflare Workers
// Iterações para senhas novas (PASSWORD_ITERATIONS). Cada senha guarda o próprio número, então mudar depois é seguro.
export function iterFor(env) {
  const n = parseInt(env.PASSWORD_ITERATIONS || '', 10);
  return Number.isFinite(n) ? Math.min(DEFAULT_ITER, Math.max(10000, n)) : DEFAULT_ITER;
}

export async function hashPassword(password, saltHex, iterations = DEFAULT_ITER) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return { hash: hex(bits), salt: hex(salt), iterations };
}

function hexToBytes(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

export function validatePassword(p) {
  if (typeof p !== 'string' || p.length < 8) fail(400, 'A senha precisa ter pelo menos 8 caracteres.');
  if (p.length > 200) fail(400, 'Senha muito longa.');
}

export function normEmail(e) {
  const v = String(e || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(400, 'Informe um e-mail válido.');
  return v;
}

// ---------- Datas no fuso de São Paulo ----------
export function tz(env) { return env.TIMEZONE || 'America/Sao_Paulo'; }

export function localParts(env, date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz(env), year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  const hour = p.hour === '24' ? '00' : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}` };
}

export function todayLocal(env) { return localParts(env).date; }

// Aritmética de datas 'AAAA-MM-DD' (sem fuso: tratadas como datas de calendário).
export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekday(dateStr) { return new Date(dateStr + 'T12:00:00Z').getUTCDay(); }

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isDateTime = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s);
export const isTime = (s) => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);

export function optDate(v, label) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (!isDate(v)) fail(400, `Data inválida: ${label}.`);
  return v;
}
export function optDateTime(v, label) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (!isDateTime(v)) fail(400, `Data e hora inválidas: ${label}.`);
  return v;
}

export function str(v, max = 20000) {
  if (v === undefined) return undefined;
  if (v === null) return '';
  return String(v).slice(0, max);
}

export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

// UPDATE dinâmico seguro (somente colunas da lista permitida)
export async function updateRow(db, table, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
  await db.prepare(sql).bind(...keys.map((k) => fields[k]), id).run();
}

export const STATUSES = ['ideia', 'producao', 'revisao', 'aguardando', 'ajustes', 'aprovado', 'programado', 'publicado'];
export const FORMATS = ['reel', 'carrossel', 'post', 'stories', 'video', 'outro'];
export const PILLARS = ['autoridade', 'educacao', 'prova_social', 'bastidores', 'relacionamento', 'oferta'];
export const FUNNEL = ['topo', 'meio', 'fundo'];
export const STATUS_LABEL = {
  ideia: 'Ideia', producao: 'Em produção', revisao: 'Revisão interna', aguardando: 'Aguardando aprovação',
  ajustes: 'Ajustes solicitados', aprovado: 'Aprovado', programado: 'Programado', publicado: 'Publicado',
};
