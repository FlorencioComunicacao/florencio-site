// Gestão financeira (só administradoras): Hoje, contas e extrato, resultado x caixa, previsão de 13 semanas,
// jornada de metas, configurações e o botão "+ Lançar". Cada tela busca os próprios dados no servidor.
// Nada aqui envia cobrança ou mexe em banco de verdade: só registra o que aconteceu.
import { api } from '../api.js';
import { h, clear, icon, field, select, busy, toast, modal, confirmDialog, monthName, todaySP } from '../ui.js';

// ---------- Utilidades ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const money = (c) => BRL.format((c || 0) / 100);
const signed = (c) => (c > 0 ? '+' : c < 0 ? '−' : '') + BRL.format(Math.abs(c || 0) / 100);
const pct = (x, d = 1) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(d).replace('.', ',')}%`);
function toCents(s) {
  let t = String(s ?? '').replace(/[^\d,.-]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(t)) t = t.replace(/\./g, '');
  return Math.round(Number(t) * 100);
}
const centsInput = (name, cents, attrs = {}) => h('input', { type: 'text', name, inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', value: cents ? (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', ...attrs });
const addMonths = (ym, n) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const monthLabel = (ym, short = false) => { const [y, m] = ym.split('-').map(Number); const n = monthName(m); return short ? `${n.slice(0, 3)}/${String(y).slice(2)}` : `${n} de ${y}`; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const br = (d) => (d ? d.split('-').reverse().join('/') : '');
const ddmm = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);
const C_IN = '#00928A', C_OUT = '#C0672A';

// Carrega dados de forma assíncrona dentro de uma caixa que a tela já mostra.
function lazy(cls, fn) {
  const box = h(`div.${cls}`, h('p.muted.fin-loading', 'Carregando…'));
  Promise.resolve().then(() => fn(box)).catch((x) => clear(box, h('p.empty-line', x.message)));
  return box;
}
// Erro de rede: nada foi confirmado. A mesma chave é reaproveitada, então tentar de novo não duplica.
const errMsg = (x) => (x.status === 0 ? 'Sem conexão: nada foi confirmado. Tente de novo (o Hub não registra duas vezes).' : x.message);
const tile = (label, value, sub, cls = '') => h(`div.fin-kpi${cls}`, h('small', label), h('b', value), sub ? h('span', sub) : null);

// ---------- Hoje ----------
export function hoje(ctx) {
  return lazy('fin-hoje', async (box) => {
    const d = await api('/fin/hoje');
    const c = d.caixa;
    const q = (pergunta, valor, sub, aba, extra = null, cls = '') => h(`button.fin-q${cls}`, { type: 'button', onclick: () => ctx.go(aba) },
      h('div.fin-q-txt', h('small', pergunta), h('b', valor), sub ? h('span', sub) : null, extra),
      h('span.fin-q-go', icon('right', 18)));
    const parcialChip = () => (d.parcial ? h('em.fin-chip', 'estimativa parcial') : null);
    const q1 = !c.contas
      ? q('Quanto posso usar hoje?', 'Ainda indisponível', 'Cadastre a conta do banco com o saldo de abertura e confira o extrato.', 'contas')
      : q('Quanto posso usar hoje?', c.limite === null ? money(c.folga_hoje) : money(c.limite),
        `${c.limite === null ? 'Folga de hoje; o limite para gastos fica suspenso até os dados fecharem. ' : 'Livre sem furar o piso nas próximas 13 semanas. '}Saldo ${money(c.saldo)} · conferido ${money(c.conciliado)} · protegido ${money(c.protegido)} · piso ${money(c.piso)}`,
        'contas', parcialChip());
    const m = d.risco.menor;
    const q2 = !c.contas ? q('Vou ficar sem caixa?', 'Sem base', 'Sem saldo de abertura não dá para prever.', 'semanas')
      : q('Vou ficar sem caixa?', m ? `${money(m.saldo)} em ${ddmm(m.date)}` : '—',
        d.risco.deficit ? `Faltam ${money(d.risco.deficit)} até o piso. ${m.causa ? 'Maior saída até lá: ' + m.causa.label + '.' : ''}` : `Menor saldo previsto nas 13 semanas. Folga mínima ${money(m?.folga)}.`,
        'semanas', parcialChip(), d.risco.deficit ? '.crit' : '');
    const mm = d.mes;
    const q3 = q('O mês está dando lucro?', money(mm.resultado),
      `Receita ${money(mm.receita)} · margem ${money(mm.margem)} (${pct(mm.taxa)}) · resultado operacional ${money(mm.operacional)} · caixa gerado ${signed(mm.geracao)}`, 'resultado', null, mm.resultado < 0 ? '.neg' : '');
    const mt = d.meta;
    const q4 = mt.tem_plano && mt.meta !== null
      ? q('Qual é a distância da meta?', money(mt.lacuna), `Meta do mês ${money(mt.meta)} · realizado ${money(mt.realizado)} · carteira contratada ${money(mt.carteira)} · funil ainda não ligado`, 'jornada')
      : q('Qual é a distância da meta?', mt.tem_plano ? 'Sem meta para este mês' : 'Meta não cadastrada', mt.tem_plano ? 'A jornada começa em outro mês.' : 'Importe a curva de metas na Jornada.', 'jornada');
    const al = d.alertas;
    const alertas = h('section.card.fin-alertas',
      h('h2.section-title', 'Quais decisões pedem minha atenção?'),
      al.length ? h('div.rowlist', al.map((a) => h('div.fin-alerta',
        h('div', h('b', a.titulo), h('p.muted', a.causa), a.alternativas.length ? h('ul', a.alternativas.map((x) => h('li', x))) : null),
        h('div.row-actions',
          a.recurring_id ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => renovacao(a.recurring_id, 'nao_renova') }, 'Não renova') : null,
          a.recurring_id ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => renovacao(a.recurring_id, 'renovado') }, 'Renovou') : null,
          h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => ctx.go(a.aba) }, a.id === 'caixa' || a.id === 'concentracao' ? 'Simular' : 'Ver'))))) : h('p.empty-line', 'Nada pedindo atenção agora.'));
    async function renovacao(id, v) {
      try { await api(`/fin/fixos/${id}/renovacao`, { method: 'PUT', body: { renewal: v } }); toast('Decisão registrada.'); ctx.go('hoje'); } catch (x) { toast(x.message, 'erro'); }
    }
    const k = d.carteira;
    const resumo = [];
    if (k.n) {
      resumo.push(`Carteira declarada de ${money(k.total)} por mês em ${k.n} contrato(s).`);
      for (const t of k.terminando) resumo.push(`${money(t.valor)} dependem da renovação de ${t.nome} após ${monthLabel(t.fim)}.`);
      if (k.proximo_mes !== k.total) resumo.push(`Base indicativa de ${monthLabel(k.mes_seguinte)}: ${money(k.proximo_mes)}.`);
    } else resumo.push('Nenhuma mensalidade cadastrada ainda.');
    if (!c.contas) resumo.push('Saldo livre ainda indisponível. Informe o saldo de abertura e confira o extrato.');
    if (c.a_identificar) resumo.push(`${money(c.a_identificar)} estão em "Conta a identificar".`);
    clear(box,
      h('p.fin-resumo', resumo.join(' '), h('small.muted', ` Dados até ${br(d.corte)}.`)),
      h('section.card.fin-qs', q1, q2, q3, q4),
      alertas,
      d.faltas.length ? h('section.card.fin-faltas', h('h2.section-title', 'Para os números ficarem completos'),
        h('ul', d.faltas.map((f) => h('li', h('button.linklike', { type: 'button', onclick: () => ctx.go(f.aba) }, f.texto))))) : null,
      d.concentracao ? h('p.muted.fin-nota', `Maior cliente: ${d.concentracao.nome}, ${pct(d.concentracao.share, 2)} da carteira. Ticket médio ${money(k.ticket)}.`) : null);
  });
}

// ---------- Contas e extrato ----------
let contaSel = null;
export function contas(ctx) {
  return lazy('fin-contas', async (box) => {
    const d = await api('/fin/contas');
    const bancos = d.contas.filter((a) => a.role === 'banco');
    const transito = d.contas.find((a) => a.role === 'transito');
    if (!contaSel || !d.contas.some((a) => a.id === contaSel)) contaSel = bancos[0]?.id || (transito?.saldo ? transito.id : null);
    const extrato = h('div.fin-extrato');
    const card = (a) => h(`button.fin-conta${a.id === contaSel ? '.on' : ''}${a.active ? '' : '.off'}`, { type: 'button', onclick: () => { contaSel = a.id; ctx.go('contas'); } },
      h('small', a.role === 'transito' ? 'Pendência' : a.active ? 'Conta' : 'Desativada'), h('b', a.name), h('strong', money(a.saldo)),
      h('span', a.role === 'transito' ? 'Pagamentos sem banco definido' : `Conferido ${money(a.conciliado)}${a.pendentes ? ` · ${a.pendentes} a conferir` : ''}`));
    clear(box,
      h('div.fin-toolbar', h('p.muted', 'Saldo de cada conta pelo que foi lançado. Marque "Conferido" quando o movimento aparecer no extrato do banco.'),
        h('button.btn.btn-primary', { type: 'button', onclick: () => contaModal(null, () => ctx.go('contas')) }, icon('plus', 18), 'Nova conta')),
      bancos.length || transito?.saldo ? h('div.fin-contas-grid', bancos.map(card), transito && transito.saldo ? card(transito) : null)
        : h('section.card.fin-start', h('h2.section-title', 'Comece pela conta do banco'),
          h('p', 'Informe o nome (ex.: banco PJ), a data e o saldo que o app do banco mostra nesse dia. Movimentos antes dessa data já estão nesse saldo.')),
      extrato);
    if (contaSel) drawExtrato(extrato, contaSel, ctx);
  });
}

async function drawExtrato(box, id, ctx) {
  clear(box, h('p.muted.fin-loading', 'Carregando extrato…'));
  const d = await api(`/fin/contas/${id}/extrato`);
  const a = d.conta;
  const conf = d.conferencias[0];
  const toggle = async (mv, on) => {
    try { await api(on ? '/fin/conciliar' : '/fin/desconciliar', { method: 'POST', body: { journal_id: mv.journal_id, account_id: a.id } }); ctx.go('contas'); } catch (x) { toast(errMsg(x), 'erro'); }
  };
  const estornar = async (mv) => {
    if (!(await confirmDialog('Desfazer movimento', `${mv.description} (${money(Math.abs(mv.amount_cents))}). O Hub registra um estorno; o original continua no histórico.`, 'Desfazer'))) return;
    try { await api(`/fin/estornar/${mv.journal_id}`, { method: 'POST', body: {} }); toast('Movimento desfeito.'); ctx.go('contas'); } catch (x) { toast(x.message, 'erro'); }
  };
  const checkForm = h('form.fin-inline',
    field('Saldo no app do banco', centsInput('bal', 0, { required: true })),
    field('Em', h('input', { type: 'date', name: 'date', value: d.today, max: d.today, required: true })),
    h('button.btn.btn-ghost', { type: 'submit' }, 'Comparar'));
  checkForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = toCents(checkForm.bal.value);
    if (!Number.isFinite(v)) { toast('Informe o saldo.', 'erro'); return; }
    busy(checkForm.querySelector('[type=submit]'), async () => {
      try { await api(`/fin/contas/${a.id}/saldo-banco`, { method: 'POST', body: { date: checkForm.date.value, balance_cents: v } }); ctx.go('contas'); } catch (x) { toast(x.message, 'erro'); }
    });
  });
  const KIND = { abertura: 'Saldo de abertura', liquidacao: 'Recebimento/pagamento', transferencia: 'Transferência', aporte: 'Aporte', retirada: 'Retirada', estorno: 'Estorno', reconhecimento: 'Reconhecimento' };
  clear(box, h('section.card',
    h('div.fin-card-head', h('h2.section-title', `Extrato · ${a.name}`),
      a.role === 'banco' ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => contaModal(a, () => ctx.go('contas')) }, 'Editar conta') : null),
    a.role === 'banco' ? h('div.fin-check', checkForm,
      conf ? h(`p.${conf.diferenca ? 'fin-crit' : 'muted'}`, conf.diferenca ? icon('alert', 14) : icon('check', 14),
        ` Em ${br(conf.date)}: banco ${money(conf.balance_cents)}, Hub ${money(conf.hub)}${conf.diferenca ? ` · diferença ${signed(conf.diferenca)} a explicar` : ' · bate'}`) : null) : null,
    d.movimentos.length ? h('div.table-wrap', h('table.fin-tab.fin-ext',
      h('thead', h('tr', h('th', 'Data'), h('th', 'Movimento'), h('th.num', 'Valor'), h('th.num', 'Saldo'), h('th', 'Conferido'), h('th', ''))),
      h('tbody', d.movimentos.map((mv) => h(`tr${mv.estornado_por || mv.reverses_id ? '.fin-anulado' : ''}`,
        h('td.fin-date', br(mv.date)),
        h('td', h('span', mv.description), h('small.muted', ` ${KIND[mv.kind] || mv.kind}${mv.estornado_por ? ' · desfeito' : ''}`)),
        h(`td.num${mv.amount_cents < 0 ? '.neg' : ''}`, signed(mv.amount_cents)),
        h('td.num', money(mv.saldo)),
        h('td', mv.kind === 'abertura' ? h('small.muted', '—') : (mv.estornado_por || mv.reverses_id) && !mv.conciliado ? h('small.muted', 'anulado') : h('label.fin-ok', h('input', { type: 'checkbox', checked: mv.conciliado, onchange: (e) => toggle(mv, e.target.checked) }), mv.conciliado ? 'sim' : 'não')),
        h('td', ['transferencia', 'aporte', 'retirada'].includes(mv.kind) && !mv.estornado_por ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => estornar(mv) }, 'Desfazer') : null)))))) : h('p.empty-line', 'Nenhum movimento ainda.')));
}

function contaModal(a, done) {
  const today = todaySP();
  modal(a ? 'Editar conta' : 'Nova conta bancária', (close) => {
    const f = h('form',
      field('Nome', h('input', { type: 'text', name: 'name', value: a?.name || '', required: true, maxlength: 60, placeholder: 'Ex.: banco PJ' })),
      a ? null : field('Saldo em', h('input', { type: 'date', name: 'date', value: today, max: today, required: true }), 'Movimentos antes desta data já estão no saldo.'),
      field(a ? 'Saldo de abertura' : 'Saldo nesse dia', centsInput('saldo', a ? null : 0), a ? 'Corrigir gera estorno do saldo antigo e um novo lançamento.' : 'O que o app do banco mostra. Pode ser zero.'),
      a ? h('label.check', h('input', { type: 'checkbox', name: 'active', checked: !!a.active }), ' Conta ativa') : null,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    const chave = newKey();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = f.saldo.value.trim() === '' ? (a ? undefined : 0) : toCents(f.saldo.value);
      if (v !== undefined && !Number.isFinite(v)) { toast('Saldo inválido.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          if (a) await api(`/fin/contas/${a.id}`, { method: 'PUT', body: { name: f.name.value, active: f.active.checked, opening_cents: v, versao: a.updated_at } });
          else await api('/fin/contas', { method: 'POST', body: { name: f.name.value, opening_date: f.date.value, opening_cents: v, chave } });
          close(); toast('Conta salva.'); done();
        } catch (x) { toast(errMsg(x), 'erro'); }
      });
    });
    return f;
  });
}

// ---------- Resultado (competência) x caixa ----------
let resCliente = '';
export function resultado(ctx) {
  return lazy('fin-res', async (box) => {
    const d = await api(`/fin/resultado?mes=${ctx.mes}${resCliente ? '&cliente=' + resCliente : ''}`);
    const linhas = (dre) => d.linhas.filter((l) => l.dre === dre);
    const row = (label, v, prev, cls = '', detail = null) => {
      const tr = h(`tr${cls}`, h('td', label), h(`td.num${v < 0 ? '.neg' : ''}`, money(v)), h('td.num.muted', d.bruta ? pct(v / d.bruta) : 'sem base'), h('td.num.muted', prev === null ? '' : money(prev)));
      return detail && detail.length ? [tr, ...detail.map((l) => h('tr.fin-sub', h('td', l.name), h('td.num', money(l.valor)), h('td.num.muted', d.bruta ? pct(l.valor / d.bruta) : ''), h('td', '')))] : [tr];
    };
    const cx = d.caixa;
    const sel = select('cliente', [{ value: '', label: 'Todos os clientes e a agência' }, ...ctx.d.clientes.map((c) => ({ value: c.id, label: c.name }))], resCliente);
    sel.addEventListener('change', () => { resCliente = sel.value; ctx.go('resultado'); });
    clear(box,
      h('div.fin-toolbar', h('p.muted', `Resultado pelo mês do serviço (competência) e caixa pelo dia em que o dinheiro entrou ou saiu. Dados até ${br(d.corte)}.`), field('Filtrar', sel)),
      d.nao_reconhecidos ? h('p.fin-crit', icon('alert', 14), ` ${d.nao_reconhecidos} lançamento(s) deste mês ainda não entraram no resultado (mês futuro).`) : null,
      h('div.fin-res-grid',
        h('section.card', h('h2.section-title', `Resultado de ${monthLabel(d.mes)}`),
          h('div.table-wrap', h('table.fin-tab.fin-dre',
            h('thead', h('tr', h('th', ''), h('th.num', 'Valor'), h('th.num', '% receita'), h('th.num', monthLabel(d.anterior.mes, true)))),
            h('tbody',
              row('Receita própria bruta', d.bruta, d.anterior.bruta, '.fin-strong', linhas('receita')),
              row('(−) Descontos e tributos', -d.deducoes, null, '', linhas('deducao')),
              row('= Receita líquida', d.liquida, null, '.fin-strong'),
              row('(−) Custos variáveis', -d.variaveis, null, '', linhas('variavel')),
              row(`= Margem de contribuição (${pct(d.taxa)})`, d.margem, d.anterior.margem, '.fin-strong'),
              row('(−) Custos fixos e estrutura', -d.fixos, null, '', linhas('fixo')),
              row('= Resultado operacional', d.operacional, null, '.fin-strong'),
              row('(±) Resultado financeiro', d.financeiro, null, '', linhas('financeiro')),
              row('= Resultado do mês', d.resultado, d.anterior.resultado, '.fin-total')))),
          h('p.muted.fin-nota', d.equilibrio !== null ? `Ponto de equilíbrio: receita líquida de ${money(d.equilibrio)} (custos fixos ÷ taxa de contribuição).`
            : d.margem <= 0 && d.liquida > 0 ? 'Margem de contribuição nula ou negativa: vender mais nas condições atuais não cobre a estrutura.' : 'Sem receita no mês: ponto de equilíbrio sem base.')),
        h('section.card', h('h2.section-title', `Caixa de ${monthLabel(d.mes)}`),
          h('div.table-wrap', h('table.fin-tab', h('tbody',
            h('tr', h('td', 'Recebimentos'), h('td.num', signed(cx.recebimentos))),
            h('tr', h('td', 'Pagamentos'), h('td.num.neg', signed(cx.pagamentos))),
            cx.estornos ? h('tr', h('td', 'Estornos'), h('td.num', signed(cx.estornos))) : null,
            cx.transferencias ? h('tr', h('td', 'Tarifas de transferência'), h('td.num', signed(cx.transferencias))) : null,
            h('tr.fin-strong', h('td', 'Caixa da operação'), h('td.num', signed(cx.operacional))),
            h('tr', h('td', 'Aportes da sócia'), h('td.num', signed(cx.aportes))),
            h('tr', h('td', 'Retiradas'), h('td.num', signed(cx.retiradas))),
            h('tr.fin-total', h('td', 'Caixa gerado no mês'), h('td.num', signed(cx.geracao))),
            cx.abertura ? h('tr', h('td.muted', 'Saldos de abertura lançados no mês (fora da geração)'), h('td.num.muted', signed(cx.abertura))) : null))),
          d.client ? h('p.muted.fin-nota', `Recebido deste cliente no mês: ${money(d.recebido_cliente)}. As linhas de caixa acima são da agência toda.`) : null,
          h('p.muted.fin-nota', `Diferença entre resultado e caixa: ${signed(d.resultado - cx.geracao)}. Vem de cobranças ainda não recebidas, recebimentos de meses anteriores, contas a pagar e movimentos da sócia.`))));
  });
}

// ---------- Previsão de 13 semanas ----------
const sc = { atraso: 0, sem_maior: false, atrasados: false };
export function semanas(ctx) {
  return lazy('fin-sem', async (box) => {
    const qs = new URLSearchParams();
    if (sc.atraso) qs.set('atraso', sc.atraso);
    if (sc.sem_maior) qs.set('sem_maior', '1');
    if (sc.atrasados) qs.set('atrasados', '1');
    const d = await api('/fin/semanas?' + qs);
    const chk = (label, on, set) => h('label.chip-check', h('input', { type: 'checkbox', checked: on, onchange: (e) => { set(e.target.checked); ctx.go('semanas'); } }), h('span', label));
    const maxAbs = Math.max(1, ...d.semanas.map((w) => Math.abs(w.fechamento)));
    const m = d.menor;
    clear(box,
      h('div.fin-sc', h('small.muted', 'Simular (não muda nenhum dado):'),
        chk(`${d.maior_cliente || 'Maior cliente'} paga 30 dias depois`, sc.atraso === 30, (v) => { sc.atraso = v ? 30 : 0; }),
        chk('60 dias depois', sc.atraso === 60, (v) => { sc.atraso = v ? 60 : 0; }),
        chk(`Perder ${d.maior_cliente || 'o maior cliente'}`, sc.sem_maior, (v) => { sc.sem_maior = v; }),
        chk('Atrasados pagam em 15 dias', sc.atrasados, (v) => { sc.atrasados = v; })),
      h('div.fin-kpis',
        tile('Saldo hoje', money(d.abertura), 'contas bancárias'),
        tile('Menor saldo', m ? money(m.saldo) : '—', m ? `em ${br(m.date)}` : '', m && m.folga < 0 ? '.crit' : ''),
        tile('Folga mínima', m ? money(m.folga) : '—', `depois de protegidos e piso (${money(d.piso)})`, m && m.folga < 0 ? '.crit' : ''),
        tile('Livre para gasto opcional', d.limite === null ? 'Suspenso' : money(d.limite), d.limite === null ? `estimativa: ${money(d.limite_estimado)} (dados incompletos)` : 'sem furar o piso')),
      d.primeiro_risco ? h('p.fin-crit', icon('alert', 14), ` Primeiro dia abaixo do piso: ${br(d.primeiro_risco)}. Déficit máximo ${money(d.deficit)}.${m?.causa ? ` Maior saída até lá: ${m.causa.label} (${money(-m.causa.amount_cents)}).` : ''}`) : null,
      h('section.card', h('h2.section-title', 'Semana a semana'),
        h('div.table-wrap', h('table.fin-tab.fin-weeks',
          h('thead', h('tr', h('th', 'Semana'), h('th.num', 'Abertura'), h('th.num', 'Entradas'), h('th.num', 'Saídas'), h('th.num', 'Fechamento'), h('th.num', 'Folga mínima'), h('th', ''))),
          h('tbody', d.semanas.map((w) => h(`tr${w.folga_min < 0 ? '.fin-risk' : ''}`,
            h('td.fin-date', `${ddmm(w.inicio)}–${ddmm(w.fim)}`), h('td.num', money(w.abertura)), h('td.num', w.entradas ? signed(w.entradas) : '—'), h('td.num.neg', w.saidas ? signed(w.saidas) : '—'),
            h('td.num', money(w.fechamento)), h(`td.num${w.folga_min < 0 ? '.neg' : ''}`, money(w.folga_min)),
            h('td.fin-barcell', h('i', { style: { width: `${Math.round((Math.abs(w.fechamento) / maxAbs) * 100)}%`, background: w.fechamento < 0 ? C_OUT : C_IN } })))))))),
      d.atrasados.length ? h('section.card', h('h2.section-title', `Fora da previsão: ${d.atrasados.length} cobrança(s) atrasada(s)`),
        h('div.rowlist', d.atrasados.map((t) => h('div.row', h('div.r-main', h('b', t.client_name || t.description), h('small', `${t.description} · venceu ${br(t.due_date)}`)), h('b.fin-val', money(t.aberto_cents)))))) : null,
      h('details.card.fin-det', h('summary', `Entradas e saídas previstas (${d.fluxos.length})`),
        h('div.rowlist', d.fluxos.map((f) => h('div.row', h('div.r-main', h('b', f.label), h('small', br(f.date))), h(`b.fin-val${f.amount_cents < 0 ? '.neg' : ''}`, signed(f.amount_cents)))))),
      h('details.card.fin-det', h('summary', 'Premissas do cálculo'), h('ul', d.premissas.map((p) => h('li', p)), d.parcial ? d.faltas.map((x) => h('li.fin-crit', x.texto)) : null)));
  });
}

// ---------- Jornada ----------
const jr = { versao: '', ano: null, metrica: 'receita', venda: 0, vendaInicio: '' };
export function jornada(ctx) {
  return lazy('fin-jor', async (box) => {
    const d = await api('/fin/jornada' + (jr.versao ? `?versao=${jr.versao}` : ''));
    if (!d.versao) { clear(box, importPlan(ctx, true)); return; }
    const anos = [...new Set(d.meses.map((x) => x.mes.slice(0, 4)))];
    if (!jr.ano || !anos.includes(jr.ano)) jr.ano = anos.includes(d.cur.slice(0, 4)) ? d.cur.slice(0, 4) : anos[0];
    if (!jr.vendaInicio) jr.vendaInicio = addMonths(d.cur, 1);
    const meses = d.meses.filter((x) => x.mes.startsWith(jr.ano));
    // Métrica: cada uma compara com a meta certa, sem misturar séries.
    const M = {
      receita: { label: 'Receita do mês (competência)', real: (x) => x.realizado, meta: (x) => x.meta },
      recorrencia: { label: 'Recorrência (mensalidades + licenças)', real: (x) => (x.mes <= d.cur ? x.carteira : null), meta: (x) => x.agencia + x.hub },
      caixa: { label: 'Caixa recebido', real: (x) => x.caixa, meta: (x) => x.meta },
      acumulado: { label: 'Acumulado no ano', real: null, meta: null },
    }[jr.metrica];
    let serie;
    if (jr.metrica === 'acumulado') {
      let a = 0, r = 0, known = true;
      serie = meses.map((x) => { a += x.meta; if (x.realizado === null) known = false; else r += x.realizado; return { mes: x.mes, meta: a, real: known && x.realizado !== null ? r : null, cart: null, cartRen: null }; });
    } else {
      serie = meses.map((x) => ({ mes: x.mes, meta: M.meta(x), real: M.real(x), cart: jr.metrica === 'caixa' ? null : x.carteira, cartRen: jr.metrica === 'caixa' ? null : x.carteira_renovando, original: x.meta_original }));
    }
    // Nova venda: soma à carteira a partir do mês de início (simulação, não grava nada).
    const venda = jr.venda > 0 ? jr.venda : 0;
    if (venda && jr.metrica !== 'caixa' && jr.metrica !== 'acumulado') serie = serie.map((s) => ({ ...s, cartVenda: s.mes >= jr.vendaInicio && s.cart !== null ? s.cart + venda : null }));
    const dez = d.meses.find((x) => x.mes === `${jr.ano}-12`);
    const r = d.ritmo?.ate_primeira_meta;
    const versaoSel = select('versao', d.versoes.map((v) => ({ value: v.id, label: `${v.name}${v.kind === 'original' ? ' (original)' : ''}` })), d.versao.id);
    versaoSel.addEventListener('change', () => { jr.versao = versaoSel.value; ctx.go('jornada'); });
    const metSel = select('metrica', [['receita', 'Receita do mês'], ['recorrencia', 'Recorrência'], ['caixa', 'Caixa recebido'], ['acumulado', 'Acumulado no ano']].map(([value, label]) => ({ value, label })), jr.metrica);
    metSel.addEventListener('change', () => { jr.metrica = metSel.value; ctx.go('jornada'); });
    const vendaForm = h('form.fin-inline',
      field('Nova venda (por mês)', centsInput('v', venda)),
      field('A partir de', h('input', { type: 'month', name: 'ini', value: jr.vendaInicio })),
      h('button.btn.btn-ghost', { type: 'submit' }, 'Simular'));
    vendaForm.addEventListener('submit', (ev) => { ev.preventDefault(); const v = toCents(vendaForm.v.value); jr.venda = Number.isFinite(v) ? v : 0; jr.vendaInicio = vendaForm.ini.value || jr.vendaInicio; ctx.go('jornada'); });
    const lastCart = dez ? (dez.carteira + (venda && `${jr.ano}-12` >= jr.vendaInicio ? venda : 0)) : null;
    const anoRow = d.carteira_ano.find((a) => a.ano === jr.ano);
    const resAno = d.resumo.anos.find((a) => a.ano === jr.ano);
    clear(box,
      h('div.fin-toolbar', field('Versão', versaoSel), field('Medida', metSel),
        h('div.seg.fin-anos', anos.map((y) => h(`button${y === jr.ano ? '.on' : ''}`, { type: 'button', onclick: () => { jr.ano = y; ctx.go('jornada'); } }, y)))),
      h('div.fin-kpis',
        tile(`Meta de dezembro de ${jr.ano}`, dez ? money(dez.meta) : '—', resAno ? `soma do ano ${money(resAno.soma)}` : ''),
        tile('Carteira contratada hoje', money(d.carteira_hoje.total), `${d.carteira_hoje.n} contrato(s) · ticket ${money(d.carteira_hoje.ticket)}`),
        tile(`Lacuna em dez/${jr.ano.slice(2)}`, dez && lastCart !== null ? money(Math.max(0, dez.meta - lastCart)) : '—', venda ? `com a venda simulada de ${money(venda)}` : 'meta − carteira do mês (sem renovar)'),
        tile('Conquistas', d.conquistas?.primeiro ? monthLabel(d.conquistas.primeiro, true) : 'Ainda não', d.conquistas?.tres_seguidos ? `3 meses seguidos até ${monthLabel(d.conquistas.tres_seguidos, true)}` : 'primeiro mês na meta; 3 seguidos ainda não')),
      h('section.card.fin-chart-card',
        h('div.fin-card-head', h('h2.section-title', `${M.label} · ${jr.ano}`),
          h('div.legend.fin-legend',
            h('span', h('i.dash', { style: { borderColor: 'var(--ink)' } }), 'Meta'),
            h('span', h('i', { style: { background: C_IN } }), 'Realizado'),
            jr.metrica !== 'caixa' && jr.metrica !== 'acumulado' ? h('span', h('i', { style: { background: C_OUT } }), 'Carteira como está') : null,
            jr.metrica !== 'caixa' && jr.metrica !== 'acumulado' ? h('span', h('i.dash', { style: { borderColor: C_OUT } }), 'Carteira renovando') : null,
            venda ? h('span', h('i.dot', { style: { background: C_OUT } }), 'Com a nova venda') : null)),
        lineChart(serie, d.cur)),
      h('section.card', h('h2.section-title', 'Simular uma nova venda'), vendaForm,
        venda && dez ? h('p.muted', `Com ${money(venda)}/mês a partir de ${monthLabel(jr.vendaInicio)}, a carteira de dezembro de ${jr.ano} fica em ${money(lastCart)}: ${pct(lastCart / dez.meta)} da meta. Simulação: nada é gravado.`) : null),
      r ? h('section.card', h('h2.section-title', 'Ritmo necessário'),
        h('ul.fin-ritmo',
          r.lacuna > 0 ? h('li', `De ${money(r.de)} (carteira de hoje) a ${money(r.para)} em ${monthLabel(r.mes)}: ${r.meses} meses, ${pct(r.mensal, 2)} ao mês composto. Múltiplo de ${r.multiplo.toFixed(2).replace('.', ',')} vezes; faltam ${money(r.lacuna)}.`)
            : h('li', `A carteira de hoje (${money(r.de)}) já passa a meta de ${monthLabel(r.mes)} (${money(r.para)}).`),
          d.ritmo.ate_ultima ? h('li', `De ${money(d.ritmo.ate_ultima.de)} a ${money(d.ritmo.ate_ultima.para)}: ${pct(d.ritmo.ate_ultima.mensal, 2)} ao mês, cerca de ${pct(d.ritmo.ate_ultima.anual, 1)} ao ano.`) : null,
          h('li.muted', 'Esses ritmos mostram o tamanho da ambição. Não são previsão de vendas.'))) : null,
      h('section.card', h('h2.section-title', 'Ano a ano'),
        h('div.table-wrap', h('table.fin-tab',
          h('thead', h('tr', h('th', 'Ano'), h('th.num', 'Meta (soma)'), h('th.num', 'Meta de dezembro'), h('th.num', 'Recorrente em dez'), h('th.num', 'Sem Hub em dez'), h('th.num', 'Carteira atual no ano'), h('th.num', 'Renovando'))),
          h('tbody', d.resumo.anos.map((a) => { const c = d.carteira_ano.find((x) => x.ano === a.ano); return h(`tr${a.ano === jr.ano ? '.fin-strong' : ''}`, h('td', a.ano), h('td.num', money(a.soma)), h('td.num', money(a.dezembro)), h('td.num', money(a.recorrente_dez)), h('td.num', money(a.sem_hub_dez)), h('td.num', money(c?.sem_renovacao)), h('td.num', money(c?.renovando))); })))),
        h('p.muted.fin-nota', `Total do plano: ${money(d.resumo.total)} em ${d.resumo.meses} meses. A carteira atual nunca é somada à meta: ela mostra quanto já está contratado.${d.dados_desde ? ` Realizado disponível desde ${monthLabel(d.dados_desde)}; antes disso, desconhecido.` : ' Ainda sem realizado: meses passados aparecem como desconhecidos.'}`)),
      h('section.card', h('h2.section-title', `Meses de ${jr.ano}`),
        h('div.table-wrap', h('table.fin-tab',
          h('thead', h('tr', h('th', 'Mês'), h('th.num', 'Clientes'), h('th.num', 'Agência'), h('th.num', 'Projetos'), h('th.num', 'Hub'), h('th.num', 'Meta'), d.meses.some((x) => x.meta_original !== null) ? h('th.num', 'Original') : null, h('th.num', 'Realizado'), h('th.num', 'Carteira'), h('th', ''))),
          h('tbody', meses.map((x) => h('tr', h('td', monthLabel(x.mes, true)), h('td.num', x.clientes), h('td.num', money(x.agencia)), h('td.num', money(x.projetos)), h('td.num', money(x.hub)), h('td.num', money(x.meta)),
            d.meses.some((y) => y.meta_original !== null) ? h('td.num.muted', x.meta_original === null ? '' : money(x.meta_original)) : null,
            h('td.num', x.realizado === null ? h('small.muted', x.mes > d.cur ? 'futuro' : 'desconhecido') : money(x.realizado)), h('td.num', money(x.carteira)),
            h('td', d.versao.frozen ? null : h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => editMonth(d.versao, x, ctx) }, 'Ajustar')))))))),
      h('div.fin-toolbar',
        h('p.muted', d.versao.frozen ? 'A versão original fica congelada. Para ajustar, crie uma revisão: as duas aparecem lado a lado.' : 'Revisão editável. A original continua guardada.'),
        h('button.btn.btn-ghost', { type: 'button', onclick: async () => { try { const r2 = await api(`/fin/jornada/${d.versao.id}/revisar`, { method: 'POST', body: {} }); jr.versao = r2.id; toast('Revisão criada.'); ctx.go('jornada'); } catch (x) { toast(x.message, 'erro'); } } }, 'Criar revisão')),
      h('details.card.fin-det', h('summary', 'Importar outra versão da meta'), importPlan(ctx, false)));
  });
}

function editMonth(v, x, ctx) {
  modal(`Ajustar ${monthLabel(x.mes)}`, (close) => {
    const f = h('form', h('p.muted', `Revisão "${v.name}". A original não muda.`),
      field('Agência (recorrente)', centsInput('ag', x.agencia)), field('Projetos', centsInput('pr', x.projetos)), field('Hub (licenças)', centsInput('hb', x.hub)),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const [ag, pr, hb] = [f.ag, f.pr, f.hb].map((i) => (i.value.trim() ? toCents(i.value) : 0));
      if (![ag, pr, hb].every((n) => Number.isFinite(n) && n >= 0)) { toast('Valores inválidos.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try { await api(`/fin/jornada/${v.id}/${x.mes}`, { method: 'PUT', body: { agencia_cents: ag, projetos_cents: pr, hub_cents: hb } }); close(); toast('Meta ajustada.'); ctx.go('jornada'); } catch (e) { toast(e.message, 'erro'); }
      });
    });
    return f;
  });
}

function importPlan(ctx, first) {
  const out = h('div.fin-prev');
  const f = h('form',
    first ? h('div', h('h2.section-title', 'Jornada de metas'), h('p.muted', 'Cole a curva mensal (CSV separado por ponto e vírgula, valores em centavos). Colunas: competencia; clientes_agencia; altas_liquidas_agencia; agencia_centavos; projetos_centavos; hub_contas_pagas; hub_centavos; total_centavos; trimestre; cenario. A primeira versão importada fica congelada como original.')) : null,
    field('Nome da versão', h('input', { type: 'text', name: 'nome', maxlength: 80, placeholder: first ? 'Plano original' : 'Revisão' })),
    field('Linhas da meta', h('textarea', { name: 'csv', rows: 8, required: true, spellcheck: 'false', placeholder: 'competencia;clientes_agencia;...' })),
    h('div.actions', h('button.btn.btn-ghost', { type: 'submit' }, 'Ver prévia')), out);
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    busy(f.querySelector('[type=submit]'), async () => {
      try {
        const p = await api('/fin/jornada/importar', { method: 'POST', body: { csv: f.csv.value } });
        clear(out,
          p.erros.length ? h('ul.fin-crit', p.erros.slice(0, 12).map((e) => h('li', e))) : null,
          p.resumo.meses ? h('div.table-wrap', h('table.fin-tab', h('thead', h('tr', h('th', 'Ano'), h('th.num', 'Meses'), h('th.num', 'Soma'), h('th.num', 'Dezembro'))),
            h('tbody', p.resumo.anos.map((a) => h('tr', h('td', a.ano), h('td.num', a.meses), h('td.num', money(a.soma)), h('td.num', a.dezembro === null ? '—' : money(a.dezembro))))))) : null,
          !p.erros.length && p.resumo.meses ? h('div.actions', h('button.btn.btn-primary', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
            try { const r = await api('/fin/jornada/importar', { method: 'POST', body: { csv: f.csv.value, nome: f.nome.value, confirmar: true } }); jr.versao = r.id; toast(r.kind === 'original' ? 'Meta original gravada e congelada.' : 'Revisão gravada.'); ctx.go('jornada'); } catch (x) { toast(errMsg(x), 'erro'); }
          }) }, `Gravar ${p.resumo.meses} meses`)) : null);
      } catch (x) { toast(errMsg(x), 'erro'); }
    });
  });
  return first ? h('section.card', f) : f;
}

// Gráfico de linhas de um ano: meta (tracejada), realizado, carteira e carteira renovando. Com dica ao passar o mouse e tabela.
function lineChart(serie, cur) {
  const keys = [['meta', 'Meta', 'var(--ink)', '6 4'], ['real', 'Realizado', C_IN, ''], ['cart', 'Carteira como está', C_OUT, ''], ['cartRen', 'Carteira renovando', C_OUT, '5 4'], ['cartVenda', 'Com a nova venda', C_OUT, '1 4']];
  const vals = serie.flatMap((s) => keys.map(([k]) => s[k]).filter((v) => v !== null && v !== undefined));
  const max = Math.max(100000, ...vals);
  const stepRaw = max / 4, pow = 10 ** Math.floor(Math.log10(stepRaw)), step = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((s) => s >= stepRaw), top = step * 4;
  const narrow = window.matchMedia('(max-width: 600px)').matches;
  const W = narrow ? 360 : 760, H = narrow ? 230 : 240, L = narrow ? 44 : 64, R = 10, T = 12, B = 28, n = serie.length;
  const x = (i) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1)), y = (v) => T + (H - T - B) * (1 - v / top);
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fin-line', role: 'img', 'aria-label': 'Meta, realizado e carteira por mês' });
  for (let i = 0; i <= 4; i++) {
    const v = step * i;
    svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }), el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'ax' }, v === 0 ? '0' : v >= 100000 ? `${(v / 100000).toLocaleString('pt-BR')} mil` : money(v)));
  }
  serie.forEach((s, i) => (narrow && n > 8 && i % 2 && s.mes !== cur) || svg.append(el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: `ax${s.mes === cur ? ' cur' : ''}` }, monthLabel(s.mes, true).slice(0, 3))));
  for (const [k, , color, dash] of keys) {
    let dPath = '', open = false;
    serie.forEach((s, i) => { const v = s[k]; if (v === null || v === undefined) { open = false; return; } dPath += `${open ? 'L' : 'M'}${x(i)},${y(v)}`; open = true; });
    if (!dPath) continue;
    svg.append(el('path', { d: dPath, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': dash, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    if (k === 'real') serie.forEach((s, i) => { if (s.real !== null && s.real !== undefined) svg.append(el('circle', { cx: x(i), cy: y(s.real), r: 4, fill: color, stroke: 'var(--surface, #fff)', 'stroke-width': 2 })); });
  }
  const cross = el('line', { y1: T, y2: H - B, class: 'cross', visibility: 'hidden' });
  svg.append(cross);
  const tip = h('div.rs-tip', { hidden: true });
  const wrap = h('div.fin-cbox', svg, tip);
  const show = (i) => {
    const s = serie[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    clear(tip, h('b', cap(monthLabel(s.mes))), keys.filter(([k]) => s[k] !== null && s[k] !== undefined).map(([k, label]) => h('div', `${label}: ${money(s[k])}`)),
      s.real === null || s.real === undefined ? h('div.muted', s.mes > cur ? 'Mês futuro' : 'Realizado desconhecido') : null);
    tip.hidden = false;
    const px = (x(i) / W) * wrap.clientWidth;
    tip.style.left = `${Math.min(Math.max(px, 90), wrap.clientWidth - 90)}px`; tip.style.top = '8px';
  };
  svg.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; show(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))))); });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); });
  const table = h('div.table-wrap.fin-table', { hidden: true }, h('table',
    h('thead', h('tr', h('th', 'Mês'), keys.map(([, label]) => h('th', label)))),
    h('tbody', serie.map((s) => h('tr', h('td', cap(monthLabel(s.mes))), keys.map(([k]) => h('td', s[k] === null || s[k] === undefined ? '—' : money(s[k]))))))));
  const btn = h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { table.hidden = !table.hidden; wrap.hidden = !table.hidden; btn.textContent = table.hidden ? 'Ver em tabela' : 'Ver gráfico'; } }, 'Ver em tabela');
  return h('div', wrap, table, btn);
}

// ---------- Configurações ----------
export function config(ctx) {
  return lazy('fin-cfg', async (box) => {
    const d = await api('/fin/config');
    const f = h('form.card',
      h('h2.section-title', 'Caixa'),
      h('div.grid-2',
        field('Piso operacional', centsInput('piso', d.piso_cents), 'Quanto nunca deve faltar na conta. A folga é calculada acima dele.'),
        field('Alerta de concentração (%)', h('input', { type: 'number', name: 'conc', min: 5, max: 100, value: d.conc_limite }), 'Avisa quando um cliente passa desse peso na carteira.')),
      h('label.check', h('input', { type: 'checkbox', name: 'sem_folha', checked: d.sem_folha }), ' Não tenho equipe fixa nem retirada regular (não cobrar esse cadastro)'),
      h('div.actions', h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const piso = f.piso.value.trim() ? toCents(f.piso.value) : 0;
      busy(f.querySelector('[type=submit]'), async () => {
        try { await api('/fin/config', { method: 'PUT', body: { piso_cents: piso, conc_limite: Number(f.conc.value), sem_folha: f.sem_folha.checked } }); toast('Configurações salvas.'); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    const KIND = { terceiros: 'Dinheiro de terceiros', provisao: 'Provisão de imposto', reserva: 'Reserva' };
    const prot = h('section.card',
      h('div.fin-card-head', h('h2.section-title', 'Valores protegidos'), h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => protModal(null, () => ctx.go('config')) }, icon('plus', 16), 'Adicionar')),
      h('p.muted', 'Dinheiro que está na conta mas não é livre: verba de anúncio de cliente, imposto separado até a guia, reserva. Sai da folga, sem contar duas vezes.'),
      d.protecoes.length ? h('div.rowlist', d.protecoes.map((p) => h(`div.row${p.active ? '' : '.fin-anulado'}`,
        h('div.r-main', h('b', p.name), h('small', `${KIND[p.kind]}${p.until_date ? ` · até ${br(p.until_date)}` : ''}${p.active ? '' : ' · desativado'}`)),
        h('b.fin-val', money(p.amount_cents)),
        h('div.row-actions', h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => protModal(p, () => ctx.go('config')) }, 'Editar'))))) : h('p.empty-line', 'Nenhum valor protegido.'));
    clear(box, h('div.fin-cfg-grid', f, prot), carteiraImport(ctx),
      h('p.muted.fin-nota', 'A chave Pix fica em Movimentações › A receber. A meta fica em Jornada.'));
  });
}

function protModal(p, done) {
  modal(p ? 'Editar valor protegido' : 'Proteger um valor', (close) => {
    const f = h('form',
      field('Nome', h('input', { type: 'text', name: 'name', value: p?.name || '', required: true, maxlength: 80, placeholder: 'Ex.: Verba de anúncios do cliente X' })),
      field('Tipo', select('kind', [['terceiros', 'Dinheiro de terceiros'], ['provisao', 'Provisão de imposto'], ['reserva', 'Reserva']].map(([value, label]) => ({ value, label })), p?.kind || 'terceiros', p ? { disabled: true } : {})),
      h('div.grid-2', field('Valor', centsInput('valor', p?.amount_cents, { required: true })),
        field('Até (opcional)', h('input', { type: 'date', name: 'until', value: p?.until_date || '' }), 'Na data da guia, a provisão é liberada junto com o pagamento.')),
      p ? h('label.check', h('input', { type: 'checkbox', name: 'active', checked: !!p.active }), ' Ativo') : null,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = toCents(f.valor.value);
      if (!(v > 0)) { toast('Informe o valor.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          const body = { name: f.name.value, amount_cents: v, until_date: f.until.value || null };
          if (p) await api(`/fin/protecoes/${p.id}`, { method: 'PUT', body: { ...body, active: f.active.checked } });
          else await api('/fin/protecoes', { method: 'POST', body: { ...body, kind: f.kind.value } });
          close(); toast('Salvo.'); done();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return f;
  });
}

// Importação da carteira: cola as linhas, vê a prévia (encontra o cliente, compara com o que já existe) e só então confirma.
function carteiraImport(ctx) {
  const out = h('div.fin-prev');
  const f = h('form',
    h('h2.section-title', 'Importar carteira de mensalidades'),
    h('p.muted', 'Uma linha por contrato: cliente; valor mensal; dia do vencimento; início (AAAA-MM); término (AAAA-MM, opcional). Sem início e vencimento confirmados, nada é cobrado. Mensalidades já pagas não mudam.'),
    field('Linhas', h('textarea', { name: 'texto', rows: 6, required: true, spellcheck: 'false', placeholder: 'Cliente Exemplo;1.500,00;10;2027-01;' })),
    h('div.actions', h('button.btn.btn-ghost', { type: 'submit' }, 'Ver prévia')), out);
  f.addEventListener('submit', (ev) => {
    ev.preventDefault();
    busy(f.querySelector('[type=submit]'), async () => {
      try {
        const p = await api('/fin/carteira/previa', { method: 'POST', body: { texto: f.texto.value } });
        const ACOES = { criar: 'Criar mensalidade', manter: 'Manter como está', corrigir: 'Corrigir a existente', ignorar: 'Ignorar' };
        const rows = p.itens.map((it) => {
          const acao = select('acao', Object.entries(ACOES).filter(([k]) => k !== 'corrigir' || it.existentes.length).filter(([k]) => k !== 'manter' || it.existentes.length).map(([value, label]) => ({ value, label })), it.sugestao);
          if (it.faltando.length) acao.disabled = true;
          const cli = select('cli', [{ value: '', label: it.cliente ? it.cliente.name : `Criar "${it.nome}"` }, ...p.clientes.filter((c) => c.id !== it.cliente?.id).map((c) => ({ value: c.id, label: c.name }))], '');
          return { it, acao, cli, el: h('tr', h('td', it.nome), h('td.num', it.valor_cents ? money(it.valor_cents) : '—'), h('td', it.dia ? `dia ${it.dia}` : '—'), h('td', it.inicio ? `${it.inicio}${it.fim ? ' a ' + it.fim : ''}` : '—'),
            h('td', it.faltando.length ? h('small.fin-crit', `Falta: ${it.faltando.join(', ')}`) : it.existentes.length ? h('small.muted', `Já existe: ${it.existentes.map((e) => money(e.amount_cents)).join(', ')}`) : h('small.muted', it.cliente ? 'Cliente encontrado' : 'Cliente novo')),
            h('td', cli), h('td', acao)) };
        });
        clear(out, h('div.table-wrap', h('table.fin-tab', h('thead', h('tr', h('th', 'Cliente'), h('th.num', 'Valor'), h('th', 'Vencimento'), h('th', 'Vigência'), h('th', 'Situação'), h('th', 'Vincular a'), h('th', 'O que fazer'))), h('tbody', rows.map((r) => r.el)))),
          h('div.actions', h('button.btn.btn-primary', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
            const criar = rows.filter((r) => r.acao.value === 'criar' && !r.acao.disabled).map((r) => ({ acao: 'criar', nome: r.it.nome, valor_cents: r.it.valor_cents, dia: r.it.dia, inicio: r.it.inicio, fim: r.it.fim,
              client_id: r.cli.value || r.it.cliente?.id || null, criar_cliente: !r.cli.value && !r.it.cliente }));
            const corrigir = rows.filter((r) => r.acao.value === 'corrigir' && r.it.existentes.length);
            if (!criar.length && !corrigir.length) { toast('Nada para gravar.', 'erro'); return; }
            try {
              if (criar.length) await api('/fin/carteira/importar', { method: 'POST', body: { itens: criar } });
              for (const r of corrigir) await api(`/fin/fixos/${r.it.existentes[0].id}`, { method: 'PUT', body: { amount_cents: r.it.valor_cents, due_day: r.it.dia, start_month: r.it.inicio, end_month: r.it.fim || null } });
              toast(`${criar.length} criada(s), ${corrigir.length} corrigida(s).`); clear(out); f.reset(); ctx.reload();
            } catch (x) { toast(errMsg(x), 'erro'); }
          }) }, 'Confirmar importação')));
      } catch (x) { toast(errMsg(x), 'erro'); }
    });
  });
  return h('section.card', f);
}

// ---------- + Lançar ----------
// "O que aconteceu?" em linguagem do dia a dia. Cada opção pede só o necessário e mostra a consequência antes de salvar.
export function lancar(ctx) {
  const opts = [
    ['despesa', 'Paguei uma despesa', 'Já saiu dinheiro'],
    ['receber', 'Recebi de um cliente', 'Baixa uma ou mais cobranças (pode ser parcial)'],
    ['cobranca', 'Vendi / vou receber', 'Cria uma cobrança a receber'],
    ['conta', 'Tenho uma conta a pagar', 'Ainda não saiu dinheiro'],
    ['recorrente', 'Despesa que se repete todo mês', 'Aluguel, contador, internet...'],
    ['transf', 'Transferi entre minhas contas', 'Não muda o total, só a tarifa'],
    ['socia', 'Coloquei ou tirei dinheiro meu', 'Aporte ou retirada da sócia'],
  ];
  modal('O que aconteceu?', (close) => h('div.fin-lancar', opts.map(([k, t, s]) => h('button.fin-op', { type: 'button', onclick: async () => {
    close();
    if (k === 'cobranca') return ctx.newEntry('receita');
    if (k === 'conta') return ctx.newEntry('despesa');
    if (k === 'recorrente') return ctx.newEntry('despesa', { repete: true });
    let base;
    try { base = await api('/fin/contas'); } catch (x) { toast(errMsg(x), 'erro'); return; }
    const bancos = base.contas.filter((a) => a.role === 'banco' && a.active);
    if (!bancos.length && k !== 'receber') { toast('Cadastre primeiro a conta do banco (Movimentações › Contas e extrato).', 'erro'); ctx.go('contas'); return; }
    ({ despesa: despesaPaga, receber: receberModal, transf: transfModal, socia: sociaModal })[k](ctx, base);
  } }, h('b', t), h('small', s)))));
}

const bankOpts = (base, withTransit = false) => [
  ...base.contas.filter((a) => a.role === 'banco' && a.active).map((a) => ({ value: a.id, label: `${a.name} (${money(a.saldo)})` })),
  ...(withTransit ? [{ value: 'acc-transito', label: 'Conta a identificar (não sei o banco)' }] : []),
];
// Consequência antes de salvar: caixa agora, caixa futuro, resultado, saldo a liquidar.
const conseq = () => h('div.fin-conseq', { 'aria-live': 'polite' });
function setConseq(box, c) {
  // "Fica em aberto" é o saldo que continua a liquidar depois deste lançamento (não é variação).
  clear(box, [['Caixa agora', c.agora], ['Caixa futuro', c.futuro], ['Resultado', c.resultado]].map(([l, v]) =>
    h('div', h('small', l), h(`b${v < 0 ? '.neg' : ''}`, v ? signed(v) : '—')))
    .concat(h('div', h('small', 'Fica em aberto'), h('b', c.liquidar ? money(c.liquidar) : '—'))));
}

function despesaPaga(ctx, base) {
  const today = todaySP();
  const plano = base.plano.filter((a) => a.nature === 'despesa' && a.active);
  modal('Paguei uma despesa', (close) => {
    const cq = conseq();
    const f = h('form',
      h('div.grid-2', field('Valor', centsInput('valor', 0, { required: true, autofocus: true })), field('Categoria', select('acc', plano.map((a) => ({ value: a.id, label: `${a.name} · ${a.grupo}` })), plano.find((a) => a.name === 'Outras despesas')?.id))),
      h('div.grid-2', field('Saiu de', select('bank', bankOpts(base), bankOpts(base)[0]?.value)), field('Em', h('input', { type: 'date', name: 'date', value: today, max: today, required: true }))),
      field('Descrição (opcional)', h('input', { type: 'text', name: 'desc', maxlength: 160, placeholder: 'Ex.: freela de edição' })),
      field('Cliente (opcional)', select('cli', [{ value: '', label: 'Da agência (sem cliente)' }, ...ctx.d.clientes.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))], '')),
      cq,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-ok', { type: 'submit' }, icon('check', 18), 'Registrar')));
    const upd = () => { const v = toCents(f.valor.value) || 0; setConseq(cq, { agora: -v, futuro: 0, resultado: -v, liquidar: 0 }); };
    f.addEventListener('input', upd); upd();
    const chave = newKey();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = toCents(f.valor.value);
      if (!(v > 0)) { toast('Informe o valor.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          const r = await api('/fin/despesa-paga', { method: 'POST', body: { chave, amount_cents: v, account_id: f.acc.value, bank_id: f.bank.value, date: f.date.value, description: f.desc.value, client_id: f.cli.value || null } });
          close(); toast(r.repetido ? 'Essa despesa já estava registrada.' : 'Despesa registrada.'); ctx.reload();
        } catch (x) { toast(errMsg(x), 'erro'); }
      });
    });
    return f;
  });
}

async function receberModal(ctx, base, preset = {}) {
  const today = todaySP();
  let tit;
  try { tit = (await api('/fin/titulos?kind=receita')).titulos; } catch (x) { toast(errMsg(x), 'erro'); return; }
  if (!tit.length) { toast('Não há cobrança em aberto. Crie a cobrança antes ("Vendi / vou receber").', 'erro'); return; }
  modal('Recebi de um cliente', (close) => {
    const cq = conseq();
    const clients = [...new Map(tit.map((t) => [t.client_id || '', t.client_name || 'Sem cliente'])).entries()];
    const cli = select('cli', clients.map(([value, label]) => ({ value, label })), preset.client_id ?? clients[0][0]);
    const list = h('div.fin-allocs');
    const f = h('form',
      h('div.grid-2', field('Valor que entrou no banco', centsInput('cash', 0, { required: true, autofocus: true })), field('Taxa da plataforma (se houve)', centsInput('fee', 0))),
      h('div.grid-2', field('Entrou em', select('bank', bankOpts(base, true), bankOpts(base, true)[0]?.value)), field('Em', h('input', { type: 'date', name: 'date', value: today, max: today, required: true }))),
      field('Cliente', cli), list,
      h('p.muted.fin-nota', 'O valor é distribuído nas cobranças mais antigas primeiro. Ajuste se precisar. Marque "quitar" para encerrar com desconto.'),
      cq,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-ok', { type: 'submit' }, icon('check', 18), 'Registrar')));
    let rows = [];
    const distribute = () => {
      let rest = (toCents(f.cash.value) || 0) + (toCents(f.fee.value) || 0);
      for (const r of rows) { const v = Math.min(rest, r.t.aberto_cents); rest -= v; r.inp.value = v ? (v / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''; }
      upd();
    };
    const drawList = () => {
      rows = tit.filter((t) => (t.client_id || '') === cli.value).map((t) => {
        const inp = centsInput('a', 0), q = h('input', { type: 'checkbox' });
        inp.addEventListener('input', upd); q.addEventListener('change', upd);
        return { t, inp, q, el: h('div.fin-alloc', h('div', h('b', t.description), h('small.muted', `${monthLabel(t.competence, true)} · vence ${br(t.due_date)} · em aberto ${money(t.aberto_cents)}`)), inp, h('label.check', q, ' quitar')) };
      });
      clear(list, rows.map((r) => r.el));
      distribute();
    };
    function upd() {
      const cash = toCents(f.cash.value) || 0, fee = toCents(f.fee.value) || 0;
      const baixa = rows.reduce((s, r) => s + (toCents(r.inp.value) || 0), 0);
      const aberto = rows.reduce((s, r) => s + r.t.aberto_cents, 0);
      const desc = rows.reduce((s, r) => s + (r.q.checked ? r.t.aberto_cents - (toCents(r.inp.value) || 0) : 0), 0);
      setConseq(cq, { agora: cash, futuro: -(baixa + desc), resultado: -fee - desc, liquidar: aberto - baixa - desc });
    }
    cli.addEventListener('change', drawList);
    f.cash.addEventListener('input', distribute); f.fee.addEventListener('input', distribute);
    drawList();
    const chave = newKey();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const cash = toCents(f.cash.value), fee = toCents(f.fee.value) || 0;
      const allocs = rows.map((r) => ({ entry_id: r.t.id, amount_cents: toCents(r.inp.value) || 0, quitar: r.q.checked })).filter((a) => a.amount_cents > 0);
      if (!(cash >= 0) || !allocs.length) { toast('Informe o valor e em qual cobrança ele entra.', 'erro'); return; }
      const baixa = allocs.reduce((s, a) => s + a.amount_cents, 0);
      if (baixa !== cash + fee) { toast(`O que entrou (${money(cash)}) mais a taxa (${money(fee)}) precisa somar o que foi baixado (${money(baixa)}).`, 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try {
          const r = await api('/fin/receber', { method: 'POST', body: { chave, account_id: f.bank.value, date: f.date.value, cash_cents: cash, fee_cents: fee, allocs } });
          close(); toast(r.repetido ? 'Esse recebimento já estava registrado.' : 'Recebimento registrado.'); ctx.reload();
        } catch (x) { toast(errMsg(x), 'erro'); }
      });
    });
    return f;
  });
}

function transfModal(ctx, base) {
  const today = todaySP();
  const ops = bankOpts(base);
  modal('Transferi entre minhas contas', (close) => {
    const cq = conseq();
    const f = h('form',
      h('div.grid-2', field('De', select('from', ops, ops[0]?.value)), field('Para', select('to', ops, ops[1]?.value || ops[0]?.value))),
      h('div.grid-2', field('Valor', centsInput('valor', 0, { required: true })), field('Tarifa (se houve)', centsInput('fee', 0))),
      field('Em', h('input', { type: 'date', name: 'date', value: today, max: today, required: true })),
      cq,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-ok', { type: 'submit' }, icon('check', 18), 'Registrar')));
    const upd = () => { const fee = toCents(f.fee.value) || 0; setConseq(cq, { agora: -fee, futuro: 0, resultado: -fee, liquidar: 0 }); };
    f.addEventListener('input', upd); upd();
    const chave = newKey();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = toCents(f.valor.value), fee = toCents(f.fee.value) || 0;
      if (!(v > 0)) { toast('Informe o valor.', 'erro'); return; }
      if (f.from.value === f.to.value) { toast('Escolha contas diferentes. Cadastre a outra conta em Contas e extrato.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try { const r = await api('/fin/transferencias', { method: 'POST', body: { chave, from: f.from.value, to: f.to.value, amount_cents: v, fee_cents: fee, date: f.date.value } }); close(); toast(r.repetido ? 'Já estava registrada.' : 'Transferência registrada.'); ctx.reload(); } catch (x) { toast(errMsg(x), 'erro'); }
      });
    });
    return f;
  });
}

function sociaModal(ctx, base) {
  const today = todaySP();
  modal('Dinheiro da sócia', (close) => {
    const cq = conseq();
    const f = h('form',
      field('O que foi', select('tipo', [{ value: 'aporte', label: 'Coloquei dinheiro meu na empresa (aporte)' }, { value: 'retirada', label: 'Tirei dinheiro da empresa para mim (retirada)' }], 'retirada')),
      h('div.grid-2', field('Valor', centsInput('valor', 0, { required: true })), field('Conta', select('acc', bankOpts(base), bankOpts(base)[0]?.value))),
      field('Em', h('input', { type: 'date', name: 'date', value: today, max: today, required: true })),
      h('p.muted.fin-nota', 'Aporte e retirada mexem no caixa, não no resultado. Pró-labore e distribuição de lucros precisam ser validados com o contador.'),
      cq,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'), h('button.btn.btn-ok', { type: 'submit' }, icon('check', 18), 'Registrar')));
    const upd = () => { const v = toCents(f.valor.value) || 0; setConseq(cq, { agora: f.tipo.value === 'aporte' ? v : -v, futuro: 0, resultado: 0, liquidar: 0 }); };
    f.addEventListener('input', upd); f.tipo.addEventListener('change', upd); upd();
    const chave = newKey();
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = toCents(f.valor.value);
      if (!(v > 0)) { toast('Informe o valor.', 'erro'); return; }
      busy(f.querySelector('[type=submit]'), async () => {
        try { const r = await api('/fin/socia', { method: 'POST', body: { chave, tipo: f.tipo.value, account_id: f.acc.value, amount_cents: v, date: f.date.value } }); close(); toast(r.repetido ? 'Já estava registrado.' : 'Registrado.'); ctx.reload(); } catch (x) { toast(errMsg(x), 'erro'); }
      });
    });
    return f;
  });
}
