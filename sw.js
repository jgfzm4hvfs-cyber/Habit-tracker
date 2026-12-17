const APP_VERSION = "20261217c";
const CACHE_NAME = "discipline-os-cache-v43";
const APP_ASSETS = ["./", "./index.html", "./styles.css?v=20261019b", "./cloud-config.js?v=20260214", "./sync-merge.js?v=20261217c", "./app.js?v=20261217c", "./manifest.webmanifest?v=20261017k", "./apple-touch-icon.png?v=20261017k", "./icons/amulet.svg?v=20261017k", "./icons/amulet-192.png?v=20261017k", "./icons/amulet-512.png?v=20261017k", "./amulet.css?v=20261024a", "./amulet.js?v=20261024a", "./train.css?v=20261217c", "./train.js?v=20261217c", "./ui.css?v=20261019b", "./ui.js?v=20261019b"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // Skip the browser's HTTP cache, which can still hold the previous
      // release's files for a few minutes after a publish.
      .then((cache) => cache.addAll(APP_ASSETS.map((asset) => new Request(asset, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim())
      .then(async () => {
        // Older installed copies otherwise keep running the broken sign-in
        // code indefinitely. Their habit edits are already persisted locally.
        const pages = await self.clients.matchAll({ type: "window" });
        await Promise.all(pages.map(async (page) => {
          const url = new URL(page.url);
          if (url.searchParams.get("v") === APP_VERSION) return;
          url.searchParams.set("v", APP_VERSION);
          try { await page.navigate(url.href); } catch (_) { /* A closed page needs no update. */ }
        }));
      }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.pathname.endsWith("/cloud-config.js")) {
    // Start from the cached configuration; refresh it for the next visit.
    // A slow or unavailable network must not block the app's startup scripts.
    const refresh = fetch(request)
      .then(async (response) => {
        if (!response.ok) return null;
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
        return response;
      })
      .catch(() => null);
    event.waitUntil(refresh.then(() => undefined));
    event.respondWith(
      caches.match(request).then((cached) =>
        cached || refresh.then((response) => response || Response.error()),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match("./index.html"));
    }),
  );
});
