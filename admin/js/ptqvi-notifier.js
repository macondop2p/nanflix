/* ========================================================================
   NANFLIX ADMIN — PAGO DE REPLICACIÓN Y NOTIFICACIÓN DIRECTA A PTQVI
   ubicacion: nanflix-admin/js/ptqvi-notifier.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import { getRuntimeSettings } from "./settings-store.js";
import { logAdmin, isValidNanoAddress } from "./utils.js";

const SESSION_SEED_KEY = "nanflix_admin_nano_seed";
const SESSION_KEYTYPE_KEY = "nanflix_admin_nano_keytype";
const LOCAL_ADDR_KEY = "nanflix_admin_nano_addr";
const LOG_TAG = "[NANFLIX ADMIN // PTQVI-PAY]";

function logPtqvi(level, message, { ui = false, meta = null } = {}) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
  if (ui) {
    logAdmin(message);
  }
}

function getPtqviApiBase() {
  const settings = getRuntimeSettings();
  const raw = String(
    settings.dedicatedSeederApi ||
    ADMIN_CONFIG.dedicatedNode?.seederHttpUrl ||
    "http://127.0.0.1:9000/api"
  ).trim();
  return raw.replace(/\/+$/, "");
}

function getPreferredLocalTracker() {
  const settings = getRuntimeSettings();
  return String(
    settings.dedicatedTracker ||
    ADMIN_CONFIG.dedicatedNode?.trackerWsUrl ||
    "ws://127.0.0.1:8000"
  ).trim();
}

/**
 * Asegura que el magnetURI incluya el tracker WebSocket del nodo dedicado PTQVI.
 */
function injectLocalTracker(magnetURI, trackerUrl = getPreferredLocalTracker()) {
  const clean = String(magnetURI || "").trim();
  if (!clean) return "";
  if (!trackerUrl) return clean;

  const encodedTracker = encodeURIComponent(trackerUrl);
  if (clean.includes(encodedTracker) || clean.includes(trackerUrl)) {
    return clean;
  }
  return `${clean}&tr=${encodedTracker}`;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Respuesta no JSON desde PTQVI (HTTP ${res.status}): ${text.slice(0, 120)}`);
    }
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `Error HTTP ${res.status} en PTQVI`);
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Tiempo de espera agotado (${timeoutMs / 1000}s) conectando con PTQVI.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta la dirección Nano y estado activo del nodo PTQVI antes de liquidar.
 */
export async function fetchPtqviNodeInfo(apiBaseUrl = getPtqviApiBase()) {
  return fetchJsonWithTimeout(`${apiBaseUrl}/status`, { cache: "no-store" }, 8000);
}

/**
 * Ejecuta el pago on-chain en Nano (XNO) hacia la wallet del nodo PTQVI
 * y ordena el inicio de descarga/replicación directa por WebRTC.
 */
export async function payAndNotifyPtqviReplication({
  reel,
  adminNanoSeed = "",
  adminNanoAddress = "",
  replicationFeeXno = 0.0001,
  adminSecret = "",
  requireOnChainPayment = true
} = {}) {
  if (!reel?.magnetURI) {
    throw new Error("La bobina no tiene un magnetURI válido para transferir a PTQVI.");
  }

  const apiBase = getPtqviApiBase();
  logPtqvi("debug", `Consultando estado y wallet receptora en ${apiBase}/status...`);

  const nodeStatus = await fetchPtqviNodeInfo(apiBase);
  const ptqviWallet = String(
    nodeStatus?.nano?.walletAddress || nodeStatus?.nodeWalletAddress || ""
  )
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");

  const feeAmount = Number(replicationFeeXno);
  const effectiveFee = Number.isFinite(feeAmount) && feeAmount >= 0 ? feeAmount : 0.0001;

  if (requireOnChainPayment && effectiveFee > 0 && !isValidNanoAddress(ptqviWallet)) {
    throw new Error(
      "El nodo PTQVI no tiene una billetera nano_ válida configurada. Configúrala en ptqvi/config/default.json antes de replicar."
    );
  }

  // Resolver credenciales operativas desde parámetros explícitos o sesión activa de cabina
  const activeSeed = String(adminNanoSeed || sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
  const activeKeyType = String(sessionStorage.getItem(SESSION_KEYTYPE_KEY) || "seed");
  const activeSender = String(
    adminNanoAddress ||
    localStorage.getItem(LOCAL_ADDR_KEY) ||
    getRuntimeSettings().theaterWallet ||
    ""
  )
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");

  let txHash = "";

  // 1. Ejecutar bloque SEND on-chain hacia la wallet de PTQVI
  if (effectiveFee > 0 && isValidNanoAddress(ptqviWallet)) {
    if (!activeSeed || !isValidNanoAddress(activeSender)) {
      throw new Error(
        "Desbloquea primero la billetera operativa Nano del Admin en [3. CONFIGURACIÓN] para liquidar el almacenamiento en PTQVI."
      );
    }

    logPtqvi(
      "info",
      `Liquidando ${effectiveFee} XNO desde ${activeSender.slice(0, 12)}... hacia PTQVI (${ptqviWallet.slice(0, 12)}...)...`,
      { ui: true }
    );

    if (typeof window.NanflixAdminWallet?.sendNanoPayment === "function") {
      txHash = await window.NanflixAdminWallet.sendNanoPayment({
        seed: activeSeed,
        fromAddress: activeSender,
        toAddress: ptqviWallet,
        amountXno: effectiveFee,
        keyType: activeKeyType
      });
    } else if (typeof window.sendNanoBlock === "function") {
      txHash = await window.sendNanoBlock(activeSeed, activeSender, ptqviWallet, effectiveFee);
    } else {
      throw new Error("Módulo admin-wallet.js no cargado en nanflix-admin.");
    }

    if (!txHash) {
      throw new Error("La red Nano no devolvió un txHash confirmado para el pago a PTQVI.");
    }

    logPtqvi("info", `✔ Pago on-chain confirmado (TX: ${txHash.slice(0, 14)}...).`, {
      ui: true,
      meta: { txHash, from: activeSender, to: ptqviWallet, amountXno: effectiveFee }
    });
  }

  // 2. Preparar Magnet con tracker local del nodo dedicado para enlace WebRTC inmediato
  const directMagnetURI = injectLocalTracker(reel.magnetURI);
  const resolvedSecret = String(
    adminSecret || document.getElementById("adminApiSecretInput")?.value || ""
  ).trim();

  // 3. Notificar a PTQVI con el comprobante txHash para que inicie la descarga
  logPtqvi("info", `Enviando orden de replicación "${reel.title || "Bobina"}" a ${apiBase}/torrents/replicate...`);

  const payload = await fetchJsonWithTimeout(
    `${apiBase}/torrents/replicate`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(resolvedSecret ? { "X-Admin-Secret": resolvedSecret } : {})
      },
      body: JSON.stringify({
        magnetURI: directMagnetURI,
        title: reel.title || "Bobina Sin Título",
        role: "REEL",
        creatorWallet: reel.creatorWallet || "",
        pricePerChunkXno: Number(reel.pricePerChunkXno) || 0.0000000001,
        exactTotalXno: Number(reel.exactTotalXno) || 0,
        payment: {
          txHash,
          payerWallet: activeSender,
          recipientWallet: ptqviWallet,
          amountXno: effectiveFee
        }
      })
    },
    15000
  );

  logPtqvi(
    "info",
    `✔ PTQVI aceptó la orden (${payload.status || "DOWNLOADING"} | infoHash: ${String(payload.infoHash || "").slice(0, 12)}...).`,
    { ui: true, meta: payload }
  );

  return {
    ok: true,
    txHash,
    ptqviWallet,
    infoHash: payload.infoHash,
    status: payload.status || "DOWNLOADING"
  };
}