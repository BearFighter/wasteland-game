// Keeps the game's files on the phone, so it opens faster, uses less data and still starts with a bad signal. The site build fills in VERSION.
// Rules from web.dev/learn/pwa/update and web.dev/articles/service-worker-lifecycle: one cache per version, and old ones go once no page uses them.
const VERSION = '2dfd3b78e4', PREFIX = 'wasteland-', mine = `${PREFIX}${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(caches.open(mine).then((c) => c.add(new Request('./', { cache: 'no-cache' })))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith(PREFIX) && k !== mine).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const r = e.request, url = new URL(r.url), here = new URL(self.registration.scope);
  if (r.method !== 'GET' || url.origin !== here.origin || !url.pathname.startsWith(here.pathname) || r.headers.has('range')) return;      // maps and music go straight to the network
  if (r.mode === 'navigate') {                                  // the page itself: always the newest, and the kept one without a signal
    e.respondWith(fetch(url.href, { cache: 'no-cache' }).then((got) => { if (got.ok) { const copy = got.clone(); e.waitUntil(caches.open(mine).then((c) => c.put('./', copy))); } return got; }).catch(() => caches.match('./').then((kept) => kept ?? Response.error())));
    return;
  }
  const v = url.pathname.slice(here.pathname.length).match(/^([0-9a-f]{10})\//)?.[1];
  if (!v) return;
  e.respondWith((async () => {                                 // everything else sits in a folder named after its contents, so it never changes
    const c = await caches.open(PREFIX + v), kept = await c.match(r);
    if (kept) return kept;
    const got = await fetch(r);
    if (got.status === 200) { const copy = got.clone(); e.waitUntil(c.put(r, copy).catch(() => {})); }       // a full phone only means it is fetched again
    return got;
  })());
});
