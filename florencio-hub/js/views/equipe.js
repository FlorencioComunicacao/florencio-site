// Telas principais da equipe, com a mesma organização da tela do cliente:
// Início (dia de hoje + o que precisa de atenção), Agenda, Feed, Resultados e Mais (as outras ferramentas).
import { api } from '../api.js';
import { h, clear, icon, href, select, toast, todaySP, addDays, firstName, onNewDay, fmtDay, STATUS } from '../ui.js';
import { state, loadBoot, remember, clientName, isAdmin } from '../state.js';
import { accountModal, logout } from '../app.js';
import { noticeCard } from '../avisos.js';
import { contentRow, openNewContent, qs } from './common.js';
import { dayAgenda, teamTaskRow } from './agenda.js';
import { taskEditor } from './tarefas.js';
import { teamFeed } from './feed.js';
import { resultsPanel } from './resultados.js';
import { agency } from '../agencia.js';
import { radarPanel } from './radar.js';
import { dayPanel } from './colaboradores.js';
import { intelPanel } from './inteligencia.js';

// ----- Cliente escolhido (vale para todas as telas e fica lembrado no aparelho) -----
const activeClients = () => state.boot.clients.filter((c) => c.active);
// '' = todos os clientes. Feed e Resultados são sempre de um cliente só.
// Início e Agenda lembram a escolha deles ('cliente-inicio'); Feed e Resultados, que pedem um cliente só,
// lembram a própria ('cliente-um'). Assim escolher um cliente em Resultados não filtra o Início sem querer.
function currentClient({ one = false } = {}) {
  const list = activeClients();
  if (list.length === 1) return one ? list[0].id : '';
  const ok = (id) => list.some((c) => c.id === id);
  const saved = remember('cliente-inicio') || '';
  if (!one) return ok(saved) ? saved : '';
  const single = remember('cliente-um') || '';
  return ok(single) ? single : ok(saved) ? saved : list[0]?.id || '';
}
function clientPicker(value, onChange, { one = false } = {}) {
  const list = activeClients();
  if (list.length < 2) return h('div.eyebrow', list[0]?.name || agency.curto);
  const sel = select('cliente', [...(one ? [] : [{ value: '', label: 'Todos os clientes' }]), ...list.map((c) => ({ value: c.id, label: c.name }))], value, { 'aria-label': 'Cliente' });
  sel.addEventListener('change', () => {
    if (one) remember('cliente-um', sel.value);
    else { remember('cliente-inicio', sel.value); if (sel.value) remember('cliente-um', sel.value); }
    onChange(sel.value);
  });
  return h('div.eq-client', sel);
}
const noClients = (main) => clear(main, h('div.appr-head', h('h1', `Olá, ${firstName(state.user.name)}`)),
  h('div.empty', h('p', isAdmin() ? 'Comece cadastrando um cliente.' : 'Nenhuma conta atribuída a você ainda.'), isAdmin() ? h('a.btn.btn-primary', { href: href('clientes') }, 'Cadastrar cliente') : null));

// ----- Agenda por dia -----
async function loadRange(client, from, to) {
  const [t, c] = await Promise.all([api('/tasks' + qs({ cliente: client, de: from, ate: to })), api('/contents' + qs({ cliente: client, de: from, ate: to }))]);
  return {
    tasks: t.tasks.map((x) => ({ ...x, can_check: x.side !== 'cliente' })),
    posts: c.contents.filter((x) => x.publish_at && x.publish_at.slice(0, 10) >= from && x.publish_at.slice(0, 10) <= to)
      .map((x) => ({ ...x, date: x.publish_at.slice(0, 10), time: x.publish_at.slice(11, 16) })),
  };
}

async function teamAgenda(client, onChange) {
  const only = client || (activeClients().length === 1 ? activeClients()[0].id : '');
  let agenda = null;
  const changed = () => { agenda?.refresh(); onChange?.(); };
  const team = {
    showClient: !only,
    clientLabel: (id) => clientName(id) || 'Cliente',
    edit: (t) => taskEditor(t, {}, changed),
    addTask: (date) => taskEditor(null, { client_id: only, date, side: 'equipe' }, changed),
    addPost: (date) => openNewContent({ client_id: only, publish_at: `${date}T12:00` }),
    onChange,
  };
  agenda = await dayAgenda((a, b) => loadRange(client, a, b), { team });
  return { ...agenda, team, changed };
}

// ----- Início -----
const SHOW = 5; // itens por lista antes de "ver todas"
export async function home(main) {
  await loadBoot();
  if (!activeClients().length) return noClients(main);
  const client = currentClient();
  const sub = h('p.muted', { style: { marginTop: '.3rem' } });
  const attention = h('div.eq-attention');
  let agenda;

  const loadAttention = async () => {
    const [{ buckets }, { tasks }] = await Promise.all([
      api('/today' + qs({ cliente: client })),
      api('/tasks' + qs({ cliente: client, de: addDays(todaySP(), -60), ate: todaySP() })),
    ]);
    const ours = tasks.filter((t) => t.side !== 'cliente' && t.status === 'aberta');
    const late = ours.filter((t) => t.date < todaySP()).map((t) => ({ ...t, late: `Era para ${fmtDay(t.date)}` }));
    const todo = ours.filter((t) => t.date === todaySP());
    const posts = [...buckets.atrasadas, ...buckets.ajustes, ...buckets.hoje].filter((x) => x.type === 'conteudo');
    const wait = buckets.aguardando;
    const n = (x, one, many) => (x ? `${x} ${x === 1 ? one : many}` : null);
    const summary = [n(todo.length, 'tarefa para hoje', 'tarefas para hoje'), n(late.length, 'atrasada', 'atrasadas'), n(posts.length, 'post para resolver', 'posts para resolver')].filter(Boolean).join(' · ');
    // Com um cliente escolhido, deixa claro que o resumo é só dele e oferece voltar para todos.
    clear(sub, summary || (client ? `Tudo em dia em ${clientName(client)}.` : 'Tudo em dia por aqui.'),
      client ? h('span', ' · ', h('button.link-btn', { type: 'button', onclick: () => { remember('cliente-inicio', ''); home(main); } }, 'Ver todos os clientes')) : null);

    const block = (title, rows, box) => (rows.length ? h('section.eq-att',
      h('h2.section-title', title, h('span.count', rows.length)),
      h(box, rows.slice(0, SHOW).map((fn) => fn())),
      rows.length > SHOW ? h('a.btn.btn-light.btn-sm', { href: href('pendencias'), style: { marginTop: '.6rem' } }, `Ver todas (${rows.length})`) : null) : null);
    const blocks = [
      block('Tarefas atrasadas', late.map((t) => () => teamTaskRow(t, agenda.team, agenda.changed)), 'div.ag-list'),
      block('Posts para resolver', posts.map((p) => () => contentRow(p, { reason: p.reason, hot: buckets.atrasadas.includes(p) })), 'div.items'),
      block('Aguardando o cliente aprovar', wait.map((p) => () => contentRow(p, { reason: p.reason })), 'div.items')].filter(Boolean);
    // No computador esta coluna fica ao lado da agenda; vazia, diz que está tudo em dia.
    clear(attention, blocks.length ? blocks : h('section.eq-att.eq-calm', h('h2.section-title', 'Precisa de atenção'),
      h('div.ad-empty', h('p', 'Nada atrasado, nenhum post para resolver e nada esperando o cliente.'))));
  };
  const reloadAttention = () => loadAttention().catch((x) => toast(x.message, 'erro'));

  agenda = await teamAgenda(client, reloadAttention);
  await loadAttention();
  clear(main,
    h('div.appr-head', clientPicker(client, () => home(main)), h('h1', `Olá, ${firstName(state.user.name)}`), sub),
    isAdmin() ? h('a.as-cta', { href: href('assistente') }, h('span.as-cta-i', icon('mic', 22)),
      h('span', h('b', 'Gestor de projetos IA'), h('small', 'Fale o que precisa: ele monta as tarefas e os posts para você conferir.')), icon('right', 18)) : null,
    isAdmin() ? intelPanel() : null,
    isAdmin() ? dayPanel() : null,
    noticeCard(state.user.role),
    h('div.eq-home',
      h('section.eq-agenda', h('h2.section-title', 'Sua agenda'), agenda.el),
      attention),
    isAdmin() ? radarPanel() : null);

  onNewDay(attention, reloadAttention);
  // Ao voltar para o aplicativo, mostra o que mudou (aprovações, tarefas do cliente).
  let last = Date.now();
  const onVis = () => {
    if (!agenda.el.isConnected) return document.removeEventListener('visibilitychange', onVis);
    if (document.visibilityState !== 'visible' || Date.now() - last < 60000) return;
    last = Date.now();
    agenda.changed();
  };
  document.addEventListener('visibilitychange', onVis);
  return () => document.removeEventListener('visibilitychange', onVis);
}

// ----- Agenda -----
export async function agenda(main) {
  await loadBoot();
  if (!activeClients().length) return noClients(main);
  const client = currentClient();
  const { el } = await teamAgenda(client);
  clear(main,
    h('div.appr-head', clientPicker(client, () => agenda(main)), h('h1', 'Agenda'), h('p.muted', 'Um dia por vez. Escolha a data na barra e toque num item para abrir.')),
    el,
    h('p.eq-alt', h('a', { href: href('calendario') }, 'Ver o mês inteiro no calendário')));
}

// ----- Feed -----
export async function feed(main) {
  await loadBoot();
  if (!activeClients().length) return noClients(main);
  const client = currentClient({ one: true });
  const el = await teamFeed(client, { STATUS });
  clear(main,
    h('div.appr-head', clientPicker(client, () => feed(main), { one: true }), h('h1', 'Prévia do feed')),
    el);
}

// ----- Resultados -----
export async function resultados(main) {
  await loadBoot();
  if (!activeClients().length) return noClients(main);
  const client = currentClient({ one: true });
  const el = await resultsPanel(client, { team: true });
  clear(main,
    h('div.appr-head', clientPicker(client, () => resultados(main), { one: true }), h('h1', 'Resultados'), h('p.muted', 'Os números reais do Instagram, atualizados todos os dias.')),
    el,
    h('p.eq-alt', h('a', { href: href(`clientes/${client}/agenda`) }, 'Ver estratégia e relatório do período')));
}

// ----- Mais -----
export async function mais(main) {
  await loadBoot();
  const list = activeClients();
  const client = currentClient({ one: true });
  const item = (path, ic, title, text) => {
    const inner = [icon(ic, 22), h('span', h('b', title), h('small', text)), icon('right', 18)];
    return typeof path === 'string' ? h('a.eq-tool', { href: href(path) }, inner) : h('button.eq-tool', { type: 'button', onclick: path }, inner);
  };
  const group = (title, ...items) => h('section.eq-group', h('h2.section-title', title), h('div.eq-tools', items));
  const admin = isAdmin();
  clear(main,
    h('div.appr-head', h('h1', 'Mais'), h('p.muted', 'As outras ferramentas do Hub.')),
    admin ? group(`${agency.curto} Intelligence`,
      item('radar', 'alvo', 'Radar de Inteligência', 'O plano da manhã e o da tarde: notícias, prioridades e ideias por cliente'),
      item('colaboradores', 'clientes', 'Colaboradores', 'Peça um trabalho específico a alguém da equipe de IA'),
      client ? item(`clientes/${client}/memoria`, 'memoria', 'Conhecimento do cliente', 'O que a equipe de IA sabe e deve lembrar de cada cliente') : null) : null,
    group('Conteúdo',
      item('pendencias', 'alert', 'Pendências', 'Tudo que está atrasado, para hoje ou esperando o cliente'),
      item('calendario', 'calendario', 'Calendário', 'O mês e a semana de todos os posts'),
      item('producao', 'producao', 'Produção', 'Em que etapa está cada post'),
      item('edicao', 'video', 'Edição de vídeo', 'Vídeos na fila para editar')),
    group('Clientes',
      list.length === 1 ? item(`clientes/${client}`, 'usuarios', list[0].name, 'Ficha: contatos, planos, apresentações e acessos') : null,
      item('clientes', 'clientes', 'Todos os clientes', 'Ver as fichas e cadastrar um novo'),
      client ? item(`clientes/${client}/agenda`, 'file', 'Relatório e estratégia', `Resumo do período${list.length > 1 ? ' de ' + clientName(client) : ''} e análise da IA`) : null,
      item('entregas', 'check', 'Entregas do mês', 'Quantas peças foram entregues'),
      admin ? item('propostas', 'propostas', 'Propostas e contratos', 'Criar, enviar e acompanhar o aceite') : null,
      admin ? item('financeiro', 'dinheiro', 'Financeiro', 'Mensalidades, despesas, apps e simulador de preço') : null),
    group('Configurações',
      admin ? item('assistente', 'mic', 'Gestor de projetos IA', 'Peça por áudio: tarefas e posts prontos para conferir') : null,
      admin ? item('ia', 'marketing', `IA ${agency.curto}`, 'Ideias e orientações com a IA') : null,
      admin ? item('conectores', 'link', 'Conectar IA', 'Seu Claude ou ChatGPT dentro do Hub, e o Hub dentro deles') : null,
      admin ? item('usuarios', 'usuarios', 'Usuários e acessos', 'Quem pode entrar no Hub') : null,
      admin ? item('configuracoes', 'paleta', 'Configurações da agência', 'Nome, contato, cores e símbolo do Hub') : null,
      item(accountModal, 'sino', 'Minha conta', 'Avisos no celular e senha'),
      item(logout, 'sair', 'Sair', 'Encerrar a sessão neste aparelho')));
}
