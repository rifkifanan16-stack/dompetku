// Dompetku service worker: cache-first app shell. Bump CACHE on each release.
const CACHE = "dompetku-v1";
const SHELL = ["/", "/index.html", "/manifest.json", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  // Page loads: serve the cached shell instantly, refresh it in the background.
  if (req.mode === "navigate") {
    e.respondWith(
      caches.match("/index.html").then((cached) => {
        const update = fetch(req)
          .then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("/index.html", copy)); }
            return res;
          })
          .catch(() => cached);
        if (cached) { e.waitUntil(update.catch(() => {})); return cached; }
        return update;
      })
    );
    return;
  }

  // Assets (hashed JS/CSS, icons): cache-first, filled on first online visit.
  e.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
    )
  );
});
