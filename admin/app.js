/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR DE CONSOLA ADMINISTRATIVA (XNO + CHK)
   ubicacion: nanflix-admin/app.js(NO BORRAR)
   ======================================================================== */

import { ADMIN_CONFIG, INITIAL_CATALOG_TEMPLATE } from "./js/config.js";
import {
  fetchActiveRecipientKeys,
  buildSignedCatalogPgp,
  computeSha256Hex,
  seedCatalogPgpTorrent,
  publishPointerToSheets
} from "./js/publisher.js";

const $ = id => document.getElementById(id);

const SETTINGS_STORAGE_KEY = "nanflix_admin_network_settings_v1";
const SESSION_SECRETS_KEY = "nanflix_admin_session_secrets_v1";
const WIRE_CHUNK_BYTES = ADMIN_CONFIG.dedicatedNode?.wireChunkBytes || 16384; // 16 KB estándar Wire
const XNO_PER_CHK = 0.0000000001; // 1 CHK = 1e-10 XNO (10^20 raw)

let currentSignedArtifact = null;
let activeCatalogTorrentMagnet = "";
let jsonSyncDebounceTimer = null;

/* ------------------------------------------------------------------------
   1. ESTADO DE CONFIGURACIÓN DINÁMICA (PGP · NANO XNO/CHK · SHEETS · TRACKERS)
   ------------------------------------------------------------------------ */

function getDefaultRuntimeSettings() {
  return {
    theaterWallet: ADMIN_CONFIG.theaterWallet || "",
    pricePerChunkXno: Number(ADMIN_CONFIG.dedicatedNode?.pricePerPieceXno) || XNO_PER_CHK,
    nanoRpcUrl: ADMIN_CONFIG.dedicatedNode?.nanoRpcUrl || "http://127.0.0.1:7076",
    dedicatedTracker: ADMIN_CONFIG.dedicatedNode?.trackerWsUrl || "ws://localhost:8000",
    dedicatedSeederApi: ADMIN_CONFIG.dedicatedNode?.seederHttpUrl || "http://127.0.0.1:9000/api",
    sheetsEndpoint: ADMIN_CONFIG.sheetsApi?.endpoint || ""
  };
}

let runtimeSettings = loadRuntimeSettings();

function loadRuntimeSettings() {
  const defaults = getDefaultRuntimeSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch (_) {
    return defaults;
  }
}

function getEffectiveTrackers() {
  const base = Array.isArray(ADMIN_CONFIG.trackers)
    ? [...ADMIN_CONFIG.trackers]
    : [
        "wss://tracker.openwebtorrent.com",
        "wss://tracker.btorrent.xyz",
        "wss://tracker.webtorrent.dev",
        "wss://tracker.files.fm:7073/announce"
      ];
  const primary = String(runtimeSettings.dedicatedTracker || "").trim();
  if (primary && !base.includes(primary)) {
    base.unshift(primary);
  }
  return base;
}

function logAdmin(msg) {
  const el = $("adminConsoleLog");
  if (!el) return;
  const ts = new Date().toLocaleTimeString("es-ES", { hour12: false });
  el.textContent += `\n[${ts}] ${msg}`;
  el.scrollTop = el.scrollHeight;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function roundVisibleXno(value, decimals = 4) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function exactSettlementXno(value, decimals = 10) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function xnoToChk(xnoAmount) {
  const num = Number(xnoAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num / XNO_PER_CHK);
}

function formatChk(chkAmount, compact = false) {
  const safe = Math.round(Number(chkAmount) || 0);
  if (compact && Math.abs(safe) >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2)}B CHK`;
  }
  if (compact && Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)}M CHK`;
  }
  if (compact && Math.abs(safe) >= 10_000) {
    return `${(safe / 1_000).toFixed(1)}K CHK`;
  }
  return `${safe.toLocaleString("es-ES")} CHK`;
}

function isValidNanoAddress(addr) {
  return /^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i.test(String(addr || "").trim());
}

/* ------------------------------------------------------------------------
   2. NAVEGACIÓN DE PESTAÑAS E INDICADORES DE CABINA
   ------------------------------------------------------------------------ */

function switchAdminTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  document.querySelectorAll(".tab-panel").forEach(panel => {
    const active = panel.id === `tab-${tabName}`;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  });
}

function updateTopbarHealthPills() {
  const pgpPill = $("adminPgpStatus");
  const sheetsPill = $("sheetsStatus");

  const hasPgpKey = $("adminPrivateKeyInput")?.value.includes("BEGIN PGP PRIVATE KEY BLOCK");
  if (pgpPill) {
    pgpPill.textContent = hasPgpKey
      ? `PGP: LLAVE CARGADA (${ADMIN_CONFIG.adminPgp?.shortId || "ADMIN"})`
      : `PGP: SIN LLAVE (${ADMIN_CONFIG.adminPgp?.shortId || "ADMIN"})`;
    pgpPill.classList.toggle("pill-ok", Boolean(hasPgpKey));
    pgpPill.classList.toggle("pill-warn", !hasPgpKey);
  }

  const hasSecret = Boolean($("adminApiSecretInput")?.value.trim());
  const hasEndpoint = Boolean($("sheetsEndpointInput")?.value.trim());
  if (sheetsPill) {
    sheetsPill.textContent = hasSecret && hasEndpoint
      ? "SHEETS API: LISTO"
      : "SHEETS API: SIN SECRETO";
    sheetsPill.classList.toggle("pill-ok", hasSecret && hasEndpoint);
    sheetsPill.classList.toggle("pill-warn", !(hasSecret && hasEndpoint));
  }
}

function setPipelineStep(activeStepId, message, { show = true, isError = false } = {}) {
  const bar = $("publishPipelineBar");
  if (!bar) return;
  bar.hidden = !show;
  bar.classList.toggle("pipeline-error", isError);

  const steps = ["stepValidate", "stepPgp", "stepSeed", "stepSheets"];
  const activeIdx = steps.indexOf(activeStepId);

  steps.forEach((stepId, idx) => {
    const el = $(stepId);
    if (!el) return;
    el.classList.toggle("done", activeIdx > idx && !isError);
    el.classList.toggle("active", activeIdx === idx);
  });

  if ($("pipelineMessage")) {
    $("pipelineMessage").textContent = message;
  }
}

/* ------------------------------------------------------------------------
   3. TARIFA NODO DEDICADO E INSPECCIÓN DE CHUNKS (16 KB → CHK / XNO)
   ------------------------------------------------------------------------ */

async function syncDedicatedNodeChunkRate() {
  const seederUrl = String(runtimeSettings.dedicatedSeederApi || "").trim().replace(/\/+$/, "");
  if (!seederUrl) return Number(runtimeSettings.pricePerChunkXno);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${seederUrl}/status`, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const remoteRate = Number(data?.pricePerPieceXno ?? data?.ratePerChunkXno);
      if (Number.isFinite(remoteRate) && remoteRate > 0) {
        runtimeSettings.pricePerChunkXno = remoteRate;
        if ($("pricePerChunkInput")) $("pricePerChunkInput").value = remoteRate;
        const chkPerChunk = xnoToChk(remoteRate);
        logAdmin(
          `Tarifa sincronizada desde Nodo Dedicado: ${chkPerChunk} CHK (${remoteRate} XNO) / chunk de 16 KB.`
        );
      }
    }
  } catch (_) {
    // Nodo dedicado local opcional: usa tarifa configurada en pestaña 2
  }

  return Number(runtimeSettings.pricePerChunkXno) || XNO_PER_CHK;
}

function parseDurationMinutes(durationStr) {
  const str = String(durationStr || "").trim().toUpperCase();
  const minMatch = str.match(/(\d+(?:\.\d+)?)\s*MIN/);
  if (minMatch) return Math.max(1, Number(minMatch[1]));

  const capsMatch = str.match(/(\d+)\s*CAP/);
  if (capsMatch) return Math.max(1, Number(capsMatch[1]) * 45);

  const numeric = Number(str);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 90;
}

function computeChunkPricingMetrics({ totalBytes, durationMinutes, pricePerChunkXno }) {
  const safeBytes = Math.max(0, Number(totalBytes) || 0);
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);
  const ratePerChunk = Number(pricePerChunkXno) > 0
    ? Number(pricePerChunkXno)
    : Number(runtimeSettings.pricePerChunkXno) || XNO_PER_CHK;

  const totalChunks16KB = Math.ceil(safeBytes / WIRE_CHUNK_BYTES);
  const exactTotalXno = exactSettlementXno(totalChunks16KB * ratePerChunk, 10);
  const exactRatePerMinXno = exactSettlementXno(exactTotalXno / safeMinutes, 10);

  // Equivalente estético en CHK (1 chunk = 1 CHK cuando ratePerChunk === 0.0000000001 XNO)
  const chkPerChunk = xnoToChk(ratePerChunk);
  const totalChk = xnoToChk(exactTotalXno);
  const chkPerMin = Math.round(totalChk / safeMinutes);

  return {
    wireChunkBytes: WIRE_CHUNK_BYTES,
    totalBytes: safeBytes,
    totalChunks16KB,
    pricePerChunkXno: exactSettlementXno(ratePerChunk, 12),
    chkPerChunk,
    totalChk,
    chkPerMin,
    exactTotalXno,
    exactRatePerMinXno,
    visibleTotalXno: roundVisibleXno(exactTotalXno, 4),
    visibleRatePerMinXno: roundVisibleXno(exactRatePerMinXno, 4)
  };
}

function inspectTorrentMetadata(magnetURI, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const client = window.adminTorrentClient;
    if (!client) {
      reject(new Error("Cliente WebTorrent administrativo no inicializado."));
      return;
    }
    if (!magnetURI || !String(magnetURI).startsWith("magnet:?xt=urn:btih:")) {
      reject(new Error("El magnetURI de la bobina no es válido."));
      return;
    }

    const trackers = getEffectiveTrackers();
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Tiempo agotado (${timeoutMs / 1000}s) leyendo metadatos en el swarm.`));
    }, timeoutMs);

    const extractAndCleanup = (torrent, shouldRemoveAfter) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const totalBytes =
        Number(torrent.length) ||
        (torrent.files || []).reduce((acc, f) => acc + (Number(f.length) || 0), 0);
      const nativePieceLength = Number(torrent.pieceLength) || WIRE_CHUNK_BYTES;
      const nativePiecesCount = Array.isArray(torrent.pieces)
        ? torrent.pieces.length
        : Math.ceil(totalBytes / nativePieceLength);

      const meta = {
        infoHash: torrent.infoHash,
        name: torrent.name,
        totalBytes,
        nativePieceLength,
        nativePiecesCount,
        totalChunks16KB: Math.ceil(totalBytes / WIRE_CHUNK_BYTES)
      };

      // Evitar que el navegador del admin descargue películas completas al inspeccionarlas
      if (shouldRemoveAfter && !torrent.destroyed) {
        try {
          client.remove(torrent.infoHash, { destroyStore: true });
        } catch (_) {}
      }

      resolve(meta);
    };

    const existing = client.get(magnetURI);
    if (existing) {
      if (existing.ready && existing.length > 0) {
        extractAndCleanup(existing, false);
      } else {
        existing.once("metadata", () => extractAndCleanup(existing, false));
      }
      return;
    }

    client.add(magnetURI, { announce: trackers }, torrent => {
      extractAndCleanup(torrent, true);
    });
  });
}

async function recalculateCatalogPricingFromTorrents(catalogItems) {
  const ratePerChunk = await syncDedicatedNodeChunkRate();

  for (let i = 0; i < catalogItems.length; i++) {
    const item = catalogItems[i];
    const hasRealHash =
      item.magnetURI &&
      !item.magnetURI.includes("0000000000000000000000000000000000000000");
    let totalBytes = Number(item.totalBytes) || 0;

    if (hasRealHash) {
      try {
        logAdmin(`Inspeccionando chunks de "${item.title}" en swarm P2P...`);
        const meta = await inspectTorrentMetadata(item.magnetURI);
        totalBytes = meta.totalBytes;
        item.infoHash = meta.infoHash;
        item.nativePieceLength = meta.nativePieceLength;
        item.nativePiecesCount = meta.nativePiecesCount;
      } catch (inspectErr) {
        logAdmin(`Aviso en "${item.title}": ${inspectErr.message} (usando bytes cacheados).`);
      }
    }

    const durationMinutes = parseDurationMinutes(item.duration);
    const pricing = computeChunkPricingMetrics({
      totalBytes,
      durationMinutes,
      pricePerChunkXno: ratePerChunk
    });

    item.id = i;
    item.totalBytes = pricing.totalBytes;
    item.wireChunkBytes = pricing.wireChunkBytes;
    item.totalChunks16KB = pricing.totalChunks16KB;
    item.pricePerChunkXno = pricing.pricePerChunkXno;
    item.chkPerChunk = pricing.chkPerChunk;
    item.totalChk = pricing.totalChk;
    item.chkPerMin = pricing.chkPerMin;
    item.ratePerMin = pricing.visibleRatePerMinXno;
    item.visibleTotalXno = pricing.visibleTotalXno;
    item.exactRatePerMinXno = pricing.exactRatePerMinXno;
    item.exactTotalXno = pricing.exactTotalXno;
  }

  return catalogItems;
}

/* ------------------------------------------------------------------------
   4. GESTIÓN VISUAL DE BOBINAS (CRUD) + SINCRONIZACIÓN JSON
   ------------------------------------------------------------------------ */

function getCatalogArrayFromEditor() {
  const raw = $("catalogJsonEditor")?.value || "[]";
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("El manifiesto JSON debe ser un arreglo de bobinas [...].");
  }
  return parsed;
}

function writeCatalogArrayToEditor(list, { reRenderCards = true } = {}) {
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

function setJsonSyntaxState(isValid, text) {
  const bar = $("jsonSyntaxStatus");
  if (!bar) return;
  bar.textContent = text;
  bar.classList.toggle("syntax-ok", isValid);
  bar.classList.toggle("syntax-err", !isValid);
}

function renderReelsVisualList(itemsOverride = null) {
  const container = $("reelsVisualList");
  const badge = $("reelsCountBadge");
  if (!container) return;

  let list = itemsOverride;
  if (!list) {
    try {
      list = getCatalogArrayFromEditor();
    } catch (_) {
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
      const visibleRate = Number(item.ratePerMin || 0).toFixed(4);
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

function openReelModal(index = -1) {
  const modal = $("reelEditorModal");
  if (!modal) return;

  const isEdit = index >= 0;
  $("reelModalTitle").textContent = isEdit ? `EDITAR BOBINA #${index + 1}` : "NUEVA BOBINA 35MM";
  $("reelIndexInput").value = String(index);

  if (isEdit) {
    const list = getCatalogArrayFromEditor();
    const item = list[index];
    if (!item) return;

    $("reelTitleInput").value = item.title || "";
    $("reelFrameInput").value = item.frame || "";
    $("reelTypeSelect").value = item.type === "series" ? "series" : "peliculas";
    $("reelGenreInput").value = item.genre || "NOIR";
    $("reelMagnetInput").value = item.magnetURI || "";
    $("reelLicenseSelect").value = item.licenseMode || "COMMUNITY_EXCLUSIVE";
    $("reelCreatorWalletInput").value = item.creatorWallet || runtimeSettings.theaterWallet;
    $("reelRatePerMinInput").value = Number(item.ratePerMin ?? 0.012);
    $("reelYearInput").value = item.year || "2026";
    $("reelDurationInput").value = item.duration || "90 MIN";
    $("reelChunksInput").value = Number(item.totalChunks16KB || 0);
    $("reelSynopsisInput").value = item.synopsis || "";
    modal.dataset.cachedTotalBytes = String(item.totalBytes || 0);
  } else {
    const list = getCatalogArrayFromEditor();
    $("reelTitleInput").value = "";
    $("reelFrameInput").value = `ROLLO ${String(list.length + 1).padStart(2, "0")}A // 35MM`;
    $("reelTypeSelect").value = "peliculas";
    $("reelGenreInput").value = "NOIR";
    $("reelMagnetInput").value = "";
    $("reelLicenseSelect").value = "COMMUNITY_EXCLUSIVE";
    $("reelCreatorWalletInput").value = runtimeSettings.theaterWallet;
    $("reelRatePerMinInput").value = "0.0120";
    $("reelYearInput").value = "2026";
    $("reelDurationInput").value = "90 MIN";
    $("reelChunksInput").value = "0";
    $("reelSynopsisInput").value = "";
    modal.dataset.cachedTotalBytes = "0";
  }

  modal.showModal();
}

async function handleInspectModalMagnet() {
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
    $("reelRatePerMinInput").value = pricing.visibleRatePerMinXno.toFixed(4);
    $("reelEditorModal").dataset.cachedTotalBytes = String(meta.totalBytes);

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

function handleSaveReelForm(e) {
  e.preventDefault();
  const modal = $("reelEditorModal");
  const index = Number($("reelIndexInput").value);
  const title = $("reelTitleInput").value.trim();
  const magnetURI = $("reelMagnetInput").value.trim();
  const creatorWallet = $("reelCreatorWalletInput").value.trim() || runtimeSettings.theaterWallet;

  if (!title || !magnetURI.startsWith("magnet:?xt=urn:btih:")) {
    alert("Ingresa un título y un enlace magnético válido (magnet:?xt=urn:btih:...).");
    return;
  }
  if (creatorWallet && !isValidNanoAddress(creatorWallet)) {
    alert("La dirección Nano del creador (creatorWallet) no tiene un formato válido.");
    return;
  }

  const list = getCatalogArrayFromEditor();
  const existing = index >= 0 ? list[index] : {};
  const totalBytes = Number(modal?.dataset.cachedTotalBytes || existing.totalBytes || 0);
  const duration = $("reelDurationInput").value.trim() || "90 MIN";
  const pricing = computeChunkPricingMetrics({
    totalBytes,
    durationMinutes: parseDurationMinutes(duration),
    pricePerChunkXno: runtimeSettings.pricePerChunkXno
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
    totalBytes: pricing.totalBytes,
    wireChunkBytes: pricing.wireChunkBytes,
    totalChunks16KB: Number($("reelChunksInput").value) || pricing.totalChunks16KB,
    pricePerChunkXno: pricing.pricePerChunkXno,
    chkPerChunk: pricing.chkPerChunk,
    totalChk: pricing.totalChk,
    chkPerMin: pricing.totalChk > 0 ? pricing.chkPerMin : xnoToChk(resolvedVisibleRate),
    ratePerMin: resolvedVisibleRate,
    visibleTotalXno: pricing.visibleTotalXno,
    exactRatePerMinXno: pricing.exactRatePerMinXno,
    exactTotalXno: pricing.exactTotalXno,
    audience: existing.audience ?? 0,
    projectionists: existing.projectionists ?? 1,
    clarity: existing.clarity || "100%",
    featured: existing.featured ?? (index === 0 || list.length === 0),
    bg: existing.bg || "linear-gradient(135deg, #2a180d 0%, #121212 100%)"
  };

  if (index >= 0) {
    list[index] = updatedReel;
    logAdmin(`Bobina #${index + 1} ("${updatedReel.title}") actualizada (${formatChk(updatedReel.totalChk)}).`);
  } else {
    list.push(updatedReel);
    logAdmin(`Nueva bobina "${updatedReel.title}" agregada a la cartelera (${formatChk(updatedReel.totalChk)}).`);
  }

  writeCatalogArrayToEditor(list);
  modal?.close();
}

function handleReelCardAction(e) {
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
    list.splice(index, 1);
    writeCatalogArrayToEditor(list);
    logAdmin(`Bobina "${target.title}" eliminada del catálogo.`);
  }
}

/* ------------------------------------------------------------------------
   5. BOTÓN ÚNICO MAESTRO: VALIDAR -> FIRMAR PGP -> SEMBRAR -> PUBLICAR SHEETS
   ------------------------------------------------------------------------ */

async function handleMasterPublishPipeline() {
  const masterBtn = $("masterPublishBtn");
  if (masterBtn) masterBtn.disabled = true;

  try {
    // PASO 1: VALIDAR CREDENCIALES Y CARTELERA
    setPipelineStep("stepValidate", "Validando bobinas, llave PGP y secreto de Apps Script...");
    const rawItems = getCatalogArrayFromEditor();
    if (!rawItems.length) {
      throw new Error("La cartelera está vacía. Agrega al menos una bobina antes de publicar.");
    }

    const privateKeyArmored = $("adminPrivateKeyInput")?.value.trim();
    if (!privateKeyArmored) {
      switchAdminTab("settings");
      throw new Error("Falta la clave privada PGP de administrador en la pestaña [2. CONFIGURACIÓN].");
    }

    const adminSecret = $("adminApiSecretInput")?.value.trim();
    const sheetsEndpoint = $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint;
    if (!adminSecret || !sheetsEndpoint) {
      switchAdminTab("settings");
      throw new Error("Configura el Endpoint (/exec) y ADMIN_API_SECRET en la pestaña [2. CONFIGURACIÓN].");
    }

    const version = $("catalogVersionInput")?.value.trim() || "v1.0.1";
    const pgpMode = $("pgpModeSelect")?.value || "cleartext";
    const passphrase = $("adminPassphraseInput")?.value || ""; // Opcional

    // Recalcular chunks de 16 KB, CHK y precios exactos desde el swarm antes de firmar
    const catalogItems = await recalculateCatalogPricingFromTorrents(rawItems);
    writeCatalogArrayToEditor(catalogItems);

    // PASO 2: FIRMAR / CIFRAR CON OPENPGP.JS
    setPipelineStep("stepPgp", `Firmando catálogo ${version} con OpenPGP (${pgpMode.toUpperCase()})...`);
    let recipientKeys = [];
    if (pgpMode === "encrypted") {
      logAdmin("Consultando llaves públicas PGP activas en Google Sheets...");
      const activeUsers = await fetchActiveRecipientKeys(sheetsEndpoint);
      recipientKeys = activeUsers.map(u => u.pgpPublicKey).filter(Boolean);
      logAdmin(`Llaves activas recuperadas: ${recipientKeys.length} destinatarios.`);
    }

    const signedResult = await buildSignedCatalogPgp({
      catalogItems,
      version,
      privateKeyArmored,
      passphrase,
      pgpMode,
      recipientArmoredKeys: recipientKeys
    });

    const sha256 = await computeSha256Hex(signedResult.armoredOutput);

    currentSignedArtifact = {
      version,
      pgpMode,
      sha256,
      armoredOutput: signedResult.armoredOutput
    };

    if ($("outVersion")) $("outVersion").textContent = version;
    if ($("outSha256")) $("outSha256").textContent = sha256;
    if ($("pgpOutputPreview")) $("pgpOutputPreview").value = signedResult.armoredOutput;
    if ($("downloadPgpBtn")) $("downloadPgpBtn").disabled = false;

    logAdmin(`✔ catalog.json.pgp firmado (${signedResult.byteLength} bytes | SHA-256: ${sha256.slice(0, 16)}...).`);

    // PASO 3: SEMBRAR TORRENT EN WEBTORRENT
    setPipelineStep("stepSeed", "Sembrando catalog.json.pgp en trackers P2P...");
    if (activeCatalogTorrentMagnet && window.adminTorrentClient) {
      try {
        window.adminTorrentClient.remove(activeCatalogTorrentMagnet, { destroyStore: true });
      } catch (_) {}
    }

    const { magnetURI, infoHash, torrent } = await seedCatalogPgpTorrent(
      signedResult.armoredOutput,
      { trackers: getEffectiveTrackers() }
    );
    activeCatalogTorrentMagnet = magnetURI;

    if ($("outMagnet")) $("outMagnet").textContent = magnetURI;
    if ($("copyMagnetBtn")) $("copyMagnetBtn").hidden = false;
    if ($("swarmStatus")) $("swarmStatus").textContent = `SEEDING: ${infoHash.slice(0, 10)}...`;
    if ($("outSeedingInfo")) {
      $("outSeedingInfo").textContent = `Activo (InfoHash: ${infoHash}) — Mantén esta pestaña abierta para servir el catálogo.`;
    }

    torrent.on("wire", () => {
      if ($("outSeedingInfo")) {
        $("outSeedingInfo").textContent = `Sirviendo a ${torrent.numPeers} peer(s) | Subido: ${(torrent.uploaded / 1024).toFixed(1)} KB`;
      }
    });

    logAdmin(`✔ Torrent sembrado en swarm: ${magnetURI}`);

    // PASO 4: PUBLICAR PUNTERO EN GOOGLE SHEETS
    setPipelineStep("stepSheets", "Actualizando Catalogo_Puntero en Google Sheets...");
    const sheetRes = await publishPointerToSheets({
      endpoint: sheetsEndpoint,
      version,
      magnetURI,
      sha256,
      adminSecret
    });

    const publishedVersion = sheetRes?.pointer?.version || version;
    setPipelineStep(
      "done",
      `✔ PUBLICADO EN PRODUCCIÓN: Versión ${publishedVersion} activa (SHA-256: ${sha256.slice(0, 12)}...)`
    );
    logAdmin(`✔ PUBLICADO EN PRODUCCIÓN: Versión ${publishedVersion} activa para nanflix-pwa.`);
  } catch (err) {
    setPipelineStep("stepValidate", `ERROR: ${err.message}`, { isError: true });
    logAdmin(`ERROR EN PIPELINE: ${err.message}`);
    alert(err.message);
  } finally {
    if (masterBtn) masterBtn.disabled = false;
  }
}

/* ------------------------------------------------------------------------
   6. CARGA DE CATÁLOGO VIGENTE Y GESTIÓN DE CONFIGURACIÓN / SESIÓN
   ------------------------------------------------------------------------ */

async function pullRemoteCurrentCatalog() {
  const btn = $("pullRemoteCatalogBtn");
  const endpoint = $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint;
  if (!endpoint) {
    alert("Configura primero el Endpoint (/exec) de Apps Script.");
    return;
  }

  btn.disabled = true;
  try {
    logAdmin("Consultando puntero de catálogo vigente en Google Sheets...");
    const res = await fetch(`${endpoint}?action=getCatalogPointer`);
    const data = await res.json();
    const pointer = data?.pointer || data;
    if (!pointer?.magnetURI) {
      throw new Error("No hay ningún puntero magnético publicado aún en Google Sheets.");
    }

    logAdmin(`Descargando manifiesto vigente (${pointer.version || "actual"}) vía WebTorrent...`);
    const client = window.adminTorrentClient;
    if (!client) throw new Error("Cliente WebTorrent no inicializado.");

    const armoredText = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Tiempo agotado descargando catalog.json.pgp del swarm.")), 20000);
      client.add(pointer.magnetURI, { announce: getEffectiveTrackers() }, torrent => {
        const file = torrent.files.find(f => f.name.endsWith(".pgp") || f.name.endsWith(".json")) || torrent.files[0];
        if (!file) {
          clearTimeout(timer);
          reject(new Error("El torrent del catálogo no contiene archivos."));
          return;
        }
        file.getBuffer((err, buf) => {
          clearTimeout(timer);
          if (err) reject(err);
          else resolve(new TextDecoder("utf-8").decode(buf));
        });
      });
    });

    let jsonText = armoredText;
    if (armoredText.includes("BEGIN PGP SIGNED MESSAGE")) {
      const msg = await window.openpgp.readCleartextMessage({ cleartextMessage: armoredText });
      jsonText = msg.getText();
    } else if (armoredText.includes("BEGIN PGP MESSAGE")) {
      const privArmored = $("adminPrivateKeyInput")?.value.trim();
      if (!privArmored) {
        throw new Error("El catálogo remoto está cifrado. Carga tu clave privada PGP en Configuración para descifrarlo.");
      }
      let privKey = await window.openpgp.readPrivateKey({ armoredKey: privArmored });
      const pass = $("adminPassphraseInput")?.value || "";
      if (!privKey.isDecrypted()) {
        privKey = await window.openpgp.decryptKey({ privateKey: privKey, passphrase: pass });
      }
      const message = await window.openpgp.readMessage({ armoredMessage: armoredText });
      const { data: decrypted } = await window.openpgp.decrypt({ message, decryptionKeys: privKey });
      jsonText = decrypted;
    }

    const parsed = JSON.parse(jsonText);
    const items = Array.isArray(parsed) ? parsed : parsed.catalog;
    if (!Array.isArray(items)) throw new Error("Formato de catálogo remoto no reconocido.");

    writeCatalogArrayToEditor(items);
    if (pointer.version && $("catalogVersionInput")) {
      $("catalogVersionInput").value = pointer.version;
    }
    logAdmin(`✔ Catálogo vigente cargado (${items.length} bobinas).`);
  } catch (err) {
    logAdmin(`ERROR cargando catálogo remoto: ${err.message}`);
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
}

function hydrateSettingsForm() {
  if ($("theaterWalletInput")) $("theaterWalletInput").value = runtimeSettings.theaterWallet;
  if ($("pricePerChunkInput")) $("pricePerChunkInput").value = runtimeSettings.pricePerChunkXno;
  if ($("nanoRpcUrlInput")) $("nanoRpcUrlInput").value = runtimeSettings.nanoRpcUrl;
  if ($("dedicatedTrackerInput")) $("dedicatedTrackerInput").value = runtimeSettings.dedicatedTracker;
  if ($("dedicatedSeederApiInput")) $("dedicatedSeederApiInput").value = runtimeSettings.dedicatedSeederApi;
  if ($("sheetsEndpointInput")) $("sheetsEndpointInput").value = runtimeSettings.sheetsEndpoint;

  try {
    const rawSecrets = sessionStorage.getItem(SESSION_SECRETS_KEY);
    if (rawSecrets) {
      const secrets = JSON.parse(rawSecrets);
      if (secrets.privateKey && $("adminPrivateKeyInput")) $("adminPrivateKeyInput").value = secrets.privateKey;
      if (secrets.passphrase && $("adminPassphraseInput")) $("adminPassphraseInput").value = secrets.passphrase;
      if (secrets.apiSecret && $("adminApiSecretInput")) $("adminApiSecretInput").value = secrets.apiSecret;
    }
  } catch (_) {}

  updateTopbarHealthPills();
}

function persistSessionSecretsIfEnabled() {
  const remember = $("rememberInSessionCheck")?.checked;
  if (!remember) {
    sessionStorage.removeItem(SESSION_SECRETS_KEY);
    return;
  }
  try {
    sessionStorage.setItem(
      SESSION_SECRETS_KEY,
      JSON.stringify({
        privateKey: $("adminPrivateKeyInput")?.value || "",
        passphrase: $("adminPassphraseInput")?.value || "",
        apiSecret: $("adminApiSecretInput")?.value || ""
      })
    );
  } catch (_) {}
}

function saveNetworkSettingsFromForm() {
  const wallet = $("theaterWalletInput")?.value.trim();
  if (wallet && !isValidNanoAddress(wallet)) {
    alert("La Wallet Recolectora del Teatro no es una dirección Nano válida.");
    return;
  }

  runtimeSettings = {
    theaterWallet: wallet || runtimeSettings.theaterWallet,
    pricePerChunkXno: Number($("pricePerChunkInput")?.value) || XNO_PER_CHK,
    nanoRpcUrl: $("nanoRpcUrlInput")?.value.trim() || "http://127.0.0.1:7076",
    dedicatedTracker: $("dedicatedTrackerInput")?.value.trim() || "ws://localhost:8000",
    dedicatedSeederApi: $("dedicatedSeederApiInput")?.value.trim() || "http://127.0.0.1:9000/api",
    sheetsEndpoint: $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint
  };

  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(runtimeSettings));
  updateTopbarHealthPills();
  const chkPerChunk = xnoToChk(runtimeSettings.pricePerChunkXno);
  logAdmin(`✔ Parámetros guardados (Tarifa: ${chkPerChunk} CHK = ${runtimeSettings.pricePerChunkXno} XNO/chunk).`);
}

async function testSheetsConnection() {
  const endpoint = $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint;
  if (!endpoint) {
    alert("Ingresa la URL /exec de Google Apps Script.");
    return;
  }
  try {
    logAdmin("Probando conexión con Google Apps Script...");
    const res = await fetch(`${endpoint}?action=getCatalogPointer`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    logAdmin(`✔ Conexión Apps Script OK (Puntero actual: ${data?.pointer?.version || "sin versión"}).`);
    alert("Conexión exitosa con Google Apps Script.");
  } catch (err) {
    logAdmin(`ERROR probando Sheets: ${err.message}`);
    alert("No se pudo conectar con Apps Script: " + err.message);
  }
}

/* ------------------------------------------------------------------------
   7. INICIALIZACIÓN Y EVENTOS DE INTERFAZ
   ------------------------------------------------------------------------ */

function initWebTorrentSeeder() {
  if (!window.WebTorrent) {
    logAdmin("ADVERTENCIA: WebTorrent.js no está cargado.");
    return;
  }
  window.adminTorrentClient = new window.WebTorrent();
  const trackers = getEffectiveTrackers();
  if ($("swarmStatus")) {
    $("swarmStatus").textContent = `SEEDER P2P: LISTO (${trackers.length} TRACKERS)`;
  }
}

function initEditor() {
  const savedDraft = localStorage.getItem(ADMIN_CONFIG.storageDraftKey);
  const initialData = savedDraft || JSON.stringify(INITIAL_CATALOG_TEMPLATE, null, 2);
  $("catalogJsonEditor").value = initialData;
  renderReelsVisualList();

  $("catalogJsonEditor").addEventListener("input", e => {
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

function downloadArtifact() {
  if (!currentSignedArtifact) return;
  const blob = new Blob([currentSignedArtifact.armoredOutput], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "catalog.json.pgp";
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportDraftJson() {
  const blob = new Blob([$("catalogJsonEditor").value], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `catalog-${$("catalogVersionInput")?.value.trim() || "draft"}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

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
  $("clearSecretsBtn")?.addEventListener("click", () => {
    sessionStorage.removeItem(SESSION_SECRETS_KEY);
    if ($("adminPrivateKeyInput")) $("adminPrivateKeyInput").value = "";
    if ($("adminPassphraseInput")) $("adminPassphraseInput").value = "";
    if ($("adminApiSecretInput")) $("adminApiSecretInput").value = "";
    updateTopbarHealthPills();
    logAdmin("Credenciales PGP y secreto API eliminados de la memoria RAM.");
  });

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