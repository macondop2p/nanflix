/* ========================================================================
   NANFLIX // 35MM - SERVICE WORKER (OFFLINE-FIRST PWA - PRODUCCIÓN)
   ubicacion: nanflix-pwa/sw.js
   ======================================================================== */

const CACHE_VERSION = "nanflix-35mm-v1.3.0";
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const VENDOR_CACHE = `vendor-${CACHE_VERSION}`;

// Librerías criptográficas y P2P pesadas (Cache-First)
const VENDOR_ASSETS = [
  "./libs/webtorrent.min.js",
  "./libs/openpgp.min.js",
  "./libs/nanocurrency.min.js"
];

// Shell PWA, estilos, iconografía y módulos de aplicación
const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",

  // Hojas de estilo modulares (style/)
  "./style/01-tokens-reset.css",
  "./style/02-tickets-buttons.css",
  "./style/03-shell-navigation.css",
  "./style/04-catalog-cards.css",
  "./style/05-gamification.css",
  "./style/06-profile-security.css",
  "./style/07-modals-projector.css",
  "./style/08-responsive.css",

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

  // Motor WebTorrent & Handshake Nano BEP 10 (webtorrent/)
  "./webtorrent/console-logs.js",
  "./webtorrent/nano-handshake.js",
  "./webtorrent/torrent-control.js",
  "./webtorrent/wt-client.js",
  "./webtorrent/wire-accounting.js",
  "./webtorrent/magnet-text-fetcher.js",
  "./webtorrent/progressive-stream.js",
  "./webtorrent/booth-telemetry.js",
  "./webtorrent/mse-buffer-pipeline.js",
  "./webtorrent/iso-bmff-inspector.js",

  // Módulos de Lógica (js/)
  "./js/constants.js",
  "./js/state.js",
  "./js/utils.js",
  "./js/nano.js",
  "./js/sheets-api.js",
  "./js/smpte-clock.js",
  "./js/navigation.js",
  "./js/catalog.js",
  "./js/screening.js",
  "./js/screening/accounting.js",
  "./js/screening/settlement.js",
  "./js/screening/stream-player.js",
  "./js/screening/projector-ui.js",
  "./js/taquilla.js",
  "./js/gamification.js",
  "./js/profile.js"
];

// 1. INSTALACIÓN: Precacheo paralelo bypassing caché HTTP del navegador
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const [staticCache, vendorCache] = await Promise.all([
        caches.open(STATIC_CACHE),
        caches.open(VENDOR_CACHE)
      ]);

      await Promise.allSettled([
        ...APP_ASSETS.map(async (url) => {
          try {
            const res = await fetch(new Request(url, { cache: "reload" }));
            if (res.ok) await staticCache.put(url, res);
          } catch (err) {
            console.warn(`[SW] Omitido en precaché (${url}):`, err?.message || err);
          }
        }),
        ...VENDOR_ASSETS.map(async (url) => {
          try {
            const cached = await vendorCache.match(url);
            if (cached) return;
            const res = await fetch(new Request(url, { cache: "reload" }));
            if (res.ok) await vendorCache.put(url, res);
          } catch (err) {
            console.warn(`[SW] Error precacheando librería (${url}):`, err?.message || err);
          }
        })
      ]);

      await self.skipWaiting();
    })()
  );
});

// 2. ACTIVACIÓN: Purga de cachés de versiones anteriores y toma de control
self.addEventListener("activate", (event) => {
  const activeCaches = new Set([STATIC_CACHE, VENDOR_CACHE]);

  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !activeCaches.has(key)).map((oldKey) => caches.delete(oldKey))
      );
      await self.clients.claim();
    })()
  );
});

// 3. INTERCEPTACIÓN DE RED (FETCH)
self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Guardia contra bug de DevTools en Chromium
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") {
    return;
  }

  // Solo interceptar GET
  if (request.method !== "GET") return;

  // No interceptar streaming multimedia por rangos de bytes (HTTP 206)
  if (request.headers.has("range")) return;

  const url = new URL(request.url);

  // Ignorar esquemas no HTTP/HTTPS (wss, magnet, blob, chrome-extension)
  if (!url.protocol.startsWith("http")) return;

  // Bypass directo a red para nodos RPC Nano, Google Apps Script, Trackers y Faucets
  if (url.origin !== self.location.origin) {
    return;
  }

  // Nunca servir sw.js desde caché
  if (url.pathname.endsWith("/sw.js")) {
    event.respondWith(fetch(new Request(request, { cache: "no-store" })));
    return;
  }

  // A. Navegación HTML (shortcuts ?view= y protocolos ?magnet= / ?nano=): Network-First
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(new Request(request, { cache: "no-store" }));
          if (networkResponse && networkResponse.ok && networkResponse.type === "basic") {
            const cache = await caches.open(STATIC_CACHE);
            cache.put("./index.html", networkResponse.clone());
            return networkResponse;
          }
          throw new Error(`HTTP ${networkResponse?.status || "ERR"}`);
        } catch {
          const cachedShell = await caches.match("./index.html", { ignoreSearch: true });
          return (
            cachedShell ||
            new Response("Sin conexión a cabina 35mm.", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" }
            })
          );
        }
      })()
    );
    return;
  }

  // B. Librerías pesadas en /libs/ (WebTorrent, OpenPGP, Nanocurrency): Cache-First
  if (url.pathname.includes("/libs/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VENDOR_CACHE);
        const cachedLib = await cache.match(request);
        if (cachedLib) return cachedLib;

        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return new Response("", { status: 504, statusText: "Offline Vendor Lib" });
        }
      })()
    );
    return;
  }

  // C. Módulos ES (.js) y Hojas de Estilo (.css): Network-First con respaldo offline
  if (url.pathname.endsWith(".js") || url.pathname.endsWith(".css")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        try {
          const networkResponse = await fetch(new Request(request, { cache: "no-store" }));
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
            cache.put(request, networkResponse.clone());
            return networkResponse;
          }
          throw new Error(`HTTP ${networkResponse?.status || "ERR"}`);
        } catch {
          const cachedAsset = await cache.match(request);
          return cachedAsset || new Response("", { status: 504, statusText: "Offline Asset" });
        }
      })()
    );
    return;
  }

  // D. Manifiesto e iconografía local: Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cachedResponse = await cache.match(request);

      const networkPromise = fetch(new Request(request, { cache: "no-cache" }))
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === "basic") {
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

// 4. MENSAJES DESDE LA APP (Actualización inmediata o limpieza bajo demanda)
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }

  if (event.data?.type === "CLEAR_ALL_CACHES") {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))));
  }
});