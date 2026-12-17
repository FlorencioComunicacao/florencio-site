// Financeiro (só administradoras): visão do mês, cobranças, despesas, apps e ferramentas, fixos e o simulador de preço.
// O cliente vê as próprias cobranças em "Faturas" (export faturas, no fim do arquivo).
import { api } from '../api.js';
import { h, clear, icon, field, select, busy, toast, modal, confirmDialog, copyText, monthName, todaySP, fmtStamp } from '../ui.js';
import { agency } from '../agencia.js';
import * as G from './fin-gestao.js';

// ---------- Dinheiro e datas ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (c) => BRL.format((c || 0) / 100);
const moneyShort = (c) => { const v = (c || 0) / 100; return Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : BRL.format(v); };
// "1.234,56", "1234.56", "R$ 49,90" -> centavos
export function toCents(s) {
  let t = String(s ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
  return Math.round(Number(t) * 100);
}
const centsInput = (name, cents, attrs = {}) => h('input', { type: 'text', name, inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', value: cents ? (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', ...attrs });
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const monthLabel = (ym, short = false) => { const [y, m] = ym.split('-').map(Number); const n = monthName(m); return short ? `${n.slice(0, 3)}/${String(y).slice(2)}` : `${n} de ${y}`; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ddmm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const ddmmyy = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

const STATUS = { aberto: 'Em aberto', atrasado: 'Atrasado', pago: 'Pago', cancelado: 'Cancelado' };
const statusBadge = (e) => h(`span.badge.fin-st-${e.status}`, e.status === 'atrasado' ? icon('alert', 13) : e.status === 'pago' ? icon('check', 13) : null, STATUS[e.status]);
const METHODS = [['pix', 'Pix'], ['transferencia', 'Transferência'], ['dinheiro', 'Dinheiro'], ['cartao', 'Cartão'], ['boleto', 'Boleto'], ['outro', 'Outro']];
const INTERVAL = { 1: 'por mês', 3: 'por trimestre', 6: 'por semestre', 12: 'por ano' };
const INTERVAL_OPTS = [{ value: 1, label: 'Mensal' }, { value: 3, label: 'Trimestral' }, { value: 6, label: 'Semestral' }, { value: 12, label: 'Anual' }];
export const APPS = 'Apps e ferramentas';
const CAT_DESPESA = [APPS, 'Equipe e freelas', 'Impostos e taxas', 'Anúncios', 'Equipamentos', 'Escritório', 'Transporte', 'Outros'];
const CAT_RECEITA = ['Mensalidade', 'Projeto avulso', 'Gravação', 'Outros'];
const APP_SUGGESTIONS = ['Canva', 'CapCut', 'ChatGPT', 'Claude', 'Adobe', 'Google Workspace', 'mLabs', 'Meta Verified', 'Notion', 'Spotify', 'iCloud', 'Envato', 'Freepik', 'Domínio e site'];

// Cores do gráfico (validadas para daltonismo e contraste no fundo branco)
const C_IN = '#00928A', C_OUT = '#C0672A';

// Cinco áreas; cada uma com suas partes. Os endereços antigos (?aba=geral, receber...) continuam valendo.
const AREAS = [
  ['hoje', 'Hoje', [['hoje', 'Hoje']]],
  ['mov', 'Movimentações', [['contas', 'Contas e extrato'], ['receber', 'A receber'], ['despesas', 'Despesas']]],
  ['gestao', 'Gestão', [['geral', 'Visão do mês'], ['resultado', 'Resultado x caixa'], ['semanas', '13 semanas'], ['fixos', 'Mensalidades e fixos'], ['apps', 'Apps e ferramentas'], ['simulador', 'Simulador de preço']]],
  ['jornada', 'Jornada', [['jornada', 'Jornada']]],
  ['config', 'Configurações', [['config', 'Configurações']]],
];
const TABS = AREAS.flatMap(([, , subs]) => subs);
const areaOf = (tab) => AREAS.find(([, , subs]) => subs.some(([k]) => k === tab));
const WITH_MONTH = ['geral', 'receber', 'despesas', 'resultado'];

// ---------- Tela principal ----------
export default async function financeiro(main, params, query) {
  let mes = /^\d{4}-\d{2}$/.test(query?.get?.('mes') || '') ? query.get('mes') : null;
  let tab = TABS.some(([k]) => k === query?.get?.('aba')) ? query.get('aba') : (localStorage.getItem('fh:fin-aba') || 'hoje');
  if (!TABS.some(([k]) => k === tab)) tab = 'hoje';
  let d = null;
  const body = h('div.fin-body');
  const monthBox = h('div.fin-month');
  const tabsBox = h('div.seg.fin-tabs', { role: 'tablist', 'aria-label': 'Áreas do financeiro' });
  const subBox = h('div.fin-subtabs', { role: 'tablist', 'aria-label': 'Partes da área' });

  async function load() {
    d = await api(`/fin${mes ? '?mes=' + mes : ''}`);
    mes = d.mes;
    draw();
  }
  const reload = () => load().catch((x) => toast(x.message, 'erro'));
  const go = (m) => { mes = m; history.replaceState(null, '', `${location.pathname}?aba=${tab}&mes=${m}`); body.classList.add('is-loading'); load().finally(() => body.classList.remove('is-loading')); };

  function draw() {
    clear(monthBox,
      h('button.icon-btn', { type: 'button', 'aria-label': 'Mês anterior', onclick: () => go(addMonths(mes, -1)) }, icon('left')),
      h('b', cap(monthLabel(mes))),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo mês', onclick: () => go(addMonths(mes, 1)) }, icon('right')),
      mes !== d.atual ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => go(d.atual) }, 'Mês atual') : null);
    monthBox.hidden = !WITH_MONTH.includes(tab);
    const area = areaOf(tab);
    clear(tabsBox, AREAS.map(([k, label, subs]) => h(`button${k === area[0] ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': k === area[0] ? 'true' : 'false', onclick: () => {
      const last = localStorage.getItem('fh:fin-sub-' + k);
      setTab(subs.some(([s]) => s === last) ? last : subs[0][0]);
    } }, label)));
    clear(subBox, area[2].length > 1 ? area[2].map(([k, label]) => h(`button${k === tab ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': k === tab ? 'true' : 'false', onclick: () => setTab(k) }, label)) : null);
    subBox.hidden = area[2].length < 2;
    const ctx = { d, mes, reload, go: setTab, newEntry: (kind, preset) => newEntryModal(kind, d, reload, preset) };
    clear(body, ({ geral, receber, despesas, apps, fixos, simulador, hoje: G.hoje, contas: G.contas, resultado: G.resultado, semanas: G.semanas, jornada: G.jornada, config: G.config })[tab](ctx));
    tabsBox.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    subBox.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function setTab(k) {
    tab = k; localStorage.setItem('fh:fin-aba', k); localStorage.setItem('fh:fin-sub-' + areaOf(k)[0], k);
    history.replaceState(null, '', `${location.pathname}?aba=${k}&mes=${mes}`); draw();
    window.scrollTo({ top: 0 });
  }
  const lancar = () => G.lancar({ d, mes, reload, go: setTab, newEntry: (kind, preset) => newEntryModal(kind, d, reload, preset) });
  clear(main,
    h('div.appr-head.fin-head',
      h('div', h('div.eyebrow', 'Gestão'), h('h1', 'Financeiro'),
        h('p.muted', 'Caixa, resultado, metas e lançamentos. Só administradoras veem esta área.')),
      h('div.fin-head-side', monthBox, h('button.btn.btn-primary.hide-mobile', { type: 'button', onclick: lancar }, icon('plus', 18), 'Lançar'))),
    tabsBox, subBox, body,
    h('button.fab', { type: 'button', 'aria-label': 'Lançar', onclick: lancar }, icon('plus', 26)));
  document.title = `Financeiro · ${agency.hub}`;
  await load();
}

// ---------- Visão geral ----------
function geral({ d, mes, reload }) {
  const L = d.lancamentos.filter((e) => e.status !== 'cancelado');
  const rec = L.filter((e) => e.kind === 'receita'), desp = L.filter((e) => e.kind === 'despesa');
  const sum = (a, f = (e) => e.amount_cents) => a.reduce((s, e) => s + f(e), 0);
  const recebido = sum(rec.filter((e) => e.paid_at), (e) => e.paid_cents ?? e.amount_cents);
  const prevRec = sum(rec);
  const aReceber = sum(rec.filter((e) => !e.paid_at));
  const pago = sum(desp.filter((e) => e.paid_at), (e) => e.paid_cents ?? e.amount_cents);
  const prevDesp = sum(desp);
  const atrasRec = d.atrasados.filter((e) => e.kind === 'receita');
  const atrasDesp = d.atrasados.filter((e) => e.kind === 'despesa');
  const resultado = recebido - pago, resultadoPrev = prevRec - prevDesp;
  const tile = (label, value, sub, cls = '') => h(`div.fin-kpi${cls}`, h('small', label), h('b', value), sub ? h('span', sub) : null);
  const clientsLate = new Set(atrasRec.map((e) => e.client_id)).size;

  return h('div.fin-geral',
    h('div.fin-kpis',
      tile('Recebido', money(recebido), `de ${money(prevRec)} previstos`),
      tile('A receber', money(aReceber), `${rec.filter((e) => !e.paid_at).length} cobrança(s) em aberto`),
      atrasRec.length ? tile('Atrasado', money(sum(atrasRec)), h('span.fin-crit', icon('alert', 14), `${clientsLate} cliente(s), todos os meses`), '.crit') : tile('Atrasado', money(0), 'Nenhum cliente atrasado'),
      tile('Despesas pagas', money(pago), `de ${money(prevDesp)} previstas`),
      tile('Resultado do mês', money(resultado), `previsto: ${money(resultadoPrev)}`, resultado < 0 ? '.neg' : '')),
    h('section.card.fin-chart-card',
      h('div.fin-card-head', h('h2.section-title', 'Entradas e saídas'),
        h('div.legend.fin-legend', h('span', h('i', { style: { background: C_IN } }), 'Entradas'), h('span', h('i', { style: { background: C_OUT } }), 'Saídas'), h('span', h('i.fut'), 'Previsão'))),
      barChart(d.meses, mes)),
    atrasRec.length ? h('section.card',
      h('h2.section-title', `Clientes em atraso (${atrasRec.length})`),
      h('div.rowlist', atrasRec.map((e) => entryRow(e, d, reload, { showMonth: true })))) : null,
    atrasDesp.length ? h('section.card',
      h('h2.section-title', `Contas vencidas (${atrasDesp.length})`),
      h('div.rowlist', atrasDesp.map((e) => entryRow(e, d, reload, { showMonth: true })))) : null,
    !d.fixos.length && !d.lancamentos.length ? h('section.card.fin-start',
      h('h2.section-title', 'Para começar'),
      h('ol',
        h('li', 'Em ', h('b', 'Mensalidades e fixos'), ', cadastre a mensalidade de cada cliente. O Hub gera as cobranças de todo mês sozinho.'),
        h('li', 'Em ', h('b', 'Apps e ferramentas'), ', cadastre suas assinaturas (Canva, CapCut...).'),
        h('li', 'Em ', h('b', 'A receber'), ', coloque sua chave Pix. Ela vai no lembrete de WhatsApp e aparece para o cliente.'))) : null);
}

// Barras agrupadas: entradas e saídas por mês (realizado; previsão nos meses que ainda não chegaram).
function barChart(meses, sel) {
  const val = (m, k) => (m.futuro ? m[k + '_prevista'] : m[k]);
  const max = Math.max(100000, ...meses.flatMap((m) => [val(m, 'entrada'), val(m, 'saida'), m.entrada_prevista, m.saida_prevista]));
  const stepRaw = max / 4, pow = 10 ** Math.floor(Math.log10(stepRaw)), step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= stepRaw), top = step * 4;
  const H = 230, Lp = 58, R = 8, T = 12, B = 34;
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const tip = h('div.rs-tip', { hidden: true });
  const box = h('div.fin-cbox', { style: { height: H + 'px' } });
  const table = h('div.table-wrap.fin-table', { hidden: true }, h('table',
    h('thead', h('tr', h('th', 'Mês'), h('th', 'Entradas'), h('th', 'Saídas'), h('th', 'Resultado'))),
    h('tbody', meses.map((m) => h('tr', h('td', cap(monthLabel(m.mes)) + (m.futuro ? ' (previsão)' : '')),
      h('td', money(val(m, 'entrada'))), h('td', money(val(m, 'saida'))), h('td', money(val(m, 'entrada') - val(m, 'saida'))))))));
  const toggle = h('button.btn.btn-ghost.btn-sm.fin-tbl-btn', { type: 'button', onclick: () => { table.hidden = !table.hidden; toggle.textContent = table.hidden ? 'Ver em tabela' : 'Esconder tabela'; } }, 'Ver em tabela');
  // Hachura das barras de previsão
  const draw = (W) => {
    const pw = W - Lp - R, ph = H - T - B, slot = pw / meses.length;
    const bw = Math.max(6, Math.min(26, (slot * 0.62 - 2) / 2));
    const y = (v) => T + ph - (v / top) * ph;
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'rs-chart', role: 'img', 'aria-label': 'Entradas e saídas por mês' });
    const defs = el('defs', {});
    for (const [id, c] of [['fin-h-in', C_IN], ['fin-h-out', C_OUT]]) {
      const p = el('pattern', { id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      p.append(el('rect', { width: 6, height: 6, fill: c, 'fill-opacity': '.18' }), el('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: c, 'stroke-width': 2.2 }));
      defs.append(p);
    }
    svg.append(defs);
    for (let v = 0; v <= top + 1e-9; v += step) {
      svg.append(el('line', { x1: Lp, x2: W - R, y1: y(v), y2: y(v), class: v ? 'rs-gl' : 'rs-gl base' }),
        el('text', { x: Lp - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'rs-axis' }, moneyShort(v)));
    }
    const bar = (x, v, fill, stroke) => {
      if (!v) return;
      const yy = y(v), hh = T + ph - yy, r = Math.min(4, hh, bw / 2);
      svg.append(el('path', { d: `M${x},${T + ph} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${T + ph} Z`, fill, stroke: stroke || 'none', 'stroke-width': stroke ? 1.2 : 0 }));
    };
    meses.forEach((m, i) => {
      const cx = Lp + slot * i + slot / 2;
      if (m.mes === sel) svg.append(el('rect', { x: Lp + slot * i + 2, y: T, width: slot - 4, height: ph, rx: 8, class: 'fin-sel' }));
      bar(cx - bw - 1, val(m, 'entrada'), m.futuro ? 'url(#fin-h-in)' : C_IN, m.futuro ? C_IN : null);
      bar(cx + 1, val(m, 'saida'), m.futuro ? 'url(#fin-h-out)' : C_OUT, m.futuro ? C_OUT : null);
      svg.append(el('text', { x: cx, y: H - 16, 'text-anchor': 'middle', class: `rs-axis${m.mes === sel ? ' fin-ax-sel' : ''}` }, monthLabel(m.mes, true)));
      if (m.futuro) svg.append(el('text', { x: cx, y: H - 3, 'text-anchor': 'middle', class: 'rs-axis fin-ax-fut' }, 'previsão'));
    });
    clear(box, svg, tip);
    box.onpointermove = box.onpointerdown = (e) => {
      const rx = e.clientX - box.getBoundingClientRect().left;
      const i = Math.floor((rx - Lp) / slot);
      if (i < 0 || i >= meses.length) { tip.hidden = true; return; }
      const m = meses[i], ent = val(m, 'entrada'), sai = val(m, 'saida');
      clear(tip, h('small', cap(monthLabel(m.mes)) + (m.futuro ? ' · previsão' : '')),
        h('b', `Entradas ${money(ent)}`), h('b', `Saídas ${money(sai)}`), h('small', `Resultado ${money(ent - sai)}`),
        !m.futuro && m.entrada_prevista > m.entrada ? h('small', `Falta receber ${money(m.entrada_prevista - m.entrada)}`) : null);
      tip.hidden = false;
      const tw = tip.offsetWidth, cx = Lp + slot * i + slot / 2;
      tip.style.left = Math.min(Math.max(cx - tw / 2, 0), W - tw) + 'px';
      tip.style.top = Math.max(y(Math.max(ent, sai)) - tip.offsetHeight - 10, 0) + 'px';
    };
    box.onpointerleave = (e) => { if (e.pointerType === 'mouse') tip.hidden = true; };
  };
  new ResizeObserver(() => { const w = Math.round(box.clientWidth); if (w && box.dataset.w !== String(w)) { box.dataset.w = w; draw(w); } }).observe(box);
  return h('div', box, toggle, table);
}

// ---------- Linha de lançamento (cobrança ou conta) ----------
function entryRow(e, d, reload, { showMonth = false } = {}) {
  const client = d.clientes.find((c) => c.id === e.client_id);
  const title = e.kind === 'receita' ? (e.client_name || e.description) : e.description;
  const sub = [
    e.kind === 'receita' && e.client_name ? e.description : e.category,
    e.kind === 'despesa' && e.recurring_id && e.category !== APPS ? 'todo mês' : null,
    showMonth ? `ref. ${monthLabel(e.competence, true)}` : null,
    e.paid_at ? `pago em ${ddmm(e.paid_at)}` : `vence ${ddmm(e.due_date)}${e.status === 'atrasado' ? ` · ${daysBetween(e.due_date, d.today)} dia(s) de atraso` : ''}`,
    e.parcial ? `parcial: ${money(e.paid_cents)} de ${money(e.amount_cents)}` : null,
    e.note || null,
  ].filter(Boolean).join(' · ');
  const wa = e.kind === 'receita' && !e.paid_at && e.status !== 'cancelado' ? waReminder(e, client, d.pix) : null;
  return h(`div.fin-row${e.status === 'cancelado' ? '.is-canceled' : ''}`,
    h('button.r-main.fin-open', { type: 'button', onclick: () => entryModal(e, d, reload) }, h('b', title), h('small', sub)),
    h('span.fin-val', money(e.paid_at ? e.paid_cents ?? e.amount_cents : e.amount_cents - (e.paid_cents || 0))),
    statusBadge(e),
    h('span.row-actions',
      wa ? (wa.href ? h('a.btn.btn-light.btn-sm', { href: wa.href, target: '_blank', rel: 'noopener', title: 'Lembrar o cliente no WhatsApp' }, icon('chat', 16), 'Lembrar')
        : h('button.btn.btn-light.btn-sm', { type: 'button', title: 'Sem WhatsApp na ficha do cliente: copia a mensagem', onclick: () => copyText(wa.text, 'Mensagem copiada.') }, icon('copy', 16), 'Mensagem')) : null,
      !e.paid_at && e.status !== 'cancelado' ? h('button.btn.btn-ok.btn-sm', { type: 'button', onclick: () => payModal(e, reload) }, icon('check', 16), e.kind === 'receita' ? 'Recebi' : 'Paguei') : null));
}

function waReminder(e, client, pix) {
  const first = String(client?.contact_name || '').trim().split(/\s+/)[0];
  const late = e.status === 'atrasado';
  const text = [
    `Olá${first ? ', ' + first : ''}! Tudo bem?`,
    late
      ? `Passando para lembrar que ${e.description.toLowerCase().startsWith('mensalidade') ? 'a ' + e.description.toLowerCase() : e.description} de ${monthLabel(e.competence)}, no valor de ${money(e.amount_cents)}, venceu em ${ddmm(e.due_date)}.`
      : `Passando para lembrar ${e.description.toLowerCase().startsWith('mensalidade') ? 'da ' + e.description.toLowerCase() : 'de ' + e.description} de ${monthLabel(e.competence)}, no valor de ${money(e.amount_cents)}, com vencimento em ${ddmm(e.due_date)}.`,
    pix?.pix_key ? `Chave Pix: ${pix.pix_key}${pix.pix_name ? ` (${pix.pix_name})` : ''}.` : null,
    late ? 'Se já pagou, pode desconsiderar e me mandar o comprovante. Obrigada!' : 'Qualquer dúvida, é só me chamar. Obrigada!',
  ].filter(Boolean).join('\n\n');
  let phone = String(client?.contact_phone || '').replace(/\D/g, '');
  if (phone.length === 10 || phone.length === 11) phone = '55' + phone;
  return { text, href: phone.length >= 12 ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null };
}

async function payModal(e, reload) {
  const today = todaySP();
  let contas = [];
  try { contas = (await api('/fin/contas')).contas.filter((a) => (a.role === 'banco' && a.active) || a.role === 'transito'); } catch { /* sem contas: usa a padrão do servidor */ }
  const open = e.amount_cents - (e.paid_cents || 0);
  modal(e.kind === 'receita' ? 'Registrar recebimento' : 'Registrar pagamento', (close) => {
    const f = h('form',
      h('p.muted', `${e.client_name || e.description} · ${money(e.amount_cents)} · vence ${ddmmyy(e.due_date)}${e.paid_cents ? ` · já pago ${money(e.paid_cents)}` : ''}`),
      h('div.grid-2',
        field(e.kind === 'receita' ? 'Recebido em' : 'Pago em', h('input', { type: 'date', name: 'paid_at', value: today, max: today, required: true })),
        field('Valor', centsInput('valor', open, { required: true }), 'Mude se veio com desconto, juros ou só uma parte.')),
      h('div.grid-2',
        field('Forma', select('method', METHODS.map(([value, label]) => ({ value, label })), e.kind === 'receita' ? 'pix' : 'cartao')),
        contas.length ? field(e.kind === 'receita' ? 'Entrou em' : 'Saiu de', select('account', contas.map((a) => ({ value: a.id, label: a.role === 'transito' ? 'Conta a identificar' : a.name })), contas[0].id)) : h('span')),
      h('label.check', h('input', { type: 'checkbox', name: 'quitar', checked: true }), ' Quitar (se o valor for menor, a diferença vira desconto). Desmarque para pagamento parcial.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'),
        h('button.btn.btn-ok', { type: 'submit' }, icon('check', 18), 'Confirmar')));
    const chave = crypto.randomUUID ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const paid = toCents(f.valor.value);
      if (!(paid > 0)) { toast('Informe o valor.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          await api(`/fin/lancamentos/${e.id}/pagar`, { method: 'POST', body: { paid_at: f.paid_at.value, paid_cents: paid, method: f.method.value, account_id: f.account?.value, quitar: f.quitar.checked, chave } });
          close(); toast(e.kind === 'receita' ? 'Recebimento registrado.' : 'Pagamento registrado.'); reload();
        } catch (x) { toast(x.status === 0 ? 'Sem conexão: nada foi confirmado. Tente de novo (o Hub não registra duas vezes).' : x.message, 'erro'); }
      });
    });
    return f;
  });
}

function entryModal(e, d, reload) {
  modal(e.kind === 'receita' ? 'Cobrança' : 'Despesa', (close) => {
    const locked = !!e.paid_at || !!e.parcial;
    const cats = e.kind === 'receita' ? CAT_RECEITA : CAT_DESPESA;
    const f = h('form',
      h('div.fin-modal-status', statusBadge(e), e.recurring_id ? h('span.small.muted', 'Gerada por um fixo: mudanças de valor para os próximos meses ficam em "Mensalidades e fixos" ou "Apps e ferramentas".') : null),
      e.parcial ? h('p.small', `Pagamento parcial: ${money(e.paid_cents)} de ${money(e.amount_cents)}. Falta ${money(e.amount_cents - e.paid_cents)}.`) : null,
      e.paid_at ? h('p.small', `${e.kind === 'receita' ? 'Recebido' : 'Pago'} em ${ddmmyy(e.paid_at)}: ${money(e.paid_cents)}${e.method ? ' · ' + (METHODS.find(([k]) => k === e.method)?.[1] || e.method) : ''}`) : null,
      e.kind === 'receita' && !e.recurring_id ? field('Cliente', clientSelect(d, e.client_id, true)) : null,
      field('Descrição', h('input', { type: 'text', name: 'description', value: e.description, maxLength: 160, required: true })),
      h('div.grid-2',
        field('Valor', centsInput('valor', e.amount_cents, { disabled: locked })),
        field('Vencimento', h('input', { type: 'date', name: 'due_date', value: e.due_date, disabled: locked }))),
      field('Categoria', select('category', [...new Set([...cats, e.category].filter(Boolean))].map((c) => ({ value: c, label: c })), e.category)),
      field('Observação', h('input', { type: 'text', name: 'note', value: e.note, maxLength: 600 })),
      locked ? h('p.small.muted', 'Já pago: para mudar valor ou vencimento, desfaça o pagamento.') : null,
      h('div.actions.fin-modal-actions',
        e.paid_at || e.parcial ? h('button.btn.btn-ghost', { type: 'button', onclick: (ev) => act(ev.currentTarget, 'desfazer', 'Pagamento desfeito.') }, e.parcial ? 'Desfazer pagamentos' : 'Desfazer pagamento') : null,
        !e.paid_at && !e.parcial && e.status !== 'cancelado' ? h('button.btn.btn-ghost', { type: 'button', onclick: async (ev) => {
          const btn = ev.currentTarget;
          if (await confirmDialog('Cancelar lançamento?', 'Ele sai das contas do mês e não aparece mais para o cliente. Dá para reativar depois.', 'Cancelar lançamento', true)) act(btn, 'cancelar', 'Lançamento cancelado.');
        } }, 'Cancelar lançamento') : null,
        e.status === 'cancelado' ? h('button.btn.btn-ghost', { type: 'button', onclick: (ev) => act(ev.currentTarget, 'reativar', 'Lançamento reativado.') }, 'Reativar') : null,
        h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')),
      h('details.fin-hist', { ontoggle: async (ev) => {
        const det = ev.currentTarget;
        if (!det.open || det.dataset.ok) return;
        det.dataset.ok = '1';
        const list = det.querySelector('.fin-hist-list');
        try {
          const r = await api(`/fin/historico/${e.id}`);
          clear(list, r.eventos.length ? r.eventos.map((v) => h('li', h('b', v.action), ` · ${v.user_name || 'Hub'} · ${fmtStamp(v.created_at)}`)) : h('li.muted', 'Gerado automaticamente pelo fixo, sem alterações.'));
        } catch (x) { clear(list, h('li', x.message)); }
      } }, h('summary', 'Histórico de alterações'), h('ul.fin-hist-list', h('li.muted', 'Carregando…'))));
    async function act(btn, action, msg) {
      await busy(btn, async () => {
        try { await api(`/fin/lancamentos/${e.id}/${action}`, { method: 'POST', body: {} }); close(); toast(msg); reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    }
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const b = { description: f.description.value, category: f.category.value, note: f.note.value };
      if (!locked) { b.amount_cents = toCents(f.valor.value); b.due_date = f.due_date.value; if (!(b.amount_cents > 0)) { toast('Informe o valor.', 'erro'); return; } }
      if (f.client_id) b.client_id = f.client_id.value;
      busy(f.querySelector('[type=submit]'), async () => {
        try { await api(`/fin/lancamentos/${e.id}`, { method: 'PUT', body: b }); close(); toast('Salvo.'); reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return f;
  });
}

function clientSelect(d, value, optional = false) {
  return select('client_id', [...(optional ? [{ value: '', label: 'Sem cliente' }] : [{ value: '', label: 'Escolha o cliente' }]),
    ...d.clientes.filter((c) => c.active || c.id === value).map((c) => ({ value: c.id, label: c.name }))], value || '', optional ? {} : { required: true });
}

function newEntryModal(kind, d, reload, preset = {}) {
  const today = todaySP();
  const due = d.mes === today.slice(0, 7) ? today : `${d.mes}-${String(Math.min(10, lastDay(d.mes))).padStart(2, '0')}`;
  const cur = today.slice(0, 7);
  modal(kind === 'receita' ? 'Nova cobrança avulsa' : preset.repete ? 'Nova despesa recorrente' : 'Nova despesa', (close) => {
    const cats = kind === 'receita' ? CAT_RECEITA : CAT_DESPESA;
    // Despesa que se repete: vira um fixo e o Hub coloca a despesa em todos os meses, sozinho.
    const endMonths = [{ value: '', label: 'Sem data para acabar' }];
    for (let i = 0; i <= 36; i++) endMonths.push({ value: addMonths(cur, i), label: cap(monthLabel(addMonths(cur, i))) });
    const repete = kind === 'despesa' ? h('input', { type: 'checkbox', name: 'repete', checked: !!preset.repete }) : null;
    const endBox = kind === 'despesa' ? field('Até quando', select('end_month', endMonths, ''), 'Deixe sem data se não tem previsão de acabar.') : null;
    const pagoBox = h('label.check', h('input', { type: 'checkbox', name: 'pago' }), kind === 'receita' ? ' Já recebi' : ' Já paguei');
    const repeteNote = kind === 'despesa' ? h('p.small.muted.fin-rep-note', 'Ela aparece sozinha em Despesas todo mês, no mesmo dia. Quando pagar, toque em "Paguei" no mês.') : null;
    const syncRep = () => {
      if (!repete) return;
      endBox.hidden = !repete.checked; repeteNote.hidden = !repete.checked; pagoBox.hidden = repete.checked;
      dueLabel.textContent = repete.checked ? 'Primeiro vencimento' : 'Vencimento';
      submitBtn.textContent = repete.checked ? 'Cadastrar recorrente' : 'Lançar';
    };
    const dueField = field('Vencimento', h('input', { type: 'date', name: 'due_date', value: due, required: true }));
    const dueLabel = dueField.querySelector('.field-label');
    const submitBtn = h('button.btn.btn-primary', { type: 'submit' }, 'Lançar');
    const f = h('form',
      repete ? h('label.check.fin-rep', repete, h('span', h('b', 'Repete todo mês'), h('small', 'Aluguel, contador, internet, salário...'))) : null,
      kind === 'receita' ? field('Cliente', clientSelect(d, preset.client_id, true)) : null,
      field('Descrição', h('input', { type: 'text', name: 'description', maxLength: 160, required: true, value: preset.description || '', placeholder: kind === 'receita' ? 'Ex.: Gravação extra de 14/12' : 'Ex.: Freela de edição (Will)' })),
      h('div.grid-2',
        field('Valor', centsInput('valor', preset.amount_cents, { required: true })),
        dueField),
      endBox,
      field('Categoria', select('category', cats.map((c) => ({ value: c, label: c })), preset.category || (kind === 'receita' ? 'Projeto avulso' : 'Outros'))),
      field('Observação', h('input', { type: 'text', name: 'note', maxLength: 600 })),
      pagoBox, repeteNote,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), submitBtn));
    repete?.addEventListener('change', syncRep);
    syncRep();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const amount = toCents(f.valor.value);
      if (!(amount > 0)) { toast('Informe o valor.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          if (repete?.checked) {
            const dd = f.due_date.value;
            if (f.end_month.value && f.end_month.value < dd.slice(0, 7)) { toast('"Até quando" precisa ser depois do primeiro vencimento.', 'erro'); return; }
            await api('/fin/fixos', { method: 'POST', body: { kind: 'despesa', description: f.description.value, amount_cents: amount, due_day: Number(dd.slice(8, 10)), start_month: dd.slice(0, 7), end_month: f.end_month.value || null, category: f.category.value, interval_months: 1, note: f.note.value } });
            close(); toast('Despesa recorrente cadastrada. Ela aparece todo mês em Despesas.'); reload();
            return;
          }
          await api('/fin/lancamentos', { method: 'POST', body: { kind, client_id: f.client_id?.value || null, description: f.description.value, amount_cents: amount, due_date: f.due_date.value, category: f.category.value, note: f.note.value, pago: f.pago.checked, paid_at: f.pago.checked ? (f.due_date.value <= today ? f.due_date.value : today) : undefined, method: kind === 'receita' ? 'pix' : 'cartao' } });
          close(); toast('Lançado.'); reload();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return f;
  });
}

// ---------- A receber ----------
function receber({ d, mes, reload }) {
  const rec = d.lancamentos.filter((e) => e.kind === 'receita');
  const ativos = rec.filter((e) => e.status !== 'cancelado');
  const tot = (f) => money(ativos.filter(f).reduce((s, e) => s + (e.paid_at ? e.paid_cents ?? e.amount_cents : e.amount_cents), 0));
  return h('div',
    h('div.fin-bar',
      h('p.small.muted', `${cap(monthLabel(mes))}: recebido ${tot((e) => e.paid_at)} · em aberto ${tot((e) => !e.paid_at)}`),
      h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => newEntryModal('receita', d, reload) }, icon('plus', 16), 'Cobrança avulsa')),
    h('section.card', rec.length ? h('div.rowlist', rec.map((e) => entryRow(e, d, reload)))
      : h('p.empty-line', 'Nenhuma cobrança neste mês. Cadastre as mensalidades em "Mensalidades e fixos".')),
    pixCard(d, reload));
}

function pixCard(d, reload) {
  const p = d.pix || {};
  const f = h('form.fin-pix',
    h('h2.section-title', 'Chave Pix para receber'),
    h('p.small.muted', 'Vai no lembrete de WhatsApp e aparece para o cliente na área de faturas dele (só para quem está logado).'),
    h('div.grid-2',
      field('Chave Pix', h('input', { type: 'text', name: 'pix_key', value: p.pix_key || '', maxLength: 120, placeholder: 'CNPJ, e-mail, telefone ou chave aleatória' })),
      field('Nome que aparece no Pix', h('input', { type: 'text', name: 'pix_name', value: p.pix_name || '', maxLength: 120 }))),
    field('Recado para o cliente (opcional)', h('input', { type: 'text', name: 'note', value: p.note || '', maxLength: 600, placeholder: 'Ex.: Mande o comprovante no WhatsApp, por favor.' })),
    h('div.actions', h('button.btn.btn-primary.btn-sm', { type: 'submit' }, 'Salvar chave Pix')));
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    busy(f.querySelector('[type=submit]'), async () => {
      try { await api('/fin/pix', { method: 'PUT', body: { pix_key: f.pix_key.value, pix_name: f.pix_name.value, note: f.note.value } }); toast('Chave Pix salva.'); reload(); } catch (x) { toast(x.message, 'erro'); }
    });
  });
  return h('section.card', f);
}

// ---------- Despesas ----------
function despesas({ d, mes, reload }) {
  const desp = d.lancamentos.filter((e) => e.kind === 'despesa');
  const ativos = desp.filter((e) => e.status !== 'cancelado');
  const byCat = {};
  for (const e of ativos) byCat[e.category || 'Outros'] = (byCat[e.category || 'Outros'] || 0) + e.amount_cents;
  const total = ativos.reduce((s, e) => s + e.amount_cents, 0);
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  return h('div',
    h('div.fin-bar',
      h('p.small.muted', `${cap(monthLabel(mes))}: ${money(total)} em despesas · pago ${money(ativos.filter((e) => e.paid_at).reduce((s, e) => s + (e.paid_cents ?? e.amount_cents), 0))}`),
      h('span.fin-bar-btns',
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => newEntryModal('despesa', d, reload, { repete: true }) }, icon('refresh', 16), 'Despesa recorrente'),
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => newEntryModal('despesa', d, reload) }, icon('plus', 16), 'Nova despesa'))),
    recorrentesCard(d, reload),
    cats.length ? h('section.card.fin-cats', h('h2.section-title', 'Por categoria'),
      cats.map(([c, v]) => h('div.fin-cat', h('span', c), h('span.fin-cat-bar', h('i', { style: { width: Math.max(2, (v / cats[0][1]) * 100) + '%' } })), h('b', money(v))))) : null,
    h('section.card', desp.length ? h('div.rowlist', desp.map((e) => entryRow(e, d, reload)))
      : h('p.empty-line', 'Nenhuma despesa neste mês. As assinaturas cadastradas em "Apps e ferramentas" entram aqui sozinhas.')));
}

// Despesas que se repetem (sem os apps, que têm aba própria): ficam à vista na aba Despesas.
function recorrentesCard(d, reload) {
  const list = d.fixos.filter((r) => r.kind === 'despesa' && r.category !== APPS && !r.encerrado);
  if (!list.length) return null;
  const mensal = list.reduce((s, r) => s + monthlyEq(r), 0);
  return h('details.card.fin-recs',
    h('summary', h('span', h('b', 'Despesas recorrentes'), h('small', ` ${list.length} · ${money(mensal)} por mês`)), h('span.small.muted', 'ver')),
    h('div.rowlist', list.map((r) => recurringRow(r, d, reload, 'despesa recorrente'))));
}

// ---------- Fixos (mensalidades, despesas fixas e apps) ----------
const monthlyEq = (r) => Math.round(r.amount_cents / (r.interval_months || 1));
function nextCharge(r, today) {
  const cur = today.slice(0, 7);
  for (let ym = r.start_month > cur ? r.start_month : cur, n = 0; n < 24; ym = addMonths(ym, 1), n++) {
    if (r.end_month && ym > r.end_month) return null;
    if (monthsBetween(r.start_month, ym) % (r.interval_months || 1)) continue;
    const due = `${ym}-${String(Math.min(r.due_day, lastDay(ym))).padStart(2, '0')}`;
    if (due >= today) return due;
  }
  return null;
}

function recurringRow(r, d, reload, kindLabel) {
  const next = nextCharge(r, d.today);
  const every = r.interval_months || 1;
  return h(`div.fin-row${r.encerrado ? '.is-canceled' : ''}`,
    h('button.r-main.fin-open', { type: 'button', onclick: () => recurringModal(r.kind, d, reload, r) },
      h('b', r.kind === 'receita' ? (r.client_name || r.description) : r.description),
      h('small', [
        r.kind === 'receita' ? r.description : (r.category !== APPS ? r.category : null),
        `dia ${r.due_day}`,
        every > 1 ? `equivale a ${money(monthlyEq(r))}/mês` : null,
        r.encerrado ? `encerrado em ${monthLabel(r.end_month, true)}` : next ? `próxima: ${ddmm(next)}${next.slice(0, 4) !== d.today.slice(0, 4) ? '/' + next.slice(2, 4) : ''}` : null,
        r.end_month && !r.encerrado ? `até ${monthLabel(r.end_month, true)}` : null,
        r.note || null,
      ].filter(Boolean).join(' · '))),
    h('span.fin-val', money(r.amount_cents), h('small', ' ' + INTERVAL[every])),
    h('span.row-actions', h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => recurringModal(r.kind, d, reload, r) }, 'Editar'),
      !r.encerrado && !r.end_month ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => endModal(r, d, reload, kindLabel) }, 'Encerrar') : null));
}

function endModal(r, d, reload, kindLabel) {
  const cur = d.today.slice(0, 7);
  const opts = [];
  for (let i = -1; i <= 6; i++) { const ym = addMonths(cur, i); if (ym >= r.start_month) opts.push({ value: ym, label: cap(monthLabel(ym)) }); }
  modal(`Encerrar ${kindLabel}`, (close) => {
    const s = select('end_month', opts.length ? opts : [{ value: r.start_month, label: cap(monthLabel(r.start_month)) }], cur);
    const f = h('form',
      h('p.muted', `${r.client_name || r.description}: escolha o último mês que ainda tem cobrança. Os meses seguintes que não foram pagos saem das contas.`),
      field('Último mês', s),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-danger', { type: 'submit' }, 'Encerrar')));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      busy(f.querySelector('[type=submit]'), async () => {
        try { await api(`/fin/fixos/${r.id}`, { method: 'PUT', body: { end_month: s.value } }); close(); toast('Encerrado.'); reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return f;
  });
}

function recurringModal(kind, d, reload, r = null, opts = {}) {
  const isApp = opts.app || (r && r.kind === 'despesa' && r.category === APPS);
  const cur = d.today.slice(0, 7);
  const title = r ? 'Editar' : kind === 'receita' ? 'Nova mensalidade' : isApp ? 'Novo app ou ferramenta' : 'Nova despesa recorrente';
  modal(title, (close) => {
    const months = [];
    for (let i = -12; i <= 12; i++) months.push(addMonths(cur, i));
    if (r && !months.includes(r.start_month)) months.unshift(r.start_month);
    const startSel = select('start_month', months.map((m) => ({ value: m, label: cap(monthLabel(m)) })), r?.start_month || opts.start_month || cur);
    const endMonths = [{ value: '', label: 'Sem data para acabar' }, ...months.filter((m) => m >= cur).map((m) => ({ value: m, label: cap(monthLabel(m)) }))];
    if (r?.end_month && !endMonths.some((o) => o.value === r.end_month)) endMonths.push({ value: r.end_month, label: cap(monthLabel(r.end_month)) });
    const listId = 'fin-apps-' + Math.random().toString(36).slice(2);
    const f = h('form',
      kind === 'receita' ? field('Cliente', clientSelect(d, r?.client_id || opts.client_id)) : null,
      field(isApp ? 'Nome do app ou ferramenta' : 'Descrição',
        h('input', { type: 'text', name: 'description', maxLength: 160, required: true, value: r?.description || opts.description || (kind === 'receita' ? 'Mensalidade' : ''), list: isApp ? listId : null, placeholder: isApp ? 'Ex.: Canva Pro' : kind === 'despesa' ? 'Ex.: Contador' : '' })),
      isApp ? h('datalist', { id: listId }, APP_SUGGESTIONS.map((s) => h('option', { value: s }))) : null,
      h('div.grid-2',
        field('Valor', centsInput('valor', r?.amount_cents || opts.amount_cents, { required: true }), isApp ? 'O que cai na fatura do cartão, em reais.' : null),
        kind === 'despesa' ? field('Cobrança', select('interval_months', INTERVAL_OPTS, r?.interval_months || 1)) : field('Dia do vencimento', h('input', { type: 'number', name: 'due_day', min: 1, max: 31, value: r?.due_day || 10, required: true }))),
      h('div.grid-2',
        kind === 'despesa' ? field('Dia da cobrança', h('input', { type: 'number', name: 'due_day', min: 1, max: 31, value: r?.due_day || 10, required: true })) : null,
        field(kind === 'despesa' ? 'Primeira cobrança em' : 'Começa em', startSel),
        kind === 'receita' ? field('Termina em', select('end_month', endMonths, r?.end_month || ''), 'Ex.: fim do contrato.') : null),
      kind === 'despesa' && !isApp ? field('Categoria', select('category', CAT_DESPESA.filter((c) => c !== APPS).map((c) => ({ value: c, label: c })), r?.category || 'Outros')) : null,
      kind === 'despesa' ? field('Observação', h('input', { type: 'text', name: 'note', maxLength: 300, value: r?.note || '', placeholder: isApp ? 'Ex.: cartão final 1234' : '' })) : null,
      kind === 'despesa' && (r?.end_month || !isApp) ? field(r ? 'Termina em' : 'Até quando', select('end_month', endMonths, r?.end_month || '')) : null,
      h('p.small.muted', kind === 'receita'
        ? 'O Hub cria a cobrança de cada mês sozinho. Mudar o valor vale para as cobranças em aberto deste mês em diante.'
        : 'A despesa entra sozinha nos meses da cobrança. Mudar o valor vale para o que está em aberto deste mês em diante.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, r ? 'Salvar' : 'Cadastrar')));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const amount = toCents(f.valor.value);
      if (!(amount > 0)) { toast('Informe o valor.', 'erro'); return; }
      const b = {
        kind, description: f.description.value, amount_cents: amount, due_day: Number(f.due_day.value), start_month: f.start_month.value,
        category: kind === 'receita' ? 'Mensalidade' : isApp ? APPS : f.category.value,
        interval_months: kind === 'despesa' ? Number(f.interval_months.value) : 1,
        note: f.note ? f.note.value : '',
      };
      if (kind === 'receita') b.client_id = f.client_id.value;
      if (f.end_month) b.end_month = f.end_month.value || null;
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          await api(r ? `/fin/fixos/${r.id}` : '/fin/fixos', { method: r ? 'PUT' : 'POST', body: b });
          close(); toast(r ? 'Salvo.' : 'Cadastrado.'); reload();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return f;
  });
}

function apps({ d, reload }) {
  const list = d.fixos.filter((r) => r.kind === 'despesa' && r.category === APPS);
  const ativos = list.filter((r) => !r.encerrado);
  const mensal = ativos.reduce((s, r) => s + monthlyEq(r), 0);
  const cur = d.today.slice(0, 7);
  const esteMes = d.lancamentos.filter((e) => e.kind === 'despesa' && e.category === APPS && e.status !== 'cancelado' && e.competence === cur);
  const mensalidades = d.fixos.filter((r) => r.kind === 'receita' && !r.encerrado).length;
  return h('div',
    h('div.fin-kpis.fin-kpis-3',
      h('div.fin-kpi', h('small', 'Custo por mês'), h('b', money(mensal)), h('span', 'anuais divididos por 12')),
      h('div.fin-kpi', h('small', 'Custo por ano'), h('b', money(mensal * 12)), h('span', `${ativos.length} assinatura(s) ativa(s)`)),
      h('div.fin-kpi', h('small', 'Por cliente'), h('b', mensalidades ? money(Math.round(mensal / mensalidades)) : '—'), h('span', mensalidades ? `rateado entre ${mensalidades} mensalidade(s)` : 'cadastre as mensalidades'))),
    h('div.fin-bar',
      h('p.small.muted', 'Cada assinatura vira uma despesa no mês da cobrança. Marque "Paguei" em Despesas quando cair no cartão.'),
      h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => recurringModal('despesa', d, reload, null, { app: true }) }, icon('plus', 16), 'Adicionar app')),
    h('section.card', ativos.length ? h('div.rowlist', ativos.map((r) => {
      const row = recurringRow(r, d, reload, 'assinatura');
      const e = esteMes.find((x) => x.recurring_id === r.id);
      if (e) {
        row.insertBefore(statusBadge(e), row.querySelector('.row-actions'));
        if (!e.paid_at) row.querySelector('.row-actions').prepend(h('button.btn.btn-ok.btn-sm', { type: 'button', onclick: () => payModal(e, reload) }, icon('check', 16), 'Paguei'));
      }
      return row;
    })) : h('div.fin-empty-apps', h('p', 'Nenhum app cadastrado ainda.'), h('p.small.muted', 'Comece pelos que cobram no seu cartão todo mês: Canva, CapCut, ChatGPT, Google Workspace...'))),
    list.length > ativos.length ? h('details.card.fin-old', h('summary', `Assinaturas encerradas (${list.length - ativos.length})`),
      h('div.rowlist', list.filter((r) => r.encerrado).map((r) => recurringRow(r, d, reload, 'assinatura')))) : null);
}

function fixos({ d, reload }) {
  const rec = d.fixos.filter((r) => r.kind === 'receita');
  const desp = d.fixos.filter((r) => r.kind === 'despesa' && r.category !== APPS);
  const mrr = rec.filter((r) => !r.encerrado).reduce((s, r) => s + r.amount_cents, 0);
  const custo = d.fixos.filter((r) => r.kind === 'despesa' && !r.encerrado).reduce((s, r) => s + monthlyEq(r), 0);
  return h('div',
    h('div.fin-kpis.fin-kpis-3',
      h('div.fin-kpi', h('small', 'Mensalidades por mês'), h('b', money(mrr)), h('span', `${rec.filter((r) => !r.encerrado).length} cliente(s)`)),
      h('div.fin-kpi', h('small', 'Custos fixos por mês'), h('b', money(custo)), h('span', 'inclui apps e ferramentas')),
      h('div.fin-kpi', h('small', 'Sobra fixa por mês'), h('b', money(mrr - custo)), h('span', 'antes das despesas avulsas'))),
    h('section.card',
      h('div.fin-card-head', h('h2.section-title', 'Mensalidades dos clientes'),
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => recurringModal('receita', d, reload) }, icon('plus', 16), 'Nova mensalidade')),
      rec.length ? h('div.rowlist', rec.map((r) => recurringRow(r, d, reload, 'mensalidade'))) : h('p.empty-line', 'Nenhuma mensalidade. Cadastre a de cada cliente: o Hub cria as cobranças de todo mês.')),
    h('section.card',
      h('div.fin-card-head', h('h2.section-title', 'Despesas fixas'),
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => recurringModal('despesa', d, reload) }, icon('plus', 16), 'Nova despesa recorrente')),
      h('p.small.muted', 'Contador, freelas fixos, impostos, aluguel... Apps e ferramentas ficam na aba própria.'),
      desp.length ? h('div.rowlist', desp.map((r) => recurringRow(r, d, reload, 'despesa fixa'))) : h('p.empty-line', 'Nenhuma despesa fixa cadastrada.')));
}

// ---------- Simulador de preço (reforma tributária de 2027) ----------
// Números oficiais usados (conferidos em 16/12/2026):
// - CBS 2027: alíquota de referência 10,5% (Resolução do Senado nº 61/2026), cobrada a 10,4% em 2027 e 2028.
// - IBS 2027 e 2028: 0,1%. PIS e Cofins acabam em 2027. ISS continua até 2028 e cai aos poucos de 2029 a 2033.
// - MEI: valor fixo por mês (DAS); quem contrata MEI não tem crédito de CBS/IBS. Teto de R$ 81 mil por ano.
// - Simples Nacional: CBS/IBS dentro do DAS (padrão) ou por fora (regime regular), escolha feita em setembro para o ano seguinte.
// - Anexo III do Simples: faixas e parcela a deduzir da LC 123/2006; parte de PIS/Cofins (que vira CBS) aproximada por faixa.
export const TAX = {
  cbs: 0.104, ibs: 0.001, cbsRef: 0.105, meiDas: 8605, meiLimite: 8100000,
  anexo3: [ // até, nominal, dedução, parte do DAS que vira CBS (aprox.)
    [18000000, 0.06, 0, 0.156], [36000000, 0.112, 936000, 0.171], [72000000, 0.135, 1764000, 0.166],
    [180000000, 0.16, 3564000, 0.166], [360000000, 0.21, 12564000, 0.156], [480000000, 0.33, 64800000, 0.344],
  ],
  irpj: 0.048, csll: 0.0288, // Lucro Presumido para serviços (32% de presunção)
};
export function simplesRate(rbt12) {
  const rb = Math.max(rbt12, 1);
  const f = TAX.anexo3.find(([lim]) => rb <= lim) || TAX.anexo3[TAX.anexo3.length - 1];
  return { efetiva: Math.max(0, (rb * f[1] - f[2]) / rb), parteCbs: f[3], nominal: f[1] };
}
// Para receber "liquido" limpo, quanto cobrar em cada regime.
export function simulate({ liquido, rbt12, iss, creditos = 0, clienteCredita, meiDas = TAX.meiDas }) {
  const t = TAX.cbs + TAX.ibs;
  const out = [];
  // MEI: imposto fixo no mês, dividido pelo faturamento do mês
  const fat = Math.max(rbt12 / 12, 1);
  const meiShare = Math.min(0.9, meiDas / fat);
  const pMei = Math.round(liquido / (1 - meiShare));
  out.push({ id: 'mei', nome: 'MEI', nota: pMei, imposto: pMei - liquido, credito: 0 });
  // Simples, CBS/IBS dentro do DAS
  const s = simplesRate(rbt12);
  const pS = Math.round(liquido / (1 - s.efetiva));
  out.push({ id: 'simples', nome: 'ME no Simples (CBS e IBS dentro do DAS)', nota: pS, imposto: pS - liquido, credito: Math.round(pS * s.efetiva * s.parteCbs), aliquota: s.efetiva });
  // Simples, CBS/IBS por fora (regime regular): DAS sem a parte de PIS/Cofins + CBS/IBS destacados na nota
  const a2 = s.efetiva * (1 - s.parteCbs);
  const base2 = Math.round((liquido - creditos) / (1 - a2));
  const nota2 = Math.round(base2 * (1 + t));
  out.push({ id: 'simples-fora', nome: 'ME no Simples (CBS e IBS por fora)', nota: nota2, imposto: nota2 - liquido, credito: nota2 - base2, base: base2 });
  // Lucro Presumido: IRPJ + CSLL + ISS sobre o valor do serviço; CBS/IBS por fora
  const a3 = TAX.irpj + TAX.csll + iss;
  const base3 = Math.round((liquido - creditos) / (1 - a3));
  const nota3 = Math.round(base3 * (1 + t));
  out.push({ id: 'presumido', nome: 'Lucro Presumido', nota: nota3, imposto: nota3 - liquido, credito: nota3 - base3, base: base3 });
  for (const o of out) o.custoCliente = o.nota - (clienteCredita ? o.credito : 0);
  return out;
}

function simulador({ d, reload }) {
  const saved = JSON.parse(localStorage.getItem('fh:fin-sim') || '{}');
  const appsMensal = d.fixos.filter((r) => r.kind === 'despesa' && r.category === APPS && !r.encerrado).reduce((s, r) => s + monthlyEq(r), 0);
  const nMens = d.fixos.filter((r) => r.kind === 'receita' && !r.encerrado).length || 1;
  const mrr = d.fixos.filter((r) => r.kind === 'receita' && !r.encerrado).reduce((s, r) => s + r.amount_cents, 0);
  const v = {
    modo: saved.modo || 'custos', horas: saved.horas ?? 20, hora: saved.hora ?? 6000, outros: saved.outros ?? 0,
    ferramentas: Math.round(appsMensal / nMens), margem: saved.margem ?? 30, liquido: saved.liquido ?? 150000,
    rbt12: saved.rbt12 ?? (mrr ? mrr * 12 : 6000000), iss: saved.iss ?? 5, creditos: saved.creditos ?? 0, cliente: saved.cliente || 'empresa',
    regime: saved.regime || 'simples',
  };
  const out = h('div.fin-sim-out');
  const num = (name, value, attrs = {}) => h('input', { type: 'number', name, value, step: 'any', min: 0, ...attrs });
  const cin = (name, cents) => centsInput(name, cents);
  const modoSeg = h('div.seg', [['custos', 'Montar pelos custos'], ['direto', 'Já sei quanto quero receber']].map(([k, l]) => h(`button${v.modo === k ? '.on' : ''}`, { type: 'button', onclick: (e) => {
    v.modo = k; [...modoSeg.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget)); custos.hidden = k !== 'custos'; direto.hidden = k !== 'direto'; calc();
  } }, l)));
  const custos = h('div.fin-sim-group', { hidden: v.modo !== 'custos' },
    h('div.grid-2',
      field('Horas por mês com este cliente', num('horas', v.horas)),
      field('Valor da sua hora', cin('hora', v.hora))),
    h('div.grid-2',
      field('Outros custos do cliente por mês', cin('outros', v.outros), 'Freelas, gravação, deslocamento.'),
      field('Parte das ferramentas', cin('ferramentas', v.ferramentas), `Seus apps (${money(appsMensal)}/mês) divididos por ${nMens} cliente(s).`)),
    field('Margem de lucro (%)', num('margem', v.margem, { max: 300 })));
  const direto = h('div.fin-sim-group', { hidden: v.modo !== 'direto' },
    field('Quanto quer receber limpo por mês', cin('liquido', v.liquido), 'Depois de todos os impostos.'));
  const form = h('form.fin-sim-form', { onsubmit: (e) => e.preventDefault() },
    modoSeg, custos, direto,
    h('h3.fin-sim-sub', 'Sua empresa'),
    field('Como sua empresa está hoje', select('regime', [
      { value: 'mei', label: 'MEI' }, { value: 'simples', label: 'ME ou EPP no Simples Nacional' }, { value: 'simples-fora', label: 'Simples, com CBS e IBS por fora' }, { value: 'presumido', label: 'Lucro Presumido' },
    ], v.regime)),
    h('div.grid-2',
      field('Faturamento dos últimos 12 meses', cin('rbt12', v.rbt12), 'Define a faixa do Simples. Começa com as suas mensalidades × 12.'),
      field('ISS do município (%)', num('iss', v.iss, { max: 5 }), 'Só conta no Lucro Presumido (no Simples já está no DAS). Vai de 2% a 5%: confirme na prefeitura.')),
    field('Créditos de CBS/IBS nas suas compras, por mês, rateados', cin('creditos', v.creditos), 'Só para quem paga CBS/IBS por fora: imposto que veio destacado nas notas de compra.'),
    h('h3.fin-sim-sub', 'Quem é o cliente'),
    field('O cliente', select('cliente', [
      { value: 'empresa', label: 'Empresa no regime regular (Lucro Presumido ou Real): aproveita crédito' },
      { value: 'simples', label: 'Empresa do Simples ou MEI: em geral não aproveita crédito' },
      { value: 'pf', label: 'Pessoa física: não aproveita crédito' },
    ], v.cliente)));
  form.addEventListener('input', calc);
  form.addEventListener('change', calc);

  function read() {
    const c = (n) => { const x = toCents(form[n].value); return Number.isFinite(x) ? x : 0; };
    const n = (k) => Math.max(0, Number(form[k].value) || 0);
    Object.assign(v, { horas: n('horas'), hora: c('hora'), outros: c('outros'), ferramentas: c('ferramentas'), margem: n('margem'), liquido: c('liquido'), rbt12: c('rbt12'), iss: Math.min(5, n('iss')), creditos: c('creditos'), cliente: form.cliente.value, regime: form.regime.value });
    meiAlert.hidden = v.regime !== 'mei';
    const { ferramentas, ...keep } = v; void ferramentas;
    localStorage.setItem('fh:fin-sim', JSON.stringify(keep));
  }
  function calc() {
    read();
    const custo = Math.round(v.horas * v.hora + v.outros + v.ferramentas);
    const liquido = v.modo === 'custos' ? Math.round(custo * (1 + v.margem / 100)) : v.liquido;
    if (!(liquido > 0)) { clear(out, h('p.empty-line', 'Preencha os valores para ver a simulação.')); return; }
    const rows = simulate({ liquido, rbt12: v.rbt12, iss: v.iss / 100, creditos: v.creditos, clienteCredita: v.cliente === 'empresa' });
    const meiOk = v.rbt12 <= TAX.meiLimite;
    const valid = rows.filter((r) => r.id !== 'mei' || meiOk);
    const best = valid.reduce((a, b) => (b.custoCliente < a.custoCliente ? b : a));
    const s = simplesRate(v.rbt12);
    clear(out,
      h('div.fin-sim-target',
        h('small', 'Você quer receber limpo'), h('b', money(liquido)),
        v.modo === 'custos' ? h('span', `custos ${money(custo)} + margem de ${v.margem}% (${money(liquido - custo)})`) : null),
      h('div.fin-sim-cards', rows.map((r) => {
        const isBest = r === best;
        const warn = r.id === 'mei' ? (meiOk ? 'Serviços de marketing não estão na lista de atividades do MEI. Confira com seu contador.' : `Faturamento acima do teto do MEI (${money(TAX.meiLimite)} por ano).`) : null;
        return h(`div.fin-sim-card${isBest ? '.best' : ''}${r.id === 'mei' && !meiOk ? '.off' : ''}`,
          isBest ? h('span.fin-best', icon('check', 14), 'Menor custo para este cliente') : null,
          r.id === v.regime ? h('span.fin-now', 'Seu regime hoje') : null,
          h('h4', r.nome),
          h('div.fin-sim-price', h('small', 'Valor da nota'), h('b', money(r.nota))),
          h('dl',
            h('dt', 'Impostos'), h('dd', `${money(r.imposto)} (${((r.imposto / r.nota) * 100).toFixed(1).replace('.', ',')}%)`),
            r.base ? [h('dt', 'Serviço + CBS/IBS'), h('dd', `${money(r.base)} + ${money(r.nota - r.base)}`)] : null,
            h('dt', 'Crédito que o cliente recupera'), h('dd', r.credito ? money(r.credito) : 'nenhum'),
            h('dt', 'Custo real para o cliente'), h('dd', h('b', money(r.custoCliente)))),
          warn ? h('p.fin-sim-warn', icon('alert', 14), warn) : null,
          h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => recurringModal('receita', d, reload, null, { amount_cents: r.nota, description: 'Mensalidade' }) }, icon('plus', 16), 'Criar mensalidade com este valor'));
      })),
      h('p.small.muted.fin-sim-note',
        `Simples, Anexo III: alíquota efetiva de ${(s.efetiva * 100).toFixed(2).replace('.', ',')}% para ${money(v.rbt12)} em 12 meses. `,
        `CBS de ${(TAX.cbs * 100).toFixed(1).replace('.', ',')}% (referência de 10,5% fixada pelo Senado, Resolução nº 61/2026) e IBS de 0,1% em 2027. `,
        'O crédito do cliente no Simples é aproximado (a parte do DAS que corresponde à CBS). No Lucro Presumido não entram o adicional de IRPJ nem a folha de pagamento. ',
        h('b', 'É uma estimativa para negociar preço: confirme o enquadramento com seu contador.')));
  }

  const meiAlert = h('div.notice.notice-warn.fin-sim-alert', { hidden: v.regime !== 'mei' }, icon('alert', 18), h('div',
    h('b', 'MEI e serviços de marketing. '),
    'Agência, social media e marketing digital em geral não estão na lista de atividades permitidas ao MEI, e o MEI tem teto de R$ 81 mil por ano. ',
    'Confira com seu contador se a atividade do seu CNPJ está certa e se vale virar ME no Simples Nacional.'));
  const wrap = h('div.fin-sim',
    h('section.card',
      h('h2.section-title', 'Quanto cobrar em 2027'),
      h('p.small.muted', 'Compara o preço do mesmo serviço em cada regime com as regras da reforma tributária para 2027 (CBS e IBS no lugar de PIS e Cofins).'),
      meiAlert, form),
    h('section.card.fin-sim-res', h('h2.section-title', 'Resultado'), out));
  calc();
  return wrap;
}

// ---------- Faturas do cliente ----------
export async function faturas(main) {
  const r = await api('/fin/minhas');
  const abertas = r.faturas.filter((f) => f.status !== 'pago');
  const pix = r.pix || {};
  clear(main,
    h('div.appr-head', h('h1', 'Faturas'), h('p.muted', `Suas cobranças ${agency.genero === 'o' ? 'do' : 'da'} ${agency.curto}.`)),
    abertas.length ? h('div.fin-kpis.fin-kpis-1', h(`div.fin-kpi${abertas.some((f) => f.status === 'atrasado') ? '.crit' : ''}`, h('small', 'Em aberto'), h('b', money(abertas.reduce((s, f) => s + f.amount_cents, 0))), h('span', `${abertas.length} fatura(s)`))) : null,
    pix.pix_key && abertas.length ? h('section.card.fin-pix-cli',
      h('h2.section-title', 'Pagar com Pix'),
      h('div.fin-pix-key', h('code', pix.pix_key), h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => copyText(pix.pix_key, 'Chave Pix copiada.') }, icon('copy', 16), 'Copiar chave')),
      pix.pix_name ? h('p.small.muted', `Em nome de ${pix.pix_name}`) : null,
      pix.note ? h('p.small', pix.note) : null) : null,
    h('section.card', r.faturas.length ? h('div.rowlist', r.faturas.map((f) => h('div.fin-row',
      h('span.r-main', h('b', `${cap(monthLabel(f.competence))}`), h('small', `${f.description} · ${f.paid_at ? `paga em ${ddmmyy(f.paid_at)}` : `vence ${ddmmyy(f.due_date)}`}`)),
      h('span.fin-val', money(f.paid_cents ?? f.amount_cents)),
      statusBadge(f))))
      : h('p.empty-line', 'Nenhuma fatura por aqui.')));
  document.title = `Faturas · ${agency.hub}`;
}
