// Publicação programada no Instagram (API oficial da Meta, Content Publishing).
// - Só post aprovado pelo cliente (e sem mudança depois da aprovação) entra na fila.
// - A Meta baixa cada foto/vídeo de um link assinado do Hub, que vale por pouco tempo.
// - O cron de 10 em 10 minutos prepara os contêineres (até 30 min antes, para dar tempo de a Meta processar vídeo)
//   e publica na hora marcada. "Publicar agora" faz o mesmo na hora.
// - A Meta não tem agendamento próprio para Instagram: o horário é controlado pelo Hub.
import { BASE, json, body, uid, nowIso, fail, notFound, isDateTime, localParts, HttpError } from './lib.js';
import { appOrigin, requireTeam } from './auth.js';
import { activeMedia, approvedAndCurrent, contentForTeam, logHistory } from './data.js';
import { serveObject } from './files.js';
import { decrypt, igGet, igPost, isMock, IgError } from './instagram.js';
import { notifyTeam } from './avisos.js';

const PREPARE_MIN = 30;           // começa a preparar 30 min antes
const LINK_HOURS = 24;            // validade do link das mídias para a Meta
const MAX_ATTEMPTS = 4;           // tentativas em falhas passageiras da Meta
const KIND_LABEL = { IMAGE: 'Foto no feed', CAROUSEL: 'Carrossel', REELS: 'Reels', STORIES: 'Stories' };
const STATUS_LABEL = { agendado: 'Programado', preparando: 'Preparando na Meta', publicado: 'Publicado', erro: 'Não publicado', cancelado: 'Cancelado' };

// ---------- Links assinados das mídias (a Meta baixa o arquivo sem login) ----------
async function signKey(env) {
  const raw = new TextEncoder().encode(`${String(env.IG_APP_SECRET || 'mock-dev').trim()}:florencio-hub:ig-media`);
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sign(env, mediaId, exp) {
  return hex(await crypto.subtle.sign('HMAC', await signKey(env), new TextEncoder().encode(`${mediaId}.${exp}`))).slice(0, 40);
}
async function mediaUrl(env, origin, mediaId) {
  const exp = Math.floor(Date.now() / 1000) + LINK_HOURS * 3600;
  return `${origin}${BASE}/api/ig-arquivo/${mediaId}/${exp}/${await sign(env, mediaId, exp)}`;
}

// Horário local (fuso do Hub) → instante UTC.
function localToUtc(env, local) {
  const guess = Date.parse(local + ':00Z');
  const p = localParts(env, new Date(guess));
  return new Date(guess + (guess - Date.parse(`${p.date}T${p.time}:00Z`))).toISOString();
}
const localNow = (env) => { const p = localParts(env); return `${p.date}T${p.time}`; };

// ---------- O que dá para publicar ----------
async function plan(env, c) {
  const all = await activeMedia(env, c.id);
  const items = all.filter((m) => m.role === 'midia' && m.status === 'pronto')
    .map((m) => ({ id: m.id, filename: m.filename, mime: m.mime || '', size: m.size, kind: (m.mime || '').startsWith('video/') ? 'video' : (m.mime || '').startsWith('image/') ? 'image' : 'file' }));
  // Foto que não é JPG sai pela cópia em JPG que o Hub faz ao programar (js/foto-jpg.js).
  const { results: copies } = await env.DB.prepare("SELECT id, preview_of FROM media WHERE content_id = ? AND role = 'jpg' AND status = 'pronto' AND removed_at IS NULL").bind(c.id).all();
  for (const m of items) {
    if (!/^image\/(png|webp|hei[cf])$/.test(m.mime)) continue;
    m.send = copies.find((x) => x.preview_of === m.id)?.id || null;
    m.convert = !m.send;
  }
  const problems = [];
  let kind = null;
  if (!items.length) {
    problems.push(c.media_link
      ? 'O vídeo deste post está só no link (iCloud ou outro). A Meta não baixa desses links: suba o arquivo final no post.'
      : 'Suba a foto ou o vídeo final no post.');
  } else {
    kind = c.format === 'stories' ? 'STORIES' : items.length > 1 ? 'CAROUSEL' : items[0].kind === 'video' ? 'REELS' : 'IMAGE';
    for (const m of items) {
      if (m.kind === 'file') problems.push(`"${m.filename}" não é foto nem vídeo.`);
      if (m.kind === 'image' && m.send === undefined && !/^image\/jpe?g$/.test(m.mime)) problems.push(`"${m.filename}" precisa estar em JPG ou PNG. Exporte de novo e suba no post.`);
      if (m.kind === 'video' && !/^video\/(mp4|quicktime)$/.test(m.mime)) problems.push(`"${m.filename}" precisa estar em MP4 ou MOV.`);
    }
    if (kind === 'CAROUSEL' && items.length > 10) problems.push('O carrossel pode ter no máximo 10 fotos ou vídeos.');
    if (kind === 'STORIES' && items.length > 10) problems.push('Programe no máximo 10 stories de uma vez.');
  }
  const caption = c.caption || '';
  if (kind !== 'STORIES') {
    if (caption.length > 2200) problems.push('A legenda passa de 2.200 caracteres, o limite do Instagram.');
    if ((caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 30) problems.push('A legenda tem mais de 30 hashtags, o limite do Instagram.');
  }
  let cover = null;
  if (kind === 'REELS' && c.cover_media_id) {
    const cv = all.find((m) => m.id === c.cover_media_id && m.role === 'capa' && m.status === 'pronto');
    if (cv && /^image\/jpe?g$/.test(cv.mime || '')) cover = cv.id;
  }
  return { kind, items, cover, problems };
}

const postOut = (p) => p && ({
  id: p.id, kind: p.kind, kind_label: KIND_LABEL[p.kind], publish_at: p.publish_at, status: p.status, status_label: STATUS_LABEL[p.status],
  permalink: p.permalink, error: p.error, published_at: p.published_at, created_at: p.created_at,
});

// ---------- Rotas ----------
export async function publishRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  const DB = env.DB;
  let m;

  // Arquivo para a Meta baixar (link assinado, sem login)
  if ((m = path.match(/^\/ig-arquivo\/([\w-]+)\/(\d+)\/([0-9a-f]{40})$/)) && (method === 'GET' || method === 'HEAD')) {
    const [, id, exp, sig] = m;
    if (Number(exp) * 1000 < Date.now() || sig !== await sign(env, id, exp)) notFound();
    const media = await DB.prepare("SELECT * FROM media WHERE id = ? AND status = 'pronto' AND removed_at IS NULL").bind(id).first();
    if (!media) notFound();
    // Só mídia de post que está na fila de publicação.
    const queued = await DB.prepare("SELECT 1 FROM ig_posts WHERE content_id = ? AND status IN ('agendado','preparando','publicado') LIMIT 1").bind(media.content_id).first();
    if (!queued) notFound();
    return serveObject(env, request, media, false);
  }

  if (!(m = path.match(/^\/contents\/([\w-]+)\/instagram(?:\/(cancelar|agora))?$/))) return;
  const c = await contentForTeam(env, user, m[1]);
  const action = m[2];
  const current = await DB.prepare("SELECT * FROM ig_posts WHERE content_id = ? AND status != 'cancelado' ORDER BY created_at DESC LIMIT 1").bind(c.id).first();

  if (method === 'GET' && !action) {
    const acc = await DB.prepare('SELECT id, username, last_error FROM ig_accounts WHERE client_id = ?').bind(c.client_id).first();
    const p = await plan(env, c);
    return json({
      account: acc ? { username: acc.username } : null,
      approved: await approvedAndCurrent(env, c),
      check: { kind: p.kind, kind_label: KIND_LABEL[p.kind] || '', problems: p.problems, items: p.items.map(({ id, filename, kind, size, convert }) => ({ id, filename, kind, size, convert: !!convert })) },
      post: postOut(current),
      mock: isMock(env),
    });
  }
  if (method !== 'POST') return;
  requireTeam(user);

  if (action === 'cancelar') {
    if (!current || !['agendado', 'erro'].includes(current.status)) fail(400, current?.status === 'preparando' ? 'A Meta já está preparando este post. Espere alguns minutos.' : 'Não há publicação programada para cancelar.');
    const r = await DB.prepare("UPDATE ig_posts SET status = 'cancelado', updated_at = ? WHERE id = ? AND status IN ('agendado','erro')").bind(nowIso(), current.id).run();
    if (!r.meta?.changes) fail(409, 'A publicação mudou de situação. Atualize a página.');
    if (c.status === 'programado') {
      const next = (await approvedAndCurrent(env, c)) ? 'aprovado' : 'revisao';
      await DB.prepare('UPDATE contents SET status = ?, scheduled_at = NULL, updated_at = ? WHERE id = ?').bind(next, nowIso(), c.id).run();
    }
    await logHistory(env, c.id, user.id, 'Cancelou a publicação no Instagram');
    return json({ ok: true });
  }

  if (action === 'agora') {
    if (!current || !['agendado', 'erro'].includes(current.status)) fail(400, 'Programe o post antes de publicar.');
    const local = localNow(env);
    await DB.prepare("UPDATE ig_posts SET status = 'agendado', publish_at = ?, due_utc = ?, error = '', attempts = 0, updated_at = ? WHERE id = ?")
      .bind(local, nowIso(), nowIso(), current.id).run();
    await DB.prepare('UPDATE contents SET publish_at = ?, updated_at = ? WHERE id = ?').bind(local, nowIso(), c.id).run();
    // Fotos saem na hora; vídeo pode levar alguns minutos na Meta (o cron termina, se precisar).
    let post;
    for (let i = 0; i < 6; i++) {
      post = await DB.prepare('SELECT * FROM ig_posts WHERE id = ?').bind(current.id).first();
      if (!['agendado', 'preparando'].includes(post.status)) break;
      await advance(env, post, ctx.exec);
      post = await DB.prepare('SELECT * FROM ig_posts WHERE id = ?').bind(current.id).first();
      if (!['agendado', 'preparando'].includes(post.status)) break;
      await new Promise((r) => setTimeout(r, 4000));
    }
    return json({ ok: true, post: postOut(post) });
  }

  // Programar
  const b = await body(request);
  const at = String(b.publish_at || '');
  if (!isDateTime(at)) fail(400, 'Escolha o dia e a hora da publicação.');
  if (at < localNow(env)) fail(400, 'Escolha um horário daqui para a frente (ou use "Publicar agora").');
  if (current && ['agendado', 'preparando'].includes(current.status)) fail(409, 'Este post já está na fila do Instagram. Cancele antes de programar de novo.');
  if (current?.status === 'publicado') fail(409, 'Este post já foi publicado no Instagram pelo Hub.');
  if (!(await approvedAndCurrent(env, c))) fail(409, 'Só dá para programar depois que o cliente aprovar a versão atual.');
  const acc = await DB.prepare('SELECT id, username FROM ig_accounts WHERE client_id = ?').bind(c.client_id).first();
  if (!acc) fail(400, 'Conecte o Instagram deste cliente em Resultados antes de programar.');
  const p = await plan(env, c);
  if (p.problems.length) fail(400, p.problems[0]);
  const raw = p.items.find((x) => x.convert);
  if (raw) fail(409, `Falta a cópia em JPG de "${raw.filename}". Abra o post e programe de novo.`);
  const id = uid();
  await DB.batch([
    DB.prepare(`INSERT INTO ig_posts (id, content_id, client_id, account_id, kind, items, cover_id, origin, publish_at, due_utc, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, c.id, c.client_id, acc.id, p.kind, JSON.stringify(p.items.map((x) => ({ id: x.send || x.id, kind: x.kind }))), p.cover, appOrigin(env, url), at, localToUtc(env, at), user.id, nowIso(), nowIso()),
    DB.prepare("UPDATE contents SET status = 'programado', publish_at = ?, scheduled_at = ?, updated_at = ? WHERE id = ?").bind(at, nowIso(), nowIso(), c.id),
  ]);
  await logHistory(env, c.id, user.id, `Programou no Instagram (@${acc.username})`, `${KIND_LABEL[p.kind]} · ${at.replace('T', ' às ')}`);
  return json({ ok: true, post: postOut(await DB.prepare('SELECT * FROM ig_posts WHERE id = ?').bind(id).first()) });
}

// ---------- Fila (cron) ----------
export async function publishDue(env, exec) {
  const soon = new Date(Date.now() + PREPARE_MIN * 60e3).toISOString();
  const { results } = await env.DB.prepare(
    "SELECT * FROM ig_posts WHERE status IN ('agendado','preparando') AND due_utc <= ? AND (lock_until IS NULL OR lock_until < ?) ORDER BY due_utc LIMIT 5"
  ).bind(soon, nowIso()).all();
  for (const post of results) {
    try { await advance(env, post, exec); } catch (e) { console.error('Publicação', post.id, e && e.stack); }
  }
}

// Um passo da publicação: cria o que falta na Meta, confere o processamento e publica quando chega a hora.
async function advance(env, post, exec) {
  const DB = env.DB;
  const lock = await DB.prepare('UPDATE ig_posts SET lock_until = ? WHERE id = ? AND (lock_until IS NULL OR lock_until < ?)')
    .bind(new Date(Date.now() + 3 * 60e3).toISOString(), post.id, nowIso()).run();
  if (!lock.meta?.changes) return;
  const step = JSON.parse(post.step || '{}');
  try {
    const c = await DB.prepare('SELECT * FROM contents WHERE id = ? AND deleted_at IS NULL').bind(post.content_id).first();
    if (!c) throw new IgError('O post foi apagado no Hub.', 'final');
    if (!(await approvedAndCurrent(env, c))) throw new IgError('O post mudou depois da aprovação do cliente. Peça a aprovação de novo e programe outra vez.', 'final');
    const acc = await DB.prepare('SELECT * FROM ig_accounts WHERE id = ? AND client_id = ?').bind(post.account_id, post.client_id).first();
    if (!acc) throw new IgError('O Instagram deste cliente foi desconectado do Hub.', 'final');
    const token = await decrypt(env, acc.token_enc);
    const ig = acc.ig_user_id;
    const items = JSON.parse(post.items);
    const caption = c.caption || '';
    const url = (id) => mediaUrl(env, post.origin, id);
    const create = (params) => igPost(env, `/${ig}/media`, { ...params, access_token: token }).then((r) => r.id);
    const state = async (id) => (await igGet(env, `/${id}`, { fields: 'status_code,status', access_token: token })).status_code;
    const ready = async (ids) => {
      for (const id of ids) {
        const s = await state(id);
        if (s === 'ERROR' || s === 'EXPIRED') throw new IgError('A Meta não conseguiu processar a mídia (formato, tamanho ou duração fora do aceito).', 'final');
        if (s !== 'FINISHED' && s !== 'PUBLISHED') return false;
      }
      return true;
    };
    const mediaParams = async (it, extra = {}) => it.kind === 'video'
      ? { media_type: extra.media_type || 'VIDEO', video_url: await url(it.id), ...extra }
      : { image_url: await url(it.id), ...extra };
    const save = (status) => DB.prepare('UPDATE ig_posts SET status = ?, step = ?, updated_at = ?, lock_until = NULL WHERE id = ?')
      .bind(status, JSON.stringify(step), nowIso(), post.id).run();
    const due = post.due_utc <= nowIso();

    let published = [];
    if (post.kind === 'STORIES') {
      step.stories ||= [];
      for (let i = step.stories.length; i < items.length; i++) step.stories.push({ c: await create(await mediaParams(items[i], { media_type: 'STORIES' })) });
      if (!due) return save('preparando');
      for (const s of step.stories) {
        if (s.p) continue;
        if (!(await ready([s.c]))) return save('preparando');
        s.p = (await igPost(env, `/${ig}/media_publish`, { creation_id: s.c, access_token: token })).id;
        await save('preparando');
      }
      published = step.stories.map((s) => s.p);
    } else {
      if (post.kind === 'CAROUSEL') {
        step.children ||= [];
        for (let i = step.children.length; i < items.length; i++) step.children.push(await create(await mediaParams(items[i], { is_carousel_item: 'true' })));
        if (!(await ready(step.children))) return save('preparando');
        step.parent ||= await create({ media_type: 'CAROUSEL', children: step.children.join(','), caption });
      } else if (post.kind === 'REELS') {
        step.parent ||= await create({ media_type: 'REELS', video_url: await url(items[0].id), caption, share_to_feed: 'true', ...(post.cover_id ? { cover_url: await url(post.cover_id) } : {}) });
      } else {
        step.parent ||= await create({ image_url: await url(items[0].id), caption });
      }
      if (!due || !(await ready([step.parent]))) return save('preparando');
      published = [step.published || (await igPost(env, `/${ig}/media_publish`, { creation_id: step.parent, access_token: token })).id];
      step.published = published[0];
      await save('preparando');
    }

    let permalink = '';
    try { permalink = (await igGet(env, `/${published[0]}`, { fields: 'permalink', access_token: token })).permalink || ''; } catch { /* sem link, segue */ }
    const local = localNow(env);
    await DB.batch([
      DB.prepare("UPDATE ig_posts SET status = 'publicado', step = ?, permalink = ?, error = '', published_at = ?, updated_at = ?, lock_until = NULL WHERE id = ?")
        .bind(JSON.stringify(step), permalink, nowIso(), nowIso(), post.id),
      DB.prepare("UPDATE contents SET status = 'publicado', published_url = ?, published_at = ?, updated_at = ? WHERE id = ?").bind(permalink, local, nowIso(), c.id),
    ]);
    await logHistory(env, c.id, post.created_by, 'Publicado no Instagram pelo Hub', permalink);
    await notifyTeam({ env, user: { id: '' }, exec }, post.client_id, { title: `Publicado: ${c.title}`, body: `Saiu no Instagram @${acc.username}.`, url: `conteudo/${c.id}`, tag: `ig-${c.id}` });
  } catch (e) {
    const transient = !(e instanceof IgError) || [1, 2, 4, 17, 32, 341, 613, 500, 502, 503].includes(e.code);
    const attempts = (post.attempts || 0) + 1;
    const message = friendly(e);
    if (transient && attempts < MAX_ATTEMPTS) {
      await DB.prepare('UPDATE ig_posts SET attempts = ?, error = ?, step = ?, updated_at = ?, lock_until = NULL WHERE id = ?')
        .bind(attempts, message, JSON.stringify(step), nowIso(), post.id).run();
      return;
    }
    await DB.prepare("UPDATE ig_posts SET status = 'erro', attempts = ?, error = ?, step = ?, updated_at = ?, lock_until = NULL WHERE id = ?")
      .bind(attempts, message, JSON.stringify(step), nowIso(), post.id).run();
    const c = await DB.prepare('SELECT id, title FROM contents WHERE id = ?').bind(post.content_id).first();
    if (c) {
      await logHistory(env, c.id, post.created_by, 'Não foi possível publicar no Instagram', message);
      await notifyTeam({ env, user: { id: '' }, exec }, post.client_id, { title: `Não publicado: ${c.title}`, body: message, url: `conteudo/${c.id}`, tag: `ig-${c.id}` });
    }
  }
}

function friendly(e) {
  if (!(e instanceof IgError)) return e instanceof HttpError ? e.message : 'Falha inesperada ao falar com a Meta. O Hub tenta de novo.';
  if (e.code === 'token') return 'A conexão com o Instagram expirou ou foi removida. Conecte de novo em Resultados.';
  if ([10, 200, 3].includes(e.code) || /permission|permiss/i.test(e.message)) {
    return 'O app da Meta ainda não tem a permissão de publicar (instagram_content_publish). Libere na Meta e conecte o Instagram de novo.';
  }
  if (e.code === 9 || /limit/i.test(e.message)) return 'A conta chegou ao limite de publicações pela integração nas últimas 24 horas.';
  return e.message;
}
