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
import { processAndSeedReelVideo } from "./js/fmp4-processor.js";
import {
  loadCommunityTrackersFromSheets,
  bindTrackersTabEvents,
  updatePreferredTrackerBanner
} from "./js/trackers-registry.js";

/* ------------------------------------------------------------------------
   1. ESTADO VOLÁTIL DEL CONVERSOR fMP4 EN MODAL DE BOBINAS
   ------------------------------------------------------------------------ */

let selectedRawVideoFile = null;
let lastProcessedReelMetrics = null;
let fmp4EventsBound = false;

function resetReelFmp4ConverterUI() {
  selectedRawVideoFile = null;
  lastProcessedReelMetrics = null;

  const fileInput = $("reelVideoFileInput");
  const fileNameLabel = $("reelSelectedFileName");
  const convertBtn = $("convertReelToFmp4Btn");
  const statusBadge = $("reelFmp4StatusBadge");
  const progressWrap = $("reelFmp4ProgressWrap");
  const resultGrid = $("reelFmp4ResultGrid");

  if (fileInput) fileInput.value = "";
  if (fileNameLabel) fileNameLabel.textContent = "Ningún archivo cargado";
  if (convertBtn) convertBtn.disabled = true;
  if (statusBadge) statusBadge.textContent = "SIN ARCHIVO SELECCIONADO";
  if (progressWrap) progressWrap.hidden = true;
  if (resultGrid) resultGrid.hidden = true;
}

/* ------------------------------------------------------------------------
   2. CONTROLADORES DE EVENTOS POR DOMINIO
   ------------------------------------------------------------------------ */

function bindNavigationEvents() {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => switchAdminTab(btn.dataset.tab));
  });

  $("masterPublishBtn")?.addEventListener("click", handleMasterPublishPipeline);
}

function bindCatalogAndModalEvents() {
  $("openNewReelModalBtn")?.addEventListener("click", () => {
    resetReelFmp4ConverterUI();
    openReelModal(-1);
  });

  $("closeReelModalBtn")?.addEventListener("click", () => {
    resetReelFmp4ConverterUI();
    $("reelEditorModal")?.close();
  });

  $("cancelReelModalBtn")?.addEventListener("click", () => {
    resetReelFmp4ConverterUI();
    $("reelEditorModal")?.close();
  });

  $("reelEditorForm")?.addEventListener("submit", e => {
    handleSaveReelForm(e, lastProcessedReelMetrics);
    resetReelFmp4ConverterUI();
  });

  $("inspectMagnetChunksBtn")?.addEventListener("click", handleInspectModalMagnet);

  $("reelsVisualList")?.addEventListener("click", e => {
    if (e.target.closest('[data-action="edit"]')) {
      resetReelFmp4ConverterUI();
    }
    handleReelCardAction(e);
  });

  $("adminSearchReelInput")?.addEventListener("input", () => renderReelsVisualList());
  $("pullRemoteCatalogBtn")?.addEventListener("click", pullRemoteCurrentCatalog);

  $("formatJsonBtn")?.addEventListener("click", () => {
    try {
      writeCatalogArrayToEditor(getCatalogArrayFromEditor());
    } catch (err) {
      alert(`JSON inválido: ${err.message}`);
    }
  });

  $("exportJsonBtn")?.addEventListener("click", exportDraftJson);
}

function bindReelFmp4ConverterEvents() {
  if (fmp4EventsBound) return;
  fmp4EventsBound = true;

  // Selección de rollo (.mp4) mediante delegación inmunizada contra recargas de modal
  document.addEventListener("change", evt => {
    const input = evt.target;
    if (!input || input.id !== "reelVideoFileInput") return;

    const file = input.files?.[0] || null;
    selectedRawVideoFile = file;
    lastProcessedReelMetrics = null;

    const fileNameLabel = $("reelSelectedFileName");
    const convertBtn = $("convertReelToFmp4Btn");
    const statusBadge = $("reelFmp4StatusBadge");
    const resultGrid = $("reelFmp4ResultGrid");

    if (!file) {
      if (fileNameLabel) fileNameLabel.textContent = "Ningún archivo cargado";
      if (convertBtn) convertBtn.disabled = true;
      if (statusBadge) statusBadge.textContent = "SIN ARCHIVO SELECCIONADO";
      return;
    }

    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    if (fileNameLabel) fileNameLabel.textContent = `${file.name} (${sizeMb} MB)`;
    if (convertBtn) convertBtn.disabled = false;
    if (statusBadge) statusBadge.textContent = "LISTO PARA CONVERTIR";
    if (resultGrid) resultGrid.hidden = true;
  });

  // Fragmentación MP4 -> fMP4, siembra WebTorrent y cálculo de chunks/XNO/CHK
  document.addEventListener("click", async evt => {
    const convertBtn = evt.target?.closest("#convertReelToFmp4Btn");
    if (!convertBtn) return;

    const fileToProcess = selectedRawVideoFile || $("reelVideoFileInput")?.files?.[0] || null;
    if (!fileToProcess) {
      alert("Selecciona primero un archivo de video (.mp4).");
      return;
    }

    const statusBadge = $("reelFmp4StatusBadge");
    const progressWrap = $("reelFmp4ProgressWrap");
    const progressBar = $("reelFmp4ProgressBar");
    const progressText = $("reelFmp4ProgressText");
    const resultGrid = $("reelFmp4ResultGrid");

    convertBtn.disabled = true;
    if (progressWrap) progressWrap.hidden = false;
    if (resultGrid) resultGrid.hidden = true;
    if (statusBadge) statusBadge.textContent = "PROCESANDO fMP4...";

    try {
      const ratePerChunk = Number($("pricePerChunkInput")?.value) || 0.0000000001;
      const rawDuration = $("reelDurationInput")?.value || "90 MIN";
      const durationMinutes = Math.max(1, parseInt(rawDuration, 10) || 90);

      const result = await processAndSeedReelVideo(fileToProcess, {
        torrentClient: window.adminTorrentClient,
        pricePerChunkXno: ratePerChunk,
        durationMinutes,
        onProgress: ({ percent, label }) => {
          if (progressBar) progressBar.style.width = `${percent}%`;
          if (progressText) progressText.textContent = label;
        }
      });

      lastProcessedReelMetrics = result;

      // Pintar resultados en el panel de métricas del modal
      if ($("outReelChunks")) $("outReelChunks").textContent = result.totalChunks16KB.toLocaleString("es-ES");
      if ($("outReelPriceXno")) $("outReelPriceXno").textContent = `${result.visibleTotalXno.toFixed(4)} Ӿ (${result.exactTotalXno} Ӿ)`;
      if ($("outReelPriceChk")) $("outReelPriceChk").textContent = `${result.totalChk.toLocaleString("es-ES")} CHK`;
      if ($("outReelMagnet")) $("outReelMagnet").textContent = result.magnetURI;
      if (resultGrid) resultGrid.hidden = false;

      // Autocompletar campos del formulario de bobina
      if ($("reelMagnetInput")) $("reelMagnetInput").value = result.magnetURI;
      if ($("reelChunksInput")) $("reelChunksInput").value = result.totalChunks16KB;
      if ($("reelRatePerMinInput")) $("reelRatePerMinInput").value = result.visibleRatePerMinXno.toFixed(4);

      const modal = $("reelEditorModal");
      if (modal) modal.dataset.cachedTotalBytes = String(result.totalBytes);

      const titleInput = $("reelTitleInput");
      if (titleInput && !titleInput.value.trim()) {
        titleInput.value = fileToProcess.name
          .replace(/\.[^/.]+$/, "")
          .replace(/[_-]+/g, " ")
          .toUpperCase();
      }

      if (statusBadge) statusBadge.textContent = "✔ APTO (fMP4 + SEMBRANDO)";
      logAdmin(
        `Rollo "${result.fileName}" convertido a fMP4 y sembrado | ` +
        `${result.totalChunks16KB.toLocaleString("es-ES")} chunks | ` +
        `${result.totalChk.toLocaleString("es-ES")} CHK (${result.exactTotalXno} XNO).`
      );
    } catch (err) {
      if (statusBadge) statusBadge.textContent = "⛔ ERROR DE CONVERSIÓN";
      logAdmin(`ERROR convirtiendo rollo a fMP4: ${err.message}`);
      alert(err.message);
    } finally {
      convertBtn.disabled = false;
    }
  });
}

function bindSettingsEvents() {
  const credentialInputs = [
    "adminPrivateKeyInput",
    "adminPassphraseInput",
    "adminApiSecretInput",
    "sheetsEndpointInput"
  ];

  credentialInputs.forEach(id => {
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
}

function bindTelemetryEvents() {
  $("downloadPgpBtn")?.addEventListener("click", downloadArtifact);

  $("copyMagnetBtn")?.addEventListener("click", async () => {
    const text = $("outMagnet")?.textContent || "";
    if (!text || text === "—") return;
    try {
      await navigator.clipboard.writeText(text);
      logAdmin("Enlace magnético del catálogo copiado al portapapeles.");
    } catch (err) {
      logAdmin(`No se pudo copiar al portapapeles: ${err.message}`);
    }
  });
}

/* ------------------------------------------------------------------------
   3. API DE DEPURACIÓN Y CICLO DE ARRANQUE DE CABINA
   ------------------------------------------------------------------------ */

window.NanflixAdmin = Object.freeze({
  recalculateCatalogPricingFromTorrents,
  inspectTorrentMetadata,
  syncDedicatedNodeChunkRate,
  processAndSeedReelVideo,
  getLastFmp4Metrics: () => lastProcessedReelMetrics
});

function initAdminApp() {
  // Dentro de initAdminApp():
bindTrackersTabEvents();
updatePreferredTrackerBanner();
loadCommunityTrackersFromSheets({ silent: true });
  try {
    // Fase 1: Inicializar motor P2P WebTorrent administrativo
    initWebTorrentSeeder();

    // Fase 2: Hidratar configuración de red, secretos de sesión y editor de cartelera
    hydrateSettingsForm();
    initEditor();

    // Fase 3: Registrar controladores de eventos desacoplados por dominio
    bindNavigationEvents();
    bindCatalogAndModalEvents();
    bindReelFmp4ConverterEvents();
    bindSettingsEvents();
    bindTelemetryEvents();

    // Fase 4: Sincronizar tarifa por chunk de 16 KB con el nodo dedicado (si está activo)
    syncDedicatedNodeChunkRate();
  } catch (err) {
    console.error("[NANFLIX ADMIN BOOT] Error crítico durante el arranque:", err);
    logAdmin(`ERROR CRÍTICO DE ARRANQUE: ${err.message}`);
  }
}

initAdminApp();