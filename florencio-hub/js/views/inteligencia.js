// Radar de Inteligência: o relatório das 8h e o das 14h. Quatro partes: Hoje, Clientes, Notícias e Histórico. Só administradoras.
// Nada aqui publica em rede social: os botões criam tarefas, posts na Produção ou pedidos para um colaborador.
import { api } from '../api.js';
import { h, clear, icon, href, busy, modal, toast, select, field, confirmDialog, copyText, fmtDay, fmtStamp, todaySP, addDays, WD_LONG, weekdayOf, monthName } from '../ui.js';
import { montarRitmo } from '../ritmo.js';
import { state, loadBoot, remember } from '../state.js';

const PRIO = { alta: 'Prioridade alta', media: 'Prioridade média', baixa: 'Prioridade baixa' };
const NATURE = { fato: 'Fato', hipotese: 'Hipótese', sugestao: 'Sugestão', pendente: 'A confirmar' };
const S_STATUS = { nova: 'Para decidir', salva: 'Salva', aprovada: 'Aprovada', descartada: 'Descartada', concluida: 'Concluída' };
const EDITION = { manha: 'Manhã', tarde: 'Tarde' };
const PIECES = ['stories', 'reel', 'post', 'carrossel'];
const AGENTS = [['social', 'Social Media'], ['copywriter', 'Copywriter'], ['designer', 'Designer'], ['videomaker', 'Videomaker'], ['editor', 'Editor'], ['trafego', 'Gestor de Tráfego'], ['estrategista', 'Estrategista'], ['criativo', 'Diretor Criativo'], ['atendimento', 'Atendimento'], ['espiao', 'Espião']];
const agentName = (s) => AGENTS.find(([k]) => k === s)?.[1] || '';
const usd = (n) => `US$ ${Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const safe = (u) => { try { return new URL(u).protocol === 'https:' || new URL(u).protocol === 'http:' ? u : null; } catch { return null; } };
const longDay = (d) => `${WD_LONG[weekdayOf(d)]}, ${Number(d.slice(8))} de ${monthName(Number(d.slice(5, 7)))}`;
const hourOf = (t) => (t.endsWith(':00') ? `${Number(t.slice(0, 2))}h` : `${Number(t.slice(0, 2))}h${t.slice(3)}`);
const tag = (cls, text) => h(`span.ri-tag${cls}`, text);
const chips = (label, options, value, onPick) => h('div.radar-chips', { role: 'group', 'aria-label': label }, options.map(([id, text]) => h(`button${value === id ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(value === id), onclick: () => onPick(id) }, text)));

export default async function radar(main, _p, query) {
  await loadBoot();
  let date = /^\d{4}-\d{2}-\d{2}$/.test(query.get('data') || '') ? query.get('data') : '', edition = EDITION[query.get('edicao')] ? query.get('edicao') : '';
  let tab = 'hoje', client = '', kind = '', cat = '', idea = 'salva', data = null, timer = null, gone = false, pushing = false;
  const open = new Set();
  const top = h('div'), box = h('div.ri-body');

  const load = async (full) => {
    data = await api(`/inteligencia?${new URLSearchParams({ ...(date ? { data: date } : {}), ...(edition ? { edicao: edition } : {}) })}`);
    edition = data.edition;
    if (gone) return;
    if (data.report?.revision) remember('radar-visto', `${data.report.id}:${data.report.revision}`);
    if (data.andamento && !full && was === `${data.report.id}:${data.report.revision}`) drawTop(); // no meio da geração só o andamento muda: não mexe no que está sendo lido
    else draw();
    was = data.report ? `${data.report.id}:${data.report.revision}` : '';
    watch();
  };
  let was = '';
  const reload = () => load(true).catch((x) => toast(x.message, 'erro'));

  // Com a tela aberta, ela mesma empurra a geração. Com a tela fechada, o servidor continua sozinho.
  const watch = () => {
    clearTimeout(timer);
    if (gone || !data.andamento) return;
    timer = setTimeout(() => {
      if (document.hidden) return watch();
      if (!pushing) {
        pushing = true;
        api('/inteligencia/avancar', { method: 'POST', body: {} }).catch(() => { /* tenta de novo na próxima volta */ }).finally(() => { pushing = false; });
      }
      timer = setTimeout(() => load().catch(() => { timer = setTimeout(watch, 8000); }), 2000);
    }, 4000);
  };

  const generate = (update) => async (e) => busy(e.currentTarget, async () => {
    try {
      await api('/inteligencia/gerar', { method: 'POST', body: { edicao: edition, atualizar: !!update } });
      toast(update ? 'Buscando novidades. O que você já decidiu fica como está.' : 'O Radar começou. Pode sair da tela: ele continua sozinho.');
      await load(true);
    } catch (x) { toast(x.message, 'erro'); if (/já existe/.test(x.message)) reload(); }
  });
  const goDay = (d) => { date = d === data.today ? '' : d; edition = ''; open.clear(); reload(); };

  // ---------- Topo ----------
  const draw = () => { drawTop(); drawBody(); };
  const drawTop = () => {
    const { report: r, config: cfg, andamento: job, today } = data;
    const isToday = data.date === today;
    const n = r ? r.sugestoes.filter((s) => s.status === 'nova').length : 0;
    const due = edition === 'manha' ? cfg.hora_manha : cfg.hora_tarde;
    const sub = job ? 'Preparando o relatório agora.'
      : r?.revision ? `Pronto ${fmtStamp(r.finished_at)}${n ? ` · ${plural(n, 'sugestão para decidir', 'sugestões para decidir')}` : ' · nada esperando você'}`
      : r ? '' : isToday && cfg.active && data.time < due ? `O próximo sai sozinho às ${hourOf(due)}.` : isToday && !cfg.active ? 'A automação está pausada.' : 'Não há relatório desta edição.';
    const pick = h('input', { type: 'date', value: data.date, max: today, 'aria-label': 'Escolher a data', onchange: (e) => { if (e.target.value) goDay(e.target.value); } });
    clear(top,
      h('div.page-head',
        h('div', h('div.eyebrow', 'Radar de Inteligência'), h('h1.page-title', isToday ? 'O que fazer hoje' : longDay(data.date)), sub ? h('p.sub', sub) : null),
        h('div.tools',
          isToday && r?.revision && !job ? h('button.btn.btn-light.ri-update', { type: 'button', onclick: generate(true) }, icon('refresh', 18), 'Atualizar') : null,
          h('button.btn.btn-light.ri-cfg', { type: 'button', onclick: () => configModal(reload) }, icon('ajustes', 18), 'Configurar'))),
      h('div.ri-nav',
        h('div.seg', { role: 'group', 'aria-label': 'Edição' }, Object.entries(EDITION).map(([k, label]) => h(`button${edition === k ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(edition === k), onclick: () => { edition = k; open.clear(); reload(); } }, `${label} · ${hourOf(k === 'manha' ? cfg.hora_manha : cfg.hora_tarde)}`))),
        h('div.ri-day', h('button.icon-btn', { type: 'button', 'aria-label': 'Dia anterior', onclick: () => goDay(addDays(data.date, -1)) }, icon('left', 20)), pick,
          h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo dia', disabled: isToday, onclick: () => goDay(addDays(data.date, 1)) }, icon('right', 20)))),
      job ? progress(job) : null,
      r?.revision || tab === 'historico' ? h('div.seg.ri-tabs', { role: 'tablist', 'aria-label': 'Partes do relatório' }, [['hoje', isToday ? 'Meu dia' : 'O dia'], ['clientes', `Clientes${n ? ` · ${n}` : ''}`], ['noticias', `Notícias${r?.noticias?.length ? ` · ${r.noticias.length}` : ''}`], ['historico', 'Histórico']].map(([k, label]) =>
        h(`button${tab === k ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, label))) : null);
  };
  const drawBody = () => {
    const { report: r, config: cfg, andamento: job, today } = data, isToday = data.date === today, due = edition === 'manha' ? cfg.hora_manha : cfg.hora_tarde;
    if (tab === 'historico') return history();
    if (!r?.revision) return clear(box, isToday && !cfg.ritmo ? inviteRhythm() : null, job ? null : blank(r, isToday, due),
      isToday && data.rotina.length ? h('section.card.ri-check', h('h2', 'Sua rotina de hoje'), data.rotina.map((b) => h('div.ri-rt', h('b', b.hora), h('span', b.nome))), h('div.ri-wk', h('button.link-btn', { type: 'button', onclick: () => rhythmEditor(cfg.ritmo, reload) }, 'Ajustar minha rotina'))) : null, h('p.ri-foot', h('button.link-btn', { type: 'button', onclick: () => { tab = 'historico'; draw(); } }, 'Ver relatórios anteriores e ideias salvas')));
    clear(box, tab === 'hoje' ? summary(r) : tab === 'clientes' ? clientsTab(r) : newsTab(r));
  };

  const progress = (job) => {
    const done = job.etapas.filter((s) => ['pronto', 'erro'].includes(s.status)).length;
    const label = (s) => (s.kind === 'pesquisa' ? (job.provider === 'openai' ? 'Pesquisando na internet' : 'Lendo as notícias') : s.kind === 'cliente' ? `Plano: ${s.client_name || 'cliente'}` : 'Resumo da direção');
    return h('section.card.ri-job', { 'aria-live': 'polite' },
      h('div.dia-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(job.etapas.length), 'aria-valuenow': String(done), 'aria-label': 'Etapas prontas' }, h('i', { style: { width: `${Math.max(4, Math.round((done / job.etapas.length) * 100))}%` } })),
      h('ul', job.etapas.map((s) => h(`li.s-${s.status}`, h('i', s.status === 'pronto' ? icon('check', 14) : null), label(s), s.status === 'erro' ? h('small', s.error) : s.status === 'fila' && s.tries ? h('small', 'vai tentar de novo') : null))),
      h('div.ri-jobf', h('p.small.muted', 'Leva alguns minutos. Pode sair desta tela: você recebe um aviso no celular se os avisos estiverem ligados.'),
        h('button.link-btn', { type: 'button', onclick: async (e) => busy(e.currentTarget, async () => { try { await api('/inteligencia/cancelar', { method: 'POST', body: { report_id: data.report.id } }); await load(true); } catch (x) { toast(x.message, 'erro'); } }) }, 'Cancelar')));
  };

  const blank = (r, isToday, due) => h('section.card.ri-blank', h('span.radar-ic', { 'aria-hidden': 'true' }, icon('alvo', 22)),
    h('p', r?.error ? r.error : isToday ? `O Radar pesquisa as novidades, olha a agenda e prepara o plano de cada cliente.` : 'Neste dia o Radar não gerou esta edição.'),
    isToday && data.config.ia ? h('button.btn.btn-primary', { type: 'button', onclick: generate(false) }, icon('brilho', 18), r ? 'Tentar de novo' : 'Gerar agora') : null,
    isToday && data.config.ia && !data.config.chave ? h('p.small.muted', 'Ainda sem a chave da OpenAI: ele usa a IA gratuita e só as fontes que o Hub já acompanha, sem pesquisa aberta na internet.') : null,
    isToday && !data.config.ia ? h('p.small.muted', 'A IA precisa estar ativada no servidor.') : null, isToday && data.config.active && !r && data.time < due ? h('p.small.muted', `Se preferir, espere: ele sai sozinho às ${hourOf(due)}.`) : null);

  // ---------- Meu dia ----------
  // Uma coisa por vez: o próximo passo em destaque, o resto do dia embaixo e o relatório inteiro só para quem quiser ler.
  const nameOf = (id) => data.report.clientes?.[id]?.nome || state.boot.clients.find((c) => c.id === id)?.name || '';
  const toClient = (id) => { client = id; kind = ''; tab = 'clientes'; draw(); window.scrollTo(0, 0); };
  const step = async (c, body) => { try { await api(`/inteligencia/checklist/${c.id}`, { method: 'PATCH', body }); await load(true); } catch (x) { toast(x.message, 'erro'); } };
  const summary = (r) => {
    const isToday = data.date === data.today, todo = r.checklist.filter((c) => !c.done), done = r.checklist.filter((c) => c.done), next = todo[0];
    const week = data.semana.reduce((n, d) => ({ f: n.f + d.feitos, t: n.t + d.total }), { f: 0, t: 0 });
    return [
      isToday && !data.config.ritmo ? inviteRhythm() : null,
      next ? h('section.card.ri-now', { 'aria-live': 'polite' },
        h('div.ri-nh', h('b', !isToday ? 'Ficou aberto' : next.hora > data.time ? 'Próximo passo' : 'Agora'), next.hora ? h('span', next.hora) : null, next.bloco && next.bloco !== next.text ? h('span', next.bloco) : null),
        h('p.ri-nt', next.text),
        next.client_name && r.clientes?.[next.client_id] ? h('button.link-btn', { type: 'button', onclick: () => toClient(next.client_id) }, `Ver o plano de ${next.client_name}`) : null,
        h('div.ri-na', h('button.btn.btn-primary', { type: 'button', onclick: (e) => busy(e.currentTarget, () => step(next, { done: true })) }, icon('check', 18), 'Feito'),
          todo.length > 1 && isToday ? h('button.btn.btn-light', { type: 'button', onclick: (e) => busy(e.currentTarget, () => step(next, { depois: true })) }, 'Deixar para depois') : null))
        : r.checklist.length ? h('section.card.ri-now.ri-all', h('span.radar-ic', { 'aria-hidden': 'true' }, icon('check', 22)), h('p.ri-nt', isToday ? 'Dia concluído. Pode descansar.' : 'Tudo foi concluído neste dia.')) : null,
      r.checklist.length > 1 || done.length ? h('section.card.ri-check',
        h('h2', next ? 'Depois disso' : 'O que foi feito', h('span.small.muted', `${done.length} de ${r.checklist.length} feitos`)),
        h('div.dia-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(r.checklist.length), 'aria-valuenow': String(done.length), 'aria-label': 'Passos feitos' }, h('i', { style: { width: `${Math.round((done.length / r.checklist.length) * 100)}%` } })),
        todo.slice(1).map(checkRow), done.map(checkRow),
        h('div.ri-wk', data.config.ritmo ? h('button.link-btn', { type: 'button', onclick: () => rhythmEditor(data.config.ritmo, reload) }, 'Ajustar minha rotina') : null, week.t && data.semana.length > 1 ? h('small', `Últimos 7 dias: ${week.f} de ${week.t} passos feitos`) : null)) : null,
      r.prioridades?.length ? h('section', h('h2.section-title', 'Não pode passar de hoje'), h('ol.ri-prios', r.prioridades.slice(0, 3).map((p, i) => h(`li.card.p-${p.prioridade}`, h('span.ri-num', String(i + 1)), h('div', h('b', p.titulo), h('p', p.motivo),
        h('div.ri-tags', p.client_id ? h('button.ri-tag.ri-tagb', { type: 'button', onclick: () => toClient(p.client_id) }, nameOf(p.client_id)) : null, p.natureza !== 'sugestao' ? tag('', NATURE[p.natureza]) : null)))))) : null,
      h('details.card.ri-full', { open: open.has('full'), ontoggle: (e) => { if (e.target.classList.contains('ri-full')) e.target.open ? open.add('full') : open.delete('full'); } }, h('summary', h('span', h('b', 'Ler o relatório completo'), h('small', 'Resumo, foco da direção, números, tendências e limitações')), icon('down', 18)), h('div.ri-fullin', fullReport(r))),
    ];
  };
  const inviteRhythm = () => h('section.card.ri-invite', h('div', h('h2', 'Vamos montar sua rotina?'), h('p', 'São 4 perguntas. Depois disso, o Radar organiza cada dia nos seus horários e você só segue um passo por vez.')),
    h('button.btn.btn-primary', { type: 'button', onclick: () => rhythmQuiz(null, reload) }, 'Montar minha rotina'));

  const fullReport = (r) => {
    const m = data.agora || r.numeros || {};
    const kpi = (n, label, to, hot) => h(`a.ri-kpi${hot && n ? '.hot' : ''}`, { href: href(to) }, h('b', String(n ?? 0)), h('span', label));
    const ceo = [['foco', 'Foco'], ['decisao', 'Decisão que só você toma'], ['risco', 'Risco (hipótese)'], ['nao_fazer', 'Pode esperar']].filter(([k]) => r.ceo?.[k]);
    const more = (r.prioridades || []).slice(3);
    return [
      h('section.ri-sum', h('h3', 'Resumo'), r.resumo ? h('p.ri-lead', r.resumo) : h('p.muted', 'O resumo da direção não ficou pronto. Use Atualizar para tentar de novo.'), r.mudou ? h('p', h('b', 'O que mudou desde a manhã: '), r.mudou) : null,
        ceo.length ? h('dl.ri-ceo', ceo.map(([k, label]) => h('div', h('dt', label), h('dd', r.ceo[k])))) : null),
      h('div.ri-kpis', kpi(m.hoje, 'tarefas hoje', 'agenda'), kpi(m.atrasadas, 'atrasadas', 'pendencias', true), kpi(m.posts_hoje, 'posts hoje', 'calendario'), kpi(m.aguardando, 'com o cliente', 'pendencias')),
      more.length ? h('section', h('h3', 'Outras prioridades'), h('ul.ri-plain', more.map((p) => h('li', h('b', p.titulo), p.motivo ? ` ${p.motivo}` : '')))) : null,
      r.tendencias?.length ? h('section', h('h3', 'Tendências e formatos'), h('div.radar-list', r.tendencias.map((t) => h('article.radar-item', h('div.ri-tags', tag(t.natureza === 'fato' ? '.ok' : '.warn', t.natureza === 'fato' ? 'Com fonte' : 'Hipótese, sem fonte')), h('h4', t.titulo), h('p', t.descricao), t.como_usar ? h('p.radar-why', h('b', 'Como usar: '), t.como_usar) : null, t.url && safe(t.url) ? h('a.small', { href: t.url, target: '_blank', rel: 'noopener noreferrer' }, 'Ver a fonte ↗') : null)))) : null,
      r.limitacoes?.length ? h('section.ri-lim', h('h3', 'Limitações e informações não confirmadas'), h('ul', r.limitacoes.map((x) => h('li', x)))) : null,
      h('div.ri-end', h('p.small.muted', `Feito com ${r.ia}${r.pesquisa ? ', com pesquisa na internet' : ', sem pesquisa aberta na internet'}${r.usd ? ` · custo estimado ${usd(r.usd)}` : ''}.`), rate(r)),
    ];
  };
  const checkRow = (c) => {
    const btn = h(`button.ag-check${c.done ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(c.done), 'aria-label': `${c.done ? 'Desmarcar' : 'Marcar como feito'}: ${c.text}`, onclick: () => { btn.disabled = true; step(c, { done: !c.done }).finally(() => { btn.disabled = false; }); } }, icon('check', 16));
    return h(`div.ri-ck${c.done ? '.done' : ''}`, btn, h('span', c.hora ? h('b', c.hora) : null, c.hora ? ' ' : null, c.text, c.client_name || (c.bloco && c.bloco !== c.text) ? h('small', [c.bloco !== c.text ? c.bloco : '', c.client_name].filter(Boolean).join(' · ')) : null));
  };
  const rate = (r) => {
    const give = (value, label) => h(`button.btn.btn-light.btn-sm${r.feedback === value ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(r.feedback === value), onclick: async () => { try { await api('/inteligencia/feedback', { method: 'POST', body: { report_id: r.id, value } }); r.feedback = value; toast('Obrigado, anotado.'); draw(); } catch (x) { toast(x.message, 'erro'); } } }, label);
    return h('div.ri-rate', h('span.small', 'Este relatório ajudou?'), give('util', 'Sim'), give('nao', 'Não'));
  };

  // ---------- Clientes ----------
  const clientsTab = (r) => {
    const ids = [...new Set([...Object.keys(r.clientes || {}), ...r.sugestoes.map((s) => s.client_id)])].filter(Boolean).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    if (client && !ids.includes(client)) client = '';
    const mine = r.sugestoes.filter((s) => !client || s.client_id === client);
    const kinds = Object.entries(data.kinds).filter(([k]) => mine.some((s) => s.kind === k));
    if (kind && !kinds.some(([k]) => k === kind)) kind = '';
    if (!ids.length) return h('section.card.ri-blank', h('p', 'Nenhum cliente ativo entrou neste relatório.'), h('a.btn.btn-light', { href: href('clientes') }, 'Ver clientes'));
    return [
      h('div.ri-filters', ids.length > 1 ? chips('Filtrar por cliente', [['', 'Todos'], ...ids.map((id) => [id, nameOf(id)])], client, (v) => { client = v; draw(); }) : null,
        kinds.length > 1 ? chips('Filtrar por tipo', [['', 'Tudo'], ...kinds], kind, (v) => { kind = v; draw(); }) : null),
      ids.filter((id) => !client || id === client).map((id) => {
        const p = r.clientes?.[id] || {}, list = r.sugestoes.filter((s) => s.client_id === id && (!kind || s.kind === kind));
        if (kind && !list.length) return null;
        const live = list.filter((s) => s.status !== 'descartada'), off = list.filter((s) => s.status === 'descartada');
        return h('section.ri-client',
          h('div.ri-ch', h('h2', nameOf(id)), h('a.link-btn', { href: href(`clientes/${id}/memoria`) }, icon('memoria', 16), 'Memória')),
          p.falhou ? h('p.cl-alert', icon('alert', 18), h('span', `O plano não ficou pronto: ${p.falhou} Use Atualizar para tentar de novo.`)) : null,
          p.foco && !kind ? h('p.ri-focus', p.foco) : null, p.diagnostico && !kind ? h('p.muted', p.diagnostico) : null,
          !kind && (p.pendencias?.length || p.a_confirmar?.length) ? h('div.ri-pend', [['pendencias', 'Pendências'], ['a_confirmar', 'Confirmar com o cliente']].filter(([k]) => p[k]?.length).map(([k, label]) => h('div', h('b', label), h('ul', p[k].map((x) => h('li', x)))))) : null,
          live.length ? h('div.ri-sugs', live.map((s) => sugCard(s, open, draw))) : !p.falhou ? h('p.small.muted', 'Nenhuma sugestão nova nesta edição.') : null,
          off.length ? h('details.ri-off', h('summary', `${plural(off.length, 'descartada', 'descartadas')}`), h('div.ri-sugs', off.map((s) => sugCard(s, open, draw)))) : null);
      }),
    ];
  };

  // ---------- Notícias ----------
  const newsTab = (r) => {
    const all = r.noticias, cats = Object.entries(data.categorias).filter(([k]) => all.some((n) => n.category === k));
    if (cat && !cats.some(([k]) => k === cat)) cat = '';
    return [
      r.sem_novidade ? h('p.ri-none', icon('alert', 18), h('span', r.sem_novidade)) : null,
      cats.length > 1 ? h('div.ri-filters', chips('Filtrar por categoria', [['', `Todas · ${all.length}`], ...cats], cat, (v) => { cat = v; draw(); })) : null,
      all.length ? h('div.radar-list', all.filter((n) => !cat || n.category === cat).map((n) => h('article.radar-item',
        h('div.radar-meta', h('span.radar-cat', data.categorias[n.category] || 'Mercado'), n.oficial ? h('span.radar-new', 'Fonte oficial') : null, h('span', n.source),
          h('span', n.published_at ? fmtDay(n.published_at.slice(0, 10), { full: true }) : 'data não informada pela fonte')),
        h('h3', safe(n.url) ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.title, h('span.radar-ext', { 'aria-hidden': 'true' }, ' ↗')) : n.title),
        h('p', n.summary), n.why ? h('p.radar-why', h('b', 'Por que importa: '), n.why) : null))) : h('section.card.ri-blank', h('p', 'Nenhuma notícia nova com fonte conferida nesta edição.')),
      all.some((n) => n.conferida === 'pesquisa') ? h('p.small.muted', 'As datas vêm do que a pesquisa leu em cada página. Confira no link antes de publicar algo sobre a notícia.') : null,
    ];
  };

  // ---------- Histórico ----------
  const history = async () => {
    const list = h('div'), ideas = h('div');
    const loadIdeas = async () => {
      const { sugestoes } = await api(`/inteligencia/ideias?${new URLSearchParams({ status: idea, cliente: client })}`);
      const again = () => loadIdeas().catch((x) => toast(x.message, 'erro'));
      const pick = select('cliente', [{ value: '', label: 'Todos os clientes' }, ...state.boot.clients.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))], client, { 'aria-label': 'Cliente' });
      pick.addEventListener('change', () => { client = pick.value; again(); });
      clear(ideas, h('h2.section-title', 'Ideias'), h('div.ri-filters.ri-row', chips('Situação', [['salva', 'Salvas'], ['aprovada', 'Aprovadas'], ['concluida', 'Concluídas'], ['descartada', 'Descartadas']], idea, (v) => { idea = v; again(); }), pick),
        sugestoes.length ? h('div.ri-sugs', sugestoes.map((s) => sugCard(s, open, again, { where: true }))) : h('p.small.muted', 'Nada por aqui ainda.'));
    };
    clear(box, list, ideas);
    try {
      const d = await api('/inteligencia/historico');
      if (tab !== 'historico') return;
      const LABEL = { gerando: 'Preparando', pronto: '', parcial: 'Incompleto', erro: 'Não saiu', limite: 'Limite do mês' };
      clear(list, h('h2.section-title', 'Relatórios'),
        d.reports.length ? h('div.card.rowlist.ri-hist', d.reports.map((x) => h('div', h('button.ri-hbtn', { type: 'button', onclick: () => { date = x.date === data.today ? '' : x.date; edition = x.edition; tab = 'hoje'; reload(); window.scrollTo(0, 0); } },
          h('b', `${fmtDay(x.date, { full: true })} · ${EDITION[x.edition]}`), h('small', x.resumo || x.error || '')), h('span.small.muted', [LABEL[x.status], x.sugestoes ? plural(x.sugestoes, 'sugestão', 'sugestões') : '', x.usd ? usd(x.usd) : ''].filter(Boolean).join(' · '))))) : h('p.small.muted', 'O primeiro relatório aparece aqui.'),
        d.consumo.length ? h('details.card.ri-lim', h('summary', icon('dinheiro', 18), 'Consumo da API por mês'), h('table.ri-table', h('thead', h('tr', ['Mês', 'Gerações', 'Pesquisas', 'Tokens', 'Estimado'].map((t) => h('th', t)))), h('tbody', d.consumo.map((m) => h('tr', h('td', `${m.month.slice(5)}/${m.month.slice(0, 4)}`), h('td', String(m.runs)), h('td', String(m.searches)), h('td', Number(m.tokens).toLocaleString('pt-BR')), h('td', usd(m.usd))))))) : null);
      await loadIdeas();
    } catch (x) { toast(x.message, 'erro'); }
  };

  await load();
  clear(main, top, box);
  const back = () => { if (!document.hidden && !gone) reload(); };
  document.addEventListener('visibilitychange', back);
  return () => { gone = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
}

// ---------- Uma sugestão ----------
function sugCard(s, open, redraw, { where = false } = {}) {
  const url = `/inteligencia/sugestoes/${s.id}`;
  const link = (k) => (s.links || []).find((l) => l.kind === k);
  const change = async (path, method, body, msg) => { const r = await api(url + path, { method, body }); Object.assign(s, r.sugestao, { client_name: r.sugestao.client_name || s.client_name }); if (msg) toast(msg); redraw(); };
  const set = (status, msg) => (e) => busy(e.currentTarget, () => change('', 'PATCH', { status }, msg).catch((x) => toast(x.message, 'erro')));
  const piece = PIECES.includes(s.kind), task = link('tarefa'), post = link('calendario'), sent = (s.links || []).filter((l) => l.kind.startsWith('colaborador:'));
  const KIND = { stories: 'Stories', reel: 'Reel', post: 'Post', carrossel: 'Carrossel', campanha: 'Campanha', tarefa: 'Tarefa', oportunidade: 'Oportunidade' };
  const part = (label, text) => (text ? h('div.ri-part', h('b', label), h('p', text)) : null);
  const btn = (cls, ic, label, onclick) => h(`button.btn.btn-sm${cls}`, { type: 'button', onclick }, ic ? icon(ic, 16) : null, label);
  const body = () => h('div.ri-in',
    s.alertas?.length ? h('p.cl-alert', icon('alert', 18), h('span', `Usou palavra proibida para este cliente: ${s.alertas.join(', ')}. Edite antes de usar.`)) : null,
    s.reason ? part('Motivo do descarte', s.reason) : null,
    part('Objetivo', s.objetivo), part('Por que agora', s.por_que), part('Público', s.publico), part(s.kind === 'tarefa' ? 'Como fazer' : 'O que é', s.notas), part('De onde vem', s.base), part('Gancho', s.gancho),
    s.cenas?.length ? h('div.ri-part', h('b', { stories: 'Telas', carrossel: 'Telas', post: 'Arte', reel: 'Roteiro' }[s.kind]), h('ol.ri-scenes', s.cenas.map((c) => h('li', c.mostra ? h('span', c.mostra) : null, c.texto ? h('q', c.texto.replace(/^[“"'‘]+|[”"'’]+$/g, '')) : null)))) : null,
    part(s.kind === 'campanha' ? 'Texto do anúncio' : 'Legenda', s.legenda), part('Chamada para ação', s.cta), part(s.kind === 'campanha' ? 'Criativo' : 'Direção criativa', s.direcao), part('Hipótese do teste', s.hipotese), part('Como medir', s.medir),
    s.fonte && safe(s.fonte) ? h('p.small', h('a', { href: s.fonte, target: '_blank', rel: 'noopener noreferrer' }, 'Notícia que deu origem ↗')) : null,
    s.data ? h('p.small.muted', `Data sugerida: ${fmtDay(s.data, { full: true })}${s.hora ? ` às ${s.hora}` : ''}`) : null,
    task || post || sent.length ? h('div.ri-made', task ? h('a', { href: href('agenda') }, icon('check', 16), task.feita ? 'Tarefa concluída' : 'Tarefa criada na agenda') : null, post ? h('a', { href: href(`conteudo/${post.id}`) }, icon('calendario', 16), 'Abrir o post no calendário') : null,
      sent.map((l) => { const slug = l.kind.split(':')[1]; return h('a', { href: href(`colaboradores/${slug}?cliente=${s.client_id || ''}`) }, icon('usuarios', 16), `Com ${agentName(slug)}`); })) : null,
    h('div.ri-acts',
      !task && s.status !== 'concluida' ? btn('.btn-primary', 'plus', 'Criar tarefa', () => taskModal(s, change)) : null,
      piece && !post ? btn('.btn-light', 'calendario', 'Adicionar ao calendário', () => calendarModal(s, change)) : null,
      btn('.btn-light', 'usuarios', 'Enviar para colaborador', () => agentModal(s, change)),
      s.roteiro ? btn('.btn-light', 'copy', 'Copiar roteiro', () => copyText(s.roteiro, 'Roteiro copiado.')) : null,
      s.legenda ? btn('.btn-light', 'copy', s.kind === 'campanha' ? 'Copiar texto' : 'Copiar legenda', () => copyText(s.legenda, 'Copiado.')) : null),
    h('div.ri-acts.ri-dec',
      s.status !== 'aprovada' && s.status !== 'concluida' ? btn('.btn-light', 'check', 'Aprovar', set('aprovada', 'Aprovada. O Radar aprende com isso.')) : null,
      s.status !== 'concluida' ? btn('.btn-light', '', 'Marcar como concluído', set('concluida', task ? 'Concluída, e a tarefa também.' : 'Concluída.')) : null,
      s.status === 'nova' ? btn('.btn-light', '', 'Salvar ideia', set('salva', 'Salva em Histórico, Ideias.')) : null,
      btn('.btn-light', 'lapis', 'Editar', () => editModal(s, change)),
      s.status !== 'descartada' ? btn('.btn-light.ri-no', '', 'Descartar', () => dropModal(s, change)) : btn('.btn-light', '', 'Voltar para decidir', set('nova', 'Voltou para a lista.'))));
  const el = h(`details.card.ri-sug.s-${s.status}`, { open: open.has(s.id) },
    h('summary', h('span.ri-kind', KIND[s.kind]), h('span.ri-st', h('b', s.title), h('span.ri-tags',
      where ? tag('', [s.client_name, s.date ? fmtDay(s.date, { full: true }) : ''].filter(Boolean).join(' · ')) : null, s.priority === 'alta' ? tag('.p-alta', PRIO.alta) : null, s.nature !== 'sugestao' ? tag('', NATURE[s.nature]) : null, s.status !== 'nova' ? tag(`.st-${s.status}`, S_STATUS[s.status]) : null, s.alertas?.length ? tag('.p-alta', 'Palavra proibida') : null, !s.gancho && agentName(s.agent) ? h('small', agentName(s.agent)) : null),
      s.gancho ? h('span.ri-hook', `“${s.gancho.replace(/^[“"'‘]+|[”"'’]+$/g, '')}”`) : null), icon('down', 18)));
  let filled = false;
  const fill = () => { if (!filled) { filled = true; el.append(body()); } };
  if (open.has(s.id)) fill();
  el.addEventListener('toggle', () => { if (el.open) { open.add(s.id); fill(); } else open.delete(s.id); });
  return el;
}

// Janela com formulário: mostra o erro dentro dela e só fecha quando o servidor confirmou.
function formModal(title, fields, ok, send, opts) {
  modal(title, (close) => {
    opts?.onReady?.(close);
    const err = h('div.form-error', { hidden: true, role: 'alert' });
    const form = h('form', err, fields, h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, ok)));
    form.addEventListener('submit', (e) => { e.preventDefault(); busy(form.querySelector('[type=submit]'), async () => { try { await send(); close(); } catch (x) { err.hidden = false; err.textContent = x.message; err.scrollIntoView({ block: 'nearest' }); } }); });
    return form;
  }, opts);
}
const soon = (d) => (d && d >= todaySP() ? d : todaySP());

function taskModal(s, change) {
  const title = h('input', { type: 'text', maxLength: 180, required: true, value: s.kind === 'tarefa' ? s.title : `${PIECES.includes(s.kind) ? 'Produzir: ' : ''}${s.title}`.slice(0, 180) });
  const who = select('quem', [{ value: '', label: 'Sem responsável' }, ...state.boot.team.map((u) => ({ value: u.id, label: u.name }))], s.responsavel_id || state.user.id);
  const day = h('input', { type: 'date', required: true, value: soon(s.data) }), hour = h('input', { type: 'time', value: s.kind === 'tarefa' ? s.hora || '' : '' });
  const prio = select('prio', Object.entries(PRIO).map(([value, label]) => ({ value, label })), s.priority);
  formModal('Criar tarefa', [h('p.small.muted', s.client_name ? `Cliente: ${s.client_name}. Fica só para a equipe, o cliente não vê.` : 'Tarefa da agência.'), field('Tarefa', title), h('div.grid-2', field('Prazo', day), field('Hora (se tiver)', hour)), h('div.grid-2', field('Responsável', who), field('Prioridade', prio))], 'Criar tarefa',
    () => change('/tarefa', 'POST', { title: title.value, due_date: day.value, due_time: hour.value, assignee_id: who.value, priority: prio.value }, 'Tarefa criada na agenda.'));
}
function calendarModal(s, change) {
  // Horário que já passou hoje não serve de sugestão: vai para o mesmo horário de amanhã.
  const time = s.hora || '18:00', date = soon(s.data), late = new Date(`${date}T${time}`) <= new Date(), next = new Date(Date.now() + 864e5);
  const day = h('input', { type: 'date', required: true, value: late ? `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}` : date }), hour = h('input', { type: 'time', required: true, value: time });
  formModal('Adicionar ao calendário', [h('p.small.muted', `Vira um post de ${s.client_name} na etapa Ideia, com roteiro e legenda. Nada é publicado no Instagram. O cliente vê o título e a data na agenda dele, como “Em produção”.`), h('div.grid-2', field('Data', day), field('Hora', hour))], 'Adicionar',
    () => change('/calendario', 'POST', { date: day.value, time: hour.value }, 'Post adicionado ao calendário.'));
}
function agentModal(s, change) {
  const got = new Set((s.links || []).filter((l) => l.kind.startsWith('colaborador:')).map((l) => l.kind.split(':')[1]));
  const best = { reel: 'videomaker', stories: 'social', carrossel: 'designer', post: 'designer', campanha: 'trafego', oportunidade: 'estrategista', tarefa: 'atendimento' }[s.kind];
  const list = AGENTS.filter(([k]) => !got.has(k));
  const who = select('colaborador', list.map(([value, label]) => ({ value, label })), list.some(([k]) => k === best) ? best : list[0]?.[0]);
  const text = h('textarea', { rows: 3, maxLength: 1500, placeholder: 'Ex.: transforme em um roteiro de 30 segundos' });
  formModal('Enviar para colaborador', [h('p.small.muted', 'O colaborador de IA desenvolve esta sugestão e a entrega fica na sala dele esperando sua aprovação. Leva até um minuto.'), field('Colaborador', who), field('O que ele deve fazer (se quiser)', text)], 'Enviar',
    () => change('/colaborador', 'POST', { agent: who.value, text: text.value }, 'Entrega pronta na sala do colaborador.'));
}
function dropModal(s, change) {
  const why = h('textarea', { rows: 3, maxLength: 400, placeholder: 'Ex.: não combina com o público dele' }), keep = h('input', { type: 'checkbox' });
  formModal('Descartar sugestão', [field('Por quê? (ajuda o Radar a acertar)', why), s.client_id ? h('label.check', keep, `Guardar o motivo na memória de ${s.client_name}`) : null], 'Descartar',
    () => change('', 'PATCH', { status: 'descartada', reason: why.value, lembrar: keep.checked }, 'Descartada.'));
}
function editModal(s, change) {
  const area = (v, rows = 3) => h('textarea', { rows, value: v || '' });
  const title = h('input', { type: 'text', maxLength: 180, required: true, value: s.title }), prio = select('prio', Object.entries(PRIO).map(([value, label]) => ({ value, label })), s.priority);
  const F = (PIECES.includes(s.kind) ? [['gancho', 'Gancho', 2], ['legenda', 'Legenda', 6], ['cta', 'Chamada para ação', 2], ['direcao', 'Direção criativa', 3]] : s.kind === 'campanha' ? [['objetivo', 'Objetivo', 2], ['publico', 'Público', 2], ['legenda', 'Texto do anúncio', 5], ['direcao', 'Criativo', 3], ['hipotese', 'Hipótese do teste', 2], ['medir', 'Como medir', 2]] : [['notas', s.kind === 'tarefa' ? 'Como fazer' : 'Descrição', 5]]).map(([k, label, rows]) => ({ k, label, el: area(s[k], rows) }));
  const scenes = (s.cenas || []).map((c) => ({ mostra: area(c.mostra, 2), texto: area(c.texto, 2) }));
  formModal('Editar sugestão', [field('Título', title), field('Prioridade', prio), F.slice(0, 1).map((f) => field(f.label, f.el)), scenes.map((c, i) => h('fieldset.ri-scene', h('legend', `Cena ${i + 1}`), field('O que aparece', c.mostra), field('Fala ou texto', c.texto))), F.slice(1).map((f) => field(f.label, f.el))], 'Salvar',
    () => change('', 'PATCH', { title: title.value, priority: prio.value, data: { ...Object.fromEntries(F.map((f) => [f.k, f.el.value])), ...(scenes.length ? { cenas: scenes.map((c) => ({ mostra: c.mostra.value, texto: c.texto.value })) } : {}) } }, 'Sugestão atualizada.'), { wide: true, sticky: true });
}

// ---------- Minha rotina ----------
const DAYS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']];
function dayPicker(value, label) {
  const on = new Set(value);
  const el = h('div.ri-days', { role: 'group', 'aria-label': label }, DAYS.map(([d, name]) => h(`button${on.has(d) ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(on.has(d)), onclick: (e) => { on.has(d) ? on.delete(d) : on.add(d); e.currentTarget.classList.toggle('on', on.has(d)); e.currentTarget.setAttribute('aria-pressed', String(on.has(d))); } }, name)));
  return { el, get: () => [...on].sort() };
}
function rhythmQuiz(old, done) {
  const start = h('input', { type: 'time', required: true, value: old?.inicio || '09:00' }), end = h('input', { type: 'time', required: true, value: old?.fim || '18:00' });
  const work = dayPicker(old?.dias || [1, 2, 3, 4, 5], 'Dias de trabalho'), rec = dayPicker(old?.gravar || [], 'Dias de gravação');
  formModal('Montar minha rotina', [h('div.grid-2', field('1. Que horas você começa?', start), field('2. Que horas você para?', end)), h('div.field', h('label', '3. Em quais dias você trabalha?'), work.el), h('div.field', h('label', '4. Em quais dias costuma gravar ou editar vídeo?'), rec.el, h('small.hint', 'Se não tem dia certo, deixe em branco.'))], 'Ver minha rotina', async () => {
    const plan = { inicio: start.value, fim: end.value, dias: work.get(), gravar: rec.get() };
    if (!plan.dias.length) throw new Error('Marque pelo menos um dia de trabalho.');
    const blocos = montarRitmo(plan);
    if (!blocos.length) throw new Error('Deixe pelo menos duas horas entre começar e parar.');
    setTimeout(() => rhythmReady({ ...plan, blocos }, done), 0);
  });
}
const daysText = (d) => ({ '0123456': 'todos os dias', 12345: 'segunda a sexta', 123456: 'segunda a sábado' }[[...d].sort().join('')] || DAYS.filter(([n]) => d.includes(n)).map(([, t]) => t.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' e $1'));
// A semana pronta, só para ler: usar assim ou mudar algo.
function rhythmReady(plan, done) {
  const same = plan.dias.join();
  let shut;
  formModal('Sua rotina ficou assim', [h('p.small.muted', `Dias: ${daysText(plan.dias)}. Todo dia o Radar troca cada linha pela tarefa certa daquele horário.`),
    h('div.ri-ready', plan.blocos.map((b) => h('div.ri-rt', h('b', b.hora), h('span', b.nome, b.dias.join() !== same ? h('small', `só ${daysText(b.dias)}`) : null)))),
    h('button.link-btn', { type: 'button', onclick: () => { shut(); rhythmEditor(plan, done); } }, 'Mudar algo')],
  'Usar esta rotina', async () => { await api('/inteligencia/rotina', { method: 'PUT', body: plan }); toast('Rotina pronta. Ela já vale para hoje.'); done?.(); }, { onReady: (close) => { shut = close; } });
}
function rhythmEditor(plan, done) {
  const rows = h('div.ri-rows'), list = [];
  const add = (b) => {
    const hour = h('input', { type: 'time', required: true, value: b.hora, 'aria-label': 'Hora' }), name = h('input', { type: 'text', required: true, maxLength: 80, value: b.nome, 'aria-label': 'O que fazer', placeholder: 'Ex.: Responder clientes' }), days = dayPicker(b.dias, 'Dias');
    const item = { get: () => ({ hora: hour.value, nome: name.value, dias: days.get() }) };
    const el = h('div.ri-row2', hour, name, h('button.icon-btn', { type: 'button', 'aria-label': 'Tirar da rotina', onclick: () => { list.splice(list.indexOf(item), 1); el.remove(); } }, icon('trash', 18)), days.el);
    list.push(item); rows.append(el);
    return name;
  };
  plan.blocos.forEach(add);
  let shut;
  formModal('Minha rotina', [h('p.small.muted', 'Mude a hora, o nome ou os dias se quiser. Todo dia o Radar troca cada linha pela tarefa certa daquele horário.'), rows,
    h('div.ri-acts', h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => add({ hora: '', nome: '', dias: plan.dias?.length ? plan.dias : [1, 2, 3, 4, 5] }).focus() }, icon('plus', 16), 'Adicionar horário'), h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => { shut(); rhythmQuiz(plan, done); } }, 'Refazer pelas perguntas'))],
  'Salvar', async () => { await api('/inteligencia/rotina', { method: 'PUT', body: { ...plan, blocos: list.map((x) => x.get()) } }); toast('Rotina salva. Ela já vale para hoje.'); done?.(); }, { wide: true, sticky: true, onReady: (close) => { shut = close; } });
}

// ---------- Configurações ----------
async function configModal(done) {
  let c;
  try { c = await api('/inteligencia/config'); } catch (x) { toast(x.message, 'erro'); return; }
  const active = h('input', { type: 'checkbox', checked: c.active }), weekend = h('input', { type: 'checkbox', checked: c.fim_de_semana });
  const am = h('input', { type: 'time', required: true, value: c.hora_manha }), pm = h('input', { type: 'time', required: true, value: c.hora_tarde });
  const model = select('model', c.modelos, c.model), limit = h('input', { type: 'number', min: 0, max: 1000, step: '1', required: true, value: String(c.limit_usd) });
  const runs = h('input', { type: 'number', min: 1, max: 20, required: true, value: String(c.max_runs) }), searches = h('input', { type: 'number', min: 2, max: 25, required: true, value: String(c.max_buscas) });
  const picks = c.clientes.map((x) => ({ ...x, el: h('input', { type: 'checkbox', checked: x.on }) }));
  const guess = h('p.small');
  const showGuess = () => clear(guess, `Estimativa: cerca de ${usd(c.estimativa[model.value])} por mês com ${plural(c.clientes.filter((x) => x.on).length, 'cliente', 'clientes')}`, c.media_real ? `. Pelo uso real dos últimos dias: ${usd(c.media_real)}` : ', antes do primeiro uso real', '.', c.estimativa[model.value] > Number(limit.value) ? h('b', ' O limite é menor que isso: o Radar para antes do fim do mês.') : null);
  model.addEventListener('change', showGuess); limit.addEventListener('input', showGuess); showGuess();
  const used = c.limit_usd ? Math.min(100, Math.round((c.consumo.usd / c.limit_usd) * 100)) : 100;
  formModal('Configurar o Radar', [
    h('label.check', active, 'Gerar sozinho todos os dias'), h('div.grid-2', field('Radar da manhã', am), field('Radar da tarde', pm)), h('label.check', weekend, 'Também no sábado e no domingo'),
    picks.length ? h('fieldset.dia-clients', h('legend', 'Clientes no Radar'), picks.map((p) => h('label.check', p.el, p.name)), h('p.small.muted', `Até ${c.max_clientes} por relatório. Cliente novo entra sozinho quando você cadastra. Inativo não entra.`)) : null,
    h('h3.ri-h3', 'Pesquisa na internet e gasto'),
    h(`p.ia-key${c.chave ? '.ok' : ''}`, icon(c.chave ? 'check' : 'alert', 18), h('span', c.chave ? 'A chave da OpenAI está cadastrada no servidor.' : h('span', 'Falta a chave da OpenAI no servidor (segredo ', h('b', 'OPENAI_API_KEY'), '). Até lá, o Radar usa a IA gratuita, sem custo e sem pesquisa aberta na internet.'))),
    h('div.ri-use', h('div', h('b', usd(c.consumo.usd)), h('span', ` de ${usd(c.limit_usd)} neste mês`)), h('div.dia-bar', h('i', { style: { width: `${used}%` } })), h('p.small.muted', `${plural(c.consumo.runs, 'geração', 'gerações')}, ${plural(c.consumo.searches, 'pesquisa', 'pesquisas')} e ${Number(c.consumo.tokens_in + c.consumo.tokens_out).toLocaleString('pt-BR')} tokens. Valor estimado: o oficial está na conta da OpenAI.`)),
    field('Modelo', model), h('div.grid-2', field('Limite do mês (US$)', limit, 'Ao chegar nele, nenhuma geração nova começa.'), field('Gerações por dia', runs, `Hoje: ${c.consumo.hoje}.`)), field('Pesquisas por relatório', searches), guess,
  ], 'Salvar', async () => {
    await api('/inteligencia/config', { method: 'PUT', body: { active: active.checked, hora_manha: am.value, hora_tarde: pm.value, fim_de_semana: weekend.checked, model: model.value, limit_usd: Number(limit.value), max_runs: Number(runs.value), max_buscas: Number(searches.value), fora: picks.filter((p) => !p.el.checked).map((p) => p.id) } });
    toast('Radar configurado.'); done?.();
  }, { wide: true });
}

// Painel do Início: o último relatório em poucas linhas, com aviso quando há um que ainda não foi visto.
export function intelPanel() {
  const box = h('section.card.dia-home.ri-home', { hidden: true });
  api('/inteligencia/inicio').then(({ report: r, fazendo, config: cfg, time, today, rotina, passo, passos, feitos }) => {
    const seen = r && remember('radar-visto') === `${r.id}:${r.revision}`;
    const to = r ? href(`radar?data=${r.date}&edicao=${r.edition}`) : href('radar');
    clear(box, h('div.dia-hh', h('h2', r && r.date === today ? 'Meu dia' : 'Radar de Inteligência', r && !seen ? h('span.ri-new', 'Novo') : null), h('a.btn.btn-light.btn-sm', { href: to }, 'Abrir')),
      r && r.date === today ? [
        passo ? h('p', h('b', passo.hora > time ? `Próximo passo, ${passo.hora}: ` : 'Agora: '), passo.text) : h('p', passos ? 'Todos os passos de hoje estão feitos.' : r.resumo),
        h('small', [passos ? `${feitos} de ${passos} passos feitos` : '', r.para_decidir ? plural(r.para_decidir, 'sugestão para decidir', 'sugestões para decidir') : '', rotina ? '' : 'monte sua rotina em 4 perguntas', fazendo ? 'preparando um relatório novo' : ''].filter(Boolean).join(' · '))]
        : r ? h('p.muted', fazendo ? 'O relatório de hoje está sendo preparado agora.' : 'O último relatório é de ontem.')
        : h('p.muted', fazendo ? 'O relatório está sendo preparado agora.' : cfg.active ? `O próximo relatório sai às ${hourOf(time < cfg.hora_manha || time >= cfg.hora_tarde ? cfg.hora_manha : cfg.hora_tarde)}. Você também pode gerar agora.` : 'A automação está pausada. Você pode gerar quando quiser.'));
    box.hidden = false;
  }).catch(() => {});
  return box;
}
