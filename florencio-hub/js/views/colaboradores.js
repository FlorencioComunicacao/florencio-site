// Colaboradores IA: a central com os profissionais, a sala de cada um (conversa, entregas, memória, sobre)
// e o conhecimento de cada cliente. Só administradoras.
import { api } from '../api.js';
import { h, clear, icon, href, busy, modal, toast, select, field, formData, confirmDialog, copyText, fmtStamp, todaySP } from '../ui.js';
import { state, loadBoot, remember } from '../state.js';
import { agency } from '../agencia.js';
import { actionRow, createdList } from './assistente.js';

const D_STATUS = { revisao: 'Esperando você', aprovado: 'Aprovada', reprovado: 'Reprovada', ajuste: 'Ajuste pedido' };
const SOURCES = { manual: 'Escrita pela direção', correcao: 'Veio de um ajuste', conversa: 'Veio de uma conversa' };
const avatar = (a, size = 24) => h('span.cl-av', { style: { background: a.cor } }, icon(a.icone, size));
const chip = (a) => h(`span.cl-st.s-${a.status}`, h('i'), a.status_label);
const clients = () => state.boot.clients.filter((c) => c.active);

function clientSelect(value, onChange) {
  const el = select('cliente', [{ value: '', label: 'Assunto geral (sem cliente)' }, ...clients().map((c) => ({ value: c.id, label: c.name }))], value, { 'aria-label': 'Cliente' });
  el.addEventListener('change', () => onChange(el.value));
  return el;
}
// Cliente escolhido por último nas telas da equipe.
function savedClient() {
  const list = clients();
  const saved = remember('colab-cliente') ?? remember('cliente-um') ?? '';
  return list.some((c) => c.id === saved) ? saved : saved === '' && remember('colab-cliente') === '' ? '' : list[0]?.id || '';
}

// ---------- Central ----------
export default async function colaboradores(main) {
  await loadBoot();
  const box = h('div');
  let timer = null;
  const load = async () => {
    const [d, e] = await Promise.all([api('/colaboradores'), api('/colaboradores/entregas')]);
    const wait = e.deliveries.filter((x) => x.status === 'revisao');
    clear(box,
      d.configured ? null : h('p.card.small', 'A IA precisa estar ativada no servidor para os colaboradores trabalharem.'),
      wait.length ? h('section.card.cl-wait', h('h3', `Esperando a sua aprovação (${wait.length})`),
        h('div.rowlist', wait.slice(0, 6).map((x) => {
          const a = d.agents.find((y) => y.slug === x.agent);
          return h('div', h('a.r-main', { href: href(`colaboradores/${x.agent}?aba=entregas&cliente=${x.client_id || ''}`) }, h('b', x.title), h('small', `${a.nome} · ${x.client_name || 'Assunto geral'} · ${fmtStamp(x.created_at)}`)), icon('right', 18));
        }))) : null,
      h('div.cl-grid', d.agents.map(card)));
    clearTimeout(timer);
    if (d.agents.some((a) => a.status === 'trabalhando')) timer = setTimeout(() => load().catch(() => {}), 5000);
  };
  const card = (a) => h(`article.cl-card${a.active ? '' : '.off'}`,
    h('div.cl-top', avatar(a), h('div', h('h2', a.nome), h('p.cl-cargo', a.cargo)),
      h('a.icon-btn', { href: href(`colaboradores/${a.slug}?aba=sobre`), 'aria-label': `Configurar ${a.nome}`, title: 'Configurar' }, icon('ajustes', 18))),
    chip(a),
    h('p.cl-desc', a.descricao),
    h('dl.cl-facts',
      a.working_client ? [h('dt', 'Agora em'), h('dd', a.working_client)] : null,
      h('dt', 'Última atividade'), h('dd', a.last ? `${a.last.request}${a.last.client_name ? ` · ${a.last.client_name}` : ''} · ${fmtStamp(a.last.at)}` : 'Nenhuma ainda'),
      h('dt', 'Para aprovar'), h('dd', a.pending ? `${a.pending} ${a.pending === 1 ? 'entrega' : 'entregas'}` : 'Nada pendente')),
    h('div.cl-btns',
      h('a.btn.btn-primary.btn-sm', { href: href(`colaboradores/${a.slug}`) }, icon('chat', 16), 'Conversar'),
      a.autonomia > 1 ? h('a.btn.btn-light.btn-sm', { href: href(`colaboradores/${a.slug}?modo=trabalho`) }, icon('plus', 16), 'Pedir trabalho') : null,
      h('a.btn.btn-ghost.btn-sm', { href: href(`colaboradores/${a.slug}?aba=entregas&cliente=todos`) }, 'Entregas')));
  await load();
  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', `${agency.curto} Intelligence`), h('h1.page-title', 'Colaboradores'),
        h('p.sub', 'Sua equipe de inteligência, criação e estratégia. Você pede, eles produzem e só entra no Hub o que você aprovar.')),
      h('div.tools', h('a.btn.btn-light.cl-know', { href: href(`clientes/${savedClient() || clients()[0]?.id || ''}/memoria`) }, icon('memoria', 18), 'Conhecimento do cliente'))),
    box);
  return () => clearTimeout(timer);
}

// ---------- Sala de um profissional ----------
export async function detail(main, { id: slug }, query) {
  await loadBoot();
  const all = query.get('cliente') === 'todos';
  let client = query.has('cliente') && !all ? query.get('cliente') : savedClient();
  if (client && !clients().some((c) => c.id === client)) client = '';
  let tab = ['conversa', 'entregas', 'memoria', 'sobre'].includes(query.get('aba')) ? query.get('aba') : 'conversa';
  let everyone = all;
  let mode = query.get('modo') === 'trabalho' ? 'trabalho' : 'conversa';
  let data = null;
  let gone = false;
  let timer = null;
  const head = h('div'), tabs = h('div.seg.cl-tabs', { role: 'tablist' }), body = h('div.cl-body');
  const load = async () => { data = await api(`/colaboradores/${slug}?cliente=${client}`); };
  const url = () => history.replaceState(history.state, '', `${location.pathname}?aba=${tab}${client ? `&cliente=${client}` : '&cliente='}`);

  const drawHead = () => {
    const a = data.agent;
    clear(head,
      h('a.back', { href: href('colaboradores') }, icon('left', 16), 'Colaboradores'),
      h('div.cl-head', avatar(a, 30), h('div', h('h1.page-title', a.nome), h('p.muted', a.cargo)),
        h('div.cl-client', clientSelect(client, async (v) => { client = v; everyone = false; remember('colab-cliente', v); clearTimeout(timer); await load(); url(); drawHead(); draw(); }))));
    clear(tabs, [['conversa', 'Conversa'], ['entregas', data.usage.revisao ? `Entregas (${data.usage.revisao})` : 'Entregas'], ['memoria', 'Memória'], ['sobre', 'Sobre e configurar']].map(([k, label]) =>
      h(`button${tab === k ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; url(); drawHead(); draw(); } }, label)));
  };
  const draw = () => ({ conversa: drawChat, entregas: drawDeliveries, memoria: drawMemory, sobre: drawAbout }[tab])().catch?.((x) => clear(body, h('p.muted', x.message)));
  const reload = async () => { await load(); if (gone) return; drawHead(); draw(); };

  // ----- Conversa -----
  async function drawChat() {
    const a = data.agent;
    const key = `fh:colab-${slug}-${client}`;
    let saved = '';
    try { saved = sessionStorage.getItem(key) || ''; } catch { /* */ }
    const text = h('textarea', { rows: 3, maxLength: 12000, 'aria-label': 'Mensagem', placeholder: `Escreva para ${a.nome}. Pode colar textos, números e links.` });
    text.value = saved;
    text.addEventListener('input', () => { try { sessionStorage.setItem(key, text.value); } catch { /* */ } });
    if (a.autonomia < 2) mode = 'conversa';
    const hint = h('p.small.muted');
    const send = h('button.btn.btn-primary', { type: 'submit', disabled: !data.configured || !a.active });
    const modes = h('div.seg.cl-mode');
    const drawMode = () => {
      clear(modes, [['conversa', 'Conversar'], ['trabalho', 'Pedir trabalho']].map(([k, l]) => h(`button${mode === k ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(mode === k), disabled: k === 'trabalho' && a.autonomia < 2, onclick: () => { mode = k; drawMode(); } }, l)));
      send.textContent = mode === 'trabalho' ? 'Pedir trabalho' : 'Enviar';
      hint.textContent = !a.active ? 'Este profissional está pausado. Ative em "Sobre e configurar".' : mode === 'trabalho' ? 'Gera uma entrega completa para você aprovar, ajustar ou encaminhar. Leva até 1 minuto.' : 'Tira dúvidas e troca ideias. Não gera entrega.';
    };
    drawMode();
    const list = h('div.cl-chat', { 'aria-live': 'polite' }, data.runs.length ? data.runs.map(bubble) : h('div.cl-empty', avatar(a, 26), h('p', a.descricao), h('p.small.muted', client ? 'Escolha uma sugestão ou escreva o seu pedido.' : 'Escolha um cliente no topo para ele trabalhar com a ficha e a memória certas.')));
    const form = h('form.cl-ask', modes,
      h('div.cl-sug', a.sugestoes.map((s) => h('button', { type: 'button', onclick: () => { text.value = s; text.dispatchEvent(new Event('input')); text.focus(); } }, s))),
      text, h('div.cl-send', hint, send));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const said = text.value.trim();
      if (!said) { text.focus(); return; }
      const wait = bubble({ request: said, mode, status: 'trabalhando', created_at: new Date().toISOString() });
      list.querySelector('.cl-empty')?.remove();
      list.append(wait); wait.scrollIntoView({ behavior: 'smooth', block: 'end' });
      busy(send, async () => {
        try {
          const r = await api(`/colaboradores/${slug}/pedidos`, { method: 'POST', body: { client_id: client || null, text: said, mode } });
          if (r.status !== 'erro') { text.value = ''; try { sessionStorage.removeItem(key); } catch { /* */ } }
          if (!gone) await reload();
        } catch (x) { wait.remove(); toast(x.message, 'erro'); }
      });
    });
    clear(body, h('section.card.cl-room', list, form));
    list.scrollTop = list.scrollHeight;
    // Pedido que já estava em andamento quando a tela abriu: acompanha até terminar.
    clearTimeout(timer);
    if (data.runs.some((r) => r.status === 'trabalhando')) timer = setTimeout(() => { if (!gone && tab === 'conversa') reload().catch(() => {}); }, 4000);
  }

  function bubble(r) {
    const a = data.agent;
    const small = (label, ic, fn) => h('button.link-btn', { type: 'button', onclick: fn }, icon(ic, 14), label);
    const keep = (t) => (client && r.id ? small('Guardar na memória', 'memoria', () => memoryModal({ client_id: client, text: t.slice(0, 600), source: 'conversa', agent: slug })) : null);
    const mine = h('div.cl-msg.me', r.from_agent ? h('small.cl-from', icon('right', 14), `Encaminhado por ${agentName(r.from_agent)}`) : r.from_delivery_id ? h('small.cl-from', 'Ajuste pedido') : null,
      h('p', r.request), h('div.cl-meta', h('span', fmtStamp(r.created_at)), keep(r.request)));
    let reply;
    if (r.status === 'trabalhando') reply = h('div.cl-msg.wait', h('span.cl-dots', h('i'), h('i'), h('i')), slug === 'espiao' ? 'Pesquisando no que o Hub tem…' : 'Trabalhando…');
    else if (r.status === 'erro') {
      const again = h('button.btn.btn-light.btn-sm', { type: 'button' }, icon('refresh', 16), 'Tentar de novo');
      again.onclick = () => busy(again, async () => { try { await api(`/colaboradores/pedidos/${r.id}/repetir`, { method: 'POST' }); await reload(); } catch (x) { toast(x.message, 'erro'); } });
      reply = h('div.cl-msg.err', h('p', r.error), again);
    } else {
      reply = h('div.cl-msg', h('b.cl-who', a.nome), r.answer ? h('p', r.answer) : null, r.question ? h('p.cl-q', r.question) : null,
        r.delivery ? h('button.cl-deliv', { type: 'button', onclick: () => { tab = 'entregas'; url(); drawHead(); draw(); } }, icon('file', 18), h('span', h('b', r.delivery.title), h('small', `${D_STATUS[r.delivery.status]}${r.delivery.version > 1 ? ` · versão ${r.delivery.version}` : ''}`)), icon('right', 16)) : null,
        r.aviso ? h('p.small.cl-note', r.aviso) : null,
        h('div.cl-meta', r.ia ? h('span', `Feito com ${r.ia}`) : null, r.answer ? small('Copiar', 'copy', () => copyText(r.answer)) : null, r.answer ? keep(r.answer) : null));
    }
    return h('div.cl-turn', mine, reply);
  }

  // ----- Entregas -----
  async function drawDeliveries() {
    clear(body, h('p.muted', 'Carregando…'));
    const { deliveries } = await api(`/colaboradores/entregas?colaborador=${slug}${everyone ? '' : `&cliente=${client}`}`);
    if (gone || tab !== 'entregas') return;
    const list = everyone || client ? deliveries : deliveries.filter((d) => !d.client_id);
    clear(body,
      h('div.cl-filter', h('div.seg', h(`button${everyone ? '' : '.on'}`, { type: 'button', onclick: () => { everyone = false; draw(); } }, client ? 'Deste cliente' : 'Assunto geral'), h(`button${everyone ? '.on' : ''}`, { type: 'button', onclick: () => { everyone = true; draw(); } }, 'Todos'))),
      list.length ? h('div.stack', list.map((d, i) => deliveryCard(d, i === 0))) : h('div.empty', h('p', 'Nenhuma entrega ainda. Use "Pedir trabalho" na Conversa.')));
  }

  function deliveryCard(d, open) {
    const act = async (btn, path, payload, msg) => busy(btn, async () => {
      try {
        const r = await api(`/colaboradores/entregas/${d.id}/${path}`, { method: 'POST', body: payload || {} });
        if (r.status === 'erro') toast(r.error, 'erro'); else if (msg) toast(msg);
        await reload();
        return r;
      } catch (x) { toast(x.message, 'erro'); }
    });
    const btn = (label, ic, cls, fn) => { const b = h(`button.btn.btn-sm${cls}`, { type: 'button' }, ic ? icon(ic, 16) : null, label); b.onclick = () => fn(b); return b; };
    const full = `${d.title}\n\n${d.body}${d.actions.filter((a) => a.tipo === 'post').map((a) => `\n\n${a.titulo}\n${a.roteiro}\n\nLegenda:\n${a.legenda}`).join('')}`;
    const rows = d.actions.map((a) => actionRow(a, clients(), state.boot.team || [], { fixedClient: true }));
    const create = rows.length ? btn('Criar selecionados no Hub', 'check', '.btn-primary', (b) => {
      const acoes = rows.filter((r) => r.checked()).map((r) => r.value());
      if (!acoes.length) { toast('Marque pelo menos um item.', 'erro'); return; }
      busy(b, async () => {
        try {
          const r = await api(`/colaboradores/entregas/${d.id}/criar`, { method: 'POST', body: { acoes, restantes: rows.filter((r) => !r.checked()).map((r) => r.value()) } });
          const bad = r.created.filter((c) => c.erro);
          toast(r.ok ? `${r.ok} ${r.ok === 1 ? 'item criado' : 'itens criados'} no Hub.${bad.length ? ` ${bad.length} não deu certo: ${bad[0].erro}` : ''}` : `Nada foi criado: ${bad[0]?.erro}`, r.ok && !bad.length ? 'ok' : 'erro');
          await reload();
        } catch (x) { toast(x.message, 'erro'); }
      });
    }) : null;
    return h('details.card.cl-del', { open: open || d.status === 'revisao' },
      h('summary', h('span', h('b', d.title), h('small', `${everyone ? `${d.client_name || 'Assunto geral'} · ` : ''}${fmtStamp(d.created_at)}${d.version > 1 ? ` · versão ${d.version}` : ''}`)), h(`span.cl-ds.d-${d.status}`, D_STATUS[d.status])),
      d.alerts.length ? h('p.cl-alert', icon('alert', 18), h('span', 'Confira: o texto ainda usa ', h('b', d.alerts.join(', ')), ', que está nas palavras proibidas deste cliente.')) : null,
      d.body ? h('div.cl-text', d.body) : null,
      d.feedback ? h('p.small.muted', `Direção: ${d.feedback}`) : null,
      rows.length ? h('div.cl-items', h('h3', `${rows.length} ${rows.length === 1 ? 'item proposto' : 'itens propostos'} para o Hub`), h('p.small.muted', 'Confira e ajuste antes de criar. Posts entram na Produção como Ideia; tarefas entram na Agenda.'), h('div.as-items', rows.map((r) => r.el)), create) : null,
      d.created.length ? h('div.cl-items', h('h3', 'Já criado no Hub'), createdList(d.created)) : null,
      h('div.cl-acts',
        d.status !== 'aprovado' ? btn('Aprovar', 'check', '.btn-ok', (b) => act(b, 'aprovar', null, 'Entrega aprovada.')) : null,
        btn('Pedir ajuste', 'refresh', '.btn-light', () => adjustModal(d)),
        btn('Encaminhar', 'right', '.btn-light', () => forwardModal(d)),
        btn('Virar tarefa', 'calendario', '.btn-light', () => taskModal(d)),
        btn('Copiar', 'copy', '.btn-ghost', () => copyText(full)),
        btn('Baixar', 'download', '.btn-ghost', () => download(d.title, full)),
        d.client_id ? btn('Guardar na memória', 'memoria', '.btn-ghost', () => memoryModal({ client_id: d.client_id, text: '', source: 'conversa', agent: slug })) : null,
        d.status !== 'reprovado' ? btn('Reprovar', 'x', '.btn-ghost.cl-no', () => rejectModal(d)) : null),
      d.older.length ? h('details.cl-old', h('summary', `Versões anteriores (${d.older.length})`), d.older.map((o) => h('div', h('b', `Versão ${o.version}`), o.feedback ? h('p.small.muted', `Ajuste pedido: ${o.feedback}`) : null, h('div.cl-text', o.body)))) : null);
  }

  // Janela com um formulário curto: fecha e recarrega quando dá certo.
  const formModal = (title, fields, okLabel, run) => modal(title, (close) => {
    const form = h('form', fields, h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, okLabel)));
    form.addEventListener('submit', (e) => { e.preventDefault(); busy(form.querySelector('[type=submit]'), async () => { try { const msg = await run(formData(form)); close(); if (msg) toast(msg); await reload(); } catch (x) { toast(x.message, 'erro'); } }); });
    return form;
  });
  const rememberBox = (d) => (d.client_id ? h('label.check', h('input', { type: 'checkbox', name: 'lembrar' }), 'Lembrar disto sempre neste cliente') : null);
  const post = async (d, path, payload) => { const r = await api(`/colaboradores/entregas/${d.id}/${path}`, { method: 'POST', body: payload }); if (r.status === 'erro') throw new Error(r.error); return r; };
  const adjustModal = (d) => formModal('Pedir ajuste', [field('O que precisa mudar?', h('textarea', { name: 'pedido', rows: 4, required: true, maxLength: 4000, placeholder: 'Ex.: mais curto e sem tom de propaganda.' }), 'Gera uma versão nova. A atual fica guardada.'), rememberBox(d)], 'Pedir ajuste', async (f) => { await post(d, 'ajustar', f); return 'Versão nova pronta.'; });
  const rejectModal = (d) => formModal('Reprovar entrega', [field('Por quê? (opcional)', h('textarea', { name: 'motivo', rows: 3, maxLength: 600 }), 'O profissional leva isso em conta nas próximas entregas.'), rememberBox(d)], 'Reprovar', async (f) => { await post(d, 'reprovar', f); return 'Entrega reprovada.'; });
  const forwardModal = (d) => formModal('Encaminhar para outro colaborador', [field('Para quem', select('para', NAMES.filter(([s]) => s !== slug).map(([value, label]) => ({ value, label })), '')), field('O que ele deve fazer', h('textarea', { name: 'pedido', rows: 3, maxLength: 4000, placeholder: 'Ex.: transforme em 3 roteiros de reel.' }))], 'Encaminhar', async (f) => { const r = await post(d, 'encaminhar', f); return r.status === 'informacao' ? `${agentName(r.para)} precisa de uma informação. Veja na conversa dele.` : `Pronto. A entrega está com ${agentName(r.para)}.`; });
  const taskModal = (d) => formModal('Virar tarefa', [field('Tarefa', h('input', { type: 'text', name: 'titulo', required: true, maxLength: 200, value: d.title })), h('div.grid-2', field('Data', h('input', { type: 'date', name: 'data', required: true, value: todaySP() })), field('Responsável', select('responsavel_id', [{ value: '', label: 'Sem responsável' }, ...(state.boot.team || []).map((t) => ({ value: t.id, label: t.name }))], '')))], 'Criar tarefa', async (f) => { await post(d, 'tarefa', f); return 'Tarefa criada na Agenda.'; });

  // ----- Memória e sobre -----
  async function drawMemory() {
    if (!client) { clear(body, h('div.empty', h('p', 'Escolha um cliente no topo para ver a memória dele.'))); return; }
    const panel = await memoryPanel(client);
    if (!gone && tab === 'memoria') clear(body, panel);
  }
  async function drawAbout() {
    const a = data.agent, u = data.usage;
    const form = h('form.card', h('h3', 'Configurar'),
      field('Nome', h('input', { type: 'text', name: 'nome', maxLength: 40, value: a.nome === a.padrao ? '' : a.nome, placeholder: a.padrao }), 'Em branco, usa o nome padrão.'),
      field('Instruções da direção', h('textarea', { name: 'instrucoes', rows: 5, maxLength: 3000, placeholder: slug === 'videomaker' ? 'Ex.: equipamentos que temos: celular, microfone sem fio, tripé…' : 'Ex.: textos sempre curtos; nunca usar emojis.' }, a.instrucoes), 'Vale para todos os clientes. O que é de um cliente só vai na Memória.'),
      h('div.grid-2',
        field('Autonomia', select('autonomia', Object.entries(data.autonomy).map(([value, [label]]) => ({ value, label: `${value}. ${label}` })), String(a.autonomia)), data.autonomy[a.autonomia][1]),
        field('Modelo de IA', select('modelo', [{ value: '', label: `Padrão (${a.modeloPadrao === 'avancado' ? 'avançado' : 'econômico'})` }, { value: 'economico', label: 'Econômico' }, { value: 'avancado', label: 'Avançado' }], a.modelo))),
      h('label.check', h('input', { type: 'checkbox', name: 'active', checked: a.active }), 'Profissional ativo'),
      h('div.actions', h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.elements.autonomia.addEventListener('change', (e) => { e.target.closest('label').querySelector('.hint').textContent = data.autonomy[e.target.value][1]; });
    form.addEventListener('submit', (e) => { e.preventDefault(); busy(form.querySelector('[type=submit]'), async () => { try { await api(`/colaboradores/${slug}`, { method: 'PUT', body: formData(form) }); toast('Salvo.'); await reload(); } catch (x) { toast(x.message, 'erro'); } }); });
    clear(body, h('div.two-col',
      h('div.stack',
        h('section.card.cl-does', h('h3', 'O que já faz'), h('ul', a.faz.map((t) => h('li', icon('check', 16), t)))),
        a.depois.length ? h('section.card.cl-does.later', h('h3', 'O que ainda não faz'), h('ul', a.depois.map(([t, why]) => h('li', icon('clock', 16), h('span', t, h('small', why)))))) : null,
        h('section.card', h('h3', 'Neste mês'), h('dl.kv', h('dt', 'Pedidos'), h('dd', String(u.pedidos)), h('dt', 'Entregas aprovadas'), h('dd', String(u.aprovadas)), h('dt', 'Entregas reprovadas'), h('dd', String(u.reprovadas)), h('dt', 'Uso da IA'), h('dd', `${u.tokens.toLocaleString('pt-BR')} tokens`)))),
      form));
  }

  await load();
  drawHead(); clear(main, head, tabs, body); draw();
  return () => { gone = true; clearTimeout(timer); };
}

const NAMES = [['espiao', 'Espião'], ['estrategista', 'Estrategista Digital'], ['social', 'Social Media'], ['copywriter', 'Copywriter'], ['criativo', 'Diretor Criativo'], ['designer', 'Designer'], ['videomaker', 'Videomaker'], ['editor', 'Editor'], ['trafego', 'Gestor de Tráfego'], ['analista', 'Analista de Performance'], ['atendimento', 'Atendimento']];
const agentName = (slug) => NAMES.find(([s]) => s === slug)?.[1] || slug;

function download(title, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' })), download: `${title.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60).trim() || 'entrega'}.txt` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Conhecimento do cliente ----------
const CATS = [['estrategica', 'Estratégia', 'Público, diferenciais, concorrentes, metas, objeções'], ['criativa', 'Criação e linguagem', 'Tom de voz, preferências, referências, o que evitar'], ['operacional', 'Operação', 'Contrato, disponibilidade para gravar, responsáveis, datas'], ['proibida', 'Palavras proibidas', 'Separe por vírgula. O Hub confere cada entrega com esta lista']];

function memoryModal(mem, done) {
  return modal(mem.id ? 'Editar memória' : 'Guardar na memória', (close) => {
    const form = h('form',
      field('Informação', h('textarea', { name: 'text', rows: 4, maxLength: 600, required: true, placeholder: 'Uma informação por vez. Ex.: só grava depois das 18h.' }, mem.text || ''), 'Todos os colaboradores leem isto antes de trabalhar para este cliente.'),
      field('Tipo', select('category', CATS.map(([value, label]) => ({ value, label })), mem.category || 'criativa')),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const f = formData(form);
          await api(mem.id ? `/memorias/${mem.id}` : '/memorias', { method: mem.id ? 'PATCH' : 'POST', body: mem.id ? f : { ...f, client_id: mem.client_id, source: mem.source, agent: mem.agent } });
          close(); toast('Guardado na memória do cliente.'); done?.();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });
}

async function memoryPanel(clientId) {
  const box = h('div.stack');
  const load = async () => {
    const d = await api(`/memorias?cliente=${clientId}`);
    const row = (m) => h('div', h('span.r-main', h('b', m.text), h('small', `${SOURCES[m.source] || m.source}${m.agent ? ` com ${agentName(m.agent)}` : ''}${m.user_name ? ` · ${m.user_name}` : ''} · ${fmtStamp(m.updated_at)}`)),
      h('span', h('button.icon-btn', { type: 'button', 'aria-label': 'Editar', onclick: () => memoryModal(m, load) }, icon('lapis', 18)),
        h('button.icon-btn', { type: 'button', 'aria-label': 'Excluir', onclick: async () => { if (!(await confirmDialog('Excluir da memória?', `"${m.text}" deixa de valer para todos os colaboradores. Não dá para desfazer.`, 'Excluir', true))) return; try { await api(`/memorias/${m.id}`, { method: 'DELETE' }); toast('Excluído da memória.'); await load(); } catch (x) { toast(x.message, 'erro'); } } }, icon('trash', 18))));
    clear(box,
      h('div.cl-memgrid', CATS.map(([k, label, hint]) => {
        const list = d.memories.filter((m) => m.category === k);
        return h('section.card.cl-mem', h('h3', label, h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => memoryModal({ client_id: clientId, category: k }, load) }, icon('plus', 16), 'Adicionar')),
          list.length ? h('div.rowlist', list.map(row)) : h('p.small.muted', hint + '.'));
      })),
      d.notes.length ? h('section.card', h('h3', `Orientações guardadas na IA ${agency.curto}`), h('div.rowlist', d.notes.map((n) => h('div', h('span.r-main', h('b', n.text), h('small', fmtStamp(n.created_at)))))), h('p.small.muted', 'Os colaboradores também leem estas.')) : null,
      h('p.small.muted', 'Além disto, eles leem a ficha do cliente (escopo, linguagem, referências e identidade visual). Não guarde senhas, CPF nem dados bancários aqui.'));
  };
  await load();
  return box;
}

export async function memoria(main, { id }) {
  await loadBoot();
  const c = state.boot.clients.find((x) => x.id === id);
  const panel = await memoryPanel(id);
  const pick = select('cliente', clients().map((x) => ({ value: x.id, label: x.name })), id, { 'aria-label': 'Cliente' });
  pick.addEventListener('change', async () => (await import('../app.js')).navigate(href(`clientes/${pick.value}/memoria`)));
  clear(main,
    h('a.back', { href: href('colaboradores') }, icon('left', 16), 'Colaboradores'),
    h('div.page-head', h('div', h('h1.page-title', 'Conhecimento do cliente'), h('p.sub', `O que os colaboradores sabem sobre ${c?.name || 'este cliente'}. Cada cliente tem a sua memória, sem mistura.`)), h('div.tools.cl-client', pick)),
    panel);
}
