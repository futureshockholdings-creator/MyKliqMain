// Offline support shared by every MyKliq service worker.
(function () {
  const IMAGES = 'mykliq-offline-images';
  const FILES = 'mykliq-offline-files';

  self.mykliqOfflinePage = async () =>
    (await caches.open(FILES)).match('/index.html', { ignoreVary: true });

  // Photos saved by the app (never message photos) are used only when offline.
  // This worker does not store images itself.
  self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET' || request.destination !== 'image') return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin && url.origin !== 'https://api.mykliq.app') return;
    if (!/^\/(objects|public-objects)\//.test(url.pathname)) return;
    event.stopImmediatePropagation();
    event.respondWith((async () => {
      const find = async () => (await caches.open(IMAGES)).match(request.url, { ignoreVary: true });
      try {
        const response = await fetch(request);
        if (response.status === 404) await (await caches.open(IMAGES)).delete(request.url);
        return response;
      } catch (error) {
        const saved = await find();
        if (saved) return saved;
        throw error;
      }
    })());
  });

  // The notification worker has no page caching of its own.
  if (!String(self.location.pathname).endsWith('/firebase-messaging-sw.js')) return;
  self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
    if (request.mode === 'navigate') {
      event.respondWith(fetch(request).catch(async () => (await self.mykliqOfflinePage()) || Response.error()));
    } else if (/^\/(assets|icons)\//.test(url.pathname) && url.pathname !== '/assets/app-release.json') {
      const hashed = /-[\w-]{8,}\.(js|css)$/.test(url.pathname);
      event.respondWith((async () => {
        const saved = await caches.match(url.pathname, { ignoreVary: true });
        if (hashed && saved) return saved;
        try {
          return await fetch(request);
        } catch (error) {
          if (saved) return saved;
          throw error;
        }
      })());
    }
  });
})();
