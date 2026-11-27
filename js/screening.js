/* ========================================================================
   NANFLIX // 35MM — SALA DE PROYECCIÓN P2P Y CORTE DE BOLETOS POR CHUNKS (CHK)
   ubicacion: nanflix-pwa/js/screening.js(NO BORRAR)
   ======================================================================== */

import { NANO_CONFIG, CHK_CONFIG } from "./constants.js";
import { state, saveSessionToStorage } from "./state.js";
import {
  $,
  pad2,
  formatXno,
  formatChk,
  formatChkWithXno,
  xnoToChk,
  isValidNanoAddress,
  renderChkIconSvg
} from "./utils.js";
import { getFilmById } from "./catalog.js";
import { updateBalancesUI, addLedgerEntry, openTaquilla, syncOnChainNanoBalance } from "./taquilla.js";
import { streamFilmToVideoElement, PRICE_PER_PIECE, WIRE_CHUNK_BYTES } from "../webtorrent/torrent-control.js";
import { NanFlixP2PLog } from "../webtorrent/console-logs.js";

const MIN_PAYOUT_UNIT_XNO = 0.000001;
const REBUFFER_OVERLAY_DELAY_MS = 450;

let eventsBound = false;
let chunkListenerBound = false;
let activeStreamController = null;
let activeTorrentInfoHash = "";
let liveSwarmStats = {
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
};
let exactSessionSpentXno = 0;
let unsettledSpentXno = 0;
let settlementInFlight = false;
let closingInProgress = false;
let isVideoRendering = false;
let bufferingDebounceTimer = null;
let lastStreamError = "";

function roundExactXno(val, decimals = 10) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function roundChainXno(val) {
  return roundExactXno(val, 6);
}

function extractInfoHashFromMagnet(magnetURI) {
  const match = String(magnetURI || "").match(/btih:([a-fA-F0-9]{40})/i);
  return match ? match[1].toLowerCase() : "";
}

/* ------------------------------------------------------------------------
   1. CONTABILIDAD POR CHUNKS DE 16 KB (EVENTO nanflix:p2p-chunk → CHK / XNO)
   ------------------------------------------------------------------------ */

function syncReelAnimationWithChunks() {
  const downChunks = Number(liveSwarmStats.downloadedPieces16KB || 0);
  const upChunks = Number(liveSwarmStats.uploadedPieces16KB || 0);
  const totalChunks = downChunks + upChunks;
  const progressPct = Number(liveSwarmStats.progress || 0);

  const frames = document.querySelectorAll(".reel-frame");
  if (!frames.length) return;

  const progressFrames = Math.round((progressPct / 100) * frames.length);
  const shutterOffset = totalChunks > 0 ? totalChunks % frames.length : 0;

  frames.forEach((frameEl, idx) => {
    const isBuffered = idx < progressFrames;
    const isActiveTooth = totalChunks > 0 && idx === shutterOffset;
    frameEl.classList.toggle("exposed", isBuffered || isActiveTooth);
  });
}

function updateScreeningCostDisplay() {
  const { creator, seeders, theater } = NANO_CONFIG.revenueSplit;
  const exactChk = xnoToChk(exactSessionSpentXno);
  const visibleSpentXno = roundChainXno(exactSessionSpentXno);

  const spentEl = $("sessionSpentText");
  const creatorsEl = $("splitCreators");
  const boothEl = $("splitBooth");
  const theaterEl = $("splitTheater");

  if (spentEl) {
    spentEl.innerHTML = `${renderChkIconSvg(13)} ${formatChkWithXno(exactSessionSpentXno, { compactChk: true })}`;
    spentEl.title = `${formatChk(exactChk)} (${formatXno(visibleSpentXno, 6)})`;
  }
  if (creatorsEl) {
    creatorsEl.textContent = formatChk(Math.round(exactChk * creator), { compact: true });
  }
  if (boothEl) {
    boothEl.textContent = formatChk(Math.round(exactChk * seeders), { compact: true });
  }
  if (theaterEl) {
    theaterEl.textContent = formatChk(Math.round(exactChk * theater), { compact: true });
  }
}

function handleP2PChunkTransfer(event) {
  const film = state.activeFilm;
  if (!film || closingInProgress) return;

  const detail = event?.detail || {};
  const chunkHash = String(detail.infoHash || "").toLowerCase();

  if (activeTorrentInfoHash && chunkHash && chunkHash !== activeTorrentInfoHash) {
    return;
  }

  const piecesDelta = Number(detail.piecesDelta) || 0;
  if (piecesDelta <= 0) return;

  if (detail.direction === "upload") {
    liveSwarmStats.uploadedPieces16KB = Math.round((liveSwarmStats.uploadedPieces16KB || 0) + piecesDelta);
    syncReelAnimationWithChunks();
    return;
  }

  if (detail.direction !== "download") return;

  liveSwarmStats.downloadedPieces16KB = Math.round((liveSwarmStats.downloadedPieces16KB || 0) + piecesDelta);

  // Tarifa por bloque de 16 KB firmada en el catálogo o tarifa base (1 CHK = 1e-10 XNO)
  const ratePerChunk =
    Number(film.pricePerChunkXno) > 0 ? Number(film.pricePerChunkXno) : PRICE_PER_PIECE || CHK_CONFIG.xnoPerChk;

  let chunkCostXno = roundExactXno(piecesDelta * ratePerChunk, 10);

  // Respetar el tope máximo exactTotalXno si la bobina trae costo total firmado
  const maxTotalXno = Number(film.exactTotalXno);
  if (Number.isFinite(maxTotalXno) && maxTotalXno > 0) {
    const remainingCap = roundExactXno(maxTotalXno - exactSessionSpentXno, 10);
    if (remainingCap <= 0) {
      syncReelAnimationWithChunks();
      return;
    }
    chunkCostXno = Math.min(chunkCostXno, remainingCap);
  }

  if (chunkCostXno <= 0) return;

  // Verificar saldo disponible antes de descontar el bloque descargado
  if (state.balance < chunkCostXno) {
    closeScreening();
    alert(
      "Tu talonario de taquilla llegó a 0 CHK (0.0000 Ӿ). Envía XNO a tu dirección de Taquilla para continuar descargando piezas."
    );
    openTaquilla();
    return;
  }

  state.balance = roundExactXno(Math.max(0, state.balance - chunkCostXno), 10);
  exactSessionSpentXno = roundExactXno(exactSessionSpentXno + chunkCostXno, 10);
  unsettledSpentXno = roundExactXno(unsettledSpentXno + chunkCostXno, 10);
  state.sessionSpent = roundChainXno(exactSessionSpentXno);

  updateBalancesUI();
  updateScreeningCostDisplay();
  syncReelAnimationWithChunks();
}

function bindP2PChunkListener() {
  if (chunkListenerBound) return;
  chunkListenerBound = true;
  document.addEventListener("nanflix:p2p-chunk", handleP2PChunkTransfer);
}

/* ------------------------------------------------------------------------
   2. GESTIÓN DE FLUJO WEBTORRENT Y DESBLOQUEO DE <video>
   ------------------------------------------------------------------------ */

function clearBufferingTimer() {
  if (bufferingDebounceTimer) {
    clearTimeout(bufferingDebounceTimer);
    bufferingDebounceTimer = null;
  }
}

function markVideoAsPlaying() {
  clearBufferingTimer();
  lastStreamError = "";
  isVideoRendering = true;

  const videoEl = $("projectorVideo");
  const canvas = $("projectorCanvas");
  if (videoEl) videoEl.hidden = false;
  if (canvas) canvas.hidden = true;
}

function markVideoAsBuffering({ immediate = false } = {}) {
  const showOverlay = () => {
    isVideoRendering = false;
    const canvas = $("projectorCanvas");
    if (canvas) canvas.hidden = false;
  };

  if (immediate) {
    clearBufferingTimer();
    showOverlay();
    return;
  }

  if (bufferingDebounceTimer || !isVideoRendering) return;
  bufferingDebounceTimer = setTimeout(() => {
    bufferingDebounceTimer = null;
    const videoEl = $("projectorVideo");
    if (videoEl && videoEl.readyState < 3 && !videoEl.paused) {
      showOverlay();
    }
  }, REBUFFER_OVERLAY_DELAY_MS);
}

function bindAutoUnmuteOnUserGesture(videoEl) {
  const modal = $("screeningModal");
  if (!modal || !videoEl) return;

  const unlockAudio = () => {
    if (videoEl && videoEl.muted) {
      videoEl.muted = false;
      videoEl.defaultMuted = false;
      if (videoEl.volume === 0) videoEl.volume = 1;
      NanFlixP2PLog.info("Audio de sala activado tras interacción del espectador.");
    }
    modal.removeEventListener("pointerdown", unlockAudio);
    modal.removeEventListener("keydown", unlockAudio);
  };

  modal.addEventListener("pointerdown", unlockAudio, { once: true });
  modal.addEventListener("keydown", unlockAudio, { once: true });
}

async function ensureVideoPlayback(videoEl) {
  if (!videoEl) return;
  videoEl.hidden = false;
  videoEl.playsInline = true;
  videoEl.preload = "auto";

  try {
    await videoEl.play();
    markVideoAsPlaying();
  } catch (err) {
    NanFlixP2PLog.warn("Autoplay con audio bloqueado por navegador; iniciando proyección silenciada:", err.message);
    videoEl.muted = true;
    try {
      await videoEl.play();
      markVideoAsPlaying();
    } catch (mutedErr) {
      NanFlixP2PLog.warn("El reproductor requiere interacción directa para iniciar:", mutedErr.message);
    }
  }
}

async function attachWebTorrentStream(film) {
  detachWebTorrentStream({ preserveBoothSeeding: true });
  lastStreamError = "";

  const videoEl = $("projectorVideo");
  if (!film?.magnetURI) {
    NanFlixP2PLog.warn("Bobina sin magnetURI; operando sala en modo proyección de archivo.");
    return;
  }

  activeTorrentInfoHash = String(film.infoHash || extractInfoHashFromMagnet(film.magnetURI)).toLowerCase();

  if (videoEl) {
    videoEl.hidden = false;
    videoEl.playsInline = true;
    videoEl.controls = true;
    videoEl.onloadeddata = () => ensureVideoPlayback(videoEl);
    videoEl.oncanplay = markVideoAsPlaying;
    videoEl.onplaying = markVideoAsPlaying;
    videoEl.ontimeupdate = () => {
      if (!isVideoRendering && videoEl.readyState >= 3 && !videoEl.paused) {
        markVideoAsPlaying();
      }
    };
    videoEl.onwaiting = () => markVideoAsBuffering({ immediate: false });
    videoEl.onstalled = () => markVideoAsBuffering({ immediate: false });

    bindAutoUnmuteOnUserGesture(videoEl);
  }

  try {
    activeStreamController = await streamFilmToVideoElement({
      magnetURI: film.magnetURI,
      videoElement: videoEl,
      onReady: (torrent) => {
        if (torrent?.infoHash) {
          activeTorrentInfoHash = String(torrent.infoHash).toLowerCase();
        }
        ensureVideoPlayback(videoEl);
      },
      onStats: (stats) => {
        liveSwarmStats = { ...liveSwarmStats, ...stats };
        updateLiveRoomTelemetry(film);
        syncReelAnimationWithChunks();
      },
      onPeerWallet: ({ wallet }) => {
        NanFlixP2PLog.info(`Proyeccionista enlazado a la sala: ${wallet.slice(0, 14)}...`);
      },
      onError: (err) => {
        lastStreamError = err?.message || "Error de decodificación en reproductor.";
        markVideoAsBuffering({ immediate: true });
      }
    });
  } catch (err) {
    lastStreamError = err?.message || "No se pudo enlazar el flujo P2P.";
    NanFlixP2PLog.warn("No se pudo iniciar flujo P2P de video:", lastStreamError);
  }
}

function detachWebTorrentStream({ preserveBoothSeeding = false } = {}) {
  clearBufferingTimer();
  isVideoRendering = false;
  activeTorrentInfoHash = "";
  lastStreamError = "";

  const videoEl = $("projectorVideo");
  if (videoEl) {
    videoEl.onloadeddata = null;
    videoEl.oncanplay = null;
    videoEl.onplaying = null;
    videoEl.ontimeupdate = null;
    videoEl.onwaiting = null;
    videoEl.onstalled = null;
  }

  const canvas = $("projectorCanvas");
  if (canvas) canvas.hidden = false;

  if (activeStreamController) {
    try {
      activeStreamController.stop({
        destroyIfBoothOff: !preserveBoothSeeding
      });
    } catch (err) {
      NanFlixP2PLog.warn("Aviso al desmontar reproductor P2P:", err.message || err);
    }
    activeStreamController = null;
  }

  liveSwarmStats = {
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
  };
}

function updateLiveRoomTelemetry(film) {
  if (!film) return;
  const livePeers = liveSwarmStats.peers || 0;
  const verifiedWallets = getConnectedBoothPeerWallets();

  const audienceEl = $("playerAudience");
  const projEl = $("playerProjectionists");
  const chunksEl = $("playerChunksStats");
  if (chunksEl) {
    chunksEl.textContent = `↓${liveSwarmStats.downloadedPieces16KB || 0} / ↑${liveSwarmStats.uploadedPieces16KB || 0} CHK`;
  }
  if (audienceEl) {
    audienceEl.textContent = film.audience + 1 + livePeers;
  }
  if (projEl) {
    projEl.textContent = Math.max(film.projectionists, verifiedWallets.length);
  }
}

function getConnectedBoothPeerWallets() {
  const fromController = activeStreamController?.getPeerWallets?.() || liveSwarmStats.peerWallets || [];
  return Array.from(new Set(fromController.filter((addr) => isValidNanoAddress(addr))));
}

/* ------------------------------------------------------------------------
   3. LIQUIDACIÓN REAL ON-CHAIN (60% AUTORES / 30% CABINA / 10% TEATRO)
   ------------------------------------------------------------------------ */

async function settleAccumulatedMicroPayout(film, { forceFinal = false } = {}) {
  if (settlementInFlight || unsettledSpentXno < MIN_PAYOUT_UNIT_XNO) return;

  const amountToSettle = roundChainXno(unsettledSpentXno);
  const residualDustXno = roundExactXno(unsettledSpentXno - amountToSettle, 10);
  const { creator, seeders, theater } = NANO_CONFIG.revenueSplit;

  let creatorShare = roundChainXno(amountToSettle * creator);
  const boothShare = roundChainXno(amountToSettle * seeders);
  const theaterShare = roundChainXno(amountToSettle * theater);

  const peerWallets = getConnectedBoothPeerWallets();
  const recipients = [];

  if (boothShare >= MIN_PAYOUT_UNIT_XNO) {
    if (peerWallets.length > 0) {
      const perPeer = roundChainXno(boothShare / peerWallets.length);
      if (perPeer >= MIN_PAYOUT_UNIT_XNO) {
        let distributedBooth = 0;
        for (const peerAddr of peerWallets) {
          recipients.push({ role: "BOOTH_PEER", address: peerAddr, amountXno: perPeer });
          distributedBooth = roundChainXno(distributedBooth + perPeer);
        }
        const dustRemainder = roundChainXno(boothShare - distributedBooth);
        if (dustRemainder > 0) {
          creatorShare = roundChainXno(creatorShare + dustRemainder);
        }
      } else {
        creatorShare = roundChainXno(creatorShare + boothShare);
      }
    } else {
      creatorShare = roundChainXno(creatorShare + boothShare);
    }
  }

  if (creatorShare >= MIN_PAYOUT_UNIT_XNO && isValidNanoAddress(film.creatorWallet)) {
    recipients.unshift({
      role: "CREATOR",
      address: film.creatorWallet,
      amountXno: creatorShare
    });
  }

  if (theaterShare >= MIN_PAYOUT_UNIT_XNO && isValidNanoAddress(NANO_CONFIG.theaterWallet)) {
    recipients.push({
      role: "THEATER",
      address: NANO_CONFIG.theaterWallet,
      amountXno: theaterShare
    });
  }

  if (!recipients.length) return;

  settlementInFlight = true;
  unsettledSpentXno = Math.max(0, residualDustXno);

  try {
    const seed = state.identity?.sovereign?.nanoSeed;
    const senderAddr = state.identity?.activeNanoAddress;
    const settledChkLabel = formatChkWithXno(amountToSettle, { compactChk: true });
    const totalSessionChkLabel = formatChkWithXno(exactSessionSpentXno || state.sessionSpent, { compactChk: true });

    if (state.identity.mode === "advanced" && seed && typeof window.NanflixWallet?.sendBatchPayout === "function") {
      const txHashes = await window.NanflixWallet.sendBatchPayout({
        seed,
        fromAddress: senderAddr,
        recipients
      });
      const primaryHash = Array.isArray(txHashes) ? txHashes[0] : String(txHashes || "");
      console.info(
        `[NANFLIX XNO/CHK] Liquidación por chunks confirmada (${settledChkLabel} | ${liveSwarmStats.downloadedPieces16KB} piezas 16KB) | Hash: ${primaryHash}`
      );
      if (forceFinal && primaryHash) {
        addLedgerEntry(
          `FUNCIÓN: ${film.title} (${liveSwarmStats.downloadedPieces16KB} CHUNKS)`,
          `-${totalSessionChkLabel}`,
          "out",
          primaryHash
        );
      }
    } else {
      console.info(
        `[NANFLIX XNO/CHK] Corte por chunks registrado (${settledChkLabel} | ${liveSwarmStats.downloadedPieces16KB} piezas 16KB) en cuenta ${senderAddr}.`
      );
      if (forceFinal) {
        addLedgerEntry(
          `FUNCIÓN: ${film.title} (${liveSwarmStats.downloadedPieces16KB} CHUNKS)`,
          `-${totalSessionChkLabel}`,
          "out"
        );
      }
    }
  } catch (err) {
    unsettledSpentXno = roundExactXno(unsettledSpentXno + amountToSettle, 10);
    console.warn("[NANFLIX XNO/CHK] Liquidación diferida por error RPC:", err);
  } finally {
    settlementInFlight = false;
  }
}

/* ------------------------------------------------------------------------
   4. APERTURA, PROYECCIÓN EN VIVO Y CIERRE DE SALA
   ------------------------------------------------------------------------ */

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

  const effectivePieceRate =
    Number(film.pricePerChunkXno) > 0 ? Number(film.pricePerChunkXno) : PRICE_PER_PIECE || CHK_CONFIG.xnoPerChk;

  const filmExactCost = Number(film.exactTotalXno) > 0 ? Number(film.exactTotalXno) : Number(film.visibleTotalXno) || 0;

  const requiredEntryXno =
    effectivePieceRate > 0
      ? Math.min(NANO_CONFIG.minBalanceToPlayXno, Math.max(MIN_PAYOUT_UNIT_XNO, filmExactCost))
      : 0;

  if (requiredEntryXno > 0 && state.balance < requiredEntryXno) {
    alert(
      `Tu saldo actual (${formatChkWithXno(state.balance)}) es inferior al mínimo requerido para esta bobina (${formatChkWithXno(requiredEntryXno)}). Recarga tu dirección en Taquilla.`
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
  bindP2PChunkListener();

  state.activeFilm = film;
  state.sessionSpent = 0;
  state.elapsedSeconds = 0;
  exactSessionSpentXno = 0;
  unsettledSpentXno = 0;

  const visibleRateXno = Number(film.ratePerMin || 0);
  const ratePerMinChk = Number(film.chkPerMin) > 0 ? Number(film.chkPerMin) : xnoToChk(visibleRateXno);

  const titleEl = $("playerTitle");
  if (titleEl) {
    titleEl.textContent =
      visibleRateXno > 0
        ? `${film.title} (${formatChk(ratePerMinChk, { compact: true })}/MIN · ${formatXno(visibleRateXno)}/MIN)`
        : film.title;
  }

  if ($("playerAudience")) $("playerAudience").textContent = film.audience + 1;
  if ($("playerProjectionists")) $("playerProjectionists").textContent = film.projectionists;
  if ($("playerElapsed")) $("playerElapsed").textContent = "00:00";

  updateScreeningCostDisplay();

  const modal = $("screeningModal");
  if (modal) {
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
  }

  const reelBar = $("reelFramesBar");
  if (reelBar) {
    reelBar.innerHTML = Array.from({ length: 24 }, () => `<div class="reel-frame"></div>`).join("");
  }

  attachWebTorrentStream(film);
  startProjectorCanvas();

  const settlementEverySeconds = Math.max(5, Math.round(NANO_CONFIG.settlementIntervalMs / 1000));

  state.screeningInterval = setInterval(() => {
    state.elapsedSeconds += 1;

    const elapsedEl = $("playerElapsed");
    if (elapsedEl) {
      const mins = pad2(Math.floor(state.elapsedSeconds / 60));
      const secs = pad2(state.elapsedSeconds % 60);
      elapsedEl.textContent = `${mins}:${secs}`;
    }

    updateLiveRoomTelemetry(film);
    syncReelAnimationWithChunks();

    if (state.elapsedSeconds % settlementEverySeconds === 0) {
      saveSessionToStorage();
      settleAccumulatedMicroPayout(film, { forceFinal: false });
    }
  }, 1000);
}

export async function closeScreening() {
  if (closingInProgress) return;
  closingInProgress = true;

  if (state.screeningInterval) {
    clearInterval(state.screeningInterval);
    state.screeningInterval = null;
  }
  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }

  const finishedFilm = state.activeFilm;
  const totalSpentExact = exactSessionSpentXno;
  const totalSpentChain = roundChainXno(exactSessionSpentXno);
  const downloadedChunks = liveSwarmStats.downloadedPieces16KB || 0;

  detachWebTorrentStream({ preserveBoothSeeding: false });

  try {
    if (finishedFilm && totalSpentExact > 0) {
      if (unsettledSpentXno >= MIN_PAYOUT_UNIT_XNO) {
        await settleAccumulatedMicroPayout(finishedFilm, { forceFinal: true });
      } else {
        addLedgerEntry(
          `FUNCIÓN: ${finishedFilm.title} (${downloadedChunks} CHUNKS)`,
          `-${formatChkWithXno(totalSpentExact || totalSpentChain, { compactChk: true })}`,
          "out"
        );
      }
      state.sessionSpent = 0;
      exactSessionSpentXno = 0;
      syncOnChainNanoBalance({ silent: true });
    }
  } finally {
    state.activeFilm = null;
    closingInProgress = false;

    const modal = $("screeningModal");
    if (modal) {
      modal.classList.remove("open");
      modal.setAttribute("aria-hidden", "true");
    }
  }
}

/* ------------------------------------------------------------------------
   5. RENDERIZADO DE PROYECTOR 35MM (DIRIGIDO POR CHUNKS DE 16 KB / CHK)
   ------------------------------------------------------------------------ */

function startProjectorCanvas() {
  const canvas = $("projectorCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  function drawFrame() {
    if (!$("screeningModal")?.classList.contains("open")) return;

    if (!isVideoRendering) {
      const downChunks = Number(liveSwarmStats.downloadedPieces16KB || 0);
      const upChunks = Number(liveSwarmStats.uploadedPieces16KB || 0);
      const totalChunks = downChunks + upChunks;
      const peers = Number(liveSwarmStats.peers || 0);
      const bufferedSec = Number(liveSwarmStats.bufferedSeconds || 0);
      const spentChk = xnoToChk(exactSessionSpentXno);

      ctx.fillStyle = "#0b0a09";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = "rgba(234, 230, 223, 0.15)";
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 18, canvas.width - 48, canvas.height - 36);

      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 68, 0, Math.PI * 2);
      ctx.strokeStyle = "#EAE6DF";
      ctx.lineWidth = 3;
      ctx.stroke();

      const angle = ((totalChunks % 24) / 24) * (Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * 68, cy + Math.sin(angle) * 68);
      ctx.strokeStyle = "#00F0FF";
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = "#EAE6DF";
      ctx.font = "bold 15px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        `CHUNKS (${WIRE_CHUNK_BYTES / 1024}KB): ↓${downChunks} / ↑${upChunks} (${formatChk(spentChk, { compact: true })}) | PEERS: ${peers}`,
        cx,
        cy + 98
      );

      ctx.fillStyle = lastStreamError ? "#FF5500" : "rgba(234, 230, 223, 0.7)";
      ctx.font = "12px 'Courier New', monospace";
      const statusText = lastStreamError
        ? `ERROR DE BOBINA: ${lastStreamError.slice(0, 62)}`
        : peers === 0
          ? "ENLAZANDO PROYECCIONISTAS EN SWARM..."
          : `STREAMING P2P: ${liveSwarmStats.progress}% | BÚFER: ${bufferedSec}s (${liveSwarmStats.downloadSpeedKB} KB/s)`;

      ctx.fillText(statusText, cx, cy + 120);
    }

    state.projectorRafId = requestAnimationFrame(drawFrame);
  }

  state.projectorRafId = requestAnimationFrame(drawFrame);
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
