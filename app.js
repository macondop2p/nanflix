/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR PRINCIPAL DE LA APLICACIÓN (PRODUCCIÓN)
   ubicacion: nanflix-pwa/app.js(NO BORRAR)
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

  // Al regresar a la PWA desde Natrium/Nault u otra pestaña, verificar depósitos XNO on-chain
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.identity?.provisioned) {
      syncOnChainNanoBalance({ silent: true });
    }
  });
}

/**
 * 3. Sincroniza el estado restaurado y la caché verificada con el DOM montado
 */
function hydrateUI() {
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
  const tasks = [
    // A. Rehidratar perfil desde Google Sheets si existe sesión provisionada
    syncRemoteSessionOnBoot(),

    // B. Obtener puntero magnético del catálogo desde Sheets y verificar firma PGP (macondo-claves)
    (async () => {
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
    })()
  ];

  // C. Consultar balance real y embolsar bloques pendientes en la red Nano (XNO) sin esperar a Sheets
  if (state.identity?.provisioned) {
    tasks.push(syncOnChainNanoBalance({ silent: true }));
  }

  await Promise.allSettled(tasks);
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