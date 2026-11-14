/* ========================================================================
   NANFLIX // 35MM - SERVICE WORKER (OFFLINE-FIRST PWA)
   ======================================================================== */

const CACHE_VERSION = "nanflix-35mm-v1.0.2";
const STATIC_CACHE = `static-${CACHE_VERSION}`;

// Activos locales de la estructura modularizada
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon.svg",

  // Módulos de UI (components/)
  "./components/ui-loader.js",
  "./components/topbar.js",
  "./components/sidebar.js",
  "./components/view-catalog.js",
  "./components/view-cabina.js",
  "./components/view-gamificacion.js",
  "./components/view-teatro.js",
  "./components/view-perfil.js",
  "./components/bottombar.js",
  "./components/modals.js",

  // Módulos de Lógica (js/)
  "./js/constants.js",
  "./js/state.js",
  "./js/utils.js",
  "./js/sheets-api.js",
  "./js/smpte-clock.js",
  "./js/navigation.js",
  "./js/catalog.js",
  "./js/screening.js",
  "./js/taquilla.js",
  "./js/gamification.js",
  "./js/profile.js"
];

// 1. INSTALACIÓN: Precacheo resiliente de módulos antes de activar
self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        PRECACHE_ASSETS.map(url =>
          cache.add(url).catch(err => console.warn(`[SW] No se pudo precachear ${url}:`, err))
        )
      );
      await self.skipWaiting();
    })()
  );
});

// 2. ACTIVACIÓN: Limpieza de cachés obsoletos y toma de control de clientes
self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key !== STATIC_CACHE)
          .map(oldKey => caches.delete(oldKey))
      );
      await self.clients.claim();
    })()
  );
});

// 3. INTERCEPTACIÓN DE RED (FETCH)
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);

  // Ignorar métodos distintos de GET (ej. POST a Apps Script o nodos RPC Nano)
  if (request.method !== "GET") return;

  // Ignorar esquemas no HTTP/HTTPS (chrome-extension, wss, magnet, blob)
  if (!url.protocol.startsWith("http")) return;

  // Bypass directo a red para APIs externas (Google Apps Script, RPC Nano, Faucets, Trackers)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Navegación HTML (incluye shortcuts ?view=... y protocolos ?magnet=...): Network-First
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put("./index.html", networkResponse.clone());
          }
          return networkResponse;
        } catch (_) {
          const cachedShell = await caches.match("./index.html", { ignoreSearch: true });
          return cachedShell || new Response("Sin conexión a cabina 35mm.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
        }
      })()
    );
    return;
  }

  // Módulos JS, CSS e iconografía local: Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cachedResponse = await cache.match(request);

      const networkPromise = fetch(request)
        .then(networkResponse => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            networkResponse.type === "basic"
          ) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cachedResponse) {
        return cachedResponse;
      }

      const freshResponse = await networkPromise;
      return freshResponse || new Response("", { status: 504, statusText: "Offline" });
    })()
  );
});

// 4. MENSAJES DESDE LA APP (Actualización bajo demanda)
self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});