// Exemplo opcional: Catanho Engenharia. Tudo fica marcado com is_demo = 1 e pode ser removido de uma vez.
import { json, fail, uid, nowIso, todayLocal, addDays, BASE } from './lib.js';
import { requireAdmin } from './auth.js';
import { logHistory } from './data.js';
import { storage } from './storage.js';

const ROTEIRO = `GANCHO (0–3s)
Guilherme na obra, olhando para a câmera: "Todo mundo erra numa obra. A pergunta é: qual erro?"

DESENVOLVIMENTO (3–20s)
— Erro de acabamento você corrige com retrabalho.
— Erro de projeto você corrige com dinheiro.
— Erro de estrutura... às vezes não tem correção.

FECHAMENTO (20–30s)
"Por isso a gente revisa o projeto antes da primeira estaca."
Texto na tela: Depende do erro também.`;

const LEGENDA = `Depende do erro também. 🏗️

Na obra, nem todo erro custa igual. Acabamento se refaz. Projeto se paga. Estrutura... às vezes não tem volta.

Por isso, na Catanho, a revisão começa antes da primeira estaca.

👉 Quer construir com segurança? Fale com a gente pelo link da bio.

#engenharia #construcao #obra #catanhoengenharia`;

export async function demoRoutes(ctx) {
  const { env, path, method, user, request } = ctx;
  const DB = env.DB;

  if (path === '/demo' && method === 'GET') {
    requireAdmin(user);
    const r = await DB.prepare('SELECT COUNT(*) AS n FROM clients WHERE is_demo = 1').first();
    return json({ loaded: r.n > 0 });
  }

  if (path === '/demo' && method === 'POST') {
    requireAdmin(user);
    const exists = await DB.prepare('SELECT id FROM clients WHERE is_demo = 1').first();
    if (exists) fail(409, 'O exemplo já está carregado.');
    const now = nowIso();
    const today = todayLocal(env);
    const clientId = uid(), pPessoal = uid(), pEmpresa = uid(), contentId = uid();
    await DB.batch([
      DB.prepare(`INSERT INTO clients (id, name, contact_name, contact_phone, scope_type, monthly_quota, scope_notes, brand_notes, references_text, language_notes, is_demo, created_at, updated_at)
                  VALUES (?, ?, ?, '', 'pacote', 12, ?, ?, ?, ?, 1, ?, ?)`)
        .bind(clientId, 'Catanho Engenharia (exemplo)', 'Guilherme Catanho',
          'Pacote mensal: 8 Reels + 4 carrosséis, divididos entre o perfil pessoal do Guilherme e o perfil da empresa. Stories de segunda a sábado.',
          'Tons de concreto, azul petróleo e branco. Fotos reais de obra, sem banco de imagens.',
          'Bastidores de obra, antes e depois, Guilherme explicando decisões técnicas em linguagem simples.',
          'Direta, segura e sem jargão. Guilherme fala em primeira pessoa; a empresa fala em "nós".', now, now),
      DB.prepare('INSERT INTO profiles (id, client_id, name, network, handle, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
        .bind(pPessoal, clientId, 'Guilherme (pessoal)', 'instagram', '@guilherme.catanho', '#1B5457', now),
      DB.prepare('INSERT INTO profiles (id, client_id, name, network, handle, color, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
        .bind(pEmpresa, clientId, 'Catanho Engenharia (empresa)', 'instagram', '@catanhoengenharia', '#B07A3B', now),
      DB.prepare('INSERT INTO client_team (client_id, user_id) VALUES (?, ?)').bind(clientId, user.id),
      DB.prepare(`INSERT INTO routines (id, client_id, profile_id, title, weekdays, time, assignee_id, start_date, is_demo, created_at)
                  VALUES (?, ?, NULL, 'Reunião semanal com a Catanho', '1', '19:00', ?, ?, 1, ?)`).bind(uid(), clientId, user.id, today, now),
      DB.prepare(`INSERT INTO routines (id, client_id, profile_id, title, weekdays, time, assignee_id, start_date, is_demo, created_at)
                  VALUES (?, ?, ?, 'Stories Catanho', '1,2,3,4,5,6', '09:00', ?, ?, 1, ?)`).bind(uid(), clientId, pEmpresa, user.id, today, now),
      DB.prepare(`INSERT INTO contents (id, client_id, profile_id, title, format, status, briefing, caption, internal_notes, assignee_id, due_production, due_approval, publish_at, is_demo, created_by, created_at, updated_at)
                  VALUES (?, ?, ?, 'Depende do erro também', 'reel', 'revisao', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .bind(contentId, clientId, pPessoal, ROTEIRO, LEGENDA, 'Exemplo: conferir legenda com o Guilherme antes de enviar.', user.id,
          today, addDays(today, 1), `${addDays(today, 3)}T18:00`, user.id, now, now),
    ]);
    // Vídeo de exemplo (arquivo pequeno publicado em /florencio-hub/demo/)
    try {
      const origin = new URL(request.url).origin;
      const res = await env.ASSETS.fetch(new Request(`${origin}${BASE}/demo/reel-exemplo.mp4`));
      if (res.ok) {
        const buf = await res.arrayBuffer();
        const mid = uid();
        const key = `clientes/${clientId}/${contentId}/${mid}/reel-exemplo.mp4`;
        await storage(env).put(key, buf, { httpMetadata: { contentType: 'video/mp4' } });
        await DB.prepare(`INSERT INTO media (id, client_id, content_id, role, r2_key, filename, mime, size, status, position, created_by, created_at)
                          VALUES (?, ?, ?, 'midia', ?, 'reel-exemplo.mp4', 'video/mp4', ?, 'pronto', 1, ?, ?)`)
          .bind(mid, clientId, contentId, key, buf.byteLength, user.id, now).run();
      }
    } catch { /* o exemplo funciona mesmo sem o vídeo */ }
    await logHistory(env, contentId, user.id, 'Exemplo carregado');
    return json({ ok: true, client_id: clientId, content_id: contentId });
  }

  if (path === '/demo' && method === 'DELETE') {
    requireAdmin(user);
    const { results: clients } = await DB.prepare('SELECT id FROM clients WHERE is_demo = 1').all();
    for (const { id } of clients) {
      const { results: media } = await DB.prepare('SELECT r2_key FROM media WHERE client_id = ?').bind(id).all();
      for (let i = 0; i < media.length; i += 500) await storage(env).delete(media.slice(i, i + 500).map((x) => x.r2_key));
      const sub = 'SELECT id FROM contents WHERE client_id = ?';
      await DB.batch([
        DB.prepare(`DELETE FROM version_media WHERE version_id IN (SELECT id FROM versions WHERE content_id IN (${sub}))`).bind(id),
        DB.prepare(`DELETE FROM versions WHERE content_id IN (${sub})`).bind(id),
        DB.prepare(`DELETE FROM comments WHERE content_id IN (${sub})`).bind(id),
        DB.prepare(`DELETE FROM history WHERE content_id IN (${sub})`).bind(id),
        DB.prepare('DELETE FROM media WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM contents WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM tasks WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM routines WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM profiles WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM client_team WHERE client_id = ?').bind(id),
        DB.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE client_id = ?)").bind(id),
        DB.prepare("DELETE FROM auth_tokens WHERE user_id IN (SELECT id FROM users WHERE client_id = ?)").bind(id),
        DB.prepare('DELETE FROM users WHERE client_id = ?').bind(id),
        DB.prepare('DELETE FROM clients WHERE id = ?').bind(id),
      ]);
    }
    return json({ ok: true, removed: clients.length });
  }

  return null;
}
