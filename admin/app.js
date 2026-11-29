/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR DE CONSOLA ADMINISTRATIVA (XNO + CHK)
   ubicacion: nanflix-admin/app.js(NO BORRAR)
   ======================================================================== */

import { $, logAdmin } from "./js/utils.js";
import {
  updateTopbarHealthPills,
  hydrateSettingsForm,
  persistSessionSecretsIfEnabled,
  clearSessionSecrets,
  saveNetworkSettingsFromForm,
  testSheetsConnection
} from "./js/settings-store.js";
import {
  initWebTorrentSeeder,
  syncDedicatedNodeChunkRate,
  inspectTorrentMetadata,
  recalculateCatalogPricingFromTorrents
} from "./js/pricing-swarm.js";
import {
  getCatalogArrayFromEditor,
  writeCatalogArrayToEditor,
  renderReelsVisualList,
  openReelModal,
  handleInspectModalMagnet,
  handleSaveReelForm,
  handleReelCardAction,
  initEditor,
  exportDraftJson
} from "./js/reels-crud.js";
import {
  switchAdminTab,
  handleMasterPublishPipeline,
  pullRemoteCurrentCatalog,
  downloadArtifact
} from "./js/pipeline-controller.js";

function bindEvents() {
  // Pestañas
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchAdminTab(btn.dataset.tab));
  });

  // Botón único maestro
  $("masterPublishBtn")?.addEventListener("click", handleMasterPublishPipeline);

  // Cartelera y modal CRUD
  $("openNewReelModalBtn")?.addEventListener("click", () => openReelModal(-1));
  $("closeReelModalBtn")?.addEventListener("click", () => $("reelEditorModal")?.close());
  $("cancelReelModalBtn")?.addEventListener("click", () => $("reelEditorModal")?.close());
  $("reelEditorForm")?.addEventListener("submit", handleSaveReelForm);
  $("inspectMagnetChunksBtn")?.addEventListener("click", handleInspectModalMagnet);
  $("reelsVisualList")?.addEventListener("click", handleReelCardAction);
  $("adminSearchReelInput")?.addEventListener("input", () => renderReelsVisualList());
  $("pullRemoteCatalogBtn")?.addEventListener("click", pullRemoteCurrentCatalog);

  $("formatJsonBtn")?.addEventListener("click", () => {
    try {
      writeCatalogArrayToEditor(getCatalogArrayFromEditor());
    } catch (e) {
      alert("JSON inválido: " + e.message);
    }
  });
  $("exportJsonBtn")?.addEventListener("click", exportDraftJson);

  // Configuración PGP / Sheets / Nano
  ["adminPrivateKeyInput", "adminPassphraseInput", "adminApiSecretInput", "sheetsEndpointInput"].forEach(id => {
    $(id)?.addEventListener("input", () => {
      updateTopbarHealthPills();
      persistSessionSecretsIfEnabled();
    });
  });

  $("rememberInSessionCheck")?.addEventListener("change", persistSessionSecretsIfEnabled);

  $("importPgpFileInput")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if ($("adminPrivateKeyInput")) $("adminPrivateKeyInput").value = text.trim();
    updateTopbarHealthPills();
    persistSessionSecretsIfEnabled();
    logAdmin(`Archivo PGP "${file.name}" cargado en cabina.`);
  });

  document.querySelectorAll("[data-toggle-pass]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = $(btn.dataset.togglePass);
      if (target) target.type = target.type === "password" ? "text" : "password";
    });
  });

  $("saveNetworkConfigBtn")?.addEventListener("click", saveNetworkSettingsFromForm);
  $("testSheetsConnectionBtn")?.addEventListener("click", testSheetsConnection);
  $("clearSecretsBtn")?.addEventListener("click", clearSessionSecrets);

  // Telemetría / Descarga PGP
  $("downloadPgpBtn")?.addEventListener("click", downloadArtifact);
  $("copyMagnetBtn")?.addEventListener("click", async () => {
    const text = $("outMagnet")?.textContent || "";
    if (text && text !== "—") {
      await navigator.clipboard.writeText(text);
      logAdmin("Enlace magnético del catálogo copiado al portapapeles.");
    }
  });
}

// Exposición para depuración en consola
window.NanflixAdmin = Object.freeze({
  recalculateCatalogPricingFromTorrents,
  inspectTorrentMetadata,
  syncDedicatedNodeChunkRate
});

// Arranque
initWebTorrentSeeder();
hydrateSettingsForm();
initEditor();
bindEvents();
syncDedicatedNodeChunkRate();