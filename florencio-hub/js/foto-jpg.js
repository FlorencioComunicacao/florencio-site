// O Instagram só aceita foto em JPG. Ao programar, o Hub faz uma cópia em JPG da foto do post (PNG, WebP…)
// no próprio navegador e guarda ao lado da original. A arte aprovada pelo cliente não muda.
import { mediaUrl, Upload } from './api.js';

const MAX = { w: 1440, h: 2560 };   // o Instagram não mostra foto maior que isso
const STEP = 2 * 1024 * 1024;       // foto pesada é baixada em pedaços

async function original(m) {
  const get = async (range) => {
    const r = await fetch(mediaUrl(m.id), { credentials: 'same-origin', headers: range ? { range } : {} });
    if (!r.ok) throw new Error('falha');
    return r.blob();
  };
  if (!(m.size > STEP)) return get();
  const parts = [];
  for (let at = 0; at < m.size; at += STEP) parts.push(await get(`bytes=${at}-${Math.min(at + STEP, m.size) - 1}`));
  const all = new Blob(parts);
  if (all.size !== m.size) throw new Error('incompleta');
  return all;
}

// Medida final: mesma proporção, sem aumentar foto pequena.
export function fit(w, h) {
  const k = Math.min(1, MAX.w / w, MAX.h / h);
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

export async function copyAsJpg(contentId, m) {
  let blob;
  try { blob = await original(m); } catch { throw new Error(`Não foi possível baixar "${m.filename}". Confira a internet e tente de novo.`); }
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { throw new Error(`Este navegador não abre "${m.filename}". Exporte em JPG ou PNG e suba de novo.`); }
  const [w, h] = fit(bmp.width, bmp.height);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // JPG não tem transparência
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const jpg = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.95));
  if (!jpg) throw new Error(`Não foi possível converter "${m.filename}" em JPG.`);
  const u = new Upload(new File([jpg], `${m.filename.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' }), { content_id: contentId, role: 'jpg', preview_of: m.id });
  await u.start();
  if (u.state !== 'pronto') { const why = u.error; u.dismiss(); throw new Error(why || 'A cópia em JPG não foi enviada. Tente de novo.'); }
}
