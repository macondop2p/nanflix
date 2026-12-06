/* ========================================================================
   NANFLIX // 35MM — DIRECTORIO DE TRACKERS COMUNITARIOS Y NODO PREFERIDO
   ubicacion: admin/js/trackers-registry.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import { $, XNO_PER_CHK, logAdmin, escapeHtml, xnoToChk, isValidNanoAddress } from "./utils.js";
import { getRuntimeSettings, saveNetworkSettingsFromForm } from "./settings-store.js";

const SETTINGS_STORAGE_KEY = "nanflix_admin_network_settings_v1";
const PGP_FINGERPRINT_40_REGEX = /^[A-F0-9]{40}$/;
const DEFAULT_FETCH_TIMEOUT_MS = 15000;

let cachedCommunityTrackers = [];

function isValidWsUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "ws:" || parsed.protocol === "wss:";
  } catch {
    return false;
  }
}

function isValidHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeNanoAddress(addr) {
  return String(addr || "")
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");
}

function normalizeTrackerRecord(raw, index = 0) {
  const item = raw && typeof raw === "object" ? raw : {};
  const settings = getRuntimeSettings();

  const rawWs = String(item.trackerWsUrl || item.wsUrl || "").trim();
  const trackerWsUrl = isValidWsUrl(rawWs) ? rawWs : "";

  const rawHttp = String(item.seederHttpUrl || item.httpUrl || "").trim();
  const seederHttpUrl = isValidHttpUrl(rawHttp) ? rawHttp : "";

  const parsedRate = Number(item.tarifaXnoChunk ?? item.pricePerChunkXno);
  const tarifaXnoChunk = Number.isFinite(parsedRate) && parsedRate > 0
    ? parsedRate
    : Number(settings.pricePerChunkXno) || XNO_PER_CHK;

  const parsedChk = Number(item.tarifaChkChunk);
  const tarifaChkChunk = Number.isFinite(parsedChk) && parsedChk > 0
    ? Math.round(parsedChk)
    : Math.max(1, xnoToChk(tarifaXnoChunk));

  const rawFp = String(item.pgpFingerprint || "").replace(/\s+/g, "").toUpperCase();
  const pgpFingerprint = PGP_FINGERPRINT_40_REGEX.test(rawFp) ? rawFp : "";

  const normNano = normalizeNanoAddress(item.nanoAddress || item.wallet || "");
  const nanoAddress = isValidNanoAddress(normNano) ? normNano : "";

  const rawRep = Number(item.reputacion);
  const reputacion = Number.isFinite(rawRep)
    ? Math.max(0, Math.min(100, Math.round(rawRep)))
    : 100;

  return {
    id: String(item.id || `TRK-${String(index + 1).padStart(3, "0")}`).trim(),
    nombre: String(item.nombre || item.name || `Nodo Comunitario #${index + 1}`).trim(),
    trackerWsUrl,
    seederHttpUrl,
    tarifaXnoChunk,
    tarifaChkChunk,
    pgpFingerprint,
    nanoAddress,
    reputacion,
    estado: String(item.estado || "ACTIVO").trim().toUpperCase()
  };
}

function getFallbackLocalTracker() {
  const settings = getRuntimeSettings();
  const rateXno = Number(settings.pricePerChunkXno) || XNO_PER_CHK;
  return normalizeTrackerRecord({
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
  });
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

  const controller = new AbortController();
  const timeoutMs = Number(ADMIN_CONFIG.sheetsApi?.timeoutMs) || DEFAULT_FETCH_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (!endpoint || !isValidHttpUrl(endpoint)) {
      cachedCommunityTrackers = [getFallbackLocalTracker()];
      renderCommunityTrackersList();
      updatePreferredTrackerBanner();
      return cachedCommunityTrackers;
    }

    if (!silent) logAdmin("Consultando directorio de trackers activos en Google Sheets...");

    const url = new URL(endpoint);
    url.searchParams.set("action", "getCommunityTrackers");

    const res = await fetch(url.toString(), {
      cache: "no-store",
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error(data?.error || "Respuesta inválida desde hoja tracker.");
    }

    const normalizedList = Array.isArray(data.trackers)
      ? data.trackers
          .map((trk, idx) => normalizeTrackerRecord(trk, idx))
          .filter(trk => Boolean(trk.trackerWsUrl))
      : [];

    cachedCommunityTrackers = normalizedList.length > 0
      ? normalizedList
      : [getFallbackLocalTracker()];

    renderCommunityTrackersList();
    updatePreferredTrackerBanner();

    if (!silent) {
      logAdmin(`✔ Directorio actualizado: ${cachedCommunityTrackers.length} tracker(s) activos.`);
    }
    return cachedCommunityTrackers;
  } catch (err) {
    const msg = err.name === "AbortError"
      ? `Tiempo de espera agotado (${timeoutMs / 1000}s)`
      : err.message;
    if (!silent) logAdmin(`Aviso cargando trackers comunitarios: ${msg}`);
    if (!cachedCommunityTrackers.length) {
      cachedCommunityTrackers = [getFallbackLocalTracker()];
    }
    renderCommunityTrackersList();
    updatePreferredTrackerBanner();
    return cachedCommunityTrackers;
  } finally {
    clearTimeout(timer);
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
      const repScore = Number(trk.reputacion) || 0;
      const repClass =
        repScore >= 80 ? "rep-high" : repScore >= 50 ? "rep-mid" : "rep-low";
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
              ★ ${repScore}% REP
            </span>
          </div>

          <div class="tracker-endpoint-box">
            <div><small>WEBSOCKET SWARM:</small> <code>${escapeHtml(trk.trackerWsUrl)}</code></div>
            ${trk.seederHttpUrl ? `<div><small>SEEDER API:</small> <code>${escapeHtml(trk.seederHttpUrl)}</code></div>` : ""}
          </div>

          <div class="tracker-specs-grid">
            <div class="spec-cell">
              <small>TARIFA (16 KB)</small>
              <strong>${Number(trk.tarifaChkChunk) || 1} CHK</strong>
              <span>${escapeHtml(String(trk.tarifaXnoChunk))} Ӿ</span>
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

  if (!isValidWsUrl(target.trackerWsUrl)) {
    logAdmin(`ERROR: El tracker "${target.nombre}" tiene una URL WebSocket inválida.`);
    return;
  }

  const current = getRuntimeSettings();
  const nextTracker = target.trackerWsUrl;
  const nextSeederApi = isValidHttpUrl(target.seederHttpUrl)
    ? target.seederHttpUrl
    : current.dedicatedSeederApi;
  const nextRate = Number(target.tarifaXnoChunk) > 0
    ? Number(target.tarifaXnoChunk)
    : current.pricePerChunkXno;

  // Actualizar inputs visibles en la pestaña de Configuración
  if ($("dedicatedTrackerInput")) $("dedicatedTrackerInput").value = nextTracker;
  if ($("dedicatedSeederApiInput")) $("dedicatedSeederApiInput").value = nextSeederApi;
  if ($("pricePerChunkInput")) $("pricePerChunkInput").value = nextRate;

  // Delegar persistencia saneada (sin secretos de sesión) y sincronización RAM a settings-store
  const saved = saveNetworkSettingsFromForm();
  if (!saved) {
    const sanitized = {
      ...current,
      dedicatedTracker: nextTracker,
      dedicatedSeederApi: nextSeederApi,
      pricePerChunkXno: nextRate,
      nanoToApiKey: "",
      nanoRpcApiKey: "",
      adminApiSecret: ""
    };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
  }

  updatePreferredTrackerBanner();
  renderCommunityTrackersList();

  logAdmin(
    `✔ Nodo preferido vinculado: "${target.nombre}" (${nextTracker}) | Tarifa activa: ${target.tarifaChkChunk} CHK (${nextRate} XNO)/chunk.`
  );
}

export async function handlePublishNewTrackerSubmit(e) {
  e.preventDefault();
  const btn = $("submitNewTrackerBtn");
  const settings = getRuntimeSettings();
  const endpoint = $("sheetsEndpointInput")?.value.trim() || settings.sheetsEndpoint;

  if (!endpoint || !isValidHttpUrl(endpoint)) {
    alert("Configura primero un Endpoint (/exec) válido de Apps Script en la pestaña [3. CONFIGURACIÓN].");
    return;
  }

  const nombre = String($("newTrkNameInput")?.value || "").trim();
  const trackerWsUrl = String($("newTrkWsInput")?.value || "").trim();
  const seederHttpUrl = String($("newTrkHttpInput")?.value || "").trim();
  const rawRate = Number($("newTrkRateXnoInput")?.value);
  const pgpFingerprint = String($("newTrkPgpInput")?.value || "")
    .replace(/\s+/g, "")
    .toUpperCase();
  const nanoAddress = normalizeNanoAddress($("newTrkNanoInput")?.value || "");

  if (!nombre) {
    alert("Ingresa el nombre identificador del nodo/tracker.");
    $("newTrkNameInput")?.focus();
    return;
  }

  if (!isValidWsUrl(trackerWsUrl)) {
    alert("La URL WebSocket del tracker debe comenzar con ws:// o wss://.");
    $("newTrkWsInput")?.focus();
    return;
  }

  if (seederHttpUrl && !isValidHttpUrl(seederHttpUrl)) {
    alert("La URL HTTP de la API del Seeder debe comenzar con http:// o https://.");
    $("newTrkHttpInput")?.focus();
    return;
  }

  const tarifaXnoChunk = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : XNO_PER_CHK;

  if (pgpFingerprint && !PGP_FINGERPRINT_40_REGEX.test(pgpFingerprint)) {
    alert("La huella PGP debe tener exactamente 40 caracteres hexadecimales (SHA-1 V4).");
    $("newTrkPgpInput")?.focus();
    return;
  }

  if (!isValidNanoAddress(nanoAddress)) {
    alert("La dirección Nano del operador del tracker no tiene un formato válido (nano_1... o nano_3...).");
    $("newTrkNanoInput")?.focus();
    return;
  }

  if (btn) btn.disabled = true;

  const controller = new AbortController();
  const timeoutMs = Number(ADMIN_CONFIG.sheetsApi?.timeoutMs) || DEFAULT_FETCH_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    logAdmin(`Publicando tracker "${nombre}" en Google Sheets...`);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "registerCommunityTracker",
        adminSecret: settings.adminApiSecret || "",
        nombre,
        trackerWsUrl,
        seederHttpUrl,
        tarifaXnoChunk,
        tarifaChkChunk: Math.max(1, xnoToChk(tarifaXnoChunk)),
        pgpFingerprint,
        nanoAddress
      }),
      signal: controller.signal
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `No se pudo registrar el tracker (HTTP ${res.status}).`);
    }

    const createdId = data?.tracker?.id || "OK";
    $("publishTrackerForm")?.reset();
    if ($("publishTrackerCard")) $("publishTrackerCard").hidden = true;
    logAdmin(`✔ Tracker "${nombre}" publicado en la red comunitaria (${createdId}).`);

    await loadCommunityTrackersFromSheets({ silent: true });
  } catch (err) {
    const msg = err.name === "AbortError"
      ? `Tiempo de espera agotado (${timeoutMs / 1000}s) conectando con Apps Script.`
      : err.message;
    logAdmin(`ERROR publicando tracker: ${msg}`);
    alert(msg);
  } finally {
    clearTimeout(timer);
    if (btn) btn.disabled = false;
  }
}

export function bindTrackersTabEvents() {
  const refreshBtn = $("refreshTrackersBtn");
  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = "1";
    refreshBtn.addEventListener("click", () => loadCommunityTrackersFromSheets());
  }

  const searchInput = $("searchTrackerInput");
  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = "1";
    searchInput.addEventListener("input", () => renderCommunityTrackersList());
  }

  const toggleBtn = $("togglePublishTrackerFormBtn");
  if (toggleBtn && !toggleBtn.dataset.bound) {
    toggleBtn.dataset.bound = "1";
    toggleBtn.addEventListener("click", () => {
      const card = $("publishTrackerCard");
      if (card) card.hidden = !card.hidden;
    });
  }

  const closeBtn = $("closePublishTrackerFormBtn");
  if (closeBtn && !closeBtn.dataset.bound) {
    closeBtn.dataset.bound = "1";
    closeBtn.addEventListener("click", () => {
      const card = $("publishTrackerCard");
      if (card) card.hidden = true;
    });
  }

  const publishForm = $("publishTrackerForm");
  if (publishForm && !publishForm.dataset.bound) {
    publishForm.dataset.bound = "1";
    publishForm.addEventListener("submit", handlePublishNewTrackerSubmit);
  }

  const listEl = $("communityTrackersList");
  if (listEl && !listEl.dataset.bound) {
    listEl.dataset.bound = "1";
    listEl.addEventListener("click", e => {
      const bindBtn = e.target.closest("[data-bind-tracker]");
      if (!bindBtn) return;
      bindPreferredTrackerById(bindBtn.dataset.bindTracker);
    });
  }
}