// Gestor de projetos IA: grave um áudio (ou escreva), confira o plano e crie no Hub só o que aprovar.
import { api } from '../api.js';
import { loadBoot } from '../state.js';
import { busy, clear, fmtDay, fmtStamp, h, href, icon, select, toast } from '../ui.js';

const MAX_SECONDS = 300;
const FORMATOS = [['reel', 'Reel'], ['carrossel', 'Carrossel'], ['post', 'Post'], ['stories', 'Stories'], ['video', 'Vídeo'], ['outro', 'Outro']];
const STATUS = { proposto: 'Esperando você conferir', criando: 'Criando…', aplicado: 'Criado no Hub', descartado: 'Descartado' };

export default async function assistente(main) {
  const boot = await loadBoot();
  const clients = boot.clients.filter((c) => c.active);
  const team = boot.team || [];
  let data = await api('/assistente');

  const text = h('textarea.as-text', { rows: 4, maxLength: 6000, placeholder: 'Ex.: Cria pra Horizonte 3 posts dos quatro padrões para a semana que vem e me lembra de gravar com o João no sábado às 9h.' });
  const status = h('p.as-status', { 'aria-live': 'polite' });
  const timer = h('span.as-timer', '0:00');
  const mic = h('button.as-mic', { type: 'button', 'aria-label': 'Gravar pedido por áudio' }, icon('mic', 34), h('span.as-stop'));
  const send = h('button.btn.btn-primary', { type: 'submit', disabled: !data.configured }, icon('marketing', 18), 'Montar plano');
  const form = h('form.card.as-ask',
    h('div.as-rec', mic, h('div', h('b.as-rec-t', 'Toque para falar'), timer)),
    status,
    h('label.field', h('span.field-label', 'Seu pedido'), text,
      h('small.hint', 'O áudio vira texto aqui. Confira, corrija se precisar e toque em Montar plano.')),
    data.configured ? null : h('p.small.muted', 'A IA precisa estar ativada no servidor para responder.'),
    h('div.actions', send));
  const result = h('div.as-result', { 'aria-live': 'polite' });
  const history = h('div.stack');

  clear(main,
    h('div.appr-head', h('h1', 'Gestor de projetos IA'),
      h('p.muted', 'Fale o que precisa. A IA monta as tarefas e os posts, e só cria no Hub depois que você conferir.')),
    h('div.as-grid', h('div', form, result), h('section.as-hist', h('h2.section-title', 'Pedidos anteriores'), history)));

  // ---------- Gravação ----------
  let rec = null;
  const setRecording = (on) => {
    mic.classList.toggle('on', on);
    mic.setAttribute('aria-label', on ? 'Parar gravação' : 'Gravar pedido por áudio');
    form.querySelector('.as-rec-t').textContent = on ? 'Gravando… toque para parar' : 'Toque para falar';
  };
  mic.addEventListener('click', async () => {
    if (rec) { rec.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      status.textContent = 'Este navegador não grava áudio. Escreva o pedido.'; return;
    }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { status.textContent = 'O Hub não recebeu permissão para o microfone. Libere nas configurações do navegador ou escreva o pedido.'; return; }
    const chunks = [];
    const recorder = new MediaRecorder(stream);
    const start = Date.now();
    const tick = setInterval(() => {
      const s = Math.floor((Date.now() - start) / 1000);
      timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (s >= MAX_SECONDS) recorder.stop();
    }, 250);
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      rec = null; setRecording(false);
      mic.disabled = true; send.disabled = true;
      status.textContent = 'Transcrevendo o áudio…';
      try {
        const audio = await toWavBase64(new Blob(chunks, { type: recorder.mimeType }));
        const { text: said } = await api('/assistente/transcrever', { method: 'POST', body: { audio } });
        text.value = text.value.trim() ? `${text.value.trim()}\n${said}` : said;
        status.textContent = 'Pronto. Confira o texto e toque em Montar plano.';
        text.focus();
      } catch (e) { status.textContent = e.message || 'Não consegui transcrever. Tente de novo.'; }
      finally { mic.disabled = false; send.disabled = !data.configured; timer.textContent = '0:00'; }
    };
    rec = recorder;
    recorder.start(1000);
    setRecording(true);
    status.textContent = '';
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!text.value.trim()) { status.textContent = 'Fale ou escreva o pedido primeiro.'; return; }
    busy(send, async () => {
      send.textContent = 'Montando o plano…';
      try {
        const order = await api('/assistente', { method: 'POST', body: { text: text.value } });
        showPlan({ ...order, request: text.value, status: 'proposto' });
        text.value = ''; status.textContent = '';
        refresh();
      } catch (x) { toast(x.message, 'erro'); }
    });
  });

  // ---------- Plano para conferir ----------
  function showPlan(order) {
    const rows = order.actions.map((a) => actionRow(a, clients, team));
    const create = h('button.btn.btn-primary', { type: 'button' }, icon('check', 18), 'Criar selecionados no Hub');
    const discard = h('button.btn.btn-ghost', { type: 'button' }, 'Descartar');
    const box = h('article.card.as-plan',
      h('h2', 'Plano do gestor'),
      order.answer ? h('p.ai-text', order.answer) : null,
      rows.length ? [h('h3.as-sub', `${rows.length} ${rows.length === 1 ? 'item' : 'itens'} para criar`), h('div.as-items', rows.map((r) => r.el)),
        h('div.actions', discard, create)] : h('p.small.muted', 'Nada para criar neste pedido.'));
    clear(result, box);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    discard.onclick = () => busy(discard, async () => {
      try { await api(`/assistente/${order.id}/descartar`, { method: 'POST' }); clear(result); refresh(); }
      catch (x) { toast(x.message, 'erro'); }
    });
    create.onclick = () => {
      const acoes = rows.filter((r) => r.checked()).map((r) => r.value());
      if (!acoes.length) { toast('Marque pelo menos um item.', 'erro'); return; }
      const noClient = acoes.find((a) => a.tipo === 'post' && !a.cliente_id);
      if (noClient) { toast(`Escolha o cliente do post "${noClient.titulo}".`, 'erro'); return; }
      busy(create, async () => {
        create.textContent = 'Criando…';
        try {
          const r = await api(`/assistente/${order.id}/criar`, { method: 'POST', body: { acoes } });
          clear(result, h('article.card.as-plan', h('h2', r.ok ? 'Criado no Hub' : 'Nada foi criado'), createdList(r.created)));
          if (r.ok) toast(`${r.ok} ${r.ok === 1 ? 'item criado' : 'itens criados'} no Hub.`);
          refresh();
        } catch (x) { toast(x.message, 'erro'); }
      });
    };
  }

  // ---------- Histórico ----------
  function refresh() {
    api('/assistente').then((d) => { data = d; renderHistory(); }).catch(() => {});
  }
  function renderHistory() {
    clear(history, data.orders.length ? data.orders.map((o) => h('details.as-order',
      h('summary', h('span.as-req', o.request), h('small', `${fmtStamp(o.created_at)} · ${STATUS[o.status] || o.status}`)),
      o.answer ? h('p.ai-text', o.answer) : null,
      o.created ? createdList(o.created) : null,
      o.status === 'proposto' && o.actions.length
        ? h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => showPlan(o) }, 'Conferir e criar') : null))
      : h('p.small.muted', 'Seus pedidos ficam guardados aqui.'));
  }
  renderHistory();
}

export function createdList(items) {
  return h('ul.as-done', items.map((c) => h(`li${c.erro ? '.err' : ''}`,
    icon(c.erro ? 'alert' : 'check', 16),
    h('span', h('b', c.tipo === 'post' ? 'Post' : 'Tarefa'), ' ', c.id && c.tipo === 'post' ? h('a', { href: href(`conteudo/${c.id}`) }, c.titulo) : c.titulo,
      c.data ? ` · ${fmtDay(c.data)}` : '', c.erro ? h('small', c.erro) : null,
      c.id && c.tipo === 'post' ? h('a.as-art', { href: href(`conteudo/${c.id}/arte`) }, 'Criar arte') : null))));
}

// Um item do plano, editável antes de criar.
export function actionRow(a, clients, team, { fixedClient = false } = {}) {
  const isPost = a.tipo === 'post';
  const check = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Criar este item' });
  const title = h('input.as-title', { type: 'text', value: a.titulo, maxLength: 200, 'aria-label': 'Título' });
  const client = select('cliente', [{ value: '', label: isPost ? 'Escolha o cliente' : 'Sem cliente' }, ...clients.map((c) => ({ value: c.id, label: c.name }))], a.cliente_id || '');
  const date = h('input', { type: 'date', value: a.data || '', 'aria-label': isPost ? 'Dia de publicação' : 'Dia' });
  const time = h('input', { type: 'time', value: a.hora || '', 'aria-label': 'Horário' });
  const extra = isPost
    ? { formato: select('formato', FORMATOS.map(([value, label]) => ({ value, label })), a.formato || 'post'),
      roteiro: h('textarea', { rows: 5, maxLength: 4000 }, a.roteiro || ''), legenda: h('textarea', { rows: 4, maxLength: 3000 }, a.legenda || '') }
    : { responsavel: select('responsavel', [{ value: '', label: 'Sem responsável' }, ...team.map((t) => ({ value: t.id, label: t.name }))], a.responsavel_id || ''),
      notas: h('textarea', { rows: 3, maxLength: 2000 }, a.notas || '') };
  const el = h('div.as-item',
    h('label.as-check', check, h(`span.as-kind.${isPost ? 'post' : 'task'}`, isPost ? 'Post' : 'Tarefa')),
    h('div.as-fields', title,
      h('div.as-row', fixedClient ? null : client, isPost ? extra.formato : extra.responsavel, date, time),
      h('details', h('summary', isPost ? 'Roteiro e legenda' : 'Observações'),
        isPost ? [h('label.field', h('span.field-label', 'Roteiro'), extra.roteiro), h('label.field', h('span.field-label', 'Legenda'), extra.legenda)]
          : h('label.field', h('span.field-label', 'Observações'), extra.notas))));
  check.addEventListener('change', () => el.classList.toggle('off', !check.checked));
  return {
    el, checked: () => check.checked,
    value: () => ({
      tipo: a.tipo, titulo: title.value.trim() || a.titulo, cliente_id: fixedClient ? a.cliente_id : client.value || null, data: date.value || null, hora: time.value || null,
      ...(isPost ? { formato: extra.formato.value, roteiro: extra.roteiro.value, legenda: extra.legenda.value }
        : { hora_fim: a.hora_fim && time.value === a.hora ? a.hora_fim : null, responsavel_id: extra.responsavel.value || null, para_cliente: a.para_cliente, notas: extra.notas.value }),
    }),
  };
}

// Qualquer formato que o navegador grave (webm no Chrome, mp4 no iPhone) vira WAV 16 kHz mono,
// que a transcrição sempre entende, e é enviado em base64.
async function toWavBase64(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  let decoded;
  try { decoded = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close?.(); }
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded; src.connect(offline.destination); src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const s = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
