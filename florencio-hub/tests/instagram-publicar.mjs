// Teste da publicação programada no Instagram (servidor local com IG_MOCK=1: nada sai para a Meta).
//   node florencio-hub/tests/instagram-publicar.mjs
const BASE = (process.env.HUB_URL || 'http://127.0.0.1:8787') + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: 'admin@teste.local', password: 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);
let pass = 0, failCount = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg); } };

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body, raw, headers = {} } = {}) {
    const res = await fetch(BASE + '/api' + path, {
      method, redirect: 'manual',
      headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    const data = (res.headers.get('content-type') || '').includes('json') ? await res.json() : null;
    return { status: res.status, data, res };
  }
}
async function upload(c, meta, bytes, name, mime) {
  const s = await c.req('/uploads', { method: 'POST', body: { ...meta, filename: name, size: bytes.length, mime } });
  const { id, partSize, parts } = s.data;
  const etags = [];
  for (let n = 1; n <= parts; n++) {
    const r = await c.req(`/uploads/${id}/parts/${n}`, { method: 'PUT', raw: bytes.subarray((n - 1) * partSize, n * partSize), headers: { 'content-type': 'application/octet-stream' } });
    etags.push({ partNumber: n, etag: r.data.etag });
  }
  return (await c.req(`/uploads/${id}/complete`, { method: 'POST', body: { parts: etags } })).data.media;
}
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(2000).fill(7), 0xff, 0xd9]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, ...Array(2000).fill(5)]);
const localIn = (min) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(Date.now() + min * 60e3)).replace(' ', 'T');

const admin = new Client();
await admin.req('/auth/login', { method: 'POST', body: ADMIN });
const cid = (await admin.req('/clients', { method: 'POST', body: { name: `IG Teste ${RUN}` } })).data.id;
const inv = await admin.req('/users', { method: 'POST', body: { name: 'Cliente IG', email: `ig${RUN}@teste.local`, role: 'cliente', client_id: cid } });
const cli = new Client();
await cli.req('/auth/token', { method: 'POST', body: { token: new URL(inv.data.link).searchParams.get('token'), password: 'senha-cliente-ig-1' } });

console.log('\n▸ Sem Instagram conectado e sem aprovação');
const post = (await admin.req('/contents', { method: 'POST', body: { client_id: cid, title: 'Post IG', format: 'post' } })).data.id;
await admin.req(`/contents/${post}`, { method: 'PATCH', body: { caption: 'Legenda aprovada #teste' } });
let st = await admin.req(`/contents/${post}/instagram`);
ok(st.status === 200 && !st.data.account && st.data.check.problems.length === 1, 'sem conta e sem mídia: avisa o que falta');
const pngMedia = await upload(admin, { content_id: post, role: 'midia' }, png, 'arte.png', 'image/png');
st = await admin.req(`/contents/${post}/instagram`);
ok(!st.data.check.problems.length && st.data.check.items[0].convert === true && st.data.check.items[0].id === pngMedia.id, 'PNG é aceito e o Hub avisa que vai converter');
await admin.req(`/media/${pngMedia.id}`, { method: 'DELETE' });
await upload(admin, { content_id: post, role: 'midia' }, jpg, 'arte.jpg', 'image/jpeg');
st = await admin.req(`/contents/${post}/instagram`);
ok(st.data.check.kind === 'IMAGE' && !st.data.check.problems.length, 'uma foto JPG vira "Foto no feed"');
const early = await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(60) } });
ok(early.status === 409, 'sem aprovação do cliente não programa');

console.log('\n▸ Cliente aprova e a equipe conecta o Instagram (simulado)');
const v = (await admin.req(`/contents/${post}/send`, { method: 'POST' })).data.version_id;
await cli.req(`/versions/${v}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
const noAcc = await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(60) } });
ok(noAcc.status === 400 && /Conecte/.test(noAcc.data.error), 'sem Instagram conectado pede para conectar');
const link = (await admin.req(`/clients/${cid}/instagram/connect`, { method: 'POST' })).data.url;
await fetch(link);
st = await admin.req(`/contents/${post}/instagram`);
ok(st.data.account?.username && st.data.approved, 'conta conectada e post aprovado');

console.log('\n▸ Programar, cancelar, programar de novo');
const past = await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(-60) } });
ok(past.status === 400, 'horário no passado é recusado');
const s1 = await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(120) } });
ok(s1.status === 200 && s1.data.post.status === 'agendado', 'programado');
let c = (await admin.req(`/contents/${post}`)).data.content;
ok(c.status === 'programado', 'post fica "Programado" no Hub');
ok((await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(120) } })).status === 409, 'não programa duas vezes');
ok((await cli.req(`/contents/${post}/instagram`)).status === 403 || (await cli.req(`/contents/${post}/instagram`)).status === 404, 'cliente não mexe na fila');
const cancel = await admin.req(`/contents/${post}/instagram/cancelar`, { method: 'POST' });
c = (await admin.req(`/contents/${post}`)).data.content;
ok(cancel.status === 200 && c.status === 'aprovado', 'cancelar volta o post para "Aprovado"');
ok((await admin.req(`/contents/${post}/instagram`, { method: 'POST', body: { publish_at: localIn(120) } })).status === 200, 'programa de novo depois de cancelar');

console.log('\n▸ Link da mídia para a Meta');
const fake = await fetch(`${BASE}/api/ig-arquivo/${pngMedia.id}/9999999999/${'0'.repeat(40)}`);
ok(fake.status === 404, 'link com assinatura errada não abre');

console.log('\n▸ Publicar agora');
const now = await admin.req(`/contents/${post}/instagram/agora`, { method: 'POST' });
ok(now.status === 200 && now.data.post.status === 'publicado' && /instagram\.com\/p\//.test(now.data.post.permalink), `publicado com link: ${now.data.post?.permalink || now.data.post?.error}`);
c = (await admin.req(`/contents/${post}`)).data;
ok(c.content.status === 'publicado' && c.content.published_url === now.data.post.permalink, 'post fica "Publicado" com o link no Hub');
ok(c.history.some((x) => x.action === 'Publicado no Instagram pelo Hub'), 'histórico registra a publicação');
ok((await admin.req(`/contents/${post}/instagram/cancelar`, { method: 'POST' })).status === 400, 'publicado não pode ser cancelado');

console.log('\n▸ Mudou depois da aprovação: não publica');
const p2 = (await admin.req('/contents', { method: 'POST', body: { client_id: cid, title: 'Carrossel IG', format: 'carrossel' } })).data.id;
await admin.req(`/contents/${p2}`, { method: 'PATCH', body: { caption: 'Carrossel' } });
await upload(admin, { content_id: p2, role: 'midia' }, jpg, 'a.jpg', 'image/jpeg');
await upload(admin, { content_id: p2, role: 'midia' }, jpg, 'b.jpg', 'image/jpeg');
const v2 = (await admin.req(`/contents/${p2}/send`, { method: 'POST' })).data.version_id;
await cli.req(`/versions/${v2}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
st = await admin.req(`/contents/${p2}/instagram`);
ok(st.data.check.kind === 'CAROUSEL', 'duas fotos viram carrossel');
await admin.req(`/contents/${p2}/instagram`, { method: 'POST', body: { publish_at: localIn(90) } });
await admin.req(`/contents/${p2}`, { method: 'PATCH', body: { caption: 'Legenda mudada sem aprovação' } });
st = await admin.req(`/contents/${p2}/instagram`);
c = (await admin.req(`/contents/${p2}`)).data;
ok(!st.data.post && c.history.some((x) => x.action === 'Saiu da fila do Instagram'), 'editou depois da aprovação: sai da fila sozinho');
ok((await admin.req(`/contents/${p2}/instagram/agora`, { method: 'POST' })).status === 400, 'e não dá para publicar sem nova aprovação');

console.log('\n▸ PNG: sai pela cópia em JPG, sem mexer na aprovação');
const p3 = (await admin.req('/contents', { method: 'POST', body: { client_id: cid, title: 'PNG IG', format: 'post' } })).data.id;
await admin.req(`/contents/${p3}`, { method: 'PATCH', body: { caption: 'Arte em PNG' } });
const orig = await upload(admin, { content_id: p3, role: 'midia' }, png, 'arte.png', 'image/png');
const v3 = (await admin.req(`/contents/${p3}/send`, { method: 'POST' })).data.version_id;
await cli.req(`/versions/${v3}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
const raw = await admin.req(`/contents/${p3}/instagram`, { method: 'POST', body: { publish_at: localIn(90) } });
ok(raw.status === 409 && /JPG/.test(raw.data.error), 'sem a cópia em JPG não entra na fila');
ok((await admin.req('/uploads', { method: 'POST', body: { content_id: p3, role: 'jpg', preview_of: orig.id, filename: 'x.png', size: 10, mime: 'image/png' } })).status === 400, 'a cópia precisa ser JPG');
ok((await admin.req('/uploads', { method: 'POST', body: { content_id: p3, role: 'jpg', preview_of: pngMedia.id, filename: 'x.jpg', size: 10, mime: 'image/jpeg' } })).status === 400, 'a cópia só vale para foto do próprio post');
ok((await cli.req('/uploads', { method: 'POST', body: { content_id: p3, role: 'jpg', preview_of: orig.id, filename: 'x.jpg', size: 10, mime: 'image/jpeg' } })).status === 403, 'cliente não envia cópia');
const copy = await upload(admin, { content_id: p3, role: 'jpg', preview_of: orig.id }, jpg, 'arte.jpg', 'image/jpeg');
c = (await admin.req(`/contents/${p3}`)).data;
ok(c.content.status === 'aprovado' && !c.unsent_changes && c.media.length === 1 && c.media[0].id === orig.id, 'a cópia não aparece no post nem derruba a aprovação');
const s3 = await admin.req(`/contents/${p3}/instagram`, { method: 'POST', body: { publish_at: localIn(90) } });
ok(s3.status === 200 && s3.data.post.status === 'agendado', 'PNG programado');
const n3 = await admin.req(`/contents/${p3}/instagram/agora`, { method: 'POST' });
ok(n3.data.post.status === 'publicado', 'PNG publicado pela cópia em JPG');
ok((await cli.req(`/media/${copy.id}/arquivo`)).status === 404, 'cliente não vê a cópia');

console.log(`\n${pass} ok, ${failCount} falha(s)`);
console.log(`(dados de teste: cliente "IG Teste ${RUN}")`);
process.exit(failCount ? 1 : 0);
