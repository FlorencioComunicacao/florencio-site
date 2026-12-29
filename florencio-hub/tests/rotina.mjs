// Teste da rotina diária dos colaboradores: plano do dia, acesso, configuração e a tela do dia. Não gasta IA.
//   node florencio-hub/tests/rotina.mjs   (a parte de acesso precisa do servidor local ligado)
import { DAYS, JOBS, WEEK, jobKey, orderFor, planFor } from '../server/rotina.js';
import { AGENTS } from '../server/colaboradores-def.js';
const BASE = (process.env.HUB_URL || 'http://127.0.0.1:8787') + '/florencio-hub/api';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(BASE)) { console.error('Rode só no servidor local.'); process.exit(1); }
const RUN = Date.now().toString(36);
let pass = 0, bad = 0;
const ok = (c, msg, extra) => { if (c) { pass++; console.log('  ✓', msg); } else { bad++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const step = (t) => console.log('\n▸ ' + t);

async function main() {
  step('Plano do dia');
  const C = [{ id: 'a', name: 'A', instagram: 1 }, { id: 'b', name: 'B', instagram: 0 }, { id: 'c', name: 'C', instagram: 1 }];
  const who = (date, o) => planFor(date, C, o).map((j) => `${j.agent}:${j.client?.id || '-'}`);
  const mon = who('2026-12-21');
  ok(mon.join() === 'espiao:-,analista:a,estrategista:b,analista:c,social:a,social:b,social:c', 'segunda: Espião abre, relatório para quem tem números, Social fecha', mon);
  const seen = new Set();
  for (let i = 0; i < 14; i++) planFor(`2026-12-${21 + i > 31 ? '31' : 21 + i}`, C).forEach((j) => seen.add(j.agent));
  ok(AGENTS.every((a) => seen.has(a.slug)), 'os 11 profissionais trabalham ao longo de duas semanas', [...seen]);
  ok(who('2026-12-22').join() !== who('2026-12-29').join(), 'os especialistas se revezam de uma semana para a outra');
  ok(who('2026-12-26').length === 4 && !planFor('2026-12-26', C, { weekend: false }).length, 'fim de semana mais leve, e pode ser desligado');
  ok(!who('2026-12-22', { paused: ['social', 'espiao'] }).some((x) => /social|espiao/.test(x)), 'profissional pausado não entra');
  const many = planFor('2026-12-21', Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, name: `X${i}`, instagram: 1 })));
  ok(many.length === 13 && new Set(many.map((j) => j.key)).size === 13, 'muitos clientes: o dia tem limite e nenhum trabalho repetido', many.length);
  ok(jobKey('2026-12-21', 'social', null) !== jobKey('2026-12-21', 'social', 'a'), 'cada trabalho tem a sua chave');
  ok(AGENTS.every((a) => JOBS[a.slug]?.nome && orderFor(a.slug).length > 200) && DAYS.length === 7 && Object.keys(WEEK).length === 7, 'todos têm uma tarefa de rotina escrita');

  step('Acesso e configuração');
  let cookie = '';
  const req = async (path, method = 'GET', body, ck = cookie) => {
    const r = await fetch(BASE + path, { method, headers: { 'x-fh': '1', 'content-type': 'application/json', ...(ck ? { cookie: ck } : {}) }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null), cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const login = await req('/auth/login', 'POST', { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' }).catch(() => ({}));
  if (login.status !== 200) { ok(false, 'servidor local desligado: não deu para testar o acesso'); return; }
  cookie = login.cookie;
  ok((await req('/equipe-dia', 'GET', undefined, '')).status === 401 && (await req('/equipe-dia/proximo', 'POST', {}, '')).status === 401, 'sem entrar, fechado');
  const u = await req('/users', 'POST', { email: `rot-${RUN}@teste.local`, name: 'Equipe Rotina', role: 'equipe' });
  const eq = (await req('/auth/token', 'POST', { token: new URL(u.data.link).searchParams.get('token'), password: 'senha-equipe-teste-1' }, '')).cookie;
  const codes = await Promise.all([req('/equipe-dia', 'GET', undefined, eq), req('/equipe-dia/proximo', 'POST', {}, eq), req('/equipe-dia/rotina', 'PUT', {}, eq)]);
  ok(codes.every((r) => r.status === 403), 'equipe comum não vê nem aciona', codes.map((r) => r.status));
  const before = (await req('/equipe-dia/rotina')).data;
  const client = (await req('/clients', 'POST', { name: `Rotina ${RUN}` })).data.id;
  const put = (o) => req('/equipe-dia/rotina', 'PUT', { active: true, hora: 5, fim_de_semana: true, clientes: [client], ...o });
  ok((await put({ hora: 3 })).status === 400 && (await put({ clientes: Array(7).fill(client) })).status === 400, 'horário e quantidade de clientes têm limite');
  ok((await put({ clientes: [client, 'nao-existe'] })).status === 200 && (await req('/equipe-dia/rotina')).data.clientes.join() === client, 'salva só clientes que existem');
  const day = (await req('/equipe-dia')).data;
  ok(day.items.some((x) => x.client_id === client && x.status === 'fila') && day.date === day.today, 'o dia mostra o que ainda vai ser feito', day.items);
  const past = (await req('/equipe-dia?data=2020-01-01')).data;
  ok(past.items.length === 0 && past.next, 'dia antigo sem trabalho fica vazio e dá para voltar');
  await req('/equipe-dia/rotina', 'PUT', { active: before.active, hora: before.hora, fim_de_semana: before.fim_de_semana, clientes: before.clientes || [] });
  await req(`/clients/${client}`, 'PATCH', { active: false });
}
main().then(() => { console.log(`\nResultado: ${pass} ok, ${bad} falha(s).`); process.exit(bad ? 1 : 0); }).catch((e) => { console.error('Erro no teste:', e); process.exit(1); });
