self.addEventListener('push', (event) => {
  const { title, body, data } = event.data.json();
  event.waitUntil(self.registration.showNotification(title ?? 'OOPS.Grind', { body, data, icon: '/icon-192.png' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data.url || event.notification.data.path || '/'));
});

// GET /api answers the API marks `private, max-age=N` are reused for N seconds, then shown at once while a fresh copy is fetched (stale-while-revalidate).
// The page drops them after any write, on sign-out and on a browser refresh (api.ts).
const API_CACHE = 'api';
const SAVED_AT = 'X-Saved-At';

const maxAge = (response) => Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 0);

async function save(cache, request) {
  const response = await fetch(request, { cache: 'no-store' });
  const seconds = maxAge(response);
  if (response.ok && seconds > 0) {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': `private, max-age=${seconds}`, [SAVED_AT]: String(Date.now()) };
    await cache.put(request, new Response(await response.clone().blob(), { status: response.status, headers }));
  }
  return response;
}

async function fromCache(event, request) {
  const cache = await caches.open(API_CACHE);
  const saved = await cache.match(request);
  if (!saved) return save(cache, request);
  if (Date.now() - Number(saved.headers.get(SAVED_AT)) > maxAge(saved) * 1000) event.waitUntil(save(cache, request).catch(() => {}));
  return saved;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fromCache(event, request));
});
