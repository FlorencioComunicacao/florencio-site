// Importação inteligente de planejamento: compara os CSVs com o calendário do cliente, mostra a prévia
// (sem gravar nada) e, só depois da confirmação na tela, grava tudo de uma vez (transação).
import { fail, notFound, forbidden, json, body, uid, nowIso, addDays, weekday, sha256 } from './lib.js';
import { requireTeam, canSeeClient } from './auth.js';
import { afterChange } from './data.js';
import { KINDS, norm, core, near, readFiles, classify } from './planilha.js';
import { getAgency } from './agencia.js';

const MAX_NOTES = 2000;       // limite da observação das tarefas no Hub
const MAX_BRIEFING = 20000;
const FORMAT_LABEL = { reel: 'Reel', stories: 'Stories', carrossel: 'Carrossel', post: 'Post', video: 'Vídeo', outro: 'Outro' };
const SIDES = ['equipe', 'cliente', 'ambos'];
const sideLabel = (a) => ({ equipe: a.curto, cliente: 'cliente', ambos: `${a.curto} e cliente` });
const brDate = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

// Curto, só para perceber se o registro mudou entre a prévia e a confirmação.
function mark(text) {
  let x = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { x ^= text.charCodeAt(i); x = Math.imul(x, 0x01000193); }
  return (x >>> 0).toString(36);
}

// ---------- Responsáveis ----------
// side: equipe (tarefa interna da agência) | cliente (tarefa no painel do cliente) | ambos (um registro só, para os dois)
function suggestMapping(names, ctx) {
  const first = (s) => norm(s).split(' ')[0] || '';
  const clientNames = [ctx.client.name, ctx.client.contact_name, ...ctx.clientUsers.map((u) => u.name)].filter(Boolean);
  return names.map((name) => {
    const n = norm(name);
    const base = { name, assignee_id: ctx.defaultAssignee, visible_client: false };
    const ag = norm(ctx.agency?.curto || ''); // nome curto da agência (ex.: "florencio")
    const isAg = (x) => ag && (x === ag || x.startsWith(ag + ' '));
    if (/^(ambos|todos|agencia e)\b/.test(n) || (isAg(n) && / e /.test(n))) return { ...base, side: 'ambos', visible_client: true };
    if (/^(agencia|equipe)\b/.test(n) || isAg(n)) return { ...base, side: 'equipe' };
    const member = ctx.team.find((u) => norm(u.name) === n || first(u.name) === n);
    if (member) return { ...base, side: 'equipe', assignee_id: member.id };
    if (/^cliente\b/.test(n) || clientNames.some((c) => norm(c) === n || near(first(c), first(name)))) return { ...base, side: 'cliente', assignee_id: null, visible_client: true };
    return { ...base, side: '', assignee_id: null }; // precisa ser definido na tela
  });
}

function buildMapping(names, given, ctx) {
  return suggestMapping(names, ctx).map((s) => {
    const g = Array.isArray(given) ? given.find((x) => x && x.name === s.name) : null;
    if (!g) return s;
    const side = SIDES.includes(g.side) ? g.side : '';
    return {
      name: s.name, side,
      assignee_id: side === 'cliente' || !side ? null : (ctx.team.some((u) => u.id === g.assignee_id) ? g.assignee_id : null),
      visible_client: side === 'equipe' ? !!g.visible_client : side !== '',
    };
  });
}

// ---------- O que já existe no Hub para este cliente ----------
async function loadContext(env, user, clientId, from, to) {
  const DB = env.DB;
  const lo = addDays(from, -31), hi = addDays(to, 31);
  const [client, users, tasks, contents, routines, items, imports] = await DB.batch([
    DB.prepare('SELECT id, name, contact_name, active FROM clients WHERE id = ?').bind(clientId),
    DB.prepare("SELECT id, name, role, client_id FROM users WHERE active = 1 AND deleted_at IS NULL AND (role IN ('admin', 'equipe') OR client_id = ?) ORDER BY name").bind(clientId),
    DB.prepare('SELECT * FROM tasks WHERE client_id = ? AND due_date BETWEEN ? AND ?').bind(clientId, lo, hi),
    DB.prepare('SELECT id, title, format, status, briefing, publish_at, publish_end, assignee_id, import_id FROM contents WHERE client_id = ? AND deleted_at IS NULL AND publish_at IS NOT NULL AND substr(publish_at, 1, 10) BETWEEN ? AND ?').bind(clientId, lo, hi),
    DB.prepare('SELECT * FROM routines WHERE client_id = ? AND active = 1').bind(clientId),
    DB.prepare(`SELECT i.id, i.source_key, i.target_type, i.target_id, i.after_json, p.created_at FROM plan_import_items i JOIN plan_imports p ON p.id = i.import_id
      WHERE i.client_id = ? AND i.undone = 0`).bind(clientId),
    DB.prepare('SELECT id, files, created_at, status FROM plan_imports WHERE client_id = ? ORDER BY created_at DESC LIMIT 60').bind(clientId),
  ]);
  const c = client.results[0];
  if (!c) notFound();
  const team = users.results.filter((u) => u.role !== 'cliente').map((u) => ({ id: u.id, name: u.name }));

  // Responsável padrão na agência: quem mais aparece nas atividades deste cliente; senão, quem está importando.
  const count = {};
  for (const x of [...tasks.results, ...contents.results]) if (x.assignee_id) count[x.assignee_id] = (count[x.assignee_id] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).map(([id]) => id).find((id) => team.some((u) => u.id === id));

  const records = [
    ...tasks.results.map((t) => ({
      type: 'task', id: t.id, ref: `task:${t.id}`, title: t.title, date: t.due_date, start: t.due_time || '', end: t.due_time_end || '', desc: t.notes || '',
      status: t.status, side: t.shared ? 'ambos' : t.side, kind: t.kind || '', routine: !!t.routine_id, raw: t,
    })),
    ...contents.results.map((x) => ({
      type: 'content', id: x.id, ref: `content:${x.id}`, title: x.title, date: x.publish_at.slice(0, 10), start: x.publish_at.slice(11, 16), end: x.publish_end || '', desc: x.briefing || '',
      status: x.status, side: 'equipe', format: x.format, routine: false, raw: x,
    })),
  ];
  // Ocorrências de rotina que ainda não viraram tarefa (o Hub só cria as dos próximos 14 dias).
  const have = new Set(tasks.results.filter((t) => t.routine_id).map((t) => `${t.routine_id}|${t.occurrence_date}`));
  for (const r of routines.results) {
    const days = r.weekdays.split(',').map(Number);
    const a = r.start_date > from ? r.start_date : from;
    const b = r.end_date && r.end_date < to ? r.end_date : to;
    for (let d = a; d <= b; d = addDays(d, 1)) {
      if (!days.includes(weekday(d)) || have.has(`${r.id}|${d}`)) continue;
      records.push({
        type: 'task', id: null, ref: `routine:${r.id}:${d}`, title: r.title, date: d, start: r.time || '', end: '', desc: '', status: 'aberta',
        side: r.side || 'equipe', kind: '', routine: true, virtual: true, raw: r,
      });
    }
  }
  return {
    client: c, team, clientUsers: users.results.filter((u) => u.role === 'cliente'), defaultAssignee: top || user.id,
    records, prior: new Map(items.results.map((i) => [i.source_key, i])), imports: imports.results,
    agency: await getAgency(env),
  };
}

// ---------- Análise (não grava nada) ----------
// Tarefa só da agência, no Hub e no arquivo: quem vê é o que está marcado em "Responsáveis".
const ownTask = (row, rec) => rec.type === 'task' && rec.side === 'equipe' && row.side === 'equipe';
const publicRecord = (r) => r && {
  ref: r.ref, type: r.type, id: r.id, title: r.title, date: r.date, start: r.start, end: r.end, desc: r.desc, status: r.status, side: r.side, format: r.format || null, routine: r.routine,
  seen: mark([r.title, r.date, r.start, r.end, r.desc, r.status, r.format].join('|')),
};

async function analyze(env, user, b) {
  if (!b.client_id || !canSeeClient(user, b.client_id)) fail(400, 'Escolha o cliente.');
  const { rows, info } = readFiles(b.files);
  const dates = rows.map((r) => r.iso).filter(Boolean).sort();
  if (!dates.length) fail(400, 'Nenhuma linha tem data válida. Use o formato dia/mês/ano, como 14/12/2026.');
  const period = { from: dates[0], to: dates[dates.length - 1] };
  if ((Date.parse(period.to) - Date.parse(period.from)) / 86400e3 > 400) fail(400, `O período vai de ${brDate(period.from)} a ${brDate(period.to)}. Confira os anos: o limite é de 13 meses por importação.`);

  const ctx = await loadContext(env, user, b.client_id, period.from, period.to);
  const mapping = buildMapping([...new Set(rows.map((r) => r.resp).filter(Boolean))], b.mapping, ctx);
  const accepted = Array.isArray(b.accept_clients) ? b.accept_clients : [];
  const clientNames = [...new Set(rows.map((r) => r.client).filter(Boolean))].map((name) => {
    const a = norm(name), c = norm(ctx.client.name);
    return { name, match: a === c || a.startsWith(c + ' ') || c.startsWith(a + ' ') || accepted.includes(name) };
  });
  const kinds = b.kinds && typeof b.kinds === 'object' ? b.kinds : {};

  const byDate = new Map();
  for (const r of ctx.records) { if (!byDate.has(r.date)) byDate.set(r.date, []); byDate.get(r.date).push(r); }
  const onDay = (d) => byDate.get(d) || [];

  // 1. Validação de cada linha
  const seenKeys = new Set();
  const out = rows.map((r, i) => {
    const side = mapping.find((m) => m.name === r.resp)?.side || '';
    const auto = classify(r.title || r.original, side);
    const kind = KINDS[kinds[i]] ? kinds[i] : auto;
    const row = {
      i, file: r.file, line: r.line, mode: r.original ? 'atualizar' : 'incluir', date: r.iso, start: r.t0 || '', end: r.t1 || '', resp: r.resp, side,
      title: r.title, original: r.original, desc: r.desc, kind, target: KINDS[kind].format && side !== 'cliente' ? 'content' : 'task',
      state: '', reason: '', notes: [], options: [], action: '', current: null,
    };
    const max = row.target === 'content' ? MAX_BRIEFING : MAX_NOTES;
    const error = !r.iso ? (r.date ? `Data inválida: "${r.date}". Use dia/mês/ano.` : 'Falta a data.')
      : r.t0 === null ? `Horário de início inválido: "${r.start}".`
        : r.t1 === null ? `Horário de fim inválido: "${r.end}".`
          : r.t1 && !r.t0 ? 'Há horário de fim, mas falta o de início.'
            : r.t0 && r.t1 && r.t1 <= r.t0 ? `O fim (${r.t1}) vem antes do início (${r.t0}).`
              : !r.title ? 'Falta o título proposto.'
                : r.title.length > 200 ? 'O título passa de 200 caracteres.'
                  : !r.resp ? 'Falta o responsável.'
                    : !side ? `Defina quem é "${r.resp}" no mapeamento de responsáveis.`
                      : !r.client ? 'Falta o cliente.'
                        : !clientNames.find((c) => c.name === r.client).match ? `Esta linha é do cliente "${r.client}", não de ${ctx.client.name}.`
                          : r.desc.length > max ? `A descrição passa de ${max.toLocaleString('pt-BR')} caracteres.` : '';
    if (error) { row.state = 'erro'; row.reason = error; return row; }
    row.key = [r.iso, row.start, norm(r.resp), norm(r.original), norm(r.title)].join('|');
    if (seenKeys.has(row.key)) { row.state = 'duplicado'; row.reason = 'Linha repetida nos arquivos enviados.'; }
    seenKeys.add(row.key);
    return row;
  });

  // 2. Comparação com o calendário
  const SKIP = { value: 'skip', label: 'Não importar' };
  const CREATE = { value: 'create', label: 'Incluir como nova' };
  const targeted = new Set(); // registros que linhas de atualização já tratam
  const describe = (rec) => `${rec.title}${rec.start ? ` (${rec.start})` : ''}`;
  const optUpdate = (rec, label) => ({ value: `update:${rec.ref}`, label });
  const conflict = (row, reason, options, current = null) => { Object.assign(row, { state: 'conflito', reason, options, action: '', current: publicRecord(current) }); };
  const duplicate = (row, reason, rec) => { Object.assign(row, { state: 'duplicado', reason, current: publicRecord(rec) }); targeted.add(rec.ref); };
  const same = (row, rec) => rec.title === row.title && (!row.desc || rec.desc === row.desc) && (!row.start || rec.start === row.start) && (!row.end || rec.end === row.end);

  // Linha que já foi importada antes: nunca duplica.
  const already = (row) => {
    const it = ctx.prior.get(row.key);
    if (!it) return false;
    const when = brDate(it.created_at.slice(0, 10));
    const rec = ctx.records.find((r) => r.type === it.target_type && r.id === it.target_id);
    if (!rec) {
      conflict(row, `Já importada em ${when}, e depois removida ou levada para outro período.`, [SKIP, { value: 'create', label: 'Incluir de novo' }]);
      return true;
    }
    targeted.add(rec.ref);
    const after = JSON.parse(it.after_json);
    const [desc, end] = rec.type === 'task' ? [after.notes, after.due_time_end] : [after.briefing, after.publish_end];
    if ((!row.desc || desc === row.desc) && (!row.end || end === row.end)) duplicate(row, `Já importada em ${when}. Nada a fazer.`, rec);
    else conflict(row, `Já importada em ${when}, mas o arquivo agora traz outra descrição ou horário.`, [optUpdate(rec, 'Atualizar com o arquivo novo'), SKIP], rec);
    return true;
  };

  // MODO 1: atualizar atividades existentes (cliente + data + título original; horário, responsável e tipo desempatam).
  for (const row of out) {
    if (row.state || row.mode !== 'atualizar' || already(row)) continue;
    const want = norm(row.original);
    let found = onDay(row.date).filter((r) => norm(r.title) === want);
    for (const test of [(r) => row.start && r.start === row.start, (r) => r.side === row.side, (r) => r.type === row.target]) {
      if (found.length > 1 && found.some(test)) found = found.filter(test);
    }
    if (found.length > 1) {
      conflict(row, `Há ${found.length} atividades chamadas "${row.original}" neste dia.`, [...found.map((r) => optUpdate(r, `Atualizar: ${describe(r)}`)), SKIP]);
      continue;
    }
    if (!found.length) {
      const done = onDay(row.date).find((r) => norm(r.title) === norm(row.title));
      if (done && same(row, done)) { duplicate(row, 'A atividade já está com este título, horário e descrição.', done); continue; }
      if (done) { conflict(row, `"${row.original}" não está neste dia, mas existe "${done.title}".`, [optUpdate(done, `Atualizar: ${describe(done)}`), CREATE, SKIP], done); continue; }
      const other = ctx.records.filter((r) => !r.routine && norm(r.title) === want).slice(0, 3);
      if (other.length) conflict(row, `"${row.original}" está em outra data no Hub: ${other.map((r) => brDate(r.date)).join(', ')}.`, [...other.map((r) => optUpdate(r, `Atualizar a de ${brDate(r.date)} (a data não muda)`)), CREATE, SKIP], other.length === 1 ? other[0] : null);
      else conflict(row, `Não encontrei "${row.original}" em ${brDate(row.date)}.`, [CREATE, SKIP]);
      continue;
    }
    const rec = found[0];
    const wantFormat = KINDS[row.kind].format;
    if (rec.status === 'feita') row.notes.push('Já concluída: a conclusão será mantida.');
    if (rec.routine) row.notes.push('Tarefa recorrente: só a ocorrência deste dia muda.');
    if (rec.desc && row.desc && rec.desc !== row.desc) row.notes.push('A descrição atual será substituída.');
    if (ownTask(row, rec)) {
      const show = mapping.find((m) => m.name === row.resp).visible_client;
      if (show !== !!rec.raw.visible_client) row.notes.push(show ? 'O cliente passa a ver esta tarefa.' : 'Hoje o cliente vê esta tarefa; passa a ser só da agência.');
    }
    if (same(row, rec) && !(rec.type === 'content' && wantFormat && wantFormat !== rec.format)) { duplicate(row, 'Nada muda: o Hub já está igual ao arquivo.', rec); continue; }
    targeted.add(rec.ref);
    if (rec.status === 'pulada') conflict(row, 'Esta ocorrência foi pulada no Hub.', [optUpdate(rec, 'Atualizar mesmo assim (continua pulada)'), SKIP], rec);
    else if (rec.type === 'content' && !['ideia', 'producao'].includes(rec.status)) {
      conflict(row, 'O conteúdo já passou da produção. Mudar o título ou o horário pode exigir nova aprovação do cliente.', [optUpdate(rec, 'Atualizar mesmo assim'), SKIP], rec);
    } else if (rec.type === 'content' && wantFormat && wantFormat !== rec.format) {
      conflict(row, `O formato muda de ${FORMAT_LABEL[rec.format]} para ${FORMAT_LABEL[wantFormat]}.`, [
        { value: `update:${rec.ref}:format`, label: `Atualizar e mudar para ${FORMAT_LABEL[wantFormat]}` }, optUpdate(rec, `Atualizar e manter ${FORMAT_LABEL[rec.format]}`), SKIP], rec);
    } else if (row.side !== 'ambos' && rec.side !== 'ambos' && rec.side !== row.side) {
      conflict(row, `No Hub a atividade é de ${sideLabel(ctx.agency)[rec.side]}; no arquivo, de ${sideLabel(ctx.agency)[row.side]}.`, [optUpdate(rec, 'Atualizar e manter o responsável do Hub'), SKIP], rec);
    } else Object.assign(row, { state: 'atualizar', action: `update:${rec.ref}`, current: publicRecord(rec) });
  }
  // Duas linhas não podem alterar o mesmo registro.
  const owner = new Map();
  for (const row of out) {
    if (row.state !== 'atualizar') continue;
    if (owner.has(row.action)) conflict(row, `A linha ${owner.get(row.action)} já atualiza esta mesma atividade.`, [CREATE, SKIP]);
    else owner.set(row.action, row.line);
  }

  // MODO 2: incluir novas, conferindo o que já existe e as rotinas do dia.
  for (const row of out) {
    if (row.state || row.mode !== 'incluir' || already(row)) continue;
    const day = onDay(row.date).filter((r) => r.status !== 'pulada');
    const free = day.filter((r) => !targeted.has(r.ref));
    const equal = day.filter((r) => r.type === row.target && (norm(r.title) === norm(row.title) || (r.type === 'content' && core(r.title) === core(row.title))));
    const exact = equal.find((r) => !r.start || !row.start || r.start === row.start);
    if (exact) { duplicate(row, `Já existe no Hub: ${describe(exact)}.`, exact); continue; }
    const loose = equal.find((r) => free.includes(r));
    if (loose) { conflict(row, `Já existe "${describe(loose)}" neste dia, em outro horário.`, [optUpdate(loose, 'Atualizar a existente'), CREATE, SKIP], loose); continue; }
    if (row.target === 'task') {
      const routine = free.find((r) => r.routine && r.side === row.side && row.start && (r.start === row.start || (!r.start && classify(r.title, r.side) === row.kind)));
      if (routine) { conflict(row, `Pode repetir a rotina "${describe(routine)}", que já acontece neste dia.`, [optUpdate(routine, 'Atualizar a ocorrência da rotina'), CREATE, SKIP], routine); continue; }
    } else {
      const alike = free.filter((r) => r.type === 'content' && r.format === KINDS[row.kind].format);
      const slot = alike.find((r) => r.start === row.start);
      if (slot) { conflict(row, `Já há outro conteúdo no mesmo formato e horário: "${slot.title}".`, [optUpdate(slot, 'Atualizar o existente'), CREATE, SKIP], slot); continue; }
      if (alike.length) row.notes.push(`No mesmo dia já há "${alike[0].title}".`);
    }
    row.state = 'novo'; row.action = 'create';
  }

  for (const f of info) {
    f.sha256 = await sha256(f.text);
    const before = ctx.imports.find((p) => p.status === 'concluida' && JSON.parse(p.files).some((x) => x.sha256 === f.sha256));
    f.imported_at = before ? before.created_at : null;
    delete f.text;
  }
  const count = (s) => out.filter((r) => r.state === s).length;
  const tally = (key) => out.reduce((o, r) => { o[r[key] || ''] = (o[r[key] || ''] || 0) + 1; return o; }, {});
  return {
    ctx, rows: out, info, mapping, clientNames, period,
    summary: {
      total: out.length, novos: count('novo'), atualizar: count('atualizar'), duplicados: count('duplicado'), conflitos: count('conflito'), erros: count('erro'),
      por_responsavel: tally('resp'), por_tipo: tally('kind'), periodo: period,
    },
  };
}

// ---------- Gravação ----------
// Uma instrução por tabela, com as linhas em JSON: tudo cabe numa única transação, mesmo com centenas de atividades.
const TASK_COLS = ['id', 'routine_id', 'occurrence_date', 'client_id', 'title', 'due_date', 'due_time', 'due_time_end', 'assignee_id', 'side', 'visible_client', 'shared', 'kind', 'notes', 'import_id', 'created_at'];
const TASK_EDIT = ['title', 'due_time', 'due_time_end', 'visible_client', 'shared', 'kind', 'notes', 'import_id'];
const CONTENT_COLS = ['id', 'client_id', 'title', 'format', 'status', 'briefing', 'assignee_id', 'publish_at', 'publish_end', 'import_id', 'created_by', 'created_at', 'updated_at'];
const CONTENT_EDIT = ['title', 'format', 'briefing', 'publish_at', 'publish_end', 'import_id'];
const ITEM_COLS = ['id', 'import_id', 'client_id', 'action', 'target_type', 'target_id', 'source_key', 'before_json', 'after_json'];
const HISTORY_COLS = ['id', 'content_id', 'user_id', 'action', 'detail', 'created_at'];
const only = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
const fromJson = (cols) => cols.map((c) => `json_extract(value, '$.${c}') AS ${c}`).join(', ');

const insertMany = (DB, table, cols, rows) => DB.prepare(`INSERT INTO ${table} (${cols.join(', ')}) SELECT ${fromJson(cols)} FROM json_each(?)`).bind(JSON.stringify(rows));
function updateMany(DB, table, cols, rows, clientId, now) {
  const stamp = table === 'contents';
  return DB.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = j.${c}`).join(', ')}${stamp ? ', updated_at = ?3' : ''}
    FROM (SELECT ${fromJson(['id', ...cols])} FROM json_each(?1)) AS j WHERE ${table}.id = j.id AND ${table}.client_id = ?2`)
    .bind(...[JSON.stringify(rows), clientId, ...(stamp ? [now] : [])]);
}

async function confirmImport(env, user, b) {
  const a = await analyze(env, user, b); // analisa de novo: vale o calendário de agora, não o da prévia
  const { ctx } = a;
  const chosen = Array.isArray(b.rows) ? b.rows : [];
  if (!chosen.length) fail(400, 'Nenhuma atividade foi selecionada.');
  const DB = env.DB;
  const now = nowIso();
  const importId = uid();
  const newTasks = [], editTasks = [], newContents = [], editContents = [], items = [], history = [], report = [], replaced = [], recheck = [];
  const used = new Set();
  const changed = () => fail(409, 'O calendário mudou depois da prévia. Analise os arquivos de novo antes de confirmar.', { stale: true });

  for (const c of chosen) {
    const row = a.rows[c?.i];
    if (!row || !['novo', 'atualizar', 'conflito'].includes(row.state) || row.state !== c.state) changed();
    const action = row.state === 'conflito' ? String(c.action || '') : row.action;
    if (action === 'skip' || used.has(row.i)) continue;
    if (row.state === 'conflito' && !row.options.some((o) => o.value === action)) fail(400, `Escolha o que fazer com o conflito de ${brDate(row.date)}: ${row.title}.`);
    if (row.current && c.seen && c.seen !== row.current.seen) changed();
    used.add(row.i);
    const map = a.mapping.find((m) => m.name === row.resp);
    const prior = ctx.prior.get(row.key);
    if (prior) replaced.push(prior.id);
    const item = { id: uid(), import_id: importId, client_id: ctx.client.id, source_key: row.key };
    const log = { date: row.date, start: row.start, title: row.title, resp: row.resp };

    if (action === 'create') {
      const id = uid();
      if (row.target === 'content') { // entra no fluxo editorial como ideia: nada é publicado automaticamente
        const rec = {
          id, client_id: ctx.client.id, title: row.title, format: KINDS[row.kind].format, status: 'ideia', briefing: row.desc, assignee_id: map.assignee_id,
          publish_at: `${row.date}T${row.start || '12:00'}`, publish_end: row.end, import_id: importId, created_by: user.id, created_at: now, updated_at: now,
        };
        newContents.push(rec);
        items.push({ ...item, action: 'criado', target_type: 'content', target_id: id, before_json: '{}', after_json: JSON.stringify(only(rec, ['title', 'format', 'status', 'briefing', 'assignee_id', 'publish_at', 'publish_end'])) });
        history.push({ id: uid(), content_id: id, user_id: user.id, action: 'Conteúdo criado', detail: 'Importação de planejamento', created_at: now });
      } else {
        const rec = {
          id, routine_id: null, occurrence_date: null, client_id: ctx.client.id, title: row.title, due_date: row.date, due_time: row.start, due_time_end: row.end,
          assignee_id: map.assignee_id, side: row.side === 'cliente' ? 'cliente' : 'equipe', visible_client: map.visible_client ? 1 : 0, shared: row.side === 'ambos' ? 1 : 0,
          kind: row.kind, notes: row.desc, import_id: importId, created_at: now,
        };
        newTasks.push(rec);
        items.push({ ...item, action: 'criado', target_type: 'task', target_id: id, before_json: '{}', after_json: JSON.stringify(only(rec, ['title', 'due_date', 'due_time', 'due_time_end', 'notes', 'side', 'visible_client', 'shared', 'kind', 'assignee_id'])) });
      }
      report.push({ ...log, action: 'criado', type: row.target, id });
      continue;
    }

    // Atualização: mantém id, histórico, comentários, anexos, aprovações e conclusão.
    const withFormat = action.endsWith(':format');
    const ref = action.slice('update:'.length).replace(/:format$/, '');
    const rec = ctx.records.find((r) => r.ref === ref);
    if (!rec) changed();
    if (used.has(ref)) fail(400, `Duas linhas tentam atualizar a mesma atividade: ${rec.title}, em ${brDate(rec.date)}.`);
    used.add(ref);
    let id = rec.id;
    let before, after;
    if (rec.type === 'content') {
      before = only(rec.raw, CONTENT_EDIT);
      after = {
        title: row.title, format: withFormat ? KINDS[row.kind].format : rec.format, briefing: row.desc || rec.desc,
        publish_at: `${rec.date}T${row.start || rec.start}`, publish_end: row.end || rec.end, import_id: importId,
      };
      editContents.push({ id, ...after });
      history.push({ id: uid(), content_id: id, user_id: user.id, action: 'Atualizado pela importação de planejamento', detail: before.title === after.title ? '' : `Título anterior: ${before.title}`, created_at: now });
      if (['aprovado', 'programado'].includes(rec.status)) recheck.push(id);
    } else {
      const both = row.side === 'ambos';
      const r = rec.raw;
      const visible = both || rec.side === 'cliente' ? 1 : ownTask(row, rec) ? (map.visible_client ? 1 : 0) : (r.visible_client || 0);
      after = {
        title: row.title, due_time: row.start || rec.start, due_time_end: row.end || rec.end, visible_client: visible,
        shared: both ? 1 : (r.shared || 0), kind: row.kind, notes: row.desc || rec.desc, import_id: importId,
      };
      if (rec.virtual) { // a ocorrência da rotina ainda não existia como tarefa: cria já com o novo texto
        id = uid();
        before = { title: r.title, due_time: r.time || '', due_time_end: '', visible_client: r.side === 'cliente' ? 1 : (r.visible_client || 0), shared: 0, kind: '', notes: '', import_id: null };
        newTasks.push({ id, routine_id: r.id, occurrence_date: rec.date, client_id: ctx.client.id, due_date: rec.date, assignee_id: r.side === 'cliente' ? null : r.assignee_id, side: r.side || 'equipe', created_at: now, ...after });
      } else {
        before = only(r, TASK_EDIT);
        editTasks.push({ id, ...after });
      }
    }
    items.push({ ...item, action: 'atualizado', target_type: rec.type, target_id: id, before_json: JSON.stringify(before), after_json: JSON.stringify(after) });
    report.push({ ...log, action: 'atualizado', type: rec.type, id });
  }
  if (!report.length) fail(400, 'Nenhuma atividade foi selecionada para gravar.');

  const created = report.filter((r) => r.action === 'criado').length;
  const left = (states) => a.rows.filter((r) => states.includes(r.state) && !used.has(r.i)).length;
  const result = {
    rows: report, por_responsavel: report.reduce((o, r) => { o[r.resp] = (o[r.resp] || 0) + 1; return o; }, {}),
    ignorados: { duplicados: left(['duplicado']), conflitos: left(['conflito']), erros: left(['erro']), desmarcados: left(['novo', 'atualizar']) },
  };
  const stmts = [];
  if (replaced.length) stmts.push(DB.prepare('UPDATE plan_import_items SET undone = 1 WHERE client_id = ? AND id IN (SELECT value FROM json_each(?))').bind(ctx.client.id, JSON.stringify(replaced)));
  stmts.push(DB.prepare('INSERT INTO plan_imports (id, client_id, user_id, files, period_start, period_end, total, created_count, updated_count, skipped_count, mapping, report, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(importId, ctx.client.id, user.id, JSON.stringify(a.info.map((f) => ({ name: f.name, rows: f.rows, sha256: f.sha256 }))), a.period.from, a.period.to,
      a.rows.length, created, report.length - created, a.rows.length - report.length, JSON.stringify(a.mapping), JSON.stringify(result), now));
  stmts.push(insertMany(DB, 'plan_import_items', ITEM_COLS, items)); // o índice único impede importar a mesma linha duas vezes
  if (newTasks.length) stmts.push(insertMany(DB, 'tasks', TASK_COLS, newTasks));
  if (newContents.length) stmts.push(insertMany(DB, 'contents', CONTENT_COLS, newContents));
  if (editTasks.length) stmts.push(updateMany(DB, 'tasks', TASK_EDIT, editTasks, ctx.client.id, now));
  if (editContents.length) stmts.push(updateMany(DB, 'contents', CONTENT_EDIT, editContents, ctx.client.id, now));
  if (history.length) stmts.push(insertMany(DB, 'history', HISTORY_COLS, history));
  try { await DB.batch(stmts); } catch (e) {
    if (String(e?.message || e).includes('UNIQUE')) changed(); // outra importação gravou as mesmas linhas ao mesmo tempo
    throw e;
  }
  for (const id of recheck.slice(0, 5)) await afterChange(env, id, user.id);
  return json({ ok: true, id: importId, created, updated: report.length - created, period: a.period, ...result });
}

// ---------- Desfazer ----------
// Volta só o que continua como a importação deixou. O que alguém mudou depois fica como está.
async function undoImport(env, user, imp) {
  if (imp.status === 'desfeita') fail(409, 'Esta importação já foi desfeita.');
  const DB = env.DB;
  const now = nowIso();
  const [its, ts, cs] = await DB.batch([
    DB.prepare('SELECT * FROM plan_import_items WHERE import_id = ? AND undone = 0').bind(imp.id),
    DB.prepare("SELECT t.* FROM tasks t JOIN plan_import_items i ON i.target_id = t.id AND i.target_type = 'task' WHERE i.import_id = ? AND t.client_id = ?").bind(imp.id, imp.client_id),
    DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM media m WHERE m.content_id = c.id AND m.removed_at IS NULL) + (SELECT COUNT(*) FROM versions v WHERE v.content_id = c.id)
      + (SELECT COUNT(*) FROM comments k WHERE k.content_id = c.id) AS activity
      FROM contents c JOIN plan_import_items i ON i.target_id = c.id AND i.target_type = 'content' WHERE i.import_id = ? AND c.client_id = ?`).bind(imp.id, imp.client_id),
  ]);
  const tasks = new Map(ts.results.map((t) => [t.id, t]));
  const contents = new Map(cs.results.map((c) => [c.id, c]));
  const delTasks = [], delContents = [], editTasks = [], editContents = [], history = [], kept = [];
  let restored = 0;
  const eq = (x, y) => String(x ?? '') === String(y ?? '');
  for (const it of its.results) {
    const before = JSON.parse(it.before_json), after = JSON.parse(it.after_json);
    const isTask = it.target_type === 'task';
    const cur = (isTask ? tasks : contents).get(it.target_id);
    if (!cur || cur.deleted_at) continue; // já removido por alguém
    if (it.action === 'criado') {
      const untouched = Object.keys(after).every((k) => eq(cur[k], after[k]))
        && (isTask ? cur.status === 'aberta' : !cur.activity && !cur.caption && !cur.media_link && !cur.internal_notes);
      if (untouched) (isTask ? delTasks : delContents).push(cur.id);
      else kept.push({ title: cur.title, why: isTask && cur.status === 'feita' ? 'concluída depois da importação' : 'alterada depois da importação' });
      continue;
    }
    const next = { id: cur.id };
    let later = false;
    for (const k of isTask ? TASK_EDIT : CONTENT_EDIT) {
      if (eq(cur[k], after[k])) next[k] = before[k] ?? (k === 'import_id' ? null : ['shared', 'visible_client'].includes(k) ? 0 : '');
      else { next[k] = cur[k]; if (k !== 'import_id') later = true; }
    }
    (isTask ? editTasks : editContents).push(next);
    if (later) kept.push({ title: cur.title, why: 'parte foi alterada depois e ficou como está' });
    restored++;
    if (!isTask) history.push({ id: uid(), content_id: cur.id, user_id: user.id, action: 'Importação de planejamento desfeita', detail: '', created_at: now });
  }
  const undo = { removed: delTasks.length + delContents.length, restored, kept };
  const stmts = [
    DB.prepare("UPDATE plan_imports SET status = 'desfeita', undone_at = ?, undone_by = ?, undo_report = ? WHERE id = ?").bind(now, user.id, JSON.stringify(undo), imp.id),
    DB.prepare('UPDATE plan_import_items SET undone = 1 WHERE import_id = ?').bind(imp.id),
  ];
  if (delTasks.length) stmts.push(DB.prepare("DELETE FROM tasks WHERE client_id = ? AND status = 'aberta' AND id IN (SELECT value FROM json_each(?))").bind(imp.client_id, JSON.stringify(delTasks)));
  if (delContents.length) stmts.push(DB.prepare('UPDATE contents SET deleted_at = ?, updated_at = ? WHERE client_id = ? AND id IN (SELECT value FROM json_each(?))').bind(now, now, imp.client_id, JSON.stringify(delContents)));
  if (editTasks.length) stmts.push(updateMany(DB, 'tasks', TASK_EDIT, editTasks, imp.client_id, now));
  if (editContents.length) stmts.push(updateMany(DB, 'contents', CONTENT_EDIT, editContents, imp.client_id, now));
  if (history.length) stmts.push(insertMany(DB, 'history', HISTORY_COLS, history));
  await DB.batch(stmts);
  return json({ ok: true, ...undo });
}

// ---------- Rotas ----------
export async function importRoutes(ctx) {
  const { request, env, url, path, method, user } = ctx;
  if (path !== '/plan-imports' && !path.startsWith('/plan-imports/')) return null;
  requireTeam(user);
  const DB = env.DB;

  // Prévia: lê, compara e devolve a situação de cada linha. Não grava nada.
  if (path === '/plan-imports/preview' && method === 'POST') {
    const a = await analyze(env, user, await body(request));
    return json({
      client: { id: a.ctx.client.id, name: a.ctx.client.name }, files: a.info, mapping: a.mapping, client_names: a.clientNames, team: a.ctx.team, summary: a.summary,
      kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.label])),
      rows: a.rows.map(({ key, ...r }) => r),
    });
  }
  if (path === '/plan-imports' && method === 'POST') return confirmImport(env, user, await body(request));

  if (path === '/plan-imports' && method === 'GET') {
    const clientId = url.searchParams.get('cliente') || '';
    if (!canSeeClient(user, clientId)) notFound();
    const { results } = await DB.prepare(`SELECT p.*, u.name AS user_name, d.name AS undone_by_name FROM plan_imports p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN users d ON d.id = p.undone_by
      WHERE p.client_id = ? ORDER BY p.created_at DESC LIMIT 50`).bind(clientId).all();
    return json({ imports: results.map((p) => ({
      id: p.id, files: JSON.parse(p.files).map((f) => f.name), from: p.period_start, to: p.period_end, total: p.total, created: p.created_count, updated: p.updated_count, skipped: p.skipped_count,
      status: p.status, user_name: p.user_name || '', created_at: p.created_at, undone_at: p.undone_at, undone_by_name: p.undone_by_name || '', undo: p.undo_report ? JSON.parse(p.undo_report) : null,
      can_undo: p.status === 'concluida' && (user.role === 'admin' || p.user_id === user.id),
    })) });
  }

  const m = path.match(/^\/plan-imports\/([\w-]+)(\/undo)?$/);
  if (!m) return null;
  const imp = await DB.prepare('SELECT * FROM plan_imports WHERE id = ?').bind(m[1]).first();
  if (!imp || !canSeeClient(user, imp.client_id)) notFound();
  if (!m[2] && method === 'GET') return json({ id: imp.id, created: imp.created_count, updated: imp.updated_count, status: imp.status, period: { from: imp.period_start, to: imp.period_end }, ...JSON.parse(imp.report) });
  if (m[2] && method === 'POST') {
    if (user.role !== 'admin' && imp.user_id !== user.id) forbidden();
    return undoImport(env, user, imp);
  }
  return null;
}
