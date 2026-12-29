// Florêncio Hub — rotas, estrutura da tela e telas de acesso.
import { api, setUnauthorizedHandler } from './api.js';
import { h, clear, icon, flower, href, BASE, field, toast, formData, busy, modal, loading, firstName, todaySP, closeModals, WD_LONG, monthName, weekdayOf } from './ui.js';
import { state, setNavigate, go, isAdmin } from './state.js';
import { noticePanel, disableNotices, refreshNotices, startNotices } from './avisos.js';
import { agency, art, com } from './agencia.js';
import { helpButton } from './ajuda.js';

const views = {
  equipe: () => import('./views/equipe.js'),
  hoje: () => import('./views/hoje.js'),
  calendario: () => import('./views/calendario.js'),
  producao: () => import('./views/producao.js'),
  conteudo: () => import('./views/conteudo.js'),
  clientes: () => import('./views/clientes.js'),
  entregas: () => import('./views/entregas.js'),
  usuarios: () => import('./views/usuarios.js'),
  marketing: () => import('./views/marketing.js'),
  propostas: () => import('./views/propostas.js'),
  cliente: () => import('./views/cliente.js'),
  planos: () => import('./views/planos.js'),
  apresentacoes: () => import('./views/apresentacoes.js'),
  agenda: () => import('./views/agenda.js'),
  agendacliente: () => import('./views/agenda-cliente.js'),
  feed: () => import('./views/feed.js'),
  conectores: () => import('./views/conectores.js'),
  edicao: () => import('./views/edicao.js'),
  resultados: () => import('./views/resultados.js'),
  assistente: () => import('./views/assistente.js'),
  arte: () => import('./views/arte.js'),
  marca: () => import('./views/marca.js'),
  agencia: () => import('./views/agencia.js'),
  financeiro: () => import('./views/financeiro.js'),
  colaboradores: () => import('./views/colaboradores.js'),
  inteligencia: () => import('./views/inteligencia.js'),
};

const ROUTES = [
  { re: /^$/, team: 'equipe:home', client: 'cliente:home' },
  { re: /^mais$/, team: 'equipe:mais' },
  { re: /^pendencias$/, team: 'hoje' },
  { re: /^calendario$/, team: 'calendario' },
  { re: /^producao$/, team: 'producao' },
  { re: /^conteudo\/([\w-]+)$/, team: 'conteudo', keys: ['id'] },
  { re: /^conteudo\/([\w-]+)\/arte$/, team: 'arte', keys: ['id'] },
  { re: /^clientes\/([\w-]+)\/marca$/, team: 'marca', keys: ['id'] },
  { re: /^clientes$/, team: 'clientes' },
  { re: /^clientes\/([\w-]+)$/, team: 'clientes:detail', keys: ['id'] },
  { re: /^entregas$/, team: 'entregas' },
  { re: /^edicao$/, team: 'edicao' },
  { re: /^usuarios$/, team: 'usuarios', admin: true },
  { re: /^ia(?:\/([\w-]+))?$/, team: 'marketing', admin: true, keys: ['id'] },
  { re: /^assistente$/, team: 'assistente', admin: true },
  { re: /^radar$/, team: 'inteligencia', admin: true },
  { re: /^colaboradores$/, team: 'colaboradores', admin: true },
  { re: /^colaboradores\/([\w-]+)$/, team: 'colaboradores:detail', admin: true, keys: ['id'] },
  { re: /^clientes\/([\w-]+)\/memoria$/, team: 'colaboradores:memoria', admin: true, keys: ['id'] },
  { re: /^propostas$/, team: 'propostas', admin: true },
  { re: /^propostas\/([\w-]+)$/, team: 'propostas:detail', admin: true, keys: ['id'] },
  { re: /^agenda$/, team: 'equipe:agenda', client: 'agenda' },
  { re: /^feed$/, team: 'equipe:feed', client: 'feed' },
  { re: /^resultados$/, team: 'equipe:resultados', client: 'resultados' },
  { re: /^conectores$/, team: 'conectores' },
  { re: /^configuracoes$/, team: 'agencia', admin: true },
  { re: /^financeiro$/, team: 'financeiro', admin: true },
  { re: /^faturas$/, client: 'financeiro:faturas' },
  { re: /^clientes\/([\w-]+)\/agenda$/, team: 'agendacliente', keys: ['id'] },
  { re: /^planos\/([\w-]+)$/, team: 'planos:detail', client: 'planos:detail', keys: ['id'] },
  { re: /^apresentacoes\/([\w-]+)$/, team: 'apresentacoes:detail', keys: ['id'] },
  { re: /^aprovar\/([\w-]+)$/, team: 'cliente:approval', client: 'cliente:approval', keys: ['id'] },
];
const PUBLIC = { entrar: loginView, 'recuperar-senha': forgotView, 'redefinir-senha': tokenView, convite: tokenView, configurar: setupView };

const app = document.getElementById('app');
let cleanup = null;
let renderId = 0;

function relPath() {
  return location.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, '');
}

export function navigate(url, { replace = false } = {}) {
  if (url === location.pathname + location.search) return render();
  const steps = postSteps(url, replace);
  if (!replace) history.replaceState({ ...history.state, y: scrollY }, '');
  history[replace ? 'replaceState' : 'pushState'](steps ? { steps } : null, '', url);
  render();
}
setNavigate(navigate);

// Dentro de um post (e da arte dele), guarda quantas páginas voltar para chegar à tela de onde a pessoa veio.
const postId = (path) => path.match(/\/conteudo\/([\w-]+)/)?.[1];
function postSteps(url, replace) {
  const id = postId(url.split('?')[0]);
  if (!id) return 0;
  const same = postId(location.pathname) === id;
  if (same && !history.state?.steps) return 0; // post aberto direto pelo link: não há tela anterior no Hub
  const now = same ? history.state.steps : 0;
  return replace ? now : now + 1;
}
// Sai do post e volta à tela de origem, no mesmo ponto da lista. Sem origem (link direto), vai para o Feed.
export function leavePost() {
  const steps = history.state?.steps;
  if (steps) history.go(-steps);
  else navigate(href('feed'), { replace: true });
}

// Voltar (botão ou gesto): fecha janelas abertas e devolve a pessoa ao ponto em que estava na lista.
history.scrollRestoration = 'manual';
window.addEventListener('popstate', async (e) => {
  closeModals();
  const y = e.state?.y || 0;
  await render();
  if (y) window.scrollTo(0, y);
});
// Teclado aberto no iPhone/iPad: as janelas sobem e cabem no espaço que sobrou.
if (window.visualViewport) {
  const fit = () => {
    const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--kb', `${visualViewport.scale > 1.01 || kb < 80 ? 0 : Math.round(kb)}px`);
  };
  visualViewport.addEventListener('resize', fit);
  visualViewport.addEventListener('scroll', fit);
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (e.defaultPrevented || !a || a.target || a.hasAttribute('download') || a.getAttribute('href').startsWith('#') || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith(BASE + '/') || url.pathname.startsWith(BASE + '/api/')) return;
  e.preventDefault();
  navigate(url.pathname + url.search);
});

setUnauthorizedHandler(() => {
  if (!state.user) return;
  state.user = null;
  toast('Sua sessão terminou. Entre novamente.', 'erro');
  go(`entrar?volta=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
});

async function boot() {
  try {
    const me = await api('/auth/me', { quiet401: true });
    state.user = me.user;
    state.client = me.client;
  } catch {
    clear(app, h('div.auth', h('div.auth-box', h('p', `Não foi possível conectar ao ${agency.hub}. Verifique a internet e recarregue a página.`))));
    window.fhAberturaFim?.();
    return;
  }
  startNotices(go);
  if (state.user) refreshNotices();
  try { await render(); } finally { window.fhAberturaFim?.(); }
}

async function render() {
  const id = ++renderId;
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const path = relPath();
  const query = new URLSearchParams(location.search);
  const first = path.split('/')[0];

  if (PUBLIC[first]) {
    if (state.user && first === 'entrar') return go(safeBack(query.get('volta')), { replace: true });
    document.title = `${agency.hub}`;
    return PUBLIC[first](query, first);
  }
  if (!state.user) {
    const back = location.pathname + location.search;
    return go(`entrar${back !== BASE + '/' ? '?volta=' + encodeURIComponent(back) : ''}`, { replace: true });
  }

  const route = ROUTES.find((r) => r.re.test(path));
  const isClient = state.user.role === 'cliente';
  let target = route && (isClient ? route.client : route.team);
  if (!route) return notFound(isClient);
  if (route.admin && !isAdmin()) target = null;
  if (!target) return go('', { replace: true });

  const params = {};
  const m = path.match(route.re);
  (route.keys || []).forEach((k, i) => { params[k] = m[i + 1]; });

  const main = h('main.main', { id: 'main' });
  if (isClient || target.startsWith('cliente:')) {
    if (isClient) clear(app, h('div.client-shell', clientTop(target), main, target === 'cliente:approval' ? null : clientTabs(target)));
    else clear(app, shell(main, 'agenda', target));
  } else {
    const [mod, fn] = target.split(':');
    if (mod === 'equipe' && fn !== 'mais') main.classList.add('simple');
    clear(app, shell(main, mod === 'equipe' ? fn : mod === 'conteudo' || mod === 'arte' ? 'agenda' : ['colaboradores', 'inteligencia'].includes(mod) ? mod : 'mais', target));
  }
  main.append(loading());
  document.title = `${agency.hub}`;
  window.scrollTo(0, 0);

  const [mod, fn = 'default'] = target.split(':');
  try {
    const module = await views[mod]();
    if (id !== renderId) return;
    main.replaceChildren();
    main.classList.add('enter');
    cleanup = (await module[fn === 'default' ? 'default' : fn](main, params, query)) || null;
    setTimeout(() => main.classList.remove('enter'), 900);
  } catch (e) {
    if (id !== renderId) return;
    console.error(e);
    clear(main, h('div.empty', flower(36),
      h('p', e.status === 404 ? 'Não encontramos este item, ou você não tem acesso a ele.' : (e.message || 'Algo deu errado.')),
      h('a.btn.btn-light', { href: href('') }, 'Voltar ao início')));
  }
}

// Endereço que não existe: avisa em vez de levar para o Início sem explicar.
function notFound(isClient) {
  const main = h('main.main', { id: 'main' },
    h('div.empty.not-found', flower(40),
      h('h1', 'Página não encontrada'),
      h('p', 'O endereço pode ter sido digitado errado ou a página mudou de lugar.'),
      h('a.btn.btn-primary', { href: href('') }, 'Ir para o início')));
  clear(app, isClient ? h('div.client-shell', clientTop('cliente'), main, clientTabs('cliente')) : shell(main, ''));
  document.title = `Página não encontrada · ${agency.hub}`;
}

function safeBack(v) {
  if (v && v.startsWith(BASE + '/') && !v.startsWith(BASE + '/entrar') && !v.startsWith('//')) return v;
  return '';
}

// ---------- Estrutura (equipe) ----------
// Mesma organização da tela do cliente: Início, Agenda, Feed e Resultados. O resto fica em "Mais".
const TEAM_LINKS = [['', 'home', 'casa', 'Início'], ['agenda', 'agenda', 'calendario', 'Agenda'], ['feed', 'feed', 'grid', 'Feed'], ['resultados', 'resultados', 'entregas', 'Resultados'], ['mais', 'mais', 'mais', 'Mais']];
// No computador, a direção tem também o Radar de Inteligência e os Colaboradores no topo. No celular eles ficam em "Mais", para a barra não apertar.
const topLinks = () => (isAdmin() ? [...TEAM_LINKS.slice(0, 4), ['radar', 'inteligencia', 'alvo', 'Radar'], ['colaboradores', 'colaboradores', 'clientes', 'Colaboradores'], TEAM_LINKS[4]] : TEAM_LINKS);

// Cabeçalho editorial (no lugar do menu lateral): nome da agência à esquerda, seções como palavras
// com um traço embaixo da que está aberta, e a data do dia à direita. No celular, as seções ficam na barra de baixo.
function masthead({ links, active, side }) {
  const d = todaySP();
  const [y, m, day] = d.split('-').map(Number);
  return h('header.masthead',
    h('div.mh-row',
      h('a.mh-brand', { href: href(''), 'aria-label': `${agency.hub}: início` }, flower(30),
        h('span', h('b', agency.curto), h('small', 'Hub'))),
      h('nav.mh-nav', { 'aria-label': 'Principal' },
        links.map(([p, key, , label]) => h(`a${key === active ? '.active' : ''}`, { href: href(p), 'aria-current': key === active ? 'page' : null }, label))),
      h('div.mh-side',
        h('span.mh-date', h('b', WD_LONG[weekdayOf(d)]), h('span', `${day} ${monthName(m).slice(0, 3)} ${y}`)),
        side)));
}

// Parte aberta da tela, para a ajuda abrir já no assunto certo (hoje só o financeiro tem partes).
const helpPart = () => new URLSearchParams(location.search).get('aba') || localStorage.getItem('fh:fin-aba') || '';
// No financeiro, um assunto de outra aba troca a aba antes de mostrar os passos.
const finPart = (aba) => { try { localStorage.setItem('fh:fin-aba', aba); } catch { /* */ } navigate(`${location.pathname}?aba=${aba}`); };
const helpFor = (target) => helpButton(target, { client: state.user?.role === 'cliente', admin: isAdmin(), current: target === 'financeiro' ? helpPart : null, goPart: target === 'financeiro' ? finPart : null });

function shell(main, active, target = '') {
  const bar = ['colaboradores', 'inteligencia'].includes(active) ? 'mais' : active;
  const navLink = (size) => ([p, key, ic, label]) => h(`a${key === bar ? '.active' : ''}`, { href: href(p), 'aria-current': key === bar ? 'page' : null }, icon(ic, size), label);
  const u = state.user;
  const initials = u.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  return h('div.shell',
    masthead({ links: topLinks(), active,
      side: [target ? helpFor(target) : null, h('button.mh-me', { type: 'button', title: `${u.name} · Minha conta`, 'aria-label': 'Minha conta', onclick: accountModal }, h('span.avatar', initials))] }),
    main,
    h('nav.tabbar', { 'aria-label': 'Principal' }, TEAM_LINKS.map(navLink(22))));
}

const BASE_CLIENT_LINKS = [['', 'cliente', 'casa', 'Início'], ['agenda', 'agenda', 'calendario', 'Agenda'], ['feed', 'feed', 'grid', 'Feed'], ['resultados', 'resultados', 'entregas', 'Resultados']];
// "Faturas" só aparece para o cliente que tem cobranças no financeiro.
const clientLinks = () => (state.client?.faturas ? [...BASE_CLIENT_LINKS, ['faturas', 'financeiro', 'dinheiro', 'Faturas']] : BASE_CLIENT_LINKS);
const clientActive = (target) => (target === 'cliente:approval' || target.startsWith('planos') ? 'cliente' : target.split(':')[0]);

function clientTop(target) {
  return masthead({ links: clientLinks(), active: clientActive(target),
    side: h('span.mh-client', h('span.company', state.client?.name || ''), helpFor(target),
      h('button.mh-me', { type: 'button', 'aria-label': 'Minha conta', onclick: accountModal }, icon('usuarios', 20))) });
}

// Barra de navegação do cliente no celular (fica escondida na tela da aprovação, que tem a própria barra).
function clientTabs(target) {
  const active = clientActive(target);
  return h('nav.tabbar.client-tabbar', { 'aria-label': 'Principal' },
    clientLinks().map(([p, key, ic, label]) => h(`a${key === active ? '.active' : ''}`, { href: href(p), 'aria-current': key === active ? 'page' : null }, icon(ic, 22), label)));
}

export function accountModal() {
  const u = state.user;
  modal('Minha conta', (close) => {
    const err = h('div.form-error', { hidden: true });
    const form = h('form',
      h('p.muted.small', `${u.name} · ${u.email}`),
      u.role !== 'cliente' ? h('a.btn.btn-light.btn-sm', { href: href('conectores'), onclick: () => close(), style: { marginTop: '.6rem' } }, icon('link', 16), 'Conectar IA (Claude, ChatGPT, Muse)') : null,
      h('h3', { style: { margin: '1rem 0 .6rem', fontSize: '.95rem' } }, 'Avisos no celular'),
      noticePanel(u.role),
      h('h3', { style: { margin: '1.2rem 0 .6rem', fontSize: '.95rem' } }, 'Trocar senha'),
      err,
      field('Senha atual', h('input', { type: 'password', name: 'current', autocomplete: 'current-password', required: true })),
      field('Nova senha', h('input', { type: 'password', name: 'password', autocomplete: 'new-password', minLength: 8, required: true }), 'Mínimo de 8 caracteres.'),
      h('div.actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: logout }, icon('sair', 18), 'Sair'),
        h('button.btn.btn-primary', { type: 'submit' }, 'Salvar nova senha')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          await api('/auth/password', { method: 'POST', body: formData(form) });
          toast('Senha alterada.');
          close();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}

export async function logout() {
  await disableNotices();
  try { await api('/auth/logout', { method: 'POST' }); } catch { /* */ }
  state.user = null; state.client = null; state.boot = null;
  // Preferências do financeiro ficam só enquanto a pessoa está logada.
  try { Object.keys(localStorage).filter((k) => k.startsWith('fh:fin-')).forEach((k) => localStorage.removeItem(k)); } catch { /* */ }
  document.querySelectorAll('.overlay').forEach((o) => o.remove());
  document.body.classList.remove('has-modal');
  go('entrar', { replace: true });
}

// ---------- Telas de acesso ----------
function authBox(...children) {
  const page = relPath().split('/')[0] || 'entrar';
  clear(app, h('div.auth',
    h('div',
      h('div.auth-box', helpButton(page),
        h('div.auth-brand', flower(46), h('b', agency.curto), h('small', 'Hub de conteúdo')),
        ...children),
      agency.site ? h('p.auth-foot', h('a', { href: agency.site, rel: 'noopener' }, agency.site.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''))) : null)));
}

function loginView(query) {
  const back = safeBack(query.get('volta'));
  const fromApproval = back.includes('/aprovar/');
  const err = h('div.form-error', { hidden: true, role: 'alert' });
  const form = h('form', { novalidate: true },
    err,
    field('E-mail', h('input', { type: 'email', name: 'email', autocomplete: 'username', inputMode: 'email', required: true })),
    field('Senha', h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true })),
    h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Entrar'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('[type=submit]'), async () => {
      err.hidden = true;
      try {
        await api('/auth/login', { method: 'POST', body: formData(form), quiet401: true });
        const me = await api('/auth/me');
        state.user = me.user; state.client = me.client; state.boot = null;
        go(back || '', { replace: true });
      } catch (x) {
        err.hidden = false;
        err.textContent = x.message;
      }
    });
  });
  authBox(
    h('p.lead', fromApproval ? `Entre para ver o conteúdo que ${art()} enviou para sua aprovação.` : 'Entre com seu e-mail e senha.'),
    form,
    h('p.links', h('a.link-btn', { href: href('recuperar-senha') }, 'Esqueci minha senha')));
}

function forgotView() {
  const box = h('div');
  const form = h('form',
    field('E-mail cadastrado', h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })),
    h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Enviar link'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('[type=submit]'), async () => {
      try {
        const r = await api('/auth/forgot', { method: 'POST', body: formData(form) });
        clear(box, h('div.notice.notice-ok', icon('check'), h('span',
          r.email_enabled
            ? 'Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha. Confira também o spam.'
            : `Pedido registrado. Para receber o link de nova senha, fale ${com()} pelo WhatsApp.`)),
        h('a.btn.btn-light.btn-block', { href: href('entrar') }, 'Voltar ao login'));
      } catch (x) { toast(x.message, 'erro'); }
    });
  });
  box.append(form);
  authBox(h('p.lead', 'Informe seu e-mail para criar uma nova senha.'), box, h('p.links', h('a.link-btn', { href: href('entrar') }, 'Voltar ao login')));
}

async function tokenView(query, page) {
  const token = query.get('token') || '';
  authBox(loading());
  let info;
  try {
    info = await api(`/auth/token?token=${encodeURIComponent(token)}`, { quiet401: true });
  } catch (x) {
    return authBox(h('div.notice.notice-danger', icon('alert'), h('span', x.message)), h('a.btn.btn-light.btn-block', { href: href('entrar') }, 'Ir para o login'));
  }
  const invite = page === 'convite';
  const err = h('div.form-error', { hidden: true, role: 'alert' });
  const form = h('form',
    err,
    h('input', { type: 'email', name: 'username', value: info.email, autocomplete: 'username', hidden: true, readOnly: true }),
    invite ? field('Seu nome', h('input', { type: 'text', name: 'name', value: info.name, autocomplete: 'name', required: true })) : null,
    field('Crie uma senha', h('input', { type: 'password', name: 'password', autocomplete: 'new-password', minLength: 8, required: true }), 'Mínimo de 8 caracteres.'),
    field('Repita a senha', h('input', { type: 'password', name: 'confirm', autocomplete: 'new-password', required: true })),
    h('button.btn.btn-primary.btn-block', { type: 'submit' }, invite ? 'Criar acesso' : 'Salvar nova senha'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = formData(form);
    if (d.password !== d.confirm) { err.hidden = false; err.textContent = 'As senhas não são iguais.'; return; }
    busy(form.querySelector('[type=submit]'), async () => {
      try {
        await api('/auth/token', { method: 'POST', body: { token, password: d.password, name: d.name }, quiet401: true });
        const me = await api('/auth/me');
        state.user = me.user; state.client = me.client;
        toast(invite ? `Bem-vindo(a), ${firstName(me.user.name)}!` : 'Senha atualizada.');
        go('', { replace: true });
      } catch (x) { err.hidden = false; err.textContent = x.message; }
    });
  });
  authBox(h('p.lead', invite ? `Olá, ${firstName(info.name)}! Crie sua senha para acessar o ${agency.hub}.` : `Crie uma nova senha para ${info.email}.`), form);
}

async function setupView() {
  authBox(loading());
  const s = await api('/auth/setup', { quiet401: true });
  if (!s.needed) {
    return authBox(h('div.notice.notice-info', icon('check'), h('span', 'O Hub já tem uma administradora. Use o login normal.')), h('a.btn.btn-primary.btn-block', { href: href('entrar') }, 'Ir para o login'));
  }
  const err = h('div.form-error', { hidden: !!s.configured, role: 'alert' }, s.configured ? '' : 'O código de configuração (SETUP_TOKEN) ainda não foi definido no servidor. Veja o README.');
  const form = h('form',
    err,
    field('Código de configuração', h('input', { type: 'password', name: 'setup_token', autocomplete: 'off', required: true }), 'Definido no servidor como SETUP_TOKEN.'),
    field('Seu nome', h('input', { type: 'text', name: 'name', autocomplete: 'name', required: true })),
    field('E-mail', h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true })),
    field('Senha', h('input', { type: 'password', name: 'password', autocomplete: 'new-password', minLength: 8, required: true }), 'Mínimo de 8 caracteres.'),
    h('button.btn.btn-primary.btn-block', { type: 'submit' }, 'Criar administradora'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('[type=submit]'), async () => {
      try {
        await api('/auth/setup', { method: 'POST', body: formData(form), quiet401: true });
        const me = await api('/auth/me');
        state.user = me.user;
        toast('Administradora criada. Bem-vinda!');
        go('', { replace: true });
      } catch (x) { err.hidden = false; err.textContent = x.message; }
    });
  });
  authBox(h('p.lead', 'Configuração inicial: crie a conta da administradora.'), form);
}

// Virada do dia (fuso de São Paulo): avisa as telas abertas para atualizarem.
let lastDay = todaySP();
setInterval(() => {
  const d = todaySP();
  if (d !== lastDay) { lastDay = d; window.dispatchEvent(new CustomEvent('fh:dia')); }
}, 30000);

boot();
