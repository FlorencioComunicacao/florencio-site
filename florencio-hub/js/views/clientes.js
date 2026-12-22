// Clientes: lista e ficha completa (contatos, perfis, equipe, escopo, identidade, arquivos, rotinas e acessos).
import { api, mediaUrl, Upload, uploadsFor, onUploadsChange } from '../api.js';
import { h, clear, icon, href, field, select, formData, busy, modal, toast, empty, copyText, NETWORK, fmtSize, fmtStamp, WD_LONG } from '../ui.js';
import { state, loadBoot, go, isAdmin } from '../state.js';
import { openNewContent } from './common.js';
import { inviteModal, linkModal, deleteButton } from './usuarios.js';
import { plansCard } from './planos.js';
import { presentationsCard } from './apresentacoes.js';
import { agency, da } from '../agencia.js';

export default async function clientes(main) {
  const { clients } = await api('/clients');
  const newClient = () => modal('Novo cliente', (close) => {
    const form = h('form',
      field('Nome do cliente', h('input', { type: 'text', name: 'name', required: true, placeholder: 'Ex.: Construtora Horizonte' })),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Criar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try { const r = await api('/clients', { method: 'POST', body: formData(form) }); await loadBoot(true); close(); go(`clientes/${r.id}`); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });
  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Contas'), h('h1.page-title', 'Clientes')),
      isAdmin() ? h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: newClient }, icon('plus', 18), 'Novo cliente')) : null),
    clients.length ? h('div.client-cards', clients.map((c) => h('a.client-card', { href: href(`clientes/${c.id}`), style: c.active ? null : { opacity: .55 } },
      h('b', c.name),
      h('div.meta',
        h('span', `${c.open_count} em andamento`),
        h('span', c.scope_type === 'flexivel' ? 'Escopo flexível' : `${c.monthly_quota || 0} peças/mês`),
        c.is_demo ? h('span.badge.demo-tag', 'Exemplo') : null,
        c.active ? null : h('span.badge', 'Inativo')))))
      : empty(isAdmin() ? 'Nenhum cliente ainda. Cadastre o primeiro.' : 'Nenhuma conta atribuída a você ainda.'));
}

export async function detail(main, { id }) {
  await loadBoot();
  let d = await api(`/clients/${id}`);
  const admin = isAdmin();
  const S = { info: h('div.card'), profiles: h('div.card'), team: h('div.card'), routines: h('div.card'), brand: h('div.card'), files: h('div.card'), access: h('div.card') };
  const refresh = async () => { d = await api(`/clients/${id}`); await loadBoot(true); renderAll(); };

  const save = async (body, btn) => busy(btn, async () => {
    try { await api(`/clients/${id}`, { method: 'PATCH', body }); toast('Salvo.'); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  });

  const renderInfo = () => {
    const c = d.client;
    if (!admin) {
      clear(S.info, h('h3', 'Contato e escopo'), h('dl.kv',
        h('dt', 'Contato'), h('dd', [c.contact_name, c.contact_phone, c.contact_email].filter(Boolean).join(' · ') || '—'),
        h('dt', 'Escopo'), h('dd', c.scope_type === 'flexivel' ? 'Flexível' : `Pacote: ${c.monthly_quota} peças/mês`),
        h('dt', 'Detalhes'), h('dd', c.scope_notes || '—')));
      return;
    }
    const form = h('form',
      field('Nome', h('input', { type: 'text', name: 'name', value: c.name, required: true })),
      field('Contato principal', h('input', { type: 'text', name: 'contact_name', value: c.contact_name })),
      h('div.grid-2',
        field('WhatsApp', h('input', { type: 'tel', name: 'contact_phone', value: c.contact_phone, placeholder: '(17) 99999-9999' })),
        field('E-mail', h('input', { type: 'email', name: 'contact_email', value: c.contact_email }))),
      h('div.grid-2',
        field('Tipo de contrato', select('scope_type', [{ value: 'pacote', label: 'Pacote mensal' }, { value: 'flexivel', label: 'Escopo flexível' }], c.scope_type)),
        field('Peças por mês', h('input', { type: 'number', name: 'monthly_quota', min: 0, value: c.monthly_quota || 0 }), 'Usado no resumo de entregas.')),
      field('Escopo contratado', h('textarea', { name: 'scope_notes', rows: 3 }, c.scope_notes)),
      h('label.check', h('input', { type: 'checkbox', name: 'active', checked: !!c.active }), 'Cliente ativo'),
      h('div.actions', h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => { e.preventDefault(); save(formData(form), form.querySelector('[type=submit]')); });
    clear(S.info, h('h3', 'Contato e escopo'), form);
  };

  const renderProfiles = () => {
    clear(S.profiles, h('h3', 'Perfis de publicação', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => profileModal() }, icon('plus', 16), 'Perfil') : null),
      d.profiles.length ? h('div.rowlist', d.profiles.map((p) => h('div',
        h('span.r-main', h('span.ptag', { style: { color: 'var(--text)' } }, h('i', { style: { background: p.color } }), h('b', p.name)),
          h('small', `${NETWORK[p.network] || p.network}${p.handle ? ' · ' + p.handle : ''}${p.active ? '' : ' · inativo'}`)),
        admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => profileModal(p) }, 'Editar') : null)))
        : h('p.small.muted', 'Cadastre os perfis (ex.: Instagram pessoal e Instagram da empresa). Eles aparecem separados no calendário.'));
  };

  const profileModal = (p) => modal(p ? 'Editar perfil' : 'Novo perfil', (close) => {
    const form = h('form',
      field('Nome do perfil', h('input', { type: 'text', name: 'name', required: true, value: p?.name || '', placeholder: 'Ex.: Marina (pessoal)' })),
      h('div.grid-2',
        field('Rede', select('network', Object.entries(NETWORK).map(([value, label]) => ({ value, label })), p?.network || 'instagram')),
        field('Usuário', h('input', { type: 'text', name: 'handle', value: p?.handle || '', placeholder: '@perfil' }))),
      field('Cor no calendário', h('input', { type: 'color', name: 'color', value: p?.color || '#1B5457', style: { width: '80px', height: '44px', padding: '2px' } })),
      p ? h('label.check', h('input', { type: 'checkbox', name: 'active', checked: !!p.active }), 'Perfil ativo') : null,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          await api(p ? `/profiles/${p.id}` : `/clients/${id}/profiles`, { method: p ? 'PATCH' : 'POST', body: formData(form) });
          close(); await refresh();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const renderTeam = () => {
    if (!admin) {
      clear(S.team, h('h3', 'Equipe responsável'), h('p', d.team.map((t) => t.name).join(', ') || '—'));
      return;
    }
    const team = state.boot.team;
    const form = h('form',
      h('div.chips', team.map((t) => h('label.chip-check', h('input', { type: 'checkbox', name: 'teamIds', value: t.id, 'data-multi': '1', checked: d.team.some((x) => x.id === t.id) }), h('span', t.name)))),
      h('p.small.muted', { style: { marginTop: '.6rem' } }, 'Pessoas da equipe só veem as contas marcadas aqui. Administradoras veem todas.'),
      h('div.actions', h('button.btn.btn-light.btn-sm', { type: 'submit' }, 'Salvar equipe')));
    form.addEventListener('submit', (e) => { e.preventDefault(); save({ teamIds: formData(form).teamIds || [] }, form.querySelector('[type=submit]')); });
    clear(S.team, h('h3', 'Equipe responsável'), form);
  };

  const renderRoutines = () => {
    clear(S.routines,
      h('h3', 'Rotinas recorrentes', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => routineModal() }, icon('plus', 16), 'Rotina') : null),
      d.routines.length ? h('div.rowlist', d.routines.map((r) => h('div',
        h('span.r-main', h('b', r.title), h('small', `${r.side === 'cliente' ? 'Cliente · ' : ''}${r.weekdays.split(',').map((x) => WD_LONG[x].slice(0, 3)).join(', ')}${r.time ? ' · ' + r.time : ''}${r.assignee_name ? ' · ' + r.assignee_name : ''}${r.profile_name ? ' · ' + r.profile_name : ''}${r.end_date ? ` · até ${r.end_date.slice(8)}/${r.end_date.slice(5, 7)}` : ''}${r.side !== 'cliente' && r.visible_client ? ' · visível ao cliente' : ''}${r.active ? '' : ' · pausada'}`)),
        admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => routineModal(r) }, 'Editar') : null)))
        : h('p.small.muted', `Ex.: reunião de segunda às 19h, stories de segunda a sábado. As tarefas ${da()} aparecem no Início, na Agenda e no calendário; as do cliente, na agenda dele.`));
  };

  const routineModal = (r) => modal(r ? 'Editar rotina' : 'Nova rotina', (close) => {
    const days = r ? r.weekdays.split(',') : ['1', '2', '3', '4', '5'];
    const sideSel = select('side', [{ value: 'equipe', label: `${agency.curto} (equipe)` }, { value: 'cliente', label: 'Cliente' }], r?.side || 'equipe');
    const visibleRow = h('label.check', h('input', { type: 'checkbox', name: 'visible_client', checked: !!r?.visible_client }), 'Mostrar na agenda do cliente');
    const teamOnly = h('div');
    const syncSide = () => { const c = sideSel.value === 'cliente'; visibleRow.hidden = c; teamOnly.hidden = c; };
    sideSel.addEventListener('change', syncSide);
    const form = h('form',
      field('Nome', h('input', { type: 'text', name: 'title', required: true, value: r?.title || '', placeholder: 'Ex.: Stories do dia' })),
      field('Quem faz', sideSel),
      visibleRow,
      h('div.field', h('span.field-label', 'Dias da semana'), h('div.chips', [1, 2, 3, 4, 5, 6, 0].map((n) =>
        h('label.chip-check', h('input', { type: 'checkbox', name: 'weekdays', value: String(n), 'data-multi': '1', checked: days.includes(String(n)) }), h('span', WD_LONG[n].slice(0, 3)))))),
      h('div.grid-2',
        field('Começa em', h('input', { type: 'date', name: 'start_date', value: r?.start_date || '' }), 'Em branco: hoje.'),
        field('Termina em', h('input', { type: 'date', name: 'end_date', value: r?.end_date || '' }), 'Em branco: sem fim.')),
      h('div.grid-2',
        field('Horário', h('input', { type: 'time', name: 'time', value: r?.time || '' })),
        h('div', teamOnly)),
      field('Perfil (opcional)', select('profile_id', [{ value: '', label: 'Nenhum' }, ...d.profiles.map((p) => ({ value: p.id, label: p.name }))], r?.profile_id || '')),
      r ? h('label.check', h('input', { type: 'checkbox', name: 'active', checked: !!r.active }), 'Rotina ativa') : null,
      h('p.small.muted', 'Mudanças valem para as próximas ocorrências. Ocorrências já reagendadas ou concluídas não mudam.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    teamOnly.append(field('Responsável', select('assignee_id', [{ value: '', label: 'Sem responsável' }, ...state.boot.team.map((t) => ({ value: t.id, label: t.name }))], r?.assignee_id || '')));
    syncSide();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          await api(r ? `/routines/${r.id}` : `/clients/${id}/routines`, { method: r ? 'PATCH' : 'POST', body: formData(form) });
          close(); await refresh();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const renderBrand = () => {
    const c = d.client;
    const form = h('form',
      field('Observações da marca', h('textarea', { name: 'brand_notes', rows: 3, placeholder: 'Estilo de foto, o que evitar, posicionamento…' }, c.brand_notes)),
      field('Referências', h('textarea', { name: 'references_text', rows: 3, placeholder: 'Perfis, links, ideias…' }, c.references_text)),
      field('Orientações de linguagem', h('textarea', { name: 'language_notes', rows: 3, placeholder: 'Tom de voz, palavras a evitar…' }, c.language_notes)),
      h('div.actions', h('button.btn.btn-light.btn-sm', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => { e.preventDefault(); save(formData(form), form.querySelector('[type=submit]')); });
    let kit = null;
    try { kit = c.brand_kit ? JSON.parse(c.brand_kit) : null; } catch { /* */ }
    const visual = h('a.mk-summary', { href: href(`clientes/${id}/marca`) },
      kit ? h('span.mk-sw', Object.values(kit.cores || {}).map((v) => h('i', { style: { background: v } }))) : icon('paleta', 22),
      h('span', h('b', 'Identidade visual e modelos de post'),
        h('small', kit ? `${kit.modelos?.length || 0} modelo(s) validado(s) · ${kit.fonte_titulo?.nome || ''}` : 'Cadastre cores, fontes, logo e pelo menos 3 modelos de post')),
      icon('right', 18));
    const memory = admin ? h('a.mk-summary', { href: href(`clientes/${id}/memoria`) }, icon('memoria', 22),
      h('span', h('b', 'Conhecimento do cliente'), h('small', 'Preferências, palavras proibidas e fatos que os colaboradores IA lembram')), icon('right', 18)) : null;
    clear(S.brand, h('h3', 'Identidade, referências e linguagem'), visual, memory, form);
  };

  const renderFiles = () => {
    const input = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => {
      for (const f of input.files) new Upload(f, { client_id: id, role: 'arquivo' }).start();
      input.value = '';
      renderFiles();
    } });
    const ups = uploadsFor('client_id', id).filter((u) => u.state !== 'pronto');
    clear(S.files,
      h('h3', 'Arquivos da marca', h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => input.click() }, icon('upload', 16), 'Enviar')),
      input,
      d.files.length || ups.length ? h('div.rowlist',
        d.files.map((f) => h('div',
          h('span.r-main', h('b', f.filename), h('small', `${fmtSize(f.size)} · ${fmtStamp(f.created_at)}`)),
          h('span', h('a.icon-btn', { href: mediaUrl(f.id, true), download: f.filename, 'aria-label': 'Baixar' }, icon('download', 18)),
            h('button.icon-btn', { type: 'button', 'aria-label': 'Remover', onclick: async () => { if (!confirm(`Remover ${f.filename}?`)) return; try { await api(`/media/${f.id}`, { method: 'DELETE' }); await refresh(); } catch (x) { toast(x.message, 'erro'); } } }, icon('trash', 18))))),
        ups.map((u) => h('div', h('span.r-main', h('b', u.file.name),
          h('small', u.state === 'erro' ? u.error : `${Math.round(u.progress * 100)}% de ${fmtSize(u.file.size)}`),
          h(`div.progress${u.state === 'erro' ? '.err' : ''}`, h('i', { style: { width: Math.round(u.progress * 100) + '%' } }))),
          u.state === 'erro' && !u.fatal ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => u.retry() }, 'Tentar novamente') : h('button.icon-btn', { type: 'button', 'aria-label': 'Cancelar', onclick: () => u.cancel() }, icon('x', 18)))))
        : h('p.small.muted', 'Logos, manuais de marca, fontes, fotos de referência.'));
  };
  const off = onUploadsChange((list) => {
    const mine = list.filter((u) => u.meta.client_id === id);
    if (mine.some((u) => u.state === 'pronto' && !u._seen)) { mine.forEach((u) => { if (u.state === 'pronto') u._seen = true; }); refresh(); } else renderFiles();
  });

  const renderAccess = () => {
    clear(S.access,
      h('h3', 'Acessos do cliente', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => inviteModal({ role: 'cliente', client_id: id }, refresh) }, icon('plus', 16), 'Convidar') : null),
      d.users.length ? h('div.rowlist', d.users.map((u) => h('div',
        h('span.r-main', h('b', u.name), h('small', `${u.email}${u.has_password ? (u.last_login_at ? ' · último acesso ' + fmtStamp(u.last_login_at) : ' · ainda não entrou') : ' · convite pendente'}${u.active ? '' : ' · desativado'}`)),
        admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          try { const r = await api(`/users/${u.id}/link`, { method: 'POST' }); linkModal(u, r); } catch (x) { toast(x.message, 'erro'); }
        }) }, u.has_password ? 'Link de nova senha' : 'Link de convite') : null,
        admin ? deleteButton(u, refresh) : null)))
        : h('p.small.muted', 'Convide as pessoas do cliente que vão aprovar os conteúdos. Cada uma vê só os materiais desta empresa.'));
  };

  const renderAll = () => { renderInfo(); renderProfiles(); renderTeam(); renderRoutines(); renderBrand(); renderFiles(); renderAccess(); };
  renderAll();
  clear(main,
    h('a.back', { href: href('clientes') }, icon('left', 16), 'Clientes'),
    h('div.page-head',
      h('div', h('h1.page-title', d.client.name), d.client.is_demo ? h('span.badge.demo-tag', 'Exemplo') : null),
      h('div.tools',
        h('a.btn.btn-ghost', { href: href(`clientes/${id}/agenda`) }, icon('calendario', 18), 'Agenda do cliente'),
        admin ? h('a.btn.btn-ghost', { href: href('ia/' + id) }, `IA ${agency.curto}`) : null,
        h('a.btn.btn-ghost', { href: href('calendario'), onclick: () => { try { const s = JSON.parse(localStorage.getItem('fh:calendario') || '{}'); s.f = { ...(s.f || {}), cliente: id, perfil: '' }; localStorage.setItem('fh:calendario', JSON.stringify(s)); } catch { /* */ } } }, icon('calendario', 18), 'Calendário'),
        h('button.btn.btn-primary', { type: 'button', onclick: () => openNewContent({ client_id: id }) }, icon('plus', 18), 'Novo conteúdo'))),
    h('div.two-col',
      h('div.stack', presentationsCard(id), plansCard(id), S.info, S.profiles, S.access),
      h('div.stack', S.team, S.routines, S.brand, S.files)));
  void copyText;
  return off;
}
