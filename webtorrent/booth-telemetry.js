/* ========================================================================
   NANFLIX // 35MM — MODO CABINA / PROYECCIONISTA Y TELEMETRÍA GLOBAL
   ubicacion: nanflix-pwa/webtorrent/booth-telemetry.js
   ======================================================================== */

import { state } from "../js/state.js";
import { NanFlixP2PLog } from "./console-logs.js";
import {
  WIRE_CHUNK_BYTES,
  extractNormalizedInfoHash,
  getOrCreateTorrentClient
} from "./wt-client.js";

let identityListenerBound = false;

function getExistingTorrentClient() {
  if (typeof window === "undefined") return null;
  const candidate = window.nanflixTorrentClient || window.wtClient || null;
  return candidate && !candidate.destroyed ? candidate : null;
}

function isActiveScreeningTorrent(torrent) {
  const activeFilm = state.activeFilm;
  if (!activeFilm || !torrent) return false;

  if (activeFilm.magnetURI && torrent.magnetURI === activeFilm.magnetURI) {
    return true;
  }

  const activeHash = extractNormalizedInfoHash(activeFilm.magnetURI || activeFilm.infoHash);
  const torrentHash = String(torrent.infoHash || "").trim().toLowerCase();
  return Boolean(activeHash && torrentHash && activeHash === torrentHash);
}

function announceBoothCredentialsOnAllWires(client) {
  if (!client) return;
  const torrents = Array.isArray(client.torrents)
    ? client.torrents.filter((t) => t && !t.destroyed)
    : [];

  for (const torrent of torrents) {
    if (!Array.isArray(torrent.wires)) continue;
    for (const wire of torrent.wires) {
      try {
        wire?.nanflixAnnounceCredentials?.();
      } catch (_) {}
    }
  }
}

function ensureIdentitySyncListener() {
  if (identityListenerBound || typeof document === "undefined") return;
  identityListenerBound = true;

  document.addEventListener("nanflix:identity-updated", () => {
    if (!state.boothActive) return;
    const client = getExistingTorrentClient();
    announceBoothCredentialsOnAllWires(client);
  });
}

export function setBoothSeedingState(active) {
  ensureIdentitySyncListener();

  const isBoothActive = Boolean(active);
  state.boothActive = isBoothActive;

  const client = isBoothActive ? getOrCreateTorrentClient() : getExistingTorrentClient();
  if (!client) return;

  const torrents = Array.isArray(client.torrents)
    ? client.torrents.filter((t) => t && !t.destroyed)
    : [];

  for (const torrent of torrents) {
    if (isBoothActive) {
      if (torrent.paused && typeof torrent.resume === "function") {
        try {
          torrent.resume();
        } catch (_) {}
      }
      if (Array.isArray(torrent.wires)) {
        for (const wire of torrent.wires) {
          try {
            wire?.nanflixAnnounceCredentials?.();
          } catch (_) {}
        }
      }
    } else if (!isActiveScreeningTorrent(torrent) && typeof torrent.pause === "function") {
      try {
        torrent.pause();
      } catch (_) {}
    }
  }

  NanFlixP2PLog.info(
    isBoothActive
      ? `Cabina activa: sembrando ${torrents.length} rollo(s) en la red.`
      : "Cabina en espera: siembra pausada para rollos fuera de sala."
  );
}

export function getGlobalSwarmTelemetry() {
  const client = getExistingTorrentClient();

  if (!client) {
    return {
      initialized: false,
      boothActive: Boolean(state.boothActive),
      activeTorrents: 0,
      totalPeers: 0,
      uploadedChunks16KB: 0,
      downloadSpeedKB: 0,
      uploadSpeedKB: 0,
      ratio: 0
    };
  }

  const torrents = Array.isArray(client.torrents)
    ? client.torrents.filter((t) => t && !t.destroyed)
    : [];

  let totalPeers = 0;
  let totalUploaded = 0;
  let totalDownloaded = 0;
  let totalDownSpeed = 0;
  let totalUpSpeed = 0;

  for (const t of torrents) {
    totalPeers += Number(t.numPeers) || 0;
    totalUploaded += Number(t.uploaded) || 0;
    totalDownloaded += Number(t.downloaded) || 0;
    totalDownSpeed += Number(t.downloadSpeed) || 0;
    totalUpSpeed += Number(t.uploadSpeed) || 0;
  }

  const uploaded = totalUploaded > 0 ? totalUploaded : Number(client.uploaded) || 0;
  const downloaded = totalDownloaded > 0 ? totalDownloaded : Number(client.downloaded) || 0;
  const downSpeedBytes = totalDownSpeed > 0 ? totalDownSpeed : Number(client.downloadSpeed) || 0;
  const upSpeedBytes = totalUpSpeed > 0 ? totalUpSpeed : Number(client.uploadSpeed) || 0;

  let ratio = 0;
  if (downloaded > 0) {
    ratio = uploaded / downloaded;
  } else if (Number.isFinite(client.ratio) && client.ratio >= 0) {
    ratio = client.ratio;
  }

  return {
    initialized: true,
    boothActive: Boolean(state.boothActive),
    activeTorrents: torrents.length,
    totalPeers,
    uploadedChunks16KB: Math.floor(uploaded / (WIRE_CHUNK_BYTES || 16384)),
    downloadSpeedKB: Number((downSpeedBytes / 1024).toFixed(1)),
    uploadSpeedKB: Number((upSpeedBytes / 1024).toFixed(1)),
    ratio: Number(ratio.toFixed(2))
  };
}