/* ========================================================================
   NANFLIX // 35MM — DESCARGA TEXTUAL P2P (MANIFIESTO catalog.json.pgp)
   ubicacion: nanflix-pwa/webtorrent/magnet-text-fetcher.js
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";
import {
  ACTIVE_TRACKERS,
  extractNormalizedInfoHash,
  getActiveTorrent,
  getOrCreateTorrentClient,
  removeTorrentByMagnet
} from "./wt-client.js";

export function fetchTextFromMagnet(
  magnetURI,
  {
    timeoutMs = 20000,
    keepSeeding = true,
    fileExtensions = [".pgp", ".asc", ".json"]
  } = {}
) {
  return new Promise((resolve, reject) => {
    const client = getOrCreateTorrentClient();
    if (!client) {
      reject(new Error("Cliente WebTorrent no inicializado."));
      return;
    }

    const normalizedHash = extractNormalizedInfoHash(magnetURI);
    if (!magnetURI || !String(magnetURI).trim().startsWith("magnet:?") || !normalizedHash) {
      reject(new Error("Enlace magnético inválido para descarga de manifiesto."));
      return;
    }

    let settled = false;
    let trackedTorrent = null;
    let onTorrentReady = null;
    let onTorrentError = null;

    const cleanupListeners = () => {
      clearTimeout(timer);
      if (trackedTorrent) {
        if (onTorrentReady && typeof trackedTorrent.removeListener === "function") {
          trackedTorrent.removeListener("ready", onTorrentReady);
        }
        if (onTorrentError && typeof trackedTorrent.removeListener === "function") {
          trackedTorrent.removeListener("error", onTorrentError);
        }
      }
      trackedTorrent = null;
      onTorrentReady = null;
      onTorrentError = null;
    };

    const finishWithError = (err) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (!keepSeeding) {
        removeTorrentByMagnet(magnetURI, { destroyStore: false });
      }
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const finishWithText = (text) => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (!keepSeeding) {
        removeTorrentByMagnet(magnetURI, { destroyStore: false });
      }
      resolve(text);
    };

    const timer = setTimeout(() => {
      finishWithError(
        new Error(
          `Tiempo de espera agotado (${timeoutMs / 1000}s) buscando proyeccionistas para el catálogo.`
        )
      );
    }, timeoutMs);

    const pickTargetFile = (files) => {
      if (!Array.isArray(files) || files.length === 0) return null;
      for (const ext of fileExtensions) {
        const lowerExt = ext.toLowerCase();
        const found = files.find((f) => String(f.name || "").toLowerCase().endsWith(lowerExt));
        if (found) return found;
      }
      return files[0];
    };

    const readTorrentBuffer = (torrent) => {
      if (settled) return;
      if (!torrent || torrent.destroyed) {
        finishWithError(new Error("El rollo magnético fue destruido antes de leer el manifiesto."));
        return;
      }

      if (torrent.paused && typeof torrent.resume === "function") {
        try {
          torrent.resume();
        } catch (_) {}
      }

      const targetFile = pickTargetFile(torrent.files);
      if (!targetFile) {
        finishWithError(new Error("El rollo magnético no contiene archivos legibles."));
        return;
      }

      targetFile.getBuffer((err, buffer) => {
        if (settled) return;
        if (err) {
          finishWithError(err);
          return;
        }
        try {
          const view =
            buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer;
          const decoded = new TextDecoder("utf-8").decode(view);
          finishWithText(decoded);
        } catch (decodeErr) {
          finishWithError(decodeErr);
        }
      });
    };

    const existing = getActiveTorrent(magnetURI);
    if (existing) {
      if (existing.paused && typeof existing.resume === "function") {
        try {
          existing.resume();
        } catch (_) {}
      }

      if (existing.ready && existing.files?.length > 0) {
        readTorrentBuffer(existing);
      } else {
        trackedTorrent = existing;
        onTorrentReady = () => readTorrentBuffer(existing);
        onTorrentError = (err) => finishWithError(err);
        existing.once("ready", onTorrentReady);
        existing.once("error", onTorrentError);
      }
      return;
    }

    NanFlixP2PLog.info("Conectando al swarm para descargar manifiesto de cartelera...");
    const addedTorrent = client.add(magnetURI, { announce: ACTIVE_TRACKERS }, (torrent) => {
      if (settled) {
        if (!keepSeeding && torrent && !torrent.destroyed) {
          removeTorrentByMagnet(magnetURI, { destroyStore: false });
        }
        return;
      }
      NanFlixP2PLog.info(
        `Metadatos de catálogo recibidos (Hash: ${torrent.infoHash.slice(0, 12)}...)`
      );
      readTorrentBuffer(torrent);
    });

    if (addedTorrent) {
      trackedTorrent = addedTorrent;
      onTorrentError = (err) => finishWithError(err);
      addedTorrent.once("error", onTorrentError);
    }
  });
}