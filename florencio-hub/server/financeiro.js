// Financeiro do Hub: mensalidades dos clientes (a receber), despesas da agência (a pagar),
// painel do mês e as faturas que o próprio cliente vê.
//
// Regras de acesso (sempre no servidor):
// - Só administradoras veem e mexem no financeiro. A equipe não vê nada.
// - O cliente vê só as próprias cobranças (receitas ligadas à conta dele), sem despesas e sem outros clientes.
// - Toda mudança fica registrada em fin_events (quem, o quê, quando), que não pode ser alterado nem apagado.
import { json, body, fail, notFound, forbidden, uid, nowIso, todayLocal, isDate, str } from './lib.js';
import { requireAdmin, requireUser } from './auth.js';
import { syncLedger, settle, undoEntry, defaultCashAccount } from './fin-ledger.js';
import { gestaoRoutes } from './fin-gestao.js';

const KINDS = ['receita', 'despesa'];
const METHODS = ['pix', 'transferencia', 'dinheiro', 'cartao', 'boleto', 'outro'];
const MAX_CENTS = 1_000_000_000; // R$ 10 milhões por lançamento
const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const pad = (n) => String(n).padStart(2, '0');

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const dueFor = (ym, day) => `${ym}-${pad(Math.min(day, lastDay(ym)))}`;

export function statusOf(e, today) {
  if (e.canceled_at) return 'cancelado';
  if (e.paid_at) return 'pago';
  return e.due_date < today ? 'atrasado' : 'aberto';
}

function cents(v, label = 'o valor') {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) fail(400, `Informe ${label} (maior que zero).`);
  if (n > MAX_CENTS) fail(400, `${label[0].toUpperCase() + label.slice(1)} está alto demais. Confira.`);
  return n;
}
const text = (v, max, label) => {
  const s = (str(v, max) || '').trim();
  if (label && !s) fail(400, `Informe ${label}.`);
  return s;
};

async function log(env, user, entity, entityId, action, detail = {}) {
  await env.DB.prepare('INSERT INTO fin_events (id, entity, entity_id, action, detail, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uid(), entity, entityId, action, JSON.stringify(detail), user?.id || null, nowIso()).run();
}

async function clientExists(env, id) {
  if (!id) return null;
  const c = await env.DB.prepare('SELECT id FROM clients WHERE id = ?').bind(id).first();
  if (!c) fail(400, 'Cliente não encontrado.');
  return c.id;
}

// ---------- Lançamentos dos fixos ----------
// Cria (uma vez só) as cobranças e contas dos fixos até o mês "through". O que já existe, inclusive o que foi
// cancelado, não é criado de novo.
export async function ensureEntries(env, through) {
  const DB = env.DB;
  const { results } = await DB.prepare(
    `SELECT * FROM fin_recurring WHERE start_month <= ? AND (generated_until IS NULL OR generated_until < ?)`
  ).bind(through, through).all();
  if (!results.length) return;
  const now = nowIso();
  const stmts = [];
  for (const r of results) {
    let from = r.generated_until ? addMonths(r.generated_until, 1) : r.start_month;
    if (from < r.start_month) from = r.start_month;
    const until = r.end_month && r.end_month < through ? r.end_month : through;
    const every = r.interval_months || 1;
    for (let ym = from, n = 0; ym <= until && n < 60; ym = addMonths(ym, 1), n++) {
      if (monthsBetween(r.start_month, ym) % every) continue; // anual, semestral...: só nos meses da cobrança
      stmts.push(DB.prepare(
        `INSERT OR IGNORE INTO fin_entries (id, kind, recurring_id, client_id, description, category, competence, due_date, amount_cents, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).bind(uid(), r.kind, r.id, r.client_id, r.description, r.category, ym, dueFor(ym, r.due_day), r.amount_cents, now, now));
    }
    stmts.push(DB.prepare('UPDATE fin_recurring SET generated_until = ? WHERE id = ?').bind(through, r.id));
  }
  for (let i = 0; i < stmts.length; i += 80) await DB.batch(stmts.slice(i, i + 80));
}

const horizon = (env) => addMonths(todayLocal(env).slice(0, 7), 3); // lança até 3 meses à frente (previsão)

function entryOut(e, today) {
  return {
    id: e.id, kind: e.kind, recurring_id: e.recurring_id, client_id: e.client_id, client_name: e.client_name || '',
    description: e.description, category: e.category, competence: e.competence, due_date: e.due_date,
    amount_cents: e.amount_cents, paid_at: e.paid_at, paid_cents: e.paid_cents, method: e.method, note: e.note,
    canceled_at: e.canceled_at, status: statusOf(e, today),
    parcial: !e.paid_at && !e.canceled_at && (e.paid_cents || 0) > 0,
  };
}

function cleanRecurring(b, old = {}) {
  const kind = old.kind || (KINDS.includes(b.kind) ? b.kind : fail(400, 'Tipo inválido.'));
  const start = b.start_month ?? old.start_month;
  if (!isMonth(start)) fail(400, 'Informe o mês de início.');
  const end = b.end_month === undefined ? old.end_month ?? null : (b.end_month || null);
  if (end !== null && !isMonth(end)) fail(400, 'Mês de término inválido.');
  if (end !== null && end < start) fail(400, 'O término não pode ser antes do início.');
  const day = Number(b.due_day ?? old.due_day);
  if (!Number.isInteger(day) || day < 1 || day > 31) fail(400, 'O dia de vencimento vai de 1 a 31.');
  const every = Number(b.interval_months ?? old.interval_months ?? 1);
  if (![1, 3, 6, 12].includes(every)) fail(400, 'Cobrança inválida: mensal, trimestral, semestral ou anual.');
  return {
    kind, interval_months: every, note: text(b.note ?? old.note, 300),
    client_id: b.client_id === undefined ? old.client_id ?? null : (b.client_id || null),
    description: text(b.description ?? old.description, 160, 'a descrição'),
    category: text(b.category ?? old.category, 60),
    amount_cents: cents(b.amount_cents ?? old.amount_cents),
    due_day: day, start_month: start, end_month: end,
  };
}

// ---------- Rotas ----------
export async function financeRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  if (!path.startsWith('/fin')) return null;
  const DB = env.DB;
  const today = todayLocal(env);
  let m;

  // Faturas do próprio cliente
  if (path === '/fin/minhas' && method === 'GET') {
    requireUser(user);
    if (user.role !== 'cliente' || !user.client_id) forbidden();
    await ensureEntries(env, horizon(env));
    const until = new Date(Date.parse(today + 'T12:00:00Z') + 40 * 864e5).toISOString().slice(0, 10);
    const { results } = await DB.prepare(
      `SELECT * FROM fin_entries WHERE kind = 'receita' AND client_id = ? AND canceled_at IS NULL AND due_date <= ?
       ORDER BY due_date DESC LIMIT 36`
    ).bind(user.client_id, until).all();
    const pix = await DB.prepare('SELECT pix_key, pix_name, note FROM fin_settings WHERE id = 1').first();
    return json({
      today,
      faturas: results.map((e) => {
        const o = entryOut(e, today);
        return { id: o.id, description: o.description, competence: o.competence, due_date: o.due_date, amount_cents: o.amount_cents, paid_at: o.paid_at, paid_cents: o.paid_cents, status: o.status, parcial: o.parcial };
      }),
      pix: pix || { pix_key: '', pix_name: '', note: '' },
    });
  }

  requireAdmin(user);
  const g = await gestaoRoutes(ctx);
  if (g) return g;

  // Painel completo de um mês
  if (path === '/fin' && method === 'GET') {
    const cur = today.slice(0, 7);
    const mes = isMonth(url.searchParams.get('mes')) ? url.searchParams.get('mes') : cur;
    const far = addMonths(cur, 12);
    let through = horizon(env);
    const want = addMonths(mes, 3);
    if (want > through) through = want > far ? far : want;
    await ensureEntries(env, through);
    await syncLedger(env);
    const first = addMonths(mes, -5), last = addMonths(mes, 3);
    const [entries, overdue, series, recurring, clients, pix] = await Promise.all([
      DB.prepare(`SELECT e.*, c.name AS client_name FROM fin_entries e LEFT JOIN clients c ON c.id = e.client_id
                  WHERE e.competence = ? ORDER BY e.due_date, e.description`).bind(mes).all(),
      DB.prepare(`SELECT e.*, c.name AS client_name FROM fin_entries e LEFT JOIN clients c ON c.id = e.client_id
                  WHERE e.canceled_at IS NULL AND e.paid_at IS NULL AND e.due_date < ? ORDER BY e.due_date`).bind(today).all(),
      DB.prepare(`SELECT competence, kind,
                    SUM(CASE WHEN canceled_at IS NULL THEN amount_cents ELSE 0 END) AS previsto,
                    SUM(CASE WHEN canceled_at IS NULL AND paid_at IS NOT NULL THEN COALESCE(paid_cents, amount_cents) ELSE 0 END) AS realizado
                  FROM fin_entries WHERE competence BETWEEN ? AND ? GROUP BY competence, kind`).bind(first, last).all(),
      DB.prepare(`SELECT r.*, c.name AS client_name FROM fin_recurring r LEFT JOIN clients c ON c.id = r.client_id
                  ORDER BY (r.end_month IS NOT NULL AND r.end_month < ?), r.kind, c.name, r.description`).bind(cur).all(),
      DB.prepare('SELECT id, name, contact_name, contact_phone, active FROM clients ORDER BY active DESC, name').all(),
      DB.prepare('SELECT pix_key, pix_name, note FROM fin_settings WHERE id = 1').first(),
    ]);
    const months = [];
    for (let ym = first; ym <= last; ym = addMonths(ym, 1)) {
      const row = (k) => series.results.find((s) => s.competence === ym && s.kind === k) || { previsto: 0, realizado: 0 };
      const r = row('receita'), d = row('despesa');
      months.push({ mes: ym, futuro: ym > cur, entrada_prevista: r.previsto, entrada: r.realizado, saida_prevista: d.previsto, saida: d.realizado });
    }
    return json({
      today, mes, atual: cur,
      lancamentos: entries.results.map((e) => entryOut(e, today)),
      atrasados: overdue.results.map((e) => entryOut(e, today)),
      meses: months,
      fixos: recurring.results.map((r) => ({ ...r, encerrado: !!(r.end_month && r.end_month < cur) })),
      clientes: clients.results,
      pix: pix || { pix_key: '', pix_name: '', note: '' },
    });
  }

  // Chave Pix
  if (path === '/fin/pix' && method === 'PUT') {
    const b = await body(request);
    const p = { pix_key: text(b.pix_key, 120), pix_name: text(b.pix_name, 120), note: text(b.note, 600) };
    await DB.prepare(`INSERT INTO fin_settings (id, pix_key, pix_name, note, updated_at, updated_by) VALUES (1, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET pix_key = excluded.pix_key, pix_name = excluded.pix_name, note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(p.pix_key, p.pix_name, p.note, nowIso(), user.id).run();
    await log(env, user, 'pix', '1', 'alterou', { pix_name: p.pix_name });
    return json({ pix: p });
  }

  // Fixos (mensalidades e despesas que se repetem)
  if (path === '/fin/fixos' && method === 'POST') {
    const r = cleanRecurring(await body(request));
    if (r.kind === 'receita' && !r.client_id) fail(400, 'Escolha o cliente da mensalidade.');
    await clientExists(env, r.client_id);
    const id = uid(), now = nowIso();
    await DB.prepare(`INSERT INTO fin_recurring (id, kind, client_id, description, category, amount_cents, due_day, interval_months, note, start_month, end_month, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, r.kind, r.client_id, r.description, r.category, r.amount_cents, r.due_day, r.interval_months, r.note, r.start_month, r.end_month, user.id, now, now).run();
    await log(env, user, 'fixo', id, 'criou', r);
    await ensureEntries(env, horizon(env));
    return json({ id });
  }

  if ((m = path.match(/^\/fin\/fixos\/([\w-]+)$/)) && method === 'PUT') {
    const old = await DB.prepare('SELECT * FROM fin_recurring WHERE id = ?').bind(m[1]).first();
    if (!old) notFound();
    const r = cleanRecurring(await body(request), old);
    if (r.kind === 'receita' && !r.client_id) fail(400, 'Escolha o cliente da mensalidade.');
    await clientExists(env, r.client_id);
    const now = nowIso(), cur = today.slice(0, 7);
    const end = r.end_month || '9999-12';
    await DB.batch([
      DB.prepare(`UPDATE fin_recurring SET client_id = ?, description = ?, category = ?, amount_cents = ?, due_day = ?, interval_months = ?, note = ?, start_month = ?, end_month = ?,
                  generated_until = NULL, updated_at = ? WHERE id = ?`)
        .bind(r.client_id, r.description, r.category, r.amount_cents, r.due_day, r.interval_months, r.note, r.start_month, r.end_month, now, old.id),
      // Fora do período: cancela o que ainda não foi pago.
      DB.prepare(`UPDATE fin_entries SET canceled_at = ?, cancel_reason = 'fora_do_periodo', updated_at = ?
                  WHERE recurring_id = ? AND paid_at IS NULL AND COALESCE(paid_cents, 0) = 0 AND canceled_at IS NULL AND (competence < ? OR competence > ?)`)
        .bind(now, now, old.id, r.start_month, end),
      // De volta ao período (ex.: término adiado): reativa o que foi cancelado por estar fora.
      DB.prepare(`UPDATE fin_entries SET canceled_at = NULL, cancel_reason = NULL, updated_at = ?
                  WHERE recurring_id = ? AND cancel_reason = 'fora_do_periodo' AND competence >= ? AND competence <= ?`)
        .bind(now, old.id, r.start_month, end),
      // Meses que não têm cobrança nessa periodicidade (ex.: anual) e ainda não foram pagos saem.
      DB.prepare(
        `UPDATE fin_entries SET canceled_at = ?, cancel_reason = 'fora_do_periodo', updated_at = ?
         WHERE recurring_id = ? AND paid_at IS NULL AND COALESCE(paid_cents, 0) = 0 AND canceled_at IS NULL AND competence >= ?
           AND ((CAST(substr(competence,1,4) AS INTEGER) * 12 + CAST(substr(competence,6,2) AS INTEGER)) - (? * 12 + ?)) % ? != 0`)
        .bind(now, now, old.id, today.slice(0, 7), Number(r.start_month.slice(0, 4)), Number(r.start_month.slice(5, 7)), r.interval_months),
    ]);
    // Do mês atual em diante, o que está em aberto passa a seguir o novo valor, dia e descrição.
    const { results: open } = await DB.prepare(
      `SELECT id, competence FROM fin_entries WHERE recurring_id = ? AND paid_at IS NULL AND COALESCE(paid_cents, 0) = 0 AND canceled_at IS NULL AND competence >= ?`
    ).bind(old.id, cur).all();
    const ups = open.map((e) => DB.prepare(`UPDATE fin_entries SET client_id = ?, description = ?, category = ?, amount_cents = ?, due_date = ?, updated_at = ? WHERE id = ?`)
      .bind(r.client_id, r.description, r.category, r.amount_cents, dueFor(e.competence, r.due_day), now, e.id));
    for (let i = 0; i < ups.length; i += 80) await DB.batch(ups.slice(i, i + 80));
    await log(env, user, 'fixo', old.id, 'alterou', r);
    await ensureEntries(env, horizon(env));
    return json({ ok: true });
  }

  // Lançamento avulso (cobrança extra ou despesa do dia)
  if (path === '/fin/lancamentos' && method === 'POST') {
    const b = await body(request);
    const kind = KINDS.includes(b.kind) ? b.kind : fail(400, 'Tipo inválido.');
    if (!isDate(b.due_date)) fail(400, 'Informe o vencimento.');
    const e = {
      kind, client_id: await clientExists(env, b.client_id || null),
      description: text(b.description, 160, 'a descrição'), category: text(b.category, 60),
      competence: isMonth(b.competence) ? b.competence : b.due_date.slice(0, 7),
      due_date: b.due_date, amount_cents: cents(b.amount_cents), note: text(b.note, 600),
    };
    const id = uid(), now = nowIso();
    await DB.prepare(`INSERT INTO fin_entries (id, kind, client_id, description, category, competence, due_date, amount_cents, note, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, e.kind, e.client_id, e.description, e.category, e.competence, e.due_date, e.amount_cents, e.note, user.id, now, now).run();
    await log(env, user, 'lancamento', id, 'criou', e);
    let paid = false;
    if (b.pago) { await pay(env, user, id, { paid_at: b.paid_at || today, method: b.method }, today); paid = true; }
    return json({ id, paid });
  }

  if ((m = path.match(/^\/fin\/lancamentos\/([\w-]+)(?:\/(pagar|desfazer|cancelar|reativar))?$/))) {
    const e = await DB.prepare('SELECT * FROM fin_entries WHERE id = ?').bind(m[1]).first();
    if (!e) notFound();
    const action = m[2];
    const now = nowIso();

    if (!action && method === 'PUT') {
      const b = await body(request);
      const f = { description: text(b.description ?? e.description, 160, 'a descrição'), category: text(b.category ?? e.category, 60), note: text(b.note ?? e.note, 600) };
      if (b.versao && b.versao !== e.updated_at) fail(409, 'Este lançamento foi alterado em outra tela. Recarregue antes de salvar.');
      if (!e.paid_at && !(e.paid_cents > 0)) {
        f.amount_cents = cents(b.amount_cents ?? e.amount_cents);
        f.due_date = isDate(b.due_date) ? b.due_date : e.due_date;
      } else if ((b.amount_cents !== undefined && Number(b.amount_cents) !== e.amount_cents) || (b.due_date && b.due_date !== e.due_date)) {
        fail(409, e.paid_at ? 'Este lançamento já foi pago. Desfaça o pagamento para mudar valor ou vencimento.' : 'Este lançamento já tem pagamento parcial. Desfaça o pagamento para mudar valor ou vencimento.');
      }
      if (!e.recurring_id && b.client_id !== undefined) f.client_id = await clientExists(env, b.client_id || null);
      const sets = Object.keys(f).map((k) => `${k} = ?`).join(', ');
      await DB.prepare(`UPDATE fin_entries SET ${sets}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), now, e.id).run();
      await log(env, user, 'lancamento', e.id, 'alterou', f);
      return json({ ok: true });
    }
    if (method !== 'POST') return null;
    if (action === 'pagar') {
      await pay(env, user, e.id, await body(request), today);
      return json({ ok: true });
    }
    if (action === 'desfazer') {
      if (!e.paid_at && !(e.paid_cents > 0)) fail(409, 'Este lançamento não está pago.');
      await syncLedger(env); // pagamentos antigos entram no livro antes de serem estornados
      const r = await undoEntry(env, user, e.id);
      await log(env, user, 'lancamento', e.id, 'desfez pagamento', { paid_at: e.paid_at, paid_cents: e.paid_cents, liquidacoes: r.settlements, outros: r.entries.filter((x) => x !== e.id) });
      return json({ ok: true, outros: r.entries.filter((x) => x !== e.id) });
    }
    if (action === 'cancelar') {
      if (e.paid_at || e.paid_cents > 0) fail(409, 'Este lançamento já tem pagamento. Desfaça o pagamento antes de cancelar.');
      if (e.canceled_at) return json({ ok: true });
      await DB.prepare("UPDATE fin_entries SET canceled_at = ?, cancel_reason = 'manual', updated_at = ? WHERE id = ?").bind(now, now, e.id).run();
      await log(env, user, 'lancamento', e.id, 'cancelou');
      return json({ ok: true });
    }
    if (action === 'reativar') {
      if (!e.canceled_at) return json({ ok: true });
      await DB.prepare('UPDATE fin_entries SET canceled_at = NULL, cancel_reason = NULL, updated_at = ? WHERE id = ?').bind(now, e.id).run();
      await log(env, user, 'lancamento', e.id, 'reativou');
      return json({ ok: true });
    }
  }

  // Histórico de um lançamento ou fixo
  if ((m = path.match(/^\/fin\/historico\/([\w-]+)$/)) && method === 'GET') {
    const { results } = await DB.prepare(
      `SELECT ev.action, ev.detail, ev.created_at, u.name AS user_name FROM fin_events ev LEFT JOIN users u ON u.id = ev.user_id
       WHERE ev.entity_id = ? ORDER BY ev.created_at DESC LIMIT 50`
    ).bind(m[1]).all();
    return json({ eventos: results });
  }

  return null;
}

// "Recebi" / "Paguei" de uma cobrança: vira uma liquidação no livro. Valor menor que o aberto quita com desconto;
// maior entra como juros. Sem conta escolhida, usa a primeira conta bancária (ou a Conta a identificar).
async function pay(env, user, id, b, today) {
  const e = await env.DB.prepare('SELECT * FROM fin_entries WHERE id = ?').bind(id).first();
  if (!e) notFound();
  if (e.canceled_at) fail(409, 'Este lançamento está cancelado. Reative antes de marcar como pago.');
  if (e.paid_at) fail(409, 'Este lançamento já está pago.');
  const paidAt = isDate(b.paid_at) ? b.paid_at : today;
  if (paidAt > today) fail(400, 'A data do pagamento não pode ser no futuro.');
  await syncLedger(env);
  const open = e.amount_cents - (e.paid_cents || 0);
  const paid = b.paid_cents === undefined || b.paid_cents === null || b.paid_cents === '' ? open : cents(b.paid_cents, 'o valor pago');
  const methodName = METHODS.includes(b.method) ? b.method : 'pix';
  const account = b.account_id || await defaultCashAccount(env.DB, paidAt);
  const r = await settle(env, user, {
    kind: e.kind === 'receita' ? 'recebimento' : 'pagamento', account_id: account, date: paidAt, cash: paid, method: methodName,
    event_key: /^[\w:-]{8,100}$/.test(String(b.chave || '')) ? String(b.chave) : uid(),
    allocs: [{ entry_id: e.id, amount_cents: Math.min(paid, open), quitar: b.quitar !== false, interest_cents: Math.max(0, paid - open) }],
  });
  if (!r.repetido) await log(env, user, 'lancamento', e.id, 'marcou como pago', { paid_at: paidAt, paid_cents: paid, method: methodName, account_id: account });
}

// O cliente tem cobranças? (mostra o item "Faturas" no menu dele)
export async function clientHasInvoices(env, clientId) {
  if (!clientId) return false;
  try {
    const r = await env.DB.prepare("SELECT 1 AS ok FROM fin_entries WHERE kind = 'receita' AND client_id = ? AND canceled_at IS NULL LIMIT 1").bind(clientId).first();
    if (r) return true;
    const f = await env.DB.prepare("SELECT 1 AS ok FROM fin_recurring WHERE kind = 'receita' AND client_id = ? LIMIT 1").bind(clientId).first();
    return !!f;
  } catch { return false; }
}
