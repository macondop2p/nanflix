/* ========================================================================
   NANFLIX // 35MM — MODO CABINA / PROYECCIONISTA Y TELEMETRÍA GLOBAL
   ubicacion: nanflix-pwa/webtorrent/booth-telemetry.js
   ======================================================================== */

import { state } from "../js/state.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { extractNormalizedInfoHash, getOrCreateTorrentClient } from "./wt-client.js";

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

export function setBoothSeedingState(active) {
  const isBoothActive = Boolean(active);
  state.boothActive = isBoothActive;

  const client = getOrCreateTorrentClient();
  if (!client) return;

  const torrents = Array.isArray(client.torrents) ? client.torrents : [];

  for (const torrent of torrents) {
    if (!torrent || torrent.destroyed) continue;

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
  const client =
    typeof window !== "undefined" ? window.nanflixTorrentClient || window.wtClient : null;

  if (!client || client.destroyed) {
    return {
      initialized: false,
      boothActive: Boolean(state.boothActive),
      activeTorrents: 0,
      totalPeers: 0,
      downloadSpeedKB: 0,
      uploadSpeedKB: 0,
      ratio: 0
    };
  }

  const torrents = Array.isArray(client.torrents)
    ? client.torrents.filter((t) => t && !t.destroyed)
    : [];

  const totalPeers = torrents.reduce((acc, t) => acc + (Number(t.numPeers) || 0), 0);
  const uploaded = Number(client.torrentUpload || client.uploaded || 0);
  const downloaded = Number(client.torrentDownload || client.downloaded || 0);

  let ratio = 0;
  if (Number.isFinite(client.ratio) && client.ratio >= 0) {
    ratio = client.ratio;
  } else if (downloaded > 0) {
    ratio = uploaded / downloaded;
  }

  return {
    initialized: true,
    boothActive: Boolean(state.boothActive),
    activeTorrents: torrents.length,
    totalPeers,
    downloadSpeedKB: Number(((Number(client.downloadSpeed) || 0) / 1024).toFixed(1)),
    uploadSpeedKB: Number(((Number(client.uploadSpeed) || 0) / 1024).toFixed(1)),
    ratio: Number(ratio.toFixed(2))
  };
}