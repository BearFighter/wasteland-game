// Opens the game's locked files (tools/lock.py) with the key of whoever signed in, and keeps files on the phone, so the game opens faster, uses less data
// and still starts with a bad signal. The site build fills in VERSION.
// Rules from web.dev/learn/pwa/update and web.dev/articles/service-worker-lifecycle: one cache per version. A new one takes over at once (skipWaiting), which is
// safe here because every file sits in a folder named after its contents, so an open page keeps getting the files it was made for.
const VERSION = '9dfc264551', PREFIX = 'wasteland-', mine = `${PREFIX}${VERSION}`;
const KIND = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', glb: 'model/gltf-binary' };

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(mine).then((c) => c.add(new Request('./', { cache: 'no-cache' })))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith(PREFIX) && k !== mine).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => e.ports[0]?.postMessage(VERSION));

const keys = new Map();                                        // key id -> key, read once from where the sign-in page put it
function keyFor(id) {
  if (!keys.has(id)) keys.set(id, new Promise((yes, no) => {
    const o = indexedDB.open('wasteland-key', 1); o.onupgradeneeded = () => o.result.createObjectStore('keys'); o.onerror = () => no(o.error);
    o.onsuccess = () => { const g = o.result.transaction('keys').objectStore('keys').get(id); g.onsuccess = () => { o.result.close(); g.result ? yes(g.result) : no(new Error('not signed in')); }; g.onerror = () => no(g.error); };
  }).catch((e) => { keys.delete(id); throw e; }));
  return keys.get(id);
}
async function kept(r, v, e) {                                  // from the phone if it is there, otherwise from the site
  const c = await caches.open(PREFIX + v), had = await c.match(r);
  if (had) return had;
  const got = await fetch(r);
  if (got.status === 200 && !new URL(r).pathname.includes('/figures/')) { const copy = got.clone(); e.waitUntil(c.put(r, copy).catch(() => {})); }         // figure atlases stay out of Cache Storage: at ~190 MB they would blow the phone's quota and evict the small app files that matter; versioned URLs still ride the HTTP cache
  return got;
}
async function opened(url, kind, v, e) {
  const got = await kept(`${url.origin}${url.pathname}.bin`, v, e); if (!got.ok) return got;
  const b = new Uint8Array(await got.arrayBuffer()), id = [...b.subarray(0, 8)].map((n) => n.toString(16).padStart(2, '0')).join('');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(8, 20) }, await keyFor(id), b.subarray(20));
    return new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': kind } });
  } catch (err) { return new Response(String(err), { status: 403 }); }
}

self.addEventListener('fetch', (e) => {
  const r = e.request, url = new URL(r.url), here = new URL(self.registration.scope);
  if (r.method !== 'GET' || url.origin !== here.origin || !url.pathname.startsWith(here.pathname) || r.headers.has('range')) return;      // maps and music go straight to the network
  if (r.mode === 'navigate') {                                  // the page itself: always the newest, and the kept one without a signal
    e.respondWith(fetch(url.href, { cache: 'no-cache' }).then((got) => { if (got.ok) { const copy = got.clone(); e.waitUntil(caches.open(mine).then((c) => c.put('./', copy))); } return got; }).catch(() => caches.match('./').then((had) => had ?? Response.error())));
    return;
  }
  const v = url.pathname.slice(here.pathname.length).match(/^([0-9a-f]{10})\//)?.[1], kind = KIND[url.pathname.split('.').pop()];
  if (v) e.respondWith(kind ? opened(url, kind, v, e) : kept(r, v, e));
});
