/* ========================================================================
   NANFLIX // 35MM — TAQUILLA NANO (XNO / CHK) ON-CHAIN, LIBRO MAYOR Y CABINA P2P
   ubicacion: nanflix-pwa/js/taquilla.js(NO BORRAR)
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
  isValidNanoAddress,
  copyToClipboard,
  renderChkIconSvg
} from "./utils.js";
import { apiSyncGamification } from "./sheets-api.js";
import { setBoothSeedingState } from "../webtorrent/torrent-control.js";

const MIN_OPERABLE_XNO = 0.000001;
const MIN_RECEIVABLE_RAW = "1000000000000000000000000"; // 0.000001 XNO (10,000 CHK) en raw

let boothMonitorId = null;
let boothTicksSinceSync = 0;
let eventsBound = false;
let rpcSyncInFlight = false;
let lastRecordedFrontier = "";
let lastSyncedSheetsBalance = null;
let lastSyncedSheetsAddress = "";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function roundXno(value, decimals = 6) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function isLocalEndpoint(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(String(url || ""));
}

/* ------------------------------------------------------------------------
   1. COMUNICACIÓN REAL CON NODOS RPC DE NANO (NODO DEDICADO + FALLBACKS)
   ------------------------------------------------------------------------ */

function getOrderedRpcEndpoints() {
  const list = [];
  if (DEDICATED_NODE_CONFIG?.enabled && DEDICATED_NODE_CONFIG.nanoRpcPrimary) {
    list.push(DEDICATED_NODE_CONFIG.nanoRpcPrimary);
  }
  if (Array.isArray(NANO_CONFIG?.rpcEndpoints)) {
    list.push(...NANO_CONFIG.rpcEndpoints);
  }
  return Array.from(new Set(list));
}

export async function callNanoRpc(payload) {
  let lastError = null;
  const endpoints = getOrderedRpcEndpoints();

  for (const endpoint of endpoints) {
    const timeoutMs = isLocalEndpoint(endpoint) ? 2000 : 7500;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} en ${endpoint}`);
      }

      const data = await response.json();
      if (data.error && data.error !== "Account not found") {
        throw new Error(data.error);
      }
      return data;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err;
      if (!isLocalEndpoint(endpoint)) {
        console.warn(`[NANFLIX RPC] Nodo ${endpoint} no disponible, probando siguiente...`, err.message);
      }
    }
  }

  throw lastError || new Error("Ningún nodo RPC de Nano respondió.");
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
    // Respaldo para nodos RPC en versiones anteriores a Nano v24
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
 * Solo sincroniza con Google Sheets cuando existe un cambio real en el balance confirmado
 * respecto al último valor persistido en Sheets.
 */
export async function syncOnChainNanoBalance({ silent = false } = {}) {
  const address = state.identity?.activeNanoAddress;
  if (!address || !isValidNanoAddress(address)) {
    if (!silent) {
      console.warn("[NANFLIX XNO] Sin dirección Nano válida para consultar RPC.");
    }
    return { ok: false, error: "SIN_DIRECCION_VALIDA" };
  }

  if (rpcSyncInFlight) return { ok: false, busy: true };
  rpcSyncInFlight = true;

  try {
    const prevBalance = roundXno(state.balance, 6);
    const prevFrontier = state.onChainFrontier || lastRecordedFrontier || "";

    // 1. Si el usuario tiene billetera soberana local (nano.js), embolsar bloques pendientes
    if (
      state.identity.mode === "advanced" &&
      state.identity.sovereign?.nanoSeed &&
      typeof window.NanflixWallet?.receivePending === "function"
    ) {
      try {
        await window.NanflixWallet.receivePending(state.identity.sovereign.nanoSeed, address);
      } catch (pocketErr) {
        console.warn("[NANFLIX XNO] No se pudieron embolsar bloques pendientes automáticamente:", pocketErr);
      }
    }

    // 2. Consultar estado real de la cuenta y depósitos por embolsar
    const [infoRes, pendingRes] = await Promise.all([
      callNanoRpc({
        action: "account_info",
        account: address,
        representative: "true"
      }),
      fetchReceivableBlocks(address)
    ]);

    const confirmedXno = infoRes.error === "Account not found"
      ? 0
      : roundXno(rawToXno(infoRes.balance || "0", 6), 6);

    const rawBlocksMap = pendingRes?.blocks?.[address] || pendingRes?.blocks || {};
    let pendingRawTotal = 0n;
    if (rawBlocksMap && typeof rawBlocksMap === "object" && !Array.isArray(rawBlocksMap)) {
      for (const amountRaw of Object.values(rawBlocksMap)) {
        if (/^\d+$/.test(String(amountRaw || ""))) {
          pendingRawTotal += BigInt(String(amountRaw));
        }
      }
    }
    const pendingXno = roundXno(rawToXno(pendingRawTotal.toString(), 6), 6);
    const currentFrontier = String(infoRes.frontier || "");

    applyOnChainAccountState({
      balanceXno: confirmedXno,
      pendingXno,
      frontier: currentFrontier,
      representative: infoRes.representative || NANO_CONFIG.defaultRepresentative
    });

    updateBalancesUI();

    // Registrar en el Libro Mayor cualquier depósito real nuevo (incluido el primero desde 0.0000 Ӿ)
    const delta = roundXno(confirmedXno - prevBalance, 6);
    const frontierChanged = Boolean(currentFrontier && currentFrontier !== prevFrontier);
    if (delta >= MIN_OPERABLE_XNO && (frontierChanged || prevBalance === 0)) {
      lastRecordedFrontier = currentFrontier;
      addLedgerEntry(
        "DEPÓSITO CONFIRMADO EN RED NANO",
        `+${formatChkWithXno(delta, { compactChk: true })}`,
        "in",
        currentFrontier
      );
    } else if (currentFrontier) {
      lastRecordedFrontier = currentFrontier;
    }

    // Evitar POST redundante a Sheets si el saldo confirmado no cambió (delta === 0)
    if (delta === 0 && lastSyncedSheetsAddress !== address && lastSyncedSheetsBalance === null) {
      lastSyncedSheetsAddress = address;
      lastSyncedSheetsBalance = confirmedXno;
    }

    const sheetsDelta = lastSyncedSheetsAddress === address && lastSyncedSheetsBalance !== null
      ? roundXno(confirmedXno - lastSyncedSheetsBalance, 6)
      : delta;

    if (sheetsDelta !== 0) {
      syncBalanceWithSheets();
    }

    console.info(
      `[NANFLIX XNO/CHK] RPC Sync OK | Confirmado: ${formatChkWithXno(confirmedXno)} | Pendiente: ${formatChkWithXno(pendingXno)}`
    );
    return {
      ok: true,
      balanceXno: confirmedXno,
      balanceChk: xnoToChk(confirmedXno),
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

function syncBalanceWithSheets() {
  if (!state.identity?.provisionedInSheets) return;

  const targetAddress = state.identity.activeNanoAddress;
  const targetBalance = roundXno(state.balance, 6);

  const credentials = {
    userId: state.identity.userId,
    nanoAddress: targetAddress,
    pgpFingerprint: state.identity.activePgpFingerprint
  };

  apiSyncGamification(credentials, targetBalance, state.gamification)
    .then(res => {
      if (res?.ok !== false) {
        lastSyncedSheetsAddress = targetAddress;
        lastSyncedSheetsBalance = targetBalance;
      }
    })
    .catch(err => {
      console.warn("[NANFLIX TAQUILLA] Sincronización remota diferida:", err.message || err);
    });
}

/* ------------------------------------------------------------------------
   2. INTERFAZ DE BALANCES (CHK + XNO) Y LIBRO MAYOR DE AUDITORÍA
   ------------------------------------------------------------------------ */

export function updateBalancesUI() {
  const balanceChk = xnoToChk(state.balance);
  const formattedHeader = formatChk(balanceChk, { compact: true });
  const formattedFull = formatChkWithXno(state.balance, { compactChk: false });
  const boothFormatted = formatChkWithXno(state.boothEarned, { compactChk: true });
  const rateSpec = `1 ${CHK_CONFIG?.symbol || "CHK"} = ${CHK_CONFIG?.xnoPerChk ?? 0.0000000001} ${NANO_CONFIG.currency}`;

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
    modalEl.innerHTML = state.pendingReceivable > 0
      ? `${renderChkIconSvg(18)} ${formattedFull} (+${formatChk(pendingChk, { compact: true })} PEND.)`
      : `${renderChkIconSvg(18)} ${formattedFull}`;
  }
  if (boothEarnedEl) boothEarnedEl.textContent = boothFormatted;
  if (cabinaEarnedEl) cabinaEarnedEl.textContent = boothFormatted;

  if (addrLabelEl) {
    if (state.identity?.activeNanoAddress && isValidNanoAddress(state.identity.activeNanoAddress)) {
      const short = `${state.identity.activeNanoAddress.slice(0, 11)}...${state.identity.activeNanoAddress.slice(-7)}`;
      addrLabelEl.textContent = `DIRECCIÓN: ${short} // ${rateSpec}`;
    } else {
      addrLabelEl.textContent = `DIRECCIÓN: SIN CREDENCIAL ACTIVA // ${rateSpec}`;
    }
  }
}

export function addLedgerEntry(label, amount, type = "in", txHash = "") {
  const entry = {
    label: String(label || "MOVIMIENTO DE TAQUILLA"),
    amount: String(amount || "0 CHK (0.0000 Ӿ)"),
    type: type === "out" ? "out" : "in",
    txHash: String(txHash || ""),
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

  list.innerHTML = state.ledger.map(entry => {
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
  }).join("");
}

/* ------------------------------------------------------------------------
   3. RECARGA REAL DE BILLETERA (DEPÓSITO XNO / CHK + VERIFICACIÓN RPC)
   ------------------------------------------------------------------------ */

/**
 * En producción no fabrica saldo falso: copia la dirección Nano activa del usuario
 * para recibir un envío real (desde Natrium, Nault o Faucet) y dispara una verificación RPC.
 */
export async function requestRealTopUp(suggestedAmount = 0) {
  const addr = state.identity?.activeNanoAddress;
  if (!addr || !isValidNanoAddress(addr)) {
    alert("Activa primero tu billetera Nano en [07] PERFIL & CREDENCIALES para recibir fondos reales.");
    return;
  }

  const nanoUri = suggestedAmount > 0 ? `nano:${addr}?amount=${suggestedAmount}` : addr;
  await copyToClipboard(addr);

  const labelEl = $("modalWalletAddressLabel");
  if (labelEl) {
    const chkText = suggestedAmount > 0
      ? ` (${formatChk(xnoToChk(suggestedAmount), { compact: true })})`
      : "";
    labelEl.textContent = `✔ DIRECCIÓN COPIADA — ENVÍA ${suggestedAmount > 0 ? `${suggestedAmount} XNO${chkText}` : "XNO"} Y PULSA VERIFICAR`;
  }

  console.info(`[NANFLIX TAQUILLA] Dirección copiada para depósito real: ${nanoUri}`);
  await syncOnChainNanoBalance({ silent: false });
}

export function openTaquilla() {
  renderLedger();
  updateBalancesUI();

  const modal = $("taquillaModal");
  if (!modal) return;

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  $("closeTaquillaBtn")?.focus();

  syncOnChainNanoBalance({ silent: true });
}

export function closeTaquilla() {
  const modal = $("taquillaModal");
  if (!modal) return;

  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

/* ------------------------------------------------------------------------
   4. CABINA DE PROYECCIONISTA P2P (SEEDING REAL WEBTORRENT & TELEMETRÍA CHK)
   ------------------------------------------------------------------------ */

const WIRE_CHUNK_BYTES_BOOTH = 16384; // 16 KB = 1 CHK

function getLiveBoothSwarmMetrics() {
  const client = window.nanflixTorrentClient;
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
      walletNotice.textContent = active
        ? `DESTINO DE COBRO BEP-10 ACTIVO: ${shortAddr} (LIQUIDACIÓN AUTOMÁTICA POR CHUNK)`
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
    seededEl.textContent = active ? `${metrics.activeTorrents} ROLLOS` : `0 / ${metrics.activeTorrents}`;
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
      alert("Activa primero tu credencial y dirección Nano (XNO) en [07] PERFIL para recibir pagos en cabina.");
      return false;
    }
  }

  state.boothActive = nextState;
  setBoothSeedingState(state.boothActive);
  refreshBoothTelemetryUI();
  saveSessionToStorage();
  return state.boothActive;
}

/**
 * Llamado por el hook BEP-10 de WebTorrent (`nano-handshake.js`) únicamente
 * cuando un peer espectador liquida un bloque `send` real por piezas servidas.
 */
export function recordVerifiedBoothPayout(amountXno, peerNanoAddress = "", txHash = "") {
  const earned = roundXno(amountXno, 6);
  if (!Number.isFinite(earned) || earned < MIN_OPERABLE_XNO) return;

  state.boothEarned = roundXno(state.boothEarned + earned, 6);
  state.balance = roundXno(state.balance + earned, 6);
  updateBalancesUI();
  refreshBoothTelemetryUI();

  const peerShort = peerNanoAddress ? `${peerNanoAddress.slice(0, 9)}...` : "PEER P2P";
  const servedChunks = xnoToChk(earned).toLocaleString("es-ES");
  addLedgerEntry(
    `CABINA P2P: ${servedChunks} CHUNKS A ${peerShort}`,
    `+${formatChkWithXno(earned, { compactChk: true })}`,
    "in",
    txHash
  );
  syncBalanceWithSheets();
}

export function initBoothTicker() {
  if (boothMonitorId !== null) {
    clearInterval(boothMonitorId);
  }

  refreshBoothTelemetryUI();

  // Mientras la cabina está activa sembrando, actualiza telemetría P2P cada ciclo
  // y consulta la red Nano cada 30s para embolsar micropagos reales entrantes.
  boothMonitorId = setInterval(() => {
    refreshBoothTelemetryUI();
    if (!state.boothActive) return;

    boothTicksSinceSync += 1;
    if (boothTicksSinceSync >= 3) {
      boothTicksSinceSync = 0;
      syncOnChainNanoBalance({ silent: true });
    }
  }, NANO_CONFIG.settlementIntervalMs);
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

  $("taquillaModal")?.addEventListener("click", e => {
    if (e.target === e.currentTarget) {
      closeTaquilla();
    }
  });

  document.addEventListener("click", e => {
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

// Puente global para hooks BEP-10 y depuración en consola
window.NanflixTaquilla = Object.freeze({
  syncOnChainNanoBalance,
  recordVerifiedBoothPayout,
  toggleBooth,
  refreshBoothTelemetryUI,
  callNanoRpc
});