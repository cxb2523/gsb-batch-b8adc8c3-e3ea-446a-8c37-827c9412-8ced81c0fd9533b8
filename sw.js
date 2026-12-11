/* Offline shell cache for the webport.
 *
 * The game stores its ~300 MB of WASM/data chunks in Cache Storage
 * (`gdwasm-assets`, written by the loader in index.html), so a boot without a
 * connection works once those files have been fetched. What was missing is the
 * page itself: with no network the browser cannot open index.html, so the
 * cached game files are unreachable. This worker keeps the shell in its own
 * cache and answers navigations from it when the network is gone.
 *
 * Consistency rules:
 *  - Navigating always prefers the network, so publishing a new index.html is
 *    picked up on the next online visit instead of serving an old shell.
 *  - Every successful navigation refreshes the cached copy, so an index-only
 *    deploy (sw.js unchanged) still updates the offline shell.
 *  - On activation the previous shell cache is removed, so old and new shells
 *    are never mixed.
 *  - The cache has a fixed set of keys, so repeated refreshes cannot grow it.
 *
 * The game is a single page, so there is nothing else to cache here. Requests
 * for same-origin assets (the level relay, song files, texture packs) are left
 * alone on purpose: caching them would duplicate data the page already stores
 * and could serve stale levels.
 */
const SHELL_CACHE = 'gd-shell-v2';
const SHELL_PREFIX = 'gd-shell-';
const CORE = ['/', '/index.html'];
const NAV_TIMEOUT_MS = 12000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // addAll is all-or-nothing; add individually so one 404 cannot brick install.
    await Promise.all(CORE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await cache.put(url, res.clone());
      } catch (e) {
        /* offline install: keep whatever an older shell cache already has */
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Only drop the previous shell once the new one actually holds the page.
    // If install ran offline, an older gd-shell-* cache is the only copy we
    // have; shellResponse() still reads it through caches.match().
    let populated = false;
    try {
      const cache = await caches.open(SHELL_CACHE);
      populated = (await cache.keys()).length > 0;
    } catch (e) { /* ignore */ }
    if (populated) {
      const names = await caches.keys();
      await Promise.all(names.map((name) =>
        name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE
          ? caches.delete(name)
          : Promise.resolve()
      ));
    }
    await self.clients.claim();
  })());
});

function offlinePage() {
  return new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Geometry Dash Webport - Offline</title>' +
    '<body style="background:#1e1e1e;color:#ddd;font:15px/1.6 system-ui,sans-serif;margin:0;' +
    'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box">' +
    '<main style="max-width:460px">' +
    '<h1 style="font-size:20px;margin:0 0 10px;color:#fff">You are offline</h1>' +
    '<p>This device has not finished downloading the game yet, so there is nothing to start while there is no connection.</p>' +
    '<p>Connect to the internet once and let the game finish loading. After that it can be opened offline.</p>' +
    '<p><button id="retry" type="button" style="font:15px system-ui,sans-serif;padding:10px 16px;' +
    'border:1px solid #666;border-radius:6px;background:#2b2b2b;color:#fff;cursor:pointer">Retry</button>' +
    '<span id="state" style="margin-left:10px;color:#9a9a9a;font-size:13px"></span></p>' +
    '<p style="color:#8a8a8a;font-size:13px">The page reloads by itself as soon as the connection comes back.</p>' +
    '</main>' +
    '<script>(function(){' +
    'var b=document.getElementById("retry"),s=document.getElementById("state");' +
    'function go(){location.reload();}' +
    'b.addEventListener("click",function(){s.textContent="Retrying...";go();});' +
    'function online(){s.textContent="Back online - reloading...";go();}' +
    'window.addEventListener("online",online);' +
    'window.addEventListener("offline",function(){s.textContent="Still offline.";});' +
    'if(navigator.onLine)setTimeout(online,800);' +
    '})();<\/script></body></html>',
    {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}

async function shellResponse() {
  // caches.match() searches every cache, so this also finds a shell left by an
  // older worker when the upgrade installed while offline.
  return (await caches.match('/')) ||
    (await caches.match('/index.html')) ||
    offlinePage();
}

async function rememberShell(response) {
  // Clone before the first await so both bodies are still readable, and so the
  // caller can hand the original response to the tab immediately.
  let root, index;
  try {
    root = response.clone();
    index = response.clone();
  } catch (e) {
    return;
  }
  try {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put('/', root);
    // Keep both keys pointing at the same shell so either can be served.
    await cache.put('/index.html', index);
  } catch (e) { /* quota/private mode: serving from network still works */ }
  // If install had to run offline, activation could not purge the old shell.
  // Now that the new shell is present, drop any other shell cache so repeated
  // refreshes cannot accumulate one cache per worker version.
  try {
    const names = await caches.keys();
    await Promise.all(names.map((name) =>
      name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE
        ? caches.delete(name)
        : Promise.resolve()
    ));
  } catch (e) { /* ignore */ }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== '/' && url.pathname !== '/index.html') return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      // A navigation is the app start: ask the network first so an update is
      // visible immediately, but never leave the tab spinning (or reachable
      // only after the browser's own multi-minute timeout).
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(() => { if (controller) controller.abort(); }, NAV_TIMEOUT_MS);
      try {
        // fetch(req, {signal}) rather than new Request(req, {signal}): cloning a
        // navigate-mode request is disallowed by the Fetch spec in some
        // browsers, while passing an init to fetch() is always supported.
        const res = await fetch(req, controller ? { signal: controller.signal } : undefined);
        if (res && res.ok) {
          rememberShell(res).catch(() => {});
          return res;
        }
        throw new Error('bad status ' + (res && res.status));
      } catch (e) {
        // Offline, slow network or server error: serve the stored shell.
        return shellResponse();
      } finally {
        clearTimeout(timer);
      }
    })());
    return;
  }

  // Same-page asset requests (favicon, manifest probes) are not cached here.
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const res = await fetch(req);
      return res;
    } catch (e) {
      return new Response('', { status: 504 });
    }
  })());
});
