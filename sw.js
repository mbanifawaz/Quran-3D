// Offline support. VERSION and SHELL are written by: node tools/stamp.mjs (run it before every deploy).
const VERSION = '8f78912c4a63';
const SHELL = ["./","CHANGELOG.md","css/app.css","icons/180.png","icons/192.png","icons/512.png","icons/mask-512.png","js/book.js","js/i18n.js","js/library.js","js/main.js","js/net.js","js/page-art.js","js/player.js","js/quran.js","js/recitations.js","js/reminder.js","js/scene.js","js/store.js","js/visits.js","js/wird-ui.js","js/wird.js","manifest.webmanifest","quran/release.json","quran/surah-names.woff2","vendor/fonts/amiri-quran-arabic-400-normal.woff2","vendor/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2","vendor/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2","vendor/fonts/ibm-plex-sans-arabic-latin-400-normal.woff2","vendor/fonts/ibm-plex-sans-arabic-latin-600-normal.woff2","vendor/quran-engine/index.js","vendor/quran-engine/qvp.js","vendor/quran-engine/qvp_ffi.wasm","vendor/three.core.js","vendor/three.module.js"];
const APP = 'quran3d-app-' + VERSION, PAGES = 'quran3d-pages';
const SWITCH = 'quran3d-offline-switch';   // set by js/net.js
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

self.addEventListener('install', e => e.waitUntil((async () => {
  await (await caches.open(APP)).addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
  // The index loads before this worker is in charge of the first visit, so it is fetched here.
  const { version } = await fetch(new Request('quran/release.json', { cache: 'reload' })).then(r => r.json());
  await (await caches.open(PAGES)).addAll(['atlas.qva', 'index.json'].map(f => `quran/${f}?v=${version}`));
})()));
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  await keepPages();
  // Only this app's own old caches: other sites can share the github.io origin.
  for (const k of await caches.keys()) if (k.startsWith('quran3d-app-') && k !== APP) await caches.delete(k);
  await self.clients.claim();
})()));

// The reminder. The push is empty; the words were left here by js/reminder.js.
self.addEventListener('push', e => e.waitUntil((async () => {
  const note = await (await caches.open('quran3d-wird')).match('wird-note').then(r => r?.json()).catch(() => null), d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const { title, body } = (note?.day === day ? note.today : note?.later) ?? { title: 'وردك من القرآن', body: 'حان وقت وردك اليوم' };
  await self.registration.showNotification(title, { body, lang: note?.lang ?? 'ar', dir: note?.lang === 'en' ? 'ltr' : 'rtl', icon: 'icons/192.png', tag: 'wird', renotify: true });
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => {
  const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => c.url.startsWith(self.registration.scope));
  if (open) { open.postMessage('wird'); await open.focus(); } else await self.clients.openWindow('./#wird');
})()); });

/** After a new release of the mushaf data: saved files that did not change are kept, the rest are dropped. */
async function keepPages() {
  const release = async name => { const r = await (await caches.open(name)).match('quran/release.json'); return r?.json(); };
  const now = await release(APP), pages = await caches.open(PAGES), old = {};
  if (!now) return;
  for (const k of await caches.keys()) if (k.startsWith('quran3d-app-') && k !== APP) { const r = await release(k).catch(() => null); if (r) old[r.version] = r.files; }
  for (const k of await pages.keys()) {
    const url = new URL(k.url), v = url.searchParams.get('v'), name = url.pathname.split('/quran/')[1];
    if (v === now.version) continue;
    if (now.files[name] && old[v]?.[name] === now.files[name]) { url.searchParams.set('v', now.version); await pages.put(url.href, await pages.match(k)); }
    await pages.delete(k);
  }
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (url.pathname.includes('/__live')) return;
  if (url.searchParams.has('v')) { e.respondWith(quranFile(e.request, url)); return; }
  e.respondWith(shell(e.request));
});

/** Mushaf files carry their release version in the address, so a cached one is never out of date. */
async function quranFile(req, url) {
  const cache = await caches.open(PAGES), hit = await cache.match(req);
  if (hit) return hit;
  if (await caches.has(SWITCH)) return Response.error();
  const r = await fetch(req);
  if (r.status === 200) await cache.put(req, r.clone()).catch(() => {});
  return r;
}
async function shell(req) {
  const cache = await caches.open(APP);
  const find = () => req.mode === 'navigate' ? cache.match('./') : cache.match(req, { ignoreSearch: true });
  if (await caches.has(SWITCH)) return await find() ?? Response.error();
  if (LOCAL) return fetch(req).catch(async () => await find() ?? Response.error());   // development: always fresh
  return await find() ?? fetch(req);
}
