/* ========================================================================
   NANFLIX // 35MM — SALA DE PROYECCIÓN P2P (PRE-AUTORIZACIÓN + PAGO AUTO AL 100%)
   ubicacion: nanflix-pwa/js/screening.js (NO BORRAR)
   ======================================================================== */

import { state } from "./state.js";
import {
  $,
  pad2,
  formatChk,
  formatChkWithXno,
  normalizeNanoAddress,
  isValidNanoAddress
} from "./utils.js";
import { getFilmById } from "./catalog.js";
import {
  updateBalancesUI,
  openTaquilla,
  syncOnChainNanoBalance
} from "./taquilla.js";
import { NanFlixP2PLog } from "../webtorrent/console-logs.js";
import {
  MIN_CHAIN_TX_CHK,
  MIN_FLOOR_CHK,
  MIN_FLOOR_XNO,
  roundExactXno,
  chkToXno,
  resolveFilmSplitPolicy,
  computeRequiredPreAuth,
  computeActualTorrentChk,
  getPieceRateChk
} from "./screening/accounting.js";
import {
  settleScreeningSession,
  refundSessionEscrow
} from "./screening/settlement.js";
import {
  createStreamPlayerManager,
  extractInfoHashFromMagnet
} from "./screening/stream-player.js";
import {
  updateEscrowStatusUI,
  updateScreeningCostDisplay,
  syncReelAnimationWithChunks,
  updateLiveRoomTelemetry,
  startProjectorCanvasLoop
} from "./screening/projector-ui.js";

const BEP10_GRACE_WINDOW_MS = 600;

let eventsBound = false;
let chunkListenerBound = false;
let closingInProgress = false;
let activeTorrentInfoHash = "";
let lastStreamError = "";
let bep10GraceTimer = null;
let activeSettlementPromise = null;
let rawDownloadedPiecesAcc = 0;
let rawUploadedPiecesAcc = 0;

const defaultSwarmStats = () => ({
  peers: 0,
  verifiedProjectionists: 0,
  peerWallets: [],
  progress: 0,
  bufferedSeconds: 0,
  isBuffering: false,
  downloadSpeedKB: 0,
  uploadSpeedKB: 0,
  downloadedPieces16KB: 0,
  uploadedPieces16KB: 0
});

let liveSwarmStats = defaultSwarmStats();

const session = {
  preAuthorizedEscrowXno: 0,
  preAuthorizedEscrowChk: 0,
  actualTorrentChk: 0,
  exactConsumedXno: 0,
  exactConsumedChk: 0,
  metadataReconciled: false,
  downloadCompleted100: false,
  autoSettlementDone: false,
  settlementInFlight: false,
  bep10GraceUsed: false
};

function clearBep10GraceTimer() {
  if (bep10GraceTimer) {
    clearTimeout(bep10GraceTimer);
    bep10GraceTimer = null;
  }
}

function resetSessionState(preAuth = { chk: 0, xno: 0 }) {
  clearBep10GraceTimer();
  activeSettlementPromise = null;
  rawDownloadedPiecesAcc = 0;
  rawUploadedPiecesAcc = 0;
  session.preAuthorizedEscrowChk = preAuth.chk;
  session.preAuthorizedEscrowXno = preAuth.xno;
  session.actualTorrentChk = preAuth.hasExactMetadata ? preAuth.chk : 0;
  session.exactConsumedChk = 0;
  session.exactConsumedXno = 0;
  session.metadataReconciled = Boolean(preAuth.hasExactMetadata);
  session.downloadCompleted100 = false;
  session.autoSettlementDone = false;
  session.settlementInFlight = false;
  session.bep10GraceUsed = false;
}

function getRegistryPeerWallets(infoHash) {
  const cleanHash = String(infoHash || "").trim().toLowerCase();
  const registry = typeof window !== "undefined" ? window.torrentPeerWallets : null;
  if (!cleanHash || !(registry instanceof Map)) return [];

  const peersMap = registry.get(cleanHash);
  if (!(peersMap instanceof Map)) return [];

  const wallets = [];
  for (const [peerKey, entry] of peersMap.entries()) {
    if (peerKey === "creator" || !entry?.wallet) continue;
    const normalized = normalizeNanoAddress(entry.wallet);
    if (isValidNanoAddress(normalized)) {
      wallets.push(normalized);
    }
  }
  return wallets;
}

function getAllVerifiedPeerWallets() {
  return Array.from(
    new Set(
      [
        ...(streamPlayer.getPeerWallets() || []),
        ...(liveSwarmStats.peerWallets || []),
        ...getRegistryPeerWallets(activeTorrentInfoHash)
      ]
        .map(normalizeNanoAddress)
        .filter((addr) => isValidNanoAddress(addr))
    )
  );
}

function syncConsumedWithLiveProgress(film) {
  if (!film || session.autoSettlementDone) return;
  const chkPerPiece = getPieceRateChk(film);
  const trackedChk = liveSwarmStats.downloadedPieces16KB * chkPerPiece;
  const maxAllowedChk =
    session.preAuthorizedEscrowChk > 0
      ? session.preAuthorizedEscrowChk
      : Math.max(trackedChk, session.actualTorrentChk);

  const nextChk = Math.min(maxAllowedChk, Math.max(session.exactConsumedChk, trackedChk));
  if (nextChk > session.exactConsumedChk) {
    session.exactConsumedChk = nextChk;
    session.exactConsumedXno = chkToXno(session.exactConsumedChk);
    state.sessionSpent = roundExactXno(Math.max(MIN_FLOOR_XNO, session.exactConsumedXno), 10);
    updateScreeningCostDisplay(session);
  }
}

function reconcileEscrowWithTorrentMetadata(torrent, film) {
  if (!torrent || session.metadataReconciled || session.autoSettlementDone) return;

  const torrentBytes = Number(torrent.length) || 0;
  if (torrentBytes <= 0) return;

  session.metadataReconciled = true;
  const measuredChk = computeActualTorrentChk(torrentBytes, film);
  if (measuredChk <= 0) return;

  session.actualTorrentChk = measuredChk;
  const requiredChk = Math.max(MIN_FLOOR_CHK, measuredChk);
  const requiredXno = chkToXno(requiredChk);

  if (requiredChk !== session.preAuthorizedEscrowChk) {
    const diffXno = roundExactXno(session.preAuthorizedEscrowXno - requiredXno, 12);
    if (diffXno > 0) {
      state.balance = roundExactXno(state.balance + diffXno, 12);
      session.preAuthorizedEscrowChk = requiredChk;
      session.preAuthorizedEscrowXno = requiredXno;
    } else if (diffXno < 0 && state.balance >= Math.abs(diffXno)) {
      state.balance = roundExactXno(state.balance + diffXno, 12);
      session.preAuthorizedEscrowChk = requiredChk;
      session.preAuthorizedEscrowXno = requiredXno;
    }

    syncConsumedWithLiveProgress(film);
    updateBalancesUI();
    updateEscrowStatusUI("ESCROW", session.preAuthorizedEscrowXno);
    NanFlixP2PLog.info(
      `[TAQUILLA ESCROW] Reconciliado con metadatos del torrent (${formatChk(requiredChk)}).`
    );
  }
}

function triggerAutoSettlement(film, trigger) {
  if (activeSettlementPromise) {
    return activeSettlementPromise;
  }

  const run = settleScreeningSession({
    film,
    session,
    trigger,
    infoHash: activeTorrentInfoHash,
    fallbackWallets: getAllVerifiedPeerWallets(),
    onStatusChange: (mode) => updateEscrowStatusUI(mode, session.preAuthorizedEscrowXno),
    onSettledSync: () => {
      state.sessionSettled = true;
      state.sessionSpent = roundExactXno(Math.max(MIN_FLOOR_XNO, session.exactConsumedXno), 10);
      updateScreeningCostDisplay(session);
    }
  }).finally(() => {
    if (activeSettlementPromise === run) {
      activeSettlementPromise = null;
    }
  });

  activeSettlementPromise = run;
  return run;
}

const streamPlayer = createStreamPlayerManager({
  onVideoStateChange: ({ error }) => {
    if (typeof error === "string") lastStreamError = error;
  },
  onSwarmStats: (stats) => {
    liveSwarmStats = { ...liveSwarmStats, ...stats };
    updateLiveRoomTelemetry(state.activeFilm, liveSwarmStats, getAllVerifiedPeerWallets());
    syncReelAnimationWithChunks(liveSwarmStats);
  },
  onDownloadComplete: (trigger, torrent) => {
    if (torrent?.infoHash) {
      activeTorrentInfoHash = String(torrent.infoHash).toLowerCase();
    }
    const film = state.activeFilm;
    if (torrent && film) {
      reconcileEscrowWithTorrentMetadata(torrent, film);
    }

    session.downloadCompleted100 = true;
    if (film && session.actualTorrentChk > session.exactConsumedChk) {
      session.exactConsumedChk = session.actualTorrentChk;
      session.exactConsumedXno = chkToXno(session.exactConsumedChk);
      state.sessionSpent = roundExactXno(Math.max(MIN_FLOOR_XNO, session.exactConsumedXno), 10);
      updateScreeningCostDisplay(session);
    }

    if (!film || session.autoSettlementDone || session.settlementInFlight) return;

    const connectedPeers = Math.max(
      Number(torrent?.numPeers) || 0,
      Number(liveSwarmStats.peers) || 0
    );
    const hasUnidentifiedPeers =
      connectedPeers > 0 && getAllVerifiedPeerWallets().length === 0;

    if (hasUnidentifiedPeers && !session.bep10GraceUsed) {
      session.bep10GraceUsed = true;
      clearBep10GraceTimer();
      bep10GraceTimer = setTimeout(() => {
        bep10GraceTimer = null;
        if (state.activeFilm && !session.autoSettlementDone && !session.settlementInFlight) {
          NanFlixP2PLog.info(
            `Bobina completada al 100% (${trigger}). Ejecutando pago automático a nodos...`
          );
          triggerAutoSettlement(state.activeFilm, trigger);
        }
      }, BEP10_GRACE_WINDOW_MS);
      return;
    }

    NanFlixP2PLog.info(
      `Bobina completada al 100% (${trigger}). Ejecutando pago automático a nodos...`
    );
    triggerAutoSettlement(film, trigger);
  },
  onPeerWallet: ({ peerId, wallet }) => {
    NanFlixP2PLog.info(
      `Nodo aportante BEP-10 registrado: ${wallet.slice(0, 14)}... (${String(peerId || "").slice(0, 8)})`
    );
  },
  onStreamError: (msg) => {
    lastStreamError = msg;
  }
});

function handleP2PChunkTransfer(event) {
  const film = state.activeFilm;
  if (!film || closingInProgress) return;

  const detail = event?.detail || {};
  const chunkHash = String(detail.infoHash || "").toLowerCase();
  if (activeTorrentInfoHash && chunkHash && chunkHash !== activeTorrentInfoHash) return;

  const rawDelta = Number(detail.piecesDelta) || 0;
  if (rawDelta <= 0) return;

  if (detail.direction === "upload") {
    rawUploadedPiecesAcc += rawDelta;
    const wholeUp = Math.floor(rawUploadedPiecesAcc);
    if (wholeUp > 0) {
      rawUploadedPiecesAcc -= wholeUp;
      liveSwarmStats.uploadedPieces16KB += wholeUp;
      syncReelAnimationWithChunks(liveSwarmStats);
    }
    return;
  }

  if (detail.direction !== "download") return;

  rawDownloadedPiecesAcc += rawDelta;
  const piecesDelta = Math.floor(rawDownloadedPiecesAcc);
  if (piecesDelta <= 0) return;
  rawDownloadedPiecesAcc -= piecesDelta;

  liveSwarmStats.downloadedPieces16KB += piecesDelta;

  const chkPerPiece = getPieceRateChk(film);
  let deltaChk = piecesDelta * chkPerPiece;

  if (session.preAuthorizedEscrowChk > 0) {
    const remainingChk = Math.max(0, session.preAuthorizedEscrowChk - session.exactConsumedChk);
    if (remainingChk <= 0) {
      syncReelAnimationWithChunks(liveSwarmStats);
      return;
    }
    deltaChk = Math.min(deltaChk, remainingChk);
  }

  if (deltaChk <= 0) return;

  session.exactConsumedChk += deltaChk;
  session.exactConsumedXno = chkToXno(session.exactConsumedChk);
  state.sessionSpent = roundExactXno(Math.max(MIN_FLOOR_XNO, session.exactConsumedXno), 10);

  updateScreeningCostDisplay(session);
  syncReelAnimationWithChunks(liveSwarmStats);
}

function bindP2PChunkListener() {
  if (chunkListenerBound) return;
  chunkListenerBound = true;
  document.addEventListener("nanflix:p2p-chunk", handleP2PChunkTransfer);
}

export function openScreening(filmId) {
  const film = getFilmById(filmId);
  if (!film) {
    alert("La cartelera aún está sincronizando las bobinas verificadas. Intenta de nuevo en unos segundos.");
    return;
  }

  if (!state.identity?.provisioned || !isValidNanoAddress(state.identity.activeNanoAddress)) {
    alert("Activa primero tu credencial y monedero Nano (XNO) en [07] PERFIL para entrar a la función.");
    return;
  }

  const requiredPreAuth = computeRequiredPreAuth(film);
  if (requiredPreAuth.xno > 0 && state.balance < requiredPreAuth.xno) {
    alert(
      `Saldo insuficiente para pre-autorizar el recurso.\nSaldo actual: ${formatChkWithXno(state.balance)}\nRequerido (piso ${MIN_FLOOR_CHK} CHK): ${formatChkWithXno(requiredPreAuth.xno)}`
    );
    openTaquilla();
    return;
  }

  if (state.screeningInterval) {
    clearInterval(state.screeningInterval);
    state.screeningInterval = null;
  }
  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }

  closingInProgress = false;
  lastStreamError = "";
  liveSwarmStats = defaultSwarmStats();
  activeTorrentInfoHash = String(
    film.infoHash || extractInfoHashFromMagnet(film.magnetURI)
  ).toLowerCase();

  bindP2PChunkListener();
  resetSessionState(requiredPreAuth);

  state.balance = roundExactXno(Math.max(0, state.balance - session.preAuthorizedEscrowXno), 12);
  state.activeFilm = film;
  state.activeSession = session;
  state.sessionSettled = false;
  state.sessionSpent = 0;
  state.elapsedSeconds = 0;

  updateBalancesUI();
  updateEscrowStatusUI("ESCROW", session.preAuthorizedEscrowXno);
  updateScreeningCostDisplay(session);

  const split = resolveFilmSplitPolicy(film, state.identity.activeNanoAddress);
  const modeKickerEl = $("screeningModeKicker");
  if (modeKickerEl) {
    const cPct = Number(split.creatorPct ?? (split.mode === "LICENSED" ? 50 : 0));
    const nPct = Number(split.nodesPct ?? (split.mode === "LICENSED" ? 40 : 90));
    const tPct = Number(split.theaterPct ?? 10);
    modeKickerEl.textContent =
      split.mode === "LICENSED"
        ? `SALA LICENCIADA (${cPct}% CREADOR / ${nPct}% NODOS / ${tPct}% TEATRO) // 1 CHK = 16 KB`
        : `SALA LIBRE COMUNITARIA (${nPct}% NODOS / ${tPct}% TEATRO) // 1 CHK = 16 KB`;
  }

  const chkPerPiece = getPieceRateChk(film);
  const fileTotalChk = Number(film.totalChk) || Number(film.totalChunks16KB) * chkPerPiece || 0;

  const titleEl = $("playerTitle");
  if (titleEl) {
    titleEl.textContent =
      fileTotalChk > 0
        ? `${film.title} (${formatChk(fileTotalChk, { compact: true })} · ${formatChk(chkPerPiece)}/16KB)`
        : `${film.title} (${formatChk(chkPerPiece)}/16KB)`;
  }

  if ($("playerAudience")) $("playerAudience").textContent = film.audience + 1;
  if ($("playerProjectionists")) $("playerProjectionists").textContent = film.projectionists;
  if ($("playerElapsed")) $("playerElapsed").textContent = "00:00";

  const modal = $("screeningModal");
  if (modal) {
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  const reelBar = $("reelFramesBar");
  if (reelBar) {
    reelBar.innerHTML = Array.from({ length: 24 }, () => `<div class="reel-frame"></div>`).join("");
  }

  NanFlixP2PLog.info(
    `[TAQUILLA ESCROW] Pre-autorizados ${formatChkWithXno(session.preAuthorizedEscrowXno)} (piso ${MIN_FLOOR_CHK} CHK) antes de conectar al swarm.`
  );

  streamPlayer.attach(film);
  startProjectorCanvasLoop({
    getSwarmStats: () => liveSwarmStats,
    getSession: () => session,
    isVideoRendering: () => streamPlayer.isRendering(),
    getError: () => lastStreamError
  });

  state.screeningInterval = setInterval(() => {
    state.elapsedSeconds += 1;

    const elapsedEl = $("playerElapsed");
    if (elapsedEl) {
      const mins = pad2(Math.floor(state.elapsedSeconds / 60));
      const secs = pad2(Math.floor(state.elapsedSeconds % 60));
      elapsedEl.textContent = `${mins}:${secs}`;
    }

    updateLiveRoomTelemetry(film, liveSwarmStats, getAllVerifiedPeerWallets());
    syncReelAnimationWithChunks(liveSwarmStats);
  }, 1000);
}

export async function closeScreening() {
  if (closingInProgress) return;
  closingInProgress = true;
  clearBep10GraceTimer();

  if (state.screeningInterval) {
    clearInterval(state.screeningInterval);
    state.screeningInterval = null;
  }
  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }

  const finishedFilm = state.activeFilm;

  try {
    if (activeSettlementPromise) {
      await activeSettlementPromise;
    }

    if (finishedFilm && !session.autoSettlementDone) {
      if (session.downloadCompleted100 || session.exactConsumedChk >= MIN_CHAIN_TX_CHK) {
        const result = await triggerAutoSettlement(
          finishedFilm,
          session.downloadCompleted100 ? "DOWNLOAD_COMPLETE" : "EARLY_EXIT"
        );
        if (!result && !session.autoSettlementDone) {
          refundSessionEscrow(session);
        }
      } else {
        refundSessionEscrow(session);
      }
    }

    streamPlayer.detach({ preserveBoothSeeding: Boolean(state.boothActive) });

    if (finishedFilm) {
      state.sessionSettled = false;
      state.sessionSpent = 0;
      resetSessionState();
      syncOnChainNanoBalance({ silent: true });
    }
  } finally {
    state.activeFilm = null;
    state.activeSession = null;
    activeTorrentInfoHash = "";
    lastStreamError = "";
    liveSwarmStats = defaultSwarmStats();
    closingInProgress = false;

    const modal = $("screeningModal");
    if (modal) {
      modal.classList.remove("open");
      modal.setAttribute("aria-hidden", "true");
    }
  }
}

export function bindScreeningEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $("closePlayerBtn")?.addEventListener("click", closeScreening);

  document.addEventListener("click", (e) => {
    const screenTrigger = e.target.closest("[data-screen-id]");
    if (screenTrigger) {
      openScreening(screenTrigger.dataset.screenId);
    }
  });
}