// Push-only service worker for the admin app. It shows alerts and, when one
// is tapped, opens that alert's details. It has no fetch handler and caches nothing,
// so it can never serve an out-of-date screen.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {
    title: "Soul Train's Eatery",
    body: 'You have a new notification',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: '/admin' },
  };
  try {
    if (event.data) data = Object.assign({}, data, event.data.json());
  } catch (e) {
    // Unreadable message: fall back to the generic text above
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: data.icon || '/icon-192.png',
      badge: data.badge || '/icon-192.png',
      data: data.data,
      tag: data.tag || 'default',
      renotify: Boolean(data.tag),
      // Shown where the phone or computer supports buttons on an alert (not iPhone)
      actions: data.data && data.data.details && data.data.details.indexOf('to=') !== -1
        ? [{ action: 'open', title: 'Open event' }]
        : [],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // A tap shows what the alert said; only its "Open event" button goes to the event
  const d = event.notification.data || {};
  const urlToOpen = (event.action === 'open' ? d.url : d.details || d.url) || '/admin';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          if ('navigate' in client) client.navigate(urlToOpen);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(urlToOpen);
    })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
