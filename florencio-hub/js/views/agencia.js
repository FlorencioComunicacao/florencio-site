// Configurações da agência: nome, contato, cores e símbolo desta cópia do Hub.
// Só a administradora vê. O que fica salvo aparece no Hub, nas propostas, nas apresentações e nos e-mails.
import { api } from '../api.js';
import { h, clear, icon, field, select, busy, toast } from '../ui.js';
import { agency, setAgency } from '../agencia.js';

const HEX = /^#[0-9a-f]{6}$/i;
const LOGO_MAX = 150 * 1024;

export default async function agenciaView(main) {
  const { agencia } = await api('/agencia');
  const a = { ...agencia };
  let dirty = false;
  const touch = () => { dirty = true; preview(); };

  const input = (name, attrs = {}) => {
    const el = h('input', { type: 'text', name, value: a[name] || '', ...attrs });
    el.addEventListener('input', () => { a[name] = el.value; touch(); });
    return el;
  };

  // Cores: seletor + código
  const color = (name, label, hint) => {
    const hex = h('input', { type: 'text', value: a[name], maxLength: 7, 'aria-label': `${label} (código)`, spellcheck: false });
    const pick = h('input', { type: 'color', value: a[name], 'aria-label': label });
    const set = (v) => { if (!HEX.test(v)) return; a[name] = v.toLowerCase(); pick.value = v; hex.value = v.toLowerCase(); touch(); };
    pick.addEventListener('input', () => set(pick.value));
    hex.addEventListener('change', () => set(hex.value.startsWith('#') ? hex.value : '#' + hex.value));
    return h('label.mk-color', pick, h('span', h('b', label), hex, hint ? h('small.muted', hint) : null));
  };

  // Símbolo: a flor só aparece para quem já usa (é o símbolo da Florêncio)
  const symbols = [
    ...(a.simbolo === 'flor' ? [{ value: 'flor', label: 'Flor (símbolo atual)' }] : []),
    { value: 'logo', label: 'Logo enviado' },
    { value: 'inicial', label: 'Inicial do nome' },
  ];
  const symSel = select('simbolo', symbols, a.simbolo);
  symSel.addEventListener('change', () => { a.simbolo = symSel.value; touch(); });

  const logoBox = h('div.ag-logo');
  const fileIn = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try {
      a.logo = await shrinkLogo(f);
      a.simbolo = 'logo';
      if (![...symSel.options].some((o) => o.value === 'logo')) symSel.append(h('option', { value: 'logo' }, 'Logo enviado'));
      symSel.value = 'logo';
      touch();
    } catch (e) { toast(e.message, 'erro'); }
  });
  const drawLogo = () => clear(logoBox,
    a.logo ? h('img', { src: a.logo, alt: 'Logo da agência' }) : h('span.muted.small', 'Nenhum logo enviado.'),
    h('div.ag-logo-act',
      h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => fileIn.click() }, icon('upload', 16), a.logo ? 'Trocar logo' : 'Enviar logo'),
      a.logo ? h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { a.logo = ''; if (a.simbolo === 'logo') { a.simbolo = 'inicial'; symSel.value = 'inicial'; } touch(); } }, 'Remover') : null));

  // Prévia do topo e do botão, com as cores escolhidas
  const prev = h('div.ag-preview');
  function preview() {
    drawLogo();
    const mark = a.simbolo === 'logo' && a.logo ? h('img', { src: a.logo, alt: '', style: { height: '34px' } })
      : a.simbolo === 'flor' ? h('span.ag-flor', { style: { color: a.destaque } }, '✿')
        : h('span.ag-ini', { style: { background: a.destaque, color: a.cor } }, (a.curto || a.nome || '?').trim().charAt(0).toUpperCase());
    clear(prev,
      h('div.ag-prev-top', { style: { background: mixDark(a.cor) } }, mark, h('b', { style: { color: '#F7F5F1' } }, a.hub || `${a.curto || 'Agência'} Hub`)),
      h('div.ag-prev-body',
        h('p.small', `Assim aparece para o cliente: "Peça um novo link ${a.genero === 'o' ? 'ao' : 'à'} ${a.curto || 'agência'}", "Tarefas ${a.genero === 'o' ? 'do' : 'da'} ${a.curto || 'agência'}".`),
        h('span.ag-prev-btn', { style: { background: a.cor } }, 'Botão principal'),
        h('span.ag-prev-chip', { style: { background: a.destaque, color: a.cor } }, 'Destaque')));
  }

  const form = h('form.ag-form',
    h('section.card',
      h('h2.section-title', 'Nome'),
      field('Nome da agência', input('nome', { required: true, maxLength: 80 }), 'Como aparece nas propostas, apresentações e e-mails. Ex.: Horizonte Comunicação.'),
      h('div.grid-2',
        field('Nome curto', input('curto', { maxLength: 30 }), 'Usado nas frases do dia a dia. Ex.: Horizonte.'),
        field('Como falar do nome', (() => {
          const s = select('genero', [{ value: 'a', label: `"da ${a.curto || 'Agência'}", "à ${a.curto || 'Agência'}"` }, { value: 'o', label: `"do ${a.curto || 'Studio'}", "ao ${a.curto || 'Studio'}"` }], a.genero);
          s.addEventListener('change', () => { a.genero = s.value; touch(); });
          return s;
        })())),
      h('div.grid-2',
        field('Nome do Hub', input('hub', { maxLength: 40, placeholder: `${a.curto || 'Agência'} Hub` }), 'Aparece no topo, na aba do navegador e no app do celular.'),
        field('Frase da agência', input('slogan', { maxLength: 90 }), 'Opcional. Vai no cabeçalho dos PDFs das propostas assinadas.'))),
    h('section.card',
      h('h2.section-title', 'Contato'),
      h('p.small.muted', 'Aparece nas páginas de proposta e de apresentação e no aviso de privacidade.'),
      h('div.grid-2',
        field('WhatsApp', input('whatsapp', { inputmode: 'tel', maxLength: 20, placeholder: '5517999998888' }), 'Com DDI e DDD, só números.'),
        field('E-mail de contato', input('email', { type: 'email', maxLength: 120 }))),
      field('Site', input('site', { type: 'url', maxLength: 200, placeholder: 'https://' }))),
    h('section.card',
      h('h2.section-title', 'Marca'),
      h('div.mk-colors', color('cor', 'Cor principal', 'Topo, botões e cabeçalho dos PDFs.'), color('destaque', 'Cor de destaque', 'Símbolo, detalhes e marcações.')),
      h('div.grid-2', field('Símbolo', symSel), h('div.field', h('span.field-label', 'Logo'), logoBox, fileIn)),
      h('h3.small.muted', { style: { margin: '1rem 0 .5rem' } }, 'Prévia'),
      prev),
    h('div.mk-bar', h('button.btn.btn-primary', { type: 'submit' }, icon('check', 18), 'Salvar configurações')));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    busy(form.querySelector('[type=submit]'), async () => {
      try {
        const r = await api('/agencia', { method: 'PUT', body: a });
        dirty = false;
        setAgency(r.agencia);
        toast('Configurações salvas. Atualizando o Hub…');
        setTimeout(() => location.reload(), 700); // cores, símbolo e textos entram na tela inteira
      } catch (x) { toast(x.message, 'erro'); }
    });
  });

  const onLeave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onLeave);
  clear(main,
    h('div.appr-head', h('div.eyebrow', 'Configurações'), h('h1', 'Configurações da agência'),
      h('p.muted', 'O nome, o contato e a marca que aparecem no Hub, para a equipe e para os clientes.')),
    agencia.configurada ? null : h('div.notice', icon('alert', 18), 'Esta cópia do Hub ainda está com os dados de exemplo. Preencha e salve.'),
    form);
  preview();
  document.title = `Configurações · ${agency.hub}`;
  return () => window.removeEventListener('beforeunload', onLeave);
}

// Cor bem escura derivada da principal (fundo do topo), igual ao servidor.
function mixDark(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) * .28);
  return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

// Reduz o logo para no máximo 512 px e até 150 KB (fica guardado junto das configurações).
async function shrinkLogo(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Use um logo PNG, JPG ou WebP.');
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não foi possível ler a imagem.')); i.src = URL.createObjectURL(file); });
  for (const side of [512, 384, 256, 192]) {
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * k)); cv.height = Math.max(1, Math.round(img.naturalHeight * k));
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    for (const [type, q] of [['image/png'], ['image/webp', .9], ['image/webp', .75]]) {
      const url = cv.toDataURL(type, q);
      if (url.startsWith('data:' + type) && url.length <= LOGO_MAX) { URL.revokeObjectURL(img.src); return url; }
    }
  }
  URL.revokeObjectURL(img.src);
  throw new Error('O logo ficou grande demais. Use uma imagem mais simples ou menor.');
}
