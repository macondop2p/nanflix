/* ========================================================================
   NANFLIX // 35MM — MODO CABINA / PROYECCIONISTA Y TELEMETRÍA GLOBAL
   ubicacion: nanflix-pwa/webtorrent/booth-telemetry.js
   ======================================================================== */

import { state } from "../js/state.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { getOrCreateTorrentClient } from "./wt-client.js";

export function setBoothSeedingState(active) {
  const client = getOrCreateTorrentClient();
  if (!client) return;

  for (const torrent of client.torrents) {
    if (active) {
      if (torrent.paused) torrent.resume();
    } else if (!state.activeFilm || torrent.magnetURI !== state.activeFilm.magnetURI) {
      torrent.pause();
    }
  }

  NanFlixP2PLog.info(
    active
      ? `Cabina activa: sembrando ${client.torrents.length} rollo(s) en la red.`
      : "Cabina en espera: siembra pausada para rollos fuera de sala."
  );
}

export function getGlobalSwarmTelemetry() {
  const client = window.nanflixTorrentClient || window.wtClient;
  if (!client || client.destroyed) {
    return {
      initialized: false,
      activeTorrents: 0,
      totalPeers: 0,
      downloadSpeedKB: 0,
      uploadSpeedKB: 0,
      ratio: 0
    };
  }

  const totalPeers = client.torrents.reduce((acc, t) => acc + (t.numPeers || 0), 0);

  return {
    initialized: true,
    activeTorrents: client.torrents.length,
    totalPeers,
    downloadSpeedKB: Number((client.downloadSpeed / 1024).toFixed(1)),
    uploadSpeedKB: Number((client.uploadSpeed / 1024).toFixed(1)),
    ratio: Number((client.ratio || 0).toFixed(2))
  };
}