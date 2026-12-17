// Motor do financeiro: transforma cada fato confirmado (cobrança do mês, recebimento, pagamento, transferência,
// saldo de abertura) em um lançamento de partidas dobradas que fecha em zero. Nada é editado nem apagado no livro:
// correção é estorno. A mesma chave de evento nunca entra duas vezes (clique repetido, tela recarregada).
import { uid, nowIso, fail, notFound, todayLocal, isDate } from './lib.js';
import { assertBalanced, settlementLines } from './fin-calc.js';

// Contas do sistema (criadas na migração 0021 com estes ids fixos).
export const ACC = {
  transito: 'acc-transito', clientes: 'acc-clientes', fornecedores: 'acc-fornecedores', terceiros: 'acc-terceiros',
  abertura: 'acc-abertura', aporte: 'acc-aportes', retirada: 'acc-retiradas',
  taxa: 'acc-taxas', tarifa: 'acc-tarifas', desconto: 'acc-descontos', juros_rec: 'acc-juros-rec', juros_pagos: 'acc-juros-pagos',
  receita_recorrente: 'acc-rec-gestao', receita_padrao: 'acc-rec-outras', despesa_padrao: 'acc-desp-outras',
};

export function journalStmts(DB, j, lines, user) {
  assertBalanced(lines);
  const id = uid();
  const stmts = [DB.prepare(
    `INSERT INTO fin_journals (id, event_key, kind, date, competence, description, source_type, source_id, reverses_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, j.event_key, j.kind, j.date, j.competence || j.date.slice(0, 7), String(j.description || '').slice(0, 200),
    j.source_type || null, j.source_id || null, j.reverses_id || null, user?.id || null, nowIso())];
  lines.forEach((l, i) => stmts.push(DB.prepare(
    'INSERT INTO fin_postings (id, journal_id, line, account_id, amount_cents, client_id, entry_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(uid(), id, i + 1, l.account_id, l.amount_cents, l.client_id || null, l.entry_id || null)));
  return { id, stmts };
}

// Estorno: mesmas linhas com sinal trocado, na mesma data e competência do original (corrige o fato).
export async function reversalStmts(DB, journalId, user, description) {
  const j = await DB.prepare('SELECT * FROM fin_journals WHERE id = ?').bind(journalId).first();
  if (!j) notFound();
  if (j.reverses_id) fail(409, 'Este lançamento já é um estorno.');
  const done = await DB.prepare('SELECT id FROM fin_journals WHERE reverses_id = ?').bind(journalId).first();
  if (done) return { id: done.id, stmts: [], repetido: true };
  const { results } = await DB.prepare('SELECT * FROM fin_postings WHERE journal_id = ? ORDER BY line').bind(journalId).all();
  return journalStmts(DB, {
    event_key: 'rev:' + journalId, kind: 'estorno', date: j.date, competence: j.competence,
    description: description || `Estorno: ${j.description}`, source_type: j.source_type, source_id: j.source_id, reverses_id: journalId,
  }, results.map((p) => ({ account_id: p.account_id, amount_cents: -p.amount_cents, client_id: p.client_id, entry_id: p.entry_id })), user);
}

// Executa um lote. Se a chave do evento já existe (outra aba ou clique repetido chegou antes), não faz nada.
export async function runBatch(DB, stmts) {
  if (!stmts.length) return true;
  try { await DB.batch(stmts); return true; } catch (x) {
    if (/UNIQUE/i.test(String(x?.message || x))) return false;
    throw x;
  }
}

// ---------- Contas ----------
export async function resultAccounts(DB) {
  const { results } = await DB.prepare('SELECT id, name, nature, role, aliases FROM fin_accounts WHERE dre IS NOT NULL AND active = 1').all();
  return results;
}
// Conta do resultado de um título: a escolhida no lançamento, ou a que tem o nome/apelido da categoria antiga.
export function accountForEntry(e, accounts) {
  if (e.account_id && accounts.some((a) => a.id === e.account_id)) return e.account_id;
  const nature = e.kind === 'receita' ? 'receita' : 'despesa';
  const cat = String(e.category || '').trim().toLowerCase();
  if (cat) {
    const hit = accounts.find((a) => a.nature === nature && (a.name.toLowerCase() === cat || a.aliases.toLowerCase().includes(`|${cat}|`)));
    if (hit) return hit.id;
  }
  if (nature === 'receita') return e.recurring_id ? ACC.receita_recorrente : ACC.receita_padrao;
  return ACC.despesa_padrao;
}

export async function cashAccount(DB, id, date) {
  const a = await DB.prepare('SELECT * FROM fin_accounts WHERE id = ?').bind(id).first();
  if (!a || !a.active || !['banco', 'transito'].includes(a.role)) fail(400, 'Escolha uma conta bancária ativa.');
  if (date && a.opening_date && date < a.opening_date) fail(400, `Esta conta é acompanhada a partir de ${a.opening_date.split('-').reverse().join('/')}. O que veio antes já está no saldo de abertura.`);
  return a;
}
export async function defaultCashAccount(DB, date) {
  const a = await DB.prepare("SELECT * FROM fin_accounts WHERE role = 'banco' AND active = 1 ORDER BY sort, created_at LIMIT 1").first();
  if (a && (!a.opening_date || !date || date >= a.opening_date)) return a.id;
  return ACC.transito;
}

// ---------- Reconhecimento das cobranças e contas no resultado ----------
export function accrualStmts(DB, e, accounts, user = null) {
  const acc = accountForEntry(e, accounts);
  const lines = e.kind === 'receita'
    ? [{ account_id: ACC.clientes, amount_cents: e.amount_cents, entry_id: e.id, client_id: e.client_id }, { account_id: acc, amount_cents: -e.amount_cents, entry_id: e.id, client_id: e.client_id }]
    : [{ account_id: acc, amount_cents: e.amount_cents, entry_id: e.id, client_id: e.client_id }, { account_id: ACC.fornecedores, amount_cents: -e.amount_cents, entry_id: e.id, client_id: e.client_id }];
  const j = journalStmts(DB, { event_key: `acc:${e.id}:${e.amount_cents}:${e.updated_at}`, kind: 'reconhecimento', date: e.competence + '-01', competence: e.competence,
    description: e.description, source_type: 'titulo', source_id: e.id }, lines, user);
  return [...j.stmts, DB.prepare('UPDATE fin_entries SET accrual_journal_id = ?, accrued_cents = ? WHERE id = ?').bind(j.id, e.amount_cents, e.id)];
}

// Cada título não cancelado entra no resultado quando o mês de competência chega. Se o valor muda ou o título é
// cancelado, o reconhecimento anterior é estornado e (se for o caso) refeito. Pagamentos antigos, feitos antes do
// livro existir, entram uma única vez na "Conta a identificar".
export async function syncLedger(env) {
  const DB = env.DB;
  const cur = todayLocal(env).slice(0, 7);
  const accounts = await resultAccounts(DB);
  for (let round = 0; round < 10; round++) {
    const { results } = await DB.prepare(
      `SELECT * FROM fin_entries WHERE (canceled_at IS NULL AND competence <= ? AND (accrual_journal_id IS NULL OR accrued_cents != amount_cents))
         OR (canceled_at IS NOT NULL AND accrual_journal_id IS NOT NULL) LIMIT 100`
    ).bind(cur).all();
    if (!results.length) break;
    for (const e of results) {
      const stmts = [];
      if (e.accrual_journal_id) stmts.push(...(await reversalStmts(DB, e.accrual_journal_id, null, `Estorno do reconhecimento: ${e.description}`)).stmts);
      if (!e.canceled_at) {
        stmts.push(...accrualStmts(DB, e, accounts));
      } else {
        stmts.push(DB.prepare('UPDATE fin_entries SET accrual_journal_id = NULL, accrued_cents = 0 WHERE id = ?').bind(e.id));
      }
      const ok = await runBatch(DB, stmts);
      if (!ok) return; // outra requisição está sincronizando ao mesmo tempo
    }
  }
  // Pagamentos registrados antes do livro (sem liquidação): entram uma vez na Conta a identificar.
  const { results: legacy } = await DB.prepare(
    `SELECT * FROM fin_entries e WHERE e.paid_at IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id WHERE a.entry_id = e.id AND s.reversed_at IS NULL) LIMIT 200`
  ).all();
  for (const e of legacy) {
    const paid = e.paid_cents ?? e.amount_cents;
    const baixa = Math.min(paid, e.amount_cents);
    await settle(env, null, {
      kind: e.kind === 'receita' ? 'recebimento' : 'pagamento', account_id: ACC.transito, date: e.paid_at, cash: paid, method: e.method || '',
      note: 'Pagamento registrado antes do livro', event_key: 'legacy:' + e.id,
      allocs: [{ entry_id: e.id, amount_cents: baixa, quitar: true, interest_cents: Math.max(0, paid - e.amount_cents) }],
    }, { legacy: true }).catch(() => {});
  }
}

// ---------- Recebimentos e pagamentos ----------
const PAID_SQL = (k) => `(SELECT COALESCE(SUM(${k}), 0) FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id WHERE a.entry_id = fin_entries.id AND s.reversed_at IS NULL)`;
export const recomputeStmt = (DB, entryId) => DB.prepare(
  `UPDATE fin_entries SET
     paid_cents = NULLIF(${PAID_SQL('a.amount_cents + a.interest_cents')}, 0),
     paid_at = CASE WHEN ${PAID_SQL('a.amount_cents + a.discount_cents')} >= amount_cents
       THEN (SELECT MAX(s.date) FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id WHERE a.entry_id = fin_entries.id AND s.reversed_at IS NULL) ELSE NULL END,
     method = COALESCE((SELECT s.method FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id WHERE a.entry_id = fin_entries.id AND s.reversed_at IS NULL ORDER BY s.date DESC, s.created_at DESC LIMIT 1), ''),
     updated_at = ?
   WHERE id = ?`
).bind(nowIso(), entryId);

export async function openOf(DB, entryId) {
  const r = await DB.prepare(
    `SELECT COALESCE(SUM(a.amount_cents + a.discount_cents), 0) AS baixado FROM fin_allocations a JOIN fin_settlements s ON s.id = a.settlement_id
     WHERE a.entry_id = ? AND s.reversed_at IS NULL`
  ).bind(entryId).first();
  return r?.baixado || 0;
}

// b: { kind, account_id, date, cash, fee, method, note, event_key, allocs: [{ entry_id, amount_cents, quitar, interest_cents }] }
export async function settle(env, user, b, opts = {}) {
  const r = await settleStmts(env, user, b, opts);
  if (r.repetido) return r;
  const ok = await runBatch(env.DB, r.stmts);
  if (!ok) { const again = await env.DB.prepare('SELECT id FROM fin_settlements WHERE event_key = ?').bind(b.event_key).first(); return { id: again?.id, repetido: true }; }
  delete r.stmts;
  return r;
}

// Monta (sem executar) o lote da liquidação. "virtual": títulos ainda não gravados que entram no mesmo lote.
export async function settleStmts(env, user, b, { legacy = false, virtual = [] } = {}) {
  const DB = env.DB;
  const today = todayLocal(env);
  const kind = b.kind === 'pagamento' ? 'pagamento' : 'recebimento';
  if (!b.event_key || String(b.event_key).length > 120) fail(400, 'Chave da operação ausente.');
  const dup = await DB.prepare('SELECT id FROM fin_settlements WHERE event_key = ?').bind(b.event_key).first();
  if (dup) return { id: dup.id, repetido: true };
  const date = isDate(b.date) ? b.date : today;
  if (date > today) fail(400, 'A data do pagamento não pode ser no futuro.');
  if (!legacy) await cashAccount(DB, b.account_id, date);
  if (!Array.isArray(b.allocs) || !b.allocs.length || b.allocs.length > 50) fail(400, 'Escolha o que foi pago.');
  const fee = Number(b.fee || 0);
  if (!Number.isInteger(fee) || fee < 0) fail(400, 'Taxa inválida.');
  const allocs = [];
  for (const a of b.allocs) {
    const e = virtual.find((v) => v.id === a.entry_id) || await DB.prepare('SELECT * FROM fin_entries WHERE id = ?').bind(a.entry_id).first();
    if (!e) fail(404, 'Cobrança não encontrada.');
    if (e.kind !== (kind === 'recebimento' ? 'receita' : 'despesa')) fail(400, 'Recebimento só baixa cobrança; pagamento só baixa conta a pagar.');
    if (e.canceled_at) fail(409, 'Este lançamento está cancelado. Reative antes de marcar como pago.');
    if (e.paid_at && !legacy) fail(409, 'Este lançamento já está pago.');
    if (allocs.some((x) => x.entry_id === e.id)) fail(400, 'A mesma cobrança aparece duas vezes.');
    const open = e.amount_cents - (virtual.includes(e) ? 0 : await openOf(DB, e.id));
    const amount = Number(a.amount_cents);
    if (!Number.isInteger(amount) || amount <= 0) fail(400, 'Informe quanto foi baixado de cada cobrança.');
    if (amount > open) fail(400, `O valor baixado passa do que está em aberto (${(open / 100).toFixed(2).replace('.', ',')}).`);
    const interest = Math.max(0, Number(a.interest_cents || 0));
    allocs.push({ entry_id: e.id, client_id: e.client_id, amount_cents: amount, discount_cents: a.quitar ? open - amount : 0, interest_cents: interest, description: e.description });
  }
  const interest = allocs.reduce((s, a) => s + a.interest_cents, 0);
  const baixa = allocs.reduce((s, a) => s + a.amount_cents, 0);
  const cash = b.cash === undefined ? (kind === 'recebimento' ? baixa + interest - fee : baixa + interest + fee) : Number(b.cash);
  if (!Number.isInteger(cash) || cash < 0) fail(400, 'Valor inválido.');
  let lines;
  try { lines = settlementLines({ kind, bank: b.account_id, cash, fee, interest, allocs, acc: ACC }); } catch (x) { fail(400, x.message); }
  const id = uid();
  const desc = (kind === 'recebimento' ? 'Recebimento: ' : 'Pagamento: ') + allocs.map((a) => a.description).join(', ');
  const j = journalStmts(DB, { event_key: 'set:' + b.event_key, kind: 'liquidacao', date, competence: date.slice(0, 7), description: desc, source_type: 'liquidacao', source_id: id }, lines, user);
  const methodName = ['pix', 'transferencia', 'dinheiro', 'cartao', 'boleto', 'outro'].includes(b.method) ? b.method : (legacy ? String(b.method || '') : 'pix');
  const stmts = [
    DB.prepare(`INSERT INTO fin_settlements (id, event_key, kind, account_id, date, cash_cents, fee_cents, interest_cents, method, note, journal_id, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, b.event_key, kind, b.account_id, date, cash, fee, interest, methodName, String(b.note || '').slice(0, 300), j.id, user?.id || null, nowIso()),
    ...allocs.map((a) => DB.prepare('INSERT INTO fin_allocations (id, settlement_id, entry_id, amount_cents, discount_cents, interest_cents) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid(), id, a.entry_id, a.amount_cents, a.discount_cents, a.interest_cents)),
    ...j.stmts,
  ];
  if (!legacy) stmts.push(...allocs.map((a) => recomputeStmt(DB, a.entry_id)));
  return { id, journal_id: j.id, cash, entries: allocs.map((a) => a.entry_id), stmts };
}

// Desfaz todos os recebimentos/pagamentos de um título (estorno rastreável). Se uma liquidação pagou outros títulos
// junto, eles também voltam a ficar em aberto.
export async function undoEntry(env, user, entryId) {
  const DB = env.DB;
  const { results } = await DB.prepare(
    `SELECT DISTINCT s.* FROM fin_settlements s JOIN fin_allocations a ON a.settlement_id = s.id WHERE a.entry_id = ? AND s.reversed_at IS NULL`
  ).bind(entryId).all();
  const touched = new Set([entryId]);
  const stmts = [];
  for (const s of results) {
    const r = await reversalStmts(DB, s.journal_id, user, null);
    stmts.push(...r.stmts, DB.prepare('UPDATE fin_settlements SET reversed_at = ?, reversal_journal_id = ? WHERE id = ?').bind(nowIso(), r.id, s.id));
    const { results: al } = await DB.prepare('SELECT entry_id FROM fin_allocations WHERE settlement_id = ?').bind(s.id).all();
    al.forEach((a) => touched.add(a.entry_id));
  }
  stmts.push(...[...touched].map((id) => recomputeStmt(DB, id)));
  await DB.batch(stmts);
  return { settlements: results.length, entries: [...touched] };
}
