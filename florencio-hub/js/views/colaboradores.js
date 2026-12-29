// Colaboradores IA: o dia da equipe (relatórios e ideias da rotina), a sala de cada profissional (conversa, entregas, memória, sobre)
// e o conhecimento de cada cliente. Só administradoras.
import { api } from '../api.js';
import { h, clear, icon, href, busy, modal, toast, select, field, formData, confirmDialog, copyText, fmtStamp, todaySP } from '../ui.js';
import { state, loadBoot, remember } from '../state.js';
import { agency } from '../agencia.js';
import { actionRow, createdList } from './assistente.js';

const D_STATUS = { revisao: 'Esperando você', aprovado: 'Aprovada', reprovado: 'Reprovada', ajuste: 'Ajuste pedido' };
const SOURCES = { manual: 'Escrita pela direção', correcao: 'Veio de um ajuste', conversa: 'Veio de uma conversa', radar: 'Veio do Radar de Inteligência' };
const avatar = (a, size = 24) => h('span.cl-av', { style: { background: a.cor } }, icon(a.icone, size));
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

// ---------- O dia da equipe ----------
const FMT = { reel: 'Reel', carrossel: 'Carrossel', post: 'Post', stories: 'Stories', video: 'Vídeo', outro: 'Conteúdo' };
const dayName = (d, today) => (d === today ? 'Hoje' : new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
const noQuota = (text) => /cota gratuita/i.test(text || '');
const isReady = (x) => ['concluido', 'informacao'].includes(x.status);

export default async function colaboradores(main) {
  await loadBoot();
  let date = '', only = '', data = null, team = null, timer = null, gone = false, working = false;
  const open = new Set(); // relatórios abertos: continuam abertos quando a tela atualiza
  const top = h('div'), box = h('div'), people = h('section.dia-people');
  const load = async () => {
    [data, team] = await Promise.all([api(`/equipe-dia${date ? `?data=${date}` : ''}`), api('/colaboradores')]);
    if (!gone) draw();
  };
  const reload = () => load().catch((x) => toast(x.message, 'erro'));
  const card = deliveryTools({ reload });

  // Põe a equipe para trabalhar já, um trabalho por vez, mostrando cada um que fica pronto.
  const workNow = async () => {
    working = true; draw();
    try {
      for (let i = 0, bad = 0; i < 20 && !gone; i++) {
        const r = await api('/equipe-dia/proximo', { method: 'POST', body: {} });
        await load();
        if (!r.faltam) break;
        if (noQuota(r.erro)) { toast(r.erro, 'erro'); break; }
        if (!r.feito && ++bad >= 3) { toast(r.erro || 'A equipe não conseguiu continuar agora. Ela tenta de novo sozinha.', 'erro'); break; }
      }
    } catch (x) { toast(x.message, 'erro'); }
    working = false; if (!gone) draw();
  };

  const draw = () => {
    const { settings: cfg, today } = data;
    const isToday = data.date === today;
    // Rotina desligada: o plano do dia vem do Radar, então o que não foi feito não aparece como pendência.
    const items = cfg.active ? data.items : data.items.filter(isReady);
    const ready = items.filter(isReady), left = items.filter((x) => !isReady(x) && x.status !== 'espera').length, now = items.find((x) => x.status === 'trabalhando');
    const dry = isToday && items.some((x) => x.status === 'erro' && noQuota(x.error)), gaveUp = left && !items.some((x) => x.status === 'fila' || x.status === 'trabalhando' || (x.status === 'erro' && !x.desistiu));
    const names = [...new Map(ready.filter((x) => x.client_id).map((x) => [x.client_id, x.client_name]))];
    if (only && only !== 'geral' && !names.some(([id]) => id === only)) only = '';
    const go = (d) => { date = d === today ? '' : d; only = ''; reload(); };
    const status = !data.configured ? 'A IA precisa estar ativada no servidor para a equipe trabalhar.'
      : !isToday ? `${ready.length} ${ready.length === 1 ? 'trabalho' : 'trabalhos'} deste dia.`
      : !items.length ? (cfg.active ? 'Hoje a equipe folga. Você pode ver os dias anteriores.' : 'O plano do dia sai no Radar de Inteligência. Aqui você pede trabalhos específicos.')
      : !left && !ready.length ? 'O Espião começa quando chegarem as notícias das 9h.'
      : !left ? `Tudo pronto. A equipe trouxe ${ready.length} ${ready.length === 1 ? 'novidade' : 'novidades'} para você.`
      : working && !now ? `A equipe está trabalhando agora. ${ready.length} de ${items.length} prontos.`
      : now ? `${agentName(now.agent)} está trabalhando${now.client_name ? ` em ${now.client_name}` : ''}. ${ready.length} de ${items.length} prontos.`
      : dry ? `${ready.length} de ${items.length} prontos. A cota gratuita de IA de hoje acabou e volta às 21h: depois disso, use Trabalhar agora.`
      : gaveUp ? `${ready.length} de ${items.length} prontos. O resto não saiu sozinho: use Trabalhar agora para tentar de novo.`
      : !cfg.active ? `A rotina diária está desligada. ${ready.length} de ${items.length} prontos.`
      : Number(data.time.slice(0, 2)) < cfg.hora ? `A equipe começa às ${cfg.hora}h.` : `${ready.length} de ${items.length} prontos. O próximo sai em até 10 minutos.`;
    clear(top,
      h('div.page-head',
        h('div', h('div.eyebrow', 'Sua equipe de IA'), h('h1.page-title', cfg.active || items.length ? 'O que a equipe trouxe' : 'Colaboradores'), h('p.sub', status)),
        h('div.tools', h('button.btn.btn-light.dia-cfg', { type: 'button', onclick: () => routineModal(reload) }, icon('ajustes', 18), 'Rotina'))),
      h('div.dia-nav',
        h('button.icon-btn', { type: 'button', disabled: !data.prev, 'aria-label': 'Dia anterior', onclick: () => go(data.prev) }, icon('left', 20)),
        h('b', dayName(data.date, today)),
        h('button.icon-btn', { type: 'button', disabled: !data.next || isToday, 'aria-label': 'Próximo dia', onclick: () => go(data.next) }, icon('right', 20)),
        isToday && left && data.configured ? h('button.btn.btn-primary.btn-sm.dia-go', { type: 'button', disabled: working || !!now, onclick: workNow }, icon('brilho', 16), working || now ? 'Trabalhando…' : 'Trabalhar agora') : null),
      isToday && items.length && left ? h('div.dia-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(items.length), 'aria-valuenow': String(ready.length), 'aria-label': 'Trabalhos prontos' }, h('i', { style: { width: `${Math.round((ready.length / items.length) * 100)}%` } })) : null,
      names.length > 1 ? h('div.radar-chips.dia-chips', { role: 'group', 'aria-label': 'Filtrar por cliente' },
        [['', 'Tudo'], ['geral', 'Mercado'], ...names].map(([id, label]) => h(`button${only === id ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(only === id), onclick: () => { only = id; draw(); } }, label))) : null);
    const shown = items.filter((x) => !only || (only === 'geral' ? !x.client_id : x.client_id === only));
    const wait = shown.filter((x) => !isReady(x));
    clear(box, !cfg.active && isToday && !items.length ? h('p.dia-radar', h('a.btn.btn-primary', { href: href('radar') }, icon('alvo', 18), 'Abrir o Radar de Inteligência')) : null,
      h('div.dia-list', shown.filter(isReady).map(report)),
      wait.length ? h('section.card.dia-wait', h('h3', 'Ainda hoje'), h('div.rowlist', wait.map((x) => h('div', h('span.r-main', h('b', x.nome), h('small', `${agentName(x.agent)}${x.client_name ? ` · ${x.client_name}` : ''}${x.status === 'erro' && !noQuota(x.error) ? ` · ${x.error}` : ''}`)),
        h(`span.cl-st.s-${x.status === 'fila' ? 'fila' : x.status}`, h('i'), { fila: 'Na fila', espera: 'Espera as notícias das 9h', trabalhando: 'Trabalhando', erro: noQuota(x.error) ? 'Sem cota hoje' : x.desistiu ? 'Não saiu hoje' : 'Vai tentar de novo' }[x.status]))))) : null);
    clear(people, h('h2.section-title', 'Pedir algo a alguém da equipe'),
      h('div.dia-team', team.agents.map((a) => h(`a${a.active ? '' : '.off'}`, { href: href(`colaboradores/${a.slug}`) }, avatar(a, 20), h('span', h('b', a.nome), h('small', a.pending ? `${a.pending} para aprovar` : a.active ? a.cargo : 'Pausado'))))),
      h('a.link-btn.cl-know', { href: href(`clientes/${savedClient() || clients()[0]?.id || ''}/memoria`) }, icon('memoria', 16), 'Ensinar a equipe sobre um cliente'));
    clearTimeout(timer);
    if (now && !working) timer = setTimeout(reload, 6000);
  };

  // Um relatório: fechado mostra o resumo; aberto mostra tudo e o que dá para fazer com ele.
  const report = (x) => {
    const a = team.agents.find((y) => y.slug === x.agent), d = x.delivery;
    const posts = d ? [...d.actions, ...d.created].filter((y) => y.tipo === 'post') : [];
    const el = h('details.card.dia-item', { open: open.has(x.key) },
      h('summary', avatar(a, 20),
        h('span.dia-main', h('small', `${a.nome} · ${x.client_name || 'Mercado'}`), h('b', x.nome),
          h('span.dia-sum', x.resumo || x.pergunta || d?.title),
          posts.length ? h('span.dia-posts', posts.map((y) => h('span', h('em', FMT[y.formato] || 'Post'), y.titulo))) : null),
        d && d.status !== 'revisao' ? h(`span.cl-ds.d-${d.status}`, D_STATUS[d.status]) : h('span.dia-more', 'Ver tudo', icon('down', 16))));
    let filled = false;
    const fill = () => { if (filled) return; filled = true; el.append(d ? card.content(d) : h('p.cl-text', x.pergunta || x.resumo), x.aviso ? h('p.small.cl-note', x.aviso) : ''); };
    if (open.has(x.key)) fill();
    el.addEventListener('toggle', () => { if (el.open) { open.add(x.key); fill(); } else open.delete(x.key); });
    return el;
  };

  await load();
  clear(main, top, box, people);
  return () => { gone = true; clearTimeout(timer); };
}

async function routineModal(done) {
  let d;
  try { d = await api('/equipe-dia/rotina'); } catch (x) { toast(x.message, 'erro'); return; }
  const list = clients();
  const chosen = d.clientes || list.slice(0, d.max).map((c) => c.id);
  modal('Rotina da equipe', (close) => {
    const picks = list.map((c) => ({ id: c.id, el: h('input', { type: 'checkbox', checked: chosen.includes(c.id) }), name: c.name }));
    const active = h('input', { type: 'checkbox', checked: d.active }), weekend = h('input', { type: 'checkbox', checked: d.fim_de_semana });
    const hour = select('hora', [4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({ value: String(n), label: `${n}h` })), String(d.hora));
    const form = h('form',
      h('label.check', active, 'A equipe trabalha sozinha todo dia'),
      field('Começa às', hour, 'Um trabalho a cada 10 minutos. Com 3 clientes, leva pouco mais de uma hora.'),
      h('label.check', weekend, 'Trabalhar também no sábado e no domingo'),
      h('fieldset.dia-clients', h('legend', `Clientes atendidos (até ${d.max})`), picks.map((p) => h('label.check', p.el, p.name))),
      h('details.dia-week', h('summary', 'Quem faz o quê'),
        h('p.small', h('b', 'Todo dia: '), d.sempre.map((x) => `${x.nome} (${x.faz.toLowerCase()})`).join(' e '), '.'),
        d.semana.filter((x) => x.quem.length).map((x) => h('p.small', h('b', `${x.dia}: `), x.quem.map((y) => `${y.nome} (${y.faz.toLowerCase()})`).join(' ou '), '.'))),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          await api('/equipe-dia/rotina', { method: 'PUT', body: { active: active.checked, hora: Number(hour.value), fim_de_semana: weekend.checked, clientes: picks.filter((p) => p.el.checked).map((p) => p.id) } });
          close(); toast('Rotina salva.'); done?.();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });
}

// Painel do Início: o que a equipe trouxe hoje, em poucas linhas.
export function dayPanel() {
  const box = h('section.card.dia-home', { hidden: true });
  api('/equipe-dia').then((d) => {
    const ready = d.items.filter(isReady);
    if (!d.configured || !d.items.length || (!d.settings.active && !ready.length)) return;
    const first = [...ready].sort((a, b) => (a.agent === 'social' ? 1 : 0) - (b.agent === 'social' ? 1 : 0)).slice(0, 4);
    clear(box, h('div.dia-hh', h('h2', 'Sua equipe de IA hoje'), h('a.btn.btn-light.btn-sm', { href: href('colaboradores') }, 'Ver tudo')),
      ready.length ? h('div.rowlist', first.map((x) => h('div', h('a.r-main', { href: href('colaboradores') }, h('small', `${agentName(x.agent)} · ${x.client_name || 'Mercado'}`), h('span.dia-sum', x.resumo || x.nome)))))
        : h('p.muted', Number(d.time.slice(0, 2)) < d.settings.hora ? `A equipe começa às ${d.settings.hora}h.` : 'A equipe está trabalhando. O primeiro resultado aparece aqui.'));
    box.hidden = false;
  }).catch(() => {});
  return box;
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

  const tools = deliveryTools({ reload });
  const deliveryCard = (d, open) => h('details.card.cl-del', { open: open || d.status === 'revisao' },
    h('summary', h('span', h('b', d.title), h('small', `${everyone ? `${d.client_name || 'Assunto geral'} · ` : ''}${d.rotina ? 'Rotina do dia · ' : ''}${fmtStamp(d.created_at)}${d.version > 1 ? ` · versão ${d.version}` : ''}`)), h(`span.cl-ds.d-${d.status}`, D_STATUS[d.status])),
    tools.content(d));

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
      field('Autonomia', select('autonomia', Object.entries(data.autonomy).map(([value, [label]]) => ({ value, label: `${value}. ${label}` })), String(a.autonomia)), data.autonomy[a.autonomia][1]),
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

// ---------- O que dá para fazer com uma entrega (na sala do profissional e no dia da equipe) ----------
function deliveryTools({ reload }) {
  function content(d) {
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
    const no = btn('Não gostei', 'x', '.btn-ghost.cl-no', () => rejectModal(d));
    return h('div.cl-content',
      d.alerts.length ? h('p.cl-alert', icon('alert', 18), h('span', 'Confira: o texto ainda usa ', h('b', d.alerts.join(', ')), ', que está nas palavras proibidas deste cliente.')) : null,
      d.body ? h('div.cl-text', d.body) : null,
      d.feedback ? h('p.small.muted', `Direção: ${d.feedback}`) : null,
      rows.length ? h('div.cl-items', h('h3', `${rows.length} ${rows.length === 1 ? 'item proposto' : 'itens propostos'} para o Hub`), h('p.small.muted', 'Confira e ajuste antes de criar. Posts entram na Produção como Ideia; tarefas entram na Agenda.'), h('div.as-items', rows.map((r) => r.el)), create) : null,
      d.created.length ? h('div.cl-items', h('h3', 'Já criado no Hub'), createdList(d.created)) : null,
      h('div.cl-acts',
        d.status !== 'aprovado' ? btn('Aprovar', 'check', '.btn-ok', (b) => act(b, 'aprovar', null, 'Aprovado. A equipe leva isso em conta nos próximos.')) : null,
        btn('Pedir ajuste', 'refresh', '.btn-light', () => adjustModal(d)),
        d.status !== 'reprovado' ? no : null,
        h('details.cl-more', h('summary.btn.btn-sm.btn-ghost', 'Mais opções'), h('div',
          btn('Copiar', 'copy', '.btn-ghost', () => copyText(full)),
          btn('Baixar', 'download', '.btn-ghost', () => download(d.title, full)),
          btn('Virar tarefa', 'calendario', '.btn-ghost', () => taskModal(d)),
          btn('Passar para outro da equipe', 'right', '.btn-ghost', () => forwardModal(d)),
          d.client_id ? btn('Guardar na memória', 'memoria', '.btn-ghost', () => memoryModal({ client_id: d.client_id, text: '', source: 'conversa', agent: d.agent })) : null))),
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
  const rejectModal = (d) => formModal('O que não funcionou?', [field('Conte o motivo (opcional)', h('textarea', { name: 'motivo', rows: 3, maxLength: 600 }), 'O profissional leva isso em conta nas próximas entregas.'), rememberBox(d)], 'Salvar', async (f) => { await post(d, 'reprovar', f); return 'Anotado. A equipe não repete isso.'; });
  const forwardModal = (d) => formModal('Passar para outro da equipe', [field('Para quem', select('para', NAMES.filter(([s]) => s !== d.agent).map(([value, label]) => ({ value, label })), '')), field('O que ele deve fazer', h('textarea', { name: 'pedido', rows: 3, maxLength: 4000, placeholder: 'Ex.: transforme em 3 roteiros de reel.' }))], 'Encaminhar', async (f) => { const r = await post(d, 'encaminhar', f); return r.status === 'informacao' ? `${agentName(r.para)} precisa de uma informação. Veja na conversa dele.` : `Pronto. A entrega está com ${agentName(r.para)}.`; });
  const taskModal = (d) => formModal('Virar tarefa', [field('Tarefa', h('input', { type: 'text', name: 'titulo', required: true, maxLength: 200, value: d.title })), h('div.grid-2', field('Data', h('input', { type: 'date', name: 'data', required: true, value: todaySP() })), field('Responsável', select('responsavel_id', [{ value: '', label: 'Sem responsável' }, ...(state.boot.team || []).map((t) => ({ value: t.id, label: t.name }))], '')))], 'Criar tarefa', async (f) => { await post(d, 'tarefa', f); return 'Tarefa criada na Agenda.'; });
  return { content };
}

const NAMES = [['espiao', 'Espião'], ['estrategista', 'Estrategista Digital'], ['social', 'Social Media'], ['copywriter', 'Copywriter'], ['criativo', 'Diretor Criativo'], ['designer', 'Designer'], ['videomaker', 'Videomaker'], ['editor', 'Editor'], ['trafego', 'Gestor de Tráfego'], ['analista', 'Analista de Performance'], ['atendimento', 'Atendimento']];
const agentName = (slug) => NAMES.find(([s]) => s === slug)?.[1] || slug;

function download(title, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' })), download: `${title.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60).trim() || 'entrega'}.txt` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Conhecimento do cliente ----------
const CATS = [
  ['orientacao', 'Orientação permanente', 'O que vale sempre, em todo trabalho'], ['publico', 'Público e posicionamento', 'Quem compra, diferenciais, concorrentes, objeções'],
  ['objetivos', 'Objetivos, produtos e serviços', 'Metas, o que vende e o que é prioridade'], ['estrategica', 'Decisão estratégica', 'O que já foi decidido e por quê'],
  ['preferencia', 'Preferência', 'O que o cliente gosta'], ['restricao', 'Restrição', 'O que não pode ser feito ou mostrado'], ['criativa', 'Criação e linguagem', 'Tom de voz, referências, estilo'],
  ['operacional', 'Operação', 'Contrato, disponibilidade para gravar, responsáveis, datas'], ['reuniao', 'Reunião', 'O que foi combinado'], ['feedback', 'Feedback do cliente', 'O que ele elogiou ou reclamou'],
  ['aprendizado', 'Aprendizado', 'O que funcionou e o que não funcionou'], ['campanha', 'Histórico de campanha', 'Campanhas feitas e resultado real'], ['proibida', 'Palavras proibidas', 'Separe por vírgula. O Hub confere cada entrega com esta lista'],
];

function memoryModal(mem, done) {
  return modal(mem.id ? 'Editar memória' : 'Guardar na memória', (close) => {
    const form = h('form',
      field('Informação', h('textarea', { name: 'text', rows: 4, maxLength: 600, required: true, placeholder: 'Uma informação por vez. Ex.: só grava depois das 18h.' }, mem.text || ''), 'Todos os colaboradores leem isto antes de trabalhar para este cliente.'),
      field('Tipo', select('category', CATS.map(([value, label]) => ({ value, label })), mem.category || 'orientacao')),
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
    const add = (k, label) => h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => memoryModal({ client_id: clientId, category: k }, load) }, icon('plus', 16), label);
    const has = (k) => d.memories.some((m) => m.category === k);
    const full = CATS.filter(([k]) => has(k)), empty = CATS.filter(([k]) => !has(k));
    // Aprendido sozinho com as decisões: os colaboradores e o Radar também leem.
    const learned = (title, list, names) => (list?.length ? h('details.card.ri-lim', h('summary', icon('check', 18), `${title} (${list.length})`), h('div.rowlist', list.map((x) => h('div', h('span.r-main', h('b', x.title), h('small', `${names[x.status] || x.status} · ${fmtStamp(x.at)}${x.reason ? ` · ${x.reason}` : ''}`)))))) : null);
    clear(box,
      full.length ? h('div.cl-memgrid', full.map(([k, label]) => h('section.card.cl-mem', h('h3', label, add(k, 'Adicionar')), h('div.rowlist', d.memories.filter((m) => m.category === k).map(row))))) : null,
      empty.length ? h('section.card.cl-mem.cl-memnew', h('h3', full.length ? 'Ainda sem informação' : 'O que ensinar primeiro'), h('div.rowlist', empty.map(([k, label, hint]) => h('div', h('span.r-main', h('b', label), h('small', hint)), add(k, 'Adicionar'))))) : null,
      learned('O que a direção decidiu no Radar', d.decisoes, { aprovada: 'Aprovada', descartada: 'Descartada', concluida: 'Concluída' }),
      learned('O que o cliente decidiu nos posts', d.conteudos, { aprovado: 'Aprovado', ajustes: 'Pediu ajuste' }),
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
