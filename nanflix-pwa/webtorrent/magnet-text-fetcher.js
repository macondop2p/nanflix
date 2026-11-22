/* ========================================================================
   NANFLIX // 35MM — DESCARGA TEXTUAL P2P (MANIFIESTO catalog.json.pgp)
   ubicacion: nanflix-pwa/webtorrent/magnet-text-fetcher.js
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";
import {
  ACTIVE_TRACKERS,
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

    if (!magnetURI || !String(magnetURI).startsWith("magnet:?xt=urn:btih:")) {
      reject(new Error("Enlace magnético inválido para descarga de manifiesto."));
      return;
    }

    let settled = false;
    let pendingExistingTorrent = null;
    let onExistingReady = null;

    const cleanupListeners = () => {
      clearTimeout(timer);
      if (pendingExistingTorrent && onExistingReady) {
        pendingExistingTorrent.removeListener("ready", onExistingReady);
        pendingExistingTorrent = null;
        onExistingReady = null;
      }
    };

    const finishWithError = err => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (!keepSeeding) removeTorrentByMagnet(magnetURI);
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const finishWithText = text => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      if (!keepSeeding) removeTorrentByMagnet(magnetURI);
      resolve(text);
    };

    const timer = setTimeout(() => {
      finishWithError(
        new Error(`Tiempo de espera agotado (${timeoutMs / 1000}s) buscando proyeccionistas para el catálogo.`)
      );
    }, timeoutMs);

    const pickTargetFile = files => {
      if (!Array.isArray(files) || files.length === 0) return null;
      for (const ext of fileExtensions) {
        const lowerExt = ext.toLowerCase();
        const found = files.find(f => f.name.toLowerCase().endsWith(lowerExt));
        if (found) return found;
      }
      return files[0];
    };

    const readTorrentBuffer = torrent => {
      if (settled) return;
      const targetFile = pickTargetFile(torrent.files);
      if (!targetFile) {
        finishWithError(new Error("El rollo magnético no contiene archivos legibles."));
        return;
      }

      targetFile.getBuffer((err, buffer) => {
        if (err) {
          finishWithError(err);
          return;
        }
        try {
          const decoded = new TextDecoder("utf-8").decode(buffer);
          finishWithText(decoded);
        } catch (decodeErr) {
          finishWithError(decodeErr);
        }
      });
    };

    const existing = client.get(magnetURI);
    if (existing) {
      if (existing.ready && existing.files?.length > 0) {
        readTorrentBuffer(existing);
      } else {
        pendingExistingTorrent = existing;
        onExistingReady = () => readTorrentBuffer(existing);
        existing.once("ready", onExistingReady);
      }
      return;
    }

    NanFlixP2PLog.info("Conectando al swarm para descargar manifiesto de cartelera...");
    client.add(magnetURI, { announce: ACTIVE_TRACKERS }, torrent => {
      NanFlixP2PLog.info(`Metadatos de catálogo recibidos (Hash: ${torrent.infoHash.slice(0, 12)}...)`);
      readTorrentBuffer(torrent);
    });
  });
}