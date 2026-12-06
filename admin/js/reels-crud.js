/* ========================================================================
   NANFLIX // 35MM — GESTIÓN VISUAL DE BOBINAS (CRUD) Y EDITOR JSON
   ubicacion: nanflix-admin/js/reels-crud.js
   ======================================================================== */

import { ADMIN_CONFIG, INITIAL_CATALOG_TEMPLATE } from "./config.js";
import {
  $,
  logAdmin,
  escapeHtml,
  xnoToChk,
  formatChk,
  isValidNanoAddress,
  parseDurationMinutes
} from "./utils.js";
import { getRuntimeSettings } from "./settings-store.js";
import {
  syncDedicatedNodeChunkRate,
  computeChunkPricingMetrics,
  inspectTorrentMetadata
} from "./pricing-swarm.js";
import { payAndNotifyPtqviReplication, fetchPtqviNodeInfo } from "./ptqvi-notifier.js";

const SAFE_BG_REGEX = /^(linear-gradient\([#a-zA-Z0-9(),.\s%-]+\)|#[0-9a-fA-F]{3,8})$/;
const DEFAULT_PTQVI_REPLICATION_FEE_XNO = 0.0001;
const PENDING_PTQVI_TX_STORAGE_KEY = "nanflix_admin_pending_ptqvi_txs_v1";
const WIRE_CHUNK_BYTES = 16384;

let jsonSyncDebounceTimer = null;
let isSavingReelForm = false;
const activeReplicationMonitors = new Map();

function extractInfoHashFromMagnet(magnetURI) {
  const match = String(magnetURI || "").match(/xt=urn:btih:([0-9a-f]{40}|[a-z2-7]{32})/i);
  return match ? match[1].toLowerCase() : "";
}

function normalizeNanoAddress(address) {
  const clean = String(address || "").trim().toLowerCase();
  return clean ? clean.replace(/^xrb_/, "nano_") : "";
}

function sanitizeCardBg(bg) {
  const clean = String(bg || "").trim();
  return SAFE_BG_REGEX.test(clean)
    ? clean
    : "linear-gradient(135deg, #2a180d 0%, #121212 100%)";
}

function resolveActivePtqviApi(fallbackUrl = "") {
  const settings = getRuntimeSettings();
  const raw = String(
    settings.dedicatedSeederApi ||
    fallbackUrl ||
    ADMIN_CONFIG.dedicatedNode?.seederHttpUrl ||
    "http://127.0.0.1:9000/api"
  ).trim();
  return raw.replace(/\/+$/, "");
}

function resolvePtqviAdminToken() {
  return String(
    $("ptqviAdminTokenInput")?.value ||
    localStorage.getItem("ptqvi_admin_token") ||
    ""
  ).trim();
}

function ensureLocalTrackerInMagnet(magnetURI) {
  const clean = String(magnetURI || "").trim();
  if (!clean) return "";
  const settings = getRuntimeSettings();
  const tracker = String(
    settings.dedicatedTracker ||
    ADMIN_CONFIG.dedicatedNode?.trackerWsUrl ||
    "ws://127.0.0.1:8000"
  ).trim();
  if (!tracker) return clean;
  const encoded = encodeURIComponent(tracker);
  const lowerClean = clean.toLowerCase();
  if (lowerClean.includes(encoded.toLowerCase()) || lowerClean.includes(tracker.toLowerCase())) {
    return clean;
  }
  return `${clean}&tr=${encoded}`;
}

function getStoredPendingPtqviTx(infoHash) {
  const key = String(infoHash || "").trim().toLowerCase();
  if (!key) return "";
  try {
    const map = JSON.parse(localStorage.getItem(PENDING_PTQVI_TX_STORAGE_KEY) || "{}");
    return String(map[key] || "").trim().toUpperCase();
  } catch {
    return "";
  }
}

function setStoredPendingPtqviTx(infoHash, txHash) {
  const key = String(infoHash || "").trim().toLowerCase();
  if (!key) return;
  try {
    const map = JSON.parse(localStorage.getItem(PENDING_PTQVI_TX_STORAGE_KEY) || "{}");
    if (txHash) {
      map[key] = String(txHash).trim().toUpperCase();
    } else {
      delete map[key];
    }
    localStorage.setItem(PENDING_PTQVI_TX_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignorar errores de cuota de almacenamiento local
  }
}

function setModalPtqviStatus(text = "", type = "info") {
  const box = $("reelPtqviDispatchStatus");
  if (!box) return;
  if (!text) {
    box.hidden = true;
    box.textContent = "";
    box.className = "fmp4-dispatch-status";
    return;
  }
  box.hidden = false;
  box.textContent = text;
  box.className = `fmp4-dispatch-status status-${type}`;
}

export function getCatalogArrayFromEditor() {
  const raw = $("catalogJsonEditor")?.value || "[]";
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("El manifiesto JSON debe ser un arreglo de bobinas [...].");
  }
  return parsed;
}

export function setJsonSyntaxState(isValid, text) {
  const bar = $("jsonSyntaxStatus");
  if (!bar) return;
  bar.textContent = text;
  bar.classList.toggle("syntax-ok", isValid);
  bar.classList.toggle("syntax-err", !isValid);
}

export function writeCatalogArrayToEditor(list, { reRenderCards = true } = {}) {
  const normalized = list.map((item, idx) => ({ ...item, id: idx }));
  const formatted = JSON.stringify(normalized, null, 2);
  if ($("catalogJsonEditor")) {
    $("catalogJsonEditor").value = formatted;
  }
  localStorage.setItem(ADMIN_CONFIG.storageDraftKey, formatted);
  setJsonSyntaxState(true, `✔ JSON válido y sincronizado (${normalized.length} bobinas)`);
  if (reRenderCards) {
    renderReelsVisualList(normalized);
  }
}

export function renderReelsVisualList(itemsOverride = null) {
  const container = $("reelsVisualList");
  const badge = $("reelsCountBadge");
  if (!container) return;

  let list = itemsOverride;
  if (!list) {
    try {
      list = getCatalogArrayFromEditor();
    } catch {
      return;
    }
  }

  if (badge) badge.textContent = String(list.length);

  const query = String($("adminSearchReelInput")?.value || "").trim().toLowerCase();
  const filtered = list
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => {
      if (!query) return true;
      return (
        String(item.title || "").toLowerCase().includes(query) ||
        String(item.frame || "").toLowerCase().includes(query) ||
        String(item.creatorWallet || "").toLowerCase().includes(query)
      );
    });

  if (!filtered.length) {
    container.innerHTML = `<div class="empty-reels">No hay bobinas que coincidan con el filtro o la cartelera está vacía. Pulsa <strong>+ NUEVA BOBINA</strong>.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map(({ item, index }) => {
      const chunks = Number(item.totalChunks16KB || 0).toLocaleString("es-ES");
      const totalChk = Number(item.totalChk) > 0
        ? Number(item.totalChk)
        : xnoToChk(item.exactTotalXno || 0);
      const chkPerMin = Number(item.chkPerMin) > 0
        ? Number(item.chkPerMin)
        : xnoToChk(item.ratePerMin || 0);
      const rawRate = Number(item.ratePerMin || 0);
      const visibleRate = rawRate > 0 && rawRate < 0.0001
        ? rawRate.toFixed(6)
        : rawRate.toFixed(4);
      const exactTotal = Number(item.exactTotalXno || 0);
      const licenseLabel =
        item.licenseMode === "COMMUNITY_FREE" ? "LIBRE 90/10" : "EXCLUSIVO 60/30/10";
      const shortWallet = item.creatorWallet
        ? `${item.creatorWallet.slice(0, 12)}...${item.creatorWallet.slice(-6)}`
        : "Sin wallet";

      return `
        <article class="reel-admin-card" data-reel-index="${index}">
          <div class="reel-card-top">
            <span class="reel-frame-tag">${escapeHtml(item.frame || `ROLLO #${index + 1}`)}</span>
            <span class="reel-type-tag">${escapeHtml(String(item.type || "peliculas").toUpperCase())} · ${escapeHtml(item.genre || "35MM")}</span>
            <span class="reel-license-tag">${licenseLabel}</span>
          </div>
          <h3 class="reel-card-title">${escapeHtml(item.title || "SIN TÍTULO")}</h3>
          <p class="reel-card-meta">
            <span>⏱ ${escapeHtml(item.duration || "90 MIN")} (${escapeHtml(item.year || "2026")})</span>
            <span>📦 ${chunks} chunks (16 KB)</span>
            <span>◈ ${formatChk(totalChk, true)} (${formatChk(chkPerMin, true)}/min · ${visibleRate} Ӿ/min · Exacto: ${exactTotal} Ӿ)</span>
          </p>
          <p class="reel-card-wallet">Autor: <code>${escapeHtml(shortWallet)}</code></p>
          <div class="reel-card-actions">
            <button type="button" class="btn btn-secondary" data-action="edit" data-index="${index}">✏️ EDITAR</button>
            <button type="button" class="btn btn-secondary" data-action="duplicate" data-index="${index}">📋 DUPLICAR</button>
            <button type="button" class="btn btn-danger" data-action="delete" data-index="${index}">🗑️ ELIMINAR</button>
          </div>
        </article>
      `;
    })
    .join("");
}

export function openReelModal(index = -1) {
  const modal = $("reelEditorModal");
  if (!modal) return;

  const settings = getRuntimeSettings();
  const isEdit = index >= 0;
  $("reelModalTitle").textContent = isEdit ? `EDITAR BOBINA #${index + 1}` : "NUEVA BOBINA 35MM";
  $("reelIndexInput").value = String(index);

  modal.dataset.pendingPtqviTxHash = "";
  modal.dataset.keepSeedAlive = "";
  setModalPtqviStatus("");

  if (isEdit) {
    const list = getCatalogArrayFromEditor();
    const item = list[index];
    if (!item) return;

    const itemHash = String(item.infoHash || extractInfoHashFromMagnet(item.magnetURI)).toLowerCase();
    const pendingTx = getStoredPendingPtqviTx(itemHash);

    $("reelTitleInput").value = item.title || "";
    $("reelFrameInput").value = item.frame || "";
    $("reelTypeSelect").value = item.type === "series" ? "series" : "peliculas";
    $("reelGenreInput").value = item.genre || "NOIR";
    $("reelMagnetInput").value = item.magnetURI || "";
    $("reelLicenseSelect").value = item.licenseMode || "COMMUNITY_EXCLUSIVE";
    $("reelCreatorWalletInput").value = item.creatorWallet || settings.theaterWallet;
    $("reelRatePerMinInput").value = Number(item.ratePerMin ?? 0.012);
    $("reelYearInput").value = item.year || "2026";
    $("reelDurationInput").value = item.duration || "90 MIN";
    $("reelChunksInput").value = Number(item.totalChunks16KB || 0);
    $("reelSynopsisInput").value = item.synopsis || "";
    modal.dataset.cachedTotalBytes = String(item.totalBytes || 0);
    modal.dataset.cachedInfoHash = itemHash;

    if (pendingTx) {
      modal.dataset.pendingPtqviTxHash = pendingTx;
      setModalPtqviStatus(
        `ℹ Comprobante XNO pendiente detectado (TX: ${pendingTx.slice(0, 12)}...). Pulsa GUARDAR para renotificar a PTQVI sin volver a pagar.`,
        "warn"
      );
    }
  } else {
    const list = getCatalogArrayFromEditor();
    $("reelTitleInput").value = "";
    $("reelFrameInput").value = `ROLLO ${String(list.length + 1).padStart(2, "0")}A // 35MM`;
    $("reelTypeSelect").value = "peliculas";
    $("reelGenreInput").value = "NOIR";
    $("reelMagnetInput").value = "";
    $("reelLicenseSelect").value = "COMMUNITY_EXCLUSIVE";
    $("reelCreatorWalletInput").value = settings.theaterWallet;
    $("reelRatePerMinInput").value = "0.0120";
    $("reelYearInput").value = "2026";
    $("reelDurationInput").value = "90 MIN";
    $("reelChunksInput").value = "0";
    $("reelSynopsisInput").value = "";
    modal.dataset.cachedTotalBytes = "0";
    modal.dataset.cachedInfoHash = "";
  }

  if (!modal.open) {
    modal.showModal();
  }
}

export async function handleInspectModalMagnet() {
  const magnet = $("reelMagnetInput")?.value.trim();
  const btn = $("inspectMagnetChunksBtn");
  if (!magnet) {
    alert("Pega primero el magnetURI de la bobina.");
    return;
  }

  btn.disabled = true;
  btn.textContent = "⏳ LEYENDO SWARM...";

  try {
    const ratePerChunk = await syncDedicatedNodeChunkRate();
    const meta = await inspectTorrentMetadata(magnet);
    const durationMinutes = parseDurationMinutes($("reelDurationInput").value);
    const pricing = computeChunkPricingMetrics({
      totalBytes: meta.totalBytes,
      durationMinutes,
      pricePerChunkXno: ratePerChunk
    });

    $("reelChunksInput").value = pricing.totalChunks16KB;
    $("reelRatePerMinInput").value = pricing.visibleRatePerMinXno;
    $("reelEditorModal").dataset.cachedTotalBytes = String(meta.totalBytes);
    $("reelEditorModal").dataset.cachedInfoHash = String(
      meta.infoHash || extractInfoHashFromMagnet(magnet)
    ).toLowerCase();

    if (!$("reelTitleInput").value.trim() && meta.name) {
      $("reelTitleInput").value = meta.name.replace(/\.[^.]+$/, "").toUpperCase();
    }

    logAdmin(
      `Inspección completada: ${pricing.totalChunks16KB.toLocaleString("es-ES")} chunks de 16 KB (${(meta.totalBytes / (1024 * 1024)).toFixed(2)} MB) → ${formatChk(pricing.totalChk)} (${pricing.exactTotalXno} Ӿ exactos).`
    );
  } catch (err) {
    alert("No se pudieron leer metadatos del swarm: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "🔍 CALCULAR CHUNKS Y PRECIO";
  }
}

/**
 * Monitorea en segundo plano la descarga P2P directa Admin -> PTQVI
 * hasta confirmar que el archivo fMP4 quedó persistido al 100% en disco.
 */
function monitorPtqviDirectReplication(infoHash, title, fallbackApiUrl = "") {
  const targetHash = String(infoHash || "").trim().toLowerCase();
  if (!targetHash) return;

  if (activeReplicationMonitors.has(targetHash)) {
    clearInterval(activeReplicationMonitors.get(targetHash));
    activeReplicationMonitors.delete(targetHash);
  }

  let attempts = 0;
  const maxAttempts = 240; // hasta ~10 min para archivos grandes en LAN/WebRTC
  let lastReportedProgress = -1;

  const timer = setInterval(async () => {
    attempts += 1;
    if (attempts > maxAttempts) {
      clearInterval(timer);
      activeReplicationMonitors.delete(targetHash);
      logAdmin(
        `⏱ Tiempo de sondeo agotado para "${title}" (${targetHash.slice(0, 12)}...). PTQVI sigue descargando en segundo plano.`
      );
      return;
    }

    try {
      const apiBaseUrl = resolveActivePtqviApi(fallbackApiUrl);
      const status = await fetchPtqviNodeInfo(apiBaseUrl);
      const torrents = status?.p2p?.torrents || [];
      const match = torrents.find(
        t => String(t.infoHash || "").toLowerCase() === targetHash
      );

      if (match) {
        const pct = Number(match.progress) || 0;
        if (pct >= 100) {
          clearInterval(timer);
          activeReplicationMonitors.delete(targetHash);
          logAdmin(
            `✅ Replicación completa Admin → PTQVI para "${title}" (${targetHash.slice(0, 12)}...). El nodo dedicado ya siembra de forma autónoma.`
          );
        } else if (pct > 0 && Math.floor(pct / 25) > Math.floor(lastReportedProgress / 25)) {
          lastReportedProgress = pct;
          logAdmin(
            `📡 Replicando "${title}" a PTQVI: ${pct.toFixed(1)}% (${match.downloadSpeedKB || 0} KB/s | Peers: ${match.numPeers || 0})`
          );
        }
      }
    } catch {
      // Continuar sondeo silencioso
    }
  }, 2500);

  activeReplicationMonitors.set(targetHash, timer);
}

export async function handleSaveReelForm(e, fmp4Metrics = null) {
  e?.preventDefault?.();
  if (isSavingReelForm) {
    logAdmin("⏳ Guardado y replicación ya en curso; ignorando disparo duplicado.");
    return false;
  }

  const settings = getRuntimeSettings();
  const modal = $("reelEditorModal");
  const submitBtn = $("saveReelSubmitBtn") || modal?.querySelector('button[type="submit"]');
  const index = Number($("reelIndexInput").value);
  const title = $("reelTitleInput").value.trim();
  const rawMagnetURI = $("reelMagnetInput").value.trim();
  const creatorWallet = normalizeNanoAddress(
    $("reelCreatorWalletInput").value || settings.theaterWallet
  );

  if (!title || !rawMagnetURI.toLowerCase().startsWith("magnet:?xt=urn:btih:")) {
    alert("Ingresa un título y un enlace magnético válido (magnet:?xt=urn:btih:...).");
    return false;
  }
  if (creatorWallet && !isValidNanoAddress(creatorWallet)) {
    alert("La dirección Nano del creador (creatorWallet) no tiene un formato válido.");
    return false;
  }

  isSavingReelForm = true;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "⏳ PAGANDO Y NOTIFICANDO A PTQVI...";
  }
  setModalPtqviStatus("⏳ Liquidando almacenamiento en XNO y ordenando descarga directa a PTQVI...", "info");

  let dispatchedOk = false;
  let activeInfoHash = "";

  try {
    const magnetURI = ensureLocalTrackerInMagnet(rawMagnetURI);
    const list = getCatalogArrayFromEditor();
    const existing = index >= 0 ? list[index] : {};

    const magnetHash = extractInfoHashFromMagnet(magnetURI);
    const cachedHash = String(modal?.dataset.cachedInfoHash || "").toLowerCase();
    const resolvedInfoHash = (
      fmp4Metrics?.infoHash ||
      magnetHash ||
      cachedHash ||
      existing.infoHash ||
      ""
    ).toLowerCase();
    activeInfoHash = resolvedInfoHash;

    const manualChunksInput = Math.max(0, Math.floor(Number($("reelChunksInput").value) || 0));
    const rawTotalBytes = Number(
      fmp4Metrics?.totalBytes ||
      (magnetHash && magnetHash === cachedHash ? modal?.dataset.cachedTotalBytes : 0) ||
      existing.totalBytes ||
      0
    );
    const effectiveTotalBytes = rawTotalBytes > 0
      ? rawTotalBytes
      : manualChunksInput * WIRE_CHUNK_BYTES;

    const duration = $("reelDurationInput").value.trim() || "90 MIN";
    const pricing = computeChunkPricingMetrics({
      totalBytes: effectiveTotalBytes,
      durationMinutes: parseDurationMinutes(duration),
      pricePerChunkXno: fmp4Metrics?.pricePerChunkXno || settings.pricePerChunkXno
    });

    const manualVisibleRate = Number($("reelRatePerMinInput").value);
    const resolvedVisibleRate = Number.isFinite(manualVisibleRate) && manualVisibleRate >= 0
      ? manualVisibleRate
      : pricing.visibleRatePerMinXno;

    const updatedReel = {
      ...existing,
      id: index >= 0 ? index : list.length,
      frame: $("reelFrameInput").value.trim() || `ROLLO ${String(list.length + 1).padStart(2, "0")}A // 35MM`,
      type: $("reelTypeSelect").value,
      genre: $("reelGenreInput").value.trim().toUpperCase() || "35MM",
      title,
      synopsis: $("reelSynopsisInput").value.trim() || "Función en sala 35MM.",
      year: $("reelYearInput").value.trim() || "2026",
      duration,
      format: existing.format || "35MM MONO",
      licenseMode: $("reelLicenseSelect").value,
      creatorWallet,
      magnetURI,
      infoHash: resolvedInfoHash,
      totalBytes: pricing.totalBytes,
      wireChunkBytes: pricing.wireChunkBytes,
      totalChunks16KB: fmp4Metrics?.totalChunks16KB || manualChunksInput || pricing.totalChunks16KB,
      pricePerChunkXno: pricing.pricePerChunkXno,
      chkPerChunk: pricing.chkPerChunk,
      totalChk: fmp4Metrics?.totalChk || pricing.totalChk,
      chkPerMin: pricing.totalChk > 0 ? pricing.chkPerMin : xnoToChk(resolvedVisibleRate),
      ratePerMin: resolvedVisibleRate,
      visibleTotalXno: fmp4Metrics?.visibleTotalXno ?? pricing.visibleTotalXno,
      exactRatePerMinXno: pricing.exactRatePerMinXno,
      exactTotalXno: fmp4Metrics?.exactTotalXno ?? pricing.exactTotalXno,
      audience: existing.audience ?? 0,
      projectionists: existing.projectionists ?? 1,
      clarity: existing.clarity || "100%",
      featured: existing.featured ?? (index === 0 || list.length === 0),
      bg: sanitizeCardBg(existing.bg)
    };

    if (index >= 0) {
      list[index] = updatedReel;
      $("reelIndexInput").value = String(index);
      logAdmin(`Bobina #${index + 1} ("${updatedReel.title}") actualizada (${formatChk(updatedReel.totalChk)}).`);
    } else {
      list.push(updatedReel);
      $("reelIndexInput").value = String(list.length - 1);
      logAdmin(`Nueva bobina "${updatedReel.title}" agregada a la cartelera (${formatChk(updatedReel.totalChk)}).`);
    }

    writeCatalogArrayToEditor(list);

    const adminNanoSeed = sessionStorage.getItem("nanflix_admin_nano_seed") || "";
    const adminNanoAddress = normalizeNanoAddress(
      localStorage.getItem("nanflix_admin_nano_addr") || settings.theaterWallet
    );
    const ptqviToken = resolvePtqviAdminToken();
    const feeInputEl = $("ptqviReplicationFeeInput");
    const parsedFee = feeInputEl ? Number(feeInputEl.value) : NaN;
    const replicationFeeXno =
      Number.isFinite(parsedFee) && parsedFee >= 0
        ? parsedFee
        : DEFAULT_PTQVI_REPLICATION_FEE_XNO;
    const existingTxHash =
      modal?.dataset.pendingPtqviTxHash ||
      getStoredPendingPtqviTx(updatedReel.infoHash) ||
      "";

    const dispatch = await payAndNotifyPtqviReplication({
      reel: updatedReel,
      adminNanoSeed,
      adminNanoAddress,
      replicationFeeXno,
      adminSecret: ptqviToken,
      existingTxHash,
      requireOnChainPayment: replicationFeeXno > 0
    });

    setStoredPendingPtqviTx(updatedReel.infoHash, "");
    if (modal) {
      modal.dataset.pendingPtqviTxHash = "";
      modal.dataset.keepSeedAlive = "true";
    }
    dispatchedOk = true;

    setModalPtqviStatus(
      `✔ PTQVI notificado (${dispatch.txHash ? `TX: ${dispatch.txHash.slice(0, 12)}...` : "OK"}). Descarga P2P iniciada.`,
      "ok"
    );

    logAdmin(
      `📡 PTQVI notificado (${dispatch.txHash ? `TX: ${dispatch.txHash.slice(0, 12)}...` : "AUTORIZADO"}). Descarga directa Admin → PTQVI en curso...`
    );
    monitorPtqviDirectReplication(
      dispatch.infoHash || updatedReel.infoHash,
      updatedReel.title,
      settings.dedicatedSeederApi
    );
  } catch (ptqviErr) {
    if (ptqviErr?.txHash) {
      if (activeInfoHash) {
        setStoredPendingPtqviTx(activeInfoHash, ptqviErr.txHash);
      }
      if (modal) {
        modal.dataset.pendingPtqviTxHash = ptqviErr.txHash;
      }
      setModalPtqviStatus(
        `⚠ Pago XNO confirmado (TX: ${ptqviErr.txHash.slice(0, 12)}...), pero PTQVI no respondió: ${ptqviErr.message}. Pulsa REINTENTAR para reenviar sin volver a pagar.`,
        "warn"
      );
    } else {
      setModalPtqviStatus(
        `⚠ Bobina guardada en cartelera, pero PTQVI no inició descarga: ${ptqviErr.message}`,
        "warn"
      );
    }
    logAdmin(
      `⚠ Bobina guardada en cartelera, pero PTQVI no pudo iniciar la descarga directa: ${ptqviErr.message}`
    );
  } finally {
    isSavingReelForm = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = dispatchedOk
        ? "💾 GUARDAR BOBINA EN CATÁLOGO"
        : "🔄 REINTENTAR ENVÍO A PTQVI";
    }
    if (dispatchedOk) {
      modal?.close();
    }
  }

  return dispatchedOk;
}

export function handleReelCardAction(e) {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;

  const action = btn.dataset.action;
  const index = Number(btn.dataset.index);
  const list = getCatalogArrayFromEditor();
  const target = list[index];
  if (!target) return;

  if (action === "edit") {
    openReelModal(index);
  } else if (action === "duplicate") {
    const copy = {
      ...target,
      title: `${target.title} (COPIA)`,
      featured: false
    };
    list.splice(index + 1, 0, copy);
    writeCatalogArrayToEditor(list);
    logAdmin(`Bobina "${target.title}" duplicada.`);
  } else if (action === "delete") {
    if (!confirm(`¿Eliminar "${target.title}" de la cartelera?`)) return;
    const removedHash = String(
      target.infoHash || extractInfoHashFromMagnet(target.magnetURI)
    ).toLowerCase();
    if (removedHash) {
      setStoredPendingPtqviTx(removedHash, "");
      if (activeReplicationMonitors.has(removedHash)) {
        clearInterval(activeReplicationMonitors.get(removedHash));
        activeReplicationMonitors.delete(removedHash);
      }
    }
    list.splice(index, 1);
    writeCatalogArrayToEditor(list);
    logAdmin(`Bobina "${target.title}" eliminada del catálogo.`);
  }
}

export function initEditor() {
  const editor = $("catalogJsonEditor");
  if (!editor) return;

  const savedDraft = localStorage.getItem(ADMIN_CONFIG.storageDraftKey);
  const initialData = savedDraft || JSON.stringify(INITIAL_CATALOG_TEMPLATE, null, 2);
  editor.value = initialData;
  renderReelsVisualList();

  editor.addEventListener("input", e => {
    const val = e.target.value;
    localStorage.setItem(ADMIN_CONFIG.storageDraftKey, val);

    clearTimeout(jsonSyncDebounceTimer);
    jsonSyncDebounceTimer = setTimeout(() => {
      try {
        const parsed = JSON.parse(val);
        if (!Array.isArray(parsed)) throw new Error("Debe ser un arreglo [...]");
        setJsonSyntaxState(true, `✔ JSON válido y sincronizado (${parsed.length} bobinas)`);
        renderReelsVisualList(parsed);
      } catch (err) {
        setJsonSyntaxState(false, `✖ Error de sintaxis JSON: ${err.message}`);
      }
    }, 250);
  });
}

export function exportDraftJson() {
  const editor = $("catalogJsonEditor");
  if (!editor) return;
  const blob = new Blob([editor.value], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `catalog-${$("catalogVersionInput")?.value.trim() || "draft"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}