// Usuários e acessos (administradora) + exemplo opcional.
import { api } from '../api.js';
import { h, clear, icon, field, select, formData, busy, modal, toast, copyText, confirmDialog, fmtStamp, firstName } from '../ui.js';
import { state, loadBoot } from '../state.js';
import { agency } from '../agencia.js';

const ROLE = { admin: 'Administradora', equipe: 'Equipe', cliente: 'Cliente' };

export default async function usuarios(main) {
  await loadBoot(true);
  const [{ users }, demo] = await Promise.all([api('/users'), api('/demo')]);
  const clientName = (id) => state.boot.clients.find((c) => c.id === id)?.name || '—';
  const reload = () => usuarios(main);

  const row = (u) => h('div',
    h('span.r-main',
      h('b', u.name), ' ', h('span.badge', ROLE[u.role]), u.active ? null : h('span.badge.st-ajustes', { style: { marginLeft: '.3rem' } }, 'Desativado'),
      h('small', `${u.email}${u.role === 'cliente' ? ' · ' + clientName(u.client_id) : ''}${u.role === 'equipe' ? ' · ' + (u.clientIds.length ? u.clientIds.map(clientName).join(', ') : 'nenhuma conta') : ''}`),
      h('small', u.has_password ? (u.last_login_at ? `Último acesso ${fmtStamp(u.last_login_at)}` : 'Ainda não entrou') : 'Convite pendente')),
    h('span', { style: { display: 'flex', gap: '.4rem', flexWrap: 'wrap' } },
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
        try { linkModal(u, await api(`/users/${u.id}/link`, { method: 'POST' })); } catch (x) { toast(x.message, 'erro'); }
      }) }, u.has_password ? 'Link de nova senha' : 'Link de convite'),
      h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => editModal(u, reload) }, 'Editar'),
      u.id !== state.user.id ? deleteButton(u, reload) : null));

  const group = (role, title) => {
    const list = users.filter((u) => u.role === role);
    return h('div.card', h('h3', title, h('span.muted.small', list.length)), list.length ? h('div.rowlist', list.map(row)) : h('p.small.muted', 'Ninguém ainda.'));
  };

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Acessos'), h('h1.page-title', 'Usuários')),
      h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: () => inviteModal({}, reload) }, icon('plus', 18), 'Convidar pessoa'))),
    h('div.two-col',
      h('div.stack', group('admin', 'Administradoras'), group('equipe', 'Equipe')),
      h('div.stack', group('cliente', 'Clientes'),
        h('div.card',
          h('h3', 'Exemplo: Construtora Horizonte'),
          h('p.small.muted', { style: { marginBottom: '.8rem' } }, 'Carrega um cliente de demonstração (perfis da Marina e da empresa, reunião de segunda às 19h, stories de segunda a sábado e o Reel “Depende do erro também”). Tudo fica marcado como Exemplo e pode ser removido de uma vez.'),
          demo.loaded
            ? h('button.btn.btn-ghost', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
              if (!(await confirmDialog('Remover exemplo?', 'Apaga o cliente de exemplo, seus conteúdos, arquivos, rotinas e acessos.', 'Remover', true))) return;
              try { await api('/demo', { method: 'DELETE' }); toast('Exemplo removido.'); await loadBoot(true); reload(); } catch (x) { toast(x.message, 'erro'); }
            }) }, icon('trash', 18), 'Remover exemplo')
            : h('button.btn.btn-light', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
              try { await api('/demo', { method: 'POST' }); toast('Exemplo carregado.'); await loadBoot(true); reload(); } catch (x) { toast(x.message, 'erro'); }
            }) }, icon('plus', 18), 'Carregar exemplo')))));
}

// Excluir usuário: confirma e explica o que acontece com o histórico.
export function deleteButton(u, onDone) {
  return h('button.btn.btn-ghost.btn-sm.btn-del', { type: 'button', title: `Excluir ${u.name}`, 'aria-label': `Excluir ${u.name}`, onclick: (e) => busy(e.currentTarget, async () => {
    const ok = await confirmDialog(`Excluir ${u.name}?`,
      `${u.name} perde o acesso ao Hub na hora e sai das responsabilidades em aberto. O que essa pessoa já fez (aprovações, comentários) continua no histórico, só com o nome. E-mail, telefone e senha são apagados. Não dá para desfazer; se precisar, convide de novo.`,
      'Excluir usuário', true);
    if (!ok) return;
    try { await api(`/users/${u.id}`, { method: 'DELETE' }); toast(`${u.name} foi excluído.`); onDone?.(); } catch (x) { toast(x.message, 'erro'); }
  }) }, icon('trash', 16), 'Excluir');
}

// Campo "Empresa" do cliente, com opção de cadastrar uma empresa nova ali mesmo.
const NOVA = '__nova__';
function companyField(selected) {
  const clients = state.boot.clients;
  const nameInput = h('input', { type: 'text', name: 'new_client_name', placeholder: 'Ex.: Construtora Horizonte', maxLength: 160 });
  const nameField = field('Nome da nova empresa', nameInput, 'Ela será criada em Clientes. Lá você completa perfis, contatos e equipe.');
  const sel = select('client_id', [
    { value: '', label: clients.length ? 'Escolha a empresa' : 'Nenhuma empresa cadastrada' },
    ...clients.map((c) => ({ value: c.id, label: c.name })),
    { value: NOVA, label: '+ Cadastrar nova empresa' },
  ], selected || (clients.length ? '' : NOVA));
  const sync = () => { nameField.hidden = sel.value !== NOVA; nameInput.required = sel.value === NOVA; };
  sel.addEventListener('change', () => { sync(); if (sel.value === NOVA) nameInput.focus(); });
  sync();
  return h('div', field('Empresa', sel), nameField);
}
async function resolveCompany(d) {
  if (d.role === 'cliente' && d.client_id === NOVA) {
    const name = (d.new_client_name || '').trim();
    if (!name) throw new Error('Informe o nome da nova empresa.');
    const r = await api('/clients', { method: 'POST', body: { name } });
    d.client_id = r.id;
    await loadBoot(true);
  }
  delete d.new_client_name;
  return d;
}

function teamChecks(selected = []) {
  return h('div.field', h('span.field-label', 'Contas atribuídas'),
    state.boot.clients.length ? null : h('p.small.muted', 'Nenhuma empresa cadastrada ainda. Depois você marca as contas aqui ou na ficha de cada cliente.'),
    h('div.chips', state.boot.clients.map((c) => h('label.chip-check', h('input', { type: 'checkbox', name: 'clientIds', value: c.id, 'data-multi': '1', checked: selected.includes(c.id) }), h('span', c.name)))));
}

export async function inviteModal(preset = {}, onDone) {
  await loadBoot();
  modal('Convidar pessoa', (close) => {
    const err = h('div.form-error', { hidden: true });
    const extra = h('div');
    const roleSel = select('role', Object.entries(ROLE).map(([value, label]) => ({ value, label })), preset.role || 'equipe');
    const renderExtra = () => {
      if (roleSel.value === 'cliente') extra.replaceChildren(companyField(preset.client_id));
      else if (roleSel.value === 'equipe') extra.replaceChildren(teamChecks());
      else extra.replaceChildren(h('p.small.muted', { style: { marginBottom: '1rem' } }, 'Administradoras veem e gerenciam tudo.'));
    };
    roleSel.addEventListener('change', renderExtra);
    renderExtra();
    const form = h('form', err,
      field('Nome', h('input', { type: 'text', name: 'name', required: true })),
      h('div.grid-2',
        field('E-mail', h('input', { type: 'email', name: 'email', required: true })),
        field('WhatsApp', h('input', { type: 'tel', name: 'phone', placeholder: '(17) 99999-9999' }))),
      field('Nível de acesso', roleSel),
      extra,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Criar convite')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const d = await resolveCompany(formData(form));
          const r = await api('/users', { method: 'POST', body: d });
          close();
          linkModal({ name: d.name, phone: d.phone, has_password: false }, { kind: 'convite', link: r.link });
          onDone?.();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}

export function linkModal(u, r) {
  const invite = r.kind === 'convite';
  const msg = invite
    ? `Olá, ${firstName(u.name)}! Este é o seu acesso ao ${agency.hub}, onde você vai ver e aprovar os conteúdos. Crie sua senha por este link (válido por 7 dias):\n${r.link}`
    : `Olá, ${firstName(u.name)}! Para criar uma nova senha no ${agency.hub}, use este link (válido por 24 horas):\n${r.link}`;
  let phone = String(u.phone || '').replace(/\D/g, '');
  if (phone.length === 10 || phone.length === 11) phone = '55' + phone;
  modal(invite ? 'Link de convite' : 'Link de nova senha', () => h('div',
    h('p.muted.small', { style: { marginBottom: '1rem' } }, 'Envie para a pessoa pelo canal que preferir. O link funciona uma única vez.'),
    field('Link', h('div.linkbox', h('input', { type: 'text', readOnly: true, value: r.link, onfocus: (e) => e.target.select() }),
      h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(r.link) }, icon('copy', 16), 'Copiar'))),
    field('Mensagem', h('textarea', { rows: 4, readOnly: true }, msg)),
    h('div.actions',
      h('button.btn.btn-light', { type: 'button', onclick: () => copyText(msg) }, icon('copy', 18), 'Copiar mensagem'),
      h('a.btn.btn-wa', { href: `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener' }, 'Abrir no WhatsApp'))));
}

function editModal(u, onDone) {
  modal(`Editar ${firstName(u.name)}`, (close) => {
    const err = h('div.form-error', { hidden: true });
    const extra = h('div');
    const roleSel = select('role', Object.entries(ROLE).map(([value, label]) => ({ value, label })), u.role);
    const renderExtra = () => {
      if (roleSel.value === 'cliente') extra.replaceChildren(companyField(u.client_id));
      else if (roleSel.value === 'equipe') extra.replaceChildren(teamChecks(u.clientIds));
      else extra.replaceChildren();
    };
    roleSel.addEventListener('change', renderExtra);
    renderExtra();
    const form = h('form', err,
      field('Nome', h('input', { type: 'text', name: 'name', value: u.name, required: true })),
      h('div.grid-2',
        field('E-mail', h('input', { type: 'email', name: 'email', value: u.email, required: true })),
        field('WhatsApp', h('input', { type: 'tel', name: 'phone', value: u.phone }))),
      field('Nível de acesso', roleSel),
      extra,
      h('label.check', h('input', { type: 'checkbox', name: 'active', checked: u.active }), 'Acesso ativo'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const d = await resolveCompany(formData(form));
          if (d.role === 'equipe' && !d.clientIds) d.clientIds = [];
          await api(`/users/${u.id}`, { method: 'PATCH', body: d });
          toast('Salvo.'); close(); onDone?.();
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}
