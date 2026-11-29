/* Nutryzo: shows phone notifications for the CRM and the rider app */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'Nutryzo', body: e.data ? e.data.text() : '' }; }
  const base = self.registration.scope;
  e.waitUntil(self.registration.showNotification(d.title || 'Nutryzo', {
    body: d.body || '',
    icon: base + 'icon-192.png',
    badge: base + 'badge-72.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    vibrate: [200, 100, 200],
    data: { url: d.url || base },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || self.registration.scope, self.location.origin);
  const page = (p) => p.replace(/index\.html$/, '');
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of wins) {
      if (page(new URL(c.url).pathname) === page(url.pathname)) {
        if (url.hash) c.postMessage({ nzGo: url.hash.slice(1) });
        return c.focus();
      }
    }
    return self.clients.openWindow(url.href);
  })());
});
