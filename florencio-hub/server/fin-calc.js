// Cálculos puros da gestão financeira (sem banco, sem rede). Testados direto em tests/fin-calc.mjs.
// Valores sempre em centavos inteiros; datas de negócio como texto AAAA-MM-DD no horário de São Paulo.

const pad = (n) => String(n).padStart(2, '0');
export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
};
export const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

// Divide um total em n parcelas; a diferença do arredondamento fica na última (R$ 100 em 3 = 33,33 + 33,33 + 33,34).
export function splitCents(total, n) {
  if (!Number.isInteger(total) || !Number.isInteger(n) || n < 1) throw new Error('Parcelamento inválido.');
  const base = Math.trunc(total / n);
  const out = Array(n).fill(base);
  out[n - 1] = total - base * (n - 1);
  return out;
}

// Um lançamento só vale se as linhas fecham em zero (débito positivo, crédito negativo).
export function assertBalanced(lines) {
  if (!Array.isArray(lines) || lines.length < 2) throw new Error('Lançamento precisa de origem e destino.');
  let sum = 0;
  for (const l of lines) {
    if (!l.account_id) throw new Error('Linha sem conta.');
    if (!Number.isInteger(l.amount_cents) || l.amount_cents === 0) throw new Error('Linha com valor inválido.');
    sum += l.amount_cents;
  }
  if (sum !== 0) throw new Error(`Lançamento desequilibrado em ${sum} centavos.`);
  return true;
}

// Linhas de uma liquidação (recebimento ou pagamento de um ou mais títulos).
// allocs: [{ entry_id, client_id, amount_cents (baixa), discount_cents }]
// Recebimento: banco recebe cash; taxa é despesa; juros recebidos são receita financeira; desconto é dedução.
// Pagamento: banco paga cash; tarifa e juros pagos são despesas financeiras; desconto obtido reduz a despesa financeira.
export function settlementLines({ kind, bank, cash, fee = 0, interest = 0, allocs, acc }) {
  const lines = [];
  const baixa = allocs.reduce((s, a) => s + a.amount_cents, 0);
  const desconto = allocs.reduce((s, a) => s + (a.discount_cents || 0), 0);
  if (kind === 'recebimento') {
    if (cash + fee !== baixa + interest) throw new Error(`O valor recebido (${cash}) mais a taxa (${fee}) precisa fechar com o que foi baixado (${baixa}) mais juros (${interest}).`);
    if (cash) lines.push({ account_id: bank, amount_cents: cash });
    if (fee) lines.push({ account_id: acc.taxa, amount_cents: fee });
    for (const a of allocs) {
      lines.push({ account_id: acc.clientes, amount_cents: -(a.amount_cents + (a.discount_cents || 0)), entry_id: a.entry_id, client_id: a.client_id || null });
      if (a.discount_cents) lines.push({ account_id: acc.desconto, amount_cents: a.discount_cents, entry_id: a.entry_id, client_id: a.client_id || null });
    }
    if (interest) lines.push({ account_id: acc.juros_rec, amount_cents: -interest });
  } else {
    if (cash !== baixa + interest + fee) throw new Error(`O valor pago (${cash}) precisa fechar com a baixa (${baixa}) mais juros (${interest}) e tarifa (${fee}).`);
    for (const a of allocs) {
      lines.push({ account_id: acc.fornecedores, amount_cents: a.amount_cents + (a.discount_cents || 0), entry_id: a.entry_id, client_id: a.client_id || null });
      if (a.discount_cents) lines.push({ account_id: acc.juros_pagos, amount_cents: -a.discount_cents, entry_id: a.entry_id });
    }
    if (interest) lines.push({ account_id: acc.juros_pagos, amount_cents: interest });
    if (fee) lines.push({ account_id: acc.tarifa, amount_cents: fee });
    if (cash) lines.push({ account_id: bank, amount_cents: -cash });
  }
  // Desconto e juros na mesma conta podem se anular: junta linhas iguais e tira as zeradas.
  const merged = [];
  for (const l of lines) {
    const same = merged.find((x) => x.account_id === l.account_id && (x.entry_id || null) === (l.entry_id || null) && (x.client_id || null) === (l.client_id || null));
    if (same) same.amount_cents += l.amount_cents; else merged.push({ ...l });
  }
  const out = merged.filter((l) => l.amount_cents !== 0);
  assertBalanced(out);
  return out;
}

// ---------- Previsão de caixa diária, agrupada em semanas ----------
// flows: [{ date, amount_cents (+ entra, - sai), label, client_id }]
// protections: [{ amount_cents, until_date (opcional: deixa de proteger nesse dia, quando a guia é paga) }]
// No mesmo dia, as saídas vêm antes das entradas (sem horário conhecido, o risco aparece antes do dinheiro chegar).
export function forecast({ today, days = 91, opening, flows = [], protections = [], piso = 0 }) {
  const byDay = new Map();
  for (const f of flows) {
    const d = f.date < today ? today : f.date;
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(f);
  }
  const protectedOn = (d) => protections.reduce((s, p) => s + (!p.until_date || d < p.until_date ? p.amount_cents : 0), 0);
  let saldo = opening;
  const out = [];
  let min = null, firstRisk = null;
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    const fs = byDay.get(d) || [];
    const saidas = fs.filter((f) => f.amount_cents < 0).reduce((s, f) => s + f.amount_cents, 0);
    const entradas = fs.filter((f) => f.amount_cents > 0).reduce((s, f) => s + f.amount_cents, 0);
    const abertura = saldo;
    const baixo = abertura + saidas;
    saldo = baixo + entradas;
    const prot = protectedOn(d);
    const folga = baixo - prot - piso;
    const day = { date: d, abertura, entradas, saidas, fechamento: saldo, menor: baixo, protegido: prot, folga, itens: fs };
    out.push(day);
    if (!min || folga < min.folga) min = day;
    if (folga < 0 && !firstRisk) firstRisk = day;
  }
  const weeks = [];
  for (let w = 0; w * 7 < out.length; w++) {
    const ds = out.slice(w * 7, w * 7 + 7);
    const low = ds.reduce((m, x) => (x.folga < m.folga ? x : m), ds[0]);
    weeks.push({
      inicio: ds[0].date, fim: ds[ds.length - 1].date,
      abertura: ds[0].abertura, entradas: ds.reduce((s, x) => s + x.entradas, 0), saidas: ds.reduce((s, x) => s + x.saidas, 0),
      fechamento: ds[ds.length - 1].fechamento, menor: Math.min(...ds.map((x) => x.menor)), folga_min: low.folga, dia_folga_min: low.date,
    });
  }
  // Causa do ponto mais baixo: a maior saída até aquele dia.
  let causa = null;
  if (min) {
    for (const x of out) {
      if (x.date > min.date) break;
      for (const f of x.itens) if (f.amount_cents < 0 && (!causa || f.amount_cents < causa.amount_cents)) causa = { ...f, date: x.date };
    }
  }
  return {
    dias: out.map(({ itens, ...x }) => x), semanas: weeks,
    menor: min ? { date: min.date, saldo: min.menor, folga: min.folga, causa } : null,
    primeiro_risco: firstRisk ? firstRisk.date : null,
    deficit_maximo: min && min.folga < 0 ? -min.folga : 0,
    limite: min ? Math.max(0, min.folga) : 0,
    folga_hoje: out[0] ? out[0].folga : opening - protectedOn(today) - piso,
  };
}

// ---------- Carteira recorrente declarada ----------
// recurring: [{ client_id, client_name, kind, amount_cents, interval_months, start_month, end_month, renewal }]
// renew: contratos que terminam a partir de "cur" continuam no mesmo valor (salvo quem já disse que não renova).
export const monthlyEquivalent = (r) => Math.round(r.amount_cents / (r.interval_months || 1));
export function activeIn(r, ym, { renew = false, cur = null } = {}) {
  if (r.kind !== 'receita' || r.start_month > ym) return false;
  if (!r.end_month || r.end_month >= ym) return true;
  return !!(renew && cur && r.end_month >= cur && r.renewal !== 'nao_renova');
}
export function carteira(recurring, ym, opts = {}) {
  const porCliente = new Map();
  for (const r of recurring) {
    if (!activeIn(r, ym, opts)) continue;
    const k = r.client_id || r.id;
    const cur = porCliente.get(k) || { client_id: r.client_id, name: r.client_name || '', cents: 0 };
    cur.cents += monthlyEquivalent(r);
    porCliente.set(k, cur);
  }
  const clientes = [...porCliente.values()].sort((a, b) => b.cents - a.cents);
  const total = clientes.reduce((s, c) => s + c.cents, 0);
  const maior = clientes[0] || null;
  return {
    mes: ym, total, n: clientes.length, clientes,
    ticket: clientes.length ? Math.round(total / clientes.length) : 0,
    maior, concentracao: maior && total ? maior.cents / total : 0,
  };
}
export function carteiraSerie(recurring, from, to, opts = {}) {
  const out = [];
  for (let ym = from; ym <= to; ym = addMonths(ym, 1)) out.push({ mes: ym, total: carteira(recurring, ym, opts).total });
  return out;
}
// Quanto a carteira precisa ter para o maior cliente cair a "limite" (fração) sem cortá-lo.
export function precisaParaConcentracao(maiorCents, total, limite) {
  const alvo = Math.ceil(maiorCents / limite);
  return { carteira: alvo, adicional: Math.max(0, alvo - total) };
}

// ---------- Metas (jornada) ----------
const COLS = ['competencia', 'clientes_agencia', 'altas_liquidas_agencia', 'agencia_centavos', 'projetos_centavos', 'hub_contas_pagas', 'hub_centavos', 'total_centavos', 'trimestre', 'cenario'];
export function parsePlanCsv(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('```'));
  const errors = [];
  if (!lines.length) return { rows: [], errors: ['Cole as linhas da meta.'] };
  const head = lines[0].split(';').map((s) => s.trim().toLowerCase());
  const idx = COLS.map((c) => head.indexOf(c));
  if (idx.slice(0, 8).some((i) => i < 0)) return { rows: [], errors: [`Cabeçalho esperado: ${COLS.join(';')}`] };
  const rows = [];
  const seen = new Set();
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(';').map((s) => s.trim());
    const g = (c) => p[idx[COLS.indexOf(c)]] ?? '';
    const int = (c) => { const v = g(c); return /^-?\d+$/.test(v) ? Number(v) : NaN; };
    const row = {
      competence: g('competencia'), clientes: int('clientes_agencia'), altas: int('altas_liquidas_agencia'),
      agencia_cents: int('agencia_centavos'), projetos_cents: int('projetos_centavos'), hub_contas: int('hub_contas_pagas'),
      hub_cents: int('hub_centavos'), total_cents: int('total_centavos'), trimestre: g('trimestre').slice(0, 20), cenario: g('cenario').slice(0, 60),
    };
    const n = i + 1;
    if (!isMonth(row.competence)) { errors.push(`Linha ${n}: mês inválido.`); continue; }
    if (seen.has(row.competence)) { errors.push(`Linha ${n}: ${row.competence} repetido.`); continue; }
    seen.add(row.competence);
    if (['clientes', 'altas', 'agencia_cents', 'projetos_cents', 'hub_contas', 'hub_cents', 'total_cents'].some((k) => !Number.isInteger(row[k]))) { errors.push(`Linha ${n}: use números inteiros (centavos).`); continue; }
    if (row.agencia_cents + row.projetos_cents + row.hub_cents !== row.total_cents) { errors.push(`Linha ${n}: agência + projetos + Hub não fecha com o total.`); continue; }
    rows.push(row);
  }
  rows.sort((a, b) => a.competence.localeCompare(b.competence));
  for (let i = 1; i < rows.length; i++) if (addMonths(rows[i - 1].competence, 1) !== rows[i].competence) errors.push(`Falta o mês entre ${rows[i - 1].competence} e ${rows[i].competence}.`);
  return { rows, errors };
}

export function planSummary(rows) {
  const anos = new Map();
  for (const r of rows) {
    const y = r.competence.slice(0, 4);
    const a = anos.get(y) || { ano: y, soma: 0, dezembro: null, recorrente_dez: null, sem_hub_dez: null, meses: 0 };
    a.soma += r.total_cents; a.meses++;
    if (r.competence.endsWith('-12')) { a.dezembro = r.total_cents; a.recorrente_dez = r.agencia_cents + r.hub_cents; a.sem_hub_dez = r.agencia_cents + r.projetos_cents; }
    anos.set(y, a);
  }
  return { meses: rows.length, primeiro: rows[0]?.competence || null, ultimo: rows[rows.length - 1]?.competence || null, total: rows.reduce((s, r) => s + r.total_cents, 0), anos: [...anos.values()] };
}

// Crescimento composto equivalente por período (ex.: mensal) para sair de "de" e chegar a "para" em n passos.
export const taxaComposta = (de, para, n) => (de > 0 && para > 0 && n > 0 ? (para / de) ** (1 / n) - 1 : null);

// Primeiro mês em que o realizado bateu a meta e primeira sequência de três meses seguidos.
// realizado: Map mês -> centavos (ou null = mês sem dados, desconhecido).
export function conquistas(rows, realizado) {
  let primeiro = null, tres = null, seq = 0;
  for (const r of rows) {
    const v = realizado.get(r.competence);
    if (v !== null && v !== undefined && v >= r.total_cents) {
      if (!primeiro) primeiro = r.competence;
      seq++;
      if (seq >= 3 && !tres) tres = r.competence;
    } else seq = 0;
  }
  return { primeiro, tres_seguidos: tres };
}
