/* ========================================================================
   NANFLIX // 35MM — DIRECTORIO DE TRACKERS COMUNITARIOS Y NODO PREFERIDO
   ubicacion: admin/js/trackers-registry.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import { $, XNO_PER_CHK, logAdmin, escapeHtml, xnoToChk, isValidNanoAddress } from "./utils.js";
import { getRuntimeSettings } from "./settings-store.js";

const SETTINGS_STORAGE_KEY = "nanflix_admin_network_settings_v1";

let cachedCommunityTrackers = [];

function getFallbackLocalTracker() {
  const settings = getRuntimeSettings();
  const rateXno = Number(settings.pricePerChunkXno) || XNO_PER_CHK;
  return {
    id: "TRK-LOCAL",
    nombre: "PTQVI-BASTION-LOCAL",
    trackerWsUrl: settings.dedicatedTracker || "ws://localhost:8000",
    seederHttpUrl: settings.dedicatedSeederApi || "http://127.0.0.1:9000/api",
    tarifaXnoChunk: rateXno,
    tarifaChkChunk: Math.max(1, xnoToChk(rateXno)),
    pgpFingerprint: ADMIN_CONFIG.adminPgp?.fingerprint || "43EDF890EE3FA07AA14A42033B17E4464CABCFB8",
    nanoAddress: settings.theaterWallet || ADMIN_CONFIG.theaterWallet || "",
    reputacion: 100,
    estado: "ACTIVO"
  };
}

export function updatePreferredTrackerBanner() {
  const settings = getRuntimeSettings();
  const activeWs = String(settings.dedicatedTracker || "ws://localhost:8000").trim();
  const matched = cachedCommunityTrackers.find(
    t => t.trackerWsUrl.toLowerCase() === activeWs.toLowerCase()
  );

  const labelEl = $("preferredTrackerLabel");
  if (labelEl) {
    labelEl.textContent = matched
      ? `${matched.nombre} (${matched.trackerWsUrl}) · ${matched.tarifaChkChunk} CHK/chunk`
      : `${activeWs} (CONFIGURACIÓN MANUAL)`;
  }
}

export async function loadCommunityTrackersFromSheets({ silent = false } = {}) {
  const settings = getRuntimeSettings();
  const endpoint = $("sheetsEndpointInput")?.value.trim() || settings.sheetsEndpoint;
  const refreshBtn = $("refreshTrackersBtn");

  if (refreshBtn) refreshBtn.disabled = true;

  try {
    if (!endpoint) {
      cachedCommunityTrackers = [getFallbackLocalTracker()];
      renderCommunityTrackersList();
      return cachedCommunityTrackers;
    }

    if (!silent) logAdmin("Consultando directorio de trackers activos en Google Sheets...");
    const res = await fetch(`${endpoint}?action=getCommunityTrackers`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "Respuesta inválida desde hoja tracker.");

    cachedCommunityTrackers = Array.isArray(data.trackers) && data.trackers.length > 0
      ? data.trackers
      : [getFallbackLocalTracker()];

    renderCommunityTrackersList();
    updatePreferredTrackerBanner();

    if (!silent) {
      logAdmin(`✔ Directorio actualizado: ${cachedCommunityTrackers.length} tracker(s) activos.`);
    }
    return cachedCommunityTrackers;
  } catch (err) {
    if (!silent) logAdmin(`Aviso cargando trackers comunitarios: ${err.message}`);
    if (!cachedCommunityTrackers.length) {
      cachedCommunityTrackers = [getFallbackLocalTracker()];
    }
    renderCommunityTrackersList();
    updatePreferredTrackerBanner();
    return cachedCommunityTrackers;
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
  }
}

export function renderCommunityTrackersList() {
  const container = $("communityTrackersList");
  const badge = $("trackersCountBadge");
  if (!container) return;

  if (badge) badge.textContent = String(cachedCommunityTrackers.length);

  const query = String($("searchTrackerInput")?.value || "").trim().toLowerCase();
  const preferredWs = String(getRuntimeSettings().dedicatedTracker || "").trim().toLowerCase();

  const filtered = cachedCommunityTrackers.filter(t => {
    if (!query) return true;
    return (
      t.nombre.toLowerCase().includes(query) ||
      t.trackerWsUrl.toLowerCase().includes(query) ||
      t.pgpFingerprint.toLowerCase().includes(query) ||
      t.nanoAddress.toLowerCase().includes(query)
    );
  });

  if (!filtered.length) {
    container.innerHTML = `<div class="empty-reels">No se encontraron trackers activos con ese criterio de búsqueda.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map(trk => {
      const isPreferred = trk.trackerWsUrl.toLowerCase() === preferredWs;
      const repClass =
        trk.reputacion >= 80 ? "rep-high" : trk.reputacion >= 50 ? "rep-mid" : "rep-low";
      const shortPgp = trk.pgpFingerprint
        ? `0x${trk.pgpFingerprint.slice(-8)}`
        : "SIN PGP";
      const shortNano = trk.nanoAddress
        ? `${trk.nanoAddress.slice(0, 12)}...${trk.nanoAddress.slice(-6)}`
        : "Sin wallet";

      return `
        <article class="tracker-card ${isPreferred ? "tracker-card--preferred" : ""}" data-tracker-id="${escapeHtml(trk.id)}">
          <div class="tracker-card-header">
            <div>
              <span class="reel-frame-tag">${escapeHtml(trk.id)}</span>
              <h3 class="tracker-title">${escapeHtml(trk.nombre)}</h3>
            </div>
            <span class="rep-badge ${repClass}" title="Puntuación de disponibilidad y cumplimiento">
              ★ ${trk.reputacion}% REP
            </span>
          </div>

          <div class="tracker-endpoint-box">
            <div><small>WEBSOCKET SWARM:</small> <code>${escapeHtml(trk.trackerWsUrl)}</code></div>
            ${trk.seederHttpUrl ? `<div><small>SEEDER API:</small> <code>${escapeHtml(trk.seederHttpUrl)}</code></div>` : ""}
          </div>

          <div class="tracker-specs-grid">
            <div class="spec-cell">
              <small>TARIFA (16 KB)</small>
              <strong>${trk.tarifaChkChunk} CHK</strong>
              <span>${trk.tarifaXnoChunk} Ӿ</span>
            </div>
            <div class="spec-cell">
              <small>IDENTIDAD PGP</small>
              <strong title="${escapeHtml(trk.pgpFingerprint)}">${escapeHtml(shortPgp)}</strong>
              <span>${trk.pgpFingerprint ? "Verificado" : "No declarado"}</span>
            </div>
            <div class="spec-cell">
              <small>WALLET NANO</small>
              <strong title="${escapeHtml(trk.nanoAddress)}">${escapeHtml(shortNano)}</strong>
              <span>Cobro XNO</span>
            </div>
          </div>

          <div class="tracker-card-footer">
            ${
              isPreferred
                ? `<span class="pill pill-ok">✔ NODO PREFERIDO VINCULADO</span>`
                : `<button type="button" class="btn btn-primary" data-bind-tracker="${escapeHtml(trk.id)}">
                     🔗 VINCULAR COMO PREFERIDO
                   </button>`
            }
          </div>
        </article>
      `;
    })
    .join("");
}

export function bindPreferredTrackerById(trackerId) {
  const target = cachedCommunityTrackers.find(t => t.id === trackerId);
  if (!target) return;

  const current = getRuntimeSettings();
  const updated = {
    ...current,
    dedicatedTracker: target.trackerWsUrl,
    dedicatedSeederApi: target.seederHttpUrl || current.dedicatedSeederApi,
    pricePerChunkXno: Number(target.tarifaXnoChunk) || current.pricePerChunkXno
  };

  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(updated));

  // Sincronizar también los inputs visibles de la pestaña de Configuración
  if ($("dedicatedTrackerInput")) $("dedicatedTrackerInput").value = updated.dedicatedTracker;
  if ($("dedicatedSeederApiInput")) $("dedicatedSeederApiInput").value = updated.dedicatedSeederApi;
  if ($("pricePerChunkInput")) $("pricePerChunkInput").value = updated.pricePerChunkXno;

  updatePreferredTrackerBanner();
  renderCommunityTrackersList();

  logAdmin(
    `✔ Nodo preferido vinculado: "${target.nombre}" (${target.trackerWsUrl}) | Tarifa activa: ${target.tarifaChkChunk} CHK (${target.tarifaXnoChunk} XNO)/chunk.`
  );
}

export async function handlePublishNewTrackerSubmit(e) {
  e.preventDefault();
  const btn = $("submitNewTrackerBtn");
  const endpoint = $("sheetsEndpointInput")?.value.trim() || getRuntimeSettings().sheetsEndpoint;

  if (!endpoint) {
    alert("Configura primero el Endpoint (/exec) de Apps Script en la pestaña [3. CONFIGURACIÓN].");
    return;
  }

  const nombre = $("newTrkNameInput")?.value.trim();
  const trackerWsUrl = $("newTrkWsInput")?.value.trim();
  const seederHttpUrl = $("newTrkHttpInput")?.value.trim();
  const tarifaXnoChunk = Number($("newTrkRateXnoInput")?.value) || XNO_PER_CHK;
  const pgpFingerprint = $("newTrkPgpInput")?.value.trim().replace(/\s+/g, "").toUpperCase();
  const nanoAddress = $("newTrkNanoInput")?.value.trim();

  if (!isValidNanoAddress(nanoAddress)) {
    alert("La dirección Nano del operador del tracker no tiene un formato válido (nano_1... o nano_3...).");
    return;
  }

  btn.disabled = true;
  try {
    logAdmin(`Publicando tracker "${nombre}" en Google Sheets...`);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "registerCommunityTracker",
        nombre,
        trackerWsUrl,
        seederHttpUrl,
        tarifaXnoChunk,
        pgpFingerprint,
        nanoAddress
      })
    });

    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "No se pudo registrar el tracker.");

    $("publishTrackerForm")?.reset();
    if ($("publishTrackerCard")) $("publishTrackerCard").hidden = true;
    logAdmin(`✔ Tracker "${nombre}" publicado en la red comunitaria (${data.tracker.id}).`);

    await loadCommunityTrackersFromSheets({ silent: true });
  } catch (err) {
    logAdmin(`ERROR publicando tracker: ${err.message}`);
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
}

export function bindTrackersTabEvents() {
  $("refreshTrackersBtn")?.addEventListener("click", () => loadCommunityTrackersFromSheets());
  $("searchTrackerInput")?.addEventListener("input", () => renderCommunityTrackersList());

  $("togglePublishTrackerFormBtn")?.addEventListener("click", () => {
    const card = $("publishTrackerCard");
    if (card) card.hidden = !card.hidden;
  });

  $("closePublishTrackerFormBtn")?.addEventListener("click", () => {
    const card = $("publishTrackerCard");
    if (card) card.hidden = true;
  });

  $("publishTrackerForm")?.addEventListener("submit", handlePublishNewTrackerSubmit);

  $("communityTrackersList")?.addEventListener("click", e => {
    const bindBtn = e.target.closest("[data-bind-tracker]");
    if (!bindBtn) return;
    bindPreferredTrackerById(bindBtn.dataset.bindTracker);
  });
}