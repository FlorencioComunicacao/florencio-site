// Apresentações: cartão na ficha do cliente e página de cada apresentação (versões, link privado, arquivo).
import { api, ApiError } from '../api.js';
import { h, clear, icon, href, field, formData, busy, modal, toast, confirmDialog, copyText, fmtStamp, fmtSize, BASE } from '../ui.js';
import { isAdmin } from '../state.js';

const br = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const period = (p) => (p.period_start ? (p.period_end ? `${br(p.period_start)} a ${br(p.period_end)}` : `desde ${br(p.period_start)}`) : '');
const slugify = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

// Envia os arquivos. Se a versão do cliente tiver sinais de conteúdo interno, pergunta antes de publicar.
async function send(path, data) {
  const post = async () => {
    let res;
    try { res = await fetch(`${BASE}/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'x-fh': '1' }, body: data }); } catch { throw new ApiError(0, null); }
    const out = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, out);
    return out;
  };
  try { return await post(); } catch (x) {
    if (x.status !== 422 || !x.data.signs) throw x;
    if (!await confirmDialog('Conferir a versão do cliente', `O arquivo que o cliente vai abrir tem ${x.data.signs.join(', ')}. Publicar mesmo assim?`, 'Publicar assim', true)) return null;
    data.set('confirm', '1');
    return post();
  }
}

const fileInputs = (first) => [
  field('Versão do cliente (.html)', h('input', { type: 'file', name: 'client', accept: '.html,.htm,text/html', required: first }), 'É a que abre no link. Sem CSVs, botões internos ou dados só da agência.'),
  field('Versão completa da agência (.html, opcional)', h('input', { type: 'file', name: 'internal', accept: '.html,.htm,text/html' }), 'Fica só no Hub, para a equipe.'),
  field('Imagem de compartilhamento (opcional)', h('input', { type: 'file', name: 'cover', accept: 'image/jpeg,image/png' }), 'Aparece na prévia do WhatsApp. JPG ou PNG, 1200 × 630.'),
];

// ---------- Cartão na ficha do cliente ----------
export function presentationsCard(clientId) {
  const card = h('div.card');
  const admin = isAdmin();
  const load = async () => {
    let list = [];
    try { ({ presentations: list } = await api(`/presentations?client=${clientId}`)); } catch (x) { clear(card, h('h3', 'Apresentações'), h('p.small.muted', x.message)); return; }
    clear(card,
      h('h3', 'Apresentações', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => newModal(clientId, list) }, icon('plus', 16), 'Apresentação') : null),
      list.length ? h('div.rowlist', list.map((p) => h('div',
        h('a.r-main', { href: href(`apresentacoes/${p.id}`) }, h('b', p.title),
          h('small', [period(p), p.archived ? 'arquivada' : p.links ? `link ativo · ${p.views} ${p.views === 1 ? 'abertura' : 'aberturas'}` : 'sem link ativo'].filter(Boolean).join(' · '))),
        h('a.btn.btn-ghost.btn-sm', { href: href(`apresentacoes/${p.id}`) }, 'Abrir'))))
        : h('p.small.muted', 'Publique uma apresentação em HTML e envie ao cliente por um link privado, que você pode desativar quando quiser.'));
  };
  load();
  return card;
}

function newModal(clientId, list) {
  modal('Nova apresentação', (close) => {
    const title = h('input', { type: 'text', name: 'title', required: true, maxLength: 160, placeholder: 'Ex.: Planejamento Estratégico 2027' });
    const slug = h('input', { type: 'text', name: 'slug', maxLength: 60, placeholder: 'planejamento-2027' });
    let typed = false;
    slug.addEventListener('input', () => { typed = true; });
    title.addEventListener('input', () => { if (!typed) slug.value = slugify(title.value); });
    const known = list[0]?.client_slug;
    const form = h('form',
      field('Título', title),
      field('Descrição', h('textarea', { name: 'description', rows: 2, maxLength: 300, placeholder: 'Aparece na prévia do link no WhatsApp.' })),
      h('div.grid-2', field('Início do período', h('input', { type: 'date', name: 'period_start' })), field('Fim do período', h('input', { type: 'date', name: 'period_end' }))),
      known ? null : field('Endereço do cliente', h('input', { type: 'text', name: 'client_slug', maxLength: 60, placeholder: 'Ex.: catanho' }), 'Parte do link. Vale para todas as apresentações deste cliente.'),
      field('Endereço da apresentação', slug),
      fileInputs(true),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Publicar no Hub')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const r = await send(`/clients/${clientId}/presentations`, new FormData(form));
          if (!r) return;
          close(); toast('Apresentação publicada no Hub.');
          const a = h('a', { href: href(`apresentacoes/${r.id}`) }); document.body.append(a); a.click(); a.remove();
        } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  }, { sticky: true });
}

// ---------- Página da apresentação ----------
export async function detail(main, { id }) {
  let d = await api(`/presentations/${id}`);
  const admin = isAdmin();
  const params = new URLSearchParams(location.search);
  let version = '';
  let kind = params.get('versao') === 'interna' ? 'interna' : 'cliente';
  main.classList.add('plan-main');
  const reload = async () => { d = await api(`/presentations/${id}`); render(); };
  const patch = async (body, msg, btn) => busy(btn, async () => {
    try { await api(`/presentations/${id}`, { method: 'PATCH', body }); toast(msg); await reload(); } catch (x) { toast(x.message, 'erro'); }
  });

  const settings = () => modal('Editar apresentação', (close) => {
    const p = d.presentation;
    const form = h('form',
      field('Título', h('input', { type: 'text', name: 'title', required: true, maxLength: 160, value: p.title })),
      field('Descrição', h('textarea', { name: 'description', rows: 2, maxLength: 300 }, p.description)),
      h('div.grid-2', field('Início do período', h('input', { type: 'date', name: 'period_start', value: p.period_start || '' })), field('Fim do período', h('input', { type: 'date', name: 'period_end', value: p.period_end || '' }))),
      field('Endereço da apresentação', h('input', { type: 'text', name: 'slug', maxLength: 60, required: true, value: p.slug }), 'Se mudar, os links já enviados deixam de abrir até você reenviar.'),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try { await api(`/presentations/${id}`, { method: 'PATCH', body: formData(form) }); close(); toast('Salvo.'); await reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });

  const newVersion = () => modal('Nova versão', (close) => {
    const form = h('form',
      h('p.small.muted', 'O link já enviado continua o mesmo e passa a abrir a versão nova. Envie só o que mudou.'),
      fileInputs(false),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Publicar versão')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (![...form.querySelectorAll('[type=file]')].some((i) => i.files.length)) { toast('Escolha pelo menos um arquivo.', 'erro'); return; }
      busy(form.querySelector('[type=submit]'), async () => {
        try { if (!await send(`/presentations/${id}/files`, new FormData(form))) return; close(); toast('Versão publicada.'); version = ''; await reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  }, { sticky: true });

  const shareCard = () => {
    const p = d.presentation;
    const active = d.links.filter((l) => !l.revoked_at);
    const old = d.links.length - active.length;
    const create = async (e) => busy(e.currentTarget, async () => {
      try { const r = await api(`/presentations/${id}/links`, { method: 'POST', body: {} }); await copyText(r.url).catch(() => {}); toast('Link criado e copiado.'); await reload(); } catch (x) { toast(x.message, 'erro'); }
    });
    return h('div.card',
      h('h3', 'Link privado', admin && !p.archived && active.length ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: create }, icon('plus', 16), 'Outro link') : null),
      p.archived ? h('p.small.muted', 'Arquivada: nenhum link abre. Reative para compartilhar de novo.') : null,
      !active.length && !p.archived ? [h('p.small.muted', 'Só quem tem o link abre a apresentação. Ela não aparece em buscadores.'),
        admin ? h('button.btn.btn-primary', { type: 'button', onclick: create }, icon('link', 18), 'Criar link') : null] : null,
      active.map((l) => h('div.pres-link',
        h('div.linkbox', h('input', { type: 'text', readOnly: true, value: l.url, 'aria-label': 'Link da apresentação', onclick: (e) => e.target.select() }),
          h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: async () => { await copyText(l.url); toast('Link copiado.'); } }, icon('copy', 16), 'Copiar')),
        h('p.small.muted', `${l.views ? `${l.views} ${l.views === 1 ? 'abertura' : 'aberturas'}, a última ${fmtStamp(l.last_viewed_at)}` : 'Ainda não aberto'} · criado ${fmtStamp(l.created_at)}`),
        h('div.tools',
          h('a.btn.btn-ghost.btn-sm', { href: l.url, target: '_blank', rel: 'noopener' }, 'Abrir como cliente'),
          h('a.btn.btn-ghost.btn-sm', { href: `https://wa.me/?text=${encodeURIComponent(`${p.title}\n${l.url}`)}`, target: '_blank', rel: 'noopener' }, 'Enviar no WhatsApp'),
          admin ? h('button.btn.btn-ghost.btn-sm.btn-del', { type: 'button', onclick: async (e) => {
            const btn = e.currentTarget;
            if (!await confirmDialog('Desativar link', 'Quem tem este link não abre mais a apresentação. Para compartilhar de novo, crie outro link.', 'Desativar', true)) return;
            await busy(btn, async () => { try { await api(`/presentation-links/${l.id}/revoke`, { method: 'POST', body: {} }); toast('Link desativado.'); await reload(); } catch (x) { toast(x.message, 'erro'); } });
          } }, 'Desativar') : null))),
      old ? h('p.small.muted', `${old} ${old === 1 ? 'link desativado' : 'links desativados'} antes.`) : null);
  };

  const versionsCard = () => h('div.card',
    h('h3', 'Versões', admin ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: newVersion }, icon('upload', 16), 'Nova versão') : null),
    h('div.rowlist', d.versions.map((v) => h('div',
      h('span.r-main', h('b', `Versão ${v.number}`), h('small', `${fmtStamp(v.created_at)}${v.user_name ? ' · ' + v.user_name : ''} · ${fmtSize(v.client_size)}`)),
      h('span.tools',
        v.current ? h('span.badge.imp-novo', 'No ar') : admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: (e) => patch({ current_version_id: v.id }, `Versão ${v.number} no ar.`, e.currentTarget) }, 'Usar esta') : null,
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { version = v.id; if (!v.has_internal) kind = 'cliente'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, 'Ver'))))));

  const render = () => {
    const p = d.presentation;
    const shown = d.versions.find((v) => v.id === (version || p.current_version_id)) || d.versions[0];
    const src = `${BASE}/api/presentations/${p.id}/ver?tipo=${kind}&v=${shown.id}`;
    const tab = (k, label) => h(`button${kind === k ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(kind === k), onclick: () => { kind = k; render(); } }, label);
    clear(main,
      h('a.back', { href: href(`clientes/${p.client_id}`) }, icon('left', 16), p.client_name),
      h('div.plan-head',
        h('div', h('h1.page-title', p.title),
          h('p.small.muted', [period(p), `versão ${shown.number}${shown.current ? '' : ' (não está no ar)'}`, p.archived ? 'arquivada' : null].filter(Boolean).join(' · ')),
          p.description ? h('p.small.muted', p.description) : null),
        h('div.tools',
          shown.has_internal ? h('div.seg', { role: 'group', 'aria-label': 'Versão exibida' }, tab('cliente', 'Cliente'), tab('interna', 'Agência')) : null,
          h('a.btn.btn-ghost.btn-sm', { href: src, target: '_blank', rel: 'noopener' }, 'Tela inteira'),
          admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: settings }, 'Editar') : null,
          admin ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: async (e) => {
            const btn = e.currentTarget;
            if (!p.archived && !await confirmDialog('Arquivar apresentação', 'Os links param de abrir enquanto ela estiver arquivada. Você pode reativar depois.', 'Arquivar')) return;
            patch({ archived: !p.archived }, p.archived ? 'Apresentação reativada.' : 'Apresentação arquivada.', btn);
          } }, p.archived ? 'Reativar' : 'Arquivar') : null)),
      // O isolamento vem do cabeçalho CSP "sandbox" da própria página (sem acesso à sessão do Hub).
      h('iframe.plan-frame.pres-frame', { src, title: p.title, referrerpolicy: 'no-referrer', allow: 'fullscreen', sandbox: 'allow-scripts allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox' }),
      h('div.two-col', { style: { marginTop: '1rem' } }, shareCard(), versionsCard()));
  };
  render();
}
