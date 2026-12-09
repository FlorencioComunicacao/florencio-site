// Teste da agenda compartilhada (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/agenda.mjs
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

async function clientUser(admin, clientId, label) {
  const r = await admin.req('/users', { method: 'POST', body: { email: `${label}-${RUN}@teste.local`, name: `Cliente ${label}`, role: 'cliente', client_id: clientId } });
  const c = new Client();
  await c.req('/auth/token', { method: 'POST', body: { token: new URL(r.data.link).searchParams.get('token'), password: 'senha-cliente-teste-1' } });
  return c;
}

async function main() {
  const admin = new Client();
  step('Preparação');
  ok((await admin.req('/auth/login', { method: 'POST', body: ADMIN })).status === 200, 'administradora entra');
  const ca = (await admin.req('/clients', { method: 'POST', body: { name: `Agenda A ${RUN}` } })).data.id;
  const cb = (await admin.req('/clients', { method: 'POST', body: { name: `Agenda B ${RUN}` } })).data.id;
  const ua = await clientUser(admin, ca, 'a');
  const ub = await clientUser(admin, cb, 'b');
  const today = sp(0), tomorrow = sp(1), in3 = sp(3);

  step('Tarefas da equipe e do cliente');
  const tEq = (await admin.req('/tasks', { method: 'POST', body: { title: 'Publicar projeto 3D', client_id: ca, due_date: today, visible_client: true } })).data.id;
  const tPriv = (await admin.req('/tasks', { method: 'POST', body: { title: 'Interna', client_id: ca, due_date: today, visible_client: false } })).data.id;
  const tCli = (await admin.req('/tasks', { method: 'POST', body: { title: 'Prospectar 5 corretores', client_id: ca, due_date: tomorrow, side: 'cliente', notes: 'Use a lista' } })).data.id;
  ok(tEq && tPriv && tCli, 'tarefas criadas');
  ok((await admin.req('/tasks', { method: 'POST', body: { title: 'x', due_date: today, side: 'cliente' } })).status === 400, 'tarefa do cliente exige cliente');
  const cal = (await admin.req(`/tasks?de=${today}&ate=${in3}&cliente=${ca}`)).data.tasks;
  ok(cal.length === 3 && cal.some((t) => t.side === 'cliente' && t.notes === 'Use a lista'), 'calendário da equipe mostra as 3 tarefas', cal);
  const hoje = (await admin.req(`/today?cliente=${ca}`)).data.buckets.hoje.map((x) => x.id);
  ok(hoje.includes(tEq) && !hoje.includes(tCli), '"Hoje" mostra só tarefas da equipe');
  ok((await admin.req('/tasks?de=2026-01-01&ate=2026-12-31')).status === 400, 'recusa período longo demais');

  step('Agenda do cliente');
  const content = (await admin.req('/contents', { method: 'POST', body: { client_id: ca, title: 'Reels planejamento', format: 'reel', publish_at: `${tomorrow}T18:00` } })).data;
  const ag = (await ua.req(`/client/agenda?de=${today}&ate=${in3}`)).data;
  ok(ag.tasks.some((t) => t.id === tEq && !t.can_check) && ag.tasks.some((t) => t.id === tCli && t.can_check), 'cliente vê a tarefa da Florêncio e a dele', ag.tasks);
  ok(!ag.tasks.some((t) => t.id === tPriv), 'tarefa interna não aparece');
  ok(ag.posts.some((p) => p.title === 'Reels planejamento' && p.time === '18:00' && p.label === 'Em produção'), 'post programado aparece com situação', ag.posts);
  ok(!(await ub.req(`/client/agenda?de=${today}&ate=${in3}`)).data.tasks.length, 'outro cliente não vê nada');
  ok((await admin.req(`/client/agenda?de=${today}&ate=${in3}`)).status === 403, 'rota é só do cliente');

  step('Cliente marca as tarefas dele');
  ok((await ua.req(`/client/tasks/${tEq}`, { method: 'PATCH', body: { status: 'feita' } })).status === 403, 'não marca tarefa da Florêncio');
  ok((await ub.req(`/client/tasks/${tCli}`, { method: 'PATCH', body: { status: 'feita' } })).status === 404, 'outro cliente não marca');
  ok((await ua.req(`/client/tasks/${tCli}`, { method: 'PATCH', body: { status: 'feita' } })).status === 200, 'marca a dele como feita');
  const after = (await admin.req(`/tasks?de=${today}&ate=${in3}&cliente=${ca}`)).data.tasks.find((t) => t.id === tCli);
  ok(after.status === 'feita' && after.done_by_name === 'Cliente a', 'equipe vê quem concluiu', after);
  ok((await ua.req(`/client/tasks/${tCli}`, { method: 'PATCH', body: { status: 'aberta' } })).status === 200, 'desmarca');

  step('Rotina do cliente com período');
  const r = await admin.req(`/clients/${ca}/routines`, { method: 'POST', body: { title: 'Prospecção (1 hora)', weekdays: [0, 1, 2, 3, 4, 5, 6], side: 'cliente', start_date: today, end_date: tomorrow, time: '09:00' } });
  ok(r.status === 200, 'rotina criada', r.data);
  const rt = (await ua.req(`/client/agenda?de=${today}&ate=${in3}`)).data.tasks.filter((t) => t.title === 'Prospecção (1 hora)');
  ok(rt.length === 2 && rt.every((t) => t.can_check && t.time === '09:00'), 'gera só dentro do período, como tarefa do cliente', rt);
  ok((await admin.req(`/clients/${ca}/routines`, { method: 'POST', body: { title: 'x', weekdays: [1], start_date: tomorrow, end_date: today } })).status === 400, 'recusa fim antes do início');

  step('Editar e excluir');
  ok((await admin.req(`/tasks/${tPriv}`, { method: 'PATCH', body: { visible_client: true, notes: 'agora visível' } })).status === 200, 'torna visível');
  ok((await ua.req(`/client/agenda?de=${today}&ate=${in3}`)).data.tasks.some((t) => t.id === tPriv), 'cliente passa a ver');
  ok((await admin.req(`/tasks/${tPriv}`, { method: 'DELETE' })).status === 200, 'exclui tarefa avulsa');
  const occ = (await admin.req(`/tasks?de=${today}&ate=${in3}&cliente=${ca}`)).data.tasks.find((t) => t.routine);
  ok((await admin.req(`/tasks/${occ.id}`, { method: 'DELETE' })).status === 400, 'ocorrência de rotina não é excluída (pular)');
  ok((await ua.req(`/tasks/${tCli}`, { method: 'PATCH', body: { title: 'hack' } })).status === 403, 'cliente não usa a rota da equipe');
  void content;

  console.log(`\n${pass} ok, ${failCount} com falha`);
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
