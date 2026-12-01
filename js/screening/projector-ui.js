/* ========================================================================
   NANFLIX // 35MM — INTERFAZ DE TAQUILLA EN SALA, TELEMETRÍA Y CANVAS 35MM
   ubicacion: nanflix-pwa/js/screening/projector-ui.js
   ======================================================================== */

import { state } from "../state.js";
import {
  $,
  formatChk,
  formatChkWithXno,
  normalizeNanoAddress,
  isValidNanoAddress,
  renderChkIconSvg
} from "../utils.js";
import { WIRE_CHUNK_BYTES } from "../../webtorrent/torrent-control.js";
import {
  MIN_FLOOR_CHK,
  deciChkToXno,
  chkToXno,
  resolveFilmSplitPolicy
} from "./accounting.js";

export function updateEscrowStatusUI(statusMode, preAuthorizedEscrowXno) {
  const kickerEl = $("escrowStatusKicker");
  const stubEl = $("settlementBadgeStub");
  if (!kickerEl || !stubEl) return;

  if (statusMode === "SETTLED") {
    kickerEl.textContent = "✔ LIQUIDADO ON-CHAIN AUTOMÁTICAMENTE";
    stubEl.textContent = "PAGADO";
  } else if (statusMode === "SETTLING") {
    kickerEl.textContent = "FIRMANDO BLOQUES SEND EN RED NANO...";
    stubEl.textContent = "RPC...";
  } else {
    kickerEl.textContent = `PRE-AUTORIZADO: ${formatChkWithXno(preAuthorizedEscrowXno, { compactChk: true })} (PISO ${MIN_FLOOR_CHK} CHK)`;
    stubEl.textContent = "ESCROW";
  }
}

export function updateScreeningCostDisplay(session) {
  const film = state.activeFilm;
  const senderAddr = normalizeNanoAddress(state.identity?.activeNanoAddress);
  const split = resolveFilmSplitPolicy(film, senderAddr);

  const creatorLabelEl = $("splitCreatorsLabel");
  const boothLabelEl = $("splitBoothLabel");
  const theaterLabelEl = $("splitTheaterLabel");

  if (creatorLabelEl) {
    creatorLabelEl.textContent =
      split.mode === "LICENSED"
        ? "CREADORES Y AUTORES (50%)"
        : "LICENCIA LIBRE COMUNITARIA (0%)";
  }
  if (boothLabelEl) {
    boothLabelEl.textContent =
      split.mode === "LICENSED"
        ? "NODOS P2P APORTANTES (40%)"
        : "NODOS P2P APORTANTES (90%)";
  }
  if (theaterLabelEl) {
    theaterLabelEl.textContent = "TEATRO, VITRINAS Y PÁGINA (10%)";
  }

  const hasActivity = session.exactConsumedChk > 0 || session.autoSettlementDone;
  const billableChk = hasActivity ? Math.max(MIN_FLOOR_CHK, Math.round(session.exactConsumedChk)) : 0;
  const billableXno = chkToXno(billableChk);

  // Misma aritmética entera en deci-CHK que settlement.js para evitar discrepancias de redondeo
  const totalDeciChk = billableChk * 10;
  const creatorDeciChk = Math.floor(totalDeciChk * split.creator);
  const theaterDeciChk = Math.floor(totalDeciChk * split.theater);
  const nodesDeciChk = Math.max(0, totalDeciChk - creatorDeciChk - theaterDeciChk);

  const creatorXno = deciChkToXno(creatorDeciChk);
  const nodesXno = deciChkToXno(nodesDeciChk);
  const theaterXno = deciChkToXno(theaterDeciChk);

  const spentEl = $("sessionSpentText");
  const creatorsEl = $("splitCreators");
  const boothEl = $("splitBooth");
  const theaterEl = $("splitTheater");

  if (spentEl) {
    spentEl.innerHTML = `${renderChkIconSvg(13)} ${formatChkWithXno(billableXno, { compactChk: true })}`;
    spentEl.title = `Chunks reales: ${formatChk(session.exactConsumedChk)} | Cobro efectivo (piso ${MIN_FLOOR_CHK} CHK): ${formatChk(billableChk)} | Escrow: ${formatChkWithXno(session.preAuthorizedEscrowXno)}`;
  }
  if (creatorsEl) {
    creatorsEl.textContent = formatChkWithXno(creatorXno, { compactChk: true });
  }
  if (boothEl) {
    boothEl.textContent = formatChkWithXno(nodesXno, { compactChk: true });
  }
  if (theaterEl) {
    theaterEl.textContent = formatChkWithXno(theaterXno, { compactChk: true });
  }
}

export function syncReelAnimationWithChunks(swarmStats) {
  const reelBar = $("reelFramesBar");
  if (!reelBar) return;

  const frames = reelBar.children;
  const count = frames.length;
  if (!count) return;

  const downChunks = Number(swarmStats.downloadedPieces16KB || 0);
  const upChunks = Number(swarmStats.uploadedPieces16KB || 0);
  const totalChunks = downChunks + upChunks;
  const progressPct = Number(swarmStats.progress || 0);

  const progressFrames = Math.round((progressPct / 100) * count);
  const shutterOffset = totalChunks > 0 ? totalChunks % count : 0;

  for (let idx = 0; idx < count; idx += 1) {
    const isBuffered = idx < progressFrames;
    const isActiveTooth = totalChunks > 0 && idx === shutterOffset;
    frames[idx].classList.toggle("exposed", isBuffered || isActiveTooth);
  }
}

export function updateLiveRoomTelemetry(film, swarmStats, controllerWallets = []) {
  if (!film) return;
  const livePeers = swarmStats.peers || 0;
  const verifiedWallets = Array.from(
    new Set(
      [...(controllerWallets || []), ...(swarmStats.peerWallets || [])]
        .map(normalizeNanoAddress)
        .filter(addr => isValidNanoAddress(addr))
    )
  );

  const audienceEl = $("playerAudience");
  const projEl = $("playerProjectionists");
  const chunksEl = $("playerChunksStats");

  if (chunksEl) {
    chunksEl.textContent = `↓${swarmStats.downloadedPieces16KB || 0} / ↑${swarmStats.uploadedPieces16KB || 0} CHK`;
  }
  if (audienceEl) {
    audienceEl.textContent = film.audience + 1 + livePeers;
  }
  if (projEl) {
    projEl.textContent = Math.max(film.projectionists, verifiedWallets.length);
  }
}

export function startProjectorCanvasLoop({ getSwarmStats, getSession, isVideoRendering, getError }) {
  const canvas = $("projectorCanvas");
  if (!canvas) return;

  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }

  const ctx = canvas.getContext("2d");

  function drawFrame() {
    if (!$("screeningModal")?.classList.contains("open")) {
      state.projectorRafId = null;
      return;
    }

    if (!isVideoRendering()) {
      const stats = getSwarmStats();
      const session = getSession();
      const lastError = getError();

      const downChunks = Number(stats.downloadedPieces16KB || 0);
      const upChunks = Number(stats.uploadedPieces16KB || 0);
      const totalChunks = downChunks + upChunks;
      const peers = Number(stats.peers || 0);
      const bufferedSec = Number(stats.bufferedSeconds || 0);
      const hasActivity = session.exactConsumedChk > 0 || session.autoSettlementDone;
      const effectiveDisplayChk = hasActivity
        ? Math.max(MIN_FLOOR_CHK, Math.round(session.exactConsumedChk))
        : 0;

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
        `CHUNKS (${WIRE_CHUNK_BYTES / 1024}KB): ↓${downChunks} / ↑${upChunks} (${formatChk(effectiveDisplayChk, { compact: true })}) | PEERS: ${peers}`,
        cx,
        cy + 98
      );

      ctx.fillStyle = lastError ? "#FF5500" : "rgba(234, 230, 223, 0.7)";
      ctx.font = "12px 'Courier New', monospace";
      const statusText = lastError
        ? `ERROR DE BOBINA: ${lastError.slice(0, 62)}`
        : Number(stats.progress) >= 100
          ? "BOBINA LISTA AL 100% // SINCRONIZANDO DECODIFICADOR..."
          : peers === 0
            ? "ENLAZANDO PROYECCIONISTAS EN SWARM..."
            : `STREAMING P2P: ${stats.progress}% | BÚFER: ${bufferedSec}s (${stats.downloadSpeedKB} KB/s)`;

      ctx.fillText(statusText, cx, cy + 120);
    }

    state.projectorRafId = requestAnimationFrame(drawFrame);
  }

  state.projectorRafId = requestAnimationFrame(drawFrame);
}