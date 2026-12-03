/* ========================================================================
   NANFLIX // 35MM — STREAMING PROGRESIVO DE VIDEO (DETECCIÓN ISO BMFF + MSE)
   ubicacion: nanflix-pwa/webtorrent/progressive-stream.js
   ======================================================================== */

import { state } from "../js/state.js";
import { isValidNanoAddress } from "../js/utils.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { createNanoWireExtension } from "./nano-handshake.js";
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

const MP4_EXT_REGEX = /\.(mp4|m4v)$/i;
const MAX_HEADER_INSPECT_BYTES = 1048576; // 1 MB máximo para ftyp + moov
const MAX_COALESCE_BYTES = 262144; // 256 KB por appendBuffer (evita picos de memoria en Firefox)
const MAX_QUEUE_CHUNKS = 12; // Backpressure por bloques en cola
const BUFFER_HIGH_WATER_SEC = 18; // Pausar lectura P2P si hay >18s por delante
const BUFFER_LOW_WATER_SEC = 8; // Reanudar lectura P2P si baja de 8s
const BUFFER_KEEP_BEHIND_SEC = 10; // Conservar solo los últimos 10s ya reproducidos
const ASCII_DECODER = new TextDecoder("ascii");

export function computeBufferedAheadSeconds(videoElement) {
  if (!videoElement?.buffered || videoElement.buffered.length === 0) return 0;
  const now = videoElement.currentTime || 0;
  for (let i = 0; i < videoElement.buffered.length; i++) {
    const start = videoElement.buffered.start(i);
    const end = videoElement.buffered.end(i);
    if (now >= start - 0.25 && now <= end) {
      return Number(Math.max(0, end - now).toFixed(1));
    }
  }
  return 0;
}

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
  const endPiece = typeof videoFile._endPiece === "number"
    ? videoFile._endPiece
    : Math.max(startPiece, Math.ceil((videoFile.length || 0) / pieceLength) - 1);

  // Priorizar las primeras ~3 MB del archivo (cabecera fMP4 + primeros segmentos moof/mdat)
  const startupPieces = Math.max(4, Math.ceil((3 * 1024 * 1024) / pieceLength));
  const criticalEnd = Math.min(endPiece, startPiece + startupPieces);

  if (typeof torrent.critical === "function") {
    try {
      torrent.critical(startPiece, criticalEnd);
    } catch (_) {}
  }
}

function concatUint8Arrays(chunks) {
  if (chunks.length === 1) return chunks[0];
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function toExactArrayBuffer(u8) {
  if (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength) {
    return u8.buffer;
  }
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

/**
 * Recorre jerárquicamente los átomos ISO BMFF dentro de `moov` evitando falsos
 * positivos en payloads binarios (stco, stsz, udta, etc.).
 */
function parseMoovBoxes(bytes, view, start, end, result) {
  const CONTAINER_BOXES = new Set([
    "moov", "trak", "mdia", "minf", "stbl", "edts", "mvex", "dinf"
  ]);
  let pos = start;

  while (pos + 8 <= end) {
    let size = view.getUint32(pos);
    const type = ASCII_DECODER.decode(bytes.subarray(pos + 4, pos + 8));
    let hdr = 8;

    if (size === 1) {
      if (pos + 16 > end) break;
      size = Number(view.getBigUint64(pos + 8));
      hdr = 16;
    } else if (size === 0) {
      size = end - pos;
    }

    if (size < hdr || pos + size > end) break;
    const bodyStart = pos + hdr;
    const boxEnd = pos + size;

    if (type === "mvex") {
      result.isFragmented = true;
    } else if (type === "mp4a") {
      result.hasAudio = true;
    } else if (type === "stsd" && bodyStart + 8 <= boxEnd) {
      parseMoovBoxes(bytes, view, bodyStart + 8, boxEnd, result);
    } else if (type === "avc1" || type === "avc3") {
      if (bodyStart + 78 <= boxEnd) {
        parseMoovBoxes(bytes, view, bodyStart + 78, boxEnd, result);
      }
    } else if (type === "avcC" && bodyStart + 4 <= boxEnd) {
      const profile = bytes[bodyStart + 1].toString(16).padStart(2, "0");
      const compat = bytes[bodyStart + 2].toString(16).padStart(2, "0");
      const level = bytes[bodyStart + 3].toString(16).padStart(2, "0");
      result.avcCodec = `avc1.${profile}${compat}${level}`;
    } else if (CONTAINER_BOXES.has(type)) {
      parseMoovBoxes(bytes, view, bodyStart, boxEnd, result);
    }

    pos = boxEnd;
  }
}

function inspectIsoBmffHeader(bytes) {
  if (!bytes || bytes.byteLength < 16) {
    return { ready: false };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  let moovStart = -1;
  let moovEnd = -1;
  let seenMdatBeforeMoov = false;

  while (offset + 8 <= view.byteLength) {
    let boxSize = view.getUint32(offset);
    const boxType = ASCII_DECODER.decode(bytes.subarray(offset + 4, offset + 8));
    let headerLen = 8;

    if (boxSize === 1) {
      if (offset + 16 > view.byteLength) return { ready: false };
      boxSize = Number(view.getBigUint64(offset + 8));
      headerLen = 16;
    } else if (boxSize === 0) {
      boxSize = view.byteLength - offset;
    }

    if (boxSize < headerLen) break;

    if (boxType === "moov") {
      moovStart = offset + headerLen;
      moovEnd = offset + boxSize;
      if (moovEnd > view.byteLength) {
        return { ready: false };
      }
      break;
    }

    if (boxType === "mdat") {
      seenMdatBeforeMoov = true;
      break;
    }

    if (offset + boxSize > view.byteLength) {
      return { ready: false };
    }
    offset += boxSize;
  }

  if (seenMdatBeforeMoov) {
    return {
      ready: true,
      isFragmented: false,
      hasFaststart: false,
      mimeCodec: "",
      mseCodecSupported: false
    };
  }

  if (moovStart === -1) {
    return {
      ready: bytes.byteLength >= MAX_HEADER_INSPECT_BYTES,
      isFragmented: false,
      hasFaststart: false,
      mimeCodec: "",
      mseCodecSupported: false
    };
  }

  const parsed = {
    isFragmented: false,
    avcCodec: "avc1.640028",
    hasAudio: false
  };
  parseMoovBoxes(bytes, view, moovStart, moovEnd, parsed);

  const candidates = parsed.hasAudio
    ? [
        `video/mp4; codecs="${parsed.avcCodec}, mp4a.40.2"`,
        'video/mp4; codecs="avc1.64001f, mp4a.40.2"',
        'video/mp4; codecs="avc1.4d401f, mp4a.40.2"',
        'video/mp4; codecs="avc1.42E01E, mp4a.40.2"'
      ]
    : [
        `video/mp4; codecs="${parsed.avcCodec}"`,
        'video/mp4; codecs="avc1.64001f"',
        'video/mp4; codecs="avc1.4d401f"',
        'video/mp4; codecs="avc1.42E01E"'
      ];

  const supportedMime =
    typeof window.MediaSource === "function"
      ? candidates.find(m => MediaSource.isTypeSupported(m)) || ""
      : "";

  return {
    ready: true,
    isFragmented: parsed.isFragmented,
    hasFaststart: true,
    mimeCodec: supportedMime || candidates[0],
    mseCodecSupported: Boolean(supportedMime)
  };
}

function mountSmartProgressiveStream(videoFile, videoElement, onError) {
  const canUseMse = typeof window.MediaSource === "function" && MP4_EXT_REGEX.test(videoFile.name);
  if (!canUseMse) {
    mountViaWebTorrentRenderTo(videoFile, videoElement, onError);
    return { destroy() {}, onSeek() {} };
  }

  let activeReadStream = null;
  let isStreamPaused = false;
  let bytesReadFromTorrent = 0;
  let mediaSource = null;
  let objectUrl = "";
  let aborted = false;
  let fellBackToRenderTo = false;
  let headerResolved = false;
  let earlyStreamEnded = false;
  let pumpCallback = null;
  let backpressureTimer = null;
  let wakeUpBufferPump = null;

  const sniffChunks = [];
  let sniffedBytes = 0;

  NanFlixP2PLog.info(`[MSE 1/4] Leyendo cabecera ISO BMFF de "${videoFile.name}"...`);

  const cleanupAll = () => {
    pumpCallback = null;
    if (wakeUpBufferPump && videoElement) {
      videoElement.removeEventListener("timeupdate", wakeUpBufferPump);
      videoElement.removeEventListener("waiting", wakeUpBufferPump);
      wakeUpBufferPump = null;
    }
    if (backpressureTimer) {
      clearInterval(backpressureTimer);
      backpressureTimer = null;
    }
    if (activeReadStream && typeof activeReadStream.destroy === "function") {
      try {
        activeReadStream.destroy();
      } catch (_) {}
      activeReadStream = null;
    }
    if (mediaSource && mediaSource.readyState === "open") {
      try {
        mediaSource.endOfStream();
      } catch (_) {}
    }
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch (_) {}
      objectUrl = "";
    }
  };

  const fallbackToStandardPlayer = reason => {
    if (aborted || fellBackToRenderTo) return;
    fellBackToRenderTo = true;
    NanFlixP2PLog.warn(`${reason} Delegando a WebTorrent renderTo()...`);
    cleanupAll();
    mountViaWebTorrentRenderTo(videoFile, videoElement, onError);
  };

  activeReadStream = videoFile.createReadStream();

  activeReadStream.on("end", () => {
    earlyStreamEnded = true;
    pumpCallback?.();
  });

  const openMsePipeline = (probe, initialBytes) => {
    if (aborted || fellBackToRenderTo) return;

    NanFlixP2PLog.info(`[MSE 2/4] Cabecera fMP4 detectada (${probe.mimeCodec}). Abriendo MediaSource...`);

    mediaSource = new MediaSource();
    objectUrl = URL.createObjectURL(mediaSource);

    let sourceBuffer = null;
    const pendingChunks = [initialBytes];
    let autoplayTriggered = false;
    let appendedCount = 0;
    let quotaRetryCount = 0;

    const bindReadStreamListeners = stream => {
      stream.removeAllListeners("data");
      stream.removeAllListeners("end");
      stream.removeAllListeners("error");

      stream.on("data", chunk => {
        if (aborted || fellBackToRenderTo) return;
        const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        bytesReadFromTorrent += bytes.byteLength;
        pendingChunks.push(bytes);
        pumpQueue();
      });

      stream.on("end", () => {
        earlyStreamEnded = true;
        pumpQueue();
      });

      stream.on("error", streamErr => {
        if (!aborted && !fellBackToRenderTo) {
          NanFlixP2PLog.error("Error de lectura en flujo P2P:", streamErr?.message || streamErr);
          onError?.(streamErr instanceof Error ? streamErr : new Error(String(streamErr)));
        }
      });
    };

    const prunePlayedBuffer = () => {
      if (!sourceBuffer || sourceBuffer.updating || !mediaSource || mediaSource.readyState !== "open") {
        return false;
      }
      const now = videoElement.currentTime || 0;
      if (now <= BUFFER_KEEP_BEHIND_SEC + 4 || sourceBuffer.buffered.length === 0) {
        return false;
      }
      const rangeStart = sourceBuffer.buffered.start(0);
      const safeRemoveEnd = now - BUFFER_KEEP_BEHIND_SEC;
      if (safeRemoveEnd > rangeStart + 1.5) {
        try {
          sourceBuffer.remove(rangeStart, safeRemoveEnd);
          return true; // updateend reanudará pumpQueue()
        } catch (_) {}
      }
      return false;
    };

    const syncStreamBackpressure = () => {
      if (!activeReadStream || earlyStreamEnded) return;
      const bufferedAhead = computeBufferedAheadSeconds(videoElement);
      const streamCurrentlyPaused =
        isStreamPaused ||
        (typeof activeReadStream.isPaused === "function" && activeReadStream.isPaused());

      const shouldPause =
        bufferedAhead >= BUFFER_HIGH_WATER_SEC ||
        pendingChunks.length >= MAX_QUEUE_CHUNKS;

      if (shouldPause && !streamCurrentlyPaused) {
        isStreamPaused = true;
        activeReadStream.pause();
      } else if (
        !shouldPause &&
        bufferedAhead <= BUFFER_LOW_WATER_SEC &&
        pendingChunks.length < Math.ceil(MAX_QUEUE_CHUNKS / 2) &&
        streamCurrentlyPaused
      ) {
        isStreamPaused = false;
        activeReadStream.resume();

        // Respaldo: si tras 1.5s readable-stream no entrega más bytes pese a faltar archivo, reabrir desde el offset exacto
        const checkOffset = bytesReadFromTorrent;
        setTimeout(() => {
          if (
            aborted ||
            fellBackToRenderTo ||
            earlyStreamEnded ||
            isStreamPaused ||
            bytesReadFromTorrent !== checkOffset ||
            bytesReadFromTorrent >= videoFile.length
          ) {
            return;
          }
          try {
            activeReadStream?.destroy?.();
          } catch (_) {}
          activeReadStream = videoFile.createReadStream({ start: bytesReadFromTorrent });
          isStreamPaused = false;
          bindReadStreamListeners(activeReadStream);
        }, 1500);
      }
    };

    const takeNextCoalescedBuffer = () => {
      if (pendingChunks.length === 0) return null;
      if (pendingChunks.length === 1) {
        return toExactArrayBuffer(pendingChunks.shift());
      }
      const batch = [];
      let batchBytes = 0;
      while (pendingChunks.length > 0 && batchBytes < MAX_COALESCE_BYTES) {
        const next = pendingChunks.shift();
        batch.push(next);
        batchBytes += next.byteLength;
      }
      return toExactArrayBuffer(concatUint8Arrays(batch));
    };

    const pumpQueue = () => {
      if (
        aborted ||
        fellBackToRenderTo ||
        !mediaSource ||
        mediaSource.readyState !== "open" ||
        videoElement.error
      ) {
        return;
      }

      syncStreamBackpressure();

      if (!sourceBuffer || sourceBuffer.updating) {
        return;
      }

      // Purga preventiva para evitar NS_ERROR_OUT_OF_MEMORY en Firefox H264ChangeMonitor
      if (prunePlayedBuffer()) {
        return;
      }

      if (pendingChunks.length === 0) {
        if (earlyStreamEnded && mediaSource.readyState === "open") {
          try {
            mediaSource.endOfStream();
          } catch (_) {}
        }
        return;
      }

      const bufferedAhead = computeBufferedAheadSeconds(videoElement);
      if (bufferedAhead >= BUFFER_HIGH_WATER_SEC && !videoElement.paused) {
        return;
      }

      const nextBuf = takeNextCoalescedBuffer();
      if (!nextBuf) return;

      try {
        sourceBuffer.appendBuffer(nextBuf);
        quotaRetryCount = 0;
      } catch (appendErr) {
        if (appendErr?.name === "QuotaExceededError" && quotaRetryCount < 3) {
          quotaRetryCount += 1;
          pendingChunks.unshift(new Uint8Array(nextBuf));
          if (prunePlayedBuffer()) return;
        }
        if (appendedCount === 0) {
          fallbackToStandardPlayer(`Segmento inicial fMP4 rechazado por MSE (${appendErr.message}).`);
          return;
        }
        NanFlixP2PLog.error(`Error MSE appendBuffer (#${appendedCount + 1}):`, appendErr.message);
        onError?.(appendErr);
      }
    };

    pumpCallback = pumpQueue;

    wakeUpBufferPump = () => {
      if (!aborted && !fellBackToRenderTo) {
        pumpQueue();
      }
    };
    videoElement.addEventListener("timeupdate", wakeUpBufferPump);
    videoElement.addEventListener("waiting", wakeUpBufferPump);

    backpressureTimer = setInterval(() => {
      if (!aborted && !fellBackToRenderTo) {
        pumpQueue();
      }
    }, 500);

    bindReadStreamListeners(activeReadStream);

    mediaSource.addEventListener(
      "sourceopen",
      () => {
        if (aborted || fellBackToRenderTo || !mediaSource) return;

        try {
          sourceBuffer = mediaSource.addSourceBuffer(probe.mimeCodec);
          sourceBuffer.mode = "segments";
          NanFlixP2PLog.info("[MSE 3/4] MediaSource abierto y SourceBuffer enlazado.");
        } catch (sbErr) {
          fallbackToStandardPlayer(`SourceBuffer MSE no soportado (${probe.mimeCodec}).`);
          return;
        }

        sourceBuffer.addEventListener("error", () => {
          if (appendedCount === 0) {
            fallbackToStandardPlayer("Error de decodificación inicial en SourceBuffer MSE.");
            return;
          }
          NanFlixP2PLog.error("Error interno en SourceBuffer MSE durante reproducción fMP4.");
          onError?.(new Error("MSE_SOURCE_BUFFER_ERROR"));
        });

        sourceBuffer.addEventListener("updateend", () => {
          appendedCount += 1;

          if (
            !autoplayTriggered &&
            videoElement.buffered &&
            videoElement.buffered.length > 0
          ) {
            const firstBufferedStart = videoElement.buffered.start(0);
            if (videoElement.currentTime < firstBufferedStart) {
              videoElement.currentTime = firstBufferedStart + 0.01;
            }
          }

          if (!autoplayTriggered && videoElement.buffered && videoElement.buffered.length > 0) {
            autoplayTriggered = true;
            NanFlixP2PLog.info(
              `[MSE 4/4] Primeros segmentos en búfer (${videoElement.buffered.start(0).toFixed(2)}s–${videoElement.buffered.end(0).toFixed(2)}s). Iniciando proyección...`
            );
            videoElement.play().catch(playErr => {
              NanFlixP2PLog.warn("Autoplay en espera de interacción del espectador:", playErr.message);
            });
          }

          pumpQueue();
        });

        pumpQueue();
      },
      { once: true }
    );

    videoElement.src = objectUrl;
  };

  activeReadStream.on("data", chunk => {
    if (aborted || fellBackToRenderTo || headerResolved) return;

    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    bytesReadFromTorrent += bytes.byteLength;
    sniffChunks.push(bytes);
    sniffedBytes += bytes.byteLength;

    const combined = concatUint8Arrays(sniffChunks);
    const probe = inspectIsoBmffHeader(combined);

    if (!probe.ready && sniffedBytes < videoFile.length) {
      return;
    }

    headerResolved = true;
    sniffChunks.length = 0;

    if (!probe.isFragmented) {
      fallbackToStandardPlayer(
        probe.hasFaststart
          ? "MP4 estándar (faststart) detectado."
          : "MP4 sin faststart (moov al final)."
      );
      return;
    }

    if (!probe.mseCodecSupported) {
      fallbackToStandardPlayer(`Navegador sin soporte MSE directo para ${probe.mimeCodec}.`);
      return;
    }

    openMsePipeline(probe, combined);
  });

  activeReadStream.on("error", streamErr => {
    if (!aborted && !fellBackToRenderTo) {
      NanFlixP2PLog.error("Error de lectura en flujo P2P:", streamErr?.message || streamErr);
      onError?.(streamErr instanceof Error ? streamErr : new Error(String(streamErr)));
    }
  });

  return {
    onSeek() {
      pumpCallback?.();
    },
    destroy() {
      aborted = true;
      cleanupAll();
    }
  };
}

function mountViaWebTorrentRenderTo(videoFile, videoElement, onError) {
  let srcObserver = new MutationObserver(() => {
    const currentSrc = videoElement.currentSrc || videoElement.src || "";
    if (!currentSrc) return;
    if (currentSrc.startsWith("mediasource:")) {
      NanFlixP2PLog.info("Modo de reproducción: STREAMING PROGRESIVO (MediaSource activo).");
    } else if (currentSrc.startsWith("blob:")) {
      NanFlixP2PLog.warn(
        "Modo de reproducción: BLOB COMPLETO (el contenedor requiere descarga íntegra antes de reproducir)."
      );
    }
    srcObserver?.disconnect();
    srcObserver = null;
  });
  srcObserver.observe(videoElement, { attributes: true, attributeFilter: ["src"] });

  videoFile.renderTo(
    videoElement,
    {
      autoplay: true,
      muted: true,
      controls: true,
      maxBlobLength: 1024 * 1024 * 1024
    },
    err => {
      srcObserver?.disconnect();
      srcObserver = null;

      if (err) {
        NanFlixP2PLog.error("Error de decodificación MSE/Blob en renderTo():", err.message || err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      if (videoElement.paused && !videoElement.ended) {
        videoElement.play().catch(playErr => {
          NanFlixP2PLog.warn("Reproducción en espera de interacción directa:", playErr.message);
        });
      }
    }
  );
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

  const nanoWireExtension = createNanoWireExtension(
    () => state.identity?.activeNanoAddress || "",
    peerInfo => {
      const activeT = resolvedTorrent || getActiveTorrent(magnetURI);
      if (activeT?.infoHash && peerInfo?.peerId && peerInfo?.wallet) {
        registerPeerWalletInRegistry(
          activeT.infoHash,
          peerInfo.peerId,
          peerInfo.wallet,
          peerInfo.wire
        );
      }
      onPeerWallet?.(peerInfo);
    }
  );

  const attachWireAndMedia = torrent => {
    resolvedTorrent = torrent;
    if (torrent.paused) {
      torrent.resume();
    }

    bindWireAccountingAndHandshake(torrent, nanoWireExtension);

    let handleNativeMediaError = null;
    let handleLoadedMetadata = null;
    let handleSeeking = null;
    let streamController = null;
    let retryTimer = null;
    let mediaMounted = false;
    let initialStartDone = false;
    let localWalletAnnounced = false;

    const tryMountMedia = () => {
      if (mediaMounted || torrent.destroyed) return false;

      const targetVideo = videoElement || document.getElementById("projectorVideo");
      const files = Array.isArray(torrent.files) ? torrent.files : [];
      const videoFile = files.find(f => VIDEO_FILE_REGEX.test(f.name)) || files[0];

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
        if (!initialStartDone && Number.isFinite(targetVideo.duration) && targetVideo.duration > 0) {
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
          torrent.wires.forEach(wire => {
            try {
              if (typeof wire.interested === "function") {
                wire.interested();
              }
            } catch (_) {}
          });
        }
        streamController?.onSeek?.();
      };
      targetVideo.addEventListener("seeking", handleSeeking);

      handleNativeMediaError = () => {
        const mediaErr = targetVideo.error;
        const code = mediaErr?.code || 0;
        const detail = mediaErr?.message || "Formato o códec no soportado por MediaSource (MSE).";
        NanFlixP2PLog.error(`Error nativo en <video> (código ${code}): ${detail}`);
        streamController?.destroy?.();
        onError?.(new Error(`MEDIA_ERR_${code}: ${detail}`));
      };
      targetVideo.addEventListener("error", handleNativeMediaError);

      streamController = mountSmartProgressiveStream(videoFile, targetVideo, onError);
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

      if (!localWalletAnnounced && state.identity?.activeNanoAddress && Array.isArray(torrent.wires)) {
        localWalletAnnounced = true;
        torrent.wires.forEach(w => w.nanflixAnnounceWallet?.());
      }

      const targetVideo = videoElement || document.getElementById("projectorVideo");
      const verifiedPeerWallets = (torrent.wires || [])
        .map(w => w.nanflixPeerWallet || w.nanflixRemoteNano)
        .filter(addr => isValidNanoAddress(addr));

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
        progress: Number((torrent.progress * 100).toFixed(1)),
        bufferedSeconds,
        isBuffering,
        downloadSpeedKB: Number((torrent.downloadSpeed / 1024).toFixed(1)),
        uploadSpeedKB: Number((torrent.uploadSpeed / 1024).toFixed(1)),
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
              .map(w => w.nanflixPeerWallet || w.nanflixRemoteNano)
              .filter(addr => isValidNanoAddress(addr))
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
          targetVideo.pause();
          targetVideo.removeAttribute("src");
          targetVideo.load();
          targetVideo.hidden = true;

          if (previousSrc.startsWith("blob:")) {
            try {
              URL.revokeObjectURL(previousSrc);
            } catch (_) {}
          }
        }

        if (streamController) {
          streamController.destroy();
          streamController = null;
        }

        if (destroyIfBoothOff && !state.boothActive && !torrent.destroyed) {
          removeTorrentByMagnet(magnetURI, { destroyStore: false });
        }
      }
    };
  };

  if (resolvedTorrent) {
    bindWireAccountingAndHandshake(resolvedTorrent, nanoWireExtension);
    if (resolvedTorrent.ready) {
      return Promise.resolve(attachWireAndMedia(resolvedTorrent));
    }
    return new Promise(resolve => {
      resolvedTorrent.once("ready", () => resolve(attachWireAndMedia(resolvedTorrent)));
    });
  }

  return new Promise(resolve => {
    const addedTorrent = client.add(magnetURI, { announce: ACTIVE_TRACKERS }, torrent => {
      NanFlixP2PLog.info(`Proyección enlazada al swarm (${torrent.infoHash.slice(0, 12)}...).`);
      resolve(attachWireAndMedia(torrent));
    });

    // Enlazar BEP-10 y contabilidad inmediatamente antes de recibir metadata/wires
    if (addedTorrent) {
      resolvedTorrent = addedTorrent;
      bindWireAccountingAndHandshake(addedTorrent, nanoWireExtension);
    }
  });
}