/* ========================================================================
   NANFLIX // 35MM — SINGLETON DEL CLIENTE WEBTORRENT Y GESTIÓN DE SWARM
   ubicacion: nanflix-pwa/webtorrent/wt-client.js
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, P2P_CONFIG } from "../js/constants.js";
import { NanFlixP2PLog } from "./console-logs.js";

export const WIRE_CHUNK_BYTES = DEDICATED_NODE_CONFIG?.wireChunkBytes || 16384;
export const PRICE_PER_PIECE = DEDICATED_NODE_CONFIG?.pricePerPieceXno || 0.0000000001;

export const ACTIVE_TRACKERS = Array.isArray(P2P_CONFIG?.trackers) && P2P_CONFIG.trackers.length > 0
  ? [...P2P_CONFIG.trackers]
  : [
      "ws://localhost:8000",
      "wss://tracker.openwebtorrent.com",
      "wss://tracker.btorrent.xyz",
      "wss://tracker.webtorrent.dev",
      "wss://tracker.files.fm:7073/announce"
    ];

export const VIDEO_FILE_REGEX = /\.(mp4|webm|mkv|m4v|ogg|mov)$/i;

// Registro en memoria de peers y bloques de 16 KB por infoHash
export const torrentPeerRegistry = new Map();
window.torrentPeerWallets = torrentPeerRegistry;

export function getOrCreateTorrentClient() {
  const existing = window.nanflixTorrentClient || window.wtClient;
  if (existing && !existing.destroyed) {
    window.nanflixTorrentClient = existing;
    window.wtClient = existing;
    return existing;
  }

  const isWebRTCSupported =
    typeof window !== "undefined" &&
    !!(window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection);

  if (!isWebRTCSupported || typeof window.WebTorrent !== "function") {
    NanFlixP2PLog.warn("WebRTC o window.WebTorrent aún no disponibles en el ámbito global.");
    return null;
  }

  const client = new window.WebTorrent();

  client.on("error", err => {
    NanFlixP2PLog.error("Error crítico en motor P2P:", err?.message || err);
  });

  window.nanflixTorrentClient = client;
  window.wtClient = client;
  NanFlixP2PLog.info(`Motor WebTorrent inicializado (Tracker primario: ${ACTIVE_TRACKERS[0]}).`);
  return client;
}

export function getActiveTorrent(magnetOrHash) {
  const client = getOrCreateTorrentClient();
  if (!client || !magnetOrHash) return null;
  return client.get(magnetOrHash) || null;
}

export function removeTorrentByMagnet(magnetOrHash, { destroyStore = false } = {}) {
  const client = getOrCreateTorrentClient();
  if (!client || !magnetOrHash) return false;

  const existing = client.get(magnetOrHash);
  if (!existing) return false;

  if (existing.infoHash) {
    torrentPeerRegistry.delete(existing.infoHash);
  }

  try {
    client.remove(magnetOrHash, { destroyStore }, err => {
      if (err) {
        NanFlixP2PLog.warn("Aviso al retirar rollo del swarm:", err.message || err);
      } else {
        NanFlixP2PLog.info(`Rollo retirado del swarm (${String(magnetOrHash).slice(0, 28)}...).`);
      }
    });
    return true;
  } catch (err) {
    NanFlixP2PLog.warn("Fallo retirando torrent:", err.message || err);
    return false;
  }
}