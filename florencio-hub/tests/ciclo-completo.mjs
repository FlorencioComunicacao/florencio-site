// Teste de ponta a ponta do Florêncio Hub (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/ciclo-completo.mjs
// Variáveis opcionais:
//   HUB_URL=http://127.0.0.1:8787   SETUP_TOKEN=...   ADMIN_EMAIL=...   ADMIN_PASSWORD=...
//   GRANDE_MB=300   (tamanho do arquivo grande enviado em partes; 0 para pular)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const BASE = (process.env.HUB_URL || 'http://127.0.0.1:8787') + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE) && !process.env.PERMITIR_REMOTO) {
  console.error('Este teste cria usuários e conteúdos. Rode só no servidor local (ou defina PERMITIR_REMOTO=1).');
  process.exit(1);
}
const devVars = existsSync(join(ROOT, '.dev.vars')) ? readFileSync(join(ROOT, '.dev.vars'), 'utf8') : '';
const SETUP_TOKEN = process.env.SETUP_TOKEN || (devVars.match(/^SETUP_TOKEN=(.*)$/m) || [])[1]?.trim();
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);
const GRANDE_MB = Number(process.env.GRANDE_MB ?? 300);

let pass = 0, failCount = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor(name) { this.name = name; this.cookie = ''; }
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
  async login(email, password) {
    const r = await this.req('/auth/login', { method: 'POST', body: { email, password } });
    if (r.status !== 200) throw new Error(`${this.name}: login falhou (${r.status}) ${JSON.stringify(r.data)}`);
  }
}

async function acceptInvite(link, password) {
  const token = new URL(link).searchParams.get('token');
  const c = new Client('convite');
  const r = await c.req('/auth/token', { method: 'POST', body: { token, password } });
  if (r.status !== 200) throw new Error('Convite falhou: ' + JSON.stringify(r.data));
  return c;
}

async function upload(client, meta, bytesOrSize, name, mime) {
  const size = typeof bytesOrSize === 'number' ? bytesOrSize : bytesOrSize.length;
  const start = await client.req('/uploads', { method: 'POST', body: { ...meta, filename: name, size, mime } });
  if (start.status !== 200) return { error: start };
  const { id, partSize, parts } = start.data;
  const etags = [];
  for (let n = 1; n <= parts; n++) {
    const len = Math.min(partSize, size - (n - 1) * partSize);
    const chunk = typeof bytesOrSize === 'number' ? patternChunk(n, len) : bytesOrSize.subarray((n - 1) * partSize, (n - 1) * partSize + len);
    let r;
    for (let attempt = 0; attempt < 3; attempt++) {
      r = await client.req(`/uploads/${id}/parts/${n}`, { method: 'PUT', raw: chunk, headers: { 'content-type': 'application/octet-stream' } });
      if (r.status === 200) break;
    }
    if (r.status !== 200) return { error: r };
    etags.push({ partNumber: n, etag: r.data.etag });
  }
  const done = await client.req(`/uploads/${id}/complete`, { method: 'POST', body: { parts: etags } });
  return done.status === 200 ? { media: done.data.media } : { error: done };
}
function patternChunk(n, len) {
  const b = Buffer.alloc(len);
  for (let i = 0; i < len; i += 4096) b.writeUInt32LE((n * 1000003 + i) >>> 0, i);
  return b;
}

async function main() {
  console.log(`Florêncio Hub — teste do ciclo completo em ${BASE}`);
  const admin = new Client('admin');

  step('Administradora');
  const setup = await admin.req('/auth/setup');
  if (setup.data.needed) {
    if (!SETUP_TOKEN) throw new Error('Defina SETUP_TOKEN (.dev.vars) para criar a administradora.');
    const bad = await admin.req('/auth/setup', { method: 'POST', body: { setup_token: 'errado', name: 'X', email: 'x@x.com', password: '12345678' } });
    ok(bad.status === 403, 'código de configuração errado é recusado');
    const r = await admin.req('/auth/setup', { method: 'POST', body: { setup_token: SETUP_TOKEN, name: 'Admin Teste', email: ADMIN.email, password: ADMIN.password } });
    ok(r.status === 200, 'primeira administradora criada com o código do servidor');
  } else {
    await admin.login(ADMIN.email, ADMIN.password);
    ok(true, 'login da administradora');
  }
  const again = await new Client('x').req('/auth/setup', { method: 'POST', body: { setup_token: SETUP_TOKEN, name: 'Outra', email: `outra${RUN}@x.com`, password: '12345678' } });
  ok(again.status === 409, 'configuração inicial não pode ser repetida');
  const wrong = await new Client('x').req('/auth/login', { method: 'POST', body: { email: ADMIN.email, password: 'errada' } });
  ok(wrong.status === 401, 'senha errada é recusada');

  step('Clientes, perfis, equipe e acessos');
  const cA = (await admin.req('/clients', { method: 'POST', body: { name: `Cliente A ${RUN}` } })).data.id;
  const cB = (await admin.req('/clients', { method: 'POST', body: { name: `Cliente B ${RUN}` } })).data.id;
  await admin.req(`/clients/${cA}`, { method: 'PATCH', body: { contact_name: 'Ana Souza', contact_phone: '(17) 99999-0000', monthly_quota: 8 } });
  const pA1 = (await admin.req(`/clients/${cA}/profiles`, { method: 'POST', body: { name: 'Pessoal', handle: '@pessoal' } })).data.id;
  const pA2 = (await admin.req(`/clients/${cA}/profiles`, { method: 'POST', body: { name: 'Empresa', handle: '@empresa' } })).data.id;
  ok(pA1 && pA2, 'dois perfis de publicação no mesmo cliente');
  const tInv = await admin.req('/users', { method: 'POST', body: { name: 'Will Equipe', email: `will${RUN}@teste.local`, role: 'equipe', clientIds: [cA] } });
  const aInv = await admin.req('/users', { method: 'POST', body: { name: 'Ana Cliente A', email: `ana${RUN}@teste.local`, role: 'cliente', client_id: cA } });
  const bInv = await admin.req('/users', { method: 'POST', body: { name: 'Bruno Cliente B', email: `bruno${RUN}@teste.local`, role: 'cliente', client_id: cB } });
  ok(tInv.data.link?.includes('/florencio-hub/convite?token='), 'convite gera link na subpasta');
  const team = await acceptInvite(tInv.data.link, 'senha-will-123');
  const ca = await acceptInvite(aInv.data.link, 'senha-ana-123');
  const cb = await acceptInvite(bInv.data.link, 'senha-bruno-123');
  const reuse = await new Client('x').req('/auth/token', { method: 'POST', body: { token: new URL(aInv.data.link).searchParams.get('token'), password: 'outra-senha-1' } });
  ok(reuse.status === 410, 'link de convite só funciona uma vez');
  ok((await ca.req('/auth/me')).data.user.role === 'cliente', 'cliente A entrou pelo convite');

  step('Equipe cria o Reel e anexa mídia');
  const forbiddenCreate = await team.req('/contents', { method: 'POST', body: { client_id: cB, title: 'Não pode' } });
  ok(forbiddenCreate.status === 400, 'equipe não cria conteúdo em conta não atribuída');
  const created = await team.req('/contents', { method: 'POST', body: { client_id: cA, profile_id: pA1, title: 'Depende do erro também', format: 'reel', publish_at: '2026-12-20T18:00' } });
  const cid = created.data.id;
  ok(!!cid, 'Reel criado');
  await team.req(`/contents/${cid}`, { method: 'PATCH', body: { briefing: 'Roteiro de teste', caption: 'Legenda versão 1', due_production: '2026-12-10', due_approval: '2026-12-15' } });
  // Vídeos vão sempre por link do iCloud; o Hub guarda só imagens (capa, carrossel).
  const demoMp4 = readFileSync(join(ROOT, 'florencio-hub', 'demo', 'reel-exemplo.mp4'));
  const noVideo = await team.req('/uploads', { method: 'POST', body: { content_id: cid, role: 'midia', filename: 'reel.mp4', size: demoMp4.length, mime: 'video/mp4' } });
  ok(noVideo.status === 400 && /link/.test(noVideo.data.error), 'envio de arquivo de vídeo é recusado: vídeo vai por link');
  const noMov = await team.req('/uploads', { method: 'POST', body: { content_id: cid, role: 'midia', filename: 'IMG_0001.MOV', size: 30000, mime: 'video/quicktime' } });
  ok(noMov.status === 400, 'MOV do iPhone também vai por link');
  const badLink = await team.req(`/contents/${cid}`, { method: 'PATCH', body: { media_link: 'javascript:alert(1)' } });
  ok(badLink.status === 400, 'link do vídeo precisa começar com https://');
  const ICLOUD = 'https://www.icloud.com/iclouddrive/0abcTESTE#reel';
  ok((await team.req(`/contents/${cid}`, { method: 'PATCH', body: { media_link: ICLOUD } })).status === 200, 'link do iCloud salvo no conteúdo');
  const up = await upload(team, { content_id: cid, role: 'midia' }, demoMp4, 'quadro.jpg', 'image/jpeg');
  ok(up.media?.status === 'pronto', `imagem enviada (${demoMp4.length} bytes)`);
  const tooBig = await team.req('/uploads', { method: 'POST', body: { content_id: cid, role: 'midia', filename: 'enorme.jpg', size: 6 * 1024 ** 4, mime: 'image/jpeg' } });
  ok(tooBig.status === 413 && /limite/.test(tooBig.data.error), `arquivo acima do limite recusado: "${tooBig.data.error}"`);

  step('Envio para aprovação (versão 1)');
  const s1 = await team.req(`/contents/${cid}/send`, { method: 'POST' });
  ok(s1.status === 200 && s1.data.number === 1, 'versão 1 criada');
  ok(s1.data.link.includes('/florencio-hub/aprovar/'), 'link direto para a peça');
  ok(s1.data.whatsapp.startsWith('https://wa.me/5517999990000?text='), 'mensagem pronta para o WhatsApp do contato');
  const s1b = await team.req(`/contents/${cid}/send`, { method: 'POST' });
  ok(s1b.data.version_id === s1.data.version_id, 'reenviar sem alterações reaproveita o mesmo link');
  const v1 = s1.data.version_id;
  const page = await fetch(s1.data.link);
  ok(page.status === 200 && (await page.text()).includes('<base href="/florencio-hub/">'), 'link direto abre o app (atualizar a página funciona)');

  step('Cliente A abre pelo link e pede ajuste');
  const view1 = await ca.req(`/versions/${v1}`);
  ok(view1.status === 200 && view1.data.can_decide, 'cliente A vê a peça e pode decidir');
  ok(view1.data.version.snapshot.caption === 'Legenda versão 1', 'legenda da versão');
  ok(!('internal_notes' in view1.data.version.snapshot) && view1.data.content_id === undefined, 'notas internas não aparecem para o cliente');
  ok(view1.data.version.snapshot.media_link === ICLOUD, 'cliente vê o link do vídeo no iCloud');
  const vid = view1.data.version.snapshot.media[0];
  const full = await ca.req(`/media/${vid.id}/arquivo`);
  ok(full.status === 200 && Number(full.res.headers.get('content-length')) === demoMp4.length, 'cliente A baixa a imagem');
  const rng = await ca.req(`/media/${vid.id}/arquivo`, { headers: { range: 'bytes=0-99' } });
  ok(rng.status === 206 && rng.res.headers.get('content-range') === `bytes 0-99/${demoMp4.length}`, 'arquivo com suporte a Range (iPhone)');
  const noNote = await ca.req(`/versions/${v1}/decision`, { method: 'POST', body: { decision: 'ajuste', note: '' } });
  ok(noNote.status === 400, 'ajuste exige descrição');
  const adj = await ca.req(`/versions/${v1}/decision`, { method: 'POST', body: { decision: 'ajuste', note: 'Trocar a música e corrigir a legenda.' } });
  ok(adj.status === 200 && adj.data.status === 'ajustes', 'ajuste registrado');
  const adj2 = await ca.req(`/versions/${v1}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
  ok(adj2.data.already && adj2.data.status === 'ajustes', 'segundo toque não muda nem duplica a decisão');
  const card1 = await team.req(`/contents/${cid}`);
  ok(card1.data.content.status === 'ajustes', 'cartão foi para "Ajustes solicitados"');

  step('Equipe ajusta e reenvia (versão 2)');
  await team.req(`/contents/${cid}`, { method: 'PATCH', body: { caption: 'Legenda versão 2', internal_notes: 'segredo da equipe' } });
  const s2 = await team.req(`/contents/${cid}/send`, { method: 'POST' });
  ok(s2.data.number === 2, 'versão 2 criada');
  const old = await ca.req(`/versions/${v1}`);
  ok(old.data.latest_version_id === s2.data.version_id && !old.data.can_decide, 'link antigo informa que a versão foi substituída');
  const oldDecide = await ca.req(`/versions/${v1}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
  ok(oldDecide.data.already === true && oldDecide.data.status === 'ajustes', 'versão antiga não pode ser aprovada');

  step('Cliente B tenta acessar o material do cliente A');
  const v2 = s2.data.version_id;
  ok((await cb.req(`/versions/${v2}`)).status === 404, 'cliente B não abre a peça do A');
  ok((await cb.req(`/media/${vid.id}/arquivo`)).status === 404, 'cliente B não vê o arquivo do A');
  ok((await cb.req(`/media/${vid.id}/download`)).status === 404, 'cliente B não baixa o arquivo do A');
  ok((await cb.req(`/versions/${v2}/decision`, { method: 'POST', body: { decision: 'aprovar' } })).status === 404, 'cliente B não aprova a peça do A');
  ok((await cb.req(`/versions/${v2}/comments`, { method: 'POST', body: { body: 'oi' } })).status === 404, 'cliente B não comenta na peça do A');
  ok((await cb.req(`/contents/${cid}`)).status === 403, 'cliente B não abre o cartão interno');
  ok((await cb.req('/client/items')).data.items.length === 0, 'cliente B não vê itens do A na lista');
  ok((await cb.req(`/clients/${cA}`)).status === 403, 'cliente B não abre a ficha do A');
  ok((await ca.req(`/contents/${cid}`)).status === 403, 'cliente A não abre o cartão interno (notas da equipe)');
  ok((await new Client('anon').req(`/media/${vid.id}/arquivo`)).status === 401, 'sem login, nenhum arquivo é entregue');
  const csrf = await fetch(BASE + `/api/versions/${v2}/decision`, { method: 'POST', headers: { cookie: ca.cookie, 'content-type': 'application/json' }, body: '{"decision":"aprovar"}' });
  ok(csrf.status === 403, 'requisição de outro site (sem cabeçalho do app) é recusada');

  step('Cliente A aprova (toques repetidos)');
  const results = await Promise.all([1, 2, 3].map(() => ca.req(`/versions/${v2}/decision`, { method: 'POST', body: { decision: 'aprovar' } })));
  ok(results.filter((r) => r.status === 200 && !r.data.already).length === 1, 'só uma aprovação registrada entre 3 toques simultâneos');
  const card2 = await team.req(`/contents/${cid}`);
  ok(card2.data.content.status === 'aprovado', 'painel da agência mostra "Aprovado"');
  ok(card2.data.comments.filter((c) => c.kind === 'aprovacao').length === 1, 'uma única decisão de aprovação no histórico');

  step('Mudança depois da aprovação exige nova aprovação');
  await team.req(`/contents/${cid}`, { method: 'PATCH', body: { caption: 'Legenda versão 2 (com vírgula)' } });
  const card3 = await team.req(`/contents/${cid}`);
  ok(card3.data.content.status === 'revisao' && card3.data.unsent_changes, 'legenda trocada: volta para revisão e pede nova aprovação');
  const sched0 = await team.req(`/contents/${cid}/schedule`, { method: 'POST', body: {} });
  ok(sched0.status === 409 && sched0.data.needs_override, '"Programado" bloqueado sem aprovação da versão atual');
  const s3 = await team.req(`/contents/${cid}/send`, { method: 'POST' });
  await ca.req(`/versions/${s3.data.version_id}/decision`, { method: 'POST', body: { decision: 'aprovar' } });
  ok((await team.req(`/contents/${cid}`)).data.content.status === 'aprovado', 'versão 3 aprovada');

  step('Programar e registrar publicação');
  ok((await team.req(`/contents/${cid}/schedule`, { method: 'POST', body: { publish_at: '2026-12-20T18:00' } })).status === 200, 'confirmado como programado');
  const pub = await team.req(`/contents/${cid}/publish`, { method: 'POST', body: { url: 'https://www.instagram.com/reel/teste/' } });
  ok(pub.status === 200, 'publicação registrada com link');
  const del = await team.req('/deliveries?mes=2026-12');
  const rowA = del.data.rows.find((r) => r.client.id === cA);
  ok(rowA && rowA.publicadas.length === 1 && rowA.publicadas[0].published_url.includes('instagram'), 'resumo mensal conta a publicação com o link');
  ok(!del.data.rows.some((r) => r.client.id === cB), 'equipe só vê no resumo as contas atribuídas');

  step('Rotinas e tela Hoje');
  const r1 = await admin.req(`/clients/${cA}/routines`, { method: 'POST', body: { title: `Stories ${RUN}`, weekdays: [0, 1, 2, 3, 4, 5, 6], time: '09:00' } });
  ok(r1.status === 200, 'rotina diária criada');
  const t1 = await admin.req('/today');
  const t2 = await admin.req('/today');
  const count = (t) => [...t.data.buckets.hoje, ...t.data.buckets.atrasadas].filter((x) => x.title === `Stories ${RUN}`).length;
  ok(count(t1) === 1 && count(t2) === 1, 'reabrir o painel não duplica a tarefa do dia');
  const task = t1.data.buckets.hoje.find((x) => x.title === `Stories ${RUN}`);
  await admin.req(`/tasks/${task.id}`, { method: 'PATCH', body: { status: 'pulada' } });
  ok(count(await admin.req('/today')) === 0, 'ocorrência pulada sai da lista e não volta');

  step('Persistência após novo login');
  const ca2 = new Client('ana-2');
  await ca2.login(`ana${RUN}@teste.local`, 'senha-ana-123');
  const items = (await ca2.req('/client/items')).data.items;
  ok(items.length === 1 && items[0].status === 'aprovado' && items[0].number === 3, 'nova sessão do cliente vê a versão aprovada');
  await ca2.req('/auth/logout', { method: 'POST' });
  ok((await ca2.req('/client/items')).status === 401, 'sair encerra a sessão');

  step('Edição de vídeo: pedido no Hub, Claude edita pelo conector');
  const noSrc = await admin.req('/edits', { method: 'POST', body: { title: 'Sem origem' } });
  ok(noSrc.status === 400, 'pedido sem a pasta do iCloud é recusado');
  const ed = await admin.req('/edits', { method: 'POST', body: { title: 'Reel obra', content_id: cid, source: 'Cliente A/Brutos/IMG_1.MOV', instructions: 'Cortar o final', speed: '1.2' } });
  ok(ed.status === 201 && ed.data.status === 'pendente' && ed.data.client_id === cA, 'pedido criado na fila, ligado ao post e ao cliente');
  ok((await ca.req('/edits')).status === 403, 'cliente não vê os pedidos de edição');
  const keyRes = (await admin.req('/tokens', { method: 'POST', body: { name: 'Claude teste', scope: 'tarefas' } })).data;
  const key = keyRes.token;
  const mcp = async (name, args) => {
    const r = await fetch(`${BASE}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    const j = await r.json();
    return { err: j.result?.isError, data: j.result?.structuredContent };
  };
  const fila = await mcp('listar_edicoes', {});
  ok(!fila.err && fila.data.itens.some((x) => x.id === ed.data.id && x.origem_no_icloud === 'Cliente A/Brutos/IMG_1.MOV'), 'Claude vê o pedido na fila pelo conector');
  ok((await mcp('iniciar_edicao', { id: ed.data.id })).data?.situacao === 'Editando', 'Claude marca como editando');
  const fim = await mcp('concluir_edicao', { id: ed.data.id, ok: true, arquivo_final: 'Cliente A/Brutos/Editados/IMG_1_final_com_legendas.mp4', relatorio: 'Cortes e 1.2x.' });
  ok(fim.data?.situacao === 'Pronto' && fim.data.arquivo_final.includes('Editados'), 'Claude registra o vídeo final e o relatório');
  await admin.req(`/tokens/${keyRes.id}`, { method: 'DELETE' }); // não acumula chaves (limite de 10) entre rodadas
  const badRes = await admin.req(`/edits/${ed.data.id}`, { method: 'PATCH', body: { result_link: 'javascript:alert(1)' } });
  ok(badRes.status === 400, 'link do vídeo final precisa ser https');
  await admin.req(`/edits/${ed.data.id}`, { method: 'PATCH', body: { result_link: 'https://www.icloud.com/iclouddrive/0final#IMG_1' } });
  ok((await admin.req(`/contents/${cid}`)).data.content.media_link === 'https://www.icloud.com/iclouddrive/0final#IMG_1', 'link do vídeo final vai direto para o post');
  ok((await admin.req(`/edits/${ed.data.id}`, { method: 'DELETE' })).status === 200, 'pedido excluído (vídeos continuam no iCloud)');

  if (GRANDE_MB > 0) {
    step(`Arquivo grande: ${GRANDE_MB} MB em partes`);
    const size = GRANDE_MB * 1024 * 1024 + 12345;
    const t0 = Date.now();
    const big = await upload(team, { content_id: cid, role: 'midia' }, size, 'imagem-grande.jpg', 'image/jpeg');
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    ok(big.media?.size === size, `${(size / 1024 ** 2).toFixed(1)} MB enviados em ${secs}s`);
    const head = await team.req(`/media/${big.media.id}/arquivo`, { method: 'HEAD' });
    ok(Number(head.res.headers.get('content-length')) === size, 'tamanho conferido no armazenamento');
    const partSize = (await team.req('/uploads/config')).data.partMb * 1024 * 1024;
    const lastPart = Math.ceil(size / partSize);
    const off = (lastPart - 1) * partSize;
    const tail = await team.req(`/media/${big.media.id}/arquivo`, { headers: { range: `bytes=${off}-${off + 15}` } });
    const got = Buffer.from(await tail.res.arrayBuffer());
    ok(got.equals(patternChunk(lastPart, 16)), 'conteúdo da última parte confere byte a byte');
    await team.req(`/media/${big.media.id}`, { method: 'DELETE' });
  }

  console.log(`\nResultado: ${pass} ok, ${failCount} falha(s).`);
  process.exit(failCount ? 1 : 0);
}

main().catch((e) => { console.error('\nErro no teste:', e); process.exit(1); });
