// Importar planejamento: escolher cliente e CSVs, conferir a prévia, confirmar e, se precisar, desfazer.
// Nada é gravado até o botão "Confirmar importação".
import { api } from '../api.js';
import { h, clear, icon, href, field, select, busy, modal, toast, confirmDialog, fmtStamp, weekdayOf } from '../ui.js';
import { state, loadBoot } from '../state.js';
import { agency, na } from '../agencia.js';

const STATES = {
  novo: 'Nova', atualizar: 'Atualizar', conflito: 'Conflito', duplicado: 'Já existe', erro: 'Erro',
};
const SIDES = [
  { value: '', label: 'Escolha…' }, { value: 'equipe', label: `${agency.curto} (tarefa interna)` },
  { value: 'cliente', label: 'Cliente (painel dele)' }, { value: 'ambos', label: 'Ambos (os dois veem)' },
];
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const br = (d) => (d ? `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
const short = (d) => (d ? `${DOW[weekdayOf(d)]} ${d.slice(8)}/${d.slice(5, 7)}` : 'sem data');
const hours = (a, b) => (a ? (b ? `${a} às ${b}` : a) : 'sem horário');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Lê em UTF-8; se o Excel tiver salvo no formato antigo do Windows, converte.
async function readText(file) {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function downloadTemplate(clientName) {
  const c = clientName || 'Nome do cliente';
  const q = (v) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [
    ['Data', 'Início', 'Fim', 'Cliente', 'Responsável', 'Título no Hub', 'Título proposto', 'Descrição'],
    ['01/02/2027', '12:30', '12:55', c, agency.curto, '', 'Reel • Título do vídeo', 'Abertura • Primeira frase\nDesenvolvimento • Ideia principal\nConvite • O que a pessoa deve fazer'],
    ['01/02/2027', '16:30', '17:30', c, 'Cliente', '', 'Contatos e retornos', 'Tarefa que aparece no painel do cliente.'],
    ['05/02/2027', '17:40', '18:00', c, 'Ambos', '', 'Balanço da semana', 'Um registro só, visível para os dois.'],
    ['08/02/2027', '09:00', '09:30', c, agency.curto, 'Título exato que já está no Hub', 'Novo título', 'Com "Título no Hub" preenchido, a linha atualiza a atividade que já existe nessa data.'],
  ];
  download('modelo-planejamento.csv', rows.map((r) => r.map(q).join(';')).join('\r\n') + '\r\n');
}

export async function openImport({ clientId = '', onDone } = {}) {
  await loadBoot();
  const clients = state.boot.clients.filter((c) => c.active);
  if (!clients.length) { toast('Cadastre um cliente antes de importar.', 'erro'); return; }
  const S = { client: clientId || (clients.length === 1 ? clients[0].id : ''), files: [], mapping: null, accept: [], kinds: {}, data: null, sel: new Map(), filter: 'todos', search: '', open: new Set(), saved: false };
  const box = h('div.imp');
  const clientName = () => clients.find((c) => c.id === S.client)?.name || '';
  const closeModal = modal('Importar planejamento', box, { size: 'full', sticky: true, onClose: () => { if (S.saved) onDone?.(); } });

  // ---------- 1. Cliente e arquivos ----------
  const stepFiles = () => {
    const err = h('div.form-error', { hidden: true });
    const clientSel = select('client_id', [{ value: '', label: 'Escolha o cliente' }, ...clients.map((c) => ({ value: c.id, label: c.name }))], S.client);
    clientSel.addEventListener('change', () => { S.client = clientSel.value; S.mapping = null; S.accept = []; renderHistory(); });
    const input = h('input', { type: 'file', multiple: true, accept: '.csv,text/csv', hidden: true, onchange: () => { add([...input.files]); input.value = ''; } });
    const list = h('div.rowlist');
    const go = h('button.btn.btn-primary', { type: 'button', onclick: () => analyze(go, err) }, 'Analisar planejamento');
    const add = async (files) => {
      err.hidden = true;
      for (const f of files) {
        if (!/\.csv$/i.test(f.name)) { err.hidden = false; err.textContent = `${f.name} não é um arquivo CSV.`; continue; }
        const text = await readText(f);
        S.files = [...S.files.filter((x) => x.name !== f.name), { name: f.name, text }];
      }
      // Se o CSV citar um cliente cadastrado, já deixa escolhido.
      if (!S.client) {
        const all = S.files.map((f) => f.text.toLowerCase()).join('\n');
        const hit = clients.filter((c) => all.includes(`;${c.name.toLowerCase()};`));
        if (hit.length === 1) { S.client = hit[0].id; clientSel.value = S.client; renderHistory(); }
      }
      S.mapping = null; S.kinds = {}; S.accept = [];
      renderFiles();
    };
    const renderFiles = () => {
      clear(list, S.files.map((f) => h('div',
        h('span.r-main', h('b', f.name), h('small', `${Math.max(1, Math.round(f.text.length / 1024))} KB`)),
        h('button.icon-btn', { type: 'button', 'aria-label': `Tirar ${f.name}`, onclick: () => { S.files = S.files.filter((x) => x !== f); renderFiles(); } }, icon('x', 18)))));
      list.hidden = !S.files.length;
      go.disabled = !S.files.length;
    };
    const drop = h('button.imp-drop', { type: 'button', onclick: () => input.click() },
      icon('upload', 26), h('b', 'Escolher arquivos CSV'), h('small', 'Ou arraste para cá. Pode enviar mais de um, como "Atualizar" e "Incluir".'));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); });

    const hist = h('div');
    const renderHistory = async () => {
      if (!S.client) { clear(hist); return; }
      const cid = S.client;
      let imports = [];
      try { ({ imports } = await api(`/plan-imports?cliente=${cid}`)); } catch { return; }
      if (cid !== S.client) return;
      clear(hist, imports.length ? [h('h3.imp-h', 'Importações anteriores'), h('div.rowlist', imports.map((p) => h('div',
        h('span.r-main', h('b', `${br(p.from)} a ${br(p.to)}`),
          h('small', `${plural(p.created, 'incluída', 'incluídas')}, ${plural(p.updated, 'atualizada', 'atualizadas')} · por ${p.user_name || '—'} · ${fmtStamp(p.created_at)}`),
          h('small', p.files.join(', ')),
          p.status === 'desfeita' ? h('small', `Desfeita por ${p.undone_by_name || '—'} em ${fmtStamp(p.undone_at)}${p.undo?.kept?.length ? ` · ${plural(p.undo.kept.length, 'atividade mantida', 'atividades mantidas')} por ter mudado depois` : ''}`) : null),
        p.can_undo ? undoButton(p.id, renderHistory) : h('span.badge', p.status === 'desfeita' ? 'Desfeita' : 'Concluída'))))] : null);
    };

    clear(box,
      h('p.muted.small', 'Escolha o cliente e os arquivos. Primeiro você confere a prévia; nada muda no calendário até a confirmação.'),
      err,
      field('Cliente', clientSel),
      input, drop, list,
      h('p.small.muted', 'Com "Título no Hub" preenchido, a linha atualiza uma atividade que já existe. Em branco, inclui uma nova. ',
        h('button.link-btn.small', { type: 'button', onclick: () => downloadTemplate(clientName()) }, 'Baixar modelo CSV')),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: () => closeModal() }, 'Cancelar'), go),
      hist);
    renderFiles();
    renderHistory();
  };

  const undoButton = (id, after) => h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: async (e) => {
    const btn = e.currentTarget;
    if (!await confirmDialog('Desfazer importação', 'As atividades incluídas saem do calendário e as atualizadas voltam ao texto anterior. O que foi alterado ou concluído depois da importação fica como está.', 'Desfazer')) return;
    await busy(btn, async () => {
      try {
        const r = await api(`/plan-imports/${id}/undo`, { method: 'POST', body: {} });
        S.saved = true;
        toast(`Importação desfeita: ${plural(r.removed, 'atividade retirada', 'atividades retiradas')}, ${plural(r.restored, 'restaurada', 'restauradas')}${r.kept.length ? `, ${plural(r.kept.length, 'mantida', 'mantidas')}` : ''}.`);
        after(r);
      } catch (x) { toast(x.message, 'erro'); }
    });
  } }, 'Desfazer');

  // ---------- 2. Prévia ----------
  const request = () => ({ client_id: S.client, files: S.files, mapping: S.mapping || undefined, accept_clients: S.accept, kinds: S.kinds });

  async function analyze(btn, err) {
    if (!S.client) { err.hidden = false; err.textContent = 'Escolha o cliente.'; return; }
    await busy(btn, async () => {
      try { S.sel.clear(); S.filter = 'todos'; S.search = ''; S.open.clear(); apply(await api('/plan-imports/preview', { method: 'POST', body: request() })); stepPreview(); } catch (x) { err.hidden = false; err.textContent = x.message; }
    });
  }

  // Guarda a prévia e mantém as escolhas já feitas para as linhas cuja situação não mudou.
  function apply(data) {
    const old = S.sel;
    S.data = data;
    S.mapping = data.mapping;
    S.sel = new Map();
    for (const r of data.rows) {
      const prev = old.get(r.i);
      const kept = prev && prev.state === r.state ? prev : null;
      const action = kept && r.options.some((o) => o.value === kept.action) ? kept.action : '';
      S.sel.set(r.i, { state: r.state, on: kept ? kept.on : ['novo', 'atualizar'].includes(r.state), action });
    }
  }
  const isChosen = (r) => {
    const s = S.sel.get(r.i);
    return r.state === 'conflito' ? !!s.action && s.action !== 'skip' : ['novo', 'atualizar'].includes(r.state) && s.on;
  };

  async function refresh() {
    box.classList.add('is-loading');
    const top = box.parentElement.parentElement.scrollTop;
    try { apply(await api('/plan-imports/preview', { method: 'POST', body: request() })); stepPreview(); box.parentElement.parentElement.scrollTop = top; } catch (x) { toast(x.message, 'erro'); }
    box.classList.remove('is-loading');
  }

  function stepPreview() {
    const d = S.data;
    const sum = d.summary;
    const list = h('div.imp-list');
    const confirmBtn = h('button.btn.btn-primary', { type: 'button', onclick: () => confirm() });
    const pending = h('span.small.muted');
    const chips = h('div.imp-chips');
    const allBox = h('input', { type: 'checkbox', onchange: () => { for (const r of visible()) if (['novo', 'atualizar'].includes(r.state)) S.sel.get(r.i).on = allBox.checked; renderList(); } });

    const visible = () => {
      const q = S.search.toLowerCase();
      return d.rows.filter((r) => (S.filter === 'todos' || r.state === S.filter) && (!q || `${r.title} ${r.original} ${r.resp} ${br(r.date)}`.toLowerCase().includes(q)));
    };
    const updateFooter = () => {
      const chosen = d.rows.filter(isChosen);
      const open = d.rows.filter((r) => r.state === 'conflito' && !S.sel.get(r.i).action).length;
      confirmBtn.textContent = `Confirmar importação (${chosen.length})`;
      confirmBtn.disabled = !chosen.length;
      pending.textContent = open ? `${plural(open, 'conflito sem decisão fica', 'conflitos sem decisão ficam')} de fora.` : 'Nada foi gravado ainda.';
      const rows = visible().filter((r) => ['novo', 'atualizar'].includes(r.state));
      const on = rows.filter((r) => S.sel.get(r.i).on).length;
      allBox.checked = rows.length > 0 && on === rows.length;
      allBox.indeterminate = on > 0 && on < rows.length;
      allBox.disabled = !rows.length;
    };

    const kindSel = (r) => {
      const s = select('kind', Object.entries(d.kinds).map(([value, label]) => ({ value, label })), r.kind, { 'aria-label': `Tipo de ${r.title}` });
      s.addEventListener('change', () => { S.kinds[r.i] = s.value; refresh(); });
      return s;
    };
    const compare = (r) => {
      const c = r.current;
      const line = (label, a, b) => h('div.imp-cmp',
        h('span.lbl', label),
        h('div', h('small', 'No Hub'), h('p', a || '(vazio)')),
        h(`div${a !== b ? '.new' : ''}`, h('small', a !== b ? 'No arquivo' : 'Sem mudança'), h('p', b || '(vazio)')));
      return [
        line('Título', c.title, r.title),
        line('Horário', hours(c.start, c.end), hours(r.start || c.start, r.end || c.end)),
        line('Descrição', c.desc, r.desc || c.desc),
      ];
    };
    const rowEl = (r) => {
      const s = S.sel.get(r.i);
      const open = S.open.has(r.i);
      const can = ['novo', 'atualizar'].includes(r.state);
      const check = can ? h('input', { type: 'checkbox', checked: s.on, 'aria-label': `Importar ${r.title}`, onchange: (e) => { s.on = e.target.checked; el.classList.toggle('off', !s.on); updateFooter(); } }) : h('span');
      const toggle = h('button.icon-btn', { type: 'button', 'aria-expanded': String(open), 'aria-label': open ? 'Fechar detalhes' : 'Ver detalhes', onclick: () => { if (S.open.has(r.i)) S.open.delete(r.i); else S.open.add(r.i); const n = rowEl(r); el.replaceWith(n); n.querySelector('.icon-btn').focus(); } }, icon(open ? 'up' : 'down', 18));
      let choice = null;
      if (r.state === 'conflito') {
        choice = select('acao', [{ value: '', label: 'Decidir depois (não importa)' }, ...r.options], s.action, { 'aria-label': `O que fazer com ${r.title}` });
        choice.addEventListener('change', () => { s.action = choice.value; updateFooter(); });
      }
      const el = h(`div.imp-row.s-${r.state}${can && !s.on ? '.off' : ''}`,
        check,
        h('div.when', h('b', short(r.date)), h('small', hours(r.start, r.end))),
        h('div.what',
          h('b', r.title || '(sem título)'),
          r.current && r.current.title !== r.title ? h('small', `Hoje no Hub: ${r.current.title}`) : null,
          h('small', [r.resp, d.kinds[r.kind], r.target === 'content' ? 'entra no fluxo editorial' : 'tarefa'].filter(Boolean).join(' · ')),
          r.reason ? h('small.why', r.reason) : null,
          r.notes.map((n) => h('small', n)),
          choice),
        h(`span.badge.imp-${r.state}`, STATES[r.state]),
        toggle,
        open ? h('div.more',
          r.state !== 'erro' && r.state !== 'duplicado' ? h('label.imp-kind', h('span', 'Tipo'), kindSel(r)) : null,
          r.current ? compare(r) : h('p.imp-desc', r.desc || '(sem descrição)'),
          h('small.muted', `${r.file}, linha ${r.line}`)) : null);
      return el;
    };
    const renderList = () => {
      const rows = visible();
      clear(list, rows.length ? rows.map(rowEl) : h('p.muted.imp-empty', 'Nenhuma atividade neste filtro.'));
      updateFooter();
    };
    const renderChips = () => {
      const opts = [['todos', 'Todas', sum.total], ['novo', 'Novas', sum.novos], ['atualizar', 'Atualizar', sum.atualizar], ['conflito', 'Conflitos', sum.conflitos], ['duplicado', 'Já existem', sum.duplicados], ['erro', 'Erros', sum.erros]];
      clear(chips, opts.map(([k, label, n]) => h(`button.imp-stat${S.filter === k ? '.on' : ''}${k === 'conflito' && n ? '.warn' : ''}${k === 'erro' && n ? '.bad' : ''}`, { type: 'button', 'aria-pressed': String(S.filter === k), onclick: () => { S.filter = k; renderChips(); renderList(); } }, h('b', String(n)), h('span', label))));
    };

    const mapRow = (m) => {
      const side = select('side', SIDES, m.side, { 'aria-label': `Quem é ${m.name}` });
      side.addEventListener('change', () => { m.side = side.value; if (m.side !== 'cliente' && !m.assignee_id) m.assignee_id = state.user.id; refresh(); });
      const who = m.side && m.side !== 'cliente' ? select('assignee', [{ value: '', label: 'Sem responsável' }, ...d.team.map((u) => ({ value: u.id, label: u.name }))], m.assignee_id || '', { 'aria-label': `Responsável ${na()} por ${m.name}` }) : null;
      who?.addEventListener('change', () => { m.assignee_id = who.value || null; });
      const vis = m.side === 'equipe' ? h('label.check.small', h('input', { type: 'checkbox', checked: m.visible_client, onchange: (e) => { m.visible_client = e.target.checked; refresh(); } }), 'Cliente também vê') : null;
      return h('div.imp-map', h('span', h('b', m.name || '(vazio)'), h('small', plural(sum.por_responsavel[m.name] || 0, 'atividade', 'atividades'))), side, who || h('span'), vis || h('span'));
    };
    const strangers = d.client_names.filter((c) => !c.match);
    const repeated = d.files.filter((f) => f.imported_at);
    const search = h('input', { type: 'search', placeholder: 'Buscar título, data ou responsável', value: S.search, 'aria-label': 'Buscar na prévia', oninput: () => { S.search = search.value; renderList(); } });

    clear(box,
      h('div.imp-head',
        h('div', h('b', d.client.name), h('small', `${br(sum.periodo.from)} a ${br(sum.periodo.to)} · ${d.files.map((f) => f.name).join(', ')}`)),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: stepFiles }, icon('left', 16), 'Trocar arquivos')),
      repeated.length ? h('p.imp-note', `${repeated.map((f) => f.name).join(', ')} já foi importado em ${fmtStamp(repeated[0].imported_at)}. As linhas repetidas aparecem como "Já existe" e não duplicam.`) : null,
      strangers.map((c) => h('div.imp-note.warn', h('span', `O arquivo cita o cliente "${c.name}", e você escolheu ${d.client.name}. Estas linhas ficam de fora.`),
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => { S.accept = [...S.accept, c.name]; refresh(); } }, 'É o mesmo cliente'))),
      chips,
      h('details.imp-sec', { open: d.mapping.some((m) => !m.side) },
        h('summary', h('b', 'Responsáveis'), h('small', d.mapping.map((m) => `${m.name}: ${sum.por_responsavel[m.name] || 0}`).join(' · '))),
        h('div', d.mapping.map(mapRow), h('p.small.muted', `${agency.curto}: tarefas internas da agência. Cliente: aparecem no painel dele. Ambos: um registro só, que os dois veem e podem concluir.`))),
      h('div.imp-tools', h('label.check', allBox, 'Selecionar as atividades da lista'), search),
      list,
      h('div.imp-foot', pending, h('span', { style: { flex: 1 } }), h('button.btn.btn-ghost.imp-cancel', { type: 'button', onclick: () => closeModal() }, 'Cancelar'), confirmBtn));
    renderChips();
    renderList();

    async function confirm() {
      const rows = d.rows.filter(isChosen).map((r) => ({ i: r.i, state: r.state, seen: r.current?.seen, action: r.state === 'conflito' ? S.sel.get(r.i).action : undefined }));
      const create = d.rows.filter((r) => isChosen(r) && (r.state === 'novo' || S.sel.get(r.i).action === 'create')).length;
      const upd = rows.length - create;
      if (!await confirmDialog('Confirmar importação', `No calendário de ${d.client.name}: ${plural(create, 'atividade nova', 'atividades novas')} e ${plural(upd, 'atualizada', 'atualizadas')}. Nada é publicado nas redes, e você pode desfazer depois.`, 'Importar agora')) return;
      await busy(confirmBtn, async () => {
        try { const r = await api('/plan-imports', { method: 'POST', body: { ...request(), rows } }); S.saved = true; stepReport(r); } catch (x) {
          toast(x.message, 'erro');
          if (x.data.stale) refresh();
        }
      });
    }
  }

  // ---------- 3. Relatório ----------
  function stepReport(r) {
    const ig = r.ignorados;
    const left = [[ig.duplicados, 'já existiam'], [ig.conflitos, 'conflitos sem decisão'], [ig.erros, 'com erro'], [ig.desmarcados, 'desmarcadas']].filter(([n]) => n);
    const table = h('div.rowlist.imp-result', r.rows.map((x) => h('div',
      h('span.r-main', x.type === 'content' ? h('a', { href: href(`conteudo/${x.id}`), target: '_blank' }, h('b', x.title)) : h('b', x.title), h('small', `${short(x.date)} · ${x.start || 'sem horário'} · ${x.resp}`)),
      h(`span.badge.imp-${x.action === 'criado' ? 'novo' : 'atualizar'}`, x.action === 'criado' ? 'Incluída' : 'Atualizada'))));
    clear(box,
      h('div.imp-done', icon('check', 26), h('div', h('b', 'Planejamento importado'), h('small', `${clientName()} · ${br(r.period.from)} a ${br(r.period.to)}`))),
      h('div.imp-chips', [[r.created, 'Incluídas'], [r.updated, 'Atualizadas'], ...Object.entries(r.por_responsavel).map(([k, n]) => [n, k])].map(([n, l]) => h('div.imp-stat', h('b', String(n)), h('span', l)))),
      left.length ? h('p.small.muted', `Ficaram de fora: ${left.map(([n, l]) => `${n} ${l}`).join(', ')}.`) : null,
      h('details.imp-sec', h('summary', h('b', 'Ver o que mudou'), h('small', plural(r.rows.length, 'atividade', 'atividades'))), table),
      h('div.imp-foot',
        undoButton(r.id, () => stepFiles()),
        h('span', { style: { flex: 1 } }),
        h('button.btn.btn-light', { type: 'button', onclick: () => download(`relatorio-importacao-${r.period.from}.csv`, ['Data;Início;Título;Responsável;Resultado', ...r.rows.map((x) => [br(x.date), x.start, x.title, x.resp, x.action === 'criado' ? 'Incluída' : 'Atualizada'].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';'))].join('\r\n')) }, icon('download', 16), 'Baixar relatório'),
        h('button.btn.btn-primary', { type: 'button', onclick: () => closeModal() }, 'Ver no calendário')));
  }

  stepFiles();
}
