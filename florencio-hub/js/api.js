// Comunicação com o servidor e envio de arquivos em partes.
import { BASE, h, icon, fmtSize } from './ui.js';

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || 'Falha de conexão. Verifique a internet e tente de novo.');
    this.status = status;
    this.data = data || {};
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

export async function api(path, { method = 'GET', body, quiet401 = false } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'x-fh': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, null);
  }
  let data = null;
  try { data = await res.json(); } catch { /* sem corpo */ }
  if (res.status === 401 && !quiet401) onUnauthorized();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const mediaUrl = (id, download = false) => `${BASE}/api/media/${id}/${download ? 'download' : 'arquivo'}`;

// ---------- Uploads ----------
// Cada arquivo é enviado em partes (padrão 10 MB). Cada parte tenta 3 vezes sozinha;
// se ainda falhar, o envio pausa com "Tentar novamente", que continua de onde parou.
const uploads = new Set();
const listeners = new Set();
export const onUploadsChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => { for (const fn of listeners) fn([...uploads]); renderDock(); keepAwake(); };

// Enquanto envia, a tela não apaga; e o que o iPhone cortar em segundo plano continua sozinho quando a pessoa volta.
let lock = null;
async function keepAwake() {
  const sending = [...uploads].some((u) => u.state === 'enviando');
  if (!sending) { if (lock && lock !== 'pedindo') { lock.release().catch(() => {}); lock = null; } return; }
  if (lock || document.hidden || !navigator.wakeLock) return;
  lock = 'pedindo';
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  keepAwake();
  for (const u of uploads) if (u.state === 'erro' && !u.fatal && u.cut) u.retry();
});

window.addEventListener('beforeunload', (e) => {
  if ([...uploads].some((u) => u.state === 'enviando')) { e.preventDefault(); e.returnValue = ''; }
});

export let uploadConfig = null;
export async function getUploadConfig() {
  if (!uploadConfig) uploadConfig = await api('/uploads/config');
  return uploadConfig;
}

export class Upload {
  constructor(file, meta) {
    this.file = file;
    this.meta = meta; // { content_id | client_id, role, preview_of }
    this.state = 'aguardando'; // aguardando | enviando | erro | pronto | cancelado
    this.sent = 0;
    this.error = '';
    this.parts = new Map();
    this.inflight = new Map();
    this.done = new Promise((res, rej) => { this._res = res; this._rej = rej; });
    this.done.catch(() => {});
    uploads.add(this);
  }

  get progress() { return this.file.size ? Math.min(1, this.sent / this.file.size) : 0; }

  async start() {
    this.state = 'enviando';
    this.error = '';
    notify();
    try {
      if (!this.id) {
        const r = await api('/uploads', {
          method: 'POST',
          body: { ...this.meta, filename: this.file.name, size: this.file.size, mime: this.file.type },
        });
        this.id = r.id; this.partSize = r.partSize; this.total = r.parts; this.parallel = r.parallel || 3;
      }
      const pending = [];
      for (let n = 1; n <= this.total; n++) if (!this.parts.has(n)) pending.push(n);
      const worker = async () => {
        while (pending.length && this.state === 'enviando') {
          const n = pending.shift();
          const etag = await this.sendPart(n);
          this.parts.set(n, etag);
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, Math.min(3, this.parallel || 3)) }, worker));
      if (this.state !== 'enviando') return;
      const r = await api(`/uploads/${this.id}/complete`, {
        method: 'POST',
        body: { parts: [...this.parts].map(([partNumber, etag]) => ({ partNumber, etag })) },
      });
      this.state = 'pronto';
      this.sent = this.file.size;
      this.media = r.media;
      notify();
      this._res(r.media);
      setTimeout(() => { uploads.delete(this); notify(); }, 4000);
    } catch (e) {
      if (this.state === 'cancelado') return;
      this.state = 'erro';
      this.error = e.message || 'Falha no envio.';
      this.cut = !e.status; // caiu a conexão (não foi recusa do servidor)
      if (e.status === 413 || e.status === 400 || e.status === 403) { this.fatal = true; }
      notify();
    }
  }

  sendPart(n) {
    const start = (n - 1) * this.partSize;
    const blob = this.file.slice(start, Math.min(start + this.partSize, this.file.size));
    let attempt = 0;
    const once = () => new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      this.inflight.set(n, xhr);
      xhr.open('PUT', `${BASE}/api/uploads/${this.id}/parts/${n}`);
      xhr.setRequestHeader('x-fh', '1');
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      let last = 0;
      xhr.upload.onprogress = (e) => { this.sent += e.loaded - last; last = e.loaded; notify(); };
      xhr.onload = () => {
        this.inflight.delete(n);
        let data = null;
        try { data = JSON.parse(xhr.responseText); } catch { /* */ }
        if (xhr.status >= 200 && xhr.status < 300) { this.sent += blob.size - last; resolve(data.etag); }
        else { this.sent -= last; reject(new ApiError(xhr.status, data)); }
      };
      xhr.onerror = xhr.ontimeout = () => { this.inflight.delete(n); this.sent -= last; reject(new ApiError(0, null)); };
      xhr.onabort = () => { this.inflight.delete(n); this.sent -= last; reject(new ApiError(0, { error: 'Envio cancelado.' })); };
      xhr.timeout = 10 * 60e3;
      xhr.send(blob);
    });
    const run = async () => {
      for (;;) {
        try { return await once(); } catch (e) {
          attempt++;
          if (this.state !== 'enviando' || attempt >= 3 || (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429)) throw e;
          await new Promise((r) => setTimeout(r, 1000 * attempt * attempt));
        }
      }
    };
    return run();
  }

  retry() { if (this.state === 'erro' && !this.fatal) this.start(); }

  async cancel() {
    this.state = 'cancelado';
    for (const x of this.inflight.values()) x.abort();
    uploads.delete(this);
    notify();
    if (this.id) { try { await api(`/uploads/${this.id}`, { method: 'DELETE' }); } catch { /* */ } }
    this._rej(new Error('cancelado'));
  }

  dismiss() { uploads.delete(this); notify(); }
}

export function uploadsFor(key, value) {
  return [...uploads].filter((u) => u.meta[key] === value);
}

// Indicador flutuante: mostra envios em andamento mesmo ao navegar para outra tela.
let dock;
function renderDock() {
  const list = [...uploads].filter((u) => u.state !== 'pronto');
  if (!dock) dock = document.body.appendChild(h('div.upload-dock', { 'aria-live': 'polite' }));
  dock.replaceChildren();
  if (!list.length) { dock.hidden = true; return; }
  dock.hidden = false;
  const sending = list.filter((u) => u.state === 'enviando');
  const failed = list.filter((u) => u.state === 'erro');
  const total = list.reduce((a, u) => a + u.file.size, 0);
  const sent = list.reduce((a, u) => a + u.sent, 0);
  dock.append(
    icon(failed.length ? 'alert' : 'upload', 18),
    h('span', failed.length
      ? `${failed.length} envio(s) com falha`
      : `Enviando ${sending.length} arquivo(s) · ${Math.round((sent / total) * 100)}% de ${fmtSize(total)}`),
  );
}
