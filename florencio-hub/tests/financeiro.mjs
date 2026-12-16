// Teste de ponta a ponta do Financeiro (rode com o servidor local ligado: npm run dev).
//   node florencio-hub/tests/financeiro.mjs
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
      method,
      headers: { 'x-fh': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = sc.match(/fh_sessao=([^;]*)/); if (m) this.cookie = m[1] ? `fh_sessao=${m[1]}` : ''; }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text() };
  }
}
async function invited(admin, body, password) {
  const r = await admin.req('/users', { method: 'POST', body });
  const token = new URL(r.data.link).searchParams.get('token');
  const c = new Client();
  await c.req('/auth/token', { method: 'POST', body: { token, password } });
  return c;
}
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

async function main() {
  const admin = new Client();
  step('Acesso');
  ok((await new Client().req('/fin')).status === 401, 'sem login: recusado');
  ok((await admin.req('/auth/login', { method: 'POST', body: ADMIN })).status === 200, 'administradora entra');
  const ca = (await admin.req('/clients', { method: 'POST', body: { name: `Fin A ${RUN}` } })).data.id;
  const cb = (await admin.req('/clients', { method: 'POST', body: { name: `Fin B ${RUN}` } })).data.id;
  const userA = await invited(admin, { email: `fin-a-${RUN}@teste.local`, name: 'Cliente A', role: 'cliente', client_id: ca }, 'senha-cliente-teste-1');
  const userB = await invited(admin, { email: `fin-b-${RUN}@teste.local`, name: 'Cliente B', role: 'cliente', client_id: cb }, 'senha-cliente-teste-1');
  const equipe = await invited(admin, { email: `fin-eq-${RUN}@teste.local`, name: 'Equipe', role: 'equipe' }, 'senha-equipe-teste-1');
  ok((await equipe.req('/fin')).status === 403, 'equipe não vê o financeiro');
  ok((await equipe.req('/fin/fixos', { method: 'POST', body: { kind: 'despesa', description: 'x', amount_cents: 100, due_day: 1, start_month: '2026-12' } })).status === 403, 'equipe não lança');
  ok((await userA.req('/fin')).status === 403, 'cliente não vê o painel');
  ok((await equipe.req('/fin/minhas')).status === 403, 'equipe não usa a rota de faturas do cliente');
  const me0 = (await userA.req('/auth/me')).data;
  ok(me0.client && me0.client.faturas === false, 'cliente sem cobranças: sem "Faturas" no menu', me0.client);

  step('Mensalidade');
  const base = (await admin.req('/fin')).data;
  const cur = base.atual;
  ok(/^\d{4}-\d{2}$/.test(cur) && base.meses.length === 9, 'painel do mês com 9 meses no gráfico', { cur, n: base.meses.length });
  ok((await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'receita', description: 'Mensalidade', amount_cents: 150000, due_day: 10, start_month: cur } })).status === 400, 'mensalidade sem cliente é recusada');
  ok((await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'receita', client_id: ca, description: 'Mensalidade', amount_cents: -5, due_day: 10, start_month: cur } })).status === 400, 'valor negativo é recusado');
  const fa = await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'receita', client_id: ca, description: 'Mensalidade', amount_cents: 150000, due_day: 31, start_month: addMonths(cur, -1) } });
  ok(fa.status === 200, 'mensalidade criada', fa.data);
  const fb = (await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'receita', client_id: cb, description: 'Mensalidade', amount_cents: 90000, due_day: 5, start_month: cur } })).data.id;
  let d = (await admin.req('/fin')).data;
  const mineA = d.lancamentos.filter((e) => e.recurring_id === fa.data.id);
  ok(mineA.length === 1 && mineA[0].amount_cents === 150000 && mineA[0].client_id === ca, 'cobrança do mês gerada sozinha', mineA);
  const lastMonth = (await admin.req(`/fin?mes=${addMonths(cur, -1)}`)).data;
  const prevA = lastMonth.lancamentos.find((e) => e.recurring_id === fa.data.id);
  ok(prevA && prevA.status === 'atrasado', 'mês passado sem pagamento aparece atrasado', prevA);
  ok(d.atrasados.some((e) => e.id === prevA?.id), 'atrasado aparece na visão geral');
  // Dia 31 em mês curto: vence no último dia
  const feb = (await admin.req(`/fin?mes=2027-02`)).data.lancamentos.find((e) => e.recurring_id === fa.data.id);
  ok(feb && feb.due_date === '2027-02-28', 'dia 31 em fevereiro vence no dia 28', feb);
  const again = (await admin.req('/fin')).data.lancamentos.filter((e) => e.recurring_id === fa.data.id);
  ok(again.length === 1, 'abrir de novo não duplica a cobrança');

  step('Pagamento');
  const eA = mineA[0];
  ok((await admin.req(`/fin/lancamentos/${eA.id}/pagar`, { method: 'POST', body: { paid_at: '2099-01-01' } })).status === 400, 'pagamento no futuro é recusado');
  ok((await admin.req(`/fin/lancamentos/${eA.id}/pagar`, { method: 'POST', body: { paid_cents: 145000, method: 'pix' } })).status === 200, 'marca como pago com desconto');
  ok((await admin.req(`/fin/lancamentos/${eA.id}/pagar`, { method: 'POST', body: {} })).status === 409, 'não paga duas vezes');
  ok((await admin.req(`/fin/lancamentos/${eA.id}`, { method: 'PUT', body: { amount_cents: 1 } })).status === 409, 'pago não muda de valor');
  ok((await admin.req(`/fin/lancamentos/${eA.id}/cancelar`, { method: 'POST', body: {} })).status === 409, 'pago não pode ser cancelado');
  d = (await admin.req('/fin')).data;
  const paid = d.lancamentos.find((e) => e.id === eA.id);
  ok(paid.status === 'pago' && paid.paid_cents === 145000, 'aparece pago com o valor recebido', paid);
  const mcur = d.meses.find((m) => m.mes === cur);
  ok(mcur.entrada >= 145000, 'entrada do mês no gráfico', mcur);
  ok((await admin.req(`/fin/lancamentos/${eA.id}/desfazer`, { method: 'POST', body: {} })).status === 200, 'desfaz pagamento');
  ok((await admin.req(`/fin/lancamentos/${eA.id}/pagar`, { method: 'POST', body: {} })).status === 200, 'paga de novo (valor cheio)');
  const hist = (await admin.req(`/fin/historico/${eA.id}`)).data.eventos;
  ok(hist.length === 3 && hist.every((h) => h.user_name), 'histórico registra quem fez cada passo', hist.map((h) => h.action));

  step('Faturas do cliente');
  const me1 = (await userA.req('/auth/me')).data;
  ok(me1.client.faturas === true, 'cliente com cobranças: "Faturas" no menu');
  await admin.req('/fin/pix', { method: 'PUT', body: { pix_key: 'pix@teste.local', pix_name: 'Agência Teste', note: 'Mande o comprovante.' } });
  const fatA = (await userA.req('/fin/minhas')).data;
  ok(fatA.faturas.length >= 2 && fatA.faturas.every((f) => f.amount_cents === 150000), 'cliente A vê só as próprias faturas', fatA.faturas);
  ok(fatA.pix.pix_key === 'pix@teste.local', 'cliente vê a chave Pix');
  ok(!JSON.stringify(fatA).includes('90000') && !JSON.stringify(fatA).includes('despesa'), 'nada de outro cliente nem despesas');
  const fatB = (await userB.req('/fin/minhas')).data;
  ok(fatB.faturas.every((f) => f.amount_cents === 90000), 'cliente B vê só as dele');
  ok(!fatA.faturas.some((f) => f.due_date > addMonths(cur, 2) + '-31'), 'cliente não vê cobranças de meses distantes');
  ok((await new Client().req('/agencia')).data.agencia && !JSON.stringify((await new Client().req('/agencia')).data).includes('pix@teste'), 'chave Pix não aparece nos dados públicos');

  step('Alterar e encerrar mensalidade');
  ok((await admin.req(`/fin/fixos/${fb}`, { method: 'PUT', body: { amount_cents: 95000, due_day: 7 } })).status === 200, 'reajuste da mensalidade');
  const nextB = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.find((e) => e.recurring_id === fb);
  ok(nextB && nextB.amount_cents === 95000 && nextB.due_date.endsWith('-07'), 'próximas cobranças seguem o novo valor e dia', nextB);
  ok((await admin.req(`/fin/fixos/${fb}`, { method: 'PUT', body: { end_month: cur } })).status === 200, 'encerra a mensalidade');
  const after = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.find((e) => e.recurring_id === fb);
  ok(after && after.status === 'cancelado', 'mês seguinte sai das contas', after);
  ok((await admin.req(`/fin/fixos/${fb}`, { method: 'PUT', body: { end_month: null } })).status === 200, 'reabre (sem término)');
  const back = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.find((e) => e.recurring_id === fb);
  ok(back && back.status !== 'cancelado', 'cobrança volta ao reabrir', back);
  ok((await admin.req(`/fin/fixos/${fb}`, { method: 'PUT', body: { end_month: addMonths(cur, -3) } })).status === 400, 'término antes do início é recusado');

  step('Apps e ferramentas');
  const canva = await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'despesa', description: `Canva ${RUN}`, category: 'Apps e ferramentas', amount_cents: 4990, due_day: 15, start_month: cur, note: 'cartão' } });
  ok(canva.status === 200, 'app mensal cadastrado');
  const anual = await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'despesa', description: `Adobe anual ${RUN}`, category: 'Apps e ferramentas', amount_cents: 120000, due_day: 3, interval_months: 12, start_month: cur } });
  ok(anual.status === 200, 'app anual cadastrado');
  ok((await admin.req('/fin/fixos', { method: 'POST', body: { kind: 'despesa', description: 'x', amount_cents: 100, due_day: 3, interval_months: 5, start_month: cur } })).status === 400, 'periodicidade inválida é recusada');
  const m0 = (await admin.req(`/fin?mes=${cur}`)).data.lancamentos.filter((e) => [canva.data.id, anual.data.id].includes(e.recurring_id));
  const m1 = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.filter((e) => [canva.data.id, anual.data.id].includes(e.recurring_id));
  ok(m0.length === 2, 'no mês de início entram os dois', m0.map((e) => e.description));
  ok(m1.length === 1 && m1[0].recurring_id === canva.data.id, 'no mês seguinte só o mensal (o anual não)', m1.map((e) => e.description));
  const y1 = (await admin.req(`/fin?mes=${addMonths(cur, 12)}`)).data.lancamentos.filter((e) => e.recurring_id === anual.data.id);
  ok(y1.length === 1, 'o anual volta 12 meses depois');
  ok((await admin.req(`/fin/fixos/${canva.data.id}`, { method: 'PUT', body: { interval_months: 3 } })).status === 200, 'muda de mensal para trimestral');
  const q1 = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.find((e) => e.recurring_id === canva.data.id);
  const q3 = (await admin.req(`/fin?mes=${addMonths(cur, 3)}`)).data.lancamentos.find((e) => e.recurring_id === canva.data.id);
  ok(q1 && q1.status === 'cancelado' && q3 && q3.status !== 'cancelado', 'meses sem cobrança saem, o do trimestre fica', { q1: q1?.status, q3: q3?.status });
  ok((await admin.req(`/fin/fixos/${canva.data.id}`, { method: 'PUT', body: { amount_cents: 5990 } })).status === 200, 'reajuste sem mudar a periodicidade');
  const q1b = (await admin.req(`/fin?mes=${addMonths(cur, 1)}`)).data.lancamentos.find((e) => e.recurring_id === canva.data.id);
  ok(q1b && q1b.status === 'cancelado', 'reajuste não traz de volta mês sem cobrança', q1b);

  step('Despesa avulsa');
  const av = await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'despesa', description: `Freela ${RUN}`, category: 'Equipe e freelas', amount_cents: 30000, due_date: `${cur}-12`, pago: true } });
  ok(av.status === 200 && av.data.paid, 'despesa avulsa já paga');
  const dv = (await admin.req('/fin')).data.lancamentos.find((e) => e.id === av.data.id);
  ok(dv && dv.status === 'pago', 'aparece paga no mês');
  const av2 = (await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'despesa', description: `Errado ${RUN}`, amount_cents: 100, due_date: `${cur}-12` } })).data.id;
  ok((await admin.req(`/fin/lancamentos/${av2}/cancelar`, { method: 'POST', body: {} })).status === 200, 'cancela lançamento errado');
  ok((await admin.req(`/fin/lancamentos/${av2}/pagar`, { method: 'POST', body: {} })).status === 409, 'cancelado não pode ser pago');
  ok((await admin.req(`/fin/lancamentos/${av2}/reativar`, { method: 'POST', body: {} })).status === 200, 'reativa');
  ok((await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'despesa', description: 'x', amount_cents: 100, due_date: '12/12/2026' } })).status === 400, 'data inválida é recusada');
  ok((await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'receita', client_id: 'nao-existe', description: 'x', amount_cents: 100, due_date: `${cur}-12` } })).status === 400, 'cliente inexistente é recusado');

  console.log(`\n${pass} ok, ${failCount} com problema`);
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
