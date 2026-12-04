/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR PRINCIPAL DE LA APLICACIÓN (PRODUCCIÓN)
   ubicacion: nanflix-pwa/app.js (NO BORRAR)
   ======================================================================== */

import { state, loadSessionFromStorage } from "./js/state.js";
import { initSmpteClock } from "./js/smpte-clock.js";
import { switchView, bindNavigationEvents } from "./js/navigation.js";
import {
  renderCatalog,
  loadCachedCatalogFromStorage,
  syncCatalogFromMagnetPointer
} from "./js/catalog.js";
import { bindScreeningEvents } from "./js/screening.js";
import {
  updateBalancesUI,
  renderLedger,
  initBoothTicker,
  bindTaquillaEvents,
  syncOnChainNanoBalance,
  openTaquilla
} from "./js/taquilla.js";
import {
  initMagnetSelector,
  renderGamification,
  bindGamificationEvents
} from "./js/gamification.js";
import {
  syncIdentityUI,
  bindProfileEvents,
  syncRemoteSessionOnBoot
} from "./js/profile.js";
import { apiGetCatalogPointer } from "./js/sheets-api.js";
import "./js/nano.js";

const VALID_VIEWS = new Set([
  "cartelera",
  "peliculas",
  "series",
  "cabina",
  "gamificacion",
  "teatro",
  "perfil"
]);

function syncGlobalWireIdentityBridge() {
  if (typeof window === "undefined") return;
  window.appState = state;

  const id = state?.identity || {};
  const wallet = String(
    id.activeNanoAddress || id.nanoAddress || id.wallet || state.activeNanoAddress || ""
  ).trim();
  const pgp = String(
    id.activePgpFingerprint ||
      id.sovereign?.pgpFingerprint ||
      id.pgpFingerprint ||
      state.activePgpFingerprint ||
      ""
  )
    .replace(/\s+/g, "")
    .toUpperCase();

  try {
    if (typeof localStorage !== "undefined") {
      if (wallet) localStorage.setItem("nanflix_nano_address", wallet);
      if (pgp) localStorage.setItem("nanflix_pgp_fingerprint", pgp);
    }
  } catch (_) {
    // Ignorar restricciones de almacenamiento en modo privado
  }

  // Re-anunciar credenciales en conexiones WebTorrent activas si existen
  const client = window.nanflixTorrentClient || window.wtClient;
  if (client && Array.isArray(client.torrents)) {
    for (const torrent of client.torrents) {
      if (!torrent?.wires) continue;
      for (const wire of torrent.wires) {
        wire.nanflixAnnounceCredentials?.();
      }
    }
  }
}

/**
 * 1. Arranca relojes, selectores y motores en segundo plano
 */
function initServices() {
  initSmpteClock();
  initBoothTicker();
  initMagnetSelector();
}

/**
 * 2. Conecta los controladores de eventos de cada dominio y ciclo de visibilidad PWA
 */
function initEventListeners() {
  bindNavigationEvents({
    onCatalogChange: renderCatalog,
    onGamificationEnter: renderGamification,
    onProfileEnter: syncIdentityUI
  });
  bindScreeningEvents();
  bindTaquillaEvents();
  bindGamificationEvents();
  bindProfileEvents();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      syncGlobalWireIdentityBridge();
      if (state.identity?.provisioned) {
        syncOnChainNanoBalance({ silent: true });
      }
    }
  });

  document.addEventListener("nanflix:identity-updated", () => {
    syncGlobalWireIdentityBridge();
    syncIdentityUI();
    updateBalancesUI();
  });

  document.addEventListener("nanflix:payment-receipt", () => {
    updateBalancesUI();
    renderLedger();
    if (state.identity?.provisioned) {
      syncOnChainNanoBalance({ silent: true });
    }
  });
}

/**
 * 3. Sincroniza el estado restaurado y la caché verificada con el DOM montado
 */
function hydrateUI() {
  syncGlobalWireIdentityBridge();
  syncIdentityUI();
  updateBalancesUI();
  renderCatalog();
  renderLedger();
  renderGamification();
}

/**
 * 4. Procesa accesos directos (shortcuts) y protocolos (magnet / web+nano)
 */
function handleLaunchParams() {
  const url = new URL(window.location.href);
  const params = url.searchParams;
  let handled = false;

  const requestedView = params.get("view");
  if (requestedView && VALID_VIEWS.has(requestedView)) {
    switchView(requestedView);
    handled = true;
  }

  const magnetUri = params.get("magnet");
  if (magnetUri && magnetUri.startsWith("magnet:?xt=urn:btih:")) {
    console.info("[NANFLIX P2P] Bobina magnética recibida por protocolo:", magnetUri);
    switchView("gamificacion");
    const previewEl = document.getElementById("magnetLinkPreview");
    if (previewEl) previewEl.textContent = magnetUri;
    handled = true;
  }

  const nanoUri = params.get("nano");
  if (nanoUri) {
    console.info("[NANFLIX XNO] Solicitud de pago Nano recibida:", nanoUri);
    state.pendingNanoUri = nanoUri;
    openTaquilla();
    handled = true;
  }

  if (handled && window.history?.replaceState) {
    window.history.replaceState({}, document.title, url.pathname);
  }
}

/**
 * 5. Sincronización asíncrona en segundo plano (Sheets + RPC Nano + Catálogo PGP/WebTorrent)
 */
async function syncProductionNetworkState() {
  const sessionTask = (async () => {
    await syncRemoteSessionOnBoot();
    syncGlobalWireIdentityBridge();
    syncIdentityUI();
  })();

  const catalogTask = (async () => {
    try {
      const pointerRes = await apiGetCatalogPointer();
      if (pointerRes?.ok && pointerRes.magnetURI) {
        await syncCatalogFromMagnetPointer(pointerRes.magnetURI);
        renderCatalog();
        initMagnetSelector();
      }
    } catch (err) {
      console.warn(
        "[NANFLIX BOOT] Sincronización de catálogo P2P diferida (usando caché verificada):",
        err.message
      );
    }
  })();

  const balanceTask = (async () => {
    if (state.identity?.provisioned) {
      await syncOnChainNanoBalance({ silent: true });
    }
    await sessionTask;
    if (state.identity?.provisioned) {
      await syncOnChainNanoBalance({ silent: true });
    }
  })();

  await Promise.allSettled([sessionTask, catalogTask, balanceTask]);
}

/**
 * 6. Registra el Service Worker y gestiona actualizaciones de cabina
 */
function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register("./sw.js");
      console.info("[NANFLIX SW] Activo en ámbito:", reg.scope);

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        newWorker?.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            console.info("[NANFLIX SW] Nueva versión de cabina lista en caché.");
          }
        });
      });
    } catch (err) {
      console.warn("[NANFLIX SW] Error de registro:", err);
    }
  };

  if (document.readyState === "complete") {
    register();
  } else {
    window.addEventListener("load", register, { once: true });
  }
}

/**
 * Punto de entrada principal
 */
function initApp() {
  if (typeof window !== "undefined") {
    if (window.__nanflixBooted) return;
    window.__nanflixBooted = true;
  }

  try {
    // Fase 1: Restaurar sesión real y último catálogo verificado por PGP desde localStorage
    loadSessionFromStorage();
    loadCachedCatalogFromStorage();

    // Fase 2: Inicializar servicios y enlazar controladores
    initServices();
    initEventListeners();

    // Fase 3: Hidratar vistas y resolver deep-links / protocolos PWA
    hydrateUI();
    handleLaunchParams();

    // Fase 4: Registrar SW y sincronizar red Nano + catálogo firmado en segundo plano
    registerServiceWorker();
    syncProductionNetworkState();
  } catch (err) {
    console.error("[NANFLIX BOOT] Error crítico durante el arranque:", err);
  }
}

initApp();