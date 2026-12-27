/* فاب لاب الأحساء — service worker of the team's app.
   Push only: shows the notification the server sends (a copy of an e-mail
   to the user's account) and opens its page on tap. No offline cache, so a
   deploy is never hidden behind stale files. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'فاب لاب الأحساء';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    // Android draws the status-bar badge from its alpha only: a white
    // silhouette on transparent (a full-colour icon shows as a blank square).
    badge: '/icons/badge-96.png',
    // Older Android versions / some phones use it; Android 8+ follows the
    // notification category's own sound / vibration / «pop on screen».
    vibrate: [180, 80, 180],
    timestamp: Date.now(),
    dir: 'rtl',
    lang: 'ar',
    data: { url: data.url || '/app' },
    tag: data.tag || undefined,
    renotify: !!data.tag
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target = '/app';
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || '/app', self.location.origin);
    if (u.origin === self.location.origin) target = u.href;
  } catch (e) { /* keep /app */ }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url === target && 'focus' in w) return w.focus();
    }
    const any = wins.find(w => 'navigate' in w);
    if (any) {
      try { await any.navigate(target); return any.focus(); } catch (e) { /* fall through */ }
    }
    return self.clients.openWindow(target);
  })());
});
