// Avisos do Florêncio Hub. Este arquivo só mostra notificações: não guarda páginas nem dados no aparelho.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* sem conteúdo */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || 'Florêncio Hub', {
      body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, lang: 'pt-BR',
      icon: '/florencio-hub/img/icon-512.png', badge: '/florencio-hub/img/icon-180.png', data: { url: d.url || '/florencio-hub/' },
    }),
    d.badge && self.navigator.setAppBadge ? self.navigator.setAppBadge(d.badge).catch(() => {}) : null,
  ]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/florencio-hub/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => new URL(c.url).pathname.startsWith('/florencio-hub/'));
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    open.postMessage({ type: 'abrir', url: url.pathname + url.search });
  })());
});
