// Testes dos cálculos puros do financeiro com os exemplos numéricos da especificação (não precisa do servidor).
//   node florencio-hub/tests/fin-calc.mjs
import {
  splitCents, assertBalanced, settlementLines, forecast, carteira, carteiraSerie, precisaParaConcentracao,
  parsePlanCsv, planSummary, taxaComposta, conquistas, addMonths, addDays,
} from '../server/fin-calc.js';

let pass = 0, failCount = 0;
const ok = (cond, msg, extra) => { if (cond) { pass++; console.log('  ✓', msg); } else { failCount++; console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const step = (t) => console.log('\n▸ ' + t);
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
const ACC = { clientes: 'cli', fornecedores: 'forn', taxa: 'taxa', tarifa: 'tarifa', desconto: 'desc', juros_rec: 'jrec', juros_pagos: 'jpag' };
const bal = (lines, acc) => lines.filter((l) => l.account_id === acc).reduce((s, l) => s + l.amount_cents, 0);

step('Parcelas e equilíbrio');
ok(JSON.stringify(splitCents(10000, 3)) === '[3333,3333,3334]', 'R$ 100 em 3 = 33,33 + 33,33 + 33,34');
ok(splitCents(360000, 12).every((v) => v === 30000), 'monitor de R$ 3.600 em 12 parcelas de R$ 300');
ok(throws(() => assertBalanced([{ account_id: 'a', amount_cents: 100 }, { account_id: 'b', amount_cents: -99 }])), 'lançamento desequilibrado é recusado');
ok(throws(() => assertBalanced([{ account_id: 'a', amount_cents: 0 }, { account_id: 'b', amount_cents: 0 }])), 'linha zerada é recusada');
ok(assertBalanced([{ account_id: 'a', amount_cents: 1 }, { account_id: 'b', amount_cents: -1 }]), 'lançamento equilibrado passa');

step('Recebimento com taxa da plataforma (R$ 1.000, taxa R$ 30, caixa R$ 970)');
const plat = settlementLines({ kind: 'recebimento', bank: 'banco', cash: 97000, fee: 3000, allocs: [{ entry_id: 't', amount_cents: 100000 }], acc: ACC });
ok(bal(plat, 'banco') === 97000 && bal(plat, 'taxa') === 3000 && bal(plat, 'cli') === -100000, 'banco 970, taxa 30, título baixado em 1.000', plat);
ok(throws(() => settlementLines({ kind: 'recebimento', bank: 'banco', cash: 97000, fee: 2000, allocs: [{ entry_id: 't', amount_cents: 100000 }], acc: ACC })), 'valores que não fecham são recusados');
const parcial = settlementLines({ kind: 'recebimento', bank: 'banco', cash: 200000, allocs: [{ entry_id: 't', amount_cents: 200000 }], acc: ACC });
ok(bal(parcial, 'cli') === -200000, 'Pix parcial de R$ 2.000 sobre mensalidade de R$ 3.200 baixa só R$ 2.000');
const desconto = settlementLines({ kind: 'recebimento', bank: 'banco', cash: 145000, allocs: [{ entry_id: 't', amount_cents: 145000, discount_cents: 5000 }], acc: ACC });
ok(bal(desconto, 'cli') === -150000 && bal(desconto, 'desc') === 5000, 'quitar com desconto: título baixado inteiro e desconto separado');
const pag = settlementLines({ kind: 'pagamento', bank: 'banco', cash: 25400, fee: 400, allocs: [{ entry_id: 'd', amount_cents: 25000 }], acc: ACC });
ok(bal(pag, 'banco') === -25400 && bal(pag, 'forn') === 25000 && bal(pag, 'tarifa') === 400, 'pagamento com tarifa separada');

step('Caixa protegido sem dupla contagem (exemplo da especificação)');
const today = '2027-03-01';
const guia = addDays(today, 10);
const prot = [{ amount_cents: 300000 }, { amount_cents: 200000, until_date: guia }];
const f0 = forecast({ today, days: 30, opening: 2000000, flows: [], protections: prot, piso: 500000 });
ok(f0.folga_hoje === 1000000, 'R$ 20.000 − 3.000 de terceiros − 2.000 de provisão − piso 5.000 = folga R$ 10.000', f0.folga_hoje);
const f1 = forecast({ today, days: 30, opening: 2000000, flows: [{ date: guia, amount_cents: -200000, label: 'Guia' }], protections: prot, piso: 500000 });
ok(f1.dias.find((d) => d.date === guia).folga === 1000000, 'pagar a guia libera a provisão e mantém a folga em R$ 10.000');
const f2 = forecast({ today, days: 30, opening: 2000000, flows: [{ date: guia, amount_cents: -200000, label: 'Guia' }, { date: addDays(today, 15), amount_cents: -800000, label: 'Pagamentos' }], protections: prot, piso: 500000 });
ok(f2.limite === 200000, 'depois de R$ 8.000 em pagamentos, a folga mínima cai a R$ 2.000', f2.limite);
ok(400000 - f2.limite === 200000, 'compra de R$ 4.000 à vista passa o limite em R$ 2.000');
const f3 = forecast({ today, days: 14, opening: 100000, flows: [{ date: today, amount_cents: 500000, label: 'Entrada' }, { date: today, amount_cents: -300000, label: 'Saída' }], piso: 0 });
ok(f3.primeiro_risco === today && f3.deficit_maximo === 200000, 'no mesmo dia, a saída conta antes da entrada (risco aparece)', f3.menor);
ok(f3.semanas.length === 2 && f3.semanas[1].abertura === f3.semanas[0].fechamento, 'a abertura de uma semana é o fechamento da anterior');
const f13 = forecast({ today, opening: 0 });
ok(f13.semanas.length === 13, 'previsão de 91 dias = 13 semanas');

step('Carteira declarada (exemplo com cinco contratos fictícios)');
const recs = [
  { id: 'a', client_id: 'A', client_name: 'Cliente A', kind: 'receita', amount_cents: 320000, interval_months: 1, start_month: '2026-01', end_month: '2027-01' },
  { id: 'b', client_id: 'B', client_name: 'Cliente B', kind: 'receita', amount_cents: 60000, interval_months: 1, start_month: '2026-01', end_month: null },
  { id: 'c', client_id: 'C', client_name: 'Cliente C', kind: 'receita', amount_cents: 100000, interval_months: 1, start_month: '2026-01', end_month: null },
  { id: 'd', client_id: 'D', client_name: 'Cliente D', kind: 'receita', amount_cents: 78000, interval_months: 1, start_month: '2026-01', end_month: null },
  { id: 'e', client_id: 'E', client_name: 'Cliente E', kind: 'receita', amount_cents: 70000, interval_months: 1, start_month: '2026-01', end_month: null },
  { id: 'x', client_id: null, kind: 'despesa', amount_cents: 99999, interval_months: 1, start_month: '2026-01', end_month: null },
];
const jan = carteira(recs, '2027-01');
ok(jan.total === 628000 && jan.ticket === 125600, 'janeiro de 2027: carteira R$ 6.280, ticket médio R$ 1.256', jan);
ok((jan.concentracao * 100).toFixed(2) === '50.96', 'concentração do maior cliente 50,96%', jan.concentracao);
ok(carteira(recs, '2027-02').total === 308000, 'fevereiro sem renovação: R$ 3.080');
const sem = carteiraSerie(recs, '2027-01', '2027-12', { cur: '2027-01' }).reduce((s, x) => s + x.total, 0);
const com = carteiraSerie(recs, '2027-01', '2027-12', { renew: true, cur: '2027-01' }).reduce((s, x) => s + x.total, 0);
ok(sem === 4016000, 'ano estático sem renovação: R$ 40.160', sem);
ok(com === 7536000, 'renovando no mesmo valor: R$ 75.360', com);
ok(carteiraSerie(recs, '2027-01', '2027-12', { renew: true, cur: '2027-01' }).every((x) => x.total === 628000), 'cenário com renovação não soma nada à meta de expansão');
const naoRenova = recs.map((r) => (r.id === 'a' ? { ...r, renewal: 'nao_renova' } : r));
ok(carteira(naoRenova, '2027-02', { renew: true, cur: '2027-01' }).total === 308000, '"não renova" sai do cenário de renovação');
const need = precisaParaConcentracao(320000, 628000, 0.25);
ok(need.carteira === 1280000 && need.adicional === 652000, 'para a maior cair a 25%: carteira de R$ 12.800, mais R$ 6.520', need);
ok(320000 - 280000 === 40000, 'trocar R$ 3.200 por uma venda de R$ 2.800 deixa lacuna de R$ 400');

step('Jornada: 60 meses da especificação');
const CSV = `competencia;clientes_agencia;altas_liquidas_agencia;agencia_centavos;projetos_centavos;hub_contas_pagas;hub_centavos;total_centavos;trimestre;cenario
2027-01;5;0;628000;0;0;0;628000;2027-T1;Meta de expansão
2027-02;6;1;908000;150000;0;0;1058000;2027-T1;Meta de expansão
2027-03;7;1;1188000;212000;0;0;1400000;2027-T1;Meta de expansão
2027-04;8;1;1468000;232000;0;0;1700000;2027-T2;Meta de expansão
2027-05;9;1;1748000;252000;0;0;2000000;2027-T2;Meta de expansão
2027-06;10;1;2028000;272000;0;0;2300000;2027-T2;Meta de expansão
2027-07;11;1;2308000;292000;0;0;2600000;2027-T3;Meta de expansão
2027-08;12;1;2588000;312000;0;0;2900000;2027-T3;Meta de expansão
2027-09;14;2;3148000;352000;0;0;3500000;2027-T3;Meta de expansão
2027-10;15;1;3428000;372000;0;0;3800000;2027-T4;Meta de expansão
2027-11;17;2;3988000;412000;0;0;4400000;2027-T4;Meta de expansão
2027-12;19;2;4548000;452000;0;0;5000000;2027-T4;Meta de expansão
2028-01;20;1;5044000;539300;0;0;5583300;2028-T1;Meta de expansão
2028-02;21;1;5540000;626700;0;0;6166700;2028-T1;Meta de expansão
2028-03;22;1;6036000;714000;0;0;6750000;2028-T1;Meta de expansão
2028-04;23;1;6532000;801300;0;0;7333300;2028-T2;Meta de expansão
2028-05;24;1;7028000;888700;0;0;7916700;2028-T2;Meta de expansão
2028-06;24;0;7524000;976000;0;0;8500000;2028-T2;Meta de expansão
2028-07;25;1;8020000;1063300;0;0;9083300;2028-T3;Meta de expansão
2028-08;26;1;8516000;1150700;0;0;9666700;2028-T3;Meta de expansão
2028-09;27;1;9012000;1238000;0;0;10250000;2028-T3;Meta de expansão
2028-10;28;1;9508000;1325300;0;0;10833300;2028-T4;Meta de expansão
2028-11;29;1;10004000;1412700;0;0;11416700;2028-T4;Meta de expansão
2028-12;30;1;10500000;1500000;0;0;12000000;2028-T4;Meta de expansão
2029-01;32;2;11500000;1583300;4;200000;13283300;2029-T1;Meta de expansão
2029-02;33;1;12500000;1666700;8;400000;14566700;2029-T1;Meta de expansão
2029-03;35;2;13500000;1750000;12;600000;15850000;2029-T1;Meta de expansão
2029-04;37;2;14500000;1833300;17;850000;17183300;2029-T2;Meta de expansão
2029-05;38;1;15500000;1916700;21;1050000;18466700;2029-T2;Meta de expansão
2029-06;40;2;16500000;2000000;25;1250000;19750000;2029-T2;Meta de expansão
2029-07;42;2;17500000;2083300;29;1450000;21033300;2029-T3;Meta de expansão
2029-08;43;1;18500000;2166700;33;1650000;22316700;2029-T3;Meta de expansão
2029-09;45;2;19500000;2250000;38;1900000;23650000;2029-T3;Meta de expansão
2029-10;47;2;20500000;2333300;42;2100000;24933300;2029-T4;Meta de expansão
2029-11;48;1;21500000;2416700;46;2300000;26216700;2029-T4;Meta de expansão
2029-12;50;2;22500000;2500000;50;2500000;27500000;2029-T4;Meta de expansão
2030-01;52;2;23750000;2708300;67;3350000;29808300;2030-T1;Meta de expansão
2030-02;54;2;25000000;2916700;83;4150000;32066700;2030-T1;Meta de expansão
2030-03;56;2;26250000;3125000;100;5000000;34375000;2030-T1;Meta de expansão
2030-04;58;2;27500000;3333300;117;5850000;36683300;2030-T2;Meta de expansão
2030-05;60;2;28750000;3541700;133;6650000;38941700;2030-T2;Meta de expansão
2030-06;62;2;30000000;3750000;150;7500000;41250000;2030-T2;Meta de expansão
2030-07;65;3;31250000;3958300;167;8350000;43558300;2030-T3;Meta de expansão
2030-08;67;2;32500000;4166700;183;9150000;45816700;2030-T3;Meta de expansão
2030-09;69;2;33750000;4375000;200;10000000;48125000;2030-T3;Meta de expansão
2030-10;71;2;35000000;4583300;217;10850000;50433300;2030-T4;Meta de expansão
2030-11;73;2;36250000;4791700;233;11650000;52691700;2030-T4;Meta de expansão
2030-12;75;2;37500000;5000000;250;12500000;55000000;2030-T4;Meta de expansão
2031-01;77;2;39375000;5416700;279;13950000;58741700;2031-T1;Meta de expansão
2031-02;79;2;41250000;5833300;308;15400000;62483300;2031-T1;Meta de expansão
2031-03;81;2;43125000;6250000;338;16900000;66275000;2031-T1;Meta de expansão
2031-04;83;2;45000000;6666700;367;18350000;70016700;2031-T2;Meta de expansão
2031-05;85;2;46875000;7083300;396;19800000;73758300;2031-T2;Meta de expansão
2031-06;88;3;48750000;7500000;425;21250000;77500000;2031-T2;Meta de expansão
2031-07;90;2;50625000;7916700;454;22700000;81241700;2031-T3;Meta de expansão
2031-08;92;2;52500000;8333300;483;24150000;84983300;2031-T3;Meta de expansão
2031-09;94;2;54375000;8750000;512;25600000;88725000;2031-T3;Meta de expansão
2031-10;96;2;56250000;9166700;542;27100000;92516700;2031-T4;Meta de expansão
2031-11;98;2;58125000;9583300;571;28550000;96258300;2031-T4;Meta de expansão
2031-12;100;2;60000000;10000000;600;30000000;100000000;2031-T4;Meta de expansão`;
const { rows, errors } = parsePlanCsv(CSV);
ok(!errors.length && rows.length === 60 && new Set(rows.map((r) => r.competence)).size === 60, '60 competências únicas, sem erros', errors);
const s = planSummary(rows);
const ano = (y) => s.anos.find((a) => a.ano === y);
ok(ano('2027').soma === 31286000 && ano('2028').soma === 105500000 && ano('2029').soma === 244750000 && ano('2030').soma === 508750000 && ano('2031').soma === 952500000,
  'somas anuais: 312.860 / 1.055.000 / 2.447.500 / 5.087.500 / 9.525.000', s.anos.map((a) => a.soma));
ok(s.total === 1842786000, 'cinco anos: R$ 18.427.860', s.total);
ok(ano('2027').dezembro === 5000000 && ano('2031').dezembro === 100000000, 'metas finais: R$ 50 mil em dez/2027 e R$ 1 milhão em dez/2031');
ok(ano('2031').sem_hub_dez === 70000000, 'sem o Hub, dezembro de 2031 mostra R$ 700.000');
ok(ano('2031').recorrente_dez === 90000000, 'em dez/2031, R$ 900 mil seriam recorrentes');
ok(Math.abs(taxaComposta(628000, 5000000, 12) - 0.1887) < 0.0001, 'de R$ 6.280 a R$ 50 mil em 12 meses: 18,87% ao mês', taxaComposta(628000, 5000000, 12));
ok(Math.abs(taxaComposta(5000000, 100000000, 48) - 0.0644) < 0.0001 && Math.abs(taxaComposta(5000000, 100000000, 4) - 1.115) < 0.001, 'de R$ 50 mil a R$ 1 milhão: 6,44% ao mês, ~111,5% ao ano');
ok((5000000 / 628000).toFixed(2) === '7.96' && 5000000 - 628000 === 4372000, 'múltiplo de 7,96 e distância de R$ 43.720');
ok(parsePlanCsv(CSV.replace('2027-02;6;1;908000;150000;0;0;1058000', '2027-02;6;1;908000;150000;0;0;1058001')).errors.some((e) => e.includes('não fecha')), 'linha cujo total não fecha é recusada');
ok(parsePlanCsv(CSV.replace('2027-03;', '2027-02;')).errors.length >= 1, 'mês repetido é recusado');
const real = new Map(rows.map((r) => [r.competence, null]));
real.set('2027-01', 628000); real.set('2027-02', 1100000); real.set('2027-03', 1400000); real.set('2027-04', 1800000);
const cq = conquistas(rows, real);
ok(cq.primeiro === '2027-01' && cq.tres_seguidos === '2027-03', 'primeiro mês atingido e três meses seguidos', cq);
ok(conquistas(rows, new Map()).primeiro === null, 'meses sem dados ficam desconhecidos (não contam como zero)');

step('Datas');
ok(addMonths('2027-12', 1) === '2028-01' && addMonths('2028-01', -1) === '2027-12', 'virada de ano');
ok(addDays('2028-02-28', 1) === '2028-02-29' && addDays('2028-02-29', 1) === '2028-03-01', 'fevereiro de 2028 tem 29 dias');
ok(addDays('2027-02-28', 1) === '2027-03-01', 'fevereiro de 2027 tem 28 dias');

console.log(`\n${pass} ok, ${failCount} com problema`);
process.exit(failCount ? 1 : 0);
