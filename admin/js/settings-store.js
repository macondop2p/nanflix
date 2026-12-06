/* ========================================================================
   NANFLIX // 35MM — ESTADO DE CONFIGURACIÓN DINÁMICA Y CREDENCIALES
   ubicacion: nanflix/admin/js/settings-store.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import { $, XNO_PER_CHK, logAdmin, xnoToChk, isValidNanoAddress } from "./utils.js";

const SETTINGS_STORAGE_KEY = "nanflix_admin_network_settings_v1";
const SESSION_SECRETS_KEY = "nanflix_admin_session_secrets_v1";
const NANO_ADDR_STORAGE_KEY = "nanflix_admin_nano_addr";
const NANO_ADDR_SESSION_KEY = "nanflix_admin_nano_addr";
const NANO_SEED_SESSION_KEY = "nanflix_admin_nano_seed";
const NANO_KEYTYPE_SESSION_KEY = "nanflix_admin_nano_keytype";
const NANO_INDEX_SESSION_KEY = "nanflix_admin_nano_index";
const DEFAULT_CORS_RPC_URL = "https://rpc.nano.to";
const LOG_TAG = "[NANFLIX ADMIN // SETTINGS]";

const DEFAULT_FALLBACK_RPC_URLS = Object.freeze([
  "https://rainstorm.city/api",
  "https://nodes.nanolify.com/0",
  "https://nano.app/api/rpc"
]);

const DEFAULT_FALLBACK_TRACKERS = Object.freeze([
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.btorrent.xyz",
  "wss://tracker.webtorrent.dev",
  "wss://tracker.files.fm:7073/announce"
]);

function logSettings(level, message, meta = null) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
}

function normalizeWalletAddress(addr) {
  return String(addr || "")
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");
}

function isValidHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidWsUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    return parsed.protocol === "ws:" || parsed.protocol === "wss:";
  } catch {
    return false;
  }
}

function getSessionSecretField(field) {
  try {
    const raw = sessionStorage.getItem(SESSION_SECRETS_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    return String(parsed?.[field] || "");
  } catch {
    return "";
  }
}

function getDefaultRuntimeSettings() {
  const configuredRpc = String(ADMIN_CONFIG.dedicatedNode?.nanoRpcUrl || "").trim();
  const defaultRpc =
    configuredRpc && !configuredRpc.includes("127.0.0.1:7076") && isValidHttpUrl(configuredRpc)
      ? configuredRpc
      : DEFAULT_CORS_RPC_URL;

  const fallbackRpcs = Array.isArray(ADMIN_CONFIG.nano?.fallbackRpcUrls) && ADMIN_CONFIG.nano.fallbackRpcUrls.length > 0
    ? [...ADMIN_CONFIG.nano.fallbackRpcUrls]
    : [...DEFAULT_FALLBACK_RPC_URLS];

  const rawStoredAddr =
    sessionStorage.getItem(NANO_ADDR_SESSION_KEY) ||
    localStorage.getItem(NANO_ADDR_STORAGE_KEY) ||
    ADMIN_CONFIG.theaterWallet ||
    "";
  const normalizedAddr = normalizeWalletAddress(rawStoredAddr);

  return {
    theaterWallet: isValidNanoAddress(normalizedAddr) ? normalizedAddr : "",
    pricePerChunkXno: Number(ADMIN_CONFIG.dedicatedNode?.pricePerPieceXno) || XNO_PER_CHK,
    nanoRpcPreset: defaultRpc,
    nanoRpcUrl: defaultRpc,
    nanoFallbackRpcUrls: fallbackRpcs,
    nanoToApiKey: getSessionSecretField("nanoToApiKey"),
    dedicatedTracker: ADMIN_CONFIG.dedicatedNode?.trackerWsUrl || "ws://localhost:8000",
    dedicatedSeederApi: ADMIN_CONFIG.dedicatedNode?.seederHttpUrl || "http://127.0.0.1:9000/api",
    sheetsEndpoint: ADMIN_CONFIG.sheetsApi?.endpoint || "",
    adminFingerprint: String(ADMIN_CONFIG.adminPgp?.fingerprint || "")
      .replace(/\s+/g, "")
      .toUpperCase()
  };
}

function loadRuntimeSettings() {
  const defaults = getDefaultRuntimeSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);

    // Purgar cualquier API Key heredada que hubiera quedado persistida en localStorage
    if (parsed && typeof parsed === "object" && parsed.nanoToApiKey) {
      const sanitizedStorage = { ...parsed, nanoToApiKey: "" };
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizedStorage));
    }

    const parsedWallet = normalizeWalletAddress(parsed?.theaterWallet);
    const resolvedWallet = isValidNanoAddress(parsedWallet)
      ? parsedWallet
      : defaults.theaterWallet;

    return {
      ...defaults,
      ...parsed,
      theaterWallet: resolvedWallet,
      nanoToApiKey: getSessionSecretField("nanoToApiKey")
    };
  } catch (err) {
    logSettings("warn", "No se pudo leer configuración guardada; usando valores por defecto.", err);
    return defaults;
  }
}

let runtimeSettings = loadRuntimeSettings();

/* ------------------------------------------------------------------------
   1. ACCESORES DE ESTADO DE RED Y TRACKERS
   ------------------------------------------------------------------------ */

export function getRuntimeSettings() {
  const domWallet = normalizeWalletAddress($("theaterWalletInput")?.value);
  const sessionWallet = normalizeWalletAddress(sessionStorage.getItem(NANO_ADDR_SESSION_KEY));
  const theaterWallet =
    (isValidNanoAddress(domWallet) ? domWallet : "") ||
    (isValidNanoAddress(sessionWallet) ? sessionWallet : "") ||
    runtimeSettings.theaterWallet ||
    "";

  const domRate = Number($("pricePerChunkInput")?.value);
  const pricePerChunkXno =
    Number.isFinite(domRate) && domRate > 0
      ? domRate
      : Number(runtimeSettings.pricePerChunkXno) || XNO_PER_CHK;

  const nanoToApiKey =
    $("nanoToApiKeyInput")?.value.trim() ||
    getSessionSecretField("nanoToApiKey") ||
    runtimeSettings.nanoToApiKey ||
    "";

  const adminApiSecret =
    $("adminApiSecretInput")?.value.trim() ||
    getSessionSecretField("apiSecret") ||
    "";

  const domRpcUrl = $("nanoRpcUrlInput")?.value.trim();
  const nanoRpcUrl =
    domRpcUrl && isValidHttpUrl(domRpcUrl)
      ? domRpcUrl
      : runtimeSettings.nanoRpcUrl || DEFAULT_CORS_RPC_URL;

  const domTracker = $("dedicatedTrackerInput")?.value.trim();
  const dedicatedTracker =
    domTracker && isValidWsUrl(domTracker)
      ? domTracker
      : runtimeSettings.dedicatedTracker || "ws://localhost:8000";

  const domSeederApi = $("dedicatedSeederApiInput")?.value.trim();
  const dedicatedSeederApi =
    domSeederApi && isValidHttpUrl(domSeederApi)
      ? domSeederApi
      : runtimeSettings.dedicatedSeederApi || "http://127.0.0.1:9000/api";

  const sheetsEndpoint =
    $("sheetsEndpointInput")?.value.trim() ||
    runtimeSettings.sheetsEndpoint ||
    "";

  return {
    ...runtimeSettings,
    theaterWallet,
    pricePerChunkXno,
    nanoRpcUrl,
    nanoToApiKey,
    nanoRpcApiKey: nanoToApiKey,
    nanoFallbackRpcUrls:
      Array.isArray(runtimeSettings.nanoFallbackRpcUrls) && runtimeSettings.nanoFallbackRpcUrls.length > 0
        ? [...runtimeSettings.nanoFallbackRpcUrls]
        : [...DEFAULT_FALLBACK_RPC_URLS],
    dedicatedTracker,
    dedicatedSeederApi,
    sheetsEndpoint,
    adminApiSecret,
    adminFingerprint: String(
      runtimeSettings.adminFingerprint || ADMIN_CONFIG.adminPgp?.fingerprint || ""
    )
      .replace(/\s+/g, "")
      .toUpperCase()
  };
}

export function setRuntimePricePerChunk(rate) {
  const numeric = Number(rate);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    logSettings("warn", `Tarifa por chunk ignorada por valor inválido: ${rate}`);
    return runtimeSettings.pricePerChunkXno;
  }
  runtimeSettings.pricePerChunkXno = numeric;
  return numeric;
}

export function getEffectiveTrackers() {
  const base = Array.isArray(ADMIN_CONFIG.trackers) && ADMIN_CONFIG.trackers.length
    ? [...ADMIN_CONFIG.trackers]
    : [...DEFAULT_FALLBACK_TRACKERS];

  const liveTracker = $("dedicatedTrackerInput")?.value.trim();
  const primary =
    liveTracker && isValidWsUrl(liveTracker)
      ? liveTracker
      : String(runtimeSettings.dedicatedTracker || "").trim();

  const ordered = primary ? [primary, ...base] : base;

  return [...new Set(ordered.map(u => String(u || "").trim()).filter(isValidWsUrl))];
}

/* ------------------------------------------------------------------------
   2. INDICADORES DE SALUD EN BARRA SUPERIOR
   ------------------------------------------------------------------------ */

export function updateTopbarHealthPills() {
  const pgpPill = $("adminPgpStatus");
  const sheetsPill = $("sheetsStatus");

  const hasPgpKey = Boolean(
    $("adminPrivateKeyInput")?.value.includes("BEGIN PGP PRIVATE KEY BLOCK")
  );
  if (pgpPill) {
    pgpPill.textContent = hasPgpKey
      ? `PGP: LLAVE CARGADA (${ADMIN_CONFIG.adminPgp?.shortId || "ADMIN"})`
      : `PGP: SIN LLAVE (${ADMIN_CONFIG.adminPgp?.shortId || "ADMIN"})`;
    pgpPill.classList.toggle("pill-ok", hasPgpKey);
    pgpPill.classList.toggle("pill-warn", !hasPgpKey);
  }

  const hasSecret = Boolean($("adminApiSecretInput")?.value.trim());
  const endpointVal = $("sheetsEndpointInput")?.value.trim() || "";
  const hasValidEndpoint = Boolean(endpointVal) && isValidHttpUrl(endpointVal);
  if (sheetsPill) {
    sheetsPill.textContent = hasSecret && hasValidEndpoint
      ? "SHEETS API: LISTO"
      : "SHEETS API: SIN SECRETO";
    sheetsPill.classList.toggle("pill-ok", hasSecret && hasValidEndpoint);
    sheetsPill.classList.toggle("pill-warn", !(hasSecret && hasValidEndpoint));
  }
}

/* ------------------------------------------------------------------------
   3. HIDRATACIÓN Y PERSISTENCIA DE FORMULARIO Y SECRETOS DE SESIÓN
   ------------------------------------------------------------------------ */

export function hydrateSettingsForm() {
  const setVal = (id, val) => {
    const el = $(id);
    if (el) el.value = val ?? "";
  };

  setVal("theaterWalletInput", runtimeSettings.theaterWallet);
  setVal("pricePerChunkInput", runtimeSettings.pricePerChunkXno);
  setVal("nanoRpcUrlInput", runtimeSettings.nanoRpcUrl);
  setVal("nanoToApiKeyInput", runtimeSettings.nanoToApiKey);
  setVal("dedicatedTrackerInput", runtimeSettings.dedicatedTracker);
  setVal("dedicatedSeederApiInput", runtimeSettings.dedicatedSeederApi);
  setVal("sheetsEndpointInput", runtimeSettings.sheetsEndpoint);

  const presetEl = $("nanoRpcPresetSelect");
  if (presetEl) {
    const candidate = runtimeSettings.nanoRpcPreset || runtimeSettings.nanoRpcUrl;
    const matchesOption = [...presetEl.options].some(opt => opt.value === candidate);
    presetEl.value = matchesOption ? candidate : "custom";
  }

  try {
    const rawSecrets = sessionStorage.getItem(SESSION_SECRETS_KEY);
    if (rawSecrets) {
      const secrets = JSON.parse(rawSecrets);
      if (secrets.privateKey) setVal("adminPrivateKeyInput", secrets.privateKey);
      if (secrets.passphrase) setVal("adminPassphraseInput", secrets.passphrase);
      if (secrets.apiSecret) setVal("adminApiSecretInput", secrets.apiSecret);
      if (secrets.nanoToApiKey) setVal("nanoToApiKeyInput", secrets.nanoToApiKey);
    }
  } catch (err) {
    logSettings("warn", "No se pudieron restaurar secretos de sessionStorage.", err);
  }

  updateTopbarHealthPills();
  logSettings("debug", "Formulario de configuración hidratado.", {
    rpcUrl: runtimeSettings.nanoRpcUrl,
    hasNanoToKey: Boolean(runtimeSettings.nanoToApiKey),
    hasWallet: Boolean(runtimeSettings.theaterWallet)
  });
}

export function persistSessionSecretsIfEnabled() {
  const rememberEl = $("rememberInSessionCheck");
  const remember = rememberEl ? rememberEl.checked : true;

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
        apiSecret: $("adminApiSecretInput")?.value || "",
        nanoToApiKey: $("nanoToApiKeyInput")?.value.trim() || ""
      })
    );
  } catch (err) {
    logSettings("warn", "No se pudieron guardar secretos en sessionStorage.", err);
  }
}

export function clearSessionSecrets() {
  sessionStorage.removeItem(SESSION_SECRETS_KEY);
  sessionStorage.removeItem(NANO_SEED_SESSION_KEY);
  sessionStorage.removeItem(NANO_KEYTYPE_SESSION_KEY);
  sessionStorage.removeItem(NANO_INDEX_SESSION_KEY);
  sessionStorage.removeItem(NANO_ADDR_SESSION_KEY);

  runtimeSettings.nanoToApiKey = "";

  [
    "adminPrivateKeyInput",
    "adminPassphraseInput",
    "adminApiSecretInput",
    "nanoToApiKeyInput",
    "adminNanoSecretInput"
  ].forEach(id => {
    if ($(id)) $(id).value = "";
  });

  if ($("adminActiveWalletPill")) {
    $("adminActiveWalletPill").textContent = "Wallet: Sin desbloquear";
    $("adminActiveWalletPill").classList.remove("pill-ok");
  }
  if ($("adminNanoBalanceDisplay")) {
    $("adminNanoBalanceDisplay").textContent = "Balance: —";
  }

  // Notifica a admin-wallet.js para purgar también la clave privada en RAM
  window.dispatchEvent(new CustomEvent("nanflix:secrets-cleared"));

  updateTopbarHealthPills();
  logSettings("warn", "Credenciales PGP, secreto API, API Key nano.to y semilla Nano eliminados de RAM.");
  logAdmin("Credenciales PGP, secretos API y claves de sesión eliminados de la memoria RAM.");
}

export function saveNetworkSettingsFromForm() {
  const rawWallet = $("theaterWalletInput")?.value.trim() || "";
  const normalizedWallet = rawWallet ? normalizeWalletAddress(rawWallet) : "";

  if (normalizedWallet && !isValidNanoAddress(normalizedWallet)) {
    logSettings("warn", `Dirección Nano rechazada al guardar: ${rawWallet}`);
    alert("La dirección Nano del Admin no tiene un formato válido (nano_1... o nano_3...).");
    return false;
  }

  const nanoRpcUrl = $("nanoRpcUrlInput")?.value.trim() || DEFAULT_CORS_RPC_URL;
  if (!isValidHttpUrl(nanoRpcUrl)) {
    alert("La URL del nodo RPC Nano debe comenzar con http:// o https://.");
    $("nanoRpcUrlInput")?.focus();
    return false;
  }

  const dedicatedTracker = $("dedicatedTrackerInput")?.value.trim() || "ws://localhost:8000";
  if (!isValidWsUrl(dedicatedTracker)) {
    alert("La URL del Tracker WebSocket dedicado debe comenzar con ws:// o wss://.");
    $("dedicatedTrackerInput")?.focus();
    return false;
  }

  const dedicatedSeederApi = $("dedicatedSeederApiInput")?.value.trim() || "http://127.0.0.1:9000/api";
  if (!isValidHttpUrl(dedicatedSeederApi)) {
    alert("La URL de la API HTTP de PTQVI debe comenzar con http:// o https://.");
    $("dedicatedSeederApiInput")?.focus();
    return false;
  }

  const sheetsEndpoint = $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint;
  if (sheetsEndpoint && !isValidHttpUrl(sheetsEndpoint)) {
    alert("El Endpoint (/exec) de Google Apps Script debe comenzar con https://.");
    $("sheetsEndpointInput")?.focus();
    return false;
  }

  const parsedRate = Number($("pricePerChunkInput")?.value);
  const pricePerChunkXno = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : XNO_PER_CHK;
  const nanoRpcPreset = $("nanoRpcPresetSelect")?.value || nanoRpcUrl;
  const nanoToApiKey = $("nanoToApiKeyInput")?.value.trim() || "";

  if ($("theaterWalletInput") && normalizedWallet) {
    $("theaterWalletInput").value = normalizedWallet;
  }

  runtimeSettings = {
    ...runtimeSettings,
    theaterWallet: normalizedWallet,
    pricePerChunkXno,
    nanoRpcPreset,
    nanoRpcUrl,
    nanoToApiKey,
    dedicatedTracker,
    dedicatedSeederApi,
    sheetsEndpoint
  };

  try {
    // Guardar parámetros no sensibles en localStorage (excluyendo nanoToApiKey)
    const persistable = { ...runtimeSettings, nanoToApiKey: "" };
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(persistable));

    if (normalizedWallet) {
      localStorage.setItem(NANO_ADDR_STORAGE_KEY, normalizedWallet);
    } else {
      localStorage.removeItem(NANO_ADDR_STORAGE_KEY);
    }
  } catch (err) {
    logSettings("error", "Error guardando parámetros en localStorage.", err);
  }

  persistSessionSecretsIfEnabled();
  updateTopbarHealthPills();

  const chkPerChunk = xnoToChk(runtimeSettings.pricePerChunkXno);
  logSettings("info", "Parámetros de red guardados.", {
    theaterWallet: normalizedWallet || "(vacía)",
    nanoRpcUrl,
    hasNanoToKey: Boolean(nanoToApiKey),
    chkPerChunk
  });
  logAdmin(
    `✔ Parámetros guardados (Tarifa: ${chkPerChunk} CHK = ${runtimeSettings.pricePerChunkXno} XNO/chunk | RPC: ${nanoRpcUrl}).`
  );
  return true;
}

/* ------------------------------------------------------------------------
   4. PRUEBA DE CONECTIVIDAD CON GOOGLE APPS SCRIPT
   ------------------------------------------------------------------------ */

export async function testSheetsConnection() {
  const endpoint = $("sheetsEndpointInput")?.value.trim() || runtimeSettings.sheetsEndpoint;
  if (!endpoint) {
    alert("Ingresa la URL /exec de Google Apps Script.");
    return false;
  }
  if (!isValidHttpUrl(endpoint)) {
    alert("La URL /exec de Google Apps Script no es válida (debe iniciar con https://).");
    return false;
  }
  if (!/^https:\/\/script\.google\.com\//i.test(endpoint)) {
    logSettings("warn", `Endpoint Apps Script con dominio inusual: ${endpoint}`);
  }

  const btn = $("testSheetsConnectionBtn");
  if (btn) btn.disabled = true;

  const controller = new AbortController();
  const timeoutMs = Number(ADMIN_CONFIG.sheetsApi?.timeoutMs) || 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    logSettings("info", `Probando conexión GET getCatalogPointer → ${endpoint}`);
    logAdmin("Probando conexión con Google Apps Script...");

    const url = new URL(endpoint);
    url.searchParams.set("action", "getCatalogPointer");

    const res = await fetch(url.toString(), {
      cache: "no-store",
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (data && data.ok === false) {
      throw new Error(data.error || "Apps Script devolvió ok: false");
    }

    const version = data?.pointer?.version || data?.version || "sin versión publicada";
    logSettings("info", `Conexión Apps Script verificada (versión: ${version}).`, data);
    logAdmin(`✔ Conexión Apps Script OK (Puntero actual: ${version}).`);
    alert(`Conexión exitosa con Google Apps Script (${version}).`);
    return true;
  } catch (err) {
    clearTimeout(timer);
    const msg = err.name === "AbortError"
      ? `Tiempo de espera agotado (${timeoutMs / 1000}s)`
      : err.message;
    logSettings("error", `Fallo probando Apps Script: ${msg}`, err);
    logAdmin(`ERROR probando Sheets: ${msg}`);
    alert(`No se pudo conectar con Apps Script: ${msg}`);
    return false;
  } finally {
    if (btn) btn.disabled = false;
  }
}