/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR DE CONSOLA ADMINISTRATIVA (XNO + CHK)
   ubicacion: nanflix/admin/app.js (NO BORRAR)
   ======================================================================== */

import { $, logAdmin, isValidNanoAddress } from "./js/utils.js";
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
import {
  unlockAdminNanoWalletInSession,
  lockAdminNanoWalletSession,
  isAdminWalletUnlocked,
  getAdminWalletBalance
} from "./js/admin-wallet.js";

/* ------------------------------------------------------------------------
   1. TELEMETRÍA DUAL (CONSOLA DE CABINA + DEVTOOLS BROWSER CONSOLE)
   ------------------------------------------------------------------------ */

const LOG_SCOPE = "NANFLIX ADMIN";
const ALREADY_FMP4_REGEX = /_fmp4(?:\s*\(\d+\))?\.mp4$/i;

function emitConsole(level, domain, message, meta = null) {
  const tag = `[${LOG_SCOPE} // ${domain}]`;
  const logger = console[level] || console.log;

  if (meta !== null && meta !== undefined) {
    logger(`${tag} ${message}`, meta);
  } else {
    logger(`${tag} ${message}`);
  }
}

function logCabinet(domain, message, { level = "info", ui = true, meta = null } = {}) {
  emitConsole(level, domain, message, meta);
  if (ui) {
    logAdmin(message);
  }
}

function normalizeNanoAddressInput(raw) {
  return String(raw || "")
    .replace(/\s+/g, "")
    .toLowerCase()
    .replace(/^xrb_/, "nano_");
}

/* ------------------------------------------------------------------------
   2. ESTADO VOLÁTIL Y REFERENCIAS DEL CONVERSOR fMP4 EN MODAL DE BOBINAS
   ------------------------------------------------------------------------ */

const fmp4State = {
  selectedRawVideoFile: null,
  lastProcessedReelMetrics: null,
  seedCommitted: false,
  isConverting: false,
  isSavingReel: false,
  durationManuallyEdited: false,
  eventsBound: false
};

let balanceRequestSeq = 0;

function getFmp4Elements() {
  return {
    modal: $("reelEditorModal"),
    fileInput: $("reelVideoFileInput"),
    fileNameLabel: $("reelSelectedFileName"),
    convertBtn: $("convertReelToFmp4Btn"),
    saveReelBtn: $("saveReelSubmitBtn") || $("saveReelBtn"),
    statusBadge: $("reelFmp4StatusBadge"),
    progressWrap: $("reelFmp4ProgressWrap"),
    progressBar: $("reelFmp4ProgressBar"),
    progressText: $("reelFmp4ProgressText"),
    resultGrid: $("reelFmp4ResultGrid"),
    outChunks: $("outReelChunks"),
    outPriceXno: $("outReelPriceXno"),
    outPriceChk: $("outReelPriceChk"),
    outMagnet: $("outReelMagnet"),
    magnetInput: $("reelMagnetInput"),
    creatorWalletInput: $("reelCreatorWalletInput"),
    chunksInput: $("reelChunksInput"),
    ratePerMinInput: $("reelRatePerMinInput"),
    titleInput: $("reelTitleInput"),
    durationInput: $("reelDurationInput"),
    pricePerChunkInput: $("pricePerChunkInput")
  };
}

function updateFmp4Progress(ui, percent, label = null) {
  const safePct = Math.max(0, Math.min(100, Number(percent) || 0));
  if (ui.progressBar) {
    if ("value" in ui.progressBar) {
      ui.progressBar.value = safePct;
    } else {
      ui.progressBar.setAttribute("aria-valuenow", String(safePct));
    }
  }
  if (ui.progressText && label !== null) {
    ui.progressText.textContent = label;
  }
}

function cleanupUncommittedSeed() {
  const modalKeepAlive = $("reelEditorModal")?.dataset.keepSeedAlive === "true";
  if (fmp4State.seedCommitted || modalKeepAlive) return;

  const prevHash = fmp4State.lastProcessedReelMetrics?.infoHash;
  const client = window.adminTorrentClient;

  if (!prevHash || !client || client.destroyed) return;

  const existing = client.get(prevHash);
  if (existing) {
    try {
      client.remove(prevHash, { destroyStore: true });
    } catch (_) {}
    logCabinet(
      "WEBTORRENT",
      `Siembra temporal previa (${prevHash.slice(0, 12)}...) liberada de RAM.`,
      { level: "debug", meta: { infoHash: prevHash } }
    );
  }
}

function resetReelFmp4ConverterUI({ discardUncommittedSeed = false } = {}) {
  if (discardUncommittedSeed) {
    cleanupUncommittedSeed();
  }

  fmp4State.selectedRawVideoFile = null;
  fmp4State.lastProcessedReelMetrics = null;
  fmp4State.seedCommitted = false;
  fmp4State.durationManuallyEdited = false;

  const ui = getFmp4Elements();
  if (ui.fileInput) ui.fileInput.value = "";
  if (ui.fileNameLabel) ui.fileNameLabel.textContent = "Ningún archivo cargado";
  if (ui.convertBtn) ui.convertBtn.disabled = true;
  if (ui.statusBadge) ui.statusBadge.textContent = "SIN ARCHIVO SELECCIONADO";
  if (ui.progressWrap) ui.progressWrap.hidden = true;
  updateFmp4Progress(ui, 0, "0%");
  if (ui.resultGrid) ui.resultGrid.hidden = true;

  emitConsole("debug", "FMP4", "Estado del conversor fMP4 reiniciado.", { discardUncommittedSeed });
}

function sanitizeAndAutofillMagnetInput(inputEl) {
  if (!inputEl) return;

  const raw = String(inputEl.value || "");
  const cleaned = raw
    .replace(/^.*?(magnet:\?xt=urn:btih:)/i, "$1")
    .replace(/[\r\n]+/g, "")
    .trim();

  if (raw !== cleaned) {
    inputEl.value = cleaned;
  }

  const walletInput = $("reelCreatorWalletInput");
  if (walletInput && !walletInput.value.trim() && /creator_?wallet=/i.test(cleaned)) {
    try {
      const queryPart = cleaned.split("?")[1] || "";
      const params = new URLSearchParams(queryPart);
      const rawWalletParam =
        params.get("creator_wallet") || params.get("creatorWallet") || "";
      const walletParam = normalizeNanoAddressInput(rawWalletParam);
      if (isValidNanoAddress(walletParam)) {
        walletInput.value = walletParam;
        emitConsole(
          "debug",
          "CATALOG",
          `creatorWallet extraída automáticamente del magnetURI: ${walletParam}`
        );
      }
    } catch {
      // Ignorar errores de parseo parcial mientras el usuario escribe
    }
  }
}

/* ------------------------------------------------------------------------
   3. CONTROLADORES DE EVENTOS POR DOMINIO
   ------------------------------------------------------------------------ */

function bindNavigationEvents() {
  const tabButtons = document.querySelectorAll(".tab-btn");
  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetTab = btn.dataset.tab;
      emitConsole("info", "UI-NAV", `Cambio de pestaña activa → "${targetTab}"`);
      switchAdminTab(targetTab);
    });
  });

  $("masterPublishBtn")?.addEventListener("click", () => {
    emitConsole("info", "PIPELINE", "Ejecución manual de pipeline maestro solicitada.");
    handleMasterPublishPipeline();
  });

  emitConsole("debug", "EVENTS", `Navegación vinculada (${tabButtons.length} pestañas).`);
}

function bindCatalogAndModalEvents() {
  const modal = $("reelEditorModal");

  $("openNewReelModalBtn")?.addEventListener("click", () => {
    emitConsole("info", "CATALOG", "Abriendo modal para nueva bobina 35mm.");
    if (modal) modal.dataset.keepSeedAlive = "";
    resetReelFmp4ConverterUI({ discardUncommittedSeed: true });
    openReelModal(-1);
  });

  const closeAndDiscardModal = (reason) => {
    if (fmp4State.isConverting || fmp4State.isSavingReel) {
      emitConsole(
        "warn",
        "CATALOG",
        "Cierre de modal bloqueado mientras hay una conversión fMP4 o pago Nano en curso."
      );
      return false;
    }

    const pendingTx = modal?.dataset.pendingPtqviTxHash || "";
    if (pendingTx) {
      const proceed = confirm(
        `Hay un pago XNO confirmado (TX: ${pendingTx.slice(0, 12)}...) pendiente de notificar a PTQVI.\n` +
        `Si cierras ahora se detendrá la siembra local de esta bobina. ¿Cerrar de todos modos?`
      );
      if (!proceed) return false;
    }

    emitConsole("debug", "CATALOG", `Cerrando modal de bobina (${reason}).`);
    if (modal) modal.dataset.keepSeedAlive = "";
    resetReelFmp4ConverterUI({ discardUncommittedSeed: true });
    modal?.close();
    return true;
  };

  $("closeReelModalBtn")?.addEventListener("click", () => closeAndDiscardModal("botón X"));
  $("cancelReelModalBtn")?.addEventListener("click", () => closeAndDiscardModal("cancelar"));

  modal?.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeAndDiscardModal("tecla ESC");
  });

  modal?.addEventListener("close", () => {
    // Evitar limpiar fmp4State mientras handleSaveReelForm cierra el diálogo programáticamente
    if (fmp4State.isSavingReel) return;

    const keepSeedAlive =
      fmp4State.seedCommitted || modal?.dataset.keepSeedAlive === "true";
    resetReelFmp4ConverterUI({ discardUncommittedSeed: !keepSeedAlive });
  });

  $("copyOutReelMagnetBtn")?.addEventListener("click", async () => {
    const magnet = $("outReelMagnet")?.textContent?.trim() || "";
    if (!magnet || !magnet.startsWith("magnet:?")) return;
    try {
      await navigator.clipboard.writeText(magnet);
      logCabinet("CLIPBOARD", "Magnet URI fMP4 copiado al portapapeles.");
    } catch (err) {
      logCabinet("CLIPBOARD", `No se pudo copiar el magnetURI: ${err.message}`, { level: "warn" });
    }
  });

  $("reelMagnetInput")?.addEventListener("input", (e) => {
    sanitizeAndAutofillMagnetInput(e.target);
  });

  $("reelCreatorWalletInput")?.addEventListener("input", (e) => {
    const input = e.target;
    const raw = String(input.value || "");
    const cleaned = normalizeNanoAddressInput(raw);
    if (raw !== cleaned) {
      const cursor = input.selectionStart ?? cleaned.length;
      const delta = cleaned.length - raw.length;
      input.value = cleaned;
      const nextPos = Math.max(0, Math.min(cleaned.length, cursor + delta));
      try {
        input.setSelectionRange(nextPos, nextPos);
      } catch (_) {}
    }
  });

  $("reelDurationInput")?.addEventListener("input", () => {
    fmp4State.durationManuallyEdited = true;
  });

  $("reelEditorForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (fmp4State.isConverting || fmp4State.isSavingReel) {
      emitConsole("warn", "CATALOG", "Envío duplicado ignorado: operación en progreso.");
      return;
    }

    const ui = getFmp4Elements();
    sanitizeAndAutofillMagnetInput(ui.magnetInput);

    if (ui.creatorWalletInput) {
      ui.creatorWalletInput.value = normalizeNanoAddressInput(ui.creatorWalletInput.value);
    }

    fmp4State.isSavingReel = true;
    if (ui.saveReelBtn) ui.saveReelBtn.disabled = true;

    try {
      emitConsole("info", "CATALOG", "Guardando bobina en manifiesto...", {
        hasFmp4Metrics: Boolean(fmp4State.lastProcessedReelMetrics)
      });

      const saved = await handleSaveReelForm(e, fmp4State.lastProcessedReelMetrics);

      if (saved !== false) {
        fmp4State.seedCommitted = true;
        if (modal) modal.dataset.keepSeedAlive = "true";
        resetReelFmp4ConverterUI({ discardUncommittedSeed: false });
      }
    } finally {
      fmp4State.isSavingReel = false;
      if (ui.saveReelBtn) ui.saveReelBtn.disabled = false;
    }
  });

  $("inspectMagnetChunksBtn")?.addEventListener("click", () => {
    sanitizeAndAutofillMagnetInput($("reelMagnetInput"));
    emitConsole("info", "SWARM", "Inspección manual de magnetURI iniciada desde modal.");
    handleInspectModalMagnet();
  });

  $("reelsVisualList")?.addEventListener("click", (e) => {
    const actionBtn = e.target.closest("[data-action]");
    if (actionBtn) {
      emitConsole("debug", "CATALOG", `Acción de tarjeta: "${actionBtn.dataset.action}"`, {
        index: actionBtn.dataset.index
      });
    }
    if (e.target.closest('[data-action="edit"]')) {
      if (modal) modal.dataset.keepSeedAlive = "";
      resetReelFmp4ConverterUI({ discardUncommittedSeed: true });
      fmp4State.durationManuallyEdited = true;
    }
    handleReelCardAction(e);
  });

  $("adminSearchReelInput")?.addEventListener("input", () => renderReelsVisualList());

  $("pullRemoteCatalogBtn")?.addEventListener("click", () => {
    emitConsole("info", "SHEETS", "Sincronización inversa de catálogo remoto iniciada.");
    pullRemoteCurrentCatalog();
  });

  $("formatJsonBtn")?.addEventListener("click", () => {
    try {
      const items = getCatalogArrayFromEditor();
      writeCatalogArrayToEditor(items);
      emitConsole("info", "JSON-EDITOR", `Manifiesto formateado (${items.length} bobinas).`);
    } catch (err) {
      emitConsole("warn", "JSON-EDITOR", "Fallo al formatear JSON inválido.", err);
      alert(`JSON inválido: ${err.message}`);
    }
  });

  $("exportJsonBtn")?.addEventListener("click", () => {
    emitConsole("info", "JSON-EDITOR", "Exportando borrador JSON local.");
    exportDraftJson();
  });

  emitConsole("debug", "EVENTS", "Eventos de catálogo y modal vinculados.");
}

function handleRawVideoSelection(file) {
  cleanupUncommittedSeed();
  fmp4State.selectedRawVideoFile = file;
  fmp4State.lastProcessedReelMetrics = null;
  fmp4State.seedCommitted = false;
  fmp4State.durationManuallyEdited = false;

  const ui = getFmp4Elements();

  if (!file) {
    if (ui.fileNameLabel) ui.fileNameLabel.textContent = "Ningún archivo cargado";
    if (ui.convertBtn) ui.convertBtn.disabled = true;
    if (ui.statusBadge) ui.statusBadge.textContent = "SIN ARCHIVO SELECCIONADO";
    if (ui.progressWrap) ui.progressWrap.hidden = true;
    emitConsole("debug", "FMP4", "Selección de archivo de video limpiada.");
    return;
  }

  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  if (ui.fileNameLabel) ui.fileNameLabel.textContent = `${file.name} (${sizeMb} MB)`;
  if (ui.resultGrid) ui.resultGrid.hidden = true;
  if (ui.progressWrap) ui.progressWrap.hidden = true;

  if (ALREADY_FMP4_REGEX.test(file.name)) {
    if (ui.convertBtn) ui.convertBtn.disabled = true;
    if (ui.statusBadge) ui.statusBadge.textContent = "⚠ ARCHIVO YA FRAGMENTADO (_FMP4)";
    emitConsole("warn", "FMP4", `Archivo rechazado por sufijo _FMP4: "${file.name}"`);
    return;
  }

  if (ui.convertBtn) ui.convertBtn.disabled = false;
  if (ui.statusBadge) ui.statusBadge.textContent = "LISTO PARA CONVERTIR";

  emitConsole("info", "FMP4", `Archivo seleccionado: "${file.name}" (${sizeMb} MB)`, {
    type: file.type,
    bytes: file.size
  });
}

async function handleConvertVideoToFmp4(convertBtn) {
  if (fmp4State.isConverting) return;

  const ui = getFmp4Elements();
  const fileToProcess = fmp4State.selectedRawVideoFile || ui.fileInput?.files?.[0] || null;

  if (!fileToProcess) {
    emitConsole("warn", "FMP4", "Intento de conversión sin archivo seleccionado.");
    alert("Selecciona primero un archivo de video (.mp4).");
    return;
  }

  cleanupUncommittedSeed();
  fmp4State.seedCommitted = false;
  if (ui.modal) ui.modal.dataset.keepSeedAlive = "";
  fmp4State.isConverting = true;
  convertBtn.disabled = true;

  if (ui.progressWrap) ui.progressWrap.hidden = false;
  updateFmp4Progress(ui, 2, "Iniciando fragmentación fMP4...");
  if (ui.resultGrid) ui.resultGrid.hidden = true;
  if (ui.statusBadge) ui.statusBadge.textContent = "PROCESANDO fMP4...";

  const ratePerChunk = Number(ui.pricePerChunkInput?.value) || 0.0000000001;
  const manualDuration = fmp4State.durationManuallyEdited
    ? Math.max(1, parseInt(ui.durationInput?.value || "0", 10) || 0)
    : null;

  emitConsole("info", "FMP4", `Iniciando fragmentación ISO BMFF (fMP4) para "${fileToProcess.name}"`, {
    ratePerChunk,
    manualDurationMinutes: manualDuration ?? "(auto-detectar desde pista)"
  });

  let lastLoggedStep = "";

  try {
    const result = await processAndSeedReelVideo(fileToProcess, {
      torrentClient: window.adminTorrentClient,
      pricePerChunkXno: ratePerChunk,
      durationMinutes: manualDuration,
      onProgress: ({ percent, label }) => {
        updateFmp4Progress(ui, percent, label);

        if (!label.startsWith("Fragmentando fMP4") && label !== lastLoggedStep) {
          lastLoggedStep = label;
          emitConsole("debug", "FMP4-STAGE", `${percent}% — ${label}`);
        }
      }
    });

    fmp4State.lastProcessedReelMetrics = result;

    if (!fmp4State.durationManuallyEdited && ui.durationInput && result.detectedDurationMinutes > 0) {
      ui.durationInput.value = `${result.detectedDurationMinutes} MIN`;
    }

    if (ui.outChunks) ui.outChunks.textContent = result.totalChunks16KB.toLocaleString("es-ES");
    if (ui.outPriceXno) {
      ui.outPriceXno.textContent = `${result.visibleTotalXno.toFixed(6)} Ӿ (${result.exactTotalXno} Ӿ)`;
    }
    if (ui.outPriceChk) ui.outPriceChk.textContent = `${result.totalChk.toLocaleString("es-ES")} CHK`;
    if (ui.outMagnet) ui.outMagnet.textContent = result.magnetURI;
    if (ui.resultGrid) ui.resultGrid.hidden = false;

    if (ui.magnetInput) ui.magnetInput.value = result.magnetURI;
    if (ui.chunksInput) ui.chunksInput.value = result.totalChunks16KB;
    if (ui.ratePerMinInput) ui.ratePerMinInput.value = result.visibleRatePerMinXno.toFixed(6);
    if (ui.modal) {
      ui.modal.dataset.cachedTotalBytes = String(result.totalBytes);
      ui.modal.dataset.cachedInfoHash = String(result.infoHash || "");
    }

    if (ui.titleInput && !ui.titleInput.value.trim()) {
      ui.titleInput.value = fileToProcess.name
        .replace(/\.[^/.]+$/, "")
        .replace(/[_-]+/g, " ")
        .toUpperCase();
    }

    if (ui.statusBadge) {
      ui.statusBadge.textContent = result.mseSupportedLocally
        ? "✔ APTO (fMP4 + SEMBRANDO)"
        : "⚠ fMP4 SEMBRANDO (MSE NO NATIVO EN ESTE NAVEGADOR)";
    }

    logCabinet(
      "FMP4",
      `Rollo "${result.fileName}" (${result.detectedDurationMinutes} min) convertido a fMP4 y sembrado | ` +
        `${result.totalChunks16KB.toLocaleString("es-ES")} chunks | ` +
        `${result.totalChk.toLocaleString("es-ES")} CHK (${result.exactTotalXno} XNO).`,
      { level: "info", meta: result }
    );
  } catch (err) {
    if (ui.progressWrap) ui.progressWrap.hidden = true;
    updateFmp4Progress(ui, 0, "0%");
    if (ui.statusBadge) ui.statusBadge.textContent = "⛔ ERROR DE CONVERSIÓN";
    logCabinet("FMP4", `ERROR convirtiendo rollo a fMP4: ${err.message}`, {
      level: "error",
      meta: err
    });
    alert(err.message);
  } finally {
    fmp4State.isConverting = false;
    convertBtn.disabled = false;
  }
}

function bindReelFmp4ConverterEvents() {
  if (fmp4State.eventsBound) return;
  fmp4State.eventsBound = true;

  document.addEventListener("change", (evt) => {
    if (evt.target?.id === "reelVideoFileInput") {
      handleRawVideoSelection(evt.target.files?.[0] || null);
    }
  });

  document.addEventListener("click", (evt) => {
    const convertBtn = evt.target?.closest("#convertReelToFmp4Btn");
    if (convertBtn) {
      handleConvertVideoToFmp4(convertBtn);
    }
  });

  emitConsole("debug", "EVENTS", "Delegación de conversor fMP4 registrada.");
}

async function refreshAdminNanoBalanceUI() {
  const reqId = ++balanceRequestSeq;
  const balanceBadge = $("adminNanoBalanceDisplay");
  const walletPill = $("adminActiveWalletPill");
  const unlocked = isAdminWalletUnlocked();
  const rawAddr =
    sessionStorage.getItem("nanflix_admin_nano_addr") ||
    localStorage.getItem("nanflix_admin_nano_addr") ||
    $("theaterWalletInput")?.value.trim() ||
    "";
  const normalizedAddr = normalizeNanoAddressInput(rawAddr);
  const savedAddr = isValidNanoAddress(normalizedAddr) ? normalizedAddr : "";

  if (walletPill) {
    if (unlocked && savedAddr) {
      walletPill.textContent = `Wallet: ${savedAddr.slice(0, 11)}...${savedAddr.slice(-6)} 🔓`;
      walletPill.classList.add("pill-ok");
    } else if (savedAddr) {
      walletPill.textContent = `Wallet: ${savedAddr.slice(0, 11)}...${savedAddr.slice(-6)} 🔒`;
      walletPill.classList.remove("pill-ok");
    } else {
      walletPill.textContent = "Wallet: Sin desbloquear";
      walletPill.classList.remove("pill-ok");
    }
  }

  if (!savedAddr && !unlocked) {
    if (balanceBadge) balanceBadge.textContent = "Balance: —";
    return;
  }

  try {
    const res = await getAdminWalletBalance(savedAddr || undefined);
    if (reqId !== balanceRequestSeq) return;

    if (!res.ok) {
      if (balanceBadge) balanceBadge.textContent = "Balance: —";
      return;
    }
    const pendingTag = res.pendingXno > 0 ? ` (+${res.pendingXno} pendiente)` : "";
    if (balanceBadge) {
      balanceBadge.textContent = `Balance: ${res.balanceXno} XNO${pendingTag}`;
    }
  } catch (err) {
    if (reqId !== balanceRequestSeq) return;
    emitConsole("warn", "WALLET", `No se pudo actualizar balance Nano en UI: ${err.message}`);
  }
}

function bindSettingsEvents() {
  const credentialInputs = [
    "adminPrivateKeyInput",
    "adminPassphraseInput",
    "adminApiSecretInput",
    "sheetsEndpointInput",
    "nanoToApiKeyInput"
  ];

  credentialInputs.forEach((id) => {
    $(id)?.addEventListener("input", () => {
      updateTopbarHealthPills();
      persistSessionSecretsIfEnabled();
    });
  });

  $("rememberInSessionCheck")?.addEventListener("change", (e) => {
    emitConsole(
      "info",
      "SECURITY",
      `Persistencia de secretos en sessionStorage: ${e.target.checked}`
    );
    persistSessionSecretsIfEnabled();
  });

  $("nanoRpcPresetSelect")?.addEventListener("change", (e) => {
    const selectedUrl = String(e.target.value || "").trim();
    const urlInput = $("nanoRpcUrlInput");
    if (selectedUrl === "custom") {
      urlInput?.focus();
    } else if (selectedUrl && urlInput) {
      urlInput.value = selectedUrl;
    }
    emitConsole("info", "NANO-RPC", `Preset RPC seleccionado → ${selectedUrl}`);
  });

  $("unlockAdminNanoWalletBtn")?.addEventListener("click", async () => {
    const secretVal = $("adminNanoSecretInput")?.value.trim() || "";
    const keyType = $("adminNanoKeyTypeSelect")?.value || "seed";
    const accountIndex = Math.max(
      0,
      parseInt($("adminNanoAccountIndexInput")?.value || "0", 10) || 0
    );

    try {
      const { address } = unlockAdminNanoWalletInSession(secretVal, accountIndex, { keyType });
      if ($("theaterWalletInput")) $("theaterWalletInput").value = address;
      if ($("adminNanoSecretInput")) $("adminNanoSecretInput").value = "";
      saveNetworkSettingsFromForm();
      logCabinet("WALLET", `Billetera Nano operativa desbloqueada: ${address.slice(0, 12)}...${address.slice(-6)}`);
      await refreshAdminNanoBalanceUI();
    } catch (err) {
      alert(err.message);
    }
  });

  $("lockAdminNanoWalletBtn")?.addEventListener("click", () => {
    lockAdminNanoWalletSession();
    if ($("adminNanoSecretInput")) $("adminNanoSecretInput").value = "";
    refreshAdminNanoBalanceUI();
  });

  $("refreshAdminNanoBalanceBtn")?.addEventListener("click", () => {
    refreshAdminNanoBalanceUI();
  });

  $("importPgpFileInput")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if ($("adminPrivateKeyInput")) $("adminPrivateKeyInput").value = text.trim();
      updateTopbarHealthPills();
      persistSessionSecretsIfEnabled();
      logCabinet("PGP", `Archivo PGP "${file.name}" cargado en cabina.`, {
        level: "info",
        meta: { fileName: file.name, bytes: file.size }
      });
    } catch (err) {
      logCabinet("PGP", `Error leyendo archivo PGP "${file.name}": ${err.message}`, {
        level: "error",
        meta: err
      });
    } finally {
      e.target.value = "";
    }
  });

  document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = $(btn.dataset.togglePass);
      if (target) target.type = target.type === "password" ? "text" : "password";
    });
  });

  $("saveNetworkConfigBtn")?.addEventListener("click", () => {
    emitConsole("info", "SETTINGS", "Guardando configuración de red Nano/Trackers/Sheets.");
    const ok = saveNetworkSettingsFromForm();
    if (ok) refreshAdminNanoBalanceUI();
  });

  $("testSheetsConnectionBtn")?.addEventListener("click", () => {
    emitConsole("info", "SHEETS", "Ejecutando prueba de conectividad con Apps Script.");
    testSheetsConnection();
  });

  $("clearSecretsBtn")?.addEventListener("click", () => {
    emitConsole(
      "warn",
      "SECURITY",
      "Limpiando secretos, API Keys y llaves PGP/Nano de memoria/sesión."
    );
    lockAdminNanoWalletSession();
    clearSessionSecrets();
    updateTopbarHealthPills();
    refreshAdminNanoBalanceUI();
  });

  document.addEventListener("nanflix:secrets-cleared", () => {
    refreshAdminNanoBalanceUI();
  });

  emitConsole("debug", "EVENTS", "Eventos de configuración y seguridad vinculados.");
}

function bindTelemetryEvents() {
  $("downloadPgpBtn")?.addEventListener("click", () => {
    emitConsole("info", "ARTIFACT", "Descargando artefacto firmado catalog.json.pgp.");
    downloadArtifact();
  });

  $("copyMagnetBtn")?.addEventListener("click", async () => {
    const text = $("outMagnet")?.textContent || "";
    if (!text || text === "—") return;
    try {
      await navigator.clipboard.writeText(text);
      logCabinet("CLIPBOARD", "Enlace magnético del catálogo copiado al portapapeles.");
    } catch (err) {
      logCabinet("CLIPBOARD", `No se pudo copiar al portapapeles: ${err.message}`, {
        level: "warn",
        meta: err
      });
    }
  });

  emitConsole("debug", "EVENTS", "Eventos de telemetría vinculados.");
}

function bindBeforeUnloadGuard() {
  window.addEventListener("beforeunload", (e) => {
    const client = window.adminTorrentClient;
    const activeTorrents = Array.isArray(client?.torrents)
      ? client.torrents.filter((t) => t && !t.destroyed)
      : [];

    if (fmp4State.isConverting || fmp4State.isSavingReel || activeTorrents.length > 0) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

/* ------------------------------------------------------------------------
   4. API DE DEPURACIÓN Y CICLO DE ARRANQUE DE CABINA
   ------------------------------------------------------------------------ */

window.NanflixAdmin = Object.freeze({
  recalculateCatalogPricingFromTorrents,
  inspectTorrentMetadata,
  syncDedicatedNodeChunkRate,
  processAndSeedReelVideo,
  getAdminWalletBalance,
  getLastFmp4Metrics: () => fmp4State.lastProcessedReelMetrics,
  getSwarmSummary: () => {
    const client = window.adminTorrentClient;
    if (!client) return { active: false, torrents: [] };
    return {
      active: !client.destroyed,
      peerId: client.peerId,
      torrents: client.torrents.map((t) => ({
        name: t.name,
        infoHash: t.infoHash,
        peers: t.numPeers,
        uploadedKB: Number((t.uploaded / 1024).toFixed(2))
      }))
    };
  }
});

function initAdminApp() {
  const bootStart = performance.now();
  emitConsole("info", "BOOT", "Iniciando secuencia de arranque de Cabina Master 35MM...");

  try {
    // Fase 1: Inicializar motor P2P WebTorrent administrativo
    emitConsole("debug", "BOOT", "Fase 1/4: Inicializando cliente WebTorrent seeder...");
    initWebTorrentSeeder();

    // Fase 2: Hidratar configuración de red, secretos de sesión y editor de cartelera
    emitConsole("debug", "BOOT", "Fase 2/4: Hidratando ajustes de red y editor JSON/visual...");
    hydrateSettingsForm();
    initEditor();

    // Fase 3: Registrar controladores de eventos desacoplados por dominio
    emitConsole("debug", "BOOT", "Fase 3/4: Vinculando controladores de eventos por dominio...");
    bindNavigationEvents();
    bindCatalogAndModalEvents();
    bindReelFmp4ConverterEvents();
    bindSettingsEvents();
    bindTelemetryEvents();
    bindTrackersTabEvents();
    bindBeforeUnloadGuard();

    // Fase 4: Sincronizar tarifa, directorio comunitario y balance Nano con nodos activos
    emitConsole("debug", "BOOT", "Fase 4/4: Sincronizando nodos dedicados, trackers y billetera Nano...");
    updatePreferredTrackerBanner();
    loadCommunityTrackersFromSheets({ silent: true });
    syncDedicatedNodeChunkRate();
    refreshAdminNanoBalanceUI();

    const elapsedMs = (performance.now() - bootStart).toFixed(1);
    emitConsole(
      "info",
      "BOOT",
      `Cabina operativa en ${elapsedMs} ms. API disponible en window.NanflixAdmin.`
    );
  } catch (err) {
    logCabinet("BOOT", `ERROR CRÍTICO DE ARRANQUE: ${err.message}`, {
      level: "error",
      meta: err
    });
  }
}

initAdminApp();