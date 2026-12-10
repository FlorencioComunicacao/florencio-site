// Estratégia: análise semanal do Instagram feita pela IA (parecer de agência com prós, contras, metas e ideias).
import { api } from '../api.js';
import { h, clear, icon, busy, toast, copyText, fmtStamp, FORMAT, PILLAR } from '../ui.js';

const ddmm = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;
const fmt = (n) => (n === null || n === undefined ? '—' : n >= 10000 ? (n / 1000).toFixed(1).replace('.', ',') + ' mil' : n.toLocaleString('pt-BR'));
const pct = (v) => (v === null || v === undefined ? '—' : v.toLocaleString('pt-BR') + '%');

function box(cls, title, items) {
  if (!items || !items.length) return null;
  return h(`div.ai-box.${cls}`, h('h4', title), h('ul', items.map((x) => h('li', x))));
}

function asText(a) {
  const r = a.report;
  const L = [`Análise semanal do Instagram · ${ddmm(a.period_from)} a ${ddmm(a.period_to)} · nota ${r.nota}/10`, '', r.resumo, ''];
  const sec = (t, list) => { if (list && list.length) { L.push(t); L.push(...list.map((x) => '- ' + x)); L.push(''); } };
  if (r.posicionamento) { L.push('Posicionamento:', r.posicionamento, ''); }
  sec('Pontos fortes:', r.pontos_fortes); sec('Pontos fracos:', r.pontos_fracos); sec('Oportunidades:', r.oportunidades); sec('Riscos:', r.riscos);
  sec('Recomendações:', r.recomendacoes); sec('Metas da semana:', r.metas);
  if (r.ideias?.length) { L.push('Ideias de posts:'); r.ideias.forEach((i, n) => L.push(`${n + 1}. ${i.titulo} (${FORMAT[i.formato] || i.formato}) — ${i.gancho}`)); }
  return L.join('\n');
}

function analysisView(clientId, a, reload) {
  const r = a.report;
  const w = a.metrics?.semana?.totais || {};
  const wp = a.metrics?.semana?.periodo_anterior || {};
  const chip = (label, v, prev, isPct) => h('span.badge', `${label}: ${isPct ? pct(v) : fmt(v)}${prev !== undefined && prev !== null && v !== null && v !== undefined && prev !== v ? (v > prev ? ' ▲' : ' ▼') : ''}`);
  return h('div',
    h('div.ai-head',
      h('div',
        h('div.ai-score', h('b', String(r.nota).replace('.', ',')), h('div', h('span.small.muted', 'nota do perfil na semana'), h('div.small', `${ddmm(a.period_from)} a ${ddmm(a.period_to)} · ${a.created_by ? 'gerada manualmente' : 'gerada automaticamente'} em ${fmtStamp(a.created_at)}`))),
        h('div.ac-chips', { style: { marginTop: '.6rem' } },
          chip('Alcance', w.profile_reach, wp.profile_reach), chip('Views dos posts', w.views, wp.views), chip('Posts', w.posts, wp.posts),
          chip('Engajamento', w.engagement, wp.engagement, true), chip('Novos seguidores', w.new_followers, wp.new_followers), chip('Visitas ao perfil', w.profile_views, wp.profile_views))),
      h('button.btn.btn-light.btn-sm', { type: 'button', onclick: async () => { await copyText(asText(a)); toast('Análise copiada.'); } }, icon('copy', 16), 'Copiar análise')),
    h('div.card', { style: { marginTop: '.9rem' } }, h('h3', 'Resumo da semana'), h('p.ai-text', r.resumo),
      r.posicionamento ? [h('h3', { style: { marginTop: '1rem' } }, 'Posicionamento do perfil'), h('p.ai-text', r.posicionamento)] : null),
    h('div.ai-grid',
      box('pro', '✅ Pontos fortes (prós)', r.pontos_fortes),
      box('con', '⚠️ Pontos fracos (contras)', r.pontos_fracos),
      box('opp', '💡 Oportunidades', r.oportunidades),
      box('con', '🚩 Riscos', r.riscos)),
    h('div.ai-grid',
      r.o_que_funcionou ? h('div.ai-box.pro', h('h4', 'O que funcionou'), h('p.ai-text', r.o_que_funcionou)) : null,
      r.o_que_nao_funcionou ? h('div.ai-box.con', h('h4', 'O que não funcionou'), h('p.ai-text', r.o_que_nao_funcionou)) : null,
      r.melhor_formato || r.melhor_dia_horario ? h('div.ai-box.goal', h('h4', 'Onde apostar'), h('ul', r.melhor_formato ? h('li', h('b', 'Formato: '), r.melhor_formato) : null, r.melhor_dia_horario ? h('li', h('b', 'Dia e horário: '), r.melhor_dia_horario) : null)) : null),
    h('div.ai-grid',
      box('goal', '🎯 Recomendações para a próxima semana', r.recomendacoes),
      box('goal', '📈 Metas mensuráveis', r.metas)),
    r.ideias?.length ? h('div.card', { style: { marginTop: '.9rem' } },
      h('h3', `Ideias de posts para a semana (${r.ideias.length})`,
        a.drafts_created_at ? h('span.small.muted', 'já criadas na produção') : h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          try { const x = await api(`/clients/${clientId}/instagram/analyses/${a.id}/drafts`, { method: 'POST' }); toast(`${x.created} ideias criadas na produção (status Ideia).`); reload(a.id); } catch (er) { toast(er.message, 'erro'); }
        }) }, icon('plus', 16), 'Criar todas como ideias na produção')),
      h('div.ai-ideas', r.ideias.map((i) => h('div.ai-idea',
        h('div', h('span.badge', FORMAT[i.formato] || i.formato), i.pilar ? h('span.badge', { style: { marginLeft: '.3rem' } }, PILLAR[i.pilar] || i.pilar) : null),
        h('b', i.titulo),
        i.gancho ? h('p', h('b', 'Gancho: '), i.gancho) : null,
        i.roteiro ? h('details', h('summary.small', 'Roteiro e legenda'), h('p', i.roteiro), i.legenda ? h('p', { style: { marginTop: '.5rem' } }, h('b', 'Legenda: '), i.legenda) : null) : null,
        i.por_que ? h('p.small.muted', 'Por quê: ' + i.por_que) : null)))) : null);
}

export async function aiPanel(clientId) {
  const root = h('div.card', { style: { marginTop: '1rem' } });
  let selected = null;
  const load = async (pick) => {
    clear(root, h('p.muted', 'Carregando análise…'));
    let d;
    try { d = await api(`/clients/${clientId}/instagram/analyses`); } catch (x) { clear(root, h('p.muted', x.message)); return; }
    const head = h('div.ai-head',
      h('div', h('h3', { style: { margin: 0, justifyContent: 'flex-start', gap: '.45rem' } }, icon('chat', 18), 'Análise semanal da IA'),
        h('p.small.muted', { style: { margin: '.3rem 0 0' } }, 'Todo início de semana a IA lê os números reais do Instagram e escreve um parecer de agência: nota, posicionamento, prós e contras, metas e ideias de posts. Só a equipe vê.')),
      d.connected ? h('div', { style: { display: 'flex', gap: '.4rem', flexWrap: 'wrap' } },
        h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          toast('Gerando a análise… leva até 1 minuto.');
          try { const x = await api(`/clients/${clientId}/instagram/analyses`, { method: 'POST', body: {} }); toast('Análise pronta.'); load(x.id); } catch (er) { toast(er.message, 'erro'); }
        }) }, icon('refresh', 16), d.analyses.length ? 'Gerar nova análise agora' : 'Gerar a primeira análise')) : null);
    if (!d.connected) { clear(root, head, h('p.small.muted', { style: { marginTop: '.8rem' } }, 'Conecte o Instagram deste cliente na aba Resultados para a IA analisar o perfil.')); return; }
    if (!d.analyses.length) { clear(root, head, h('p.small.muted', { style: { marginTop: '.8rem' } }, 'Ainda não há análises. A primeira sai automaticamente na próxima segunda de manhã, ou clique em "Gerar a primeira análise".')); return; }
    selected = d.analyses.find((a) => a.id === pick) || d.analyses[0];
    clear(root, head,
      d.analyses.length > 1 ? h('div.ai-hist', { style: { margin: '.8rem 0' } }, h('span.small.muted', 'Semanas: '),
        d.analyses.map((a) => h(`button.btn.btn-sm${a.id === selected.id ? '.btn-primary' : '.btn-light'}`, { type: 'button', onclick: () => load(a.id) }, `${ddmm(a.period_from)}–${ddmm(a.period_to)} · ${String(a.report.nota).replace('.', ',')}`))) : h('div', { style: { height: '.8rem' } }),
      analysisView(clientId, selected, load));
  };
  await load();
  return root;
}
