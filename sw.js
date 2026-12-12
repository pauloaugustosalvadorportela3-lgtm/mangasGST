// ==========================================
// SERVICE WORKER — QuadrinhosGST
// Arquivos do site: rede primeiro, cache como reserva (offline).
// Bibliotecas de CDN e fontes: cache com atualização em segundo plano.
// O Supabase (listas e arquivos grandes) nunca passa pelo cache.
// ==========================================

const CACHE_NAME = "quadrinhosgst-v1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./script.js",
  "./utils.js",
  "./api.js",
  "./store.js",
  "./gestures.js",
  "./cbr-reader.js",
  "./pdf-reader.js",
  "./catalog.js",
  "./manifest.json",
  "./icons/icon.svg"
];

const CDN_HOSTS = [
  "esm.sh",
  "cdn.jsdelivr.net",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.allSettled(APP_SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names
          .filter(name => name !== CACHE_NAME)
          .map(name => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await fetch(request);

    if (response.ok) cache.put(request, response.clone());

    return response;
  } catch (error) {
    const cached = await cache.match(request);

    if (cached) return cached;

    if (request.mode === "navigate") {
      const page = await cache.match("./index.html");
      if (page) return page;
    }

    throw error;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const update = fetch(request)
    .then(response => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  return cached || (await update) || Response.error();
}

self.addEventListener("fetch", event => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.hostname.endsWith("supabase.co")) return;

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
