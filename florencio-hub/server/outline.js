// Extrai o texto estruturado (títulos, parágrafos, listas) do HTML de uma proposta, para montar o PDF.
// Usa o HTMLRewriter nativo do Workers (rápido e sem dependências).

const BLOCK = {
  h1: 'h1', h2: 'h2', h3: 'h3', h4: 'h3', h5: 'h3', h6: 'h3', p: 'p', li: 'li', dt: 'h3', dd: 'p',
  blockquote: 'p', figcaption: 'small', td: 'p', th: 'h3', caption: 'small', div: 'p', section: 'p',
  article: 'p', header: 'p', footer: 'p', main: 'p', aside: 'p', ul: 'p', ol: 'p', table: 'p', tr: 'p', body: 'p',
};
const SKIP_TAGS = new Set(['head', 'script', 'style', 'svg', 'noscript', 'template', 'button', 'form', 'nav', 'select',
  'option', 'dialog', 'iframe', 'object', 'canvas', 'video', 'audio', 'textarea', 'title', 'picture', 'map']);
// Elementos de interface que não fazem parte do conteúdo da proposta (botões, avisos dinâmicos, abas).
const SKIP_CLASS = /(^|\s)(approval-note|approve-btn|btn|pill|tabs|tab|padActions|no-pdf|sr-only|visually-hidden)(\s|$)/;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bull: '•', middot: '·', copy: '©', reg: '®', ordm: 'º', ordf: 'ª', deg: '°', sect: '§', euro: '€',
  aacute: 'á', agrave: 'à', acirc: 'â', atilde: 'ã', eacute: 'é', ecirc: 'ê', iacute: 'í', oacute: 'ó', ocirc: 'ô', otilde: 'õ', uacute: 'ú', ccedil: 'ç',
  Aacute: 'Á', Agrave: 'À', Acirc: 'Â', Atilde: 'Ã', Eacute: 'É', Ecirc: 'Ê', Iacute: 'Í', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Uacute: 'Ú', Ccedil: 'Ç', uuml: 'ü' };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return ''; }
    }
    return ENTITIES[e] ?? m;
  });
}

export async function extractOutline(bytes) {
  const blocks = [];
  const stack = []; // { skip, type }
  let skipDepth = 0;
  let cur = null;

  const flush = () => {
    if (!cur) return;
    const s = decodeEntities(cur.s).replace(/\s+/g, ' ').trim();
    if (s && !(blocks.length && blocks[blocks.length - 1].s === s && blocks[blocks.length - 1].t === cur.t)) blocks.push({ t: cur.t, s });
    cur = null;
  };
  const currentType = () => {
    for (let i = stack.length - 1; i >= 0; i--) if (stack[i].type) return stack[i].type;
    return 'p';
  };

  const rewriter = new HTMLRewriter()
    .on('*', {
      element(el) {
        const tag = el.tagName.toLowerCase();
        if (tag === 'body') { skipDepth = 0; stack.length = 0; }
        const cls = el.getAttribute('class') || '';
        const skip = SKIP_TAGS.has(tag) || el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true'
          || el.getAttribute('role') === 'status' || el.hasAttribute('aria-live') || el.getAttribute('data-pdf') === 'omit' || SKIP_CLASS.test(cls);
        if (VOID.has(tag)) {
          if (tag === 'br' && !skipDepth && cur) cur.s += ' ';
          return;
        }
        let type = null;
        if (BLOCK[tag]) type = BLOCK[tag];
        if (/(^|\s)(eyebrow|num|status|kicker)(\s|$)/.test(cls)) type = 'label';
        else if (/(^|\s)(caption|note|small)(\s|$)/.test(cls)) type = 'small';
        if ((tag === 'strong' || tag === 'b') && stack.some((x) => x.price)) type = 'big';
        const entry = { skip, type, price: /(^|\s)price(\s|$)/.test(cls) };
        if (type && !skipDepth) flush();
        // Elementos em linha que costumam aparecer em blocos separados na tela (ex.: <strong>Essence</strong><small>Renda…</small>).
        else if (!skipDepth && cur && /\S$/.test(cur.s)) {
          if (tag === 'small') cur.s += ' · ';
          else if (['strong', 'b', 'span', 'label', 'em', 'i', 'a'].includes(tag)) cur.s += ' ';
        }
        stack.push(entry);
        if (skip) skipDepth++;
        try {
          el.onEndTag(() => {
            const i = stack.lastIndexOf(entry);
            if (i < 0) return;
            for (const removed of stack.splice(i)) if (removed.skip) skipDepth = Math.max(0, skipDepth - 1);
            if (type && !skipDepth) flush();
          });
        } catch { /* elemento sem tag de fechamento */ }
      },
    })
    .onDocument({
      text(t) {
        if (skipDepth || !t.text) return;
        if (!cur) cur = { t: currentType(), s: '' };
        cur.s += t.text;
      },
    });

  await rewriter.transform(new Response(bytes, { headers: { 'content-type': 'text/html; charset=utf-8' } })).arrayBuffer();
  flush();
  return blocks.slice(0, 3000).map((b) => ({ t: b.t, s: b.s.slice(0, 4000) }));
}
