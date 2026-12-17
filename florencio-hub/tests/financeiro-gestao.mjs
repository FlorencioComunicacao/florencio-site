// Teste de ponta a ponta da gestão financeira (primeira entrega). Rode com o servidor local ligado.
//   node florencio-hub/tests/financeiro-gestao.mjs
import { readFileSync } from 'node:fs';
const ORIGIN = process.env.HUB_URL || 'http://127.0.0.1:8787';
const BASE = ORIGIN + '/florencio-hub';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(ORIGIN)) { console.error('Rode só no servidor local.'); process.exit(1); }
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@teste.local', password: process.env.ADMIN_PASSWORD || 'senha-admin-teste-1' };
const RUN = Date.now().toString(36);
let n = 0;
const chave = () => `t-${RUN}-${++n}-${Math.random().toString(36).slice(2, 8)}`;

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : ''); } };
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
const addMonths = (ym, k) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + m - 1 + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

async function main() {
  const admin = new Client();
  step('Acesso');
  ok((await new Client().req('/fin/hoje')).status === 401, 'sem login: recusado');
  ok((await admin.req('/auth/login', { method: 'POST', body: ADMIN })).status === 200, 'administradora entra');
  const cc = (await admin.req('/clients', { method: 'POST', body: { name: `Gestao C ${RUN}` } })).data.id;
  const equipe = await invited(admin, { email: `gest-eq-${RUN}@teste.local`, name: 'Equipe', role: 'equipe' }, 'senha-equipe-teste-1');
  const cliente = await invited(admin, { email: `gest-cl-${RUN}@teste.local`, name: 'Cliente', role: 'cliente', client_id: cc }, 'senha-cliente-teste-1');
  for (const [who, c] of [['equipe', equipe], ['cliente', cliente]]) {
    const st = await Promise.all(['/fin/hoje', '/fin/contas', '/fin/semanas', '/fin/resultado', '/fin/jornada', '/fin/config', '/fin/titulos', '/fin/contas/acc-transito/extrato'].map((p) => c.req(p)));
    ok(st.every((r) => r.status === 403), `${who} não abre nenhuma tela de gestão por URL direta`, st.map((r) => r.status));
    const w = await Promise.all([
      c.req('/fin/transferencias', { method: 'POST', body: { chave: chave() } }), c.req('/fin/receber', { method: 'POST', body: { chave: chave() } }),
      c.req('/fin/despesa-paga', { method: 'POST', body: { chave: chave() } }), c.req('/fin/jornada/importar', { method: 'POST', body: { csv: 'x' } }),
      c.req('/fin/contas', { method: 'POST', body: { name: 'x' } }), c.req('/fin/conciliar', { method: 'POST', body: {} }),
    ]);
    ok(w.every((r) => r.status === 403), `${who} não lança nada`, w.map((r) => r.status));
  }

  step('Contas e saldo de abertura');
  const base = (await admin.req('/fin')).data;
  const cur = base.atual, today = base.today;
  const ka = chave();
  const A = (await admin.req('/fin/contas', { method: 'POST', body: { name: `Banco A ${RUN}`, opening_date: today, opening_cents: 500000, chave: ka } })).data.id;
  ok(!!A, 'conta A com saldo de abertura de R$ 5.000');
  ok((await admin.req('/fin/contas', { method: 'POST', body: { name: `Banco A ${RUN}`, opening_date: today, opening_cents: 500000, chave: ka } })).data.repetido === true, 'clique repetido não cria outra conta');
  const B = (await admin.req('/fin/contas', { method: 'POST', body: { name: `Banco B ${RUN}`, opening_date: today, opening_cents: 0, chave: chave() } })).data.id;
  ok((await admin.req('/fin/contas', { method: 'POST', body: { name: 'Futura', opening_date: '2999-01-01', opening_cents: 0, chave: chave() } })).status === 400, 'saldo de abertura no futuro é recusado');
  const saldo = async (id) => (await admin.req(`/fin/contas/${id}/extrato`)).data.saldo;
  ok(await saldo(A) === 500000, 'extrato de A começa em R$ 5.000');

  step('Título de R$ 1.000 entregue, Pix parcial de R$ 600');
  const t1 = (await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'receita', client_id: cc, description: 'Serviço entregue', amount_cents: 100000, due_date: today, competence: cur } })).data.id;
  const k1 = chave();
  const r1 = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: k1, allocs: [{ entry_id: t1, amount_cents: 60000 }] } });
  ok(r1.status === 200 && !r1.data.repetido, 'recebimento parcial registrado', r1.data);
  const r1b = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: k1, allocs: [{ entry_id: t1, amount_cents: 60000 }] } });
  ok(r1b.data.repetido === true, 'o mesmo Pix enviado de novo (clique duplo) não entra duas vezes');
  const tit = async (id, kind = 'receita') => (await admin.req(`/fin/titulos?kind=${kind}`)).data.titulos.find((t) => t.id === id);
  ok((await tit(t1))?.aberto_cents === 40000, 'ficam R$ 400 em aberto');
  const l1 = (await admin.req(`/fin?mes=${cur}`)).data.lancamentos.find((e) => e.id === t1);
  ok(l1.parcial === true && l1.paid_cents === 60000 && !l1.paid_at, 'aparece como parcial (R$ 600 de R$ 1.000)', l1);
  ok((await admin.req(`/fin/lancamentos/${t1}/cancelar`, { method: 'POST', body: {} })).status === 409, 'título com pagamento parcial não pode ser cancelado');
  ok((await admin.req(`/fin/lancamentos/${t1}`, { method: 'PUT', body: { amount_cents: 90000 } })).status === 409, 'nem ter o valor mudado');
  const over = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), allocs: [{ entry_id: t1, amount_cents: 50000 }] } });
  ok(over.status === 400, 'baixar mais do que está em aberto é recusado');
  ok(await saldo(A) === 560000, '... e não deixa efeito parcial no banco');
  ok((await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: '2999-01-01', chave: chave(), allocs: [{ entry_id: t1, amount_cents: 100 }] } })).status === 400, 'recebimento com data futura é recusado');
  ok((await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: addMonths(cur, -2) + '-01', chave: chave(), allocs: [{ entry_id: t1, amount_cents: 100 }] } })).status === 400, 'movimento antes do saldo de abertura é recusado');

  step('Despesa paga de R$ 250 e transferência de R$ 500');
  const desp = (await admin.req('/fin/contas')).data.plano.find((a) => a.name === 'Freelas por entrega');
  const kd = chave();
  const d1 = await admin.req('/fin/despesa-paga', { method: 'POST', body: { chave: kd, description: 'Freela', account_id: desp.id, bank_id: A, date: today, amount_cents: 25000, client_id: cc } });
  ok(d1.status === 200 && d1.data.entry_id, 'despesa paga em um passo', d1.data);
  ok((await admin.req('/fin/despesa-paga', { method: 'POST', body: { chave: kd, description: 'Freela', account_id: desp.id, bank_id: A, date: today, amount_cents: 25000, client_id: cc } })).data.repetido === true, 'clique repetido não duplica a despesa');
  const kt = chave();
  const tr = await admin.req('/fin/transferencias', { method: 'POST', body: { chave: kt, from: A, to: B, date: today, amount_cents: 50000 } });
  ok(tr.status === 200, 'transferência entre contas próprias');
  ok((await admin.req('/fin/transferencias', { method: 'POST', body: { chave: kt, from: A, to: B, date: today, amount_cents: 50000 } })).data.repetido === true, 'transferência repetida não entra de novo');
  const sa = await saldo(A), sb = await saldo(B);
  ok(sa + sb === 535000, 'caixa total R$ 5.350 (5.000 + 600 − 250; transferência não muda o total)', { sa, sb });
  ok(sb === 50000, 'conta B recebeu R$ 500');
  const res = (await admin.req(`/fin/resultado?mes=${cur}&cliente=${cc}`)).data;
  ok(res.bruta === 100000 && res.resultado === 75000, 'resultado do cliente: R$ 1.000 de receita − R$ 250 = R$ 750', { bruta: res.bruta, resultado: res.resultado });
  ok(res.recebido_cliente === 60000, 'caixa do cliente no mês: R$ 600 recebidos');

  step('Conciliação manual');
  const ex = (await admin.req(`/fin/contas/${A}/extrato`)).data;
  const mov = ex.movimentos.find((x) => x.kind === 'liquidacao' && x.amount_cents === 60000);
  ok(mov && !mov.conciliado, 'recebimento aparece no extrato sem conferência');
  const bref = 'E2E' + RUN;
  ok((await admin.req('/fin/conciliar', { method: 'POST', body: { journal_id: mov.journal_id, account_id: A, bank_ref: bref } })).status === 200, 'conferido com o extrato do banco');
  ok((await admin.req('/fin/conciliar', { method: 'POST', body: { journal_id: mov.journal_id, account_id: A, bank_ref: bref } })).data.repetido === true, 'conferir de novo não muda nada');
  ok(await saldo(A) === sa, 'conciliar não altera o saldo');
  const contas = (await admin.req('/fin/contas')).data.contas;
  const ca = contas.find((c) => c.id === A);
  ok(ca.conciliado === 560000 && ca.pendentes === 2, 'saldo conferido R$ 5.600; 2 movimentos aguardando conferência', { conciliado: ca.conciliado, pendentes: ca.pendentes });
  await admin.req(`/fin/contas/${A}/saldo-banco`, { method: 'POST', body: { date: today, balance_cents: sa } });
  const conf = (await admin.req(`/fin/contas/${A}/extrato`)).data.conferencias[0];
  ok(conf && conf.diferenca === 0, 'saldo informado pelo banco bate com o Hub', conf);

  step('Dois Pix no mesmo valor e dia, depois desfazer');
  const pa = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), allocs: [{ entry_id: t1, amount_cents: 20000 }] } });
  const pb = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), allocs: [{ entry_id: t1, amount_cents: 20000 }] } });
  ok(pa.status === 200 && pb.status === 200 && pa.data.id !== pb.data.id, 'dois pagamentos iguais no mesmo dia são dois pagamentos');
  const l2 = (await admin.req(`/fin?mes=${cur}`)).data.lancamentos.find((e) => e.id === t1);
  ok(l2.status === 'pago' && l2.paid_cents === 100000, 'título quitado com 600 + 200 + 200');
  const und = await admin.req(`/fin/lancamentos/${t1}/desfazer`, { method: 'POST', body: {} });
  ok(und.status === 200, 'desfazer pagamento');
  ok((await tit(t1))?.aberto_cents === 100000 && await saldo(A) === sa - 60000, 'volta a R$ 1.000 em aberto e o banco volta junto (por estorno)');
  const ex2 = (await admin.req(`/fin/contas/${A}/extrato`)).data;
  ok(ex2.movimentos.filter((x) => x.kind === 'estorno').length === 3 && ex2.movimentos.filter((x) => x.estornado_por).length === 3, 'o histórico guarda os 3 recebimentos e os 3 estornos');

  step('Competência x caixa');
  const cd = (await admin.req('/clients', { method: 'POST', body: { name: `Gestao D ${RUN}` } })).data.id;
  const prev = addMonths(cur, -1);
  const t2 = (await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'receita', client_id: cd, description: 'Serviço do mês passado', amount_cents: 320000, due_date: prev + '-28', competence: prev } })).data.id;
  await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), allocs: [{ entry_id: t2, amount_cents: 320000 }] } });
  const rPrev = (await admin.req(`/fin/resultado?mes=${prev}&cliente=${cd}`)).data, rCur = (await admin.req(`/fin/resultado?mes=${cur}&cliente=${cd}`)).data;
  ok(rPrev.bruta === 320000 && rCur.bruta === 0, 'serviço do mês passado entra no resultado do mês passado', { prev: rPrev.bruta, cur: rCur.bruta });
  ok(rCur.recebido_cliente === 320000 && rPrev.recebido_cliente === 0, '... e no caixa deste mês');

  step('Taxa da plataforma e sinal de projeto');
  const ce = (await admin.req('/clients', { method: 'POST', body: { name: `Gestao E ${RUN}` } })).data.id;
  const t3 = (await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'receita', client_id: ce, description: 'Venda pela plataforma', amount_cents: 100000, due_date: today, competence: cur } })).data.id;
  const antes = await saldo(A);
  const pf = await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), cash_cents: 97000, fee_cents: 3000, allocs: [{ entry_id: t3, amount_cents: 100000 }] } });
  ok(pf.status === 200, 'R$ 970 depositados com taxa de R$ 30', pf.data);
  const l3 = (await admin.req(`/fin?mes=${cur}`)).data.lancamentos.find((e) => e.id === t3);
  ok(l3.status === 'pago' && await saldo(A) === antes + 97000, 'título quitado e banco + R$ 970');
  const r3 = (await admin.req(`/fin/resultado?mes=${cur}&cliente=${ce}`)).data;
  ok(r3.bruta === 100000, 'receita de R$ 1.000 (a taxa é custo, não reduz a venda)');
  const next = addMonths(cur, 1);
  const site = (await admin.req('/fin/lancamentos', { method: 'POST', body: { kind: 'receita', client_id: ce, description: 'Site', amount_cents: 400000, due_date: next + '-10', competence: next } })).data.id;
  await admin.req('/fin/receber', { method: 'POST', body: { account_id: A, date: today, chave: chave(), allocs: [{ entry_id: site, amount_cents: 200000 }] } });
  ok((await tit(site))?.aberto_cents === 200000, 'sinal de R$ 2.000: ficam R$ 2.000 a cobrar');
  const sem = (await admin.req('/fin/semanas')).data;
  const fl = sem.fluxos.filter((f) => f.entry_id === site);
  ok(fl.length === 1 && fl[0].amount_cents === 200000, 'a previsão cobra só o saldo do site, não o sinal de novo', fl);
  ok((await admin.req(`/fin/resultado?mes=${cur}&cliente=${ce}`)).data.bruta === 100000, 'o sinal não vira receita antes da entrega');

  step('Transferência com tarifa e estorno');
  const tot0 = await saldo(A) + await saldo(B);
  const t4 = await admin.req('/fin/transferencias', { method: 'POST', body: { chave: chave(), from: A, to: B, date: today, amount_cents: 50000, fee_cents: 400 } });
  ok(await saldo(A) + await saldo(B) === tot0 - 400, 'transferência de R$ 500 com tarifa de R$ 4: o total cai só R$ 4');
  ok((await admin.req(`/fin/estornar/${t4.data.id}`, { method: 'POST', body: {} })).status === 200, 'transferência desfeita por estorno');
  ok(await saldo(A) + await saldo(B) === tot0, 'saldos voltam');
  ok((await admin.req(`/fin/estornar/${t4.data.id}`, { method: 'POST', body: {} })).data.repetido === true, 'estornar de novo não faz nada');
  ok((await admin.req(`/fin/estornar/${pf.data.journal_id}`, { method: 'POST', body: {} })).status === 409, 'recebimento se desfaz pela cobrança, não pelo extrato');

  step('Previsão de 13 semanas e Hoje');
  const cnt = (await admin.req('/fin/titulos')).data.titulos.length;
  const s1 = (await admin.req('/fin/semanas?atraso=30&sem_maior=1&atrasados=1')).data;
  ok(s1.semanas.length === 13 && s1.cenario.atraso_maior === 30 && s1.cenario.sem_maior, '13 semanas com cenário de estresse');
  ok((await admin.req('/fin/titulos')).data.titulos.length === cnt, 'simular não cria cobrança nem pagamento');
  ok(s1.semanas.every((w, i) => i === 0 || w.abertura === s1.semanas[i - 1].fechamento), 'cada semana abre com o fechamento da anterior');
  const hoje = (await admin.req('/fin/hoje')).data;
  ok(hoje.caixa && hoje.risco && hoje.mes && hoje.meta && Array.isArray(hoje.alertas) && hoje.alertas.length <= 3, 'Hoje responde às cinco perguntas, com no máximo 3 alertas', Object.keys(hoje));
  ok(hoje.parcial ? hoje.caixa.limite === null : typeof hoje.caixa.limite === 'number', 'com dados incompletos, o limite de gasto fica suspenso', { parcial: hoje.parcial, faltas: hoje.faltas });

  step('Jornada');
  const rows = ['competencia;clientes_agencia;altas_liquidas_agencia;agencia_centavos;projetos_centavos;hub_contas_pagas;hub_centavos;total_centavos;trimestre;cenario'];
  for (let i = 0; i < 60; i++) { const ym = addMonths('2027-01', i); rows.push(`${ym};${5 + i};1;${(100000 + i * 1000)};${i * 100};0;0;${100000 + i * 1100};T;Teste`); }
  const pv = (await admin.req('/fin/jornada/importar', { method: 'POST', body: { csv: rows.join('\n') } })).data;
  ok(pv.previa && pv.meses === 60 && !pv.erros.length, 'prévia da meta: 60 meses, sem erros', pv.erros);
  const bad = (await admin.req('/fin/jornada/importar', { method: 'POST', body: { csv: rows.join('\n').replace(';100000;0;0;0;100000;', ';100000;0;0;0;100001;'), confirmar: true } })).data;
  ok(bad.previa && bad.erros.length > 0, 'meta com conta que não fecha não é gravada');
  const imp = (await admin.req('/fin/jornada/importar', { method: 'POST', body: { csv: rows.join('\n'), confirmar: true, nome: `Teste ${RUN}` } })).data;
  ok(!!imp.id, `meta gravada como ${imp.kind}`);
  const vs = (await admin.req('/fin/jornada')).data.versoes;
  const orig = vs.find((v) => v.kind === 'original');
  ok(orig && orig.frozen === 1, 'existe uma versão original congelada');
  ok((await admin.req(`/fin/jornada/${orig.id}/2027-06`, { method: 'PUT', body: { agencia_cents: 1 } })).status === 409, 'a original não pode ser editada');
  const rev = (await admin.req(`/fin/jornada/${orig.id}/revisar`, { method: 'POST', body: {} })).data.id;
  const ed = await admin.req(`/fin/jornada/${rev}/2027-06`, { method: 'PUT', body: { agencia_cents: 777700, projetos_cents: 0, hub_cents: 0 } });
  ok(ed.status === 200 && ed.data.total_cents === 777700, 'a revisão pode ser ajustada');
  const jr = (await admin.req(`/fin/jornada?versao=${rev}`)).data;
  const jun = jr.meses.find((x) => x.mes === '2027-06');
  ok(jun.meta === 777700 && jun.meta_original !== 777700 && jun.meta_original !== null, 'a original fica preservada ao lado da revisão', jun);
  ok(jr.meses.length === 60 && jr.meses.some((x) => x.realizado === null), '60 meses; meses sem dados aparecem como desconhecidos');

  step('Carteira: importação com prévia');
  const nome = `Carteira ${RUN}`;
  const pr = (await admin.req('/fin/carteira/previa', { method: 'POST', body: { texto: `cliente;valor;dia;inicio;termino\n${nome};1.234,56;10;${cur};\nSem Data ${RUN};500;;;` } })).data;
  ok(pr.itens.length === 2 && pr.itens[0].valor_cents === 123456 && pr.itens[0].sugestao === 'criar' && !pr.itens[0].cliente, 'prévia: cliente novo, valor lido, sugestão criar', pr.itens[0]);
  ok(pr.itens[1].sugestao === 'ignorar' && pr.itens[1].faltando.includes('início'), 'sem início e vencimento: não cria cobrança');
  ok((await admin.req('/fin/carteira/importar', { method: 'POST', body: { itens: [{ ...pr.itens[1], acao: 'criar', criar_cliente: true, nome: pr.itens[1].nome }] } })).status === 400, 'forçar criação sem data é recusado');
  const ci = (await admin.req('/fin/carteira/importar', { method: 'POST', body: { itens: [{ acao: 'criar', criar_cliente: true, nome, valor_cents: 123456, dia: 10, inicio: cur }] } })).data;
  ok(ci.feitos.length === 1, 'mensalidade criada após confirmação');
  const pr2 = (await admin.req('/fin/carteira/previa', { method: 'POST', body: { texto: `${nome};1.234,56;10;${cur}` } })).data;
  ok(pr2.itens[0].cliente && pr2.itens[0].sugestao === 'manter', 'importar de novo: encontra o cliente e sugere manter (não duplica)', pr2.itens[0]);

  step('Instalação de outra agência');
  const mig = readFileSync(new URL('../migrations/0021_financeiro_gestao.sql', import.meta.url), 'utf8') + readFileSync(new URL('../js/views/fin-gestao.js', import.meta.url), 'utf8');
  ok(!/catanho|world conex|avance|rafaela|rosana|nubank/i.test(mig), 'migração e tela não trazem nomes nem dados da Florêncio');
  const livro = (await admin.req('/fin/contas')).data;
  ok(livro.plano.length > 20, 'plano de contas genérico disponível');

  console.log(`\n${pass} ok, ${failCount} com problema`);
  process.exit(failCount ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
