// De onde vem a IA do Hub: a gratuita da Cloudflare (padrão) ou a conta paga da direção no Claude ou no ChatGPT.
// A conta paga vale só para uma pessoa (a dona da ligação). Os outros usuários e as rotinas automáticas usam a gratuita.
// As chaves ficam só nos segredos do servidor (ANTHROPIC_API_KEY e OPENAI_API_KEY): nunca no banco nem na tela.
import Anthropic from '@anthropic-ai/sdk';
import { betaJSONSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/json-schema';
import { requireAdmin } from './auth.js';
import { body, fail, json, nowIso, todayLocal } from './lib.js';

// Preço em dólar por 1 milhão de tokens (entrada, saída), conferido em dezembro de 2026. Serve para a estimativa da tela.
export const PROVIDERS = {
  claude: { nome: 'Claude', chave: 'ANTHROPIC_API_KEY', modelos: { 'claude-opus-5-6': ['Claude Opus 5.6', 4, 20], 'claude-sonnet-5-6': ['Claude Sonnet 5.6', 2, 10] } },
  openai: { nome: 'ChatGPT', chave: 'OPENAI_API_KEY', modelos: { 'gpt-6.2-sol': ['GPT-6.2 Sol', 2, 10], 'gpt-6.3-astra': ['GPT-6.3 Astra', 8, 40] } },
};
const FREE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const FREE_NAME = 'IA gratuita';
export const hasAI = (env) => Boolean(env.AI || env.ANTHROPIC_API_KEY || env.OPENAI_API_KEY);
const month = (env) => todayLocal(env).slice(0, 7);
const pickModel = (provider, model) => (PROVIDERS[provider].modelos[model] ? model : Object.keys(PROVIDERS[provider].modelos)[0]);

// Pede um JSON à IA. "meta", quando enviado, recebe: tokens, ia (quem respondeu) e aviso (por que a conta paga não foi usada).
export async function askAI(env, messages, schema, model, meta = {}) {
  const paid = await paidAccess(env);
  if (paid?.blocked) meta.aviso = paid.blocked;
  else if (paid) {
    try {
      const r = paid.provider === 'claude' ? await askClaude(env, messages, schema, paid.model) : await askOpenAI(env, messages, schema, paid.model);
      const [nome, inUsd, outUsd] = PROVIDERS[paid.provider].modelos[paid.model];
      Object.assign(meta, { ia: nome, tokens: r.input + r.output });
      await addCost(env, paid.user_id, (r.input * inUsd + r.output * outUsd) / 1e6);
      return r.data;
    } catch (e) {
      const why = reason(e, PROVIDERS[paid.provider].nome);
      console.error('IA paga', paid.provider, e?.status || '', e?.message);
      await env.DB.prepare('UPDATE ai_access SET last_error = ?, last_error_at = ? WHERE user_id = ?').bind(why, nowIso(), paid.user_id).run();
      if (!env.AI) fail(502, why);
      meta.aviso = `${why} Usei a IA gratuita.`;
    }
  }
  meta.ia = FREE_NAME;
  return askWorkersAI(env, messages, schema, model, meta);
}

// A ligação paga de quem fez o pedido (env.AI_USER vem do login, em worker.js). Sem ligação, sem chave ou sem login: null.
async function paidAccess(env) {
  if (!env.AI_USER) return null;
  const a = await env.DB.prepare('SELECT * FROM ai_access WHERE user_id = ?').bind(env.AI_USER).first();
  if (!a || !PROVIDERS[a.provider] || !env[PROVIDERS[a.provider].chave]) return null;
  if (a.month === month(env) && a.usd >= a.limit_usd) return { blocked: 'O limite do mês da conta paga foi atingido. Usei a IA gratuita.' };
  return { ...a, model: pickModel(a.provider, a.model) };
}
const addCost = (env, userId, usd) => env.DB.prepare('UPDATE ai_access SET usd = CASE WHEN month = ?1 THEN usd + ?2 ELSE ?2 END, month = ?1, last_error = NULL, last_error_at = NULL WHERE user_id = ?3').bind(month(env), usd, userId).run();

function reason(e, nome) {
  const text = String(e?.message || '');
  if (e?.status === 401 || e?.status === 403) return `A chave do ${nome} não foi aceita.`;
  if (/credit balance|insufficient_quota|billing/i.test(text)) return `A conta do ${nome} está sem crédito.`;
  if (e?.status === 429) return `A conta do ${nome} atingiu o limite de uso por agora.`;
  if (e?.status === 404) return `O modelo escolhido não está liberado na conta do ${nome}.`;
  return `O ${nome} não respondeu a este pedido.`;
}

async function askClaude(env, messages, schema, model) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 120000, ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}) });
  const { type, schema: strict } = betaJSONSchemaOutputFormat(schema);
  const res = await client.beta.messages.stream({
    model, max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', // recusa por engano: a própria Anthropic tenta com outro modelo
    output_config: { effort: 'medium', format: { type, schema: strict } },
    system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
    messages: messages.filter((m) => m.role !== 'system').map(({ role, content }) => ({ role, content })),
  }).finalMessage();
  if (res.stop_reason !== 'end_turn') throw new Error(`Resposta não utilizável: ${res.stop_reason}`);
  return { data: JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join('')), input: res.usage.input_tokens, output: res.usage.output_tokens };
}

async function askOpenAI(env, messages, schema, model) {
  const res = await fetch(`${env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/chat/completions`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ model, store: false, max_completion_tokens: 16000, messages, response_format: { type: 'json_schema', json_schema: { name: 'resposta', strict: false, schema } } }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(`${data?.error?.code || ''} ${data?.error?.message || ''}`.slice(0, 300)), { status: res.status });
  return { data: JSON.parse(data.choices[0].message.content), input: data.usage?.prompt_tokens || 0, output: data.usage?.completion_tokens || 0 };
}

// Modelos novos da Cloudflare falam no formato da OpenAI: o esquema vai com nome e a resposta vem em "choices".
const CHAT_STYLE = /gemma-4/;
function inTime(ms, promise) {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error('demorou demais')), ms); })]).finally(() => clearTimeout(t));
}
async function askChat(env, messages, schema, model, meta) {
  // Sem a etapa de raciocínio ela responde em uns 25 s com a mesma qualidade.
  const r = await inTime(meta.prazo || 60000, env.AI.run(model, { messages, max_completion_tokens: meta.maximo || 8000, temperature: 0.7, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'resposta', schema } } }));
  const text = r?.choices?.[0]?.message?.content ?? r?.response;
  const out = typeof text === 'string' ? JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '')) : text;
  if (!out || typeof out !== 'object') throw new Error('resposta vazia');
  meta.tokens = Number(r?.usage?.total_tokens) || 0;
  return out;
}
async function askWorkersAI(env, messages, schema, model, meta) {
  if (!env.AI) fail(503, 'A IA precisa estar ativada no servidor.');
  if (CHAT_STYLE.test(model || '')) {
    // Com prazo maior, uma tentativa por vez: quem pediu repete mais tarde.
    for (let go = 1; go <= (meta.prazo ? 1 : 2); go++) {
      try { return await askChat(env, messages, schema, model, meta); } catch (e) {
        if (/neuron|quota|4006/i.test(String(e?.message))) fail(429, 'A cota gratuita de IA de hoje acabou. Ela volta às 21h.');
        console.error('IA gratuita', model, `tentativa ${go}`, e?.message);
      }
    }
    // Na rotina ninguém está esperando: melhor tentar de novo mais tarde do que trazer um texto da IA de reserva, que é mais fraca.
    if (meta.exigente) fail(502, 'A IA não respondeu agora. A equipe tenta de novo em alguns minutos.');
    model = undefined;
  }
  let result;
  try {
    result = await env.AI.run(model || env.WORKERS_AI_MODEL || FREE_MODEL, {
      messages, max_tokens: 6000, temperature: 0.6, response_format: { type: 'json_schema', json_schema: schema },
    });
  } catch (error) {
    const limit = /neuron|limit|quota|429|4006/i.test(String(error?.message));
    fail(limit ? 429 : 502, limit
      ? 'A cota gratuita de IA de hoje acabou. Ela volta às 21h.'
      : 'A IA não conseguiu responder agora. Tente novamente.');
  }
  meta.tokens = Number(result?.usage?.total_tokens) || 0;
  const value = result?.response;
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { fail(502, 'A resposta da IA veio incompleta. Tente um pedido mais curto.'); }
}

// ---------- Tela da ligação (só administradoras; só a dona muda) ----------
export async function aiAccessRoutes({ path, method, request, env, user }) {
  if (path !== '/ia-conta' && path !== '/ia-conta/testar') return null;
  requireAdmin(user);
  const DB = env.DB;
  const owner = await DB.prepare('SELECT a.*, u.name FROM ai_access a JOIN users u ON u.id = a.user_id LIMIT 1').first();
  const mine = !owner || owner.user_id === user.id;
  if (!mine) {
    if (method === 'GET') return json({ mine: false });
    fail(403, 'A conta paga de IA está ligada só ao acesso de outra administradora.');
  }
  if (path === '/ia-conta' && method === 'GET') {
    return json({
      mine: true, provider: owner?.provider || 'gratis', model: owner?.model || '', limit_usd: owner?.limit_usd ?? 20, rotina: !!owner?.rotina,
      usd: owner?.month === month(env) ? owner.usd : 0, last_error: owner?.last_error || '', last_error_at: owner?.last_error_at || null,
      providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, nome: p.nome, chave: p.chave, pronta: Boolean(env[p.chave]), modelos: Object.entries(p.modelos).map(([value, [label]]) => ({ value, label })) })),
    });
  }
  if (path === '/ia-conta' && method === 'PUT') {
    const b = await body(request);
    if (b.provider !== 'gratis' && !PROVIDERS[b.provider]) fail(400, 'Escolha qual IA usar.');
    const limit = Number(b.limit_usd);
    if (!(limit >= 0 && limit <= 1000)) fail(400, 'O limite do mês vai de 0 a 1000 dólares.');
    const model = b.provider === 'gratis' ? '' : pickModel(b.provider, b.model);
    // O WHERE garante uma dona só, mesmo com dois pedidos ao mesmo tempo.
    const r = await DB.prepare(`INSERT INTO ai_access (user_id, provider, model, limit_usd, rotina, updated_at) SELECT ?1, ?2, ?3, ?4, ?6, ?5 WHERE NOT EXISTS (SELECT 1 FROM ai_access WHERE user_id != ?1)
      ON CONFLICT(user_id) DO UPDATE SET provider = excluded.provider, model = excluded.model, limit_usd = excluded.limit_usd, rotina = excluded.rotina, updated_at = excluded.updated_at`)
      .bind(user.id, b.provider, model, limit, nowIso(), b.rotina ? 1 : 0).run();
    if (!r.meta?.changes) fail(403, 'A conta paga de IA está ligada só ao acesso de outra administradora.');
    return json({ ok: true });
  }
  if (path === '/ia-conta/testar' && method === 'POST') {
    const meta = {};
    const out = await askAI(env, [{ role: 'system', content: 'Responda somente com JSON {resposta}.' }, { role: 'user', content: 'Escreva em resposta apenas: Ligação funcionando.' }],
      { type: 'object', properties: { resposta: { type: 'string' } }, required: ['resposta'] }, undefined, meta);
    return json({ ok: Boolean(out?.resposta), ia: meta.ia, aviso: meta.aviso || '' });
  }
  return null;
}
