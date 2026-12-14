// Teste dos prazos automáticos e dos avisos no celular (rode com o servidor local ligado: npm run dev).
//   Precisa de PUSH_TEST=1 em .dev.vars, para o Hub aceitar o serviço de avisos falso criado aqui.
//   node florencio-hub/tests/avisos.mjs
import http from 'node:http';
import { webcrypto as wc } from 'node:crypto';
import { deadlines, businessDaysBefore } from '../js/prazos.js';
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const res = await fetch(BASE + '/api' + path, {
      method, headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    return { status: res.status, data: await res.json().catch(() => null) };
  }
}
const sp = (d) => new Date(Date.now() + d * 86400e3).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

async function newAdmin(admin) {
  const r = await admin.req('/users', { method: 'POST', body: { email: `av-adm-${RUN}@teste.local`, name: 'Equipe Avisos', role: 'admin' } });
  const c = new Client();
  await c.req('/auth/token', { method: 'POST', body: { token: new URL(r.data.link).searchParams.get('token'), password: 'senha-cliente-teste-1' } });
  return c;
}

async function clientUser(admin, clientId, label) {
  const r = await admin.req('/users', { method: 'POST', body: { email: `${label}-${RUN}@teste.local`, name: `Cliente ${label}`, role: 'cliente', client_id: clientId } });
  const c = new Client();
  await c.req('/auth/token', { method: 'POST', body: { token: new URL(r.data.link).searchParams.get('token'), password: 'senha-cliente-teste-1' } });
  return c;
}


const b64 = (u) => Buffer.from(u).toString('base64url');
const un = (s) => new Uint8Array(Buffer.from(s, 'base64url'));
const enc = new TextEncoder();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Serviço de avisos falso: confere a assinatura do Hub e decifra a mensagem como um aparelho de verdade.
const inbox = [];
let reply = 201;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => { inbox.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(reply).end(); });
});

async function device(name) {
  const pair = await wc.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await wc.subtle.exportKey('raw', pair.publicKey));
  const auth = wc.getRandomValues(new Uint8Array(16));
  const endpoint = `http://127.0.0.1:${server.address().port}/${name}-${RUN}`;
  const hk = async (salt, ikm, info, n) => new Uint8Array(await wc.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await wc.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  return {
    endpoint, sub: { endpoint, keys: { p256dh: b64(pub), auth: b64(auth) } },
    async open(body) {
      const salt = new Uint8Array(body.subarray(0, 16)); const len = body[20];
      const theirs = new Uint8Array(body.subarray(21, 21 + len)); const data = new Uint8Array(body.subarray(21 + len));
      const key = await wc.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await wc.subtle.deriveBits({ name: 'ECDH', public: key }, pair.privateKey, 256));
      const ikm = await hk(auth, shared, Buffer.concat([enc.encode('WebPush: info\0'), pub, theirs]), 32);
      const cek = await hk(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
      const iv = await hk(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
      const plain = Buffer.from(await wc.subtle.decrypt({ name: 'AES-GCM', iv }, await wc.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), data));
      return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
    },
    // Espera o próximo aviso deste aparelho.
    async next(ms = 4000) {
      for (let t = 0; t < ms; t += 50) {
        const i = inbox.findIndex((x) => x.path === new URL(endpoint).pathname);
        if (i >= 0) { const [x] = inbox.splice(i, 1); this.last = x; return this.open(x.body); }
        await wait(50);
      }
      return null;
    },
  };
}

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  step('Cálculo dos prazos');
  ok(businessDaysBefore('2026-12-14', 1) === '2026-12-11', 'pula o fim de semana');
  ok(businessDaysBefore('2026-12-28', 1) === '2026-12-24', 'pula o Natal');
  const d1 = deadlines({ publish_at: '2026-12-18T12:00', format: 'reel' });
  ok(d1.production === '2026-12-11' && d1.approval === '2026-12-16' && d1.auto.production, 'Reel de sexta: produzir até a sexta anterior, aprovar até quarta', d1);
  ok(deadlines({ publish_at: '2026-12-18T12:00', format: 'reel', due_production: '2026-12-01' }).production === '2026-12-01', 'prazo definido pela equipe vale mais');
  ok(deadlines({ format: 'reel' }).production === null, 'sem data de publicação, sem prazo');

  const root = new Client();
  step('Preparação');
  ok((await root.req('/auth/login', { method: 'POST', body: ADMIN })).status === 200, 'administradora entra');
  const admin = await newAdmin(root); // conta nova: o resumo sai uma vez por dia por pessoa
  const ca = (await admin.req('/clients', { method: 'POST', body: { name: `Avisos A ${RUN}` } })).data.id;
  const cb = (await admin.req('/clients', { method: 'POST', body: { name: `Avisos B ${RUN}` } })).data.id;
  const ua = await clientUser(admin, ca, 'av-a');
  const ub = await clientUser(admin, cb, 'av-b');
  const today = sp(0);

  step('Conteúdo em risco');
  const mk = async (title, publish_at) => (await admin.req('/contents', { method: 'POST', body: { client_id: ca, title, format: 'reel', publish_at } })).data.id;
  const near = await mk('Post perto', `${sp(1)}T12:00`);
  const far = await mk('Post longe', `${sp(40)}T12:00`);
  const t = (await admin.req(`/today?cliente=${ca}`)).data.buckets;
  ok(t.atrasadas.some((x) => x.id === near && x.risk && /^Em risco: publica/.test(x.reason)), 'post de amanhã ainda em Ideia aparece em risco', t.atrasadas);
  ok(!Object.values(t).flat().some((x) => x.id === far), 'post distante não aparece');
  const c = (await admin.req(`/contents/${near}`)).data.content;
  ok(!c.due_production && c.deadlines.auto.production, 'o prazo automático não é gravado no conteúdo', c.deadlines);

  step('Cadastro do aparelho');
  const visitor = new Client();
  ok((await visitor.req('/push')).status === 401, 'sem entrar na conta não vê nada');
  const info = (await ua.req('/push')).data;
  ok(un(info.key).length === 65 && info.prefs.hour === 8 && !JSON.stringify(info).includes('"d"'), 'só a chave pública chega ao navegador');
  const phone = await device('cliente-a'), phoneB = await device('cliente-b'), team = await device('equipe');
  const bad = await ua.req('/push/subscribe', { method: 'POST', body: { subscription: { ...phone.sub, endpoint: 'https://exemplo.com/x' } } });
  ok(bad.status === 400, 'recusa endereço que não é de serviço de avisos');
  ok((await ua.req('/push/subscribe', { method: 'POST', body: { subscription: { endpoint: phone.endpoint, keys: { p256dh: 'abc', auth: 'x' } } } })).status === 400, 'recusa chaves inválidas');
  ok((await ua.req('/push/test', { method: 'POST' })).status === 400, 'teste sem aparelho ativo avisa o que fazer');
  for (const [u, d] of [[ua, phone], [ub, phoneB], [admin, team]]) ok((await u.req('/push/subscribe', { method: 'POST', body: { subscription: d.sub, device: 'iPhone' } })).status === 200, 'aparelho cadastrado');
  ok((await ua.req('/push/test', { method: 'POST' })).data.sent === 1, 'envia o teste');
  const test = await phone.next();
  ok(test?.title === 'Avisos ativados' && test.url === '/florencio-hub/agenda', 'o aparelho decifra a mensagem', test);
  const [, jwt, k] = phone.last.headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
  const [hd, pl, sig] = jwt.split('.');
  const vk = await wc.subtle.importKey('raw', un(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  ok(k === info.key && await wc.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, un(sig), enc.encode(`${hd}.${pl}`)), 'assinatura do Hub confere');
  ok(JSON.parse(Buffer.from(pl, 'base64url')).aud === new URL(phone.endpoint).origin && phone.last.headers['content-encoding'] === 'aes128gcm' && phone.last.headers.ttl, 'cabeçalhos no padrão');

  step('Enviar, comentar e aprovar');
  await admin.req(`/contents/${near}`, { method: 'PATCH', body: { caption: 'Legenda' } });
  await admin.req(`/contents/${near}`, { method: 'PATCH', body: { media_link: 'https://www.icloud.com/iclouddrive/0abcTESTE#reel' } });
  const sent = await admin.req(`/contents/${near}/send`, { method: 'POST' });
  const version = sent.data?.version_id;
  ok(sent.status === 200 && version, 'versão enviada', sent);
  if (version) {
    const n1 = await phone.next();
    ok(n1?.title === 'Conteúdo novo para aprovar' && n1.body === 'Post perto' && n1.url === `/florencio-hub/aprovar/${version}`, 'cliente avisado, com link direto', n1);
    ok(await phoneB.next(400) === null, 'outro cliente não recebe');
    ok(await team.next(400) === null, 'quem enviou não recebe o próprio aviso');
    await ua.req(`/versions/${version}/comments`, { method: 'POST', body: { body: 'Gostei da abertura' } });
    ok(/^Comentário de Cliente av-a/.test((await team.next())?.title || ''), 'equipe avisada do comentário');
    await ua.req(`/versions/${version}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
    const n2 = await team.next();
    ok(n2?.title === 'Aprovado: Post perto' && n2.url === `/florencio-hub/conteudo/${near}`, 'equipe avisada da aprovação', n2);
  }

  step('Resumo do dia');
  await admin.req('/tasks', { method: 'POST', body: { title: 'Ligar para parceiro', client_id: ca, due_date: today, due_time: '16:30', side: 'cliente' } });
  await admin.req('/tasks', { method: 'POST', body: { title: 'Assunto interno', client_id: ca, due_date: today, visible_client: false } });
  const cron = (hour) => fetch(`${ORIGIN}/cdn-cgi/handler/scheduled?cron=*/10+*+*+*+*&time=${Date.parse(`${today}T${String(hour).padStart(2, '0')}:05:00-03:00`)}`);
  ok((await ua.req('/push/prefs', { method: 'PATCH', body: { daily: true, hour: 30, events: true } })).status === 400, 'recusa horário inválido');
  await admin.req('/push/prefs', { method: 'PATCH', body: { daily: true, hour: 9, events: true } });
  await cron(6);
  ok(await phone.next(600) === null, 'antes da hora não envia');
  for (let i = 0; i < 3; i++) await cron(8);
  const digest = await phone.next();
  ok(digest && /1 tarefa para hoje/.test(digest.title) && digest.body.includes('16:30 Ligar para parceiro') && digest.badge === 1, 'cliente recebe as tarefas de hoje', digest);
  ok(digest && !digest.body.includes('interno'), 'tarefa interna não vaza para o cliente');
  ok(await phoneB.next(400) === null, 'quem não tem nada no dia não recebe');
  ok(await team.next(400) === null, 'equipe às 9h: ainda não');
  for (let i = 0; i < 3; i++) await cron(9);
  const td = await team.next();
  ok(td && /seu dia na Florêncio/.test(td.title), 'equipe recebe o resumo na hora escolhida', td);
  await cron(10);
  ok(await phone.next(600) === null && await team.next(300) === null, 'uma vez por dia, sem repetir');

  step('Desligar');
  await ua.req('/push/prefs', { method: 'PATCH', body: { daily: false, hour: 8, events: false } });
  await admin.req(`/contents/${near}/comments`, { method: 'POST', body: { body: 'Oi' } });
  ok(await phone.next(600) === null, 'com aprovações desligadas, não recebe');
  reply = 410;
  await ua.req('/push/test', { method: 'POST' });
  ok((await ua.req('/push')).data.devices.length === 0, 'aparelho que saiu é esquecido');
  reply = 201;
  await ub.req('/push/unsubscribe', { method: 'POST', body: { endpoint: team.endpoint } });
  ok((await admin.req('/push')).data.devices.length >= 1, 'ninguém desliga o aparelho de outra pessoa');
  await ub.req('/push/unsubscribe', { method: 'POST', body: { endpoint: phoneB.endpoint } });
  await admin.req('/push/unsubscribe', { method: 'POST', body: { endpoint: team.endpoint } });
  ok((await ub.req('/push')).data.devices.length === 0, 'desligar neste aparelho funciona');

  console.log(`\n${pass} ok, ${failCount} falha(s)`);
  server.close();
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
