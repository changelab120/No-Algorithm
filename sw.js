/* No Algorithm — Service Worker
 * - App shell precache (offline UI)
 * - Network-first for same-origin assets, cache fallback when offline
 * - Android Web Share Target query parameter handling (?title=&text=&url=)
 * - Cross-origin requests (YouTube player / thumbnails / Google API / fonts) pass through
 */
const VERSION = 'v1.5.5';
const CACHE_NAME = `no-distraction-${VERSION}`;

const absolute = (path) => new URL(path, self.location).href;
const SHELL_URL = absolute('./index.html');
const OFFLINE_URL = absolute('./offline.html');

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/parser.js',
  './js/storage.js',
  './js/player.js',
  './js/timer.js',
  './js/search.js',
  './js/feed.js',
  './js/rewards.js',
  './js/noise.js',
  './js/archive.js',
  './js/certificate.js',
  './js/confetti.js',
  './js/util.js',
  './js/i18n.js',
  './js/leaderboard.js',
  './js/hall.js',
  './js/nav.js',
  './js/exit-quotes.js',
  './js/locales/en.js',
  './js/locales/zh.js',
  './js/locales/hi.js',
  './js/locales/es.js',
  './js/locales/fr.js',
  './js/locales/pt.js',
  './js/locales/ja.js',
  './js/locales/id.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
].map(absolute);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' })));
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('no-distraction-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_VERSION' && event.source) {
    event.source.postMessage({ type: 'VERSION', version: VERSION });
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Cross-origin traffic is never intercepted:
  // YouTube IFrame API / embeds, i.ytimg.com thumbnails, googleapis.com search, font CDN.
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  event.respondWith(handleAsset(request));
});

function isShareTarget(url) {
  return (
    url.searchParams.has('title') ||
    url.searchParams.has('text') ||
    url.searchParams.has('url')
  );
}

function isAppShellPath(url) {
  return url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
}

async function handleNavigation(request, url) {
  // Share Target launch: serve the cached app shell immediately so shared content
  // opens fast even on a weak connection. The page itself parses ?title=&text=&url=.
  if (isShareTarget(url)) {
    const cachedShell = await caches.match(SHELL_URL, { ignoreSearch: true });
    if (cachedShell) return cachedShell;
  }

  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      if (isAppShellPath(url)) {
        const cache = await caches.open(CACHE_NAME);
        // Store under the clean shell URL so offline launches (with or without query) match.
        cache.put(SHELL_URL, fresh.clone());
      }
      return fresh;
    }
    const cachedShell = await caches.match(SHELL_URL);
    if (cachedShell) return cachedShell;
    const offline = await caches.match(OFFLINE_URL);
    return offline || fresh;
  } catch (error) {
    const cachedShell = await caches.match(SHELL_URL);
    if (cachedShell) return cachedShell;
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>오프라인</title><p style="font-family:system-ui;padding:24px">오프라인 상태예요. 연결을 확인한 뒤 다시 열어 주세요.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      cache.put(request, fresh.clone());
    }
    return fresh;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.destination === 'document') {
      const shell = (await cache.match(SHELL_URL)) || (await cache.match(OFFLINE_URL));
      if (shell) return shell;
    }
    return new Response('Offline', {
      status: 503,
      statusText: 'Offline',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
