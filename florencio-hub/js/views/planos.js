// Planos e programação: o plano (HTML) aberto dentro do Hub, para a equipe e para o cliente.
// As marcações e números do plano ficam salvos no Hub e valem para todos.
import { api, ApiError } from '../api.js';
import { h, clear, icon, href, field, formData, busy, modal, toast, fmtStamp, fmtSize, BASE } from '../ui.js';
import { isTeam, isAdmin } from '../state.js';
import { art } from '../agencia.js';

export async function uploadPlan(url, file, method = 'POST', extra = {}) {
  if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') throw new Error('Escolha o arquivo .html do plano.');
  let res;
  try {
    res = await fetch(`${BASE}/api${url}`, {
      method, credentials: 'same-origin',
      headers: { 'x-fh': '1', 'content-type': 'text/html', 'x-filename': encodeURIComponent(file.name), ...extra }, body: file,
    });
  } catch { throw new ApiError(0, null); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const savedLabel = (p) => p.state_updated_at
  ? `Acompanhamento atualizado ${fmtStamp(p.state_updated_at)}${p.state_updated_by ? ' por ' + p.state_updated_by : ''}`
  : 'Acompanhamento ainda não marcado';

// Cartão para a ficha do cliente (equipe).
export function plansCard(clientId) {
  const card = h('div.card');
  const admin = isAdmin();
  let showOld = false;
  const load = async () => {
    let plans = [];
    try { ({ plans } = await api(`/plans?client=${clientId}&todos=1`)); } catch (x) { clear(card, h('h3', 'Planos e programação'), h('p.small.muted', x.message)); return; }
    const old = plans.filter((p) => p.archived).length;
    if (!showOld) plans = plans.filter((p) => !p.archived);
    clear(card,
      h('h3', 'Planos e programação', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => newPlanModal(clientId, load) }, icon('upload', 16), 'Enviar plano') : null),
      plans.length ? h('div.rowlist', plans.map((p) => h('div',
        h('a.r-main', { href: href(`planos/${p.id}`) }, h('b', p.title),
          h('small', [p.period, p.visible_client ? 'visível para o cliente' : 'só para a equipe', p.archived ? 'arquivado' : null].filter(Boolean).join(' · '))),
        h('a.btn.btn-ghost.btn-sm', { href: href(`planos/${p.id}`) }, 'Abrir'))))
        : h('p.small.muted', 'Envie o HTML de um plano de ação ou cronograma. A equipe e o cliente abrem aqui no Hub, e as marcações ficam salvas para todos.'),
      old ? h('button.link-btn.small', { type: 'button', style: { marginTop: '.5rem' }, onclick: () => { showOld = !showOld; load(); } }, showOld ? 'Ocultar arquivados' : `Ver arquivados (${old})`) : null);
  };
  load();
  return card;
}

function newPlanModal(clientId, onDone) {
  modal('Enviar plano', (close) => {
    const fileIn = h('input', { type: 'file', name: 'file', accept: '.html,.htm,text/html', required: true });
    const form = h('form',
      field('Arquivo do plano (.html)', fileIn),
      field('Título', h('input', { type: 'text', name: 'title', maxLength: 160, placeholder: 'Se ficar em branco, usa o título do arquivo' })),
      field('Período', h('input', { type: 'text', name: 'period', maxLength: 80, placeholder: 'Ex.: 10 a 22/12/2026' })),
      h('p.small.muted', 'O plano fica visível para o cliente na tela inicial dele. Você pode ocultar depois.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Enviar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = formData(form);
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const r = await uploadPlan(`/clients/${clientId}/plans`, fileIn.files[0], 'POST', { 'x-title': encodeURIComponent(f.title || ''), 'x-period': encodeURIComponent(f.period || '') });
          close(); toast('Plano enviado.'); onDone?.(r);
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });
}

// Lista para a tela inicial do cliente.
export async function clientPlansSection() {
  let plans = [];
  try { ({ plans } = await api('/plans')); } catch { return null; }
  if (!plans.length) return null;
  return h('section',
    h('h2.section-title', { style: { margin: '1rem 0 .6rem' } }, 'Planos e programação'),
    plans.map((p) => h('a.citem', { href: href(`planos/${p.id}`) },
      h('span.thumb', icon('calendario', 26)),
      h('span', { style: { minWidth: 0 } }, h('b', p.title), h('span.meta', p.period ? h('span', p.period) : null, h('span', 'Abrir plano'))))));
}

// Página do plano.
export async function detail(main, { id }) {
  let { plan: p } = await api(`/plans/${id}`);
  const team = isTeam();
  const admin = isAdmin();
  main.classList.add('plan-main');
  const status = h('span.plan-status', savedLabel(p));
  const frame = h('iframe.plan-frame', {
    // O isolamento vem do cabeçalho CSP "sandbox" da própria página (sem acesso à sessão do Hub).
    src: `${BASE}/api/plans/${p.id}/ver`, title: p.title, referrerpolicy: 'no-referrer',
  });

  // Alterações feitas dentro do plano (marcar ação, mudar números) são gravadas no Hub, em ordem.
  let queue = Promise.resolve();
  let failed = false;
  const onMessage = (e) => {
    if (e.source !== frame.contentWindow || !e.data || e.data.fhPlan !== 1) return;
    const { op, key, value } = e.data;
    if (!['set', 'remove', 'clear'].includes(op)) return;
    status.textContent = 'Salvando…';
    queue = queue.then(async () => {
      try {
        const r = await api(`/plans/${p.id}/estado`, { method: 'PUT', body: { op, key, value } });
        p = { ...p, state_updated_at: r.state_updated_at, state_updated_by: r.state_updated_by };
        status.textContent = savedLabel(p);
        failed = false;
      } catch (x) {
        status.textContent = 'Não foi possível salvar. Confira a internet e marque de novo.';
        if (!failed) toast(x.message || 'Não foi possível salvar.', 'erro');
        failed = true;
      }
    });
  };
  window.addEventListener('message', onMessage);

  const tools = [];
  if (admin) {
    tools.push(h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => settingsModal() }, 'Configurar'));
  }
  tools.push(h('button.btn.btn-ghost.btn-sm', { type: 'button', 'aria-label': 'Recarregar o plano', onclick: () => { frame.src = `${BASE}/api/plans/${p.id}/ver?r=${Date.now()}`; } }, icon('refresh', 16), 'Atualizar'));

  const settingsModal = () => modal('Configurar plano', (close) => {
    const fileIn = h('input', { type: 'file', accept: '.html,.htm,text/html' });
    const form = h('form',
      field('Título', h('input', { type: 'text', name: 'title', value: p.title, required: true, maxLength: 160 })),
      field('Período', h('input', { type: 'text', name: 'period', value: p.period || '', maxLength: 80 })),
      h('label.check', h('input', { type: 'checkbox', name: 'visible_client', checked: p.visible_client }), 'Visível para o cliente'),
      h('label.check', h('input', { type: 'checkbox', name: 'archived', checked: p.archived }), 'Arquivado'),
      field('Trocar o arquivo (opcional)', fileIn, 'As marcações já feitas continuam salvas.'),
      h('p.small.muted', `Arquivo atual: ${p.filename} · ${fmtSize(p.size)}`),
      h('div.actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: async (e) => {
          if (!confirm('Zerar todas as marcações e números deste plano, para todos?')) return;
          await busy(e.currentTarget, async () => { try { await api(`/plans/${p.id}`, { method: 'PATCH', body: { reset_state: true } }); close(); reload(); } catch (x) { toast(x.message, 'erro'); } });
        } }, 'Zerar acompanhamento'),
        h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = formData(form);
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          if (fileIn.files[0]) await uploadPlan(`/plans/${p.id}/arquivo`, fileIn.files[0], 'PUT');
          await api(`/plans/${p.id}`, { method: 'PATCH', body: { title: f.title, period: f.period, visible_client: !!f.visible_client, archived: !!f.archived } });
          close(); toast('Salvo.'); reload();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const reload = async () => {
    ({ plan: p } = await api(`/plans/${id}`));
    render();
  };

  const render = () => clear(main,
    team ? h('a.back', { href: href(`clientes/${p.client_id}`) }, icon('left', 16), p.client_name) : h('a.back', { href: href('') }, icon('left', 16), 'Início'),
    h('div.plan-head',
      h('div', h('h1.page-title', p.title),
        h('p.small.muted', [p.period, team ? (p.visible_client ? 'Visível para o cliente' : 'Só para a equipe') : null, p.archived ? 'Arquivado' : null].filter(Boolean).join(' · ') || null),
        status),
      h('div.tools', tools)),
    h('p.small.muted.plan-note', `As ações marcadas e os números do plano ficam salvos no Hub e aparecem para ${art()} e para o cliente.`),
    frame);
  render();
  return () => window.removeEventListener('message', onMessage);
}
