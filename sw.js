// Offline cache for the app shell. The cache name follows the app version in js/version.js,
// so every release (version bump) gets a fresh cache.
importScripts('js/version.js');
const VERSION = `nt-${self.APP_VERSION}`;
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/version.js', 'js/app.js', 'js/music.js', 'js/store.js', 'js/midi.js', 'js/staff.js', 'js/keyboard.js', 'js/stats.js',
  'js/audio.js', 'js/notes-ex.js', 'js/rhythm.js', 'js/rhythm-ex.js', 'js/ladder.js', 'js/session.js', 'js/coach.js', 'js/updates.js', 'js/songs.js', 'js/game-ex.js', 'js/log.js', 'js/runlog.js', 'js/ai-export.js', 'js/recordings.js', 'js/recorder-ui.js', 'js/song-format.js', 'js/song-import.js', 'js/songs-ui.js',
  'vendor/opensheetmusicdisplay-2.3.1.min.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' – take the files from the server, not from the browser's HTTP cache (GitHub Pages: max-age 600)
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first (so updates on the server show up), cache as offline fallback.
// Same-origin files are revalidated with the server on every load (cache: 'no-cache'; unchanged files cost a
// 304), so after a release the page never gets a mix of old (HTTP-cached) and new files.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Update checks (js/version.js?check=…) always go to the network and are never cached.
  if (url.searchParams.has('check')) return;
  const same = url.origin === self.location.origin;
  const req = !same ? e.request
    : e.request.mode === 'navigate' ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
