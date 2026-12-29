// Conhecimento do cliente: fatos e preferências que os colaboradores IA leem antes de trabalhar.
// Tudo é sempre buscado por um único cliente; não existe leitura que misture clientes.
import { requireAdmin } from './auth.js';
import { body, fail, json, notFound, nowIso, str, uid } from './lib.js';

export const MEMORY_CATEGORIES = {
  orientacao: 'Orientação permanente', publico: 'Público e posicionamento', objetivos: 'Objetivos, produtos e serviços', estrategica: 'Decisão estratégica',
  preferencia: 'Preferência', restricao: 'Restrição', criativa: 'Criação e linguagem', operacional: 'Operação', reuniao: 'Reunião', feedback: 'Feedback do cliente',
  aprendizado: 'Aprendizado', campanha: 'Histórico de campanha', proibida: 'Palavras proibidas',
};
const MAX_TEXT = 600;
const MAX_PER_CLIENT = 300;

export async function addMemory(env, { clientId, category, text, source = 'manual', agent = null, userId }) {
  const t = str(text ?? '', MAX_TEXT + 1).trim();
  if (!t) fail(400, 'Escreva o que deve ser lembrado.');
  if (t.length > MAX_TEXT) fail(400, `Use até ${MAX_TEXT} caracteres por informação. Separe em mais de uma.`);
  const client = await env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(String(clientId || '')).first();
  if (!client) fail(400, 'Escolha o cliente desta memória.');
  const same = await env.DB.prepare('SELECT id FROM ai_memories WHERE client_id = ? AND lower(text) = lower(?)').bind(client.id, t).first();
  if (same) return same.id;
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM ai_memories WHERE client_id = ?').bind(client.id).first();
  if (n >= MAX_PER_CLIENT) fail(400, 'Este cliente já tem muitas memórias. Exclua ou junte algumas antes.');
  const id = uid();
  await env.DB.prepare('INSERT INTO ai_memories (id, client_id, category, text, source, agent, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, client.id, MEMORY_CATEGORIES[category] ? category : 'criativa', t, source, agent, userId, nowIso(), nowIso()).run();
  return id;
}

// Memórias em texto, para o contexto da IA (as mais novas primeiro, dentro de um limite).
export async function memoryLines(env, clientId, limit = 60) {
  const { results } = await env.DB.prepare("SELECT category, text FROM ai_memories WHERE client_id = ? AND category != 'proibida' ORDER BY updated_at DESC LIMIT ?").bind(clientId, limit).all();
  return results.map((m) => `[${MEMORY_CATEGORIES[m.category] || m.category}] ${m.text}`);
}

// Palavras proibidas do cliente (separadas por vírgula ou linha). O servidor confere o texto da IA com esta lista.
export async function bannedWords(env, clientId) {
  const { results } = await env.DB.prepare("SELECT text FROM ai_memories WHERE client_id = ? AND category = 'proibida'").bind(clientId).all();
  return [...new Set(results.flatMap((m) => m.text.split(/[,;\n]/)).map((w) => w.replace(/["'“”]/g, '').trim()).filter((w) => w.length > 1))].slice(0, 80);
}
const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Acha a palavra e o plural ou variações pelo começo ("sonho" pega "sonhos"), sem se importar com acento e maiúscula.
// Palavra curta (até 4 letras) precisa ser igual, para "ia" não pegar "iate".
export function findBanned(text, words) {
  const t = plain(text);
  return words.filter((w) => new RegExp(`(^|[^a-z0-9])${plain(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${w.length <= 4 ? 's?(?![a-z0-9])' : ''}`).test(t));
}

export async function memoryRoutes({ path, method, request, env, user, url }) {
  const m = path.match(/^\/memorias(?:\/([\w-]+))?$/);
  if (!m) return null;
  requireAdmin(user);
  const DB = env.DB;
  if (!m[1]) {
    if (method === 'GET') {
      const clientId = url.searchParams.get('cliente') || '';
      const client = await DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(clientId).first();
      if (!client) notFound();
      const [mem, notes, likes, content] = await DB.batch([
        DB.prepare('SELECT m.id, m.category, m.text, m.source, m.agent, m.created_at, m.updated_at, u.name AS user_name FROM ai_memories m LEFT JOIN users u ON u.id = m.user_id WHERE m.client_id = ? ORDER BY m.updated_at DESC').bind(client.id),
        DB.prepare('SELECT id, saved_note AS text, created_at FROM marketing_turns WHERE client_id = ? AND saved_note IS NOT NULL ORDER BY created_at DESC LIMIT 10').bind(client.id),
        // Aprendido sozinho: o que a direção aprovou ou descartou no Radar e o que o cliente aprovou ou mandou ajustar.
        DB.prepare("SELECT title, status, reason, decided_at AS at FROM intel_suggestions WHERE client_id = ? AND status IN ('aprovada','descartada','concluida') ORDER BY decided_at DESC LIMIT 20").bind(client.id),
        DB.prepare("SELECT c.title, v.status, v.decision_note AS reason, v.decided_at AS at FROM versions v JOIN contents c ON c.id = v.content_id WHERE c.client_id = ? AND v.status IN ('aprovado','ajustes') AND v.decided_at IS NOT NULL ORDER BY v.decided_at DESC LIMIT 20").bind(client.id),
      ]);
      return json({ client, categories: MEMORY_CATEGORIES, memories: mem.results, notes: notes.results, decisoes: likes.results, conteudos: content.results });
    }
    if (method === 'POST') {
      const b = await body(request);
      const id = await addMemory(env, { clientId: b.client_id, category: b.category, text: b.text, source: b.source === 'conversa' ? 'conversa' : 'manual', agent: str(b.agent, 40) || null, userId: user.id });
      return json({ id });
    }
    return null;
  }
  const mem = await DB.prepare('SELECT id FROM ai_memories WHERE id = ?').bind(m[1]).first();
  if (!mem) notFound();
  if (method === 'PATCH') {
    const b = await body(request);
    const text = str(b.text ?? '', MAX_TEXT + 1).trim();
    if (!text || text.length > MAX_TEXT) fail(400, `Escreva a informação, com até ${MAX_TEXT} caracteres.`);
    if (!MEMORY_CATEGORIES[b.category]) fail(400, 'Escolha o tipo da informação.');
    await DB.prepare('UPDATE ai_memories SET text = ?, category = ?, user_id = ?, updated_at = ? WHERE id = ?').bind(text, b.category, user.id, nowIso(), mem.id).run();
    return json({ ok: true });
  }
  if (method === 'DELETE') {
    await DB.prepare('DELETE FROM ai_memories WHERE id = ?').bind(mem.id).run();
    return json({ ok: true });
  }
  return null;
}
