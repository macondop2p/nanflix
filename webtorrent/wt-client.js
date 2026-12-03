/* ========================================================================
   NANFLIX // 35MM — SINGLETON DEL CLIENTE WEBTORRENT Y GESTIÓN DE SWARM
   ubicacion: nanflix-pwa/webtorrent/wt-client.js
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, P2P_CONFIG } from "../js/constants.js";
import { NanFlixP2PLog } from "./console-logs.js";

export const WIRE_CHUNK_BYTES = Number(DEDICATED_NODE_CONFIG?.wireChunkBytes) || 16384;
export const PRICE_PER_PIECE = Number(DEDICATED_NODE_CONFIG?.pricePerPieceXno) || 0.0000000001;

const DEFAULT_FALLBACK_TRACKERS = [
  "ws://localhost:8000",
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.btorrent.xyz",
  "wss://tracker.webtorrent.dev",
  "wss://tracker.files.fm:7073/announce"
];

function buildActiveTrackers() {
  const configured = Array.isArray(P2P_CONFIG?.trackers) && P2P_CONFIG.trackers.length > 0
    ? P2P_CONFIG.trackers
    : DEFAULT_FALLBACK_TRACKERS;

  const dedicatedUrl =
    DEDICATED_NODE_CONFIG?.enabled && DEDICATED_NODE_CONFIG?.trackerWsUrl
      ? String(DEDICATED_NODE_CONFIG.trackerWsUrl).trim()
      : "";

  const rawList = dedicatedUrl ? [dedicatedUrl, ...configured] : [...configured];
  return Array.from(new Set(rawList.map((u) => String(u || "").trim()).filter(Boolean)));
}

export const ACTIVE_TRACKERS = buildActiveTrackers();
export const VIDEO_FILE_REGEX = /\.(mp4|webm|mkv|m4v|ogg|mov)$/i;

const BTIH_HEX_REGEX = /xt=urn:btih:([a-f0-9]{40})/i;
const HEX_40_REGEX = /^[a-f0-9]{40}$/i;

function extractNormalizedInfoHash(magnetOrHash) {
  const str = String(magnetOrHash || "").trim();
  if (!str) return "";
  if (HEX_40_REGEX.test(str)) return str.toLowerCase();
  const match = str.match(BTIH_HEX_REGEX);
  return match ? match[1].toLowerCase() : "";
}

// Registro en memoria de peers y bloques de 16 KB por infoHash (preservado entre cargas)
export const torrentPeerRegistry =
  typeof window !== "undefined" && window.torrentPeerWallets instanceof Map
    ? window.torrentPeerWallets
    : new Map();

if (typeof window !== "undefined") {
  window.torrentPeerWallets = torrentPeerRegistry;
}

export function getOrCreateTorrentClient() {
  if (typeof window === "undefined") return null;

  const existing = window.nanflixTorrentClient || window.wtClient;
  if (existing && !existing.destroyed) {
    window.nanflixTorrentClient = existing;
    window.wtClient = existing;
    return existing;
  }

  const isWebRTCSupported = Boolean(
    window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection
  );

  if (!isWebRTCSupported || typeof window.WebTorrent !== "function") {
    NanFlixP2PLog.warn("WebRTC o window.WebTorrent aún no disponibles en el ámbito global.");
    return null;
  }

  const client = new window.WebTorrent({
    tracker: {
      announce: ACTIVE_TRACKERS
    }
  });

  client.on("error", (err) => {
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

  const direct = client.get(magnetOrHash);
  if (direct) return direct;

  const hash = extractNormalizedInfoHash(magnetOrHash);
  return hash ? client.get(hash) || null : null;
}

export function removeTorrentByMagnet(magnetOrHash, { destroyStore = false } = {}) {
  const client = getOrCreateTorrentClient();
  if (!client || !magnetOrHash) return false;

  const existing = getActiveTorrent(magnetOrHash);
  const hash = existing?.infoHash
    ? String(existing.infoHash).toLowerCase()
    : extractNormalizedInfoHash(magnetOrHash);

  if (hash) {
    torrentPeerRegistry.delete(hash);
  }

  if (!existing) return false;

  try {
    client.remove(existing, { destroyStore }, (err) => {
      if (err) {
        NanFlixP2PLog.warn("Aviso al retirar rollo del swarm:", err.message || err);
      } else {
        NanFlixP2PLog.info(`Rollo retirado del swarm (${(hash || String(magnetOrHash)).slice(0, 28)}...).`);
      }
    });
    return true;
  } catch (err) {
    NanFlixP2PLog.warn("Fallo retirando torrent:", err.message || err);
    return false;
  }
}