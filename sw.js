// Shqipe service worker: the app works offline after the first visit.
// App shell: only from the cache, so all files of a version belong together. content/*.json: network first,
// cache as fallback (also when the network is up but too slow to answer).
// The version comes from version.js: bump it there when shipping a new build. Without that, phones keep the old files.
importScripts('version.js', 'reminder-core.js');
const VERSION = self.SHQIPE_VERSION || 'dev';
const CACHE = `shqipe-${VERSION}`;
const AUDIO_CACHE = self.SHQIPE_AUDIO_CACHE; // recorded voice clips: kept across app versions
const DEV = self.location.hostname === 'localhost'; // while developing, files change without a new version
const SCOPE = self.registration.scope;

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'version.js',
  'reminder-core.js',
  'privacy.html',
  'css/app.css',
  'css/extras.css',
  'js/main.js',
  'js/store.js',
  'js/content.js',
  'js/audio.js',
  'js/reminders.js',
  'js/speech.js',
  'js/native.js',
  'js/speech-match.js',
  'js/speaking.js',
  'js/verbs.js',
  'js/ui.js',
  'js/check.js',
  'js/exercises.js',
  'js/steps.js',
  'js/cards.js',
  'js/recent.js',
  'js/screens/home.js',
  'js/screens/unit.js',
  'js/screens/lesson.js',
  'js/screens/extras.js',
  'js/screens/review.js',
  'js/screens/grammar.js',
  'js/screens/words.js',
  'js/screens/alphabet.js',
  'js/screens/phrasebook.js',
  'js/screens/story.js',
  'js/screens/game.js',
  'js/screens/profile.js',
  'js/screens/speak.js',
  'js/screens/verbs.js',
  'icons/icon.svg',
  'icons/icon-maskable.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

const CONTENT = [
  'content/index.json',
  'content/alphabet.json',
  'content/phrasebook.json',
  'content/glossary.json',
  'content/verbs.json',
  ...Array.from({ length: 12 }, (_, i) => `content/units/u${String(i + 1).padStart(2, '0')}.json`),
];

const abs = (path) => new URL(path, SCOPE).href;
const CONTENT_PREFIX = abs('content/');
const AUDIO_PREFIX = abs('audio/');
const INDEX = abs('index.html');
const NETWORK_WAIT = 3000; // ms before content falls back to the cached copy

/**
 * A response that came through a redirect (hosts that turn /index.html into /) may not be
 * used to answer a navigation. Re-wrap it so the cached copy carries no redirect flag.
 */
async function plain(res) {
  if (!res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

/** Cache one file of the app itself. A failure stops the install: the old, complete version stays in use. */
async function cacheOne(cache, path) {
  const res = await fetch(new Request(abs(path), { cache: 'reload' }));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  await cache.put(abs(path), await plain(res));
}

/** Course files may be missing (a unit that is not written yet): keep the copy of the old version, if any. */
async function cacheContent(cache, path) {
  try { await cacheOne(cache, path); } catch {
    const old = await caches.match(abs(path));
    if (old) await cache.put(abs(path), old);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((path) => cacheOne(cache, path)));
    await Promise.allSettled([...CONTENT, 'audio/index.json'].map((path) => cacheContent(cache, path)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('shqipe-') && n !== CACHE && n !== AUDIO_CACHE && n !== self.ShqipeReminder.CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

/** From this version's own cache: a newer version may already be filling the next one. */
async function fromCache(key) { return (await caches.open(CACHE)).match(key); }

async function put(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, await plain(response));
  } catch { /* storage full or private mode: ignore */ }
}

async function networkFirst(event, request, key) {
  const network = fetch(request);
  // Whenever the answer arrives — even after the cache has already been served — keep it.
  event.waitUntil(network.then((res) => (res && res.ok ? put(key, res.clone()) : null), () => {}));
  const SLOW = {};
  let timer;
  const first = await Promise.race([
    network.catch(() => null),
    new Promise((resolve) => { timer = setTimeout(resolve, NETWORK_WAIT, SLOW); }),
  ]);
  clearTimeout(timer);
  if (first && first !== SLOW && first.ok) return first;
  // offline, an error page, or a connection that is up but dead: use the cached copy
  const cached = await fromCache(key);
  if (cached) return cached;
  return first && first !== SLOW ? first : network; // nothing cached: wait for (or fail with) the network
}

/** Never refreshed file by file: that would mix two versions. A new version replaces the whole cache. */
async function cacheFirst(event, request, key) {
  const cached = await fromCache(key);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) event.waitUntil(put(key, res.clone()));
  return res;
}

/** Part of a cached clip for a Range request (media elements ask for byte ranges). */
async function ranged(request, response) {
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
  if (!m) return response;
  const buf = await response.arrayBuffer();
  const size = buf.byteLength;
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] !== '' && m[2] !== '' ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': response.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

/** Voice clips never change (their name is a hash of the text): cache once, serve from cache for good. */
async function audioClip(request, key) {
  const cache = await caches.open(AUDIO_CACHE);
  let res = await cache.match(key);
  if (!res) {
    const fresh = await fetch(key); // whole file, even when only a range was asked for
    if (!fresh || fresh.status !== 200) return fresh;
    try { await cache.put(key, fresh.clone()); } catch { /* storage full: still answer */ }
    res = fresh;
  }
  return request.headers.has('range') ? ranged(request, res) : res;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (/\.ics$|\/privacy\.html$/.test(url.pathname)) return; // these open as themselves, not as the app
  url.hash = '';
  url.search = '';
  let key = url.href;
  if (key === SCOPE) key = INDEX;
  if (request.mode === 'navigate' && key !== INDEX) return; // some other file, opened by itself

  if (key.startsWith(AUDIO_PREFIX) && key.endsWith('.mp3')) event.respondWith(audioClip(request, key));
  else if ((key.startsWith(CONTENT_PREFIX) || key.startsWith(AUDIO_PREFIX)) && key.endsWith('.json')) event.respondWith(networkFirst(event, request, key));
  else event.respondWith(DEV ? networkFirst(event, request, key) : cacheFirst(event, request, key));
});

// ---------- streak reminder (see reminder-core.js and js/reminders.js) ----------
async function remind(pushed) {
  const R = self.ShqipeReminder;
  const cache = await caches.open(R.CACHE);
  const key = abs(R.KEY);
  const saved = await cache.match(key);
  const state = saved ? await saved.json().catch(() => ({})) : {};
  const now = new Date();
  const msg = pushed ? R.decidePush(state, now) : R.decide(state, now);
  const icon = abs('icons/icon-192.png');
  if (msg) {
    await self.registration.showNotification(msg.title, { body: msg.body, icon, tag: R.TAG });
    state.notified = R.dayKey(now);
  } else if (pushed) {
    // Browsers insist that every push shows something: show it silently and take it away again.
    await self.registration.showNotification('Shqipe', { body: 'Nothing to do right now.', icon, tag: R.TAG, silent: true });
    for (const n of await self.registration.getNotifications({ tag: R.TAG })) n.close();
  } else return;
  if (pushed) state.pushed = now.getTime();
  await cache.put(key, new Response(JSON.stringify(state), { headers: { 'Content-Type': 'application/json' } }));
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === self.ShqipeReminder.TAG) event.waitUntil(remind(false));
});

self.addEventListener('push', (event) => { event.waitUntil(remind(true)); });

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = open.find((c) => c.url.startsWith(SCOPE));
    if (app) await app.focus(); else await self.clients.openWindow(SCOPE);
  })());
});
