// Entregas do mês por cliente: previstas, em produção, aprovadas e publicadas.
import { api } from '../api.js';
import { h, clear, icon, href, field, formData, busy, modal, toast, todaySP, monthName, empty } from '../ui.js';
import { loadBoot } from '../state.js';
import { contentRow } from './common.js';

const COLS = [
  ['previstas', 'Previstas'],
  ['producao', 'Em produção'],
  ['aprovadas', 'Aprovadas'],
  ['publicadas', 'Publicadas'],
];

export default async function entregas(main) {
  await loadBoot();
  let month = todaySP().slice(0, 7);
  let open = null; // { client, col }
  const body = h('div');
  const monthInput = h('input', { type: 'month', value: month, 'aria-label': 'Mês', style: { width: 'auto' } });
  monthInput.addEventListener('change', () => { if (monthInput.value) { month = monthInput.value; open = null; load(); } });
  const step = (n) => {
    const [y, m] = month.split('-').map(Number);
    month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    monthInput.value = month; open = null; load();
  };

  const load = async () => {
    const data = await api(`/deliveries?mes=${month}`);
    const [y, m] = month.split('-').map(Number);
    if (!data.rows.length) return clear(body, empty('Nenhum cliente ativo.'));
    const table = h('table',
      h('thead', h('tr', h('th', 'Cliente'), h('th', 'Contratado'), COLS.map(([, l]) => h('th', { style: { textAlign: 'center' } }, l)))),
      h('tbody', data.rows.map((r) => {
        const quota = r.client.scope_type === 'pacote' ? r.client.monthly_quota : 0;
        const pct = quota ? Math.min(100, Math.round((r.publicadas.length / quota) * 100)) : 0;
        return h('tr',
          h('td', h('a', { href: href(`clientes/${r.client.id}`) }, r.client.name)),
          h('td', quota ? h('div', h('span.quota', `${r.publicadas.length} de ${quota} publicadas`), h('div.bar', h('i', { style: { width: pct + '%' } }))) : h('span.quota', 'Flexível')),
          COLS.map(([k]) => h('td.num', h(`button.numbtn${r[k].length ? '' : '.zero'}${open?.client === r.client.id && open?.col === k ? '.on' : ''}`, {
            type: 'button', 'aria-label': `${r.client.name}: ${r[k].length} ${k}`,
            onclick: () => { open = open?.client === r.client.id && open?.col === k ? null : { client: r.client.id, col: k }; load(); },
          }, r[k].length))));
      })));
    let detail = null;
    if (open) {
      const r = data.rows.find((x) => x.client.id === open.client);
      const list = r?.[open.col] || [];
      detail = h('section', { style: { marginTop: '1.2rem' } },
        h('h2.section-title', { style: { marginBottom: '.6rem' } }, `${r.client.name} · ${COLS.find((c) => c[0] === open.col)[1]}`, h('span.count', list.length)),
        list.length ? h('div.items', list.map((c) => h('div', { style: { borderBottom: '1px solid var(--line)' } },
          contentRow(c, { reason: c.published_url ? null : (c.status === 'publicado' ? 'Sem link da publicação' : null) }),
          c.status === 'publicado' ? h('div', { style: { padding: '0 1rem .7rem 4.7rem', fontSize: '.85rem' } },
            c.published_url ? h('a', { href: c.published_url, target: '_blank', rel: 'noopener' }, 'Abrir publicação') : null, ' ',
            h('button.link-btn', { type: 'button', onclick: () => linkModal(c, load) }, c.published_url ? 'editar link' : 'registrar link')) : null)))
          : h('div.empty-line', 'Nada aqui.'));
    }
    clear(body,
      h('p.muted', { style: { marginBottom: '.8rem' } }, `Conteúdos com publicação prevista em ${monthName(m)} de ${y}.`),
      h('div.table-wrap', table), detail);
  };

  clear(main,
    h('div.page-head',
      h('div', h('div.eyebrow', 'Resumo mensal'), h('h1.page-title', 'Entregas')),
      h('div.tools',
        h('button.icon-btn', { type: 'button', 'aria-label': 'Mês anterior', onclick: () => step(-1) }, icon('left')),
        monthInput,
        h('button.icon-btn', { type: 'button', 'aria-label': 'Próximo mês', onclick: () => step(1) }, icon('right')))),
    body);
  await load();
}

function linkModal(c, reload) {
  modal('Link da publicação', (close) => {
    const form = h('form',
      h('p.muted.small', { style: { marginBottom: '1rem' } }, c.title),
      field('Link', h('input', { type: 'url', name: 'published_url', value: c.published_url || '', placeholder: 'https://www.instagram.com/p/…', required: true })),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try { await api(`/contents/${c.id}`, { method: 'PATCH', body: formData(form) }); toast('Link salvo.'); close(); reload(); } catch (x) { toast(x.message, 'erro'); }
      });
    });
    return form;
  });
}
