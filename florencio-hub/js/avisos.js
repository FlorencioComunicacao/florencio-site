// Avisos no celular: ligar, desligar e escolher o horário. A permissão só é pedida quando a pessoa toca no botão.
import { api } from './api.js';
import { BASE, h, clear, icon, select, busy, toast, modal, isMobile } from './ui.js';
import { agency } from './agencia.js';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// O iPadOS se apresenta como Mac; a tela de toque denuncia.
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const deviceName = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : isApple() ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.platform) ? 'Mac' : 'Computador');

const register = () => navigator.serviceWorker.register(`${BASE}/sw.js`, { scope: `${BASE}/`, updateViaCache: 'none' });
async function current() {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration(`${BASE}/`);
  return reg ? reg.pushManager.getSubscription() : null;
}
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function enable() {
  // No iPhone a permissão precisa ser pedida direto no toque, antes de qualquer espera.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(`Os avisos estão bloqueados neste aparelho. Abra os ajustes do aparelho, entre em Notificações, libere o ${agency.hub} e tente de novo.`);
  const { key } = await api('/push');
  await register();
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  try { sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }); }
  catch { throw new Error('Este navegador não liberou os avisos. Abra o Hub pelo ícone da Tela de Início, pelo Safari ou pelo Chrome.'); }
  await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
}

// Desliga neste aparelho (também ao sair da conta, para a próxima pessoa não receber avisos de quem saiu).
export async function disableNotices() {
  try {
    const sub = await current();
    if (!sub) return;
    await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint }, quiet401: true }).catch(() => {});
    await sub.unsubscribe();
  } catch { /* sem avisos neste aparelho */ }
}

// Ao abrir o Hub: zera o número no ícone, confirma o registro do aparelho e abre a página do aviso tocado.
export async function startNotices(go) {
  navigator.clearAppBadge?.().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) navigator.clearAppBadge?.().catch(() => {}); });
  if (!supported()) return;
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'abrir' && String(e.data.url).startsWith(`${BASE}/`)) go(e.data.url);
  });
}
export async function refreshNotices() {
  try {
    if (!supported() || Notification.permission !== 'granted') return;
    const sub = await current();
    if (sub) await api('/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() }, quiet401: true });
  } catch { /* tenta na próxima abertura */ }
}

const installSteps = () => h('div.notice-steps',
  h('p', `No ${deviceName()}, os avisos funcionam com o Hub na Tela de Início:`),
  h('ol',
    h('li', 'Abra o Hub no Safari e toque em ', h('b', 'Compartilhar'), ' (o quadrado com a seta para cima).'),
    h('li', 'Escolha ', h('b', 'Adicionar à Tela de Início'), '.'),
    h('li', 'Abra pelo ícone novo, entre na conta e toque em ', h('b', 'Ativar avisos'), '.')),
  h('p.muted.small', 'Precisa do iOS 16.4 ou mais recente.'));

// Bloco usado em "Minha conta" e na janela do cartão.
export function noticePanel(role, onEnabled) {
  const box = h('div.notice-panel', h('p.muted.small', 'Carregando…'));
  const draw = async () => {
    if (!supported()) return clear(box, isApple() && !installed() ? installSteps() : h('p.muted.small', 'Este navegador não recebe avisos. Use o Safari, o Chrome ou o Edge atualizado.'));
    let data; let sub;
    try { [data, sub] = await Promise.all([api('/push'), current()]); } catch (e) { return clear(box, h('p.muted.small', e.message)); }
    if (!sub || Notification.permission !== 'granted') {
      const err = h('div.form-error', { hidden: true });
      return clear(box,
        h('p.muted.small', role === 'cliente' ? 'Receba de manhã as tarefas do dia e saiba na hora quando houver algo para aprovar.' : 'Receba de manhã o resumo do dia e saiba na hora quando um cliente aprovar, pedir ajuste ou comentar.'),
        err,
        h('button.btn.btn-primary.btn-block', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
          err.hidden = true;
          try { await enable(); toast('Avisos ativados neste aparelho.'); onEnabled?.(); await draw(); } catch (x) { err.hidden = false; err.textContent = x.message; }
        }) }, icon('sino', 18), 'Ativar avisos'));
    }
    const p = data.prefs;
    const save = async () => { try { await api('/push/prefs', { method: 'PATCH', body: p }); toast('Preferência salva.'); } catch (x) { toast(x.message, 'error'); } };
    const check = (k, label) => h('label.check', h('input', { type: 'checkbox', checked: p[k], onchange: (e) => { p[k] = e.target.checked; save(); } }), h('span', label));
    const hour = select('hour', Array.from({ length: 15 }, (_, i) => ({ value: i + 6, label: `${i + 6}h` })), p.hour, { 'aria-label': 'Horário do resumo' });
    hour.addEventListener('change', () => { p.hour = Number(hour.value); save(); });
    clear(box,
      check('daily', 'Resumo do dia'),
      h('label.notice-hour', h('span', 'Horário do resumo'), hour),
      check('events', role === 'cliente' ? 'Conteúdo para aprovar e comentários' : 'Aprovações, ajustes e comentários'),
      h('div.notice-actions',
        h('button.btn.btn-light.btn-sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => { try { await api('/push/test', { method: 'POST' }); toast('Aviso de teste enviado.'); } catch (x) { toast(x.message, 'error'); } }) }, 'Enviar teste'),
        h('button.link-btn', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => { await disableNotices(); toast('Avisos desligados neste aparelho.'); await draw(); }) }, 'Desligar neste aparelho')));
  };
  draw();
  return box;
}

// Cartão discreto na tela inicial, só para quem ainda não ativou. Fechou, não volta por 30 dias.
export function noticeCard(role) {
  const slot = h('div');
  const key = 'fh:avisos-depois';
  (async () => {
    let later = 0;
    try { later = Number(localStorage.getItem(key)) || 0; } catch { /* */ }
    if (Date.now() < later) return;
    if (!supported() && !(isApple() && !installed())) return;
    if (!isMobile() && !isApple()) return; // no computador, fica em Minha conta
    if (supported() && (Notification.permission === 'denied' || await current())) return;
    const hide = () => { try { localStorage.setItem(key, String(Date.now() + 30 * 86400e3)); } catch { /* */ } slot.remove(); };
    clear(slot, h('div.notice-card',
      icon('sino', 22),
      h('div', h('b', 'Receba avisos no celular'), h('span', role === 'cliente' ? 'Tarefas do dia e conteúdos para aprovar.' : 'Resumo do dia e respostas dos clientes.')),
      h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: () => modal('Avisos no celular', () => noticePanel(role, () => slot.remove())) }, 'Ativar'),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Agora não', onclick: hide }, icon('x', 18))));
  })().catch(() => {});
  return slot;
}
