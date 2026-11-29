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
  return new Promise(resolve => {
    document.addEventListener("DOMContentLoaded", resolve, { once: true });
  });
}

async function bootstrapAdminUI() {
  try {
    await waitForDomReady();

    for (const slot of COMPONENT_SLOTS) {
      mountSlot(slot);
    }

    // Arranca el orquestador principal solo cuando todos los IDs de las 4 pestañas y modales ya existen en el DOM
    await import("../app.js");
  } catch (err) {
    console.error("[NANFLIX ADMIN UI-LOADER] Error ensamblando la interfaz:", err);
    const main = document.getElementById("adminMainContent") || document.body;
    main.innerHTML = `
      <div style="padding: 1.5rem; margin: 1rem; border: 1px solid #d92525; background: #151413; color: #eae6df; font-family: monospace;">
        <strong>[NANFLIX ADMIN // ERROR DE MONTAJE]</strong><br />
        ${String(err.message || err)}
      </div>
    `;
  }
}

bootstrapAdminUI();