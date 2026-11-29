/* ========================================================================
   NANFLIX ADMIN // CARGADOR MODULAR DE INTERFAZ DE CABINA
   ubicacion: admin/components/admin-ui-loader.js
   ======================================================================== */

import { renderAdminTopbar } from "./admin-topbar.js";
import { renderTabCatalog } from "./tab-catalog.js";
import { renderTabSettings } from "./tab-settings.js";
import { renderTabTelemetry } from "./tab-telemetry.js";
import { renderReelEditorModal } from "./modal-reel-editor.js";

function mountComponent(mountId, html) {
  const host = document.getElementById(mountId);
  if (host) {
    host.outerHTML = html;
  }
}

async function bootstrapAdminUI() {
  mountComponent("mount-admin-topbar", renderAdminTopbar());
  mountComponent("mount-tab-catalog", renderTabCatalog());
  mountComponent("mount-tab-settings", renderTabSettings());
  mountComponent("mount-tab-telemetry", renderTabTelemetry());
  mountComponent("mount-admin-modals", renderReelEditorModal());

  // Cargar el orquestador principal una vez montados todos los IDs del DOM
  await import("../app.js");
}

bootstrapAdminUI();