// Teste da importação de planejamento e das apresentações (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/planejamento.mjs
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

class Client {
  constructor() { this.cookie = ''; }
  async req(path, { method = 'GET', body } = {}) {
    const form = body instanceof FormData;
    const res = await fetch(BASE + '/api' + path, {
      method, headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
  }
  post(path, body = {}) { return this.req(path, { method: 'POST', body }); }
}
const day = (n) => new Date(Date.now() + n * 86400e3).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const br = (d) => d.split('-').reverse().join('/');

async function invite(admin, body) {
  const r = await admin.post('/users', body);
  const c = new Client();
  await c.post('/auth/token', { token: new URL(r.data.link).searchParams.get('token'), password: 'senha-cliente-teste-1' });
  return c;
}

const HEAD = ['Data', 'Início', 'Fim', 'Cliente', 'Responsável', 'Título no Hub', 'Título proposto', 'Descrição'];
const cell = (v) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (rows) => '﻿' + [HEAD, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';

async function main() {
  const admin = new Client();
  step('Preparação');
  ok((await admin.post('/auth/login', ADMIN)).status === 200, 'administradora entra');
  const name = `Construtora ${RUN}`;
  const ca = (await admin.post('/clients', { name, contact_name: 'Marcelo Dias' })).data.id;
  const cb = (await admin.post('/clients', { name: `Outra ${RUN}` })).data.id;
  const marcelo = await invite(admin, { email: `marcelo-${RUN}@teste.local`, name: 'Marcelo Dias', role: 'cliente', client_id: ca });
  const outro = await invite(admin, { email: `outro-${RUN}@teste.local`, name: 'Outro', role: 'cliente', client_id: cb });
  const socia = await invite(admin, { email: `equipe-${RUN}@teste.local`, name: `Pessoa ${RUN}`, role: 'equipe' });

  const d1 = day(2), d2 = day(3), d40 = day(40);
  const list = async (id = ca, a = day(0), b = day(60)) => (await admin.req(`/tasks?de=${a}&ate=${b}&cliente=${id}`)).data.tasks;
  const contents = async (id = ca) => (await admin.req(`/contents?cliente=${id}`)).data.contents;
  await admin.post(`/clients/${ca}/routines`, { title: 'Stories da manhã', weekdays: [0, 1, 2, 3, 4, 5, 6], side: 'cliente', start_date: day(0), end_date: day(45), time: '08:30' });
  const taskId = (await admin.post('/tasks', { title: 'Ligar para parceiros', client_id: ca, due_date: d1, side: 'cliente', notes: 'Texto antigo' })).data.id;
  const doneId = (await admin.post('/tasks', { title: 'Enviar fotos', client_id: ca, due_date: d1, side: 'cliente' })).data.id;
  await marcelo.req(`/client/tasks/${doneId}`, { method: 'PATCH', body: { status: 'feita' } });
  const postId = (await admin.post('/contents', { client_id: ca, title: 'Terreno ideal', format: 'carrossel', publish_at: `${d1}T12:00`, briefing: 'Ideia antiga' })).data.id;
  await admin.post(`/contents/${postId}/comments`, { text: 'Comentário que precisa continuar', body: 'Comentário que precisa continuar' });
  const innerId = (await admin.post('/tasks', { title: 'Revisar anúncios', client_id: ca, due_date: d1, side: 'equipe', visible_client: true })).data.id;
  const swapId = (await admin.post('/contents', { client_id: ca, title: 'Quatro padrões', format: 'carrossel', publish_at: `${d2}T12:00` })).data.id;
  const otherTask = (await admin.post('/tasks', { title: 'Ligar para parceiros', client_id: cb, due_date: d1, side: 'cliente' })).data.id;

  const multi = 'Abertura • "Já tem terreno?"\nDesenvolvimento • Uma ideia; com ponto e vírgula.\nConvite • Mande TERRENO.';
  const atualizar = csv([
    [br(d1), '08:30', '08:45', name, 'Marcelo', 'Stories da manhã (hoje)', 'x', 'y'], // não existe com este título
    [br(d2), '08:30', '08:45', name, 'Marcelo', 'Stories da manhã', 'Stories pessoais', 'Rotina de hoje'],
    [br(d40), '08:30', '08:45', name, 'Marcelo', 'Stories da manhã', 'Stories de janeiro', 'Ocorrência que ainda não existia'],
    [br(d1), '10:00', '10:25', name, 'Marcelo', 'Ligar para parceiros', 'Ligar para cinco parceiros', multi],
    [br(d1), '11:00', '11:10', name, 'Marcelo', 'Enviar fotos', 'Enviar fotos da obra', 'Com legenda'],
    [br(d1), '12:30', '12:55', name, 'Florêncio', 'Terreno ideal', 'Carrossel • Terreno ideal', multi],
    [br(d1), '09:00', '09:45', name, 'Florêncio', 'Revisar anúncios', 'Avaliar anúncios', 'Conferir gasto'],
    [br(d2), '12:00', '12:25', name, 'Florêncio', 'Quatro padrões', 'Reel • O engenheiro avisa', multi],
  ]);
  const incluir = csv([
    [br(d1), '14:00', '15:00', name, 'Florêncio', '', 'Edição • Vídeo da semana', 'Cortar e legendar'],
    [br(d1), '17:40', '18:00', name, 'Ambos', '', 'Balanço da semana', 'Comparar resultados'],
    [br(d2), '12:30', '12:55', name, 'Florêncio', '', 'Reel • Vi um terreno', multi],
    [br(d2), '16:30', '17:30', name, 'Marcelo', '', 'Contatos e retornos', 'Dois retornos'],
    [br(d2), '16:30', '17:30', name, 'Marcelo', '', 'Contatos e retornos', 'Dois retornos'], // repetida no arquivo
    [br(day(4)), '08:30', '08:45', name, 'Marcelo', '', 'Bom dia nos stories', 'Coincide com a rotina'],
    ['31/02/2027', '08:30', '08:45', name, 'Marcelo', '', 'Data impossível', ''],
    [br(d2), '10:00', '09:00', name, 'Marcelo', '', 'Fim antes do início', ''],
    [br(d2), '10:00', '', 'Cliente Estranho', 'Marcelo', '', 'De outro cliente', ''],
    [br(d2), '10:00', '', name, 'Fulano', '', 'Responsável desconhecido', ''],
  ]);
  const files = [{ name: 'Atualizar.csv', text: atualizar }, { name: 'Incluir.csv', text: incluir }];
  const preview = (extra = {}, who = admin) => who.post('/plan-imports/preview', { client_id: ca, files, ...extra });

  step('Prévia (não grava nada)');
  const before = JSON.stringify([await list(), await contents()]);
  const p = await preview();
  const by = (t) => p.data.rows.find((r) => r.title === t);
  ok(p.status === 200 && p.data.summary.total === 18, 'lê BOM, ponto e vírgula, aspas e descrições com várias linhas', p.data.summary || p.data);
  ok(by('Ligar para cinco parceiros').desc === multi, 'descrição com várias linhas chega inteira');
  ok(p.data.summary.atualizar === 6 && p.data.summary.novos === 4 && p.data.summary.duplicados === 1 && p.data.summary.conflitos === 3 && p.data.summary.erros === 4, 'conta novas, atualizações, repetidas, conflitos e erros', p.data.summary);
  ok(by('x').state === 'conflito' && by('x').options.some((o) => o.value === 'skip'), 'título não encontrado vira conflito');
  ok(by('Stories pessoais').state === 'atualizar' && by('Stories pessoais').current.routine, 'acha a ocorrência da tarefa recorrente');
  ok(by('Stories de janeiro').action.startsWith('update:routine:'), 'reconhece ocorrência futura que o Hub ainda não criou', by('Stories de janeiro'));
  ok(by('Reel • O engenheiro avisa').state === 'conflito' && /Carrossel para Reel/.test(by('Reel • O engenheiro avisa').reason), 'mudança de formato vira conflito');
  ok(by('Bom dia nos stories').state === 'conflito' && /rotina/.test(by('Bom dia nos stories').reason), 'nova atividade no horário de uma rotina vira conflito');
  ok(by('Carrossel • Terreno ideal').current.desc === 'Ideia antiga', 'mostra a descrição atual para comparar');
  ok(p.data.mapping.find((m) => m.name === 'Marcelo').side === 'cliente' && p.data.mapping.find((m) => m.name === 'Ambos').side === 'ambos' && p.data.mapping.find((m) => m.name === 'Fulano').side === '', 'sugere os responsáveis', p.data.mapping);
  ok(by('De outro cliente').state === 'erro' && by('Data impossível').state === 'erro' && by('Fim antes do início').state === 'erro', 'explica os erros');
  ok(by('Avaliar anúncios').notes.some((n) => /só da agência/.test(n)), 'avisa quando uma tarefa interna deixa de aparecer para o cliente', by('Avaliar anúncios').notes);
  ok(by('Edição • Vídeo da semana').kind === 'edicao' && by('Edição • Vídeo da semana').target === 'task' && by('Reel • Vi um terreno').target === 'content', 'classifica tarefa e conteúdo');
  ok(JSON.stringify([await list(), await contents()]) === before, 'nada mudou no calendário');
  const mapped = await preview({ mapping: p.data.mapping.map((m) => (m.name === 'Fulano' ? { ...m, side: 'equipe' } : m)) });
  ok(mapped.data.rows.find((r) => r.title === 'Responsável desconhecido').state === 'novo', 'ajustar o responsável resolve o erro');

  step('Permissões');
  ok((await preview({}, marcelo)).status === 403, 'cliente não importa');
  ok((await preview({}, socia)).status === 400, 'equipe sem acesso ao cliente não importa');
  ok((await new Client().post('/plan-imports/preview', { client_id: ca, files })).status === 401, 'sem login não importa');
  ok((await admin.post('/plan-imports/preview', { client_id: ca, files: [{ name: 'a.csv', text: 'Nome;Idade\nA;1' }] })).status === 400, 'recusa arquivo sem as colunas');

  step('Confirmar');
  const pick = (d, choose = {}) => d.rows.filter((r) => ['novo', 'atualizar'].includes(r.state) || choose[r.title]).map((r) => ({ i: r.i, state: r.state, seen: r.current?.seen, action: r.state === 'conflito' ? r.options[choose[r.title] - 1].value : undefined }));
  const rows = pick(p.data, { 'Reel • O engenheiro avisa': 1 });
  ok((await admin.post('/plan-imports', { client_id: ca, files, mapping: p.data.mapping, rows: [] })).status === 400, 'exige pelo menos uma atividade');
  await admin.req(`/tasks/${taskId}`, { method: 'PATCH', body: { notes: 'Mudou enquanto eu conferia' } });
  ok((await admin.post('/plan-imports', { client_id: ca, files, mapping: p.data.mapping, rows })).status === 409, 'se o calendário mudou depois da prévia, pede nova análise');
  await admin.req(`/tasks/${taskId}`, { method: 'PATCH', body: { notes: 'Texto antigo' } });
  const imp = await admin.post('/plan-imports', { client_id: ca, files, mapping: p.data.mapping, rows });
  ok(imp.status === 200 && imp.data.created === 4 && imp.data.updated === 7, 'grava 4 novas e 7 atualizações', imp.data);

  const tasks = await list();
  const t = tasks.find((x) => x.id === taskId);
  ok(t && t.title === 'Ligar para cinco parceiros' && t.time === '10:00' && t.time_end === '10:25' && t.notes === multi, 'atualiza título, horário e descrição no mesmo registro', t);
  const d = tasks.find((x) => x.id === doneId);
  ok(d.status === 'feita' && d.done_by_name === 'Marcelo Dias' && d.title === 'Enviar fotos da obra', 'mantém a conclusão e quem concluiu', d);
  const occ = (date) => tasks.filter((x) => x.date === date && x.routine);
  ok(occ(d2).length === 1 && occ(d2)[0].title === 'Stories pessoais' && occ(d1)[0].title === 'Stories da manhã', 'na rotina, muda só a ocorrência daquele dia');
  ok(occ(d40).length === 1 && occ(d40)[0].title === 'Stories de janeiro', 'cria a ocorrência futura sem duplicar a rotina', occ(d40));
  const c = (await admin.req(`/contents/${postId}`)).data;
  ok(c.content.title === 'Carrossel • Terreno ideal' && c.content.publish_at === `${d1}T12:30` && c.content.briefing === multi && c.content.status === 'ideia', 'atualiza o conteúdo no fluxo editorial');
  ok(c.history.some((x) => /importação/i.test(x.action)) && c.history.some((x) => x.action === 'Conteúdo criado'), 'histórico preservado e registrado', c.history);
  ok(c.comments.length === 1, 'comentários preservados', c.comments);
  ok((await admin.req(`/contents/${swapId}`)).data.content.format === 'reel', 'aplica a decisão do conflito');
  const novo = (await contents()).find((x) => x.title === 'Reel • Vi um terreno');
  ok(novo && novo.status === 'ideia' && novo.format === 'reel' && !novo.published_url, 'conteúdo novo entra como ideia, sem publicar nada', novo);
  ok((await list(cb)).find((x) => x.id === otherTask).title === 'Ligar para parceiros', 'outros clientes não mudam');

  step('O que o cliente vê');
  const ag = (await marcelo.req(`/client/agenda?de=${day(0)}&ate=${day(10)}`)).data;
  const both = ag.tasks.filter((x) => x.title === 'Balanço da semana');
  ok(both.length === 1 && both[0].shared && both[0].can_check, '"Ambos" é um registro só, visível e marcável pelo cliente', both);
  ok(ag.tasks.some((x) => x.title === 'Contatos e retornos') && !ag.tasks.some((x) => /Edição|anúncios/.test(x.title)), 'tarefa do cliente aparece; tarefa interna, não');
  ok((await marcelo.req(`/client/tasks/${both[0].id}`, { method: 'PATCH', body: { status: 'feita' } })).status === 200, 'cliente conclui a tarefa compartilhada');
  ok(!(await outro.req(`/client/agenda?de=${day(0)}&ate=${day(10)}`)).data.tasks.some((x) => x.shared), 'outro cliente não vê');

  step('Importar de novo não duplica');
  const p2 = await preview();
  ok(p2.data.summary.novos === 0 && p2.data.summary.atualizar === 0 && p2.data.summary.duplicados === 12, 'tudo o que entrou aparece como "já existe"', p2.data.summary);
  ok(p2.data.files.every((f) => f.imported_at), 'avisa que o arquivo já foi importado');
  ok((await admin.post('/plan-imports', { client_id: ca, files, mapping: p.data.mapping, rows })).status === 409, 'repetir a confirmação é recusado');
  const race = [{ name: 'r.csv', text: csv([[br(d1), '19:00', '19:30', name, 'Marcelo', '', `Corrida ${RUN}`, '']]) }];
  const rp = (await admin.post('/plan-imports/preview', { client_id: ca, files: race })).data;
  const twice = await Promise.all([1, 2].map(() => admin.post('/plan-imports', { client_id: ca, files: race, mapping: rp.mapping, rows: pick(rp) })));
  ok(twice.map((x) => x.status).sort().join() === '200,409' && (await list()).filter((x) => x.title === `Corrida ${RUN}`).length === 1, 'duas confirmações ao mesmo tempo gravam uma só', twice.map((x) => x.status));
  await admin.req(`/clients/${ca}`); // rotina editada não apaga o texto importado
  const routine = (await admin.req(`/clients/${ca}`)).data.routines[0];
  await admin.req(`/routines/${routine.id}`, { method: 'PATCH', body: { time: '08:40' } });
  ok((await list()).find((x) => x.date === d2 && x.routine).title === 'Stories pessoais', 'editar a rotina não apaga a ocorrência importada');

  step('Histórico e desfazer');
  const hist = (await admin.req(`/plan-imports?cliente=${ca}`)).data.imports;
  ok(hist.length === 2 && hist.some((x) => x.id === imp.data.id && x.user_name && x.created === 4), 'mostra quem importou e quanto', hist);
  ok((await marcelo.req(`/plan-imports?cliente=${ca}`)).status === 403 && (await socia.post(`/plan-imports/${imp.data.id}/undo`)).status === 404, 'cliente e equipe sem acesso não veem nem desfazem');
  await admin.req(`/tasks/${taskId}`, { method: 'PATCH', body: { notes: 'Mudei depois da importação' } });
  const un = await admin.post(`/plan-imports/${imp.data.id}/undo`);
  ok(un.status === 200 && un.data.removed === 3 && un.data.restored === 7 && un.data.kept.length === 2, 'desfaz e diz o que ficou', un.data);
  const a2 = await list();
  const t2 = a2.find((x) => x.id === taskId);
  ok(t2.title === 'Ligar para parceiros' && t2.time === '' && t2.notes === 'Mudei depois da importação', 'volta o título e mantém a mudança posterior', t2);
  ok(a2.some((x) => x.title === 'Balanço da semana' && x.status === 'feita') && !a2.some((x) => x.title === 'Contatos e retornos'), 'mantém a tarefa concluída depois e retira as demais');
  ok(a2.find((x) => x.date === d2 && x.routine).title === 'Stories da manhã', 'rotina volta ao texto original');
  ok((await marcelo.req(`/client/agenda?de=${day(0)}&ate=${day(10)}`)).data.tasks.some((x) => x.id === innerId && x.title === 'Revisar anúncios'), 'a visibilidade para o cliente também volta');
  const c2 = (await admin.req(`/contents/${postId}`)).data.content;
  ok(c2.title === 'Terreno ideal' && c2.briefing === 'Ideia antiga' && c2.publish_at === `${d1}T12:00`, 'conteúdo volta como era');
  ok((await admin.post(`/plan-imports/${imp.data.id}/undo`)).status === 409, 'não desfaz duas vezes');
  ok((await preview()).data.summary.atualizar === 6, 'depois de desfazer, dá para importar de novo');

  // ---------- Apresentações ----------
  step('Apresentações: cadastro');
  const html = (title, extra = '') => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><body><h1>${title}</h1><script>document.body.dataset.js='1'</script>${extra}</body></html>`;
  const form = (fields, f = {}) => { const x = new FormData(); for (const [k, v] of Object.entries(fields)) x.set(k, v); for (const [k, [t2n, type, name2]] of Object.entries(f)) x.set(k, new File([t2n], name2 || `${k}.html`, { type })); return x; };
  const slug = `cliente-${RUN}`;
  const meta = { title: 'Plano & "Estratégia" 2027', description: 'Uma descrição <b>curta</b>.', period_start: '2026-12-14', period_end: '2027-01-30', client_slug: slug, slug: 'planejamento-2027' };
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const admHtml = html('Completa', '<a href="data:text/csv;base64,QQ==">CSV</a>');
  ok((await marcelo.post(`/clients/${ca}/presentations`, form(meta, { client: [html('V1'), 'text/html'] }))).status === 403, 'cliente não publica');
  const leak = await admin.post(`/clients/${ca}/presentations`, form(meta, { client: [admHtml, 'text/html'] }));
  ok(leak.status === 422 && leak.data.signs.length === 1, 'avisa se a versão do cliente tiver conteúdo interno', leak.data);
  ok((await admin.post(`/clients/${ca}/presentations`, form(meta))).status === 400, 'exige o arquivo');
  const cr = await admin.post(`/clients/${ca}/presentations`, form(meta, { client: [html('V1'), 'text/html'], internal: [admHtml, 'text/html'], cover: [jpg, 'image/jpeg', 'capa.jpg'] }));
  ok(cr.status === 200, 'publica no Hub (tentativas recusadas não deixam cadastro pela metade)', cr.data);
  const pid = cr.data.id;
  ok((await admin.post(`/clients/${cb}/presentations`, form({ ...meta, slug: 'outra' }, { client: [html('X'), 'text/html'] }))).status === 409, 'outro cliente não usa o mesmo endereço');
  ok((await admin.post(`/clients/${ca}/presentations`, form(meta, { client: [html('X'), 'text/html'] }))).status === 409, 'não repete o endereço da apresentação');

  step('Apresentações: link privado');
  const addr = `${ORIGIN}/apresentacoes/${slug}/planejamento-2027/`;
  const open = async (u, h = {}) => { const r = await fetch(u, { headers: h, redirect: 'manual' }); return { status: r.status, headers: r.headers, text: await r.text() }; };
  ok((await open(addr)).status === 403 && !(await open(addr)).text.includes('V1'), 'sem o token não abre');
  ok((await open(addr + '?t=' + 'a'.repeat(43))).status === 404, 'token inventado não abre');
  const lk = (await admin.post(`/presentations/${pid}/links`)).data;
  const local = lk.url.replace(/^https?:\/\/[^/]+/, ORIGIN);
  const pg = await open(local, { 'user-agent': 'Mozilla/5.0' });
  const csp = pg.headers.get('content-security-policy');
  ok(pg.status === 200 && pg.text.includes('<h1>V1</h1>') && /[?&]t=[\w-]{43}$/.test(lk.url), 'com o link abre');
  ok(/^sandbox /.test(csp) && !/allow-same-origin|allow-top-navigation|allow-forms/.test(csp) && /connect-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp), 'HTML isolado: sem sessão, sem chamadas ao servidor, sem moldura em outros sites', csp);
  ok(/noindex, nofollow/.test(pg.headers.get('x-robots-tag')) && !pg.headers.get('set-cookie') && pg.headers.get('cache-control').includes('no-store') && pg.headers.get('referrer-policy') === 'no-referrer', 'fora dos buscadores, sem cookie e sem vazar o endereço');
  ok(pg.text.includes('<title>Plano &amp; &quot;Estratégia&quot; 2027</title>') && !pg.text.includes('<title>V1</title>') && pg.text.includes('property="og:description" content="Uma descrição &lt;b&gt;curta&lt;/b&gt;."') && pg.text.includes('name="robots" content="noindex, nofollow'), 'título, descrição e prévia do WhatsApp vêm do cadastro', pg.text.slice(0, 900));
  ok(!pg.text.includes('Completa') && !pg.text.includes('text/csv'), 'a versão completa não vai para o cliente');
  const og = pg.text.match(/og:image" content="([^"]+)"/)[1].replace(/&amp;/g, '&').replace(/^https?:\/\/[^/]+/, ORIGIN);
  ok((await open(og)).headers.get('content-type') === 'image/jpeg' && (await open(og.replace(/t=.*/, 't=' + 'b'.repeat(43)))).status === 404, 'imagem de compartilhamento só abre com o token');
  await open(local, { 'user-agent': 'WhatsApp/2.24' });
  const views = (await admin.req(`/presentations/${pid}`)).data.links[0].views;
  ok(views === 1, 'conta aberturas, sem contar o robô do WhatsApp', views);

  step('Apresentações: versões, revogar e arquivar');
  ok((await admin.post(`/presentations/${pid}/files`, form({}, { client: [html('V2'), 'text/html'] }))).status === 200 && (await open(local)).text.includes('<h1>V2</h1>'), 'nova versão entra no mesmo link');
  const det = (await admin.req(`/presentations/${pid}`)).data;
  ok(det.versions.length === 2 && det.versions[0].has_internal, 'guarda as versões anteriores e a completa');
  await admin.req(`/presentations/${pid}`, { method: 'PATCH', body: { current_version_id: det.versions[1].id } });
  ok((await open(local)).text.includes('<h1>V1</h1>'), 'volta para uma versão anterior');
  const ver = async (who, tipo) => { const r = await fetch(`${BASE}/api/presentations/${pid}/ver?tipo=${tipo}`, { headers: { cookie: who.cookie } }); return { status: r.status, csp: r.headers.get('content-security-policy'), text: await r.text() }; };
  const inner = await ver(admin, 'interna');
  ok(inner.text.includes('Completa') && /sandbox/.test(inner.csp) && !/allow-same-origin/.test(inner.csp), 'equipe abre a versão completa, também isolada');
  ok((await ver(marcelo, 'interna')).status === 403 && (await ver(socia, 'interna')).status === 404, 'cliente e equipe sem acesso não abrem a versão completa');
  ok((await socia.req(`/presentations?client=${ca}`)).status === 404 && (await marcelo.req(`/presentations?client=${ca}`)).status === 403, 'isolamento entre contas');
  await admin.req(`/presentations/${pid}`, { method: 'PATCH', body: { archived: true } });
  ok((await open(local)).status === 404, 'arquivada: o link não abre');
  await admin.req(`/presentations/${pid}`, { method: 'PATCH', body: { archived: false } });
  ok((await open(local)).status === 200, 'reativada: volta a abrir');
  ok((await admin.post(`/presentation-links/${lk.id}/revoke`)).status === 200 && (await open(local)).status === 404, 'link desativado para na hora');
  const lk2 = (await admin.post(`/presentations/${pid}/links`)).data;
  ok((await open(lk2.url.replace(/^https?:\/\/[^/]+/, ORIGIN))).status === 200 && lk2.url !== lk.url, 'novo link funciona e é diferente');

  console.log(`\n${pass} ok, ${failCount} falha(s)`);
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
