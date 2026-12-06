/* ========================================================================
   NANFLIX // 35MM — SINGLETON DEL CLIENTE WEBTORRENT Y GESTIÓN DE SWARM
   ubicacion: nanflix-pwa/webtorrent/wt-client.js
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, P2P_CONFIG } from "../js/constants.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { bindWireAccountingAndHandshake } from "./wire-accounting.js";

export const WIRE_CHUNK_BYTES = Number(DEDICATED_NODE_CONFIG?.wireChunkBytes) || 16384;
export const PRICE_PER_PIECE = Number(DEDICATED_NODE_CONFIG?.pricePerPieceXno) || 0.0000000001;

const DEFAULT_FALLBACK_TRACKERS = [
  "ws://localhost:8000",
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.webtorrent.dev",
  "wss://tracker.files.fm:7073/announce"
];

const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:global.stun.twilio.com:3478" }
];

const WS_TRACKER_REGEX = /^wss?:\/\/.+/i;
const BTIH_PARAM_REGEX = /xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})/i;
const HEX_40_REGEX = /^[a-f0-9]{40}$/i;
const BASE32_32_REGEX = /^[a-z2-7]{32}$/i;
const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

function isValidWsTrackerUrl(url) {
  return WS_TRACKER_REGEX.test(String(url || "").trim());
}

function readPreferredTrackerOverride() {
  if (typeof localStorage === "undefined") return "";
  try {
    const direct = localStorage.getItem("nanflix_preferred_tracker");
    if (isValidWsTrackerUrl(direct)) return String(direct).trim();

    const rawSettings = localStorage.getItem("nanflix_35mm_settings_v1");
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (isValidWsTrackerUrl(parsed?.preferredTracker)) {
        return String(parsed.preferredTracker).trim();
      }
    }
  } catch (_) {}
  return "";
}

function buildActiveTrackers() {
  const configured =
    Array.isArray(P2P_CONFIG?.trackers) && P2P_CONFIG.trackers.length > 0
      ? P2P_CONFIG.trackers.filter((u) => !/tracker\.btorrent\.xyz/i.test(String(u)))
      : DEFAULT_FALLBACK_TRACKERS;

  const preferredOverride = readPreferredTrackerOverride();
  const dedicatedUrl =
    DEDICATED_NODE_CONFIG?.enabled && DEDICATED_NODE_CONFIG?.trackerWsUrl
      ? String(DEDICATED_NODE_CONFIG.trackerWsUrl).trim()
      : "";

  const rawList = [preferredOverride, dedicatedUrl, ...configured];
  return Array.from(
    new Set(
      rawList
        .map((u) => String(u || "").trim())
        .filter((u) => isValidWsTrackerUrl(u))
    )
  );
}

export const ACTIVE_TRACKERS = buildActiveTrackers();
export const VIDEO_FILE_REGEX = /\.(mp4|webm|mkv|m4v|ogg|mov)$/i;

function base32ToHex(base32Str) {
  const clean = String(base32Str || "").trim().toLowerCase().replace(/=+$/, "");
  if (!BASE32_32_REGEX.test(clean)) return "";

  let bits = 0;
  let value = 0;
  let hex = "";

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) return "";
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      hex += ((value >>> bits) & 0xff).toString(16).padStart(2, "0");
    }
  }

  return HEX_40_REGEX.test(hex) ? hex.toLowerCase() : "";
}

export function extractNormalizedInfoHash(magnetOrHash) {
  const str = String(magnetOrHash || "").trim();
  if (!str) return "";
  if (HEX_40_REGEX.test(str)) return str.toLowerCase();
  if (BASE32_32_REGEX.test(str)) return base32ToHex(str);

  const match = str.match(BTIH_PARAM_REGEX);
  if (!match) return "";

  const token = match[1].toLowerCase();
  return HEX_40_REGEX.test(token) ? token : base32ToHex(token);
}

// Registro en memoria de peers y bloques de 16 KB por infoHash (preservado entre cargas)
export const torrentPeerRegistry =
  typeof window !== "undefined" && window.torrentPeerWallets instanceof Map
    ? window.torrentPeerWallets
    : new Map();

if (typeof window !== "undefined") {
  window.torrentPeerWallets = torrentPeerRegistry;
}

function attachPtqviWireOnce(torrent) {
  if (!torrent || torrent.destroyed || torrent._nanflixAccountingBound) return;
  try {
    bindWireAccountingAndHandshake(torrent);
  } catch (err) {
    NanFlixP2PLog.warn("No se pudo adjuntar extensión BEP-10 al torrent:", err?.message || err);
  }
}

/**
 * Re-anuncia wallet Nano y huella PGP en todos los wires WebRTC activos
 * cuando el usuario desbloquea o cambia su identidad en sesión.
 */
export function announceCredentialsOnActiveSwarms() {
  if (typeof window === "undefined") return 0;
  const client = window.nanflixTorrentClient || window.wtClient;
  if (!client || client.destroyed || !Array.isArray(client.torrents)) return 0;

  let announcedWires = 0;
  for (const torrent of client.torrents) {
    if (!torrent || torrent.destroyed) continue;
    attachPtqviWireOnce(torrent);
    if (!Array.isArray(torrent.wires)) continue;

    for (const wire of torrent.wires) {
      if (!wire || wire.destroyed) continue;
      if (typeof wire.nanflixAnnounceCredentials === "function") {
        wire.nanflixAnnounceCredentials();
        announcedWires += 1;
      }
    }
  }
  return announcedWires;
}

function bindGlobalIdentitySyncOnce() {
  if (typeof window === "undefined" || window.__nanflixWtIdentitySyncBound) return;
  window.__nanflixWtIdentitySyncBound = true;

  const events = [
    "nanflix:identity-updated",
    "nanflix:identity-changed",
    "nanflix:wallet-unlocked",
    "nanflix:pgp-unlocked"
  ];
  for (const evtName of events) {
    window.addEventListener(evtName, () => {
      announceCredentialsOnActiveSwarms();
    });
    if (typeof document !== "undefined") {
      document.addEventListener(evtName, () => {
        announceCredentialsOnActiveSwarms();
      });
    }
  }
}

export function getOrCreateTorrentClient() {
  if (typeof window === "undefined") return null;

  bindGlobalIdentitySyncOnce();

  const existing = window.nanflixTorrentClient || window.wtClient;
  if (existing && !existing.destroyed) {
    window.nanflixTorrentClient = existing;
    window.wtClient = existing;
    if (Array.isArray(existing.torrents)) {
      existing.torrents.forEach(attachPtqviWireOnce);
    }
    return existing;
  }

  const isWebRTCSupported = Boolean(
    window.RTCPeerConnection || window.webkitRTCPeerConnection || window.mozRTCPeerConnection
  );

  if (!isWebRTCSupported || typeof window.WebTorrent !== "function") {
    NanFlixP2PLog.warn("WebRTC o window.WebTorrent aún no disponibles en el ámbito global.");
    return null;
  }

  const iceServers =
    Array.isArray(DEDICATED_NODE_CONFIG?.iceServers) && DEDICATED_NODE_CONFIG.iceServers.length > 0
      ? DEDICATED_NODE_CONFIG.iceServers
      : Array.isArray(P2P_CONFIG?.iceServers) && P2P_CONFIG.iceServers.length > 0
        ? P2P_CONFIG.iceServers
        : DEFAULT_ICE_SERVERS;

  const client = new window.WebTorrent({
    tracker: {
      announce: ACTIVE_TRACKERS,
      rtcConfig: { iceServers }
    }
  });

  // Garantiza que TODO torrent añadido o sembrado (creador o espectador) anuncie PGP + XNO
  client.on("torrent", (torrent) => {
    attachPtqviWireOnce(torrent);
  });

  client.on("error", (err) => {
    NanFlixP2PLog.error("Error crítico en motor P2P:", err?.message || err);
    if (client.destroyed) {
      if (window.nanflixTorrentClient === client) window.nanflixTorrentClient = null;
      if (window.wtClient === client) window.wtClient = null;
    }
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
  if (direct && !direct.destroyed) return direct;

  const hash = extractNormalizedInfoHash(magnetOrHash);
  if (!hash) return null;

  const byHash = client.get(hash);
  if (byHash && !byHash.destroyed) return byHash;

  if (Array.isArray(client.torrents)) {
    const matched = client.torrents.find(
      (t) => t && !t.destroyed && String(t.infoHash || "").toLowerCase() === hash
    );
    if (matched) return matched;
  }

  return null;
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

  if (!existing || existing.destroyed) return false;

  try {
    if (Array.isArray(existing.files)) {
      existing.files.forEach((file) => {
        try {
          file.deselect?.();
        } catch (_) {}
      });
    }
    if (Array.isArray(existing.pieces) && existing.pieces.length > 0 && typeof existing.deselect === "function") {
      try {
        existing.deselect(0, existing.pieces.length - 1, false);
      } catch (_) {}
    }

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

export function getSwarmPeerSnapshot(magnetOrHash) {
  const hash = extractNormalizedInfoHash(magnetOrHash);
  if (!hash) return [];
  const peersMap = torrentPeerRegistry.get(hash);
  if (!(peersMap instanceof Map)) return [];
  return Array.from(peersMap.entries()).map(([peerId, stats]) => ({
    peerId,
    ...stats
  }));
}