// Banco de teste na memória com o mesmo jeito de usar do D1 (prepare, bind, first, all, run, batch), montado com as migrações de verdade.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(dir + f, 'utf8'));
  const exec = (sql, args) => {
    if (args.some((a) => a === undefined)) throw new Error('D1_TYPE_ERROR: undefined em ' + sql.slice(0, 80));
    if (args.length > 100) throw new Error('D1: mais de 100 parâmetros');
    const v = args.map((a) => (typeof a === 'boolean' ? Number(a) : a));
    const st = db.prepare(sql);
    const p = /\?\d/.test(sql) ? [Object.fromEntries(v.map((a, i) => [`?${i + 1}`, a]).filter(([k]) => new RegExp(`\\${k}(?!\\d)`).test(sql)))] : v;
    if (/^\s*(SELECT|WITH)/i.test(sql)) return { results: st.all(...p).map((r) => ({ ...r })), meta: { changes: 0 } };
    const r = st.run(...p);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  const make = (sql, args = []) => ({
    sql, args, bind: (...a) => make(sql, a),
    first: async (col) => { const r = exec(sql, args).results[0] ?? null; return col && r ? r[col] : r; },
    all: async () => exec(sql, args), run: async () => exec(sql, args),
  });
  return {
    raw: db, prepare: (sql) => make(sql),
    batch: async (list) => { db.exec('BEGIN'); try { const out = list.map((s) => exec(s.sql, s.args)); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  };
}
