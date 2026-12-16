// Propostas e contratos: cadastro, arquivo da proposta, links individuais, acompanhamento,
// assinaturas, evidências e documentos assinados. Somente administradoras.
import { api, ApiError } from '../api.js';
import { h, clear, icon, href, field, select, formData, busy, modal, toast, empty, copyText, fmtStamp, fmtSize, confirmDialog, BASE } from '../ui.js';
import { loadBoot, go } from '../state.js';
import { agency, da, na } from '../agencia.js';

export const PSTATUS = {
  rascunho: 'Rascunho', enviada: 'Enviada', visualizada: 'Visualizada', aprovada: 'Aprovada',
  recusada: 'Recusada', expirada: 'Expirada', arquivada: 'Arquivada',
};
const pBadge = (s) => h(`span.badge.pst-${s}`, PSTATUS[s] || s);
const LINK_STATUS = { ativo: 'Ativo', assinado: 'Assinado', revogado: 'Cancelado', substituido: 'Substituído' };
const EVENT = {
  criada: 'Proposta cadastrada', editada: 'Dados alterados', versao_publicada: 'Arquivo publicado', link_gerado: 'Link gerado',
  link_revogado: 'Link cancelado', visualizada: 'Aberta pelo cliente', visualizada_novamente: 'Aberta novamente',
  codigo_enviado: 'Código de verificação enviado', assinada: 'Aprovada e assinada', documento_gerado: 'Documento gerado',
  documento_acessado: 'Documento consultado no Hub', copia_baixada: 'Cliente baixou a cópia', email_enviado: 'E-mail de aprovação enviado',
  email_falhou: 'E-mail de aprovação não enviado', recusada: 'Marcada como recusada', reaberta: 'Reaberta', arquivada: 'Arquivada',
};
const DOCS = [
  ['termo', 'Termo de aceite (PDF)'], ['proposta', 'Proposta aprovada (PDF)'], ['certificado', 'Certificado de evidências (PDF)'],
];
const docUrl = (id, kind, download) => `${BASE}/api/proposals/${id}/documentos/${kind}${download ? '?baixar=1' : ''}`;

function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

async function uploadHtml(id, file) {
  if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') throw new Error('Escolha o arquivo .html da proposta.');
  let res;
  try {
    res = await fetch(`${BASE}/api/proposals/${id}/versions`, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'x-fh': '1', 'content-type': 'text/html', 'x-filename': encodeURIComponent(file.name) }, body: file,
    });
  } catch { throw new ApiError(0, null); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// ---------- Lista ----------
export default async function propostas(main, _params, query) {
  const [{ proposals }, config] = await Promise.all([api('/proposals'), api('/proposals/config')]);
  let filter = query.get('status') || '';
  const body = h('div');
  const counts = (s) => proposals.filter((p) => p.status === s).length;
  const total = (s) => proposals.filter((p) => p.status === s).reduce((a, p) => a + p.amount_cents, 0);
  const money = (c) => 'R$ ' + (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const render = () => {
    const list = proposals.filter((p) => (filter ? p.status === filter : p.status !== 'arquivada'));
    const tabs = h('div.status-tabs', [['', 'Todas'], ...Object.entries(PSTATUS)].map(([k, l]) => h(`button${filter === k ? '.on' : ''}`, {
      type: 'button', onclick: () => { filter = k; history.replaceState(null, '', k ? `?status=${k}` : location.pathname); render(); },
    }, l, k ? ` (${counts(k)})` : '')));
    clear(body,
      h('div.summary.prop-summary',
        h('a', { href: href('propostas?status=enviada'), onclick: (e) => { e.preventDefault(); filter = 'enviada'; render(); } }, h('b', counts('enviada')), h('span', 'Enviadas')),
        h('a', { href: href('propostas?status=visualizada'), onclick: (e) => { e.preventDefault(); filter = 'visualizada'; render(); } }, h('b', counts('visualizada')), h('span', 'Visualizadas')),
        h('a', { href: href('propostas?status=aprovada'), onclick: (e) => { e.preventDefault(); filter = 'aprovada'; render(); } }, h('b', counts('aprovada')), h('span', `Aprovadas · ${money(total('aprovada'))}`)),
        h('a', { href: href('propostas?status=recusada'), onclick: (e) => { e.preventDefault(); filter = 'recusada'; render(); } }, h('b', counts('recusada')), h('span', 'Recusadas')),
        h('a', { href: href('propostas?status=expirada'), onclick: (e) => { e.preventDefault(); filter = 'expirada'; render(); } }, h('b', counts('expirada')), h('span', 'Expiradas'))),
      tabs,
      list.length ? h('div.table-wrap', h('table.prop-table',
        h('thead', h('tr', h('th', 'Cliente'), h('th', 'Proposta'), h('th', 'Valor'), h('th', 'Situação'), h('th.hide-mobile', 'Última atividade'))),
        h('tbody', list.map((p) => h('tr', { onclick: () => go(`propostas/${p.id}`), style: { cursor: 'pointer' } },
          h('td', h('b', p.company_name), h('small.muted.block', p.client_name !== p.company_name ? p.client_name : '')),
          h('td', h('a', { href: href(`propostas/${p.id}`) }, p.title), h('small.muted.block', `/${p.slug}/ · ${p.kind === 'contrato' ? 'Contrato' : 'Proposta'}`)),
          h('td.nowrap', p.amount_label),
          h('td', pBadge(p.status), p.signed ? h('small.muted.block', `${p.signed.protocol}`) : null),
          h('td.hide-mobile.small.muted', p.signed ? `Assinada ${fmtStamp(p.signed.signed_at)}` : p.last_view ? `Vista ${fmtStamp(p.last_view)}` : fmtStamp(p.updated_at)))))))
        : empty(filter ? 'Nenhuma proposta nesta situação.' : 'Nenhuma proposta cadastrada ainda.'));
  };

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Comercial'), h('h1.page-title', 'Propostas e contratos'),
        h('p.sub', 'Links individuais de aprovação com assinatura eletrônica e evidências.')),
      h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: () => proposalModal(null, config) }, icon('plus', 18), 'Nova proposta'))),
    !config.notify_email || !config.email_enabled ? h('div.notice.notice-warn', icon('alert'), h('span',
      !config.notify_email ? 'O e-mail institucional para avisos de aprovação ainda não foi configurado (PROPOSALS_NOTIFY_EMAIL). As aprovações ficam registradas aqui no Hub normalmente.'
        : 'O envio de e-mails (RESEND_API_KEY e MAIL_FROM) ainda não foi configurado. As aprovações ficam registradas aqui no Hub normalmente.')) : null,
    body);
  render();
}

// ---------- Cadastro e edição ----------
async function proposalModal(p, config, onDone) {
  const { clients } = await loadBoot();
  const editing = !!p;
  const signed = p && p.status === 'aprovada';
  modal(editing ? 'Dados da proposta' : 'Nova proposta', (close) => {
    const err = h('div.form-error', { hidden: true, role: 'alert' });
    const clientSel = select('client_id', [{ value: '', label: 'Escolha o cliente' }, ...clients.filter((c) => c.active || c.id === p?.client_id).map((c) => ({ value: c.id, label: c.name }))], p?.client_id || '', { required: true, disabled: signed });
    const company = h('input', { type: 'text', name: 'company_name', value: p?.company_name || '', required: true, maxLength: 160, disabled: signed, placeholder: 'Ex.: Construtora Horizonte' });
    const slug = h('input', { type: 'text', name: 'slug', value: p?.slug || '', required: true, maxLength: 60, pattern: '[a-z0-9-]+', disabled: signed, placeholder: 'horizonte' });
    let slugTouched = editing;
    slug.addEventListener('input', () => { slugTouched = true; slug.value = slugify(slug.value); });
    const success = h('textarea', { name: 'success_message', rows: 3, maxLength: 600 }, p?.success_message || '');
    const syncFromClient = () => {
      const c = clients.find((x) => x.id === clientSel.value);
      if (!c) return;
      if (!company.value) company.value = c.name;
      if (!slugTouched) slug.value = slugify(company.value.split(/\s+/)[0]);
      if (!success.value) success.value = `Obrigado pela confiança ${na(true)}. Estamos prontos para iniciar essa nova etapa com a ${company.value.split(/\s+/)[0]}.`;
    };
    clientSel.addEventListener('change', syncFromClient);
    company.addEventListener('change', () => { if (!slugTouched) slug.value = slugify(company.value.split(/\s+/)[0]); });
    const file = editing ? null : h('input', { type: 'file', name: 'file', accept: '.html,.htm,text/html' });
    const form = h('form', { novalidate: true },
      err,
      signed ? h('div.notice.notice-info', icon('check'), h('span', 'Proposta assinada: valor, cliente, título e endereço ficam travados.')) : null,
      h('div.grid-2',
        field('Cliente no Hub', clientSel),
        field('Tipo', select('kind', [{ value: 'proposta', label: 'Proposta comercial' }, { value: 'contrato', label: 'Contrato' }], p?.kind || 'proposta', { disabled: signed }))),
      field('Título', h('input', { type: 'text', name: 'title', value: p?.title || '', required: true, maxLength: 200, disabled: signed, placeholder: 'Ex.: Proposta de evolução digital' })),
      h('div.grid-2',
        field('Nome nos documentos e no e-mail', company),
        field('Investimento (R$)', h('input', { type: 'text', name: 'amount', inputMode: 'decimal', value: p ? (p.amount_cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '', required: true, disabled: signed, placeholder: '3.600,00' }))),
      field('Endereço da proposta', slug, `${config?.origin || location.origin}/${slug.value || 'endereco'}/  ·  letras minúsculas, números e hífen`),
      h('div.grid-2',
        field('Responsável que vai assinar', h('input', { type: 'text', name: 'responsible_name', value: p?.responsible_name || '', required: true, maxLength: 160, placeholder: 'Ex.: Marina Souza' })),
        field('E-mail do responsável', h('input', { type: 'email', name: 'responsible_email', value: p?.responsible_email || '', placeholder: 'Para o código de verificação' }))),
      h('div.grid-2',
        field('WhatsApp do responsável (opcional)', h('input', { type: 'tel', name: 'responsible_phone', value: p?.responsible_phone || '' })),
        field('Validade da proposta (opcional)', h('input', { type: 'date', name: 'valid_until', value: p?.valid_until || '' }))),
      h('label.check', h('input', { type: 'checkbox', name: 'require_code', checked: !!p?.require_code }), 'Exigir código enviado ao e-mail do responsável antes de assinar'),
      h('label.check', h('input', { type: 'checkbox', name: 'public_view', checked: !!p?.public_view }), 'Permitir ver a proposta pelo endereço sem link individual (sem poder assinar)'),
      field('Mensagem depois da assinatura', success, 'Aparece abaixo de “Proposta aprovada com sucesso!”.'),
      file ? field('Arquivo da proposta (.html)', file, 'O arquivo é guardado exatamente como enviado, com hash SHA-256. Você também pode enviar depois.') : null,
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, editing ? 'Salvar' : 'Criar proposta')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        err.hidden = true;
        const data = formData(form);
        delete data.file;
        try {
          if (editing) {
            const r = await api(`/proposals/${p.id}`, { method: 'PATCH', body: data });
            toast(r.links_cancelled ? 'Salvo. O link anterior foi cancelado: gere um novo link.' : 'Salvo.');
            close(); onDone?.();
          } else {
            const r = await api('/proposals', { method: 'POST', body: data });
            if (file.files[0]) {
              try { await uploadHtml(r.id, file.files[0]); } catch (x) { toast(`Proposta criada, mas o arquivo não foi enviado: ${x.message}`, 'erro'); }
            }
            close();
            go(`propostas/${r.id}`);
          }
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    setTimeout(syncFromClient, 0);
    return form;
  }, { wide: true });
}

// ---------- Detalhe ----------
export async function detail(main, { id }) {
  const config = await api('/proposals/config');
  let d;
  const C = { head: h('div'), side: h('div.stack'), main: h('div.stack') };
  const refresh = async () => { d = await api(`/proposals/${id}`); renderAll(); };

  const renderAll = () => {
    const p = d.proposal;
    const signed = !!d.signature;
    document.title = `${p.title} · ${agency.hub}`;
    clear(C.head,
      h('a.back', { href: href('propostas') }, icon('left', 16), 'Propostas e contratos'),
      h('div.page-head',
        h('div',
          h('div.eyebrow', `${p.kind === 'contrato' ? 'Contrato' : 'Proposta'} · ${p.company_name}`),
          h('h1.page-title', p.title),
          h('div.statusbar', pBadge(p.status), h('b', p.amount_label), h('span.muted.small', `Cliente: ${d.client?.name || '—'}`))),
        h('div.tools',
          h('button.btn.btn-light', { type: 'button', onclick: () => proposalModal(p, config, refresh) }, 'Editar dados'),
          !signed && !p.declined_at && !p.archived_at ? h('button.btn.btn-ghost', { type: 'button', onclick: declineModal }, 'Marcar como recusada') : null,
          !signed && (p.declined_at || p.archived_at) ? h('button.btn.btn-ghost', { type: 'button', onclick: (e) => action(e.currentTarget, 'reabrir', 'Proposta reaberta.') }, 'Reabrir') : null,
          !signed && !p.archived_at ? h('button.btn.btn-ghost', { type: 'button', onclick: async (e) => { const btn = e.currentTarget; if (await confirmDialog('Arquivar proposta', 'Os links ativos deixam de funcionar. O histórico continua guardado.', 'Arquivar')) action(btn, 'arquivar', 'Proposta arquivada.'); } }, 'Arquivar') : null)));

    clear(C.main, signed ? signatureCard() : null, linkCard(), versionsCard(), historyCard());
    clear(C.side, infoCard());
  };

  const action = (btn, what, msg, payload = {}) => busy(btn, async () => {
    try { await api(`/proposals/${id}/${what}`, { method: 'POST', body: payload }); toast(msg); await refresh(); } catch (x) { toast(x.message, 'erro'); }
  });

  const declineModal = () => modal('Marcar como recusada', (close) => {
    const form = h('form',
      h('p.muted.small', 'O link ativo deixa de funcionar. Você pode reabrir depois.'),
      field('Motivo (opcional)', h('textarea', { name: 'note', rows: 3, maxLength: 1000 })),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-danger', { type: 'submit' }, 'Marcar como recusada')));
    form.addEventListener('submit', (e) => { e.preventDefault(); close(); action(form.querySelector('[type=submit]'), 'recusar', 'Proposta marcada como recusada.', formData(form)); });
    return form;
  });

  const infoCard = () => {
    const p = d.proposal;
    return h('div.card',
      h('h3', 'Resumo'),
      h('dl.kv',
        h('dt', 'Endereço'), h('dd', h('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.url.replace(/^https?:\/\//, ''))),
        h('dt', 'Responsável'), h('dd', [p.responsible_name, p.responsible_email, p.responsible_phone].filter(Boolean).join('\n')),
        h('dt', 'Validade'), h('dd', p.valid_until ? p.valid_until.split('-').reverse().join('/') : 'Sem data definida'),
        h('dt', 'Verificação'), h('dd', p.require_code ? 'Código por e-mail antes de assinar' : 'CPF + assinatura + concordância'),
        h('dt', 'Visualização'), h('dd', p.public_view ? 'Qualquer pessoa com o endereço vê (assinar exige link)' : 'Somente com link individual'),
        h('dt', 'Texto do aceite'), h('dd.small', d.agreement_text),
        h('dt', 'Após assinar'), h('dd.small', `Proposta aprovada com sucesso!\n${d.success_message}`),
        p.declined_at ? [h('dt', 'Recusada em'), h('dd', `${fmtStamp(p.declined_at)}${p.declined_note ? `\n${p.declined_note}` : ''}`)] : null));
  };

  const versionsCard = () => {
    const p = d.proposal;
    const signed = !!d.signature;
    const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true });
    const btn = h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => input.click() }, icon('upload', 16), d.versions.length ? 'Enviar nova versão' : 'Enviar arquivo');
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      if (d.links.some((l) => l.status === 'ativo' && !l.expired) && !(await confirmDialog('Nova versão', 'O link ativo deixa de valer e será preciso gerar um novo link para o cliente.', 'Enviar nova versão'))) { input.value = ''; return; }
      busy(btn, async () => {
        try { const r = await uploadHtml(p.id, f); toast(`Versão ${r.number} publicada.`); await refresh(); } catch (x) { toast(x.message, 'erro'); }
        input.value = '';
      });
    });
    return h('div.card',
      h('h3', 'Arquivo da proposta', signed ? null : h('span', btn, input)),
      d.versions.length ? h('div.versions', d.versions.map((v) => h('div.v',
        h('span', h('b', `Versão ${v.number}`), v.id === p.current_version_id ? h('span.badge.st-aprovado', { style: { marginLeft: '.4rem' } }, 'Atual') : null,
          h('small.muted.block', `${v.filename} · ${fmtSize(v.size)} · ${fmtStamp(v.created_at)}`),
          h('small.muted.block.mono', `SHA-256 ${v.sha256}`)),
        h('span.row-actions',
          h('a.btn.btn-ghost.btn-sm', { href: `${BASE}/api/proposals/${p.id}/versions/${v.id}/ver`, target: '_blank', rel: 'noopener' }, 'Ver'),
          h('a.btn.btn-ghost.btn-sm', { href: `${BASE}/api/proposals/${p.id}/versions/${v.id}/baixar` }, icon('download', 16), 'HTML')))))
        : h('p.small.muted', 'Envie o arquivo .html da proposta. Ele é guardado sem alterações e identificado por hash SHA-256; o cliente vê exatamente essa versão.'));
  };

  const linkCard = () => {
    const p = d.proposal;
    const signed = !!d.signature;
    const canCreate = !signed && !p.declined_at && !p.archived_at && p.current_version_id;
    const gen = h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => linkModal() }, icon('link', 16), d.links.some((l) => l.status === 'ativo' && !l.expired) ? 'Gerar novo link' : 'Gerar link de assinatura');
    return h('div.card',
      h('h3', 'Link individual de assinatura', canCreate ? gen : null),
      !p.current_version_id ? h('p.small.muted', 'Envie o arquivo da proposta para gerar o link.') : null,
      d.links.length ? h('div.rowlist', d.links.map((l) => h('div',
        h('span.r-main',
          h('b', l.signer_name), ' ', h(`span.badge.lk-${l.expired ? 'expirado' : l.status}`, l.expired ? 'Expirado' : LINK_STATUS[l.status]),
          h('small', [
            `Criado ${fmtStamp(l.created_at)}`,
            l.status === 'ativo' ? `válido até ${l.expires_label}` : null,
            l.view_count ? `aberto ${l.view_count}× · último ${fmtStamp(l.last_viewed_at)}` : 'ainda não aberto',
          ].filter(Boolean).join(' · '))),
        l.status === 'ativo' && !l.expired ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: async (e) => {
          const b = e.currentTarget;
          if (await confirmDialog('Cancelar link', 'O cliente não vai mais conseguir abrir nem assinar por este link.', 'Cancelar link', true)) action(b, `links/${l.id}/revogar`, 'Link cancelado.');
        } }, 'Cancelar') : null)))
        : (p.current_version_id ? h('p.small.muted', 'Nenhum link gerado ainda. Cada link é individual, tem validade e só permite uma assinatura.') : null));
  };

  const linkModal = () => {
    const p = d.proposal;
    modal('Gerar link de assinatura', (close) => {
      const out = h('div');
      const form = h('form',
        h('p.muted.small', { style: { marginBottom: '1rem' } }, 'Gerar um novo link cancela o anterior. O link aparece só agora: copie ou envie pelo WhatsApp.'),
        h('div.grid-2',
          field('Quem vai assinar', h('input', { type: 'text', name: 'signer_name', value: p.responsible_name, required: true })),
          field('E-mail (para o código)', h('input', { type: 'email', name: 'signer_email', value: p.responsible_email || '' }))),
        field('Validade do link', select('days', [7, 15, 30, 60, 90].map((n) => ({ value: n, label: `${n} dias` })), config.link_days)),
        h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Gerar link')));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        busy(form.querySelector('[type=submit]'), async () => {
          try {
            const r = await api(`/proposals/${p.id}/links`, { method: 'POST', body: formData(form) });
            const first = r.signer_name.split(/\s+/)[0];
            const msg = `Olá, ${first}! Segue a ${p.kind === 'contrato' ? 'proposta de contrato' : 'proposta'} ${da(true)} para a ${p.company_name}. Pelo link você consegue ver todos os detalhes e, se estiver de acordo, assinar direto pelo celular:\n${r.link}`;
            const phone = (p.responsible_phone || '').replace(/\D/g, '');
            clear(out,
              h('div.notice.notice-ok', icon('check'), h('span', `Link criado para ${r.signer_name}. Válido até ${r.expires_label}.`)),
              field('Link individual', h('input', { type: 'text', value: r.link, readOnly: true, onfocus: (ev) => ev.target.select() })),
              h('div.actions',
                h('button.btn.btn-light', { type: 'button', onclick: () => copyText(r.link) }, icon('copy', 16), 'Copiar link'),
                h('a.btn.btn-wa', { href: `https://wa.me/${phone ? (phone.length <= 11 ? '55' + phone : phone) : ''}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener' }, 'Enviar pelo WhatsApp'),
                h('a.btn.btn-ghost', { href: r.link, target: '_blank', rel: 'noopener' }, 'Abrir')));
            form.remove();
            refresh();
          } catch (x) { toast(x.message, 'erro'); }
        });
      });
      return h('div', form, out);
    });
  };

  const signatureCard = () => {
    const s = d.signature;
    const p = d.proposal;
    const dv = s.device || {};
    const nav = dv.navegador_informado || {};
    const rede = dv.rede || {};
    const note = s.notification;
    const docs = Object.fromEntries((s.documents || []).map((x) => [x.kind, x]));
    return h('div.card.sig-card',
      h('h3', 'Assinatura e evidências', h('span.badge.pst-aprovada', 'Aprovada')),
      h('div.sig-top',
        h('img.sig-img', { src: docUrl(p.id, 'assinatura'), alt: `Assinatura de ${s.signer_name}` }),
        h('dl.kv',
          h('dt', 'Protocolo'), h('dd', h('b', s.protocol)),
          h('dt', 'Signatário'), h('dd', `${s.signer_name} · CPF ${s.cpf_masked}`),
          h('dt', 'Data e hora'), h('dd', `${s.signed_at_label} (Brasília)`),
          h('dt', 'Valor aprovado'), h('dd', s.amount_label))),
      h('div.doc-buttons',
        DOCS.map(([k, label]) => h('a.btn.btn-light.btn-sm', { href: docUrl(p.id, k, true) }, icon('download', 16), label, docs[k] ? null : ' (gerar)')),
        h('a.btn.btn-ghost.btn-sm', { href: `${BASE}/api/proposals/${p.id}/versions/${s.version_id}/baixar` }, icon('download', 16), 'HTML aprovado'),
        h('a.btn.btn-ghost.btn-sm', { href: docUrl(p.id, 'evidencias') }, icon('download', 16), 'Evidências (JSON)')),
      h('details',
        h('summary', 'Ver todas as evidências'),
        h('dl.kv.kv-wide',
          h('dt', 'Transação'), h('dd.mono', s.id),
          h('dt', 'IP público'), h('dd', s.ip),
          h('dt', 'Navegador'), h('dd.small', s.user_agent || '—'),
          h('dt', 'Aplicativo'), h('dd', dv.aplicativo_detectado || 'Navegador do aparelho'),
          h('dt', 'Aparelho'), h('dd', [nav.plataforma, nav.tela && `tela ${nav.tela}`, nav.janela && `janela ${nav.janela}`, nav.orientacao, nav.idioma, nav.fuso_horario].filter(Boolean).join(' · ') || '—'),
          h('dt', 'Assinou com'), h('dd', { touch: 'Dedo (toque)', pen: 'Caneta digital', mouse: 'Mouse' }[dv.entrada_assinatura] || '—'),
          h('dt', 'Rede'), h('dd', [rede.cidade, rede.regiao, rede.pais, rede.provedor].filter(Boolean).join(' · ') || '—'),
          h('dt', 'Código'), h('dd', s.verification ? `Confirmado (${s.verification.destino})` : 'Não exigido'),
          h('dt', 'Texto aceito'), h('dd.small', s.agreement_text),
          h('dt', 'SHA-256 documento'), h('dd.mono', s.document_sha256),
          h('dt', 'SHA-256 assinatura'), h('dd.mono', s.signature_sha256),
          h('dt', 'SHA-256 evidências'), h('dd.mono', s.evidence_sha256),
          (s.documents || []).map((x) => [h('dt', `SHA-256 ${x.kind}`), h('dd.mono', x.sha256)]),
          h('dt', 'Guarda até'), h('dd', fmtStamp(s.retain_until)))),
      h('div.notice', { class: note?.sent_at ? 'notice-ok' : 'notice-warn', style: { marginTop: '1rem', marginBottom: 0 } },
        icon(note?.sent_at ? 'check' : 'alert'),
        h('span', note?.sent_at ? `E-mail de aprovação enviado para ${note.sent_to} em ${fmtStamp(note.sent_at)}.` : `E-mail de aprovação não enviado${note?.last_error ? `: ${note.last_error}` : '.'}`),
        h('button.link-btn', { type: 'button', style: { marginLeft: 'auto' }, onclick: (e) => action(e.currentTarget, 'notificar', 'E-mail enviado.') }, note?.sent_at ? 'Reenviar' : 'Tentar de novo')));
  };

  const historyCard = () => h('details.card', { open: !d.signature },
    h('summary', 'Histórico', h('span.muted.small', `${d.events.length} registro(s)`)),
    h('ul.hist', d.events.map((e) => h('li',
      h('span', EVENT[e.kind] || e.kind, e.detail ? h('span.muted', ` · ${e.detail.length > 120 ? e.detail.slice(0, 120) + '…' : e.detail}`) : null),
      h('small', [fmtStamp(e.created_at), e.user_name, e.ip && !e.user_name ? `IP ${e.ip}` : null].filter(Boolean).join(' · '))))));

  d = await api(`/proposals/${id}`);
  clear(main, C.head, h('div.prop-grid', C.main, C.side));
  renderAll();
}
