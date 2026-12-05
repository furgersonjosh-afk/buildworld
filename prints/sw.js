/* Baller Prints service worker.
   Scope is the prints directory only (/buildworld/prints/ on GitHub Pages).
   Do not delete the Build World game cache (buildworld-v*); Cache Storage is
   shared by origin, and the game's worker owns those entries. */
const CACHE = "baller-prints-v3";
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./catalog.json",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map(async (url) => {
      try { await cache.add(url); } catch (e) {}
    }));
    try {
      const cat = await fetch("./catalog.json").then((r) => r.json());
      await Promise.all((cat || []).map(async (item) => {
        if (!item || !item.preview) return;
        try { await cache.add("./previews/" + item.preview); } catch (e) {}
      }));
    } catch (e) {}
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith("baller-prints-") && k !== CACHE)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "skip-waiting") self.skipWaiting();
});

function inPrintsScope(url) {
  try {
    const scopePath = new URL(self.registration.scope).pathname;
    return url.origin === self.location.origin && url.pathname.startsWith(scopePath);
  } catch (e) {
    return false;
  }
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
    return res;
  } catch (e) {
    const hit = await caches.match(req);
    if (hit) return hit;
    if (req.mode === "navigate") {
      const shell = await caches.match("./index.html");
      if (shell) return shell;
    }
    return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  // AI backend and the printer are other origins. Let the browser handle them.
  if (url.origin !== self.location.origin) return;
  if (!inPrintsScope(url)) return;
  // G-code is large. Always use the network; the print screen has an SD-card fallback.
  if (url.pathname.endsWith(".gcode")) return;
  const fresh = req.mode === "navigate"
    || url.pathname.endsWith("/")
    || /\.(html|js|css|json)$/i.test(url.pathname);
  event.respondWith(fresh ? networkFirst(req) : cacheFirst(req));
});
