/* ========================================================================
   NANFLIX ADMIN // CARGADOR MODULAR DE INTERFAZ DE CABINA
   ubicacion: admin/components/admin-ui-loader.js
   ======================================================================== */

import { renderAdminTopbar } from "./admin-topbar.js";
import { renderTabCatalog } from "./tab-catalog.js";
import { renderTabTrackers } from "./tab-trackers.js";
import { renderTabSettings } from "./tab-settings.js";
import { renderTabTelemetry } from "./tab-telemetry.js";
import { renderReelEditorModal } from "./modal-reel-editor.js";

const COMPONENT_SLOTS = Object.freeze([
  { mountId: "mount-admin-header", render: renderAdminTopbar, required: true },
  { mountId: "mount-tab-catalog", render: renderTabCatalog, required: true },
  { mountId: "mount-tab-trackers", render: renderTabTrackers, required: true },
  { mountId: "mount-tab-settings", render: renderTabSettings, required: true },
  { mountId: "mount-tab-telemetry", render: renderTabTelemetry, required: true },
  { mountId: "mount-admin-modals", render: renderReelEditorModal, required: true }
]);

const REQUIRED_GLOBALS = Object.freeze([
  "openpgp",
  "WebTorrent",
  "MP4Box",
  "NanocurrencyWeb"
]);

function mountSlot({ mountId, render, required }) {
  const host = document.getElementById(mountId);
  if (!host) {
    if (required) {
      throw new Error(`Punto de montaje obligatorio no encontrado en admin/index.html: #${mountId}`);
    }
    return false;
  }
  host.outerHTML = render();
  return true;
}

function waitForDomReady() {
  if (document.readyState !== "loading") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    document.addEventListener("DOMContentLoaded", resolve, { once: true });
  });
}

function warnMissingLibraries() {
  const missing = REQUIRED_GLOBALS.filter((name) => typeof window[name] === "undefined");
  if (missing.length > 0) {
    console.warn(
      `[NANFLIX ADMIN UI-LOADER] Librerías globales no detectadas antes de arrancar app.js: ${missing.join(", ")}`
    );
  }
}

function auditInlineStyleAttributes() {
  const styledNodes = document.querySelectorAll("[style]");
  if (styledNodes.length > 0) {
    console.warn(
      "[NANFLIX ADMIN UI-LOADER] Elementos con atributo inline style (bloqueados por CSP style-src 'self'):",
      Array.from(styledNodes).map((el) => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || "(sin id)",
        className: el.className || "",
        style: el.getAttribute("style")
      }))
    );
  }
}

function renderFatalBootError(err) {
  const main = document.getElementById("adminMainContent") || document.body;
  main.replaceChildren();

  const banner = document.createElement("div");
  banner.className = "noscript-banner boot-error-banner";
  banner.setAttribute("role", "alert");

  const title = document.createElement("strong");
  title.textContent = "[NANFLIX ADMIN // ERROR DE MONTAJE]";

  const br = document.createElement("br");
  const detail = document.createTextNode(String(err?.message || err || "Error desconocido"));

  banner.append(title, br, detail);
  main.appendChild(banner);
}

async function bootstrapAdminUI() {
  try {
    await waitForDomReady();
    warnMissingLibraries();

    for (const slot of COMPONENT_SLOTS) {
      mountSlot(slot);
    }

    auditInlineStyleAttributes();

    // Arranca el orquestador principal solo cuando todos los IDs de las 4 pestañas y modales ya existen en el DOM
    await import("../app.js");
  } catch (err) {
    console.error("[NANFLIX ADMIN UI-LOADER] Error ensamblando la interfaz:", err);
    renderFatalBootError(err);
  }
}

bootstrapAdminUI();