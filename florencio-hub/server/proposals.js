// Propostas e contratos: página pública por link individual, aceite eletrônico com evidências,
// documentos assinados (PDF), notificação por e-mail e a área administrativa do Hub.
import { BASE, fail, notFound, json, body, uid, nowIso, str, sha256, hex, randomToken, updateRow, isDate } from './lib.js';
import { requireAdmin, appOrigin, sendMail } from './auth.js';
import { storage } from './storage.js';
import { extractOutline } from './outline.js';
import { PdfDoc, Flow, COLORS, wrap } from './pdf.js';

const LINK_DAYS_DEFAULT = 15;
const ACCESS_DAYS_AFTER_SIGN = 90;      // prazo para o cliente baixar a cópia pelo mesmo link
const RETENTION_YEARS = 5;              // guarda mínima das evidências (veja o aviso de privacidade)
const CODE_MINUTES = 10;
const MAX_HTML_MB = 15;
const RESERVED = new Set(['florencio-hub', 'apresentacoes', 'css', 'js', 'img', 'api', 'assets', 'static', 'admin', 'login', 'index', 'favicon', 'robots', 'sitemap', 'wp-admin']);
const WHATSAPP_TEXT = 'Olá! Acabei de assinar e aprovar a proposta. Quais são os próximos passos?';
const SIGN_SCRIPT = `${BASE}/assinatura/assinar.js?v=2`;
const SIGN_STYLE = `${BASE}/assinatura/assinar.css?v=2`;

// ---------- Utilidades ----------
export function brl(cents) {
  const v = Math.round(Number(cents) || 0);
  const int = Math.floor(Math.abs(v) / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${v < 0 ? '-' : ''}R$ ${int},${String(Math.abs(v) % 100).padStart(2, '0')}`;
}

export function validCpf(v) {
  if (!/^\d{11}$/.test(v) || /^(\d)\1{10}$/.test(v)) return false;
  for (let k = 9; k < 11; k++) {
    let sum = 0;
    for (let j = 0; j < k; j++) sum += Number(v[j]) * (k + 1 - j);
    if (((sum * 10) % 11) % 10 !== Number(v[k])) return false;
  }
  return true;
}
export const fmtCpf = (v) => `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}`;
export const maskCpf = (v) => (v && v.length === 11 ? `***.${v.slice(3, 6)}.${v.slice(6, 9)}-**` : '');
function maskEmail(e) {
  const [u, d] = String(e || '').split('@');
  if (!d) return '';
  return `${u.slice(0, 2)}${'*'.repeat(Math.max(2, u.length - 2))}@${d}`;
}

// Data e hora no horário de Brasília, com segundos: "09/12/2026 às 14:32:05".
export function fmtBr(iso, env) {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: env?.TIMEZONE || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} às ${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}`;
}

const addDaysIso = (days) => new Date(Date.now() + days * 86400e3).toISOString();
const clientIp = (request) => request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || 'indisponível (ambiente local)';
const ua = (request) => (request.headers.get('user-agent') || '').slice(0, 500);

function protocolCode() {
  const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const r = crypto.getRandomValues(new Uint8Array(8));
  return `FLR-${new Date().getUTCFullYear()}-${[...r].map((b) => A[b % 32]).join('')}`;
}

async function sha256Bytes(bytes) { return hex(await crypto.subtle.digest('SHA-256', bytes)); }

async function readAll(env, key) {
  const obj = await storage(env).get(key);
  if (!obj) return null;
  return new Uint8Array(await new Response(obj.body).arrayBuffer());
}

async function putFile(env, key, bytes, contentType) {
  await storage(env).put(key, bytes, { httpMetadata: { contentType } });
}

async function event(env, { proposal_id, link_id = null, user_id = null, kind, detail = '', request = null }) {
  await env.DB.prepare('INSERT INTO proposal_events (id, proposal_id, link_id, user_id, kind, detail, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), proposal_id, link_id, user_id, kind, String(detail || '').slice(0, 1000), request ? clientIp(request) : '', request ? ua(request) : '', nowIso()).run();
}

async function tooMany(env, key, limit, minutes) {
  const since = new Date(Date.now() - minutes * 60e3).toISOString();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, since).first();
  return r.n >= limit;
}
const hit = (env, key) => env.DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(key, nowIso()).run();

function agreementText(p) {
  const what = p.kind === 'contrato' ? 'deste contrato' : 'desta proposta';
  return `Li e concordo com o escopo e o investimento ${what} (${brl(p.amount_cents)}) e com o registro dos dados necessários à comprovação do aceite eletrônico.`;
}

function successMessage(p) {
  return p.success_message || `Obrigado pela confiança na Florêncio Comunicação. Estamos prontos para iniciar essa nova etapa com a ${p.company_name}.`;
}

export const PRIVACY_TEXT = [
  'Quem trata os dados: Florêncio Comunicação, responsável por esta proposta.',
  'Quais dados: nome do responsável, CPF, assinatura desenhada na tela, endereço IP público, data e hora do servidor, informações do aparelho e do navegador, e o código de verificação, quando usado.',
  'Para quê: comprovar a autoria, a integridade e a data do aceite eletrônico desta proposta, e cumprir obrigações contratuais e legais (LGPD, art. 7º, incisos II, V e VI).',
  `Quem acessa: somente a equipe autorizada da Florêncio Comunicação. Os dados ficam em armazenamento privado, com conexão segura (HTTPS), e não são publicados nem vendidos. O CPF e a assinatura não ficam salvos no seu aparelho.`,
  `Por quanto tempo: pelo período da relação contratual e por, no mínimo, ${RETENTION_YEARS} anos depois dela, para defesa de direitos. Depois disso, os dados podem ser eliminados.`,
  'Seus direitos: você pode pedir acesso, correção ou informações sobre o uso dos seus dados pelo WhatsApp +55 17 98161-3939. Os registros de evidência não podem ser alterados depois da assinatura.',
];

// ---------- Situação da proposta ----------
function linkState(link, proposal, signedProposal) {
  if (link.status === 'assinado') return 'assinado';
  if (signedProposal) return 'proposta_assinada';
  if (link.status === 'revogado') return 'revogado';
  if (link.status === 'substituido') return 'substituido';
  if (proposal.archived_at) return 'revogado';
  if (proposal.declined_at) return 'recusada';
  if (link.expires_at < nowIso()) return 'expirado';
  if (proposal.valid_until && proposal.valid_until < new Date().toISOString().slice(0, 10)) return 'vencida';
  return 'pendente';
}

export function proposalStatus(p, links, signature) {
  if (signature) return 'aprovada';
  if (p.declined_at) return 'recusada';
  if (p.archived_at) return 'arquivada';
  if (!links.length) return 'rascunho';
  const now = nowIso();
  const today = now.slice(0, 10);
  const active = links.filter((l) => l.status === 'ativo' && l.expires_at >= now);
  if (p.valid_until && p.valid_until < today) return 'expirada';
  if (active.length) return active.some((l) => l.first_viewed_at) ? 'visualizada' : 'enviada';
  if (links.some((l) => l.status === 'ativo' && l.expires_at < now)) return 'expirada';
  return 'rascunho';
}

async function findLink(env, token) {
  if (!token || typeof token !== 'string' || token.length < 20 || token.length > 100 || !/^[\w-]+$/.test(token)) return null;
  return env.DB.prepare('SELECT * FROM proposal_links WHERE id = ?').bind(await sha256(token)).first();
}

// ---------- Página pública: /<slug>/ ----------
export async function servePublicPage(request, env, url) {
  const m = url.pathname.match(/^\/([a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?)(\/?)$/);
  if (!m || RESERVED.has(m[1])) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  let proposal;
  try {
    proposal = await env.DB.prepare('SELECT * FROM proposals WHERE slug = ? AND archived_at IS NULL').bind(m[1]).first();
  } catch { return null; } // banco ainda sem a tabela: segue o site normal
  if (!proposal) return null;
  if (!m[2]) return Response.redirect(`${url.origin}/${m[1]}/${url.search}`, 301);

  const token = url.searchParams.get('t');
  let versionId = proposal.current_version_id;
  let lockMessage = null;
  if (token) {
    const link = await findLink(env, token);
    if (link && link.proposal_id === proposal.id) versionId = link.version_id;
    else if (!proposal.public_view) lockMessage = 'Este link não é válido. Confira se ele foi copiado por inteiro ou peça um novo link à Florêncio Comunicação.';
  } else if (!proposal.public_view) {
    lockMessage = 'Esta proposta é acessada somente pelo link individual enviado pela Florêncio Comunicação.';
  }
  if (!versionId) lockMessage = 'Esta proposta ainda não foi publicada.';
  if (lockMessage) return lockPage(lockMessage);

  const version = await env.DB.prepare('SELECT * FROM proposal_versions WHERE id = ?').bind(versionId).first();
  const obj = version && await storage(env).get(version.storage_key);
  if (!obj) return lockPage('Não foi possível abrir a proposta agora. Tente novamente em instantes.', 503);

  const page = new Response(obj.body, { headers: pageHeaders() });
  // O documento oficial é exibido sem alterações; o módulo de assinatura é acrescentado no fim do <body>.
  const inject = `<link rel="stylesheet" href="${SIGN_STYLE}"><script src="${SIGN_SCRIPT}" defer></script>`;
  return new HTMLRewriter().on('body', { element(el) { el.append(inject, { html: true }); } }).transform(page);
}

function pageHeaders() {
  return {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow, noarchive',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'strict-transport-security': 'max-age=31536000',
  };
}

function lockPage(message, status = 200) {
  const esc = message.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Proposta · Florêncio Comunicação</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#123d36;color:#f7f5f1;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;padding:24px;box-sizing:border-box}main{max-width:440px;text-align:center}svg{width:54px;height:54px;fill:#b9cebc}h1{font-size:22px;margin:16px 0 8px}p{color:#c9d4cb;margin:0 0 18px}a{color:#fff;display:inline-block;padding:12px 18px;border:1px solid #b9cebc;border-radius:99px;text-decoration:none}</style></head>
<body><main><svg viewBox="-100 -100 200 200" aria-hidden="true">${[0, 60, 120, 180, 240, 300].map((r) => `<path transform="rotate(${r})" d="M0,-96 C30,-72 30,-36 0,-12 C-30,-36 -30,-72 0,-96Z"/>`).join('')}</svg>
<h1>Florêncio Comunicação</h1><p>${esc}</p><a href="https://wa.me/5517981613939">Falar com a Florêncio</a></main></body></html>`;
  return new Response(html, { status, headers: pageHeaders() });
}

// ---------- Rotas públicas de assinatura (sem login, protegidas pelo token do link) ----------
async function publicContext(env, token) {
  const link = await findLink(env, token);
  if (!link) return null;
  const proposal = await env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(link.proposal_id).first();
  const signature = await env.DB.prepare('SELECT * FROM proposal_signatures WHERE proposal_id = ?').bind(link.proposal_id).first();
  const version = await env.DB.prepare('SELECT id, number, sha256, filename FROM proposal_versions WHERE id = ?').bind(link.version_id).first();
  return { link, proposal, signature, version, state: linkState(link, proposal, signature && signature.link_id !== link.id ? signature : null) };
}

async function documentsReady(env, signatureId) {
  const { results } = await env.DB.prepare('SELECT kind FROM proposal_documents WHERE signature_id = ?').bind(signatureId).all();
  return Object.fromEntries(['proposta', 'termo', 'certificado'].map((k) => [k, results.some((r) => r.kind === k)]));
}

function signedInfo(env, sig, docs) {
  return { protocol: sig.protocol, transaction_id: sig.id, signed_at: sig.signed_at, signed_at_label: fmtBr(sig.signed_at, env), documents: docs };
}

export async function publicRoutes(ctx) {
  const { request, env, url, path, method, exec } = ctx;
  if (!path.startsWith('/assinatura/')) return null;
  const DB = env.DB;
  const ip = clientIp(request);

  if (path === '/assinatura/status' && method === 'GET') {
    const token = url.searchParams.get('t');
    if (!token) return json({ state: 'sem_link' });
    if (await tooMany(env, 'sv:' + ip, 120, 15)) fail(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const c = await publicContext(env, token);
    if (!c) { await hit(env, 'sv:' + ip); return json({ state: 'invalido' }); }
    const { link, proposal, signature, version, state } = c;
    const out = {
      state,
      kind: proposal.kind,
      title: proposal.title,
      company: proposal.company_name,
      amount_label: brl(proposal.amount_cents),
      signer_name: link.signer_name,
      version: version ? { id: version.id, number: version.number, sha256: version.sha256 } : null,
      expires_at_label: fmtBr(link.expires_at, env),
      require_code: !!proposal.require_code,
      code_sent_to: proposal.require_code ? maskEmail(link.signer_email || proposal.responsible_email) : '',
      agreement_text: agreementText(proposal),
      privacy: PRIVACY_TEXT,
      success_title: 'Proposta aprovada com sucesso!',
      success_message: successMessage(proposal),
      whatsapp: `https://wa.me/${(proposal.whatsapp || '5517981613939').replace(/\D/g, '')}?text=${encodeURIComponent(WHATSAPP_TEXT)}`,
    };
    if (state === 'assinado') {
      if (link.access_until && link.access_until < nowIso()) out.state = 'acesso_expirado';
      else out.signed = signedInfo(env, signature, await documentsReady(env, signature.id));
    }
    if (state === 'pendente') {
      // Visualização: registrada só quando o navegador executa a página (não conta pré-visualizações do WhatsApp).
      const now = nowIso();
      const recent = link.last_viewed_at && (Date.now() - new Date(link.last_viewed_at)) < 30 * 60e3;
      await DB.prepare('UPDATE proposal_links SET view_count = view_count + 1, last_viewed_at = ?, first_viewed_at = COALESCE(first_viewed_at, ?) WHERE id = ?').bind(now, now, link.id).run();
      if (!recent) await event(env, { proposal_id: proposal.id, link_id: link.id, kind: link.first_viewed_at ? 'visualizada_novamente' : 'visualizada', detail: link.signer_name, request });
    }
    return json(out);
  }

  if (path === '/assinatura/codigo' && method === 'POST') {
    const b = await body(request);
    const c = await publicContext(env, b.t);
    if (!c) fail(404, 'Link inválido.');
    if (c.state !== 'pendente') fail(409, 'Esta proposta não está disponível para assinatura.');
    if (!c.proposal.require_code) fail(400, 'Esta proposta não exige código.');
    const to = c.link.signer_email || c.proposal.responsible_email;
    if (!to) fail(400, 'Não há e-mail cadastrado para enviar o código. Fale com a Florêncio Comunicação.');
    const last = await DB.prepare('SELECT created_at FROM proposal_codes WHERE link_id = ? ORDER BY created_at DESC LIMIT 1').bind(c.link.id).first();
    if (last && Date.now() - new Date(last.created_at) < 60e3) fail(429, 'Aguarde 1 minuto para pedir um novo código.');
    if (await tooMany(env, 'oc:' + c.link.id, 5, 60) || await tooMany(env, 'oc:' + ip, 10, 60)) fail(429, 'Limite de códigos atingido. Tente novamente mais tarde.');
    await hit(env, 'oc:' + c.link.id); await hit(env, 'oc:' + ip);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    const sent = await sendMail(env, to, `Seu código para assinar: ${code}`,
      `Olá, ${c.link.signer_name}!\n\nSeu código para assinar "${c.proposal.title}" é:\n\n${code}\n\nEle vale por ${CODE_MINUTES} minutos. Se você não pediu este código, ignore este e-mail.\n\nFlorêncio Comunicação`);
    if (!sent) fail(503, 'Não foi possível enviar o código agora. Fale com a Florêncio Comunicação.');
    await DB.prepare('INSERT INTO proposal_codes (id, link_id, code_hash, sent_to, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid(), c.link.id, await sha256(c.link.id + ':' + code), to, nowIso(), new Date(Date.now() + CODE_MINUTES * 60e3).toISOString()).run();
    await event(env, { proposal_id: c.proposal.id, link_id: c.link.id, kind: 'codigo_enviado', detail: maskEmail(to), request });
    return json({ ok: true, sent_to: maskEmail(to) });
  }

  if (path === '/assinatura/assinar' && method === 'POST') {
    return sign(ctx);
  }

  if (path === '/assinatura/documento' && method === 'GET') {
    const c = await publicContext(env, url.searchParams.get('t'));
    if (!c || c.state !== 'assinado') fail(404, 'Documento não disponível.');
    if (c.link.access_until && c.link.access_until < nowIso()) fail(410, 'O prazo para baixar a cópia por este link terminou. Peça uma cópia à Florêncio Comunicação.');
    const kind = url.searchParams.get('tipo') || 'termo';
    if (!['proposta', 'termo', 'certificado'].includes(kind)) fail(400, 'Documento inválido.');
    await ensureDocuments(env, c.signature.id);
    const res = await documentResponse(env, c.signature.id, kind, true);
    await event(env, { proposal_id: c.proposal.id, link_id: c.link.id, kind: 'copia_baixada', detail: kind, request });
    exec?.waitUntil(notifyApproval(env, c.signature.id, url).catch(() => {}));
    return res;
  }

  return json({ error: 'Rota não encontrada.' }, 404);
}

// Recebe a assinatura. Só responde "aprovado" depois que tudo foi gravado no banco.
async function sign({ request, env, url, exec }) {
  const DB = env.DB;
  const ip = clientIp(request);
  if (await tooMany(env, 'sg:' + ip, 20, 15)) fail(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
  const raw = await request.text();
  if (raw.length > 1_500_000) fail(413, 'Assinatura muito grande. Limpe e desenhe novamente.');
  let b;
  try { b = JSON.parse(raw); } catch { fail(400, 'Requisição inválida.'); }
  const c = await publicContext(env, b.t);
  if (!c) { await hit(env, 'sg:' + ip); fail(404, 'Link inválido.'); }
  const { link, proposal, version } = c;

  // Repetição do mesmo envio (ex.: a conexão caiu depois de gravar): devolve o mesmo protocolo.
  if (c.state === 'assinado') {
    if (b.idem && c.signature.idempotency_key === String(b.idem)) {
      return json({ ok: true, accepted: true, ...signedInfo(env, c.signature, await documentsReady(env, c.signature.id)) });
    }
    fail(409, 'Esta proposta já foi assinada por este link.', { state: 'assinado' });
  }
  const messages = {
    proposta_assinada: 'Esta proposta já foi aprovada.', revogado: 'Este link foi cancelado. Peça um novo link à Florêncio Comunicação.',
    substituido: 'A proposta foi atualizada. Peça o novo link à Florêncio Comunicação.', expirado: 'Este link expirou. Peça um novo link à Florêncio Comunicação.',
    recusada: 'Esta proposta foi encerrada.', vencida: 'O prazo de validade desta proposta terminou.',
  };
  if (c.state !== 'pendente') fail(409, messages[c.state] || 'Esta proposta não está disponível para assinatura.', { state: c.state });
  if (!version || b.version_id !== version.id || b.document_sha256 !== version.sha256) {
    fail(409, 'A proposta exibida não é a versão atual. Recarregue a página e confira antes de assinar.', { state: 'recarregar' });
  }
  if (b.accepted !== true) fail(400, 'Confirme que leu e concorda com a proposta.');
  const cpf = String(b.cpf || '').replace(/\D/g, '');
  if (!validCpf(cpf)) { await hit(env, 'sg:' + ip); fail(400, 'CPF inválido. Confira os números.'); }

  // Assinatura: imagem PNG + traçado.
  const png = decodePng(b.signature);
  const strokes = cleanStrokes(b.strokes);

  // Código de verificação (quando exigido).
  let codeRow = null;
  if (proposal.require_code) {
    const code = String(b.code || '').replace(/\D/g, '');
    codeRow = await DB.prepare('SELECT * FROM proposal_codes WHERE link_id = ? ORDER BY created_at DESC LIMIT 1').bind(link.id).first();
    if (!codeRow) fail(400, 'Peça o código de verificação antes de assinar.', { field: 'code' });
    if (codeRow.expires_at < nowIso() || codeRow.attempts >= 5) fail(400, 'O código expirou. Peça um novo código.', { field: 'code' });
    if (!code || (await sha256(link.id + ':' + code)) !== codeRow.code_hash) {
      await DB.prepare('UPDATE proposal_codes SET attempts = attempts + 1 WHERE id = ?').bind(codeRow.id).run();
      fail(400, 'Código incorreto. Confira o e-mail e tente de novo.', { field: 'code' });
    }
  }

  const id = uid();
  const protocol = protocolCode();
  const signedAt = nowIso();
  const signatureSha = await sha256Bytes(png);
  const signatureKey = `propostas/${proposal.id}/assinaturas/${id}/assinatura.png`;
  const device = deviceInfo(request, b.device, strokes.pointer);
  const agreement = agreementText(proposal);
  const retainUntil = new Date(Date.now() + RETENTION_YEARS * 365.25 * 86400e3).toISOString();
  const evidence = {
    transacao: id,
    protocolo: protocol,
    proposta: { id: proposal.id, tipo: proposal.kind, titulo: proposal.title, cliente: proposal.company_name, valor: brl(proposal.amount_cents), valor_centavos: proposal.amount_cents },
    documento: { versao_id: version.id, versao: version.number, arquivo: version.filename, sha256: version.sha256 },
    signatario: { nome: link.signer_name, cpf, email_cadastrado: link.signer_email || proposal.responsible_email || '' },
    aceite: { concordou: true, texto: agreement, texto_sha256: await sha256(agreement) },
    assinatura_manuscrita: { png_sha256: signatureSha, tracos: strokes.strokes.length, pontos: strokes.points, proporcao: strokes.aspect },
    verificacao_codigo: codeRow ? { canal: 'e-mail', destino: maskEmail(codeRow.sent_to), verificado_em: signedAt } : null,
    conexao: { ip, user_agent: ua(request) },
    dispositivo: device,
    link: { id_hash: link.id, criado_em: link.created_at, expira_em: link.expires_at, primeira_visualizacao: link.first_viewed_at },
    horario_servidor: { utc: signedAt, brasilia: fmtBr(signedAt, env), fonte: 'Relógio do servidor Cloudflare Workers (sincronizado por NTP)' },
  };
  const evidenceJson = JSON.stringify(evidence);
  const evidenceSha = await sha256(evidenceJson);

  await putFile(env, signatureKey, png, 'image/png');
  const now = signedAt;
  const stmts = [
    DB.prepare(`INSERT INTO proposal_signatures (id, protocol, proposal_id, version_id, link_id, signer_name, cpf, amount_cents, document_sha256,
        signature_key, signature_sha256, strokes, agreement_text, ip, user_agent, device, code_verified_at, idempotency_key, signed_at, evidence, evidence_sha256, retain_until)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM proposal_links WHERE id = ? AND status = 'ativo' AND expires_at > ?)
        AND EXISTS (SELECT 1 FROM proposals WHERE id = ? AND current_version_id = ? AND declined_at IS NULL AND archived_at IS NULL AND amount_cents = ?)`)
      .bind(id, protocol, proposal.id, version.id, link.id, link.signer_name, cpf, proposal.amount_cents, version.sha256,
        signatureKey, signatureSha, JSON.stringify({ aspect: strokes.aspect, strokes: strokes.strokes }), agreement, ip, ua(request), JSON.stringify(device),
        codeRow ? now : null, b.idem ? String(b.idem).slice(0, 80) : null, now, evidenceJson, evidenceSha, retainUntil,
        link.id, now, proposal.id, version.id, proposal.amount_cents),
    DB.prepare(`UPDATE proposal_links SET status = 'assinado', access_until = ? WHERE id = ? AND EXISTS (SELECT 1 FROM proposal_signatures WHERE id = ?)`)
      .bind(addDaysIso(ACCESS_DAYS_AFTER_SIGN), link.id, id),
    DB.prepare(`INSERT INTO proposal_events (id, proposal_id, link_id, kind, detail, ip, user_agent, created_at)
      SELECT ?, ?, ?, 'assinada', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM proposal_signatures WHERE id = ?)`)
      .bind(uid(), proposal.id, link.id, `${link.signer_name} · protocolo ${protocol}`, ip, ua(request), now, id),
    DB.prepare('INSERT INTO proposal_notifications (signature_id) SELECT ? WHERE EXISTS (SELECT 1 FROM proposal_signatures WHERE id = ?)').bind(id, id),
    DB.prepare("UPDATE proposals SET updated_at = ? WHERE id = ?").bind(now, proposal.id),
  ];
  if (codeRow) stmts.push(DB.prepare('UPDATE proposal_codes SET verified_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM proposal_signatures WHERE id = ?)').bind(now, codeRow.id, id));
  try {
    await DB.batch(stmts);
  } catch (e) {
    await storage(env).delete(signatureKey).catch(() => {});
    if (/UNIQUE/i.test(String(e?.message))) fail(409, 'Esta proposta já foi assinada.', { state: 'proposta_assinada' });
    throw e;
  }
  const saved = await DB.prepare('SELECT * FROM proposal_signatures WHERE id = ?').bind(id).first();
  if (!saved) {
    await storage(env).delete(signatureKey).catch(() => {});
    fail(409, 'Não foi possível registrar: o link expirou ou a proposta mudou. Recarregue a página.', { state: 'recarregar' });
  }
  // Documentos e e-mail: preparados em seguida, sem atrasar a confirmação. Se falharem, são refeitos sob demanda.
  exec?.waitUntil(finalize(env, id, url).catch((e) => console.error('Finalização da assinatura falhou:', id, e?.message)));
  return json({ ok: true, accepted: true, ...signedInfo(env, saved, { proposta: false, termo: false, certificado: false }) });
}

function decodePng(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) fail(400, 'Desenhe sua assinatura na área indicada.');
  let bin;
  try { bin = atob(m[1]); } catch { fail(400, 'Assinatura inválida. Limpe e desenhe novamente.'); }
  if (bin.length < 200 || bin.length > 800_000) fail(400, 'Assinatura inválida. Limpe e desenhe novamente.');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (sig.some((v, i) => bytes[i] !== v)) fail(400, 'Assinatura inválida. Limpe e desenhe novamente.');
  const w = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
  const h = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
  if (w < 50 || h < 20 || w > 4000 || h > 4000) fail(400, 'Assinatura inválida. Limpe e desenhe novamente.');
  return bytes;
}

function cleanStrokes(input) {
  const aspect = Math.min(8, Math.max(0.5, Number(input?.aspect) || 3));
  const list = Array.isArray(input?.strokes) ? input.strokes.slice(0, 300) : [];
  let points = 0, length = 0;
  const strokes = [];
  for (const s of list) {
    if (!Array.isArray(s)) continue;
    const out = [];
    for (const p of s.slice(0, 5000)) {
      if (!Array.isArray(p)) continue;
      const x = Math.min(1, Math.max(0, Number(p[0]))), y = Math.min(1, Math.max(0, Number(p[1])));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const q = [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
      if (out.length) { const [px, py] = out[out.length - 1]; length += Math.hypot((q[0] - px) * aspect, q[1] - py); }
      out.push(q);
    }
    if (out.length) { strokes.push(out); points += out.length; }
    if (points > 20000) break;
  }
  if (points < 8 || length < 0.25) fail(400, 'A assinatura está muito curta. Desenhe sua assinatura completa.');
  const pointer = ['touch', 'pen', 'mouse'].includes(input?.pointer) ? input.pointer : 'desconhecido';
  return { aspect: Math.round(aspect * 1000) / 1000, strokes, points, pointer };
}

function deviceInfo(request, d, pointer) {
  const pickStr = (v, max = 120) => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? v : null);
  const src = d && typeof d === 'object' ? d : {};
  const cf = request.cf || {};
  const agent = ua(request);
  return {
    navegador_informado: {
      plataforma: pickStr(src.platform), idioma: pickStr(src.language), idiomas: pickStr(src.languages, 200),
      fuso_horario: pickStr(src.timezone, 60), deslocamento_utc_min: pickStr(src.tzOffset),
      tela: pickStr(src.screen, 40), janela: pickStr(src.viewport, 40), densidade_pixels: pickStr(src.dpr),
      orientacao: pickStr(src.orientation, 40), pontos_toque: pickStr(src.touchPoints), movel: pickStr(src.mobile, 10),
      marca: pickStr(src.brands, 200), aplicativo_interno: pickStr(src.inApp, 40), horario_aparelho: pickStr(src.clientTime, 40),
    },
    entrada_assinatura: pointer,
    aplicativo_detectado: /Instagram/i.test(agent) ? 'Instagram' : /FBAN|FBAV/i.test(agent) ? 'Facebook' : /WhatsApp/i.test(agent) ? 'WhatsApp' : null,
    idioma_http: (request.headers.get('accept-language') || '').slice(0, 120),
    rede: {
      pais: cf.country || null, regiao: cf.region || null, cidade: cf.city || null, fuso: cf.timezone || null,
      asn: cf.asn || null, provedor: cf.asOrganization || null, datacenter: cf.colo || null,
      tls: cf.tlsVersion || null, protocolo_http: cf.httpProtocol || null,
    },
  };
}

// ---------- Documentos assinados ----------
const DOC_NAMES = {
  proposta: (p, s) => `${p.slug}-proposta-aprovada-${s.protocol}.pdf`,
  termo: (p, s) => `${p.slug}-termo-de-aceite-${s.protocol}.pdf`,
  certificado: (p, s) => `${p.slug}-certificado-de-evidencias-${s.protocol}.pdf`,
};

export async function ensureDocuments(env, signatureId) {
  const DB = env.DB;
  const sig = await DB.prepare('SELECT * FROM proposal_signatures WHERE id = ?').bind(signatureId).first();
  if (!sig) return;
  const have = await documentsReady(env, sig.id);
  if (have.proposta && have.termo && have.certificado) return;
  const proposal = await DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(sig.proposal_id).first();
  const version = await DB.prepare('SELECT * FROM proposal_versions WHERE id = ?').bind(sig.version_id).first();
  const ctx = { env, sig, proposal, version, evidence: JSON.parse(sig.evidence), strokes: JSON.parse(sig.strokes) };
  for (const kind of ['proposta', 'termo', 'certificado']) {
    if (have[kind]) continue;
    if (kind === 'certificado') {
      const { results } = await DB.prepare('SELECT kind, sha256 FROM proposal_documents WHERE signature_id = ?').bind(sig.id).all();
      ctx.docHashes = Object.fromEntries(results.map((r) => [r.kind, r.sha256]));
      const { results: events } = await DB.prepare('SELECT kind, detail, ip, created_at FROM proposal_events WHERE proposal_id = ? AND (link_id = ? OR link_id IS NULL) ORDER BY created_at').bind(sig.proposal_id, sig.link_id).all();
      ctx.events = events;
    }
    const bytes = kind === 'proposta' ? proposalPdf(ctx) : kind === 'termo' ? termPdf(ctx) : certificatePdf(ctx);
    const hash = await sha256Bytes(bytes);
    const key = `propostas/${proposal.id}/assinaturas/${sig.id}/${kind}-${hash.slice(0, 16)}.pdf`;
    await putFile(env, key, bytes, 'application/pdf');
    // INSERT OR IGNORE: se outra requisição gerou ao mesmo tempo, vale o primeiro registro (o documento não muda depois).
    const r = await DB.prepare('INSERT OR IGNORE INTO proposal_documents (signature_id, kind, storage_key, filename, size, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(sig.id, kind, key, DOC_NAMES[kind](proposal, sig), bytes.length, hash, nowIso()).run();
    if (!r.meta?.changes) await storage(env).delete(key).catch(() => {});
    else await event(env, { proposal_id: proposal.id, link_id: sig.link_id, kind: 'documento_gerado', detail: `${kind} · SHA-256 ${hash}` });
  }
}

async function documentResponse(env, signatureId, kind, download) {
  const d = await env.DB.prepare('SELECT * FROM proposal_documents WHERE signature_id = ? AND kind = ?').bind(signatureId, kind).first();
  if (!d) fail(503, 'O documento ainda está sendo preparado. Tente novamente em instantes.');
  const obj = await storage(env).get(d.storage_key);
  if (!obj) fail(404, 'Arquivo não encontrado.');
  return new Response(obj.body, {
    headers: {
      'content-type': 'application/pdf', 'content-length': String(d.size), 'cache-control': 'private, no-store',
      'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(d.filename)}`,
      'x-content-type-options': 'nosniff', 'x-document-sha256': d.sha256,
    },
  });
}

function docFooter(ctx) {
  return `Protocolo ${ctx.sig.protocol} · Transação ${ctx.sig.id} · Documento original SHA-256 ${ctx.version.sha256}`;
}

function headerBlock(f, ctx, label, title) {
  const { proposal, sig, env } = ctx;
  f.label(label);
  f.heading(title, 1);
  f.kv('Cliente', proposal.company_name);
  f.kv('Proposta', proposal.title);
  f.kv('Investimento', brl(sig.amount_cents));
  f.kv('Responsável', sig.signer_name);
  f.kv('Aprovada em', `${fmtBr(sig.signed_at, env)} (horário de Brasília)`);
  f.kv('Protocolo', sig.protocol);
  f.rule();
}

function signatureBox(f, ctx, { height = 90 } = {}) {
  const { doc } = f;
  f.ensure(height + 70);
  const x = f.left, w = 280;
  doc.rect(f.page, x, f.y, w, height, '#ffffff');
  doc.signature(f.page, ctx.strokes, x + 8, f.y + 6, w - 16, height - 12);
  f.y += height + 2;
  doc.line(f.page, x, f.y, x + w, f.y, { width: 0.8, color: COLORS.ink });
  f.y += 6;
  f.para(ctx.sig.signer_name, { size: 10, bold: true, gap: 0 });
  f.para(`CPF ${fmtCpf(ctx.sig.cpf)} · ${fmtBr(ctx.sig.signed_at, ctx.env)} (horário de Brasília)`, { size: 8, color: COLORS.muted, gap: 0 });
  f.para('Assinatura manuscrita feita na tela e reproduzida a partir do traçado registrado.', { size: 7.5, color: COLORS.muted, gap: 6 });
}

function proposalPdf(ctx) {
  const { proposal, version, sig, env } = ctx;
  const doc = new PdfDoc({ title: `${proposal.title} · ${proposal.company_name}`, subject: `Proposta aprovada · protocolo ${sig.protocol}` });
  const f = new Flow(doc, { headerTitle: `${proposal.title} · ${proposal.company_name} · versão aprovada`, footer: docFooter(ctx) });
  headerBlock(f, ctx, proposal.kind === 'contrato' ? 'Contrato aprovado' : 'Proposta comercial aprovada', proposal.title);
  f.kv('Versão aprovada', `nº ${version.number} · ${version.filename} · ${Math.round(version.size / 1024)} KB`);
  f.kv('SHA-256 do documento', version.sha256);
  f.para('Este PDF reproduz, na ordem original, o conteúdo textual integral da versão aprovada. A versão visual original (HTML, com imagens e interações) fica arquivada sem alterações no Florêncio Hub e é identificada pelo hash SHA-256 acima.', { size: 8, color: COLORS.muted, gap: 10 });
  f.rule();
  for (const b of JSON.parse(version.outline || '[]')) {
    if (b.t === 'h1') f.heading(b.s, 2);
    else if (b.t === 'h2') f.heading(b.s, 2);
    else if (b.t === 'h3') f.heading(b.s, 3);
    else if (b.t === 'label') f.label(b.s);
    else if (b.t === 'li') f.para(b.s, { indent: 14, bullet: '•', gap: 2 });
    else if (b.t === 'small') f.para(b.s, { size: 8, color: COLORS.muted });
    else if (b.t === 'big') f.para(b.s, { size: 24, bold: true, color: COLORS.green, lineHeight: 1.2 });
    else f.para(b.s);
  }
  f.ensure(250);
  f.rule();
  f.heading('Aceite eletrônico', 2);
  f.para(`${sig.signer_name} aprovou esta proposta eletronicamente em ${fmtBr(sig.signed_at, env)} (horário de Brasília), com a declaração: "${sig.agreement_text}"`);
  signatureBox(f, ctx, { height: 70 });
  f.para('As evidências completas do aceite estão no Certificado de evidências do mesmo protocolo.', { size: 8, color: COLORS.muted });
  return f.finish();
}

function termPdf(ctx) {
  const { proposal, version, sig, env, evidence } = ctx;
  const doc = new PdfDoc({ title: `Termo de aceite · ${proposal.company_name}`, subject: `Protocolo ${sig.protocol}` });
  const f = new Flow(doc, { headerTitle: `Termo de aceite eletrônico · ${proposal.company_name}`, footer: docFooter(ctx) });
  headerBlock(f, ctx, 'Documento de assinatura', 'Termo de aceite eletrônico');
  f.heading('Declaração do responsável', 3);
  f.para(`Eu, ${sig.signer_name}, inscrito(a) no CPF ${fmtCpf(sig.cpf)}, na qualidade de responsável por ${proposal.company_name}, declaro que li a ${proposal.kind === 'contrato' ? 'o contrato' : 'proposta'} "${proposal.title}", no valor de ${brl(sig.amount_cents)}, e manifesto minha concordância por meio desta assinatura eletrônica.`);
  f.para(`Texto aceito na tela: "${sig.agreement_text}"`, { size: 9, color: COLORS.muted });
  f.para('As partes reconhecem este meio de comprovação de autoria e integridade, nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001.', { size: 9, color: COLORS.muted, gap: 12 });
  f.heading('Documento aprovado', 3);
  f.kv('Versão', `nº ${version.number} · ${version.filename}`);
  f.kv('SHA-256 do documento', version.sha256);
  f.kv('Transação', sig.id);
  f.kv('Endereço IP', sig.ip);
  if (evidence.verificacao_codigo) f.kv('Código de verificação', `Confirmado pelo e-mail ${evidence.verificacao_codigo.destino}`);
  f.space(14);
  f.heading('Assinatura', 3);
  signatureBox(f, ctx, { height: 110 });
  return f.finish();
}

function certificatePdf(ctx) {
  const { proposal, version, sig, env, evidence } = ctx;
  const doc = new PdfDoc({ title: `Certificado de evidências · ${sig.protocol}`, subject: `${proposal.title} · ${proposal.company_name}` });
  const f = new Flow(doc, { headerTitle: `Certificado de evidências · protocolo ${sig.protocol}`, footer: docFooter(ctx) });
  headerBlock(f, ctx, 'Aceite eletrônico', 'Certificado de evidências');
  const dv = evidence.dispositivo || {};
  const nav = dv.navegador_informado || {};
  const rede = dv.rede || {};
  f.heading('Transação', 3);
  f.kv('Identificador único', sig.id);
  f.kv('Protocolo', sig.protocol);
  f.kv('Data e hora (UTC)', sig.signed_at);
  f.kv('Data e hora (Brasília)', fmtBr(sig.signed_at, env));
  f.kv('Fonte do horário', evidence.horario_servidor?.fonte || 'Relógio do servidor');
  f.heading('Documento', 3);
  f.kv('Título', proposal.title);
  f.kv('Cliente', proposal.company_name);
  f.kv('Valor', brl(sig.amount_cents));
  f.kv('Versão', `nº ${version.number} · ${version.filename} · ${version.size} bytes`);
  f.kv('SHA-256 do HTML original', version.sha256);
  if (ctx.docHashes?.proposta) f.kv('SHA-256 do PDF da proposta', ctx.docHashes.proposta);
  if (ctx.docHashes?.termo) f.kv('SHA-256 do termo de aceite', ctx.docHashes.termo);
  f.heading('Signatário', 3);
  f.kv('Nome', sig.signer_name);
  f.kv('CPF (validado)', fmtCpf(sig.cpf));
  if (evidence.signatario?.email_cadastrado) f.kv('E-mail cadastrado', evidence.signatario.email_cadastrado);
  f.kv('Verificação por código', evidence.verificacao_codigo ? `Código enviado para ${evidence.verificacao_codigo.destino} e confirmado em ${fmtBr(evidence.verificacao_codigo.verificado_em, env)}` : 'Não exigida para esta proposta');
  f.heading('Concordância', 3);
  f.kv('Confirmação', 'Caixa de concordância marcada pelo signatário antes do envio');
  f.kv('Texto aceito', sig.agreement_text);
  f.kv('SHA-256 do texto', evidence.aceite?.texto_sha256);
  f.heading('Conexão e dispositivo', 3);
  f.kv('IP público', sig.ip);
  f.kv('Navegador (User-Agent)', sig.user_agent || '—');
  f.kv('Aplicativo detectado', dv.aplicativo_detectado || 'Nenhum (navegador)');
  f.kv('Plataforma', [nav.plataforma, nav.marca, nav.movel === true || nav.movel === 'true' ? 'celular' : null].filter(Boolean).join(' · ') || '—');
  f.kv('Tela e janela', [nav.tela && `tela ${nav.tela}`, nav.janela && `janela ${nav.janela}`, nav.densidade_pixels && `densidade ${nav.densidade_pixels}`, nav.orientacao].filter(Boolean).join(' · ') || '—');
  f.kv('Idioma e fuso do aparelho', [nav.idioma, nav.fuso_horario, nav.horario_aparelho && `relógio do aparelho ${nav.horario_aparelho}`].filter(Boolean).join(' · ') || '—');
  f.kv('Entrada da assinatura', { touch: 'Toque (dedo)', pen: 'Caneta digital', mouse: 'Mouse' }[dv.entrada_assinatura] || 'Não identificada');
  f.kv('Rede (aproximada)', [rede.cidade, rede.regiao, rede.pais, rede.provedor, rede.asn && `AS${rede.asn}`].filter(Boolean).join(' · ') || '—');
  f.kv('Conexão segura', [rede.tls, rede.protocolo_http].filter(Boolean).join(' · ') || '—');
  f.heading('Assinatura manuscrita', 3);
  f.kv('SHA-256 da imagem (PNG)', sig.signature_sha256);
  f.kv('Traçado', `${evidence.assinatura_manuscrita?.tracos} traço(s), ${evidence.assinatura_manuscrita?.pontos} pontos`);
  signatureBox(f, ctx, { height: 70 });
  f.heading('Linha do tempo', 3);
  const LABEL = { link_gerado: 'Link individual gerado', visualizada: 'Proposta aberta pelo link', visualizada_novamente: 'Proposta aberta novamente', codigo_enviado: 'Código de verificação enviado', assinada: 'Aceite registrado', documento_gerado: 'Documento gerado', versao_publicada: 'Versão publicada', criada: 'Proposta cadastrada' };
  for (const e of (ctx.events || []).filter((x) => LABEL[x.kind] && x.kind !== 'documento_gerado').slice(0, 40)) {
    f.kv(fmtBr(e.created_at, env), `${LABEL[e.kind]}${e.ip ? ` · IP ${e.ip}` : ''}`, { labelWidth: 120, size: 8 });
  }
  f.heading('Integridade', 3);
  f.kv('SHA-256 das evidências', sig.evidence_sha256);
  f.para('O hash das evidências é calculado sobre o registro completo do aceite (JSON), gravado no banco do Florêncio Hub no momento da assinatura. Assinaturas, versões, documentos e histórico são somente de inclusão: o sistema bloqueia alterações e exclusões depois de gravados. Para conferir a integridade de um arquivo, calcule o SHA-256 dele e compare com o valor registrado aqui.', { size: 8, color: COLORS.muted });
  f.para(`Guarda: evidências e documentos mantidos em armazenamento privado até, no mínimo, ${fmtBr(sig.retain_until, env).slice(0, 10)}.`, { size: 8, color: COLORS.muted });
  return f.finish();
}

// ---------- Notificação por e-mail ----------
export async function finalize(env, signatureId, url) {
  await ensureDocuments(env, signatureId);
  await notifyApproval(env, signatureId, url);
}

export function notifyAddress(env) {
  return (env.PROPOSALS_NOTIFY_EMAIL || env.NOTIFY_EMAIL || '').trim();
}

export async function notifyApproval(env, signatureId, url, { force = false } = {}) {
  const DB = env.DB;
  const n = await DB.prepare('SELECT * FROM proposal_notifications WHERE signature_id = ?').bind(signatureId).first();
  if (!n || (n.sent_at && !force)) return n?.sent_at ? { ok: true, already: true } : { ok: false };
  const sig = await DB.prepare('SELECT * FROM proposal_signatures WHERE id = ?').bind(signatureId).first();
  const p = await DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(sig.proposal_id).first();
  const to = notifyAddress(env);
  const record = async (ok, err) => {
    await DB.prepare('UPDATE proposal_notifications SET attempts = attempts + 1, sent_at = ?, sent_to = ?, last_error = ? WHERE signature_id = ?')
      .bind(ok ? nowIso() : n.sent_at, ok ? to : n.sent_to, ok ? '' : err, signatureId).run();
    await event(env, { proposal_id: p.id, link_id: sig.link_id, kind: ok ? 'email_enviado' : 'email_falhou', detail: ok ? to : err });
  };
  if (!to) { await record(false, 'E-mail institucional não configurado (PROPOSALS_NOTIFY_EMAIL).'); return { ok: false }; }
  const link = `${appOrigin(env, url)}${BASE}/propostas/${p.id}`;
  const subject = `${p.kind === 'contrato' ? 'CONTRATO ASSINADO' : 'PROPOSTA APROVADA'} | ${p.company_name.toUpperCase()} | ${brl(sig.amount_cents)}`;
  const when = `${fmtBr(sig.signed_at, env)} (horário de Brasília)`;
  const rows = [['Cliente', p.company_name], ['Proposta aprovada', p.title], ['Investimento', brl(sig.amount_cents)], ['Responsável', sig.signer_name], ['Data e horário do aceite', when], ['Protocolo de assinatura', sig.protocol]];
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nDocumentos assinados e evidências (acesso com login no Florêncio Hub):\n${link}\n\nFlorêncio Hub`;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<div style="font-family:Arial,sans-serif;color:#19201e;max-width:560px"><div style="background:#123d36;color:#f7f5f1;padding:18px 22px;border-radius:12px 12px 0 0"><b style="font-size:18px">${esc(subject)}</b></div>
<table style="width:100%;border-collapse:collapse;border:1px solid #dcded8;border-top:0">${rows.map(([k, v]) => `<tr><td style="padding:10px 14px;color:#64706a;font-size:13px;border-bottom:1px solid #eee;width:45%">${esc(k)}</td><td style="padding:10px 14px;font-size:14px;border-bottom:1px solid #eee"><b>${esc(v)}</b></td></tr>`).join('')}</table>
<p style="margin:20px 0"><a href="${esc(link)}" style="background:#123d36;color:#fff;padding:12px 18px;border-radius:99px;text-decoration:none;font-weight:bold">Abrir documentos assinados</a></p>
<p style="font-size:12px;color:#64706a">O link abre a proposta no Florêncio Hub e exige login. Os documentos não são enviados como anexo para proteger os dados pessoais do signatário.</p></div>`;
  const ok = await sendMail(env, to, subject, text, html);
  await record(ok, ok ? '' : 'O provedor de e-mail recusou o envio ou não está configurado (RESEND_API_KEY e MAIL_FROM).');
  return { ok };
}

// ---------- Área administrativa (somente administradoras) ----------
async function loadProposal(env, id) {
  const p = await env.DB.prepare('SELECT * FROM proposals WHERE id = ?').bind(id).first();
  if (!p) notFound();
  return p;
}

function proposalFields(b, partial) {
  const f = {};
  if (b.title !== undefined) { f.title = str(b.title, 200).trim(); if (!f.title) fail(400, 'Informe o título.'); }
  if (b.kind !== undefined) { if (!['proposta', 'contrato'].includes(b.kind)) fail(400, 'Tipo inválido.'); f.kind = b.kind; }
  if (b.company_name !== undefined) { f.company_name = str(b.company_name, 160).trim(); if (!f.company_name) fail(400, 'Informe o nome do cliente para os documentos.'); }
  if (b.amount !== undefined) {
    const v = typeof b.amount === 'number' ? b.amount : Number(String(b.amount).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 1e9) fail(400, 'Valor inválido.');
    f.amount_cents = Math.round(v * 100);
  }
  if (b.slug !== undefined) {
    const s = String(b.slug).trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(s) || RESERVED.has(s)) fail(400, 'Endereço inválido. Use letras minúsculas, números e hífen (ex.: catanho).');
    f.slug = s;
  }
  if (b.responsible_name !== undefined) { f.responsible_name = str(b.responsible_name, 160).trim(); if (!f.responsible_name) fail(400, 'Informe o responsável que vai assinar.'); }
  if (b.responsible_email !== undefined) {
    f.responsible_email = String(b.responsible_email || '').trim().toLowerCase();
    if (f.responsible_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.responsible_email)) fail(400, 'E-mail do responsável inválido.');
  }
  if (b.responsible_phone !== undefined) f.responsible_phone = str(b.responsible_phone, 40);
  if (b.valid_until !== undefined) { if (b.valid_until && !isDate(b.valid_until)) fail(400, 'Data de validade inválida.'); f.valid_until = b.valid_until || null; }
  if (b.require_code !== undefined) f.require_code = b.require_code ? 1 : 0;
  if (b.public_view !== undefined) f.public_view = b.public_view ? 1 : 0;
  if (b.success_message !== undefined) f.success_message = str(b.success_message, 600).trim();
  if (b.whatsapp !== undefined) f.whatsapp = String(b.whatsapp || '').replace(/\D/g, '').slice(0, 15) || '5517981613939';
  if (!partial) for (const k of ['title', 'company_name', 'slug', 'responsible_name']) if (!f[k]) fail(400, 'Preencha os campos obrigatórios.');
  return f;
}

function linkOut(l, env) {
  const now = nowIso();
  return {
    id: l.id.slice(0, 16), signer_name: l.signer_name, signer_email: l.signer_email, status: l.status,
    expired: l.status === 'ativo' && l.expires_at < now,
    created_at: l.created_at, expires_at: l.expires_at, expires_label: fmtBr(l.expires_at, env),
    first_viewed_at: l.first_viewed_at, last_viewed_at: l.last_viewed_at, view_count: l.view_count, version_id: l.version_id,
  };
}

export async function proposalRoutes(ctx) {
  const { request, env, url, path, method, user, exec } = ctx;
  if (!path.startsWith('/proposals')) return null;
  requireAdmin(user);
  const DB = env.DB;
  let m;

  if (path === '/proposals/config' && method === 'GET') {
    return json({
      notify_email: notifyAddress(env), email_enabled: !!(env.RESEND_API_KEY && env.MAIL_FROM) || env.MAIL_DEV_LOG === '1',
      origin: appOrigin(env, url), retention_years: RETENTION_YEARS, link_days: LINK_DAYS_DEFAULT,
    });
  }

  if (path === '/proposals' && method === 'GET') {
    const [{ results: list }, { results: links }, { results: sigs }, { results: clients }] = await DB.batch([
      DB.prepare('SELECT * FROM proposals ORDER BY updated_at DESC'),
      DB.prepare('SELECT proposal_id, status, expires_at, first_viewed_at, last_viewed_at FROM proposal_links'),
      DB.prepare('SELECT id, proposal_id, protocol, signed_at, signer_name FROM proposal_signatures'),
      DB.prepare('SELECT id, name FROM clients'),
    ]);
    return json({
      proposals: list.map((p) => {
        const pl = links.filter((l) => l.proposal_id === p.id);
        const s = sigs.find((x) => x.proposal_id === p.id) || null;
        const views = pl.map((l) => l.last_viewed_at).filter(Boolean).sort();
        return {
          id: p.id, title: p.title, kind: p.kind, slug: p.slug, company_name: p.company_name, client_id: p.client_id,
          client_name: clients.find((c) => c.id === p.client_id)?.name || '', amount_cents: p.amount_cents, amount_label: brl(p.amount_cents),
          status: proposalStatus(p, pl, s), has_version: !!p.current_version_id, updated_at: p.updated_at, created_at: p.created_at,
          last_view: views[views.length - 1] || null, signed: s ? { protocol: s.protocol, signed_at: s.signed_at, signer_name: s.signer_name } : null,
        };
      }),
    });
  }

  if (path === '/proposals' && method === 'POST') {
    const b = await body(request);
    const f = proposalFields(b, false);
    const client = await DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(b.client_id || '').first();
    if (!client) fail(400, 'Escolha o cliente.');
    if (await DB.prepare('SELECT 1 FROM proposals WHERE slug = ?').bind(f.slug).first()) fail(409, 'Este endereço já está em uso por outra proposta.');
    const id = uid();
    const now = nowIso();
    const cols = { id, client_id: client.id, kind: 'proposta', amount_cents: 0, ...f, created_by: user.id, created_at: now, updated_at: now };
    const keys = Object.keys(cols);
    await DB.prepare(`INSERT INTO proposals (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).bind(...keys.map((k) => cols[k])).run();
    await event(env, { proposal_id: id, user_id: user.id, kind: 'criada', detail: `${f.title} · ${brl(cols.amount_cents)}`, request });
    return json({ id });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)$/))) {
    const p = await loadProposal(env, m[1]);
    if (method === 'GET') {
      const [{ results: versions }, { results: links }, { results: sigs }, { results: events }, client] = await Promise.all([
        DB.prepare('SELECT id, number, filename, size, sha256, created_at, created_by FROM proposal_versions WHERE proposal_id = ? ORDER BY number DESC').bind(p.id).all(),
        DB.prepare('SELECT * FROM proposal_links WHERE proposal_id = ? ORDER BY created_at DESC').bind(p.id).all(),
        DB.prepare('SELECT * FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).all(),
        DB.prepare('SELECT e.*, u.name AS user_name FROM proposal_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.proposal_id = ? ORDER BY e.created_at DESC LIMIT 300').bind(p.id).all(),
        DB.prepare('SELECT id, name FROM clients WHERE id = ?').bind(p.client_id).first(),
      ]);
      const sig = sigs[0] || null;
      let signature = null;
      if (sig) {
        const { results: docs } = await DB.prepare('SELECT kind, filename, size, sha256, created_at FROM proposal_documents WHERE signature_id = ?').bind(sig.id).all();
        const note = await DB.prepare('SELECT * FROM proposal_notifications WHERE signature_id = ?').bind(sig.id).first();
        const ev = JSON.parse(sig.evidence);
        signature = {
          id: sig.id, protocol: sig.protocol, signer_name: sig.signer_name, cpf_masked: maskCpf(sig.cpf), amount_label: brl(sig.amount_cents),
          signed_at: sig.signed_at, signed_at_label: fmtBr(sig.signed_at, env), ip: sig.ip, user_agent: sig.user_agent,
          device: JSON.parse(sig.device), document_sha256: sig.document_sha256, signature_sha256: sig.signature_sha256,
          evidence_sha256: sig.evidence_sha256, agreement_text: sig.agreement_text, code_verified: !!sig.code_verified_at,
          retain_until: sig.retain_until, version_id: sig.version_id, verification: ev.verificacao_codigo,
          documents: docs, notification: note ? { sent_at: note.sent_at, sent_to: note.sent_to, attempts: note.attempts, last_error: note.last_error } : null,
        };
      }
      return json({
        proposal: { ...p, amount_label: brl(p.amount_cents), status: proposalStatus(p, links, sig), url: `${appOrigin(env, url)}/${p.slug}/` },
        client, versions, links: links.map((l) => linkOut(l, env)), signature,
        events: events.map((e) => ({ kind: e.kind, detail: e.detail, ip: e.ip, user_name: e.user_name, created_at: e.created_at })),
        agreement_text: agreementText(p), success_message: successMessage(p),
      });
    }
    if (method === 'PATCH') {
      const b = await body(request);
      const f = proposalFields(b, true);
      const signed = await DB.prepare('SELECT 1 FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first();
      if (signed) for (const k of ['amount_cents', 'slug', 'company_name', 'title', 'kind']) if (f[k] !== undefined && f[k] !== p[k]) fail(409, 'A proposta já foi assinada: valor, título, cliente e endereço não podem mudar.');
      if (b.client_id !== undefined && b.client_id !== p.client_id) {
        if (signed) fail(409, 'A proposta já foi assinada.');
        if (!(await DB.prepare('SELECT 1 FROM clients WHERE id = ?').bind(b.client_id).first())) fail(400, 'Cliente inválido.');
        f.client_id = b.client_id;
      }
      if (f.slug && f.slug !== p.slug && await DB.prepare('SELECT 1 FROM proposals WHERE slug = ? AND id != ?').bind(f.slug, p.id).first()) fail(409, 'Este endereço já está em uso.');
      for (const k of Object.keys(f)) if (f[k] === p[k]) delete f[k];
      if (!Object.keys(f).length) return json({ ok: true });
      // Mudou valor ou título com links ativos: os links antigos deixam de valer (o cliente precisa ver o novo texto).
      const material = ['amount_cents', 'title', 'company_name', 'kind'].some((k) => f[k] !== undefined);
      f.updated_at = nowIso();
      await updateRow(DB, 'proposals', p.id, f);
      if (material) await DB.prepare("UPDATE proposal_links SET status = 'substituido' WHERE proposal_id = ? AND status = 'ativo'").bind(p.id).run();
      await event(env, { proposal_id: p.id, user_id: user.id, kind: 'editada', detail: Object.keys(f).filter((k) => k !== 'updated_at').join(', ') + (material ? ' · links ativos cancelados' : ''), request });
      return json({ ok: true, links_cancelled: material });
    }
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/versions$/)) && method === 'POST') {
    const p = await loadProposal(env, m[1]);
    if (await DB.prepare('SELECT 1 FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first()) fail(409, 'A proposta já foi assinada. Crie uma nova proposta para mudanças.');
    const len = Number(request.headers.get('content-length') || 0);
    if (len > MAX_HTML_MB * 1048576) fail(413, `O arquivo passa de ${MAX_HTML_MB} MB.`);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_HTML_MB * 1048576) fail(400, 'Arquivo vazio ou grande demais.');
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fail(400, 'O arquivo precisa ser um HTML em UTF-8.'); }
    if (!/<html[\s>]/i.test(text) || !/<body[\s>]/i.test(text)) fail(400, 'Envie o arquivo HTML completo da proposta (com <html> e <body>).');
    const filename = (decodeURIComponent(request.headers.get('x-filename') || 'proposta.html').replace(/[^\w.\- ]+/g, '_').slice(0, 120)) || 'proposta.html';
    const hash = await sha256Bytes(bytes);
    const outline = await extractOutline(bytes);
    const last = await DB.prepare('SELECT MAX(number) AS n FROM proposal_versions WHERE proposal_id = ?').bind(p.id).first();
    const number = (last?.n || 0) + 1;
    const id = uid();
    const key = `propostas/${p.id}/versoes/v${number}-${hash.slice(0, 16)}.html`;
    await putFile(env, key, bytes, 'text/html; charset=utf-8');
    const now = nowIso();
    await DB.batch([
      DB.prepare('INSERT INTO proposal_versions (id, proposal_id, number, storage_key, filename, size, sha256, outline, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, p.id, number, key, filename, bytes.length, hash, JSON.stringify(outline), user.id, now),
      DB.prepare('UPDATE proposals SET current_version_id = ?, updated_at = ? WHERE id = ?').bind(id, now, p.id),
      DB.prepare("UPDATE proposal_links SET status = 'substituido' WHERE proposal_id = ? AND status = 'ativo' AND version_id != ?").bind(p.id, id),
    ]);
    await event(env, { proposal_id: p.id, user_id: user.id, kind: 'versao_publicada', detail: `Versão ${number} · ${filename} · SHA-256 ${hash}`, request });
    return json({ ok: true, id, number, sha256: hash, blocks: outline.length });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/versions\/([\w-]+)\/(ver|baixar)$/)) && method === 'GET') {
    const p = await loadProposal(env, m[1]);
    const v = await DB.prepare('SELECT * FROM proposal_versions WHERE id = ? AND proposal_id = ?').bind(m[2], p.id).first();
    if (!v) notFound();
    const obj = await storage(env).get(v.storage_key);
    if (!obj) notFound();
    const download = m[3] === 'baixar';
    return new Response(obj.body, {
      headers: {
        'content-type': download ? 'application/octet-stream' : 'text/html; charset=utf-8',
        'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(v.filename)}`,
        // Pré-visualização isolada: o HTML enviado roda sem acesso à sessão do Hub.
        'content-security-policy': 'sandbox allow-scripts allow-popups allow-modals',
        'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-document-sha256': v.sha256,
      },
    });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/links$/)) && method === 'POST') {
    const p = await loadProposal(env, m[1]);
    if (!p.current_version_id) fail(400, 'Envie o arquivo da proposta antes de gerar o link.');
    if (await DB.prepare('SELECT 1 FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first()) fail(409, 'Esta proposta já foi assinada.');
    if (p.declined_at || p.archived_at) fail(409, 'Reabra a proposta antes de gerar um link.');
    const b = await body(request);
    const days = Math.min(90, Math.max(1, parseInt(b.days, 10) || LINK_DAYS_DEFAULT));
    const signer = str(b.signer_name, 160)?.trim() || p.responsible_name;
    const email = String(b.signer_email ?? p.responsible_email ?? '').trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'E-mail inválido.');
    if (p.require_code && !email) fail(400, 'Esta proposta exige código por e-mail: informe o e-mail do responsável.');
    const token = randomToken(24);
    const id = await sha256(token);
    const now = nowIso();
    await DB.batch([
      DB.prepare("UPDATE proposal_links SET status = 'revogado', revoked_at = ? WHERE proposal_id = ? AND status = 'ativo'").bind(now, p.id),
      DB.prepare('INSERT INTO proposal_links (id, proposal_id, version_id, signer_name, signer_email, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, p.id, p.current_version_id, signer, email, user.id, now, addDaysIso(days)),
      DB.prepare('UPDATE proposals SET updated_at = ? WHERE id = ?').bind(now, p.id),
    ]);
    await event(env, { proposal_id: p.id, link_id: id, user_id: user.id, kind: 'link_gerado', detail: `${signer} · válido por ${days} dia(s)`, request });
    const link = `${appOrigin(env, url)}/${p.slug}/?t=${token}`;
    return json({ ok: true, link, expires_label: fmtBr(addDaysIso(days), env), signer_name: signer });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/links\/([\w-]+)\/revogar$/)) && method === 'POST') {
    const p = await loadProposal(env, m[1]);
    const r = await DB.prepare("UPDATE proposal_links SET status = 'revogado', revoked_at = ? WHERE proposal_id = ? AND substr(id, 1, 16) = ? AND status = 'ativo'").bind(nowIso(), p.id, m[2]).run();
    if (!r.meta?.changes) fail(409, 'Este link não está ativo.');
    await event(env, { proposal_id: p.id, user_id: user.id, kind: 'link_revogado', request });
    return json({ ok: true });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/(recusar|reabrir|arquivar)$/)) && method === 'POST') {
    const p = await loadProposal(env, m[1]);
    const signed = await DB.prepare('SELECT 1 FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first();
    const b = await body(request);
    const now = nowIso();
    if (m[2] === 'recusar') {
      if (signed) fail(409, 'A proposta já foi aprovada.');
      await DB.batch([
        DB.prepare('UPDATE proposals SET declined_at = ?, declined_note = ?, updated_at = ? WHERE id = ?').bind(now, str(b.note, 1000) || '', now, p.id),
        DB.prepare("UPDATE proposal_links SET status = 'revogado', revoked_at = ? WHERE proposal_id = ? AND status = 'ativo'").bind(now, p.id),
      ]);
      await event(env, { proposal_id: p.id, user_id: user.id, kind: 'recusada', detail: str(b.note, 1000) || '', request });
    } else if (m[2] === 'reabrir') {
      await DB.prepare('UPDATE proposals SET declined_at = NULL, archived_at = NULL, updated_at = ? WHERE id = ?').bind(now, p.id).run();
      await event(env, { proposal_id: p.id, user_id: user.id, kind: 'reaberta', request });
    } else {
      await DB.batch([
        DB.prepare('UPDATE proposals SET archived_at = ?, updated_at = ? WHERE id = ?').bind(now, now, p.id),
        DB.prepare("UPDATE proposal_links SET status = 'revogado', revoked_at = ? WHERE proposal_id = ? AND status = 'ativo'").bind(now, p.id),
      ]);
      await event(env, { proposal_id: p.id, user_id: user.id, kind: 'arquivada', request });
    }
    return json({ ok: true });
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/documentos\/(proposta|termo|certificado|assinatura|evidencias)$/)) && method === 'GET') {
    const p = await loadProposal(env, m[1]);
    const sig = await DB.prepare('SELECT * FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first();
    if (!sig) notFound();
    await event(env, { proposal_id: p.id, user_id: user.id, kind: 'documento_acessado', detail: m[2], request });
    if (m[2] === 'assinatura') {
      const obj = await storage(env).get(sig.signature_key);
      if (!obj) notFound();
      return new Response(obj.body, { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store', 'content-disposition': `inline; filename="assinatura-${sig.protocol}.png"`, 'x-content-type-options': 'nosniff' } });
    }
    if (m[2] === 'evidencias') {
      return new Response(sig.evidence, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store', 'content-disposition': `attachment; filename="evidencias-${sig.protocol}.json"`, 'x-evidence-sha256': sig.evidence_sha256 } });
    }
    await ensureDocuments(env, sig.id);
    return documentResponse(env, sig.id, m[2], url.searchParams.get('baixar') === '1');
  }

  if ((m = path.match(/^\/proposals\/([\w-]+)\/notificar$/)) && method === 'POST') {
    const p = await loadProposal(env, m[1]);
    const sig = await DB.prepare('SELECT id FROM proposal_signatures WHERE proposal_id = ?').bind(p.id).first();
    if (!sig) notFound();
    await ensureDocuments(env, sig.id);
    const r = await notifyApproval(env, sig.id, url, { force: true });
    if (!r.ok) fail(503, 'Não foi possível enviar o e-mail. Confira PROPOSALS_NOTIFY_EMAIL, RESEND_API_KEY e MAIL_FROM.');
    return json({ ok: true });
  }

  void exec;
  return null;
}
