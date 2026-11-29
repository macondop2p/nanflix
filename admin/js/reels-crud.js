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

let jsonSyncDebounceTimer = null;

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

export function openReelModal(index = -1) {
  const modal = $("reelEditorModal");
  if (!modal) return;

  const settings = getRuntimeSettings();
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
    $("reelCreatorWalletInput").value = item.creatorWallet || settings.theaterWallet;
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
    $("reelCreatorWalletInput").value = settings.theaterWallet;
    $("reelRatePerMinInput").value = "0.0120";
    $("reelYearInput").value = "2026";
    $("reelDurationInput").value = "90 MIN";
    $("reelChunksInput").value = "0";
    $("reelSynopsisInput").value = "";
    modal.dataset.cachedTotalBytes = "0";
  }

  modal.showModal();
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

export function handleSaveReelForm(e) {
  e.preventDefault();
  const settings = getRuntimeSettings();
  const modal = $("reelEditorModal");
  const index = Number($("reelIndexInput").value);
  const title = $("reelTitleInput").value.trim();
  const magnetURI = $("reelMagnetInput").value.trim();
  const creatorWallet = $("reelCreatorWalletInput").value.trim() || settings.theaterWallet;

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
    pricePerChunkXno: settings.pricePerChunkXno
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
  const blob = new Blob([$("catalogJsonEditor").value], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `catalog-${$("catalogVersionInput")?.value.trim() || "draft"}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}