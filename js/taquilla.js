/* ========================================================================
   NANFLIX // 35MM — TAQUILLA NANO (XNO / CHK) ON-CHAIN, LIBRO MAYOR Y CABINA P2P
   ubicacion: js/taquilla.js
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, NANO_CONFIG, CHK_CONFIG } from "./constants.js";
import { state, saveSessionToStorage, applyOnChainAccountState } from "./state.js";
import {
  $,
  formatXno,
  formatChk,
  formatChkWithXno,
  xnoToChk,
  rawToXno,
  normalizeNanoAddress,
  isValidNanoAddress,
  copyToClipboard,
  renderChkIconSvg
} from "./utils.js";
import { apiSyncGamification } from "./sheets-api.js";
import { setBoothSeedingState } from "../webtorrent/torrent-control.js";

const MIN_OPERABLE_XNO = NANO_CONFIG?.minChainTxXno || 0.0000000001; // 1 CHK (10^-10 XNO)
const MIN_RECEIVABLE_RAW = NANO_CONFIG?.minReceivableRaw || "100000000000000000000"; // 1 CHK en raw
const RPC_STORAGE_KEY = NANO_CONFIG?.rpcStorageKey || "nanflix_35mm_custom_rpc_v1";
const LOGICAL_RPC_ERROR_REGEX =
  /bad account|invalid block|insufficient balance|unreceivable|old block|fork/i;
const HEX_64_REGEX = /^[0-9A-F]{64}$/;
const WIRE_CHUNK_BYTES_BOOTH = 16384; // 16 KB = 1 CHK
const RATE_LIMIT_COOLDOWN_MS = 60000;

let boothMonitorId = null;
let boothTicksSinceSync = 0;
let eventsBound = false;
let rpcSyncInFlight = false;
let lastRecordedFrontier = "";
let lastSyncedSheetsBalance = null;
let lastSyncedSheetsAddress = "";
let copyNoticeTimerId = null;
const recordedBoothTxHashes = new Set();
const rateLimitedEndpoints = new Map();

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function roundXno(value, decimals = 10) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function normalizeEndpointUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function isLocalEndpoint(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(String(url || ""));
}

/* ------------------------------------------------------------------------
   1. GESTIÓN DE API RPC PERSONALIZADA (rpc.nano.to + NODOS PROPIOS)
   ------------------------------------------------------------------------ */

export function getCustomRpcConfig() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RPC_STORAGE_KEY) || "{}");
    return {
      primaryUrl: normalizeEndpointUrl(parsed.primaryUrl),
      apiKey: String(parsed.apiKey || "").trim()
    };
  } catch {
    return { primaryUrl: "", apiKey: "" };
  }
}

export function saveCustomRpcConfig({ primaryUrl = "", apiKey = "" } = {}) {
  const cleanUrl = normalizeEndpointUrl(primaryUrl);
  const cleanKey = String(apiKey || "").trim();

  if (cleanUrl && !/^https?:\/\/.+/i.test(cleanUrl)) {
    throw new Error("La URL del nodo RPC debe comenzar con https:// o http://");
  }

  localStorage.setItem(
    RPC_STORAGE_KEY,
    JSON.stringify({ primaryUrl: cleanUrl, apiKey: cleanKey })
  );

  rateLimitedEndpoints.clear();

  console.info(
    `[NANFLIX RPC] Configuración guardada | Primario: ${cleanUrl || "Por defecto"} | API Key: ${cleanKey ? "ACTIVA" : "NO"}`
  );
  return getCustomRpcConfig();
}

function getOrderedRpcEndpoints() {
  const custom = getCustomRpcConfig();
  const list = [];

  if (custom.primaryUrl) {
    list.push(custom.primaryUrl);
  }
  if (Array.isArray(NANO_CONFIG?.rpcEndpoints)) {
    for (const url of NANO_CONFIG.rpcEndpoints) {
      const normalized = normalizeEndpointUrl(url);
      if (/mynano\.ninja/i.test(normalized) && normalized !== custom.primaryUrl) continue;
      list.push(normalized);
    }
  }
  if (DEDICATED_NODE_CONFIG?.nanoRpcPrimary) {
    list.push(normalizeEndpointUrl(DEDICATED_NODE_CONFIG.nanoRpcPrimary));
  }

  return Array.from(new Set(list.filter(Boolean)));
}

export async function callNanoRpc(payload, { overrideEndpoint = "", overrideApiKey = "" } = {}) {
  let lastError = null;
  const custom = getCustomRpcConfig();
  const activeApiKey = String(overrideApiKey || custom.apiKey || "").trim();
  const cleanOverride = normalizeEndpointUrl(overrideEndpoint);
  const allEndpoints = cleanOverride ? [cleanOverride] : getOrderedRpcEndpoints();
  const now = Date.now();

  const available = allEndpoints.filter((ep) => (rateLimitedEndpoints.get(ep) || 0) <= now);
  const endpoints = available.length > 0 ? available : allEndpoints;

  for (const endpoint of endpoints) {
    const isLocal = isLocalEndpoint(endpoint);
    const timeoutMs = isLocal ? 1800 : 7500;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const attachApiKey =
      Boolean(activeApiKey) &&
      !isLocal &&
      (endpoint === custom.primaryUrl || endpoint === cleanOverride || /nano\.to/i.test(endpoint));

    try {
      const headers = { "Content-Type": "application/json" };
      const bodyPayload = { ...payload };

      if (attachApiKey) {
        headers["Authorization"] = `Bearer ${activeApiKey}`;
        bodyPayload.key = activeApiKey;
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(bodyPayload),
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const httpErr = new Error(`HTTP ${response.status} en ${endpoint}`);
        httpErr.statusCode = response.status;
        throw httpErr;
      }

      const data = await response.json();
      if (data.error && data.error !== "Account not found") {
        const rpcErr = new Error(data.error);
        if (LOGICAL_RPC_ERROR_REGEX.test(data.error)) {
          rpcErr.isLogical = true;
        }
        throw rpcErr;
      }

      rateLimitedEndpoints.delete(endpoint);
      return data;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (err?.isLogical) break;

      if (err?.statusCode === 429 || /HTTP 429/i.test(err?.message || "")) {
        const wasActive = (rateLimitedEndpoints.get(endpoint) || 0) <= Date.now();
        rateLimitedEndpoints.set(endpoint, Date.now() + RATE_LIMIT_COOLDOWN_MS);
        if (wasActive && !isLocal) {
          console.warn(
            `[NANFLIX RPC] Rate-limit 429 en ${endpoint}. Enfriando 60s y usando respaldo...`
          );
        }
        continue;
      }

      if (!isLocal) {
        console.warn(
          `[NANFLIX RPC] Nodo ${endpoint} no disponible, probando siguiente...`,
          err.message
        );
      }
    }
  }

  throw lastError || new Error("Ningún nodo RPC de Nano respondió.");
}

export async function testCustomRpcEndpoint(url, apiKey = "") {
  const targetUrl = normalizeEndpointUrl(url) || getOrderedRpcEndpoints()[0];
  const t0 = performance.now();
  const res = await callNanoRpc(
    { action: "version" },
    { overrideEndpoint: targetUrl, overrideApiKey: apiKey }
  );
  const latencyMs = Math.round(performance.now() - t0);
  return {
    ok: true,
    endpoint: targetUrl,
    latencyMs,
    nodeVendor: res.node_vendor || "Nano RPC Node"
  };
}

async function fetchReceivableBlocks(address) {
  try {
    return await callNanoRpc({
      action: "receivable",
      account: address,
      count: "10",
      threshold: MIN_RECEIVABLE_RAW
    });
  } catch (_) {
    return callNanoRpc({
      action: "accounts_pending",
      accounts: [address],
      count: "10",
      threshold: MIN_RECEIVABLE_RAW
    });
  }
}

/**
 * Sincroniza el balance confirmado y bloques pendientes (receivable) desde la red Nano.
 */
export async function syncOnChainNanoBalance({ silent = false } = {}) {
  const address = normalizeNanoAddress(state.identity?.activeNanoAddress);
  if (!address || !isValidNanoAddress(address)) {
    if (!silent) {
      console.warn("[NANFLIX XNO] Sin dirección Nano válida para consultar RPC.");
    }
    return { ok: false, error: "SIN_DIRECCION_VALIDA" };
  }

  if (rpcSyncInFlight) return { ok: false, busy: true };
  rpcSyncInFlight = true;

  try {
    const activeEscrowXno = Number(state.activeSession?.preAuthorizedEscrowXno) || 0;
    const activeSpentXno = Number(state.sessionSpent) || 0;
    const inFlightReservedXno =
      state.activeFilm && !state.sessionSettled
        ? roundXno(Math.max(activeSpentXno, activeEscrowXno), 10)
        : 0;

    const prevEffectiveBalance = roundXno(state.balance, 10);
    const prevFrontier = state.onChainFrontier || lastRecordedFrontier || "";
    let newlyPocketedHashes = [];
    let pocketedSourceHashes = [];

    const activeSeed =
      state.identity?.unlockedSeed || state.identity?.sovereign?.nanoSeed || "";

    if (
      state.identity?.mode === "advanced" &&
      activeSeed &&
      typeof window.NanflixWallet?.receivePending === "function"
    ) {
      try {
        const pocketRes = await window.NanflixWallet.receivePending(activeSeed, address);
        if (Array.isArray(pocketRes?.hashes) && pocketRes.hashes.length > 0) {
          newlyPocketedHashes = pocketRes.hashes.map((h) => String(h).toUpperCase());
          pocketedSourceHashes = Array.isArray(pocketRes?.sourceHashes)
            ? pocketRes.sourceHashes.map((h) => String(h).toUpperCase())
            : [];
          await new Promise((r) => setTimeout(r, 450));
        }
      } catch (pocketErr) {
        console.warn(
          "[NANFLIX XNO] No se pudieron embolsar bloques pendientes automáticamente:",
          pocketErr
        );
      }
    }

    const [infoRes, pendingRes] = await Promise.all([
      callNanoRpc({
        action: "account_info",
        account: address,
        representative: "true"
      }),
      fetchReceivableBlocks(address)
    ]);

    const confirmedOnChainXno =
      infoRes.error === "Account not found"
        ? 0
        : roundXno(rawToXno(infoRes.balance || "0", 10), 10);

    const effectiveBalanceXno = roundXno(
      Math.max(0, confirmedOnChainXno - inFlightReservedXno),
      10
    );

    const rawBlocksMap = pendingRes?.blocks?.[address] || pendingRes?.blocks || {};
    let pendingRawTotal = 0n;
    if (rawBlocksMap && typeof rawBlocksMap === "object" && !Array.isArray(rawBlocksMap)) {
      for (const amountRaw of Object.values(rawBlocksMap)) {
        if (/^\d+$/.test(String(amountRaw || ""))) {
          pendingRawTotal += BigInt(String(amountRaw));
        }
      }
    }
    const pendingXno = roundXno(rawToXno(pendingRawTotal.toString(), 10), 10);
    const currentFrontier = String(infoRes.frontier || "").toUpperCase();

    applyOnChainAccountState({
      balanceXno: effectiveBalanceXno,
      pendingXno,
      frontier: currentFrontier,
      representative: infoRes.representative || NANO_CONFIG?.defaultRepresentative || ""
    });

    updateBalancesUI();

    const delta = roundXno(effectiveBalanceXno - prevEffectiveBalance, 10);
    const frontierChanged = Boolean(currentFrontier && currentFrontier !== prevFrontier);
    const alreadyLoggedInBooth =
      (currentFrontier && recordedBoothTxHashes.has(currentFrontier)) ||
      newlyPocketedHashes.some((h) => recordedBoothTxHashes.has(h)) ||
      pocketedSourceHashes.some((h) => recordedBoothTxHashes.has(h));

    if (delta >= MIN_OPERABLE_XNO && frontierChanged && !alreadyLoggedInBooth) {
      lastRecordedFrontier = currentFrontier;
      recordedBoothTxHashes.add(currentFrontier);
      addLedgerEntry(
        "DEPÓSITO CONFIRMADO EN RED NANO",
        `+${formatChkWithXno(delta, { compactChk: true })}`,
        "in",
        currentFrontier
      );
    } else if (currentFrontier) {
      lastRecordedFrontier = currentFrontier;
    }

    if (lastSyncedSheetsAddress !== address) {
      lastSyncedSheetsAddress = address;
      lastSyncedSheetsBalance = confirmedOnChainXno;
    } else {
      const sheetsDelta =
        lastSyncedSheetsBalance !== null
          ? roundXno(confirmedOnChainXno - lastSyncedSheetsBalance, 10)
          : delta;

      if (sheetsDelta !== 0) {
        syncBalanceWithSheets(confirmedOnChainXno);
      }
    }

    console.info(
      `[NANFLIX XNO/CHK] RPC Sync OK | Confirmado: ${formatChkWithXno(confirmedOnChainXno)} | Pendiente: ${formatChkWithXno(pendingXno)}`
    );
    return {
      ok: true,
      balanceXno: effectiveBalanceXno,
      confirmedOnChainXno,
      balanceChk: xnoToChk(effectiveBalanceXno),
      pendingXno,
      pendingChk: xnoToChk(pendingXno),
      frontier: currentFrontier
    };
  } catch (err) {
    if (!silent) {
      console.error("[NANFLIX XNO] Error consultando balance on-chain:", err);
    }
    return { ok: false, error: err.message };
  } finally {
    rpcSyncInFlight = false;
  }
}

function syncBalanceWithSheets(explicitConfirmedBalance = null) {
  if (!state.identity?.provisionedInSheets) return;

  const targetAddress = state.identity.activeNanoAddress;
  const targetBalance = roundXno(
    explicitConfirmedBalance !== null ? explicitConfirmedBalance : state.balance,
    10
  );

  const credentials = {
    userId: state.identity.userId,
    nanoAddress: targetAddress,
    pgpFingerprint: state.identity.activePgpFingerprint
  };

  apiSyncGamification(credentials, targetBalance, state.gamification)
    .then((res) => {
      if (res?.ok !== false) {
        lastSyncedSheetsAddress = targetAddress;
        lastSyncedSheetsBalance = targetBalance;
      }
    })
    .catch((err) => {
      console.warn("[NANFLIX TAQUILLA] Sincronización remota diferida:", err.message || err);
    });
}

/* ------------------------------------------------------------------------
   2. ENTREGA DE RECIBO BEP-10 (NANO_PAYMENT_RECEIPT) A NODOS SEEDER / PTQVI
   ------------------------------------------------------------------------ */

export function notifyPeerPaymentReceipt({
  infoHash = "",
  peerId = "",
  recipientWallet = "",
  address = "",
  amountXno = 0,
  txHash = ""
} = {}) {
  const cleanHash = String(txHash || "").trim().toUpperCase();
  const cleanWallet = normalizeNanoAddress(recipientWallet || address);
  const cleanInfoHash = String(infoHash || "").trim().toLowerCase();
  const cleanPeerId = String(peerId || "").trim().toLowerCase();

  if (!HEX_64_REGEX.test(cleanHash) || !isValidNanoAddress(cleanWallet)) {
    return false;
  }

  const registry = typeof window !== "undefined" ? window.torrentPeerWallets : null;
  if (!(registry instanceof Map)) return false;

  const candidateMaps =
    cleanInfoHash && registry.has(cleanInfoHash)
      ? [[cleanInfoHash, registry.get(cleanInfoHash)]]
      : Array.from(registry.entries());

  let sent = false;

  for (const [swarmHash, peersMap] of candidateMaps) {
    if (!(peersMap instanceof Map)) continue;
    for (const [key, entry] of peersMap.entries()) {
      if (!entry) continue;
      const entryWallet = normalizeNanoAddress(entry.wallet);
      const matchesPeer =
        (cleanPeerId && key === cleanPeerId) || (entryWallet && entryWallet === cleanWallet);

      if (matchesPeer && typeof entry.wire?.nanflixSendPaymentReceipt === "function") {
        const ok = entry.wire.nanflixSendPaymentReceipt({
          txHash: cleanHash,
          infoHash: swarmHash,
          amountXno: roundXno(amountXno, 10),
          recipientWallet: cleanWallet
        });
        if (ok) sent = true;
      }
    }
  }

  return sent;
}

/* ------------------------------------------------------------------------
   3. INTERFAZ DE BALANCES (CHK + XNO) Y LIBRO MAYOR DE AUDITORÍA
   ------------------------------------------------------------------------ */

export function updateBalancesUI() {
  const balanceChk = xnoToChk(state.balance);
  const formattedHeader = formatChk(balanceChk, { compact: true });
  const formattedFull = formatChkWithXno(state.balance, { compactChk: false });
  const boothFormatted = formatChkWithXno(state.boothEarned, { compactChk: true });
  const rateSpec = `1 ${CHK_CONFIG?.symbol || "CHK"} = ${CHK_CONFIG?.xnoPerChk ?? 0.0000000001} ${NANO_CONFIG?.currency || "XNO"}`;

  const headerEl = $("headerBalance");
  const headerXnoEl = $("headerBalanceXno");
  const modalEl = $("modalBalance");
  const boothEarnedEl = $("boothEarnedText");
  const cabinaEarnedEl = $("cabinaEarnedLarge");
  const addrLabelEl = $("modalWalletAddressLabel");

  if (headerEl) {
    headerEl.innerHTML = `${renderChkIconSvg(13)} ${formattedHeader}`;
    headerEl.title = formattedFull;
  }
  if (headerXnoEl) {
    headerXnoEl.textContent = formatXno(state.balance);
  }
  if (modalEl) {
    const pendingChk = xnoToChk(state.pendingReceivable);
    modalEl.innerHTML =
      state.pendingReceivable > 0
        ? `${renderChkIconSvg(18)} ${formattedFull} (+${formatChk(pendingChk, { compact: true })} PEND.)`
        : `${renderChkIconSvg(18)} ${formattedFull}`;
  }
  if (boothEarnedEl) boothEarnedEl.textContent = boothFormatted;
  if (cabinaEarnedEl) cabinaEarnedEl.textContent = boothFormatted;

  if (addrLabelEl && copyNoticeTimerId === null) {
    if (state.identity?.activeNanoAddress && isValidNanoAddress(state.identity.activeNanoAddress)) {
      const short = `${state.identity.activeNanoAddress.slice(0, 11)}...${state.identity.activeNanoAddress.slice(-7)}`;
      addrLabelEl.textContent = `DIRECCIÓN: ${short} // ${rateSpec}`;
    } else {
      addrLabelEl.textContent = `DIRECCIÓN: SIN CREDENCIAL ACTIVA // ${rateSpec}`;
    }
  }
}

export function hydrateCustomRpcFormUI() {
  const custom = getCustomRpcConfig();
  const defaultRpc =
    (Array.isArray(NANO_CONFIG?.rpcEndpoints) && NANO_CONFIG.rpcEndpoints[0]) ||
    DEDICATED_NODE_CONFIG?.nanoRpcPrimary ||
    "https://rpc.nano.to";
  const urlInput = $("customRpcUrlInput");
  const keyInput = $("customRpcApiKeyInput");
  const statusEl = $("customRpcStatusText");

  if (urlInput) urlInput.value = custom.primaryUrl || defaultRpc;
  if (keyInput) keyInput.value = custom.apiKey || "";
  if (statusEl) {
    const activeNode = custom.primaryUrl || defaultRpc;
    const originTag = custom.primaryUrl ? "" : " (POR DEFECTO)";
    statusEl.textContent = `RPC ACTIVO: ${activeNode}${originTag}${custom.apiKey ? " · API KEY CARGADA" : ""}`;
  }
}

export function addLedgerEntry(label, amount, type = "in", txHash = "") {
  const cleanHash = String(txHash || "").trim().toUpperCase();
  if (cleanHash && state.ledger.some((item) => item.txHash === cleanHash && item.type === type)) {
    return;
  }

  if (cleanHash && HEX_64_REGEX.test(cleanHash) && type === "in") {
    recordedBoothTxHashes.add(cleanHash);
  }

  const entry = {
    label: String(label || "MOVIMIENTO DE TAQUILLA"),
    amount: String(amount || "0 CHK (0.0000000000 Ӿ)"),
    type: type === "out" ? "out" : "in",
    txHash: cleanHash,
    date: new Date().toISOString()
  };

  state.ledger.unshift(entry);
  if (state.ledger.length > 50) {
    state.ledger.length = 50;
  }

  saveSessionToStorage();
  renderLedger();

  if (type === "out") {
    syncBalanceWithSheets();
  }
}

export function renderLedger() {
  const list = $("ledgerList");
  if (!list) return;

  const chkCode = CHK_CONFIG?.symbol || "CHK";

  if (!state.ledger.length) {
    list.innerHTML = `
      <div class="xno-ticket ticket-full">
        <div class="xno-ticket__body ticket-body-full">
          <span class="ticket-kicker">SIN MOVIMIENTOS ON-CHAIN EN ESTA SESIÓN</span>
        </div>
        <div class="xno-ticket__stub xno-ticket__stub--chk"><span>${escapeHtml(chkCode)}</span></div>
      </div>
    `;
    return;
  }

  list.innerHTML = state.ledger
    .map((entry) => {
      const isIncoming = entry.type === "in";
      const hashTag = entry.txHash ? ` [${escapeHtml(entry.txHash.slice(0, 8))}...]` : "";
      return `
      <div class="xno-ticket ticket-full ${isIncoming ? "xno-ticket--gold" : ""}" title="${escapeHtml(entry.txHash || entry.date || "")}">
        <div class="xno-ticket__body ticket-body-full" style="flex-direction:row; justify-content:space-between; align-items:center;">
          <span class="ticket-kicker">${escapeHtml(entry.label)}${hashTag}</span>
          <strong>${escapeHtml(entry.amount)}</strong>
        </div>
        <div class="xno-ticket__stub xno-ticket__stub--chk"><span>${escapeHtml(chkCode)}</span></div>
      </div>
    `;
    })
    .join("");
}

/* ------------------------------------------------------------------------
   4. RECARGA REAL DE BILLETERA (DEPÓSITO XNO / CHK + VERIFICACIÓN RPC)
   ------------------------------------------------------------------------ */

export async function requestRealTopUp(suggestedAmount = 0) {
  const addr = state.identity?.activeNanoAddress;
  if (!addr || !isValidNanoAddress(addr)) {
    alert(
      "Activa primero tu billetera Nano en [07] PERFIL & CREDENCIALES para recibir fondos reales."
    );
    return;
  }

  const nanoUri = suggestedAmount > 0 ? `nano:${addr}?amount=${suggestedAmount}` : addr;
  await copyToClipboard(addr);

  const labelEl = $("modalWalletAddressLabel");
  if (labelEl) {
    if (copyNoticeTimerId !== null) clearTimeout(copyNoticeTimerId);
    const chkText =
      suggestedAmount > 0 ? ` (${formatChk(xnoToChk(suggestedAmount), { compact: true })})` : "";
    labelEl.textContent = `✔ DIRECCIÓN COPIADA — ENVÍA ${suggestedAmount > 0 ? `${suggestedAmount} XNO${chkText}` : "XNO"} Y PULSA VERIFICAR`;
    copyNoticeTimerId = setTimeout(() => {
      copyNoticeTimerId = null;
      updateBalancesUI();
    }, 6000);
  }

  console.info(`[NANFLIX TAQUILLA] Dirección copiada para depósito real: ${nanoUri}`);
  await syncOnChainNanoBalance({ silent: false });
}

export function openTaquilla() {
  renderLedger();
  updateBalancesUI();
  hydrateCustomRpcFormUI();

  const modal = $("taquillaModal");
  if (!modal) return;

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  $("closeTaquillaBtn")?.focus();

  syncOnChainNanoBalance({ silent: true });
}

export function closeTaquilla() {
  if (copyNoticeTimerId !== null) {
    clearTimeout(copyNoticeTimerId);
    copyNoticeTimerId = null;
  }

  const modal = $("taquillaModal");
  if (!modal) return;

  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

/* ------------------------------------------------------------------------
   5. CABINA DE PROYECCIONISTA P2P (SEEDING REAL WEBTORRENT & TELEMETRÍA CHK)
   ------------------------------------------------------------------------ */

function getLiveBoothSwarmMetrics() {
  const client =
    typeof window !== "undefined" ? window.nanflixTorrentClient || window.wtClient : null;
  const torrents = Array.isArray(client?.torrents) ? client.torrents : [];

  let activeTorrents = 0;
  let totalPeers = 0;
  let totalUploadedBytes = 0;
  let uploadSpeedBytes = 0;
  let downloadSpeedBytes = 0;

  for (const t of torrents) {
    if (!t || t.destroyed) continue;
    activeTorrents += 1;
    totalPeers += Number(t.numPeers || 0);
    totalUploadedBytes += Number(t.uploaded || 0);
    uploadSpeedBytes += Number(t.uploadSpeed || 0);
    downloadSpeedBytes += Number(t.downloadSpeed || 0);
  }

  return {
    activeTorrents,
    totalPeers,
    uploadedChunks16KB: Math.floor(totalUploadedBytes / WIRE_CHUNK_BYTES_BOOTH),
    uploadSpeedKB: (uploadSpeedBytes / 1024).toFixed(1),
    downloadSpeedKB: (downloadSpeedBytes / 1024).toFixed(1)
  };
}

export function refreshBoothTelemetryUI() {
  const active = Boolean(state.boothActive);
  const addr = state.identity?.activeNanoAddress || "";
  const hasValidWallet = Boolean(state.identity?.provisioned && isValidNanoAddress(addr));

  const badgeEl = $("sidebarBoothBadge");
  const statusEl = $("boothStateText");
  const mainBtn = $("mainToggleBoothBtn");
  const cabinaBadge = $("cabinaStatusBadge");
  const walletNotice = $("cabinaWalletNotice");
  const dockRoomEl = $("dockRoomStatus");

  if (badgeEl) badgeEl.textContent = active ? "ON" : "OFF";
  if (statusEl) statusEl.textContent = active ? "PROYECTANDO P2P" : "EN ESPERA";

  if (mainBtn) {
    mainBtn.textContent = active ? "APAGAR PROYECTOR" : "ENCENDER PROYECTOR";
    mainBtn.setAttribute("aria-pressed", String(active));
  }

  if (cabinaBadge) {
    cabinaBadge.textContent = active ? "ESTADO: PROYECTANDO P2P" : "ESTADO: EN ESPERA";
  }

  if (dockRoomEl) {
    dockRoomEl.textContent = active ? "● CABINA EN VIVO (SEED)" : "● SALA ABIERTA";
  }

  if (walletNotice) {
    if (hasValidWallet) {
      const shortAddr = `${addr.slice(0, 12)}...${addr.slice(-6)}`;
      const licPct = DEDICATED_NODE_CONFIG?.enabled ? "30%" : "40%";
      walletNotice.textContent = active
        ? `DESTINO DE COBRO BEP-10 ACTIVO: ${shortAddr} (REPARTO ${licPct} LIC. / 90% LIBRE)`
        : `DESTINO DE COBRO LISTO: ${shortAddr} — ENCIENDE EL PROYECTOR PARA SEMBRAR.`;
    } else {
      walletNotice.textContent =
        "DESTINO DE COBRO BEP-10: ACTIVA TU DIRECCIÓN NANO EN [07] PERFIL PARA RECIBIR XNO.";
    }
  }

  const metrics = getLiveBoothSwarmMetrics();
  const seededEl = $("cabinaSeededReels");
  const peersEl = $("cabinaConnectedPeers");
  const chunksEl = $("cabinaUploadedChunks");
  const speedEl = $("cabinaUploadSpeed");
  const dockAudienceEl = $("dockSwarmAudience");
  const dockQualityEl = $("dockStreamQuality");

  if (seededEl) {
    seededEl.textContent = active
      ? `${metrics.activeTorrents} ROLLOS`
      : `0 / ${metrics.activeTorrents}`;
  }
  if (peersEl) {
    peersEl.textContent = `${metrics.totalPeers} PARES`;
  }
  if (chunksEl) {
    chunksEl.textContent = `${metrics.uploadedChunks16KB.toLocaleString("es-ES")} CHK`;
  }
  if (speedEl) {
    speedEl.textContent = `${metrics.uploadSpeedKB} KB/s`;
  }
  if (dockAudienceEl) {
    dockAudienceEl.textContent = `${metrics.totalPeers} PARES · ${metrics.activeTorrents} ROLLOS ACTIVOS`;
  }
  if (dockQualityEl) {
    dockQualityEl.textContent =
      metrics.totalPeers > 0
        ? `↓ ${metrics.downloadSpeedKB} KB/s · ↑ ${metrics.uploadSpeedKB} KB/s`
        : "24 FPS · WEBRTC LISTO";
  }
}

export function toggleBooth(forceState) {
  const nextState = typeof forceState === "boolean" ? forceState : !state.boothActive;

  if (nextState) {
    const addr = state.identity?.activeNanoAddress;
    if (!state.identity?.provisioned || !isValidNanoAddress(addr)) {
      alert(
        "Activa primero tu credencial y dirección Nano (XNO) en [07] PERFIL para recibir pagos en cabina."
      );
      return false;
    }
  }

  state.boothActive = nextState;
  setBoothSeedingState(state.boothActive);
  refreshBoothTelemetryUI();
  saveSessionToStorage();
  return state.boothActive;
}

export function recordVerifiedBoothPayout(amountXno, peerNanoAddress = "", txHash = "") {
  const rawNum = Number(amountXno);
  if (!Number.isFinite(rawNum) || rawNum < MIN_OPERABLE_XNO) return;

  const earned = roundXno(rawNum, 10);
  if (earned < MIN_OPERABLE_XNO) return;

  const cleanHash = String(txHash || "").trim().toUpperCase();
  if (cleanHash && HEX_64_REGEX.test(cleanHash)) {
    if (recordedBoothTxHashes.has(cleanHash)) return;
    recordedBoothTxHashes.add(cleanHash);
  }

  state.boothEarned = roundXno(state.boothEarned + earned, 10);
  state.balance = roundXno(state.balance + earned, 10);
  updateBalancesUI();
  refreshBoothTelemetryUI();

  const validPeer = isValidNanoAddress(peerNanoAddress);
  const peerShort = validPeer ? `${peerNanoAddress.slice(0, 9)}...` : "PEER P2P";
  const servedChunks = xnoToChk(earned).toLocaleString("es-ES");
  addLedgerEntry(
    `CABINA P2P: ${servedChunks} CHK A ${peerShort}`,
    `+${formatChkWithXno(earned, { compactChk: true })}`,
    "in",
    HEX_64_REGEX.test(cleanHash) ? cleanHash : ""
  );
  syncBalanceWithSheets();
}

export function stopBoothTicker() {
  if (boothMonitorId !== null) {
    clearInterval(boothMonitorId);
    boothMonitorId = null;
  }
}

export function initBoothTicker() {
  stopBoothTicker();
  refreshBoothTelemetryUI();

  const intervalMs = Number(NANO_CONFIG?.settlementIntervalMs) || 10000;
  boothMonitorId = setInterval(() => {
    refreshBoothTelemetryUI();
    if (!state.boothActive) return;

    boothTicksSinceSync += 1;
    if (boothTicksSinceSync >= 3) {
      boothTicksSinceSync = 0;
      syncOnChainNanoBalance({ silent: true });
    }
  }, intervalMs);
}

export function bindTaquillaEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $("openTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("heroTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("mobileTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("closeTaquillaBtn")?.addEventListener("click", closeTaquilla);
  $("sidebarToggleBoothBtn")?.addEventListener("click", () => toggleBooth());
  $("mainToggleBoothBtn")?.addEventListener("click", () => toggleBooth());
  $("syncNanoBalanceBtn")?.addEventListener("click", () => syncOnChainNanoBalance({ silent: false }));

  $("customRpcPresetSelect")?.addEventListener("change", (e) => {
    const val = String(e.target.value || "").trim();
    if (val && $("customRpcUrlInput")) {
      $("customRpcUrlInput").value = val;
    }
  });

  $("saveCustomRpcBtn")?.addEventListener("click", async () => {
    const statusEl = $("customRpcStatusText");
    try {
      const url = $("customRpcUrlInput")?.value || "";
      const apiKey = $("customRpcApiKeyInput")?.value || "";
      saveCustomRpcConfig({ primaryUrl: url, apiKey });
      if (statusEl) statusEl.textContent = "PROBANDO CONEXIÓN RPC...";
      const probe = await testCustomRpcEndpoint(url, apiKey);
      if (statusEl) {
        const defaultTag = url.trim() ? "" : " (POR DEFECTO)";
        statusEl.textContent = `✔ CONECTADO A ${probe.endpoint}${defaultTag} (${probe.latencyMs} ms)`;
      }
      await syncOnChainNanoBalance({ silent: false });
    } catch (err) {
      if (statusEl) statusEl.textContent = `✖ ERROR RPC: ${err.message}`;
    }
  });

  $("taquillaModal")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget) {
      closeTaquilla();
    }
  });

  document.addEventListener("nanflix:payment-settled", (e) => {
    const detail = e?.detail || {};
    if (detail.role === "SEEDER" || detail.recipientWallet || detail.address) {
      notifyPeerPaymentReceipt(detail);
    }
  });

  document.addEventListener("nanflix:payment-receipt", (e) => {
    const detail = e?.detail || {};
    const cleanHash = String(detail.txHash || "").trim().toUpperCase();
    const amount = Number(detail.amountXno);
    if (!HEX_64_REGEX.test(cleanHash) || !Number.isFinite(amount) || amount <= 0) {
      return;
    }

    const myAddr = normalizeNanoAddress(state.identity?.activeNanoAddress);
    const receiptRecipient = normalizeNanoAddress(detail.recipientWallet);
    if (myAddr && receiptRecipient && receiptRecipient !== myAddr) {
      return;
    }

    if (recordedBoothTxHashes.has(cleanHash)) {
      return;
    }
    recordedBoothTxHashes.add(cleanHash);

    addLedgerEntry(
      `RECIBO NANO P2P (${detail.infoHash ? detail.infoHash.slice(0, 8) : "SWARM"})`,
      `+${formatChkWithXno(amount, { compactChk: true })}`,
      "in",
      cleanHash
    );
    syncOnChainNanoBalance({ silent: true });
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-taquilla]")) {
      openTaquilla();
      return;
    }

    const fundsTrigger = e.target.closest("[data-add-funds]");
    if (fundsTrigger) {
      const suggested = Number(fundsTrigger.dataset.addFunds) || 0;
      requestRealTopUp(suggested);
    }
  });
}

if (typeof window !== "undefined") {
  window.NanflixTaquilla = Object.freeze({
    syncOnChainNanoBalance,
    recordVerifiedBoothPayout,
    notifyPeerPaymentReceipt,
    toggleBooth,
    stopBoothTicker,
    refreshBoothTelemetryUI,
    callNanoRpc,
    getCustomRpcConfig,
    saveCustomRpcConfig,
    testCustomRpcEndpoint
  });
}