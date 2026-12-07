// Componentes compartilhados entre as telas da equipe.
import { api, mediaUrl } from '../api.js';
import { h, icon, href, field, select, formData, busy, modal, toast, FORMAT, STATUS, statusBadge, profileTag, fmtDay, fmtDateTime } from '../ui.js';
import { state, loadBoot, go, profilesOf, remember } from '../state.js';

export function thumb(id, kind) {
  if (id) return h('span.thumb', h('img', { src: mediaUrl(id), alt: '', loading: 'lazy' }));
  return h('span.thumb', icon(kind === 'tarefa' ? 'check' : 'play', 18));
}

// Linha de conteúdo para listas
export function contentRow(c, { reason, hot } = {}) {
  return h(`a.item${hot ? '.hot' : ''}`, { href: href(`conteudo/${c.id}`) },
    thumb(c.thumb_id),
    h('span', { style: { minWidth: 0 } },
      h('div.t', c.title),
      h('div.meta',
        h('span', c.client_name),
        profileTag(c.profile_name, c.profile_color),
        h('span', FORMAT[c.format] || c.format),
        c.assignee_name ? h('span', '· ' + c.assignee_name) : null,
        c.is_demo ? h('span.badge.demo-tag', 'Exemplo') : null),
      reason ? h('div.reason', reason) : null),
    h('span.side', statusBadge(c.status)));
}

export function filterBar({ keys = ['cliente', 'responsavel'], values = {}, onChange, store }) {
  const boot = state.boot;
  const bar = h('div.filters', { role: 'group', 'aria-label': 'Filtros' });
  const sel = {};
  const opts = {
    cliente: () => [{ value: '', label: 'Todos os clientes' }, ...boot.clients.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }))],
    perfil: () => [{ value: '', label: 'Todos os perfis' }, ...boot.profiles.filter((p) => !values.cliente || p.client_id === values.cliente).map((p) => ({ value: p.id, label: p.name }))],
    responsavel: () => [{ value: '', label: 'Todos os responsáveis' }, { value: state.user.id, label: 'Eu' },
      ...boot.team.filter((t) => t.id !== state.user.id).map((t) => ({ value: t.id, label: t.name })), { value: 'nenhum', label: 'Sem responsável' }],
    formato: () => [{ value: '', label: 'Todos os formatos' }, ...Object.entries(FORMAT).map(([value, label]) => ({ value, label }))],
    status: () => [{ value: '', label: 'Todas as etapas' }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label }))],
  };
  const labels = { cliente: 'Cliente', perfil: 'Perfil', responsavel: 'Responsável', formato: 'Formato', status: 'Etapa' };
  const build = () => {
    bar.replaceChildren();
    for (const k of keys) {
      sel[k] = select(k, opts[k](), values[k] || '', { 'aria-label': labels[k] });
      sel[k].addEventListener('change', () => {
        values[k] = sel[k].value;
        if (k === 'cliente' && keys.includes('perfil')) { values.perfil = ''; build(); }
        if (store) remember(store, values);
        onChange({ ...values });
      });
      bar.append(sel[k]);
    }
  };
  build();
  return bar;
}

export function qs(values) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
}

// Janela "Novo conteúdo"
export async function openNewContent(prefill = {}) {
  const boot = await loadBoot();
  const clients = boot.clients.filter((c) => c.active);
  if (!clients.length) {
    toast('Cadastre um cliente antes de criar conteúdos.', 'erro');
    return go('clientes');
  }
  modal('Novo conteúdo', (close) => {
    const err = h('div.form-error', { hidden: true });
    const clientSel = select('client_id', [{ value: '', label: 'Escolha o cliente' }, ...clients.map((c) => ({ value: c.id, label: c.name }))], prefill.client_id || (clients.length === 1 ? clients[0].id : ''), { required: true });
    const profWrap = h('div');
    const renderProfiles = () => {
      const ps = profilesOf(clientSel.value);
      profWrap.replaceChildren(field('Perfil de destino', select('profile_id', [{ value: '', label: ps.length ? 'Escolha o perfil' : 'Sem perfis cadastrados' }, ...ps.map((p) => ({ value: p.id, label: p.name }))], ps.length === 1 ? ps[0].id : '')));
    };
    clientSel.addEventListener('change', renderProfiles);
    renderProfiles();
    const form = h('form', err,
      field('Cliente', clientSel),
      profWrap,
      field('Título', h('input', { type: 'text', name: 'title', required: true, placeholder: 'Ex.: Depende do erro também', maxLength: 200 })),
      h('div.grid-2',
        field('Formato', select('format', Object.entries(FORMAT).map(([value, label]) => ({ value, label })), prefill.format || 'reel')),
        field('Responsável', select('assignee_id', [{ value: '', label: 'Sem responsável' }, ...boot.team.map((t) => ({ value: t.id, label: t.name }))], state.user.id))),
      field('Publicação prevista', h('input', { type: 'datetime-local', name: 'publish_at', value: prefill.publish_at || '' }), 'Opcional. Horário de Brasília.'),
      h('div.actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'),
        h('button.btn.btn-primary', { type: 'submit' }, 'Criar e abrir')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const r = await api('/contents', { method: 'POST', body: formData(form) });
          close();
          go(`conteudo/${r.id}`);
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}

export function newButton(prefill) {
  return h('button.btn.btn-primary', { type: 'button', onclick: () => openNewContent(prefill?.()) }, icon('plus', 18), 'Novo conteúdo');
}
export function fab(prefill) {
  return h('button.fab', { type: 'button', 'aria-label': 'Novo conteúdo', onclick: () => openNewContent(prefill?.()) }, icon('plus', 26));
}

export { fmtDay, fmtDateTime };
