/* ========================================================================
   NANFLIX // 35MM — ESTADO DE CONFIGURACIÓN DINÁMICA Y CREDENCIALES
   ubicacion: nanflix-admin/js/settings-store.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import { $, XNO_PER_CHK, logAdmin, xnoToChk, isValidNanoAddress } from "./utils.js";

const SETTINGS_STORAGE_KEY = "nanflix_admin_network_settings_v1";
const SESSION_SECRETS_KEY = "nanflix_admin_session_secrets_v1";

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

let runtimeSettings = loadRuntimeSettings();

export function getRuntimeSettings() {
  return runtimeSettings;
}

export function setRuntimePricePerChunk(rate) {
  runtimeSettings.pricePerChunkXno = rate;
}

export function getEffectiveTrackers() {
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

export function updateTopbarHealthPills() {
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

export function hydrateSettingsForm() {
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

export function persistSessionSecretsIfEnabled() {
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

export function clearSessionSecrets() {
  sessionStorage.removeItem(SESSION_SECRETS_KEY);
  if ($("adminPrivateKeyInput")) $("adminPrivateKeyInput").value = "";
  if ($("adminPassphraseInput")) $("adminPassphraseInput").value = "";
  if ($("adminApiSecretInput")) $("adminApiSecretInput").value = "";
  updateTopbarHealthPills();
  logAdmin("Credenciales PGP y secreto API eliminados de la memoria RAM.");
}

export function saveNetworkSettingsFromForm() {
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

export async function testSheetsConnection() {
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