// Gestão financeira (só administradoras; o acesso é conferido em financeiro.js antes de chegar aqui):
// contas e saldo de abertura, recebimentos e pagamentos (inclusive parciais), transferências, sócia, conciliação,
// resultado por competência x caixa, previsão de 13 semanas, tela "Hoje" e a jornada de metas.
// Nenhuma rota daqui envia cobrança, mensagem ou movimenta dinheiro de verdade: só registra o que já aconteceu.
import { json, body, fail, notFound, uid, nowIso, todayLocal, isDate, str } from './lib.js';
import { ACC, journalStmts, reversalStmts, runBatch, cashAccount, settle, settleStmts, accrualStmts, resultAccounts, syncLedger, recomputeStmt } from './fin-ledger.js';
import { forecast, carteira, carteiraSerie, precisaParaConcentracao, parsePlanCsv, planSummary, taxaComposta, conquistas, addMonths, addDays, isMonth, monthsBetween } from './fin-calc.js';

const MAX = 1_000_000_000;
const cents = (v, label = 'o valor', { zero = false } = {}) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || (!zero && n === 0)) fail(400, `Informe ${label}.`);
  if (n > MAX) fail(400, `Confira ${label}: está alto demais.`);
  return n;
};
const text = (v, max) => (str(v, max) || '').trim();
const key = (v) => { const k = String(v || ''); if (!/^[\w:-]{8,100}$/.test(k)) fail(400, 'Chave da operação ausente. Recarregue a tela.'); return k; };
const brDate = (d) => d.split('-').reverse().join('/');

async function log(env, user, entity, entityId, action, detail = {}) {
  await env.DB.prepare('INSERT INTO fin_events (id, entity, entity_id, action, detail, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), entity, entityId, action, JSON.stringify(detail), user?.id || null, nowIso()).run();
}

async function settings(DB) {
  return (await DB.prepare('SELECT * FROM fin_settings WHERE id = 1').first()) || { piso_cents: 0, conc_limite: 30, sem_folha: 0 };
}

// ---------- Saldos ----------
async function bankAccounts(DB, today) {
  const { results } = await DB.prepare(
    `SELECT a.*,
       (SELECT COALESCE(SUM(p.amount_cents), 0) FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id WHERE p.account_id = a.id AND j.date <= ?) AS saldo,
       (SELECT COALESCE(SUM(p.amount_cents), 0) FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id
          WHERE p.account_id = a.id AND j.date <= ? AND (j.kind = 'abertura' OR EXISTS (SELECT 1 FROM fin_matches m WHERE m.journal_id = j.id AND m.account_id = a.id)
            OR (j.reverses_id IS NOT NULL AND EXISTS (SELECT 1 FROM fin_journals o WHERE o.id = j.reverses_id AND o.kind = 'abertura')))) AS conciliado,
       (SELECT COUNT(*) FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id
          WHERE p.account_id = a.id AND j.kind != 'abertura' AND NOT EXISTS (SELECT 1 FROM fin_matches m WHERE m.journal_id = j.id AND m.account_id = a.id)
            AND NOT EXISTS (SELECT 1 FROM fin_journals r WHERE r.reverses_id = j.id) AND j.reverses_id IS NULL) AS pendentes,
       (SELECT MIN(j.date) FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id
          WHERE p.account_id = a.id AND j.kind != 'abertura' AND NOT EXISTS (SELECT 1 FROM fin_matches m WHERE m.journal_id = j.id AND m.account_id = a.id)
            AND NOT EXISTS (SELECT 1 FROM fin_journals r WHERE r.reverses_id = j.id) AND j.reverses_id IS NULL) AS pendente_desde,
       (SELECT c.balance_cents || '|' || c.date FROM fin_balance_checks c WHERE c.account_id = a.id ORDER BY c.date DESC, c.created_at DESC LIMIT 1) AS ultima_conferencia
     FROM fin_accounts a WHERE a.role IN ('banco', 'transito') ORDER BY a.role = 'transito', a.sort, a.created_at`
  ).bind(today, today).all();
  return results.map((a) => {
    const [bal, date] = (a.ultima_conferencia || '').split('|');
    return { ...a, ultima_conferencia: date ? { date, balance_cents: Number(bal) } : null };
  });
}

// Títulos em aberto (o que falta receber ou pagar de cada cobrança/conta).
async function openTitles(DB, { kind = null, client = null, until = null } = {}) {
  const where = ['e.canceled_at IS NULL', 'e.paid_at IS NULL'];
  const args = [];
  if (kind) { where.push('e.kind = ?'); args.push(kind); }
  if (client) { where.push('e.client_id = ?'); args.push(client); }
  if (until) { where.push('e.due_date <= ?'); args.push(until); }
  const { results } = await DB.prepare(
    `SELECT e.*, c.name AS client_name,
       e.amount_cents - (SELECT COALESCE(SUM(a.amount_cents + a.discount_cents), 0) FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id
                          WHERE a.entry_id = e.id AND s.reversed_at IS NULL) AS aberto_cents
     FROM fin_entries e LEFT JOIN clients c ON c.id = e.client_id WHERE ${where.join(' AND ')} ORDER BY e.due_date, e.description LIMIT 500`
  ).bind(...args).all();
  return results.filter((e) => e.aberto_cents > 0);
}

// ---------- Previsão de 13 semanas ----------
// Base: saldo das contas bancárias (a "Conta a identificar" fica de fora e aparece como pendência).
// Fluxos: o que falta receber e pagar de cada título, na data do vencimento. Cobranças atrasadas não entram (sem data
// provável); contas vencidas entram hoje. Cenários de estresse mudam só a previsão, nunca os dados.
async function computeForecast(env, sc = {}) {
  const DB = env.DB;
  const today = todayLocal(env);
  const until = addDays(today, 90);
  const [contas, titles, prot, st, recs] = await Promise.all([
    bankAccounts(DB, today), openTitles(DB, { until }),
    DB.prepare("SELECT * FROM fin_reserves WHERE active = 1 AND (until_date IS NULL OR until_date > ?)").bind(today).all(),
    settings(DB), recurringAll(DB),
  ]);
  const bancos = contas.filter((a) => a.role === 'banco' && a.active);
  const opening = bancos.reduce((s, a) => s + a.saldo, 0);
  const cart = carteira(recs, today.slice(0, 7));
  const maior = cart.maior?.client_id || null;
  const flows = [], atrasados = [];
  for (const t of titles) {
    const sign = t.kind === 'receita' ? 1 : -1;
    if (t.kind === 'receita' && t.due_date < today) { atrasados.push(t); continue; }
    if (sc.sem_maior && t.kind === 'receita' && t.client_id && t.client_id === maior) continue;
    let date = t.due_date < today ? today : t.due_date;
    if (sc.atraso_maior && t.kind === 'receita' && t.client_id && t.client_id === maior) date = addDays(date, sc.atraso_maior);
    if (date > until) continue;
    flows.push({ date, amount_cents: sign * t.aberto_cents, label: t.client_name ? `${t.client_name}: ${t.description}` : t.description, entry_id: t.id, kind: t.kind });
  }
  if (sc.atrasados_em_dias) for (const t of atrasados) flows.push({ date: addDays(today, sc.atrasados_em_dias), amount_cents: t.aberto_cents, label: `${t.client_name || ''} (atrasado)`, entry_id: t.id, kind: 'receita' });
  const f = forecast({ today, days: 91, opening, flows, protections: prot.results, piso: st.piso_cents || 0 });
  return { today, opening, bancos, contas, flows, atrasados, protecoes: prot.results, piso: st.piso_cents || 0, settings: st, carteira: cart, maior, f };
}

// O que falta para a previsão ser confiável. Enquanto houver algo aqui, o limite de gasto fica suspenso.
async function completeness(env, fc) {
  const DB = env.DB;
  const today = fc.today;
  const faltas = [];
  const bancos = fc.contas.filter((a) => a.role === 'banco' && a.active);
  if (!bancos.length) faltas.push({ id: 'conta', texto: 'Cadastre a conta do banco com o saldo de abertura.', aba: 'contas' });
  const velhos = bancos.filter((a) => a.pendentes && a.pendente_desde && a.pendente_desde < addDays(today, -7));
  if (velhos.length) faltas.push({ id: 'conciliar', texto: `Confira com o extrato do banco: há movimentos de mais de 7 dias sem conferência em ${velhos.map((a) => a.name).join(', ')}.`, aba: 'contas' });
  const transito = fc.contas.find((a) => a.role === 'transito');
  if (transito && transito.saldo !== 0) faltas.push({ id: 'transito', texto: `R$ ${(transito.saldo / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} em "Conta a identificar" (pagamentos sem banco definido).`, aba: 'contas' });
  const tributos = await DB.prepare(
    `SELECT 1 AS ok FROM fin_entries e WHERE e.kind = 'despesa' AND e.canceled_at IS NULL AND e.due_date >= ? AND
       (e.account_id IN (SELECT id FROM fin_accounts WHERE role = 'tributo') OR lower(e.category) IN ('impostos e taxas', 'tributos sobre vendas')) LIMIT 1`
  ).bind(addDays(today, -40)).first();
  if (!tributos) faltas.push({ id: 'impostos', texto: 'Cadastre os impostos (DAS ou guias) como despesa fixa em "Impostos e taxas".', aba: 'fixos' });
  if (!fc.settings.sem_folha) {
    const folha = await DB.prepare(
      `SELECT 1 AS ok FROM fin_recurring r WHERE r.kind = 'despesa' AND (r.end_month IS NULL OR r.end_month >= ?) AND
         lower(r.category) IN ('equipe fixa', 'equipe e freelas', 'retiradas e distribuições', 'pró-labore') LIMIT 1`
    ).bind(today.slice(0, 7)).first();
    if (!folha) faltas.push({ id: 'folha', texto: 'Cadastre equipe e retirada regular, ou marque em Configurações que não há.', aba: 'config' });
  }
  return faltas;
}

// ---------- Resultado (competência) e caixa ----------
async function computeResult(env, mes, client = null) {
  const DB = env.DB;
  const args = [mes];
  let cf = '';
  if (client) { cf = ' AND p.client_id = ?'; args.push(client); }
  const { results } = await DB.prepare(
    `SELECT a.id, a.name, a.dre, a.grupo, a.nature, a.sort, SUM(p.amount_cents) AS total
     FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id JOIN fin_accounts a ON a.id = p.account_id
     WHERE j.competence = ? AND a.dre IS NOT NULL${cf} GROUP BY a.id ORDER BY a.sort`
  ).bind(...args).all();
  const lines = results.filter((r) => r.total !== 0).map((r) => ({ ...r, valor: r.nature === 'receita' ? -r.total : r.total }));
  const sum = (dre) => lines.filter((l) => l.dre === dre).reduce((s, l) => s + l.valor, 0);
  const bruta = sum('receita'), deducoes = sum('deducao'), variaveis = sum('variavel'), fixos = sum('fixo');
  const financeiro = lines.filter((l) => l.dre === 'financeiro').reduce((s, l) => s + (l.nature === 'receita' ? l.valor : -l.valor), 0);
  const liquida = bruta - deducoes, margem = liquida - variaveis, operacional = margem - fixos, resultado = operacional + financeiro;
  const taxa = liquida > 0 ? margem / liquida : null;
  // Caixa do mês: movimentos nas contas bancárias pela data em que o dinheiro entrou ou saiu.
  const [y, m] = mes.split('-');
  const ini = `${mes}-01`, fim = `${mes}-${String(new Date(Date.UTC(+y, +m, 0)).getUTCDate()).padStart(2, '0')}`;
  const { results: cash } = await DB.prepare(
    `SELECT j.kind, a.role, SUM(CASE WHEN p.amount_cents > 0 THEN p.amount_cents ELSE 0 END) AS entrou, SUM(CASE WHEN p.amount_cents < 0 THEN p.amount_cents ELSE 0 END) AS saiu
     FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id JOIN fin_accounts a ON a.id = p.account_id
     WHERE a.role IN ('banco', 'transito') AND j.date BETWEEN ? AND ? GROUP BY j.kind, a.role`
  ).bind(ini, fim).all();
  const c = (k, f) => cash.filter((r) => r.kind === k).reduce((s, r) => s + r[f], 0);
  const caixa = {
    recebimentos: c('liquidacao', 'entrou'), pagamentos: c('liquidacao', 'saiu'),
    transferencias: c('transferencia', 'entrou') + c('transferencia', 'saiu'),
    aportes: c('aporte', 'entrou') + c('aporte', 'saiu'), retiradas: c('retirada', 'entrou') + c('retirada', 'saiu'),
    estornos: c('estorno', 'entrou') + c('estorno', 'saiu'), abertura: c('abertura', 'entrou') + c('abertura', 'saiu'),
  };
  caixa.operacional = caixa.recebimentos + caixa.pagamentos + caixa.estornos + caixa.transferencias;
  caixa.geracao = caixa.operacional + caixa.aportes + caixa.retiradas;
  let recebido_cliente = null;
  if (client) {
    const r = await DB.prepare(
      `SELECT COALESCE(-SUM(p.amount_cents), 0) AS v FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id
       WHERE p.account_id = ? AND p.client_id = ? AND j.kind IN ('liquidacao', 'estorno') AND j.source_type = 'liquidacao' AND j.date BETWEEN ? AND ?`
    ).bind(ACC.clientes, client, ini, fim).first();
    recebido_cliente = r?.v || 0;
  }
  const pendentes = await DB.prepare("SELECT COUNT(*) AS n FROM fin_entries WHERE competence = ? AND canceled_at IS NULL AND accrual_journal_id IS NULL").bind(mes).first();
  return { mes, client, linhas: lines, bruta, deducoes, liquida, variaveis, margem, taxa, fixos, operacional, financeiro, resultado,
    equilibrio: taxa && taxa > 0 ? Math.round(fixos / taxa) : null, caixa, recebido_cliente, nao_reconhecidos: pendentes?.n || 0 };
}

async function recurringAll(DB) {
  const { results } = await DB.prepare(
    "SELECT r.*, c.name AS client_name FROM fin_recurring r LEFT JOIN clients c ON c.id = r.client_id WHERE r.kind = 'receita'"
  ).all();
  return results;
}

// ---------- Jornada ----------
async function activePlan(DB, versionId) {
  const v = versionId
    ? await DB.prepare('SELECT * FROM fin_plan_versions WHERE id = ?').bind(versionId).first()
    : await DB.prepare("SELECT * FROM fin_plan_versions ORDER BY kind = 'original', created_at DESC LIMIT 1").first();
  if (!v) return null;
  const { results } = await DB.prepare('SELECT * FROM fin_plan_months WHERE version_id = ? ORDER BY competence').bind(v.id).all();
  return { version: v, rows: results };
}

async function realizedByMonth(DB, from, to, cur) {
  const { results } = await DB.prepare(
    `SELECT j.competence AS mes, -SUM(p.amount_cents) AS receita FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id JOIN fin_accounts a ON a.id = p.account_id
     WHERE a.dre = 'receita' AND j.competence BETWEEN ? AND ? GROUP BY j.competence`
  ).bind(from, to).all();
  const { results: cash } = await DB.prepare(
    `SELECT substr(j.date, 1, 7) AS mes, SUM(p.amount_cents) AS caixa FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id JOIN fin_accounts a ON a.id = p.account_id
     JOIN fin_settlements s ON s.journal_id = j.id OR s.reversal_journal_id = j.id
     WHERE a.role IN ('banco', 'transito') AND s.kind = 'recebimento' AND j.date BETWEEN ? AND ? GROUP BY substr(j.date, 1, 7)`
  ).bind(from + '-01', to + '-31').all();
  const first = await DB.prepare(
    `SELECT MIN(j.competence) AS m FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id JOIN fin_accounts a ON a.id = p.account_id WHERE a.dre = 'receita'`
  ).first();
  const start = first?.m || null;
  const rec = new Map(), cx = new Map();
  for (let ym = from; ym <= to; ym = addMonths(ym, 1)) {
    const known = start && ym >= start && ym <= cur;
    rec.set(ym, known ? (results.find((r) => r.mes === ym)?.receita || 0) : null);
    cx.set(ym, known ? (cash.find((r) => r.mes === ym)?.caixa || 0) : null);
  }
  return { rec, cx, start };
}

// ---------- Rotas ----------
export async function gestaoRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  const DB = env.DB;
  const today = todayLocal(env);
  const cur = today.slice(0, 7);
  let m;

  // Tela "Hoje": cinco perguntas, cada uma com número, comparação, origem e ação.
  if (path === '/fin/hoje' && method === 'GET') {
    await syncLedger(env);
    const fc = await computeForecast(env);
    const faltas = await completeness(env, fc);
    const parcial = faltas.length > 0;
    const res = await computeResult(env, cur);
    const plan = await activePlan(DB);
    const recs = await recurringAll(DB);
    const next = addMonths(cur, 1);
    const cartHoje = fc.carteira, cartProx = carteira(recs, next);
    const terminando = recs.filter((r) => r.end_month && r.end_month >= cur && r.end_month <= addMonths(cur, 2) && r.renewal !== 'nao_renova' && r.renewal !== 'renovado');
    const meta = plan ? plan.rows.find((r) => r.competence === cur) || null : null;
    const conc = cartHoje.maior ? { nome: cartHoje.maior.name, cents: cartHoje.maior.cents, share: cartHoje.concentracao, limite: (fc.settings.conc_limite || 30) / 100,
      ...precisaParaConcentracao(cartHoje.maior.cents, cartHoje.total, (fc.settings.conc_limite || 30) / 100) } : null;
    // Alertas por regra fixa, do mais urgente para o menos; no máximo três.
    const alertas = [];
    if (fc.f.primeiro_risco) {
      const recv = fc.flows.filter((x) => x.amount_cents > 0 && x.date > fc.f.primeiro_risco).sort((a, b) => b.amount_cents - a.amount_cents)[0];
      alertas.push({ id: 'caixa', prioridade: 1, data: fc.f.primeiro_risco, valor: fc.f.deficit_maximo,
        titulo: `Faltam ${fmt(fc.f.deficit_maximo)} em ${brDate(fc.f.menor.date)}`,
        causa: fc.f.menor.causa ? `Maior saída até lá: ${fc.f.menor.causa.label} (${fmt(-fc.f.menor.causa.amount_cents)} em ${brDate(fc.f.menor.causa.date)}).` : 'Saídas maiores que entradas no período.',
        alternativas: [recv ? `Antecipar ${recv.label} (${fmt(recv.amount_cents)}, previsto para ${brDate(recv.date)})` : null, fc.f.menor.causa ? `Adiar ${fc.f.menor.causa.label}` : null].filter(Boolean),
        aba: 'semanas' });
    }
    if (fc.atrasados.length) {
      const tot = fc.atrasados.reduce((s, t) => s + t.aberto_cents, 0);
      alertas.push({ id: 'atrasados', prioridade: 2, data: fc.atrasados[0].due_date, valor: tot, titulo: `${fmt(tot)} em cobranças atrasadas`,
        causa: `${new Set(fc.atrasados.map((t) => t.client_id)).size} cliente(s); a mais antiga venceu em ${brDate(fc.atrasados[0].due_date)}. Atrasadas ficam fora da previsão até você combinar nova data.`,
        alternativas: ['Mandar lembrete pelo WhatsApp em "A receber"'], aba: 'receber' });
    }
    for (const r of terminando) {
      const depois = carteira(recs, addMonths(r.end_month, 1)).total;
      alertas.push({ id: 'renovacao:' + r.id, prioridade: 3, data: r.end_month + '-28', valor: r.amount_cents, recurring_id: r.id,
        titulo: `Renovação pendente: ${r.client_name || r.description} termina em ${r.end_month.split('-').reverse().join('/')}`,
        causa: `Sem renovação, a carteira de ${addMonths(r.end_month, 1).split('-').reverse().join('/')} fica em ${fmt(depois)}. A previsão prudente já não conta com ela.`,
        alternativas: ['Registrar a decisão: renovou ou não renova'], aba: 'fixos' });
    }
    if (conc && conc.share > conc.limite && cartHoje.n > 1) {
      alertas.push({ id: 'concentracao', prioridade: 4, data: '9999-12-31', valor: conc.cents,
        titulo: `${conc.nome} é ${(conc.share * 100).toFixed(2).replace('.', ',')}% da carteira`,
        causa: `Para cair a ${Math.round(conc.limite * 100)}% sem perder o cliente, a carteira precisa chegar a ${fmt(conc.carteira)} (mais ${fmt(conc.adicional)} por mês).`,
        alternativas: ['Simular a perda desse cliente na previsão de 13 semanas'], aba: 'semanas' });
    }
    // Dados incompletos aparecem à parte, na lista "Para os números ficarem completos".
    alertas.sort((a, b) => a.prioridade - b.prioridade || a.data.localeCompare(b.data) || b.valor - a.valor);
    const transito = fc.contas.find((a) => a.role === 'transito');
    return json({
      today, corte: today, parcial, faltas,
      caixa: {
        saldo: fc.opening, conciliado: fc.bancos.reduce((s, a) => s + a.conciliado, 0), pendentes: fc.bancos.reduce((s, a) => s + a.pendentes, 0),
        protegido: fc.f.dias[0]?.protegido || 0, piso: fc.piso, folga_hoje: fc.f.folga_hoje,
        limite: parcial ? null : fc.f.limite, folga_minima: fc.f.menor?.folga ?? null, a_identificar: transito?.saldo || 0, contas: fc.bancos.length,
      },
      risco: { menor: fc.f.menor, primeiro_risco: fc.f.primeiro_risco, deficit: fc.f.deficit_maximo },
      mes: { mes: cur, receita: res.bruta, margem: res.margem, taxa: res.taxa, operacional: res.operacional, resultado: res.resultado, geracao: res.caixa.geracao },
      meta: { tem_plano: !!plan, meta: meta?.total_cents ?? null, realizado: res.bruta, carteira: cartHoje.total, lacuna: meta ? Math.max(0, meta.total_cents - Math.max(res.bruta, cartHoje.total)) : null, versao: plan?.version?.name || null },
      carteira: { total: cartHoje.total, n: cartHoje.n, ticket: cartHoje.ticket, proximo_mes: cartProx.total, mes_seguinte: next, terminando: terminando.map((r) => ({ id: r.id, nome: r.client_name || r.description, valor: r.amount_cents, fim: r.end_month })) },
      concentracao: conc, alertas: alertas.slice(0, 3),
    });
  }

  if (path === '/fin/semanas' && method === 'GET') {
    await syncLedger(env);
    const q = url.searchParams;
    const sc = { atraso_maior: [30, 60].includes(Number(q.get('atraso'))) ? Number(q.get('atraso')) : 0, sem_maior: q.get('sem_maior') === '1', atrasados_em_dias: q.get('atrasados') === '1' ? 15 : 0 };
    const fc = await computeForecast(env, sc);
    const faltas = await completeness(env, fc);
    return json({
      today: fc.today, corte: fc.today, cenario: sc, parcial: faltas.length > 0, faltas, abertura: fc.opening, piso: fc.piso,
      protecoes: fc.protecoes, maior_cliente: fc.carteira.maior?.name || null,
      semanas: fc.f.semanas, menor: fc.f.menor, primeiro_risco: fc.f.primeiro_risco, deficit: fc.f.deficit_maximo, limite: faltas.length ? null : fc.f.limite, limite_estimado: fc.f.limite,
      fluxos: fc.flows.sort((a, b) => a.date.localeCompare(b.date)), atrasados: fc.atrasados.map((t) => ({ id: t.id, client_name: t.client_name, description: t.description, due_date: t.due_date, aberto_cents: t.aberto_cents })),
      premissas: [
        'Base: saldo registrado nas contas bancárias (a "Conta a identificar" fica fora).',
        'Entradas e saídas: o que falta receber e pagar de cada cobrança e conta, na data do vencimento.',
        'Cobranças atrasadas ficam fora até você combinar nova data. Contas vencidas entram hoje.',
        'No mesmo dia, as saídas são descontadas antes das entradas.',
        'Folga = saldo − valores protegidos − piso.',
      ],
    });
  }

  if (path === '/fin/resultado' && method === 'GET') {
    await syncLedger(env);
    const mes = isMonth(url.searchParams.get('mes')) ? url.searchParams.get('mes') : cur;
    const client = url.searchParams.get('cliente') || null;
    const r = await computeResult(env, mes, client);
    const prev = await computeResult(env, addMonths(mes, -1), client);
    return json({ ...r, anterior: { mes: prev.mes, bruta: prev.bruta, margem: prev.margem, resultado: prev.resultado, geracao: prev.caixa.geracao }, corte: today });
  }

  // ---------- Contas ----------
  if (path === '/fin/contas' && method === 'GET') {
    await syncLedger(env);
    const [contas, plano] = await Promise.all([
      bankAccounts(DB, today),
      DB.prepare('SELECT id, code, name, nature, role, dre, grupo, active FROM fin_accounts WHERE dre IS NOT NULL ORDER BY sort').all(),
    ]);
    return json({ today, contas, plano: plano.results });
  }

  if (path === '/fin/contas' && method === 'POST') {
    const b = await body(request);
    const name = text(b.name, 60) || fail(400, 'Dê um nome à conta (ex.: banco PJ).');
    if (!isDate(b.opening_date) || b.opening_date > today) fail(400, 'Informe a data do saldo de abertura (hoje ou antes).');
    const opening = Number(b.opening_cents);
    if (!Number.isInteger(opening) || Math.abs(opening) > MAX) fail(400, 'Informe o saldo de abertura (pode ser zero).');
    const k = key(b.chave);
    const exists = await DB.prepare("SELECT id FROM fin_accounts WHERE code = ?").bind('1.1.' + k.slice(0, 12)).first();
    if (exists) return json({ id: exists.id, repetido: true });
    const id = uid(), now = nowIso();
    const n = (await DB.prepare("SELECT COUNT(*) AS n FROM fin_accounts WHERE role = 'banco'").first()).n;
    const stmts = [DB.prepare(`INSERT INTO fin_accounts (id, code, name, nature, role, grupo, system, active, opening_date, sort, created_at, updated_at)
      VALUES (?, ?, ?, 'ativo', 'banco', 'Disponibilidades', 0, 1, ?, ?, ?, ?)`).bind(id, '1.1.' + k.slice(0, 12), name, b.opening_date, 100 + n, now, now)];
    if (opening) stmts.push(...journalStmts(DB, { event_key: `open:${id}:1`, kind: 'abertura', date: b.opening_date, description: `Saldo de abertura: ${name}`, source_type: 'conta', source_id: id },
      [{ account_id: id, amount_cents: opening }, { account_id: ACC.abertura, amount_cents: -opening }], user).stmts);
    await DB.batch(stmts);
    await log(env, user, 'conta', id, 'criou', { name, opening_date: b.opening_date, opening_cents: opening });
    return json({ id });
  }

  if ((m = path.match(/^\/fin\/contas\/([\w-]+)$/)) && method === 'PUT') {
    const a = await DB.prepare("SELECT * FROM fin_accounts WHERE id = ? AND role = 'banco'").bind(m[1]).first();
    if (!a) notFound();
    const b = await body(request);
    if (b.versao && b.versao !== a.updated_at) fail(409, 'Esta conta foi alterada em outra tela. Recarregue antes de salvar.');
    const name = b.name === undefined ? a.name : (text(b.name, 60) || fail(400, 'Dê um nome à conta.'));
    const active = b.active === undefined ? a.active : (b.active ? 1 : 0);
    const now = nowIso();
    const stmts = [DB.prepare('UPDATE fin_accounts SET name = ?, active = ?, updated_at = ? WHERE id = ?').bind(name, active, now, a.id)];
    if (b.opening_cents !== undefined) {
      const opening = Number(b.opening_cents);
      if (!Number.isInteger(opening) || Math.abs(opening) > MAX) fail(400, 'Saldo de abertura inválido.');
      const { results: olds } = await DB.prepare("SELECT j.id FROM fin_journals j WHERE j.kind = 'abertura' AND j.source_id = ? AND NOT EXISTS (SELECT 1 FROM fin_journals r WHERE r.reverses_id = j.id)").bind(a.id).all();
      const atual = olds.length ? (await DB.prepare('SELECT amount_cents FROM fin_postings WHERE journal_id = ? AND account_id = ?').bind(olds[0].id, a.id).first())?.amount_cents || 0 : 0;
      if (atual !== opening) {
        for (const o of olds) stmts.push(...(await reversalStmts(DB, o.id, user, `Correção do saldo de abertura: ${a.name}`)).stmts);
        const v = (await DB.prepare("SELECT COUNT(*) AS n FROM fin_journals WHERE kind = 'abertura' AND source_id = ?").bind(a.id).first()).n + 1;
        if (opening) stmts.push(...journalStmts(DB, { event_key: `open:${a.id}:${v}`, kind: 'abertura', date: a.opening_date, description: `Saldo de abertura: ${name}`, source_type: 'conta', source_id: a.id },
          [{ account_id: a.id, amount_cents: opening }, { account_id: ACC.abertura, amount_cents: -opening }], user).stmts);
      }
    }
    await DB.batch(stmts);
    await log(env, user, 'conta', a.id, 'alterou', { name, active, opening_cents: b.opening_cents });
    return json({ ok: true });
  }

  if ((m = path.match(/^\/fin\/contas\/([\w-]+)\/extrato$/)) && method === 'GET') {
    const a = await DB.prepare("SELECT * FROM fin_accounts WHERE id = ? AND role IN ('banco', 'transito')").bind(m[1]).first();
    if (!a) notFound();
    const { results } = await DB.prepare(
      `SELECT j.id AS journal_id, j.kind, j.date, j.description, j.reverses_id, j.created_at, p.amount_cents,
         (SELECT r.id FROM fin_journals r WHERE r.reverses_id = j.id) AS estornado_por,
         (SELECT l.bank_ref FROM fin_matches mm JOIN fin_statement_lines l ON l.id = mm.line_id WHERE mm.journal_id = j.id AND mm.account_id = p.account_id) AS bank_ref,
         EXISTS (SELECT 1 FROM fin_matches mm WHERE mm.journal_id = j.id AND mm.account_id = p.account_id) AS conciliado
       FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id WHERE p.account_id = ? ORDER BY j.date, j.created_at, p.line`
    ).bind(a.id).all();
    let saldo = 0;
    const movs = results.map((r) => { saldo += r.amount_cents; return { ...r, conciliado: !!r.conciliado || r.kind === 'abertura', saldo }; });
    const { results: checks } = await DB.prepare('SELECT date, balance_cents, created_at FROM fin_balance_checks WHERE account_id = ? ORDER BY date DESC, created_at DESC LIMIT 5').bind(a.id).all();
    const conferencias = checks.map((c) => {
      // Saldo do Hub naquele momento: movimentos até o dia, lançados até a hora da conferência.
      const hub = movs.filter((x) => x.date < c.date || (x.date === c.date && x.created_at <= c.created_at)).reduce((s2, x) => s2 + x.amount_cents, 0);
      return { ...c, hub, diferenca: c.balance_cents - hub };
    });
    return json({ conta: a, movimentos: movs.reverse(), saldo, conferencias, today });
  }

  if (path === '/fin/conciliar' && method === 'POST') {
    const b = await body(request);
    const p = await DB.prepare('SELECT p.*, j.date, j.description, j.kind FROM fin_postings p JOIN fin_journals j ON j.id = p.journal_id WHERE p.journal_id = ? AND p.account_id = ?').bind(String(b.journal_id || ''), String(b.account_id || '')).first();
    if (!p) notFound();
    const exists = await DB.prepare('SELECT id FROM fin_matches WHERE journal_id = ? AND account_id = ?').bind(p.journal_id, p.account_id).first();
    if (exists) return json({ ok: true, repetido: true });
    const lineId = uid(), now = nowIso();
    const ref = text(b.bank_ref, 80) || null;
    const ok = await runBatch(DB, [
      DB.prepare('INSERT INTO fin_statement_lines (id, account_id, date, amount_cents, description, bank_ref, source, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(lineId, p.account_id, p.date, p.amount_cents, p.description, ref, 'manual', user.id, now),
      DB.prepare('INSERT INTO fin_matches (id, line_id, journal_id, account_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), lineId, p.journal_id, p.account_id, user.id, now),
    ]);
    if (!ok) fail(409, ref ? 'Esse identificador do banco já foi usado em outro movimento desta conta.' : 'Já conferido.');
    await log(env, user, 'conciliacao', p.journal_id, 'conferiu', { account_id: p.account_id, bank_ref: ref });
    return json({ ok: true });
  }
  if (path === '/fin/desconciliar' && method === 'POST') {
    const b = await body(request);
    const mt = await DB.prepare('SELECT * FROM fin_matches WHERE journal_id = ? AND account_id = ?').bind(String(b.journal_id || ''), String(b.account_id || '')).first();
    if (!mt) return json({ ok: true });
    await DB.batch([DB.prepare('DELETE FROM fin_matches WHERE id = ?').bind(mt.id), DB.prepare('DELETE FROM fin_statement_lines WHERE id = ?').bind(mt.line_id)]);
    await log(env, user, 'conciliacao', mt.journal_id, 'desfez conferência', { account_id: mt.account_id });
    return json({ ok: true });
  }
  if ((m = path.match(/^\/fin\/contas\/([\w-]+)\/saldo-banco$/)) && method === 'POST') {
    const a = await DB.prepare("SELECT id FROM fin_accounts WHERE id = ? AND role = 'banco'").bind(m[1]).first();
    if (!a) notFound();
    const b = await body(request);
    if (!isDate(b.date) || b.date > today) fail(400, 'Informe a data do saldo (hoje ou antes).');
    const bal = Number(b.balance_cents);
    if (!Number.isInteger(bal) || Math.abs(bal) > MAX) fail(400, 'Informe o saldo que o banco mostra.');
    await DB.prepare('INSERT INTO fin_balance_checks (id, account_id, date, balance_cents, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), a.id, b.date, bal, user.id, nowIso()).run();
    await log(env, user, 'conta', a.id, 'conferiu saldo do banco', { date: b.date, balance_cents: bal });
    return json({ ok: true });
  }

  // ---------- Transferência entre contas próprias ----------
  if (path === '/fin/transferencias' && method === 'POST') {
    const b = await body(request);
    const k = key(b.chave);
    const date = isDate(b.date) ? b.date : today;
    if (date > today) fail(400, 'A data não pode ser no futuro.');
    if (!b.from || b.from === b.to) fail(400, 'Escolha contas de origem e destino diferentes.');
    const from = await cashAccount(DB, b.from, date), to = await cashAccount(DB, b.to, date);
    const amount = cents(b.amount_cents), fee = cents(b.fee_cents || 0, 'a tarifa', { zero: true });
    const lines = [{ account_id: to.id, amount_cents: amount }, { account_id: from.id, amount_cents: -amount }];
    if (fee) lines.push({ account_id: ACC.tarifa, amount_cents: fee }, { account_id: from.id, amount_cents: -fee });
    const j = journalStmts(DB, { event_key: 'tr:' + k, kind: 'transferencia', date, description: text(b.note, 120) || `Transferência ${from.name} → ${to.name}`, source_type: 'transferencia', source_id: k }, lines, user);
    const ok = await runBatch(DB, j.stmts);
    if (ok) await log(env, user, 'transferencia', j.id, 'registrou', { from: from.id, to: to.id, amount, fee, date });
    return json({ id: j.id, repetido: !ok });
  }

  // ---------- Dinheiro da sócia ----------
  if (path === '/fin/socia' && method === 'POST') {
    const b = await body(request);
    const k = key(b.chave);
    const tipo = ['aporte', 'retirada'].includes(b.tipo) ? b.tipo : fail(400, 'Escolha aporte ou retirada.');
    const date = isDate(b.date) ? b.date : today;
    if (date > today) fail(400, 'A data não pode ser no futuro.');
    const acc = await cashAccount(DB, b.account_id, date);
    const amount = cents(b.amount_cents);
    const lines = tipo === 'aporte'
      ? [{ account_id: acc.id, amount_cents: amount }, { account_id: ACC.aporte, amount_cents: -amount }]
      : [{ account_id: ACC.retirada, amount_cents: amount }, { account_id: acc.id, amount_cents: -amount }];
    const j = journalStmts(DB, { event_key: 'so:' + k, kind: tipo, date, description: text(b.note, 120) || (tipo === 'aporte' ? 'Aporte da sócia' : 'Retirada da sócia'), source_type: 'socia', source_id: k }, lines, user);
    const ok = await runBatch(DB, j.stmts);
    if (ok) await log(env, user, 'socia', j.id, tipo, { account_id: acc.id, amount, date });
    return json({ id: j.id, repetido: !ok });
  }

  // Desfazer transferência ou movimento da sócia: estorno rastreável (o original continua no histórico).
  if ((m = path.match(/^\/fin\/estornar\/([\w-]+)$/)) && method === 'POST') {
    const j = await DB.prepare('SELECT * FROM fin_journals WHERE id = ?').bind(m[1]).first();
    if (!j) notFound();
    if (!['transferencia', 'aporte', 'retirada'].includes(j.kind)) fail(409, 'Este movimento se desfaz pela própria cobrança ou conta (botão "Desfazer pagamento").');
    const r = await reversalStmts(DB, j.id, user, null);
    if (r.stmts.length) await DB.batch(r.stmts);
    await log(env, user, 'lancamento_livro', j.id, 'estornou', { kind: j.kind });
    return json({ id: r.id, repetido: !!r.repetido });
  }

  // ---------- Recebimentos e pagamentos ----------
  if (path === '/fin/titulos' && method === 'GET') {
    const kind = url.searchParams.get('kind') === 'despesa' ? 'despesa' : 'receita';
    const list = await openTitles(DB, { kind, client: url.searchParams.get('cliente') || null });
    return json({ titulos: list.map((t) => ({ id: t.id, kind: t.kind, client_id: t.client_id, client_name: t.client_name || '', description: t.description, competence: t.competence, due_date: t.due_date, amount_cents: t.amount_cents, aberto_cents: t.aberto_cents })) });
  }

  if ((path === '/fin/receber' || path === '/fin/pagar') && method === 'POST') {
    const b = await body(request);
    const kind = path === '/fin/receber' ? 'recebimento' : 'pagamento';
    const allocs = (Array.isArray(b.allocs) ? b.allocs : []).map((a) => ({ entry_id: String(a.entry_id || ''), amount_cents: Number(a.amount_cents), quitar: !!a.quitar, interest_cents: Number(a.interest_cents || 0) }));
    const r = await settle(env, user, { kind, account_id: b.account_id, date: b.date, cash: b.cash_cents === undefined ? undefined : Number(b.cash_cents), fee: Number(b.fee_cents || 0),
      method: b.method, note: text(b.note, 300), event_key: key(b.chave), allocs });
    if (!r.repetido) await log(env, user, 'liquidacao', r.id, kind, { account_id: b.account_id, allocs, fee: b.fee_cents || 0 });
    return json(r);
  }

  // Despesa já paga, num passo só: cria a conta, reconhece no resultado e baixa no banco (tudo ou nada).
  if (path === '/fin/despesa-paga' && method === 'POST') {
    const b = await body(request);
    const k = key(b.chave);
    const dup = await DB.prepare('SELECT id FROM fin_settlements WHERE event_key = ?').bind(k).first();
    if (dup) return json({ id: dup.id, repetido: true });
    const date = isDate(b.date) ? b.date : today;
    if (date > today) fail(400, 'A data do pagamento não pode ser no futuro.');
    await cashAccount(DB, b.bank_id, date);
    const accounts = await resultAccounts(DB);
    const acc = accounts.find((a) => a.id === b.account_id && a.nature === 'despesa') || fail(400, 'Escolha a categoria da despesa.');
    const client = b.client_id ? (await DB.prepare('SELECT id FROM clients WHERE id = ?').bind(b.client_id).first())?.id || fail(400, 'Cliente não encontrado.') : null;
    const now = nowIso();
    const e = { id: uid(), kind: 'despesa', recurring_id: null, client_id: client, description: text(b.description, 160) || acc.name, category: acc.name, competence: date.slice(0, 7),
      due_date: date, amount_cents: cents(b.amount_cents), note: text(b.note, 600), account_id: acc.id, updated_at: now, canceled_at: null, paid_at: null };
    const s = await settleStmts(env, user, { kind: 'pagamento', account_id: b.bank_id, date, method: b.method || 'pix', note: '', event_key: k,
      allocs: [{ entry_id: e.id, amount_cents: e.amount_cents }] }, { virtual: [e] });
    if (s.repetido) return json({ id: s.id, repetido: true });
    const ok = await runBatch(DB, [
      DB.prepare(`INSERT INTO fin_entries (id, kind, client_id, description, category, competence, due_date, amount_cents, note, account_id, created_by, created_at, updated_at)
        VALUES (?, 'despesa', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(e.id, e.client_id, e.description, e.category, e.competence, e.due_date, e.amount_cents, e.note, e.account_id, user.id, now, now),
      ...accrualStmts(DB, e, accounts, user),
      ...s.stmts,
    ]);
    if (!ok) return json({ repetido: true });
    await log(env, user, 'lancamento', e.id, 'despesa paga', { amount_cents: e.amount_cents, bank_id: b.bank_id, account_id: acc.id, date });
    return json({ id: s.id, entry_id: e.id });
  }

  // ---------- Configurações ----------
  if (path === '/fin/config' && method === 'GET') {
    const [st, prot] = await Promise.all([settings(DB), DB.prepare('SELECT * FROM fin_reserves ORDER BY active DESC, created_at').all()]);
    return json({ piso_cents: st.piso_cents || 0, conc_limite: st.conc_limite || 30, sem_folha: !!st.sem_folha, protecoes: prot.results, today });
  }
  if (path === '/fin/config' && method === 'PUT') {
    const b = await body(request);
    const piso = cents(b.piso_cents ?? 0, 'o piso', { zero: true });
    const conc = Number(b.conc_limite ?? 30);
    if (!Number.isInteger(conc) || conc < 5 || conc > 100) fail(400, 'O limite de concentração vai de 5% a 100%.');
    await DB.prepare(`INSERT INTO fin_settings (id, piso_cents, conc_limite, sem_folha, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET piso_cents = excluded.piso_cents, conc_limite = excluded.conc_limite, sem_folha = excluded.sem_folha, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(piso, conc, b.sem_folha ? 1 : 0, nowIso(), user.id).run();
    await log(env, user, 'config', '1', 'alterou', { piso, conc, sem_folha: !!b.sem_folha });
    return json({ ok: true });
  }
  if (path === '/fin/protecoes' && method === 'POST') {
    const b = await body(request);
    const kind = ['terceiros', 'provisao', 'reserva'].includes(b.kind) ? b.kind : fail(400, 'Escolha o tipo.');
    const until = b.until_date ? (isDate(b.until_date) ? b.until_date : fail(400, 'Data inválida.')) : null;
    const id = uid(), now = nowIso();
    await DB.prepare('INSERT INTO fin_reserves (id, name, kind, amount_cents, until_date, active, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)')
      .bind(id, text(b.name, 80) || fail(400, 'Dê um nome.'), kind, cents(b.amount_cents), until, text(b.note, 300), user.id, now, now).run();
    await log(env, user, 'protecao', id, 'criou', { kind, amount_cents: b.amount_cents, until });
    return json({ id });
  }
  if ((m = path.match(/^\/fin\/protecoes\/([\w-]+)$/)) && method === 'PUT') {
    const p = await DB.prepare('SELECT * FROM fin_reserves WHERE id = ?').bind(m[1]).first();
    if (!p) notFound();
    const b = await body(request);
    const until = b.until_date === undefined ? p.until_date : (b.until_date ? (isDate(b.until_date) ? b.until_date : fail(400, 'Data inválida.')) : null);
    await DB.prepare('UPDATE fin_reserves SET name = ?, amount_cents = ?, until_date = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(b.name === undefined ? p.name : text(b.name, 80) || p.name, b.amount_cents === undefined ? p.amount_cents : cents(b.amount_cents), until, b.active === undefined ? p.active : (b.active ? 1 : 0), nowIso(), p.id).run();
    await log(env, user, 'protecao', p.id, 'alterou', b);
    return json({ ok: true });
  }
  if ((m = path.match(/^\/fin\/fixos\/([\w-]+)\/renovacao$/)) && method === 'PUT') {
    const r = await DB.prepare('SELECT * FROM fin_recurring WHERE id = ?').bind(m[1]).first();
    if (!r) notFound();
    const b = await body(request);
    const v = [null, 'renovado', 'nao_renova'].includes(b.renewal ?? null) ? (b.renewal ?? null) : fail(400, 'Decisão inválida.');
    await DB.prepare('UPDATE fin_recurring SET renewal = ?, updated_at = ? WHERE id = ?').bind(v, nowIso(), r.id).run();
    await log(env, user, 'fixo', r.id, 'decisão de renovação', { renewal: v });
    return json({ ok: true });
  }

  // ---------- Jornada ----------
  if (path === '/fin/jornada' && method === 'GET') {
    await syncLedger(env);
    const { results: versions } = await DB.prepare('SELECT id, name, kind, frozen, based_on, created_at FROM fin_plan_versions ORDER BY kind = \'original\' DESC, created_at').all();
    const plan = await activePlan(DB, url.searchParams.get('versao') || null);
    const original = versions.find((v) => v.kind === 'original');
    const origRows = original && plan && plan.version.id !== original.id ? (await DB.prepare('SELECT competence, total_cents FROM fin_plan_months WHERE version_id = ? ORDER BY competence').bind(original.id).all()).results : null;
    const recs = await recurringAll(DB);
    const from = plan?.rows[0]?.competence || cur, to = plan?.rows[plan.rows.length - 1]?.competence || addMonths(cur, 59);
    const real = await realizedByMonth(DB, addMonths(from, -1), to, cur);
    const semRen = carteiraSerie(recs, from, to, { cur }), comRen = carteiraSerie(recs, from, to, { renew: true, cur });
    const base = carteira(recs, cur);
    const meses = (plan?.rows || []).map((r, i) => ({
      mes: r.competence, meta: r.total_cents, agencia: r.agencia_cents, projetos: r.projetos_cents, hub: r.hub_cents, clientes: r.clientes, altas: r.altas, hub_contas: r.hub_contas,
      meta_original: origRows ? origRows.find((o) => o.competence === r.competence)?.total_cents ?? null : null,
      realizado: real.rec.get(r.competence), caixa: real.cx.get(r.competence), carteira: semRen[i]?.total ?? null, carteira_renovando: comRen[i]?.total ?? null,
    }));
    const sum = plan ? planSummary(plan.rows) : null;
    const dez27 = plan?.rows.find((r) => r.competence === '2027-12');
    const lastRow = plan?.rows[plan.rows.length - 1];
    const firstDec = plan?.rows.find((r) => r.competence.endsWith('-12'));
    const ano = (y, serie) => serie.filter((s) => s.mes.startsWith(y)).reduce((s, x) => s + x.total, 0);
    return json({
      today, cur, versoes: versions, versao: plan?.version || null, meses, resumo: sum,
      carteira_hoje: { total: base.total, n: base.n, ticket: base.ticket, concentracao: base.concentracao, maior: base.maior },
      carteira_ano: plan ? [...new Set(plan.rows.map((r) => r.competence.slice(0, 4)))].map((y) => ({ ano: y, sem_renovacao: ano(y, semRen), renovando: ano(y, comRen) })) : [],
      ritmo: plan && base.total ? {
        ate_primeira_meta: firstDec ? { de: base.total, para: firstDec.total_cents, meses: monthsBetween(cur, firstDec.competence), mensal: taxaComposta(base.total, firstDec.total_cents, monthsBetween(cur, firstDec.competence)), multiplo: firstDec.total_cents / base.total, lacuna: firstDec.total_cents - base.total, mes: firstDec.competence } : null,
        ate_ultima: firstDec && lastRow ? { de: firstDec.total_cents, para: lastRow.total_cents, meses: monthsBetween(firstDec.competence, lastRow.competence), mensal: taxaComposta(firstDec.total_cents, lastRow.total_cents, monthsBetween(firstDec.competence, lastRow.competence)), anual: taxaComposta(firstDec.total_cents, lastRow.total_cents, monthsBetween(firstDec.competence, lastRow.competence) / 12) } : null,
      } : null,
      conquistas: plan ? conquistas(plan.rows, real.rec) : null,
      dados_desde: real.start,
      dez_2027: dez27 ? { meta: dez27.total_cents } : null,
    });
  }

  if (path === '/fin/jornada/importar' && method === 'POST') {
    const b = await body(request);
    const { rows, errors } = parsePlanCsv(String(b.csv || '').slice(0, 200000));
    const sum = planSummary(rows);
    if (!b.confirmar || errors.length) return json({ previa: true, erros: errors, resumo: sum, meses: rows.length });
    const hasOriginal = await DB.prepare("SELECT id FROM fin_plan_versions WHERE kind = 'original'").first();
    const id = uid(), now = nowIso();
    const kind = hasOriginal ? 'revisao' : 'original';
    const stmts = [DB.prepare('INSERT INTO fin_plan_versions (id, name, kind, frozen, based_on, note, created_by, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
      .bind(id, text(b.nome, 80) || (kind === 'original' ? 'Plano original' : 'Revisão importada'), kind, hasOriginal?.id || null, '', user.id, now, now)];
    for (const r of rows) stmts.push(DB.prepare(`INSERT INTO fin_plan_months (version_id, competence, clientes, altas, agencia_cents, projetos_cents, hub_contas, hub_cents, total_cents, trimestre, cenario)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, r.competence, r.clientes, r.altas, r.agencia_cents, r.projetos_cents, r.hub_contas, r.hub_cents, r.total_cents, r.trimestre, r.cenario));
    if (kind === 'original') stmts.push(DB.prepare('UPDATE fin_plan_versions SET frozen = 1 WHERE id = ?').bind(id));
    await DB.batch(stmts);
    await log(env, user, 'meta', id, 'importou', { kind, meses: rows.length, total: sum.total });
    return json({ id, kind, resumo: sum });
  }

  if ((m = path.match(/^\/fin\/jornada\/([\w-]+)\/revisar$/)) && method === 'POST') {
    const v = await DB.prepare('SELECT * FROM fin_plan_versions WHERE id = ?').bind(m[1]).first();
    if (!v) notFound();
    const id = uid(), now = nowIso();
    const b = await body(request);
    await DB.batch([
      DB.prepare("INSERT INTO fin_plan_versions (id, name, kind, frozen, based_on, note, created_by, created_at, updated_at) VALUES (?, ?, 'revisao', 0, ?, '', ?, ?, ?)")
        .bind(id, text(b.nome, 80) || `Revisão de ${today.split('-').reverse().join('/')}`, v.id, user.id, now, now),
      DB.prepare(`INSERT INTO fin_plan_months (version_id, competence, clientes, altas, agencia_cents, projetos_cents, hub_contas, hub_cents, total_cents, trimestre, cenario)
        SELECT ?, competence, clientes, altas, agencia_cents, projetos_cents, hub_contas, hub_cents, total_cents, trimestre, cenario FROM fin_plan_months WHERE version_id = ?`).bind(id, v.id),
    ]);
    await log(env, user, 'meta', id, 'criou revisão', { based_on: v.id });
    return json({ id });
  }

  if ((m = path.match(/^\/fin\/jornada\/([\w-]+)\/(\d{4}-\d{2})$/)) && method === 'PUT') {
    const v = await DB.prepare('SELECT * FROM fin_plan_versions WHERE id = ?').bind(m[1]).first();
    if (!v) notFound();
    if (v.frozen) fail(409, 'A versão original não muda. Crie uma revisão para ajustar.');
    const row = await DB.prepare('SELECT * FROM fin_plan_months WHERE version_id = ? AND competence = ?').bind(v.id, m[2]).first();
    if (!row) notFound();
    const b = await body(request);
    const ag = cents(b.agencia_cents ?? row.agencia_cents, 'a meta da agência', { zero: true }), pr = cents(b.projetos_cents ?? row.projetos_cents, 'a meta de projetos', { zero: true }), hb = cents(b.hub_cents ?? row.hub_cents, 'a meta do Hub', { zero: true });
    await DB.prepare('UPDATE fin_plan_months SET agencia_cents = ?, projetos_cents = ?, hub_cents = ?, total_cents = ? WHERE version_id = ? AND competence = ?').bind(ag, pr, hb, ag + pr + hb, v.id, m[2]).run();
    await DB.prepare('UPDATE fin_plan_versions SET updated_at = ? WHERE id = ?').bind(nowIso(), v.id).run();
    await log(env, user, 'meta', v.id, 'alterou mês', { mes: m[2], agencia: ag, projetos: pr, hub: hb });
    return json({ ok: true, total_cents: ag + pr + hb });
  }

  // ---------- Carteira: importação privada (prévia e confirmação) ----------
  // Linhas: cliente;valor mensal;dia do vencimento;início (AAAA-MM);término (AAAA-MM, opcional)
  if (path === '/fin/carteira/previa' && method === 'POST') {
    const b = await body(request);
    const lines = String(b.texto || '').slice(0, 20000).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const { results: clients } = await DB.prepare('SELECT id, name FROM clients WHERE is_demo = 0 OR is_demo IS NULL').all();
    const { results: recs } = await DB.prepare("SELECT id, client_id, amount_cents, due_day, start_month, end_month FROM fin_recurring WHERE kind = 'receita'").all();
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const itens = lines.filter((l) => !/^cliente\s*;/i.test(l)).map((l, i) => {
      const [nome, valor, dia, inicio, fim] = l.split(';').map((s) => (s || '').trim());
      const v = Math.round(Number(String(valor || '').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')) * 100);
      const n = norm(nome);
      const match = clients.filter((c) => { const cn = norm(c.name); return cn && n && (cn === n || cn.includes(n) || n.includes(cn)); });
      const client = match.length === 1 ? match[0] : null;
      const existing = client ? recs.filter((r) => r.client_id === client.id && (!r.end_month || r.end_month >= cur)) : [];
      const day = Number(dia), start = isMonth(inicio) ? inicio : null, end = isMonth(fim) ? fim : null;
      const faltando = [];
      if (!(v > 0)) faltando.push('valor');
      if (!(Number.isInteger(day) && day >= 1 && day <= 31)) faltando.push('dia do vencimento');
      if (!start) faltando.push('início');
      let sugestao = 'criar';
      if (faltando.length) sugestao = 'ignorar';
      else if (existing.some((r) => r.amount_cents === v)) sugestao = 'manter';
      else if (existing.length) sugestao = 'corrigir';
      return { linha: i + 1, nome, valor_cents: v > 0 ? v : null, dia: faltando.includes('dia do vencimento') ? null : day, inicio: start, fim: end,
        cliente: client, candidatos: match.length > 1 ? match : [], existentes: existing, faltando, sugestao };
    });
    return json({ itens, clientes: clients });
  }
  if (path === '/fin/carteira/importar' && method === 'POST') {
    const b = await body(request);
    const itens = Array.isArray(b.itens) ? b.itens.slice(0, 100) : [];
    const now = nowIso();
    const feitos = [];
    for (const it of itens) {
      if (it.acao !== 'criar') continue; // "corrigir" é feito pela tela na própria mensalidade (mesma regra de reajuste)
      const v = cents(it.valor_cents), day = Number(it.dia);
      if (!(Number.isInteger(day) && day >= 1 && day <= 31) || !isMonth(it.inicio)) fail(400, `Sem vencimento e início confirmados não dá para criar a cobrança de ${it.nome}.`);
      if (it.fim && (!isMonth(it.fim) || it.fim < it.inicio)) fail(400, `Término inválido em ${it.nome}.`);
      let clientId = it.client_id || null;
      if (clientId && !(await DB.prepare('SELECT id FROM clients WHERE id = ?').bind(clientId).first())) fail(400, 'Cliente não encontrado.');
      if (!clientId) {
        if (!it.criar_cliente) fail(400, `Escolha o cliente de ${it.nome} ou marque para criar.`);
        clientId = uid();
        await DB.prepare('INSERT INTO clients (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').bind(clientId, text(it.nome, 120) || fail(400, 'Nome do cliente vazio.'), now, now).run();
        await log(env, user, 'cliente', clientId, 'criou pela importação da carteira', { name: it.nome });
      }
      const id = uid();
      await DB.prepare(`INSERT INTO fin_recurring (id, kind, client_id, description, category, amount_cents, due_day, interval_months, note, start_month, end_month, created_by, created_at, updated_at)
        VALUES (?, 'receita', ?, 'Mensalidade', 'Mensalidade', ?, ?, 1, 'Importado da carteira', ?, ?, ?, ?, ?)`).bind(id, clientId, v, day, it.inicio, it.fim || null, user.id, now, now).run();
      await log(env, user, 'fixo', id, 'criou pela importação da carteira', { client_id: clientId, amount_cents: v, due_day: day, start_month: it.inicio, end_month: it.fim || null });
      feitos.push({ acao: 'criar', recurring_id: id, client_id: clientId });
    }
    return json({ feitos });
  }

  return null;
}

const fmt = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
