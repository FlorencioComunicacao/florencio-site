// Uploads em partes (multipart do R2) e entrega protegida de arquivos.
import { fail, notFound, forbidden, json, body, uid, nowIso, str } from './lib.js';
import { requireTeam, requireUser, canSeeClient, isTeam } from './auth.js';
import { logHistory, contentForTeam, afterChange } from './data.js';
import { storage, isTestStorage } from './storage.js';

const MB = 1024 * 1024;

export function uploadLimits(env) {
  let maxMb = Math.max(1, parseInt(env.MAX_UPLOAD_MB || '5120', 10));
  // Modo de teste (sem R2): arquivos ficam no banco, então o limite é menor.
  if (isTestStorage(env)) maxMb = Math.min(maxMb, Math.max(1, parseInt(env.TEST_MAX_UPLOAD_MB || '100', 10)));
  let partMb = Math.min(95, Math.max(5, parseInt(env.UPLOAD_PART_MB || '10', 10)));
  // No modo de teste cada parte vira linhas no banco: partes menores, uma de cada vez, para não estourar o limite do plano gratuito.
  if (isTestStorage(env)) partMb = 5;
  return { maxBytes: maxMb * MB, partSize: partMb * MB, maxMb, partMb, test: isTestStorage(env), parallel: isTestStorage(env) ? 1 : 3 };
}

function safeName(name) {
  const n = String(name || 'arquivo').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120);
  return n || 'arquivo';
}

function guessMime(filename, mime) {
  if (mime && mime !== 'application/octet-stream') return mime.slice(0, 100);
  const ext = filename.toLowerCase().split('.').pop();
  return ({
    mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v', webm: 'video/webm',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf',
  })[ext] || 'application/octet-stream';
}

export function mediaKind(m) {
  const mime = m.mime || '';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('image/')) return 'image';
  return 'file';
}

export function mediaOut(m) {
  return {
    id: m.id, role: m.role, preview_of: m.preview_of || null, filename: m.filename, mime: m.mime,
    size: m.size, status: m.status, position: m.position, kind: mediaKind(m), created_at: m.created_at,
  };
}

async function getUploadMedia(env, user, id) {
  const m = await env.DB.prepare('SELECT * FROM media WHERE id = ?').bind(id).first();
  if (!m || !canSeeClient(user, m.client_id)) notFound();
  return m;
}

export async function fileRoutes(ctx) {
  const { request, env, path, method, user } = ctx;
  const DB = env.DB;
  let m;

  if (path === '/uploads/config' && method === 'GET') {
    requireTeam(user);
    const l = uploadLimits(env);
    return json({ maxMb: l.maxMb, partMb: l.partMb, modoTeste: l.test });
  }

  // 1) Inicia o envio
  if (path === '/uploads' && method === 'POST') {
    requireTeam(user);
    const b = await body(request);
    const { maxBytes, partSize, maxMb, test, parallel } = uploadLimits(env);
    const size = Number(b.size);
    if (!Number.isFinite(size) || size <= 0) fail(400, 'Arquivo vazio.');
    if (size > maxBytes) fail(413, `Arquivo maior que o limite de ${maxMb >= 1024 ? (maxMb / 1024).toLocaleString('pt-BR') + ' GB' : maxMb + ' MB'}.${test ? ' Para vídeos grandes, use o campo "Link do vídeo" (iCloud, Google Drive ou Dropbox).' : ''}`);
    if (test) {
      // O banco gratuito tem 500 MB no total: guarda folga para os dados do Hub.
      const used = await DB.prepare('SELECT COALESCE(SUM(LENGTH(data)), 0) AS b FROM file_chunks').first();
      const budget = Math.max(50, parseInt(env.TEST_STORAGE_BUDGET_MB || '300', 10)) * MB;
      if ((used?.b || 0) + size > budget) fail(413, 'O espaço de arquivos do Hub está cheio. Use o campo "Link do vídeo" (iCloud, Google Drive ou Dropbox) ou remova arquivos antigos.');
    }
    const role = ['midia', 'capa', 'previa', 'arquivo', 'jpg'].includes(b.role) ? b.role : 'midia';
    let clientId, contentId = null, previewOf = null;
    if (role === 'arquivo') {
      clientId = String(b.client_id || '');
      if (!canSeeClient(user, clientId)) forbidden();
    } else {
      const c = await contentForTeam(env, user, String(b.content_id || ''));
      clientId = c.client_id;
      contentId = c.id;
      if (role === 'previa') {
        const orig = await DB.prepare("SELECT id FROM media WHERE id = ? AND content_id = ? AND removed_at IS NULL").bind(String(b.preview_of || ''), c.id).first();
        if (!orig) fail(400, 'Escolha o vídeo original desta prévia.');
        previewOf = orig.id;
      }
      // Cópia em JPG de uma foto do post, feita pelo Hub ao programar no Instagram (a Meta só aceita foto em JPG).
      if (role === 'jpg') {
        const orig = await DB.prepare("SELECT id FROM media WHERE id = ? AND content_id = ? AND role = 'midia' AND status = 'pronto' AND mime LIKE 'image/%' AND removed_at IS NULL").bind(String(b.preview_of || ''), c.id).first();
        if (!orig) fail(400, 'A foto original não está mais no post.');
        previewOf = orig.id;
      }
    }
    const filename = str(b.filename, 200) || 'arquivo';
    const mime = guessMime(filename, b.mime);
    // Vídeos dos conteúdos vão sempre por link do iCloud (campo "Link do vídeo").
    if ((role === 'midia' || role === 'previa') && mime.startsWith('video/')) fail(400, 'Vídeos vão por link: cole o link do iCloud no campo "Link do vídeo".');
    if (role === 'jpg' && mime !== 'image/jpeg') fail(400, 'A cópia para o Instagram precisa ser JPG.');
    if (role === 'capa' && !mime.startsWith('image/')) fail(400, 'A capa precisa ser uma imagem.');
    const id = uid();
    const key = `clientes/${clientId}/${contentId || 'arquivos'}/${id}/${safeName(filename)}`;
    const mpu = await storage(env).createMultipartUpload(key, { httpMetadata: { contentType: mime } });
    await DB.prepare(
      `INSERT INTO media (id, client_id, content_id, role, preview_of, r2_key, filename, mime, size, status, upload_id, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'enviando', ?, ?, ?)`
    ).bind(id, clientId, contentId, role, previewOf, key, filename, mime, size, mpu.uploadId, user.id, nowIso()).run();
    return json({ id, partSize, parts: Math.ceil(size / partSize), parallel });
  }

  // 2) Envia uma parte (pode ser repetida em caso de falha)
  if ((m = path.match(/^\/uploads\/([\w-]+)\/parts\/(\d+)$/)) && method === 'PUT') {
    requireTeam(user);
    const media = await getUploadMedia(env, user, m[1]);
    if (media.status !== 'enviando') fail(409, 'Este envio já foi concluído.');
    const { partSize } = uploadLimits(env);
    const n = parseInt(m[2], 10);
    const total = Math.ceil(media.size / partSize);
    if (n < 1 || n > total) fail(400, 'Parte inválida.');
    const data = await request.arrayBuffer();
    const expected = n < total ? partSize : media.size - partSize * (total - 1);
    if (data.byteLength !== expected) fail(400, `Parte ${n} com tamanho inesperado.`);
    const mpu = storage(env).resumeMultipartUpload(media.r2_key, media.upload_id);
    const part = await mpu.uploadPart(n, data);
    return json({ partNumber: part.partNumber, etag: part.etag });
  }

  // 3) Conclui
  if ((m = path.match(/^\/uploads\/([\w-]+)\/complete$/)) && method === 'POST') {
    requireTeam(user);
    const media = await getUploadMedia(env, user, m[1]);
    if (media.status === 'pronto') return json({ media: mediaOut(media) });
    const b = await body(request);
    const parts = (Array.isArray(b.parts) ? b.parts : [])
      .map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) }))
      .sort((a, c) => a.partNumber - c.partNumber);
    const { partSize } = uploadLimits(env);
    if (parts.length !== Math.ceil(media.size / partSize)) fail(400, 'Ainda faltam partes do arquivo.');
    const mpu = storage(env).resumeMultipartUpload(media.r2_key, media.upload_id);
    const obj = await mpu.complete(parts);
    if (obj.size !== media.size) fail(500, 'O arquivo chegou incompleto. Tente novamente.');
    const pos = await DB.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM media WHERE content_id IS ? AND client_id = ?')
      .bind(media.content_id, media.client_id).first();
    const stmts = [DB.prepare("UPDATE media SET status = 'pronto', upload_id = NULL, position = ? WHERE id = ?").bind(pos.p, media.id)];
    if (media.role === 'capa') {
      stmts.push(DB.prepare("UPDATE media SET removed_at = ? WHERE content_id = ? AND role = 'capa' AND id != ? AND removed_at IS NULL").bind(nowIso(), media.content_id, media.id));
      stmts.push(DB.prepare('UPDATE contents SET cover_media_id = ?, updated_at = ? WHERE id = ?').bind(media.id, nowIso(), media.content_id));
    }
    if (media.role === 'previa' || media.role === 'jpg') {
      stmts.push(DB.prepare("UPDATE media SET removed_at = ? WHERE preview_of = ? AND role = ? AND id != ? AND removed_at IS NULL").bind(nowIso(), media.preview_of, media.role, media.id));
    }
    await DB.batch(stmts);
    if (media.content_id && media.role !== 'jpg') {
      const label = { midia: 'Mídia enviada', capa: 'Capa enviada', previa: 'Prévia MP4 enviada' }[media.role];
      await logHistory(env, media.content_id, user.id, label, media.filename);
      await DB.prepare('UPDATE contents SET updated_at = ? WHERE id = ?').bind(nowIso(), media.content_id).run();
      await afterChange(env, media.content_id, user.id);
    }
    return json({ media: mediaOut({ ...media, status: 'pronto', position: pos.p }) });
  }

  // Cancela um envio
  if ((m = path.match(/^\/uploads\/([\w-]+)$/)) && method === 'DELETE') {
    requireTeam(user);
    const media = await getUploadMedia(env, user, m[1]);
    if (media.status !== 'enviando') fail(409, 'Este envio já foi concluído.');
    try { await storage(env).resumeMultipartUpload(media.r2_key, media.upload_id).abort(); } catch { /* já cancelado */ }
    await DB.prepare('DELETE FROM media WHERE id = ?').bind(media.id).run();
    return json({ ok: true });
  }

  // Remove mídia do cartão (o arquivo é mantido enquanto fizer parte de alguma versão enviada ao cliente)
  if ((m = path.match(/^\/media\/([\w-]+)$/)) && method === 'DELETE') {
    requireTeam(user);
    const media = await getUploadMedia(env, user, m[1]);
    const inVersion = await DB.prepare('SELECT 1 FROM version_media WHERE media_id = ? LIMIT 1').bind(media.id).first();
    const stmts = [DB.prepare('UPDATE media SET removed_at = ? WHERE id = ? OR (preview_of = ? AND removed_at IS NULL)').bind(nowIso(), media.id, media.id)];
    if (media.content_id) stmts.push(DB.prepare('UPDATE contents SET cover_media_id = NULL, updated_at = ? WHERE id = ? AND cover_media_id = ?').bind(nowIso(), media.content_id, media.id));
    await DB.batch(stmts);
    if (!inVersion) {
      await storage(env).delete(media.r2_key);
    }
    if (media.content_id) {
      await logHistory(env, media.content_id, user.id, 'Mídia removida', media.filename);
      await afterChange(env, media.content_id, user.id);
    }
    return json({ ok: true });
  }

  // Entrega do arquivo, com verificação de acesso e suporte a Range (necessário para vídeo no iPhone)
  if ((m = path.match(/^\/media\/([\w-]+)\/(arquivo|download)$/)) && (method === 'GET' || method === 'HEAD')) {
    requireUser(user);
    const media = await DB.prepare("SELECT * FROM media WHERE id = ? AND status = 'pronto'").bind(m[1]).first();
    if (!media) notFound();
    if (isTeam(user)) {
      if (!canSeeClient(user, media.client_id)) notFound();
    } else {
      // Cliente: somente mídias que fazem parte de versões liberadas para a própria empresa.
      const ok = await DB.prepare(
        `SELECT 1 FROM version_media vm JOIN versions v ON v.id = vm.version_id JOIN contents c ON c.id = v.content_id
         WHERE vm.media_id = ? AND c.client_id = ? AND c.deleted_at IS NULL LIMIT 1`
      ).bind(media.id, user.client_id).first();
      if (!ok) notFound();
    }
    return serveObject(env, request, media, m[2] === 'download');
  }

  return null;
}

export async function serveObject(env, request, media, download) {
  const size = media.size;
  const headers = new Headers({
    'content-type': media.mime || 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=86400',
    'x-content-type-options': 'nosniff',
    'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(media.filename)}`,
    etag: `"${media.id}"`,
  });
  const range = parseRange(request.headers.get('range'), size);
  if (range === 'invalid') {
    headers.set('content-range', `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  if (request.method === 'HEAD') {
    headers.set('content-length', String(size));
    return new Response(null, { status: 200, headers });
  }
  const obj = await storage(env).get(media.r2_key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined);
  if (!obj) notFound();
  if (range) {
    headers.set('content-range', `bytes ${range.start}-${range.end}/${size}`);
    headers.set('content-length', String(range.end - range.start + 1));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('content-length', String(size));
  return new Response(obj.body, { status: 200, headers });
}

function parseRange(h, size) {
  if (!h) return null;
  const mm = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!mm) return null;
  let start, end;
  if (mm[1] === '') {
    const suffix = parseInt(mm[2], 10);
    if (!suffix) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = parseInt(mm[1], 10);
    end = mm[2] === '' ? size - 1 : Math.min(parseInt(mm[2], 10), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}
