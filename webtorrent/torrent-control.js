/* ========================================================================
   NANFLIX // 35MM — FACHADA DEL MOTOR WEBTORRENT + STREAMING PROGRESIVO
   ubicacion: nanflix-pwa/webtorrent/torrent-control.js (NO BORRAR)
   ======================================================================== */

import {
  WIRE_CHUNK_BYTES,
  PRICE_PER_PIECE,
  getOrCreateTorrentClient,
  getActiveTorrent,
  removeTorrentByMagnet
} from "./wt-client.js";

import { extractCreatorWalletFromMagnet } from "./wire-accounting.js";
import { fetchTextFromMagnet } from "./magnet-text-fetcher.js";
import { streamFilmToVideoElement } from "./progressive-stream.js";
import {
  setBoothSeedingState,
  getGlobalSwarmTelemetry
} from "./booth-telemetry.js";

export {
  WIRE_CHUNK_BYTES,
  PRICE_PER_PIECE,
  getOrCreateTorrentClient,
  getActiveTorrent,
  removeTorrentByMagnet,
  extractCreatorWalletFromMagnet,
  fetchTextFromMagnet,
  streamFilmToVideoElement,
  setBoothSeedingState,
  getGlobalSwarmTelemetry
};

if (typeof window !== "undefined") {
  window.NanflixP2P = Object.freeze({
    WIRE_CHUNK_BYTES,
    PRICE_PER_PIECE,
    getOrCreateTorrentClient,
    getActiveTorrent,
    removeTorrentByMagnet,
    extractCreatorWalletFromMagnet,
    fetchTextFromMagnet,
    streamFilmToVideoElement,
    setBoothSeedingState,
    getGlobalSwarmTelemetry
  });
}