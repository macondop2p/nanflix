/* ========================================================================
   NANFLIX // 35MM — ORQUESTADOR DE STREAMING PROGRESIVO P2P + CREDENCIALES BEP-10
   ubicacion: nanflix-pwa/webtorrent/progressive-stream.js
   ======================================================================== */

import { state } from "../js/state.js";
import { isValidNanoAddress } from "../js/utils.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { createNanoWireExtension, normalizePgpFingerprint } from "./nano-handshake.js";
import {
  computeBufferedAheadSeconds,
  mountSmartProgressiveStream
} from "./mse-buffer-pipeline.js";
import {
  bindWireAccountingAndHandshake,
  registerPeerWalletInRegistry
} from "./wire-accounting.js";
import {
  ACTIVE_TRACKERS,
  VIDEO_FILE_REGEX,
  WIRE_CHUNK_BYTES,
  getActiveTorrent,
  getOrCreateTorrentClient,
  removeTorrentByMagnet
} from "./wt-client.js";

export { computeBufferedAheadSeconds };

export function prioritizeVideoStreamStartup(torrent, videoFile) {
  if (!torrent || !videoFile || !Array.isArray(torrent.files)) return;

  for (const file of torrent.files) {
    if (file !== videoFile && typeof file.deselect === "function") {
      try {
        file.deselect();
      } catch (_) {}
    }
  }

  const pieceLength = Number(torrent.pieceLength) || 262144;
  const startPiece = typeof videoFile._startPiece === "number" ? videoFile._startPiece : 0;
  const endPiece =
    typeof videoFile._endPiece === "number"
      ? videoFile._endPiece
      : Math.max(startPiece, Math.ceil((videoFile.length || 0) / pieceLength) - 1);

  const startupPieces = Math.max(4, Math.ceil((3 * 1024 * 1024) / pieceLength));
  const criticalEnd = Math.min(endPiece, startPiece + startupPieces);

  if (typeof torrent.critical === "function") {
    try {
      torrent.critical(startPiece, criticalEnd);
    } catch (_) {}
  }
}

function resolveLocalBep10Credentials() {
  const id = state.identity || {};
  const winId = typeof window !== "undefined" ? window.appState?.identity || {} : {};

  const wallet = String(
    id.activeNanoAddress ||
      id.nanoAddress ||
      id.wallet ||
      winId.activeNanoAddress ||
      winId.nanoAddress ||
      (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_nano_address") : "") ||
      ""
  ).trim();

  const rawPgp =
    id.activePgpFingerprint ||
    id.sovereign?.pgpFingerprint ||
    id.pgpFingerprint ||
    winId.activePgpFingerprint ||
    winId.sovereign?.pgpFingerprint ||
    winId.pgpFingerprint ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_pgp_fingerprint") : "") ||
    "";

  const pgpFingerprint = normalizePgpFingerprint(rawPgp);
  const trustState = String(id.trustState || winId.trustState || "TRUST_ALLY").trim();

  return {
    wallet: isValidNanoAddress(wallet) ? wallet.toLowerCase().replace(/^xrb_/, "nano_") : "",
    pgpFingerprint,
    trustState
  };
}

function attachExtensionToTorrentWires(torrent, nanoWireExtension) {
  if (!torrent || typeof nanoWireExtension !== "function") return;

  const attachWire = (wire) => {
    if (!wire || wire._nanflixStreamExtBound) return;
    wire._nanflixStreamExtBound = true;
    try {
      wire.use(nanoWireExtension);
    } catch (err) {
      NanFlixP2PLog.warn("No se pudo adjuntar extensión de stream al wire:", err?.message || err);
    }
  };

  if (Array.isArray(torrent.wires)) {
    torrent.wires.forEach(attachWire);
  }
  torrent.on("wire", attachWire);
}

export function streamFilmToVideoElement({
  magnetURI,
  videoElement,
  onStats,
  onPeerWallet,
  onReady,
  onError
}) {
  const client = getOrCreateTorrentClient();
  if (!client) {
    return Promise.reject(new Error("Motor WebTorrent no disponible."));
  }

  if (!magnetURI || !String(magnetURI).startsWith("magnet:?xt=urn:btih:")) {
    return Promise.reject(new Error("Enlace magnético de proyección inválido."));
  }

  let resolvedTorrent = getActiveTorrent(magnetURI);
  let activeStreamController = null;

  const nanoWireExtension = createNanoWireExtension(resolveLocalBep10Credentials, (peerInfo) => {
    const activeT = resolvedTorrent || getActiveTorrent(magnetURI);
    if (activeT?.infoHash && peerInfo?.peerId && peerInfo?.wallet) {
      registerPeerWalletInRegistry(
        activeT.infoHash,
        peerInfo.peerId,
        peerInfo.wallet,
        peerInfo.wire
      );
    }

    if (peerInfo?.wire && typeof peerInfo.wire.once === "function") {
      peerInfo.wire.once("unchoke", () => activeStreamController?.kick?.());
    }
    activeStreamController?.kick?.();

    onPeerWallet?.(peerInfo);
  });

  const attachWireAndMedia = (torrent) => {
    resolvedTorrent = torrent;
    if (torrent.paused) {
      torrent.resume();
    }

    bindWireAccountingAndHandshake(torrent, nanoWireExtension);
    attachExtensionToTorrentWires(torrent, nanoWireExtension);

    let handleNativeMediaError = null;
    let handleLoadedMetadata = null;
    let handleSeeking = null;
    let retryTimer = null;
    let mediaMounted = false;
    let initialStartDone = false;
    let lastAnnouncedSignature = "";

    const tryMountMedia = () => {
      if (mediaMounted || torrent.destroyed) return false;

      const targetVideo = videoElement || document.getElementById("projectorVideo");
      const files = Array.isArray(torrent.files) ? torrent.files : [];
      const videoFile = files.find((f) => VIDEO_FILE_REGEX.test(f.name)) || files[0];

      if (!targetVideo || !videoFile) return false;

      mediaMounted = true;
      prioritizeVideoStreamStartup(torrent, videoFile);

      targetVideo.hidden = false;
      targetVideo.playsInline = true;
      targetVideo.setAttribute("playsinline", "");
      targetVideo.muted = true;
      targetVideo.defaultMuted = true;
      targetVideo.controls = true;
      targetVideo.preload = "auto";

      handleLoadedMetadata = () => {
        if (
          !initialStartDone &&
          Number.isFinite(targetVideo.duration) &&
          targetVideo.duration > 0
        ) {
          initialStartDone = true;
          if (targetVideo.currentTime > 1) {
            targetVideo.currentTime = 0;
          }
        }
        if (targetVideo.videoWidth === 0 || targetVideo.videoHeight === 0) {
          NanFlixP2PLog.warn(
            `La bobina "${videoFile.name}" reporta videoWidth=0. Verifica códec H.264 (yuv420p) + AAC.`
          );
        } else {
          NanFlixP2PLog.info(
            `Stream listo (${targetVideo.videoWidth}x${targetVideo.videoHeight}) — "${videoFile.name}".`
          );
        }
      };
      targetVideo.addEventListener("loadedmetadata", handleLoadedMetadata, { once: true });

      handleSeeking = () => {
        if (torrent.paused) torrent.resume();
        if (Array.isArray(torrent.wires)) {
          torrent.wires.forEach((wire) => {
            try {
              if (typeof wire.interested === "function") {
                wire.interested();
              }
            } catch (_) {}
          });
        }
        activeStreamController?.onSeek?.();
      };
      targetVideo.addEventListener("seeking", handleSeeking);

      handleNativeMediaError = () => {
        const mediaErr = targetVideo.error;
        const code = mediaErr?.code || 0;
        const detail = mediaErr?.message || "Formato o códec no soportado por MediaSource (MSE).";
        NanFlixP2PLog.error(`Error nativo en <video> (código ${code}): ${detail}`);
        activeStreamController?.destroy?.();
        onError?.(new Error(`MEDIA_ERR_${code}: ${detail}`));
      };
      targetVideo.addEventListener("error", handleNativeMediaError);

      activeStreamController = mountSmartProgressiveStream(videoFile, targetVideo, onError);
      return true;
    };

    if (!tryMountMedia()) {
      NanFlixP2PLog.info("Esperando metadatos de archivo y contenedor <video> para montar stream...");
      retryTimer = setInterval(() => {
        if (tryMountMedia() || torrent.destroyed) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
      }, 250);
    }

    onReady?.(torrent);

    const statsInterval = setInterval(() => {
      if (torrent.destroyed) {
        clearInterval(statsInterval);
        return;
      }

      const creds = resolveLocalBep10Credentials();
      const signature = `${creds.wallet}|${creds.pgpFingerprint}`;
      if (
        (creds.wallet || creds.pgpFingerprint) &&
        signature !== lastAnnouncedSignature &&
        Array.isArray(torrent.wires)
      ) {
        lastAnnouncedSignature = signature;
        torrent.wires.forEach((w) => {
          if (typeof w.nanflixAnnounceCredentials === "function") {
            w.nanflixAnnounceCredentials();
          } else {
            w.nanflixAnnounceWallet?.();
          }
        });
      }

      const targetVideo = videoElement || document.getElementById("projectorVideo");
      const verifiedPeerWallets = (torrent.wires || [])
        .map((w) => w.nanflixPeerWallet || w.nanflixRemoteNano)
        .filter((addr) => isValidNanoAddress(addr));

      const bufferedSeconds = computeBufferedAheadSeconds(targetVideo);
      const isBuffering = Boolean(
        targetVideo &&
          !targetVideo.paused &&
          !targetVideo.ended &&
          targetVideo.readyState < 3
      );

      onStats?.({
        infoHash: torrent.infoHash,
        peers: torrent.numPeers || 0,
        verifiedProjectionists: verifiedPeerWallets.length,
        peerWallets: verifiedPeerWallets,
        progress: Number(((torrent.progress || 0) * 100).toFixed(1)),
        bufferedSeconds,
        isBuffering,
        downloadSpeedKB: Number(((torrent.downloadSpeed || 0) / 1024).toFixed(1)),
        uploadSpeedKB: Number(((torrent.uploadSpeed || 0) / 1024).toFixed(1)),
        uploadedBytes: torrent.uploaded || 0,
        downloadedBytes: torrent.downloaded || 0,
        uploadedPieces16KB: Math.round((torrent.uploaded || 0) / WIRE_CHUNK_BYTES),
        downloadedPieces16KB: Math.round((torrent.downloaded || 0) / WIRE_CHUNK_BYTES)
      });
    }, 1000);

    return {
      torrent,
      getPeerWallets() {
        return Array.from(
          new Set(
            (torrent.wires || [])
              .map((w) => w.nanflixPeerWallet || w.nanflixRemoteNano)
              .filter((addr) => isValidNanoAddress(addr))
          )
        );
      },
      stop({ destroyIfBoothOff = true } = {}) {
        clearInterval(statsInterval);
        if (retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }

        const targetVideo = videoElement || document.getElementById("projectorVideo");
        if (targetVideo) {
          if (handleLoadedMetadata) {
            targetVideo.removeEventListener("loadedmetadata", handleLoadedMetadata);
            handleLoadedMetadata = null;
          }
          if (handleSeeking) {
            targetVideo.removeEventListener("seeking", handleSeeking);
            handleSeeking = null;
          }
          if (handleNativeMediaError) {
            targetVideo.removeEventListener("error", handleNativeMediaError);
            handleNativeMediaError = null;
          }

          const previousSrc = targetVideo.currentSrc || targetVideo.src || "";
          try {
            targetVideo.pause();
          } catch (_) {}
          targetVideo.removeAttribute("src");
          try {
            targetVideo.load();
          } catch (_) {}
          targetVideo.hidden = true;

          if (previousSrc.startsWith("blob:")) {
            try {
              URL.revokeObjectURL(previousSrc);
            } catch (_) {}
          }
        }

        if (activeStreamController) {
          activeStreamController.destroy();
          activeStreamController = null;
        }

        if (destroyIfBoothOff && !state.boothActive && !torrent.destroyed) {
          removeTorrentByMagnet(magnetURI, { destroyStore: false });
        }
      }
    };
  };

  if (resolvedTorrent) {
    bindWireAccountingAndHandshake(resolvedTorrent, nanoWireExtension);
    attachExtensionToTorrentWires(resolvedTorrent, nanoWireExtension);
    if (resolvedTorrent.ready) {
      return Promise.resolve(attachWireAndMedia(resolvedTorrent));
    }
    return new Promise((resolve, reject) => {
      resolvedTorrent.once("ready", () => resolve(attachWireAndMedia(resolvedTorrent)));
      resolvedTorrent.once("error", (err) => reject(err));
    });
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const addedTorrent = client.add(magnetURI, { announce: ACTIVE_TRACKERS }, (torrent) => {
      if (settled) return;
      settled = true;
      NanFlixP2PLog.info(`Proyección enlazada al swarm (${torrent.infoHash.slice(0, 12)}...).`);
      resolve(attachWireAndMedia(torrent));
    });

    if (addedTorrent) {
      resolvedTorrent = addedTorrent;
      bindWireAccountingAndHandshake(addedTorrent, nanoWireExtension);
      attachExtensionToTorrentWires(addedTorrent, nanoWireExtension);
      addedTorrent.once("error", (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });
    }
  });
}