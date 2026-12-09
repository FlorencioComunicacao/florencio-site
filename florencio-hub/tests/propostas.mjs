// Teste de ponta a ponta de Propostas e contratos (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/propostas.mjs
// Variáveis opcionais:
//   HUB_URL=http://127.0.0.1:8787   ADMIN_EMAIL=...   ADMIN_PASSWORD=...   SETUP_TOKEN=...
//   PROPOSTA_HTML=C:\caminho\index.html   (arquivo real da proposta; sem ele, usa um HTML de exemplo)
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN) && !process.env.PERMITIR_REMOTO) {
  console.error('Este teste cria propostas e assinaturas. Rode só no servidor local.');
  process.exit(1);
}
const devVars = existsSync(join(ROOT, '.dev.vars')) ? readFileSync(join(ROOT, '.dev.vars'), 'utf8') : '';
const SETUP_TOKEN = process.env.SETUP_TOKEN || (devVars.match(/^SETUP_TOKEN=(.*)$/m) || [])[1]?.trim();
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);
const HTML = process.env.PROPOSTA_HTML && existsSync(process.env.PROPOSTA_HTML)
  ? readFileSync(process.env.PROPOSTA_HTML)
  : Buffer.from(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Proposta teste</title></head><body>
<header><nav><a href="#x">Menu</a></nav></header><section><div class="eyebrow">01 / Escopo</div><h1>Proposta de teste &amp; validação</h1>
<p>Texto da proposta com acentuação: ação, coração, investimento.</p><ul><li>Item um</li><li>Item dois</li></ul>
<div class="price"><div class="eyebrow">Investimento</div><strong>R$ 3.600</strong></div></section>
<script>window.semFormulario = true;</script><footer><p>Rodapé</p></footer></body></html>`);

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body, raw, headers = {} } = {}) {
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      redirect: 'manual',
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : null;
    return { status: res.status, data, res };
  }
}

// Assinatura de teste: um traço em zigue-zague + PNG mínimo válido (gerado aqui, sem canvas).
function fakePng(w = 600, h = 200) {
  const crc = (buf) => { let c, table = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = table[(x ^ b) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const zlib = createRequireZlib();
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.abs(y - h / 2 - 40 * Math.sin(x / 30)) < 2) { const i = y * (w * 4 + 1) + 1 + x * 4; raw[i] = 18; raw[i + 1] = 61; raw[i + 2] = 54; raw[i + 3] = 255; }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + png.toString('base64');
}
let _zlib;
function createRequireZlib() { return _zlib; }
const strokes = { aspect: 3, pointer: 'touch', strokes: [Array.from({ length: 60 }, (_, i) => [i / 60, 0.5 + 0.3 * Math.sin(i / 4)]), [[0.2, 0.8], [0.5, 0.82], [0.8, 0.8]]] };
const device = { platform: 'Teste', language: 'pt-BR', timezone: 'America/Sao_Paulo', screen: '390x844', viewport: '390x700', dpr: 3, orientation: 'portrait-primary', touchPoints: 5, mobile: 'true', inApp: 'nenhum', clientTime: new Date().toISOString() };
const CPF = '52998224725'; // CPF de teste válido (gerador público)

async function main() {
  _zlib = await import('node:zlib');
  const admin = new Client();
  step('Acesso da administradora');
  const setup = await admin.req('/auth/setup');
  if (setup.data.needed) {
    const r = await admin.req('/auth/setup', { method: 'POST', body: { setup_token: SETUP_TOKEN, name: 'Admin Teste', email: ADMIN.email, password: ADMIN.password } });
    ok(r.status === 200, 'administradora criada');
  } else {
    const r = await admin.req('/auth/login', { method: 'POST', body: ADMIN });
    ok(r.status === 200, 'login da administradora', r.data);
    if (r.status !== 200) throw new Error('Defina ADMIN_EMAIL e ADMIN_PASSWORD de uma administradora local.');
  }
  const anon = new Client();
  ok((await anon.req('/proposals')).status === 401, 'sem login, a lista de propostas é bloqueada');

  step('Cadastro da proposta');
  const c = await admin.req('/clients', { method: 'POST', body: { name: `Catanho Engenharia (teste ${RUN})` } });
  const slug = `catanho-teste-${RUN}`;
  const bad = await admin.req('/proposals', { method: 'POST', body: { client_id: c.data.id, title: 'X', company_name: 'X', slug: 'florencio-hub', responsible_name: 'X' } });
  ok(bad.status === 400, 'endereço reservado é recusado');
  const p = await admin.req('/proposals', { method: 'POST', body: {
    client_id: c.data.id, title: 'Proposta de evolução digital', company_name: 'Catanho Engenharia', slug, amount: '3.600,00',
    responsible_name: 'Guilherme Catanho', responsible_email: 'guilherme@teste.local',
    success_message: 'Obrigado pela confiança na Florêncio Comunicação. Estamos prontos para iniciar essa nova etapa com a Catanho.' } });
  ok(p.status === 200 && p.data.id, 'proposta criada', p.data);
  const pid = p.data.id;
  const dup = await admin.req('/proposals', { method: 'POST', body: { client_id: c.data.id, title: 'Y', company_name: 'Y', slug, responsible_name: 'Y' } });
  ok(dup.status === 409, 'endereço duplicado é recusado');
  const noFile = await admin.req(`/proposals/${pid}/links`, { method: 'POST', body: {} });
  ok(noFile.status === 400, 'sem arquivo, não gera link');

  step('Versão (HTML integral)');
  const v = await admin.req(`/proposals/${pid}/versions`, { method: 'POST', raw: HTML, headers: { 'content-type': 'text/html', 'x-filename': 'index.html' } });
  const localHash = createHash('sha256').update(HTML).digest('hex');
  ok(v.status === 200 && v.data.sha256 === localHash, 'versão 1 gravada com SHA-256 igual ao do arquivo', v.data);
  ok(v.data.blocks > 3, `texto extraído para o PDF (${v.data.blocks} blocos)`);
  const prev = await fetch(`${BASE}/api/proposals/${pid}/versions/${v.data.id}/ver`, { headers: { cookie: admin.cookie } });
  ok(prev.status === 200 && /sandbox/.test(prev.headers.get('content-security-policy') || ''), 'pré-visualização isolada (sandbox)');
  const prevBytes = Buffer.from(await prev.arrayBuffer());
  ok(createHash('sha256').update(prevBytes).digest('hex') === localHash, 'arquivo guardado é idêntico ao enviado');

  step('Página pública');
  const lock = await fetch(`${ORIGIN}/${slug}/`);
  const lockHtml = await lock.text();
  ok(lock.status === 200 && lockHtml.includes('link individual') && !lockHtml.includes('assinar.js'), 'sem token, mostra só o aviso de link individual');
  const redirect = await fetch(`${ORIGIN}/${slug}`, { redirect: 'manual' });
  ok(redirect.status === 301, 'endereço sem barra redireciona');
  const link = await admin.req(`/proposals/${pid}/links`, { method: 'POST', body: { days: 15 } });
  ok(link.status === 200 && link.data.link.includes(`/${slug}/?t=`), 'link individual gerado', link.data);
  const token = new URL(link.data.link).searchParams.get('t');
  const page = await fetch(`${ORIGIN}/${slug}/?t=${token}`);
  const html = await page.text();
  ok(page.status === 200 && html.includes('assinar.js') && page.headers.get('referrer-policy') === 'no-referrer' && /noindex/.test(page.headers.get('x-robots-tag')), 'página com token abre com o módulo de assinatura e cabeçalhos de privacidade');
  const fakeTok = await fetch(`${ORIGIN}/${slug}/?t=${'x'.repeat(32)}`);
  ok((await fakeTok.text()).includes('não é válido'), 'token falso não abre a proposta');
  const pub = await anon.req(`/assinatura/status?t=${token}`);
  ok(pub.data.state === 'pendente' && pub.data.amount_label === 'R$ 3.600,00' && pub.data.signer_name === 'Guilherme Catanho', 'status: pendente, R$ 3.600,00, Guilherme Catanho', pub.data);
  const det1 = await admin.req(`/proposals/${pid}`);
  ok(det1.data.proposal.status === 'visualizada' && det1.data.links[0].view_count === 1, 'Hub mostra a proposta como visualizada');

  step('Validações do aceite');
  const base = { t: token, cpf: CPF, signature: fakePng(), strokes, accepted: true, version_id: pub.data.version.id, document_sha256: pub.data.version.sha256, device };
  let r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, cpf: '12345678900' } });
  ok(r.status === 400 && /CPF/.test(r.data.error), 'CPF inválido é recusado');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, accepted: false } });
  ok(r.status === 400, 'sem concordância é recusado');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, strokes: { aspect: 3, strokes: [[[0.1, 0.1], [0.11, 0.1]]] } } });
  ok(r.status === 400 && /curta/.test(r.data.error), 'rabisco mínimo é recusado');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, signature: 'data:image/png;base64,AAAA' } });
  ok(r.status === 400, 'imagem inválida é recusada');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, document_sha256: 'a'.repeat(64) } });
  ok(r.status === 409, 'versão diferente da exibida é recusada');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, t: 'y'.repeat(32) } });
  ok(r.status === 404, 'token falso não assina');
  const csrf = await fetch(`${BASE}/api/assinatura/assinar`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://site-malicioso.example' }, body: JSON.stringify(base) });
  ok(csrf.status === 403, 'envio de outro site é recusado');
  ok((await admin.req(`/proposals/${pid}`)).data.signature === null, 'nada foi gravado após as tentativas inválidas');

  step('Assinatura');
  const idem = 'teste-' + RUN;
  const [s1, s2] = await Promise.all([
    anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, idem } }),
    anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, idem: idem + '-b' } }),
  ]);
  const okOne = [s1, s2].filter((x) => x.status === 200);
  ok(okOne.length === 1, 'dois envios simultâneos: só um é aceito', [s1.status, s2.status, s1.data, s2.data]);
  const signed = okOne[0].data;
  ok(signed.accepted === true && /^FLR-\d{4}-[A-Z0-9]{8}$/.test(signed.protocol), `aceite registrado (${signed.protocol})`);
  const winnerIdem = okOne[0] === s1 ? idem : idem + '-b';
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, idem: winnerIdem } });
  ok(r.status === 200 && r.data.protocol === signed.protocol, 'repetir o mesmo envio devolve o mesmo protocolo (sem duplicar)');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, idem: 'outro' } });
  ok(r.status === 409, 'nova assinatura no mesmo link é recusada');
  const after = await anon.req(`/assinatura/status?t=${token}`);
  ok(after.data.state === 'assinado' && after.data.signed.protocol === signed.protocol, 'status do link: assinado');
  const relink = await admin.req(`/proposals/${pid}/links`, { method: 'POST', body: {} });
  ok(relink.status === 409, 'proposta assinada não gera novo link');
  const patch = await admin.req(`/proposals/${pid}`, { method: 'PATCH', body: { amount: '9.999,00' } });
  ok(patch.status === 409, 'valor não pode mudar depois da assinatura');
  const v2 = await admin.req(`/proposals/${pid}/versions`, { method: 'POST', raw: HTML, headers: { 'content-type': 'text/html' } });
  ok(v2.status === 409, 'nova versão é recusada depois da assinatura');

  step('Documentos');
  for (const kind of ['termo', 'proposta', 'certificado']) {
    const d = await fetch(`${BASE}/api/assinatura/documento?t=${token}&tipo=${kind}`);
    const bytes = Buffer.from(await d.arrayBuffer());
    ok(d.status === 200 && bytes.slice(0, 5).toString() === '%PDF-' && bytes.toString('latin1').trimEnd().endsWith('%%EOF'), `cliente baixa o PDF "${kind}" (${bytes.length} bytes)`);
    ok(createHash('sha256').update(bytes).digest('hex') === d.headers.get('x-document-sha256'), `hash do PDF "${kind}" confere`);
  }
  const noAuth = await fetch(`${BASE}/api/proposals/${pid}/documentos/termo`);
  ok(noAuth.status === 401, 'documentos do Hub exigem login');
  const det = await admin.req(`/proposals/${pid}`);
  const sig = det.data.signature;
  ok(det.data.proposal.status === 'aprovada', 'Hub: status aprovada');
  ok(sig && sig.cpf_masked === '***.982.247-**' && sig.documents.length === 3, 'Hub: CPF mascarado e 3 documentos', sig);
  ok(sig.document_sha256 === localHash && sig.evidence_sha256.length === 64, 'Hub: hash do documento e das evidências');
  ok(sig.notification && sig.notification.sent_at, 'e-mail de notificação registrado como enviado', sig.notification);
  const ev = await fetch(`${BASE}/api/proposals/${pid}/documentos/evidencias`, { headers: { cookie: admin.cookie } });
  const evText = await ev.text();
  ok(createHash('sha256').update(evText).digest('hex') === sig.evidence_sha256, 'JSON de evidências confere com o hash gravado');
  const evJson = JSON.parse(evText);
  ok(evJson.signatario.cpf === CPF && evJson.documento.sha256 === localHash && evJson.aceite.concordou === true && evJson.dispositivo.navegador_informado.tela === '390x844', 'evidências: CPF, documento, concordância e dispositivo');
  const png = await fetch(`${BASE}/api/proposals/${pid}/documentos/assinatura`, { headers: { cookie: admin.cookie } });
  ok(png.status === 200 && png.headers.get('content-type') === 'image/png', 'imagem da assinatura disponível no Hub');
  const list = await admin.req('/proposals');
  ok(list.data.proposals.find((x) => x.id === pid)?.status === 'aprovada', 'lista do Hub: aprovada');

  step('Código de verificação e outros estados');
  const p2 = await admin.req('/proposals', { method: 'POST', body: {
    client_id: c.data.id, title: 'Proposta com código', company_name: 'Catanho Engenharia', slug: slug + '-codigo', amount: 1200,
    responsible_name: 'Guilherme Catanho', responsible_email: 'guilherme@teste.local', require_code: true } });
  await admin.req(`/proposals/${p2.data.id}/versions`, { method: 'POST', raw: HTML, headers: { 'content-type': 'text/html' } });
  const l2 = await admin.req(`/proposals/${p2.data.id}/links`, { method: 'POST', body: {} });
  const t2 = new URL(l2.data.link).searchParams.get('t');
  const st2 = await anon.req(`/assinatura/status?t=${t2}`);
  ok(st2.data.require_code && st2.data.code_sent_to === 'gu*******@teste.local', 'status informa e-mail mascarado para o código', st2.data.code_sent_to);
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, t: t2, version_id: st2.data.version.id, document_sha256: st2.data.version.sha256 } });
  ok(r.status === 400 && r.data.field === 'code', 'sem código, não assina');
  const code = await anon.req('/assinatura/codigo', { method: 'POST', body: { t: t2 } });
  ok(code.status === 200, 'código enviado (veja o terminal do servidor)');
  const again = await anon.req('/assinatura/codigo', { method: 'POST', body: { t: t2 } });
  ok(again.status === 429, 'reenvio imediato é limitado');
  r = await anon.req('/assinatura/assinar', { method: 'POST', body: { ...base, t: t2, version_id: st2.data.version.id, document_sha256: st2.data.version.sha256, code: '000000' } });
  ok(r.status === 400 && r.data.field === 'code', 'código errado é recusado');
  const l3 = await admin.req(`/proposals/${p2.data.id}/links`, { method: 'POST', body: {} });
  ok((await anon.req(`/assinatura/status?t=${t2}`)).data.state === 'revogado', 'gerar novo link cancela o anterior');
  const t3 = new URL(l3.data.link).searchParams.get('t');
  await admin.req(`/proposals/${p2.data.id}/recusar`, { method: 'POST', body: { note: 'Cliente optou por adiar' } });
  ok((await anon.req(`/assinatura/status?t=${t3}`)).data.state === 'revogado', 'proposta recusada: link deixa de valer');
  ok((await admin.req(`/proposals/${p2.data.id}`)).data.proposal.status === 'recusada', 'Hub: status recusada');

  console.log(`\n${pass} ok, ${failCount} com falha`);
  console.log(`Proposta de teste: ${ORIGIN}/${slug}/  ·  Hub: ${BASE}/propostas/${pid}`);
  process.exit(failCount ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
