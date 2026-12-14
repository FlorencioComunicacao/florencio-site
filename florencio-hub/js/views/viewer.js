// Visualização da peça: vídeo, imagem ou carrossel (deslizar no celular).
import { mediaUrl } from '../api.js';
import { h, icon } from '../ui.js';

export function viewer(items, { cover } = {}) {
  const list = items.filter((m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'file');
  if (!list.length) {
    return h('div.viewer', h('div.slide', h('div.nofile', cover ? h('img', { src: mediaUrl(cover.id), alt: 'Capa' }) : 'Nenhuma mídia anexada ainda.')));
  }
  const slides = h('div.slides', list.map((m, i) => h('div.slide', { 'aria-label': `${i + 1} de ${list.length}` }, slideContent(m, cover))));
  const box = h('div.viewer', slides);
  if (list.length > 1) {
    const dots = h('div.dots', list.map((_, i) => h(`i${i === 0 ? '.on' : ''}`)));
    const count = h('span.slide-count', `1/${list.length}`);
    const goTo = (i) => slides.scrollTo({ left: i * slides.clientWidth, behavior: 'smooth' });
    let cur = 0;
    slides.addEventListener('scroll', () => {
      const i = Math.round(slides.scrollLeft / Math.max(1, slides.clientWidth));
      if (i === cur) return;
      cur = i;
      [...dots.children].forEach((d, j) => d.classList.toggle('on', j === i));
      count.textContent = `${i + 1}/${list.length}`;
      slides.querySelectorAll('video').forEach((v) => v.pause());
    }, { passive: true });
    box.append(dots, count,
      h('button.slide-nav.prev', { type: 'button', 'aria-label': 'Anterior', onclick: () => goTo(Math.max(0, cur - 1)) }, icon('left', 18)),
      h('button.slide-nav.next', { type: 'button', 'aria-label': 'Próxima', onclick: () => goTo(Math.min(list.length - 1, cur + 1)) }, icon('right', 18)));
  }
  return box;
}

function slideContent(m, cover) {
  if (m.kind === 'image') {
    if (/hei[cf]$/i.test(m.mime || '')) {
      // HEIC só abre no Safari/iPhone. Tenta mostrar; se falhar, oferece o download.
      const img = h('img', { src: mediaUrl(m.id), alt: m.filename });
      img.addEventListener('error', () => img.replaceWith(fallback(m, 'Esta imagem está em HEIC e não abre neste navegador.')));
      return img;
    }
    const img = h('img', { src: mediaUrl(m.id), alt: m.filename, loading: 'lazy' });
    img.addEventListener('error', () => img.replaceWith(fallback(m, 'Não foi possível mostrar esta imagem.')));
    return img;
  }
  if (m.kind === 'video') {
    const src = m.preview ? m.preview : m;
    const video = h('video', {
      controls: true, playsinline: true, preload: 'metadata',
      poster: cover ? mediaUrl(cover.id) : null,
    }, h('source', { src: mediaUrl(src.id) + (cover ? '' : '#t=0.1'), type: src.mime === 'video/quicktime' ? 'video/mp4' : src.mime }));
    // Alguns navegadores (Android/Windows) não reproduzem HEVC/MOV: mostra alternativa.
    const fail = () => video.replaceWith(fallback(m, 'Este vídeo não pode ser reproduzido neste navegador.'));
    video.querySelector('source').addEventListener('error', fail);
    video.addEventListener('error', fail);
    return video;
  }
  return fallback(m, m.filename);
}

function fallback(m, text) {
  return h('div.video-fallback', icon('file', 30), h('span', text),
    h('a.btn.btn-light.btn-sm', { href: mediaUrl(m.id, true), download: m.filename }, icon('download', 16), 'Baixar arquivo'));
}

// Vídeo guardado fora do Hub (iCloud, Google Drive, Dropbox…): capa + botão "Assistir o vídeo".
// No iPhone/iPad o link abre na mesma aba: assim o iOS entrega o link do iCloud ao app Fotos (ou Arquivos),
// e o Hub continua aberto no Safari para o cliente voltar e aprovar. Nos outros aparelhos, abre numa nova aba.
const SOURCES = [[/icloud\.com/i, 'iCloud'], [/drive\.google\.com|docs\.google\.com/i, 'Google Drive'], [/dropbox\.com/i, 'Dropbox'], [/wetransfer\.com|we\.tl/i, 'WeTransfer'], [/onedrive|sharepoint|1drv\.ms/i, 'OneDrive'], [/vimeo\.com/i, 'Vimeo'], [/youtu/i, 'YouTube']];
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function videoLink(url, { cover } = {}) {
  if (!/^https:\/\//i.test(url || '')) return null;
  const src = (SOURCES.find(([re]) => re.test(url)) || [null, 'link externo'])[1];
  const apple = isApple();
  const icloud = src === 'iCloud';
  const hint = apple && icloud
    ? 'O vídeo abre no seu iPhone (app Fotos ou Arquivos). Depois volte aqui para o Hub para aprovar ou pedir ajuste.'
    : `Abre no ${src}${apple ? '' : ' numa nova aba'}. Depois volte aqui para aprovar ou pedir ajuste.`;
  return h('a.video-link', { href: url, target: apple ? null : '_blank', rel: 'noopener noreferrer' },
    cover ? h('img', { src: mediaUrl(cover.id), alt: '' }) : null,
    h('span.vl-in',
      h('span.vl-play', icon('play', 30)),
      h('b', 'Assistir o vídeo'),
      h('small', hint)));
}
