// Experiência do cliente: materiais liberados e aprovação pelo celular.
import { api, mediaUrl } from '../api.js';
import { h, clear, icon, href, modal, toast, busy, flower, confirmDialog, FORMAT, NETWORK, fmtDateTime, fmtStamp, firstName } from '../ui.js';
import { state, go, isTeam } from '../state.js';
import { viewer, videoLink } from './viewer.js';
import { clientPlansSection } from './planos.js';
import { homeSection as agendaSection } from './agenda.js';
import { noticeCard } from '../avisos.js';
import { agency, da, Art, art } from '../agencia.js';

const LABEL = { pendente: 'Para aprovar', aprovado: 'Aprovado', ajustes: 'Ajuste pedido', substituida: 'Substituído' };

export async function home(main) {
  const [{ items }, plans, agendaBox] = await Promise.all([api('/client/items'), clientPlansSection(), agendaSection()]);
  const pending = items.filter((i) => i.status === 'pendente');
  const done = items.filter((i) => i.status !== 'pendente');
  const card = (i) => h('a.citem', { href: href(`aprovar/${i.version_id}`) },
    h('span.thumb', i.thumb_id ? h('img', { src: mediaUrl(i.thumb_id), alt: '' }) : icon(i.has_video ? 'play' : 'file', 24)),
    h('span', { style: { minWidth: 0 } },
      h('b', i.title),
      h('span.meta',
        i.profile ? h('span.ptag', h('i', { style: { background: i.profile.color } }), i.profile.name) : null,
        h('span', FORMAT[i.format] || ''),
        i.publish_at ? h('span', fmtDateTime(i.publish_at)) : null),
      h('span.meta', { style: { marginTop: '.35rem' } }, h(`span.badge.st-${i.status}`, LABEL[i.status]))));
  clear(main,
    h('div.appr-head',
      h('div.eyebrow', state.client?.name || ''),
      h('h1', `Olá, ${firstName(state.user.name)}`),
      h('p.muted', { style: { marginTop: '.3rem' } }, pending.length ? `Você tem ${pending.length} conteúdo${pending.length > 1 ? 's' : ''} para aprovar.` : 'Nada aguardando sua aprovação agora.')),
    noticeCard('cliente'),
    agendaBox,
    plans,
    pending.length ? h('section',
      h('h2.section-title', { style: { margin: '1rem 0 .6rem', justifyContent: 'space-between' } }, 'Para aprovar',
        pending.length > 1 ? h('button.btn.btn-ok.btn-sm', { type: 'button', onclick: (e) => approveAll(e.currentTarget, pending, () => home(main)) }, icon('check', 16), `Aprovar todos (${pending.length})`) : null),
      pending.map(card)) : h('div.empty', flower(36), h('p', `Quando ${art()} enviar um conteúdo, ele aparece aqui.`)),
    done.length ? h('section', h('h2.section-title', { style: { margin: '1.6rem 0 .6rem' } }, 'Já vistos'), done.map(card)) : null);
}

// Aprova vários conteúdos de uma vez (cada um vira uma aprovação registrada, como se fosse aprovado individualmente).
async function approveAll(btn, list, done) {
  const ok = await confirmDialog(`Aprovar ${list.length} conteúdos?`,
    `Você confirma que viu e aprova: ${list.map((i) => '“' + i.title + '”').join(', ')}. Se quiser ajustar algum, abra o conteúdo e peça o ajuste antes.`, 'Aprovar todos');
  if (!ok) return;
  await busy(btn, async () => {
    let n = 0;
    for (const i of list) {
      try { await api(`/versions/${i.version_id}/decision`, { method: 'POST', body: { decision: 'aprovar' } }); n++; } catch { /* segue com os outros */ }
    }
    toast(n === list.length ? 'Tudo aprovado. Obrigado!' : `${n} de ${list.length} aprovados. Tente de novo os que faltaram.`, n === list.length ? undefined : 'erro');
    done();
  });
}

export async function approval(main, { id }) {
  const data = await api(`/versions/${id}`);
  const v = data.version;
  const s = v.snapshot;
  const team = isTeam();
  document.title = `${s.title} · ${agency.hub}`;

  const decisionBar = h('div.decision-bar', { hidden: !data.can_decide },
    h('div.in',
      h('button.btn.btn-ghost', { type: 'button', onclick: () => adjustSheet() }, 'Solicitar ajuste'),
      h('button.btn.btn-ok', { type: 'button', onclick: () => approveSheet() }, icon('check', 20), 'Aprovar conteúdo')));

  const banner = () => {
    if (v.status === 'substituida' || (data.latest_version_id !== v.id && v.status !== 'pendente')) {
      if (data.latest_version_id !== v.id) {
        return h('div.notice.notice-warn', icon('alert'), h('span', h('b', 'Esta versão foi substituída. '),
          `${Art()} enviou uma versão mais nova deste conteúdo. `,
          h('a', { href: href(`aprovar/${data.latest_version_id}`) }, 'Ver versão atual')));
      }
      return h('div.notice.notice-warn', icon('alert'), h('span', 'Esta versão não está mais aguardando aprovação.'));
    }
    if (v.status === 'aprovado') return h('div.notice.notice-ok', icon('check'), h('span', `Aprovado${v.decided_by_name ? ' por ' + v.decided_by_name : ''} em ${fmtStamp(v.decided_at)}.`));
    if (v.status === 'ajustes') return h('div.notice.notice-danger', icon('chat'), h('span', h('b', 'Ajuste solicitado: '), v.decision_note));
    if (team) return h('div.notice.notice-info', icon('alert'), h('span', 'Você está vendo como o cliente vê. Somente o cliente aprova ou pede ajustes.'));
    return null;
  };

  const ta = h('textarea', { rows: 3, placeholder: 'Escreva um comentário…', 'aria-label': 'Comentário' });
  const commentsBox = h('div.comments');
  const renderComments = (list) => clear(commentsBox, list.length ? list.map((cm) => h(`div.cmt.${cm.user_role === 'cliente' ? 'client' : 'team'}.k-${cm.kind}`,
    h('div.by', `${cm.user_role === 'cliente' ? cm.user_name : `${agency.curto} · ` + (cm.user_name || '')} · ${fmtStamp(cm.created_at)}`), h('p', cm.body))) : h('p.small.muted', 'Nenhum comentário ainda.'));
  renderComments(data.comments);

  const profile = s.profile;
  clear(main,
    team ? h('a.back', { href: data.content_id ? href(`conteudo/${data.content_id}`) : href('') }, icon('left', 16), 'Voltar ao cartão') :
      h('a.back', { href: href('') }, icon('left', 16), 'Meus conteúdos'),
    h('div.appr-head',
      h('div.eyebrow', `${FORMAT[s.format] || ''} · versão ${v.number}`),
      h('h1', s.title),
      h('div.appr-meta',
        profile ? h('span.ptag', { style: { color: 'var(--text)' } }, h('i', { style: { background: profile.color } }), `${profile.name}${profile.handle ? ' · ' + profile.handle : ''}${profile.network ? ' (' + (NETWORK[profile.network] || profile.network) + ')' : ''}`) : null,
        s.publish_at ? h('span', icon('clock', 15), ` Publicação prevista: ${fmtDateTime(s.publish_at)}`) : null)),
    banner(),
    s.media_link && !s.media.length ? videoLink(s.media_link, { cover: s.cover }) : viewer(s.media, { cover: s.cover }),
    s.media_link && s.media.length ? h('div', { style: { marginTop: '1rem' } }, videoLink(s.media_link)) : null,
    s.cover && s.media.some((m) => m.kind === 'video') ? h('details.card', { style: { marginTop: '1rem' } }, h('summary', 'Ver capa', icon('down', 18)), h('img', { src: mediaUrl(s.cover.id), alt: 'Capa', style: { borderRadius: '10px', maxHeight: '60vh', margin: '0 auto' } })) : null,
    h('div.card', { style: { marginTop: '1rem' } }, h('h3', 'Legenda'), s.caption ? captionBox(s.caption) : h('p.muted', 'Sem legenda.')),
    h('div.card', h('h3', 'Comentários'), commentsBox, ta,
      h('div.actions', { style: { marginTop: '.6rem' } }, h('button.btn.btn-light.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
        if (!ta.value.trim()) return;
        try {
          await api(`/versions/${id}/comments`, { method: 'POST', body: { body: ta.value } });
          ta.value = '';
          renderComments((await api(`/versions/${id}`)).comments);
          toast('Comentário enviado.');
        } catch (x) { toast(x.message, 'erro'); }
      }) }, 'Enviar comentário'))),
    decisionBar);

  // ---------- Decisão ----------
  let sending = false;
  const decide = async (decision, note, btn, close) => {
    if (sending) return;
    sending = true;
    await busy(btn, async () => {
      try {
        const r = await api(`/versions/${id}/decision`, { method: 'POST', body: { decision, note } });
        close();
        decisionBar.hidden = true;
        done(r.status || (decision === 'aprovar' ? 'aprovado' : 'ajustes'));
      } catch (x) {
        toast(x.message, 'erro');
        if (x.data?.superseded) setTimeout(() => go(`aprovar/${id}`, { replace: true }), 1200);
      } finally { sending = false; }
    });
  };

  const approveSheet = () => modal('Aprovar conteúdo', (close) => h('div',
    h('p', { style: { marginBottom: '1rem' } }, `Você confirma a aprovação de “${s.title}” (versão ${v.number}), com a mídia e a legenda mostradas?`),
    h('div.actions',
      h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'),
      h('button.btn.btn-ok', { type: 'button', onclick: (e) => decide('aprovar', '', e.currentTarget, close) }, icon('check', 18), 'Confirmar aprovação'))));

  const adjustSheet = () => modal('Solicitar ajuste', (close) => {
    const note = h('textarea', { rows: 5, placeholder: 'Ex.: trocar a música, corrigir o nome na legenda…', 'aria-label': 'O que você quer ajustar?' });
    const err = h('div.form-error', { hidden: true });
    return h('div', err,
      h('label.field', h('span.field-label', 'O que você quer ajustar?'), note),
      h('div.actions',
        h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Voltar'),
        h('button.btn.btn-primary', { type: 'button', onclick: (e) => {
          if (!note.value.trim()) { err.hidden = false; err.textContent = 'Conte o que você quer ajustar.'; note.focus(); return; }
          decide('ajuste', note.value, e.currentTarget, close);
        } }, 'Enviar pedido')));
  });

  const done = async (status) => {
    let next = null;
    try {
      const { items } = await api('/client/items');
      next = items.find((i) => i.status === 'pendente' && i.version_id !== id);
    } catch { /* */ }
    const ok = status === 'aprovado';
    clear(main, h('div.sheet-ok',
      h(`div.big${ok ? '' : '.adj'}`, icon(ok ? 'check' : 'chat', 36)),
      h('h2', ok ? 'Conteúdo aprovado!' : 'Pedido de ajuste enviado'),
      h('p.muted', ok ? `Obrigado! A equipe ${da()} já foi avisada no painel.` : `A equipe ${da()} vai ajustar e enviar uma nova versão para você.`),
      h('div', { style: { display: 'grid', gap: '.6rem', marginTop: '1.6rem' } },
        next ? h('a.btn.btn-primary.btn-block', { href: href(`aprovar/${next.version_id}`) }, `Próximo: ${next.title}`) : null,
        h('a.btn.btn-light.btn-block', { href: href('') }, 'Ver meus conteúdos'),
        h('a.btn.btn-ghost.btn-block', { href: href(`aprovar/${id}`) }, 'Ver esta peça novamente'))));
    window.scrollTo(0, 0);
  };
}

function captionBox(text) {
  const box = h('div.caption-box', text);
  if (text.split('\n').length > 8 || text.length > 500) {
    box.classList.add('clamp');
    const more = h('button.link-btn', { type: 'button', onclick: () => { box.classList.remove('clamp'); more.remove(); } }, 'Ler legenda completa');
    return h('div', box, more);
  }
  return box;
}
