// Teste do Radar do mercado: leitura do RSS/Atom, escolha das notícias, horários (9h e 14h) e acesso só de administradoras.
//   node florencio-hub/tests/radar.mjs   (com o servidor local ligado para a parte de acesso)
import { parseFeed, pickNews, dueSlot, cleanText, safeUrl, inPortuguese } from '../server/mercado.js';
import { isEnglish, untranslated } from '../server/portugues.js';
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

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Novo recurso &amp; anúncios]]></title><link>https://exemplo.com/a</link><pubDate>${new Date().toUTCString()}</pubDate><description><![CDATA[<p>Texto <b>com</b> HTML &#233; entidades.</p>]]></description></item>
<item><title>Link perigoso</title><link>javascript:alert(1)</link><pubDate>${new Date().toUTCString()}</pubDate></item>
<item><title>Antiga</title><link>https://exemplo.com/velha</link><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate></item>
</channel></rss>`;
const ATOM = `<feed><entry><title>Atom 1</title><link rel="alternate" href="https://exemplo.com/atom1"/><updated>${new Date().toISOString()}</updated><summary>Resumo &lt;b&gt;escapado&lt;/b&gt;</summary></entry></feed>`;

async function main() {
  step('Leitura dos feeds');
  const r = parseFeed(RSS, 'Fonte A');
  ok(r.length === 2 && r[0].title === 'Novo recurso & anúncios', 'RSS: título com CDATA e entidade', r);
  ok(r[0].excerpt === 'Texto com HTML é entidades.', 'RSS: trecho sem HTML e com acentos', r[0]?.excerpt);
  ok(!r.some((x) => x.title === 'Link perigoso'), 'link que não é https fica de fora');
  const a = parseFeed(ATOM, 'Fonte B');
  ok(a.length === 1 && a[0].url === 'https://exemplo.com/atom1' && a[0].excerpt === 'Resumo escapado', 'Atom: link alternate e HTML escapado', a);
  ok(safeUrl('http://exemplo.com') === '' && safeUrl('https://exemplo.com/x') === 'https://exemplo.com/x', 'só links https');
  ok(cleanText('a'.repeat(50) + ' fim', 20).endsWith('…'), 'textos longos são cortados');

  step('Escolha das notícias');
  const many = Array.from({ length: 5 }, (_, i) => ({ source: 'S', title: `t${i}`, url: `https://x/${i}`, published_at: new Date(Date.now() - i * 3600e3).toISOString() }));
  const picked = pickNews([...r, ...many], new Set(['https://exemplo.com/a']));
  ok(!picked.some((x) => x.url === 'https://exemplo.com/a'), 'não repete notícia que já saiu');
  ok(!picked.some((x) => x.url === 'https://exemplo.com/velha'), 'notícia antiga (mais de 4 dias) não entra');
  ok(picked.filter((x) => x.source === 'S').length === 2, 'no máximo 2 por fonte');

  step('Tudo em português');
  ok(['How to build better ads', 'The end of cookies', 'What brands need to know', 'X offers new options for light and dark modes'].every(isEnglish), 'reconhece títulos em inglês');
  ok(!['Como criar anúncios melhores', 'WhatsApp já responde por 26% das vendas', 'Meta lança selo Meta Verified', 'Google for Startups abre inscrições', 'Reels: 5 ideias para gravar hoje', ''].some(isEnglish), 'não confunde português com inglês');
  ok(untranslated('Animating worlds', 'Animating worlds') && !untranslated('ChatGPT Pulse', 'ChatGPT Pulse') && !untranslated('Mundos animados', 'Animating worlds'), 'título igual ao original só vale se for nome próprio');
  const src = { source: 'HubSpot', title: 'How to build better ads' };
  const good = { titulo: 'Como criar anúncios melhores', resumo: 'O guia mostra como criar anúncios melhores.', por_que: 'Ajuda quem anuncia.', categoria: 'estrategia' };
  ok(inPortuguese(good, src)?.titulo === good.titulo, 'usa o título traduzido', inPortuguese(good, src));
  ok(inPortuguese({ ...good, titulo: src.title }, src) === null, 'título que ficou em inglês não passa');
  ok(inPortuguese({ ...good, resumo: 'The guide shows how to build better ads.' }, src) === null, 'resumo em inglês não passa');
  ok(inPortuguese({ ...good, titulo: '' }, src) === null, 'sem título traduzido não passa');
  ok(inPortuguese({ ...good, titulo: 'Outro título' }, { source: 'Adnews', title: 'Título da fonte brasileira' })?.titulo === 'Título da fonte brasileira', 'fonte brasileira mantém o próprio título');

  step('Horários: 9h e 14h, a da tarde soma à da manhã');
  ok(dueSlot('08:17', []) === null, 'antes das 9h não busca');
  ok(dueSlot('09:17', []) === '9', 'às 9h busca a da manhã');
  ok(dueSlot('10:17', ['9']) === null, 'depois da manhã, espera as 14h');
  ok(dueSlot('14:17', ['9']) === '14', 'às 14h busca a da tarde');
  ok(dueSlot('16:17', ['9', '14']) === null, 'depois das duas, nada mais no dia');
  ok(dueSlot('15:17', []) === '14', 'se a manhã falhou, a da tarde busca tudo');

  step('Acesso: só administradoras');
  const admin = new Client();
  const login = await admin.req('/auth/login', { method: 'POST', body: ADMIN });
  if (login.status !== 200) { console.log('  (servidor local desligado: pulei a parte de acesso)'); return; }
  const g = await admin.req('/mercado');
  ok(g.status === 200 && Array.isArray(g.data.news) && Array.isArray(g.data.slots), 'administradora vê o radar', g.status);
  ok(g.data.news.every((n) => /^https:\/\//.test(n.url)), 'todos os links do radar são https');
  ok(g.data.news.every((n) => !isEnglish(n.title) && !isEnglish(n.summary)), 'nenhuma notícia em inglês no radar', g.data.news.map((n) => n.title));
  ok(new Set(g.data.news.map((n) => n.slot)).size <= 2, 'só notícias de hoje (manhã e tarde)');
  const anon = new Client();
  ok((await anon.req('/mercado')).status === 401, 'sem entrar, não vê');
  const u = await admin.req('/users', { method: 'POST', body: { email: `radar-eq-${RUN}@teste.local`, name: 'Equipe Radar', role: 'equipe' } });
  const eq = new Client();
  await eq.req('/auth/token', { method: 'POST', body: { token: new URL(u.data.link).searchParams.get('token'), password: 'senha-equipe-teste-1' } });
  ok((await eq.req('/mercado')).status === 403, 'equipe não vê o radar');
  ok((await eq.req('/mercado/buscar', { method: 'POST' })).status === 403, 'equipe não dispara busca');
}

main().then(() => {
  console.log(`\nResultado: ${pass} ok, ${failCount} falha(s).`);
  process.exit(failCount ? 1 : 0);
}).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
