/* ========================================================================
   NANFLIX // 35MM — PIPELINE MEDIA SOURCE EXTENSIONS (MSE + BACKPRESSURE)
   ubicacion: nanflix-pwa/webtorrent/mse-buffer-pipeline.js
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";
import {
  concatUint8Arrays,
  inspectIsoBmffHeader,
  toExactArrayBuffer
} from "./iso-bmff-inspector.js";

const MP4_EXT_REGEX = /\.(mp4|m4v)$/i;
const MAX_COALESCE_BYTES = 262144; // 256 KB por appendBuffer
const MAX_QUEUE_CHUNKS = 12;
const MAX_PENDING_BYTES = 4 * 1024 * 1024; // 4 MB máximo en cola RAM
const MAX_SNIFF_BYTES = 8 * 1024 * 1024; // 8 MB máximo de inspección de cabecera
const BUFFER_HIGH_WATER_SEC = 18;
const BUFFER_LOW_WATER_SEC = 8;
const BUFFER_KEEP_BEHIND_SEC = 10;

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

function isSourceBufferAttached(mediaSource, sourceBuffer) {
  if (!mediaSource || !sourceBuffer || mediaSource.readyState !== "open") return false;
  try {
    return Array.from(mediaSource.sourceBuffers).includes(sourceBuffer);
  } catch (_) {
    return false;
  }
}

export function mountViaWebTorrentRenderTo(videoFile, videoElement, onError) {
  let srcObserver = null;

  const disconnectObserver = () => {
    if (srcObserver) {
      try {
        srcObserver.disconnect();
      } catch (_) {}
      srcObserver = null;
    }
  };

  try {
    srcObserver = new MutationObserver(() => {
      const currentSrc = videoElement.currentSrc || videoElement.src || "";
      if (!currentSrc) return;
      if (currentSrc.startsWith("mediasource:")) {
        NanFlixP2PLog.info("Modo de reproducción: STREAMING PROGRESIVO (MediaSource activo).");
      } else if (currentSrc.startsWith("blob:")) {
        NanFlixP2PLog.warn(
          "Modo de reproducción: BLOB COMPLETO (el contenedor requiere descarga íntegra antes de reproducir)."
        );
      }
      disconnectObserver();
    });
    srcObserver.observe(videoElement, { attributes: true, attributeFilter: ["src"] });
  } catch (_) {}

  videoFile.renderTo(
    videoElement,
    {
      autoplay: true,
      muted: true,
      controls: true,
      maxBlobLength: 1024 * 1024 * 1024
    },
    (err) => {
      disconnectObserver();

      if (err) {
        NanFlixP2PLog.error("Error de decodificación MSE/Blob en renderTo():", err.message || err);
        onError?.(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      if (videoElement.paused && !videoElement.ended) {
        videoElement.play().catch((playErr) => {
          NanFlixP2PLog.warn("Reproducción en espera de interacción directa:", playErr.message);
        });
      }
    }
  );

  return disconnectObserver;
}

export function mountSmartProgressiveStream(videoFile, videoElement, onError) {
  const canUseMse =
    typeof window !== "undefined" &&
    typeof window.MediaSource === "function" &&
    MP4_EXT_REGEX.test(videoFile?.name || "");

  if (!canUseMse) {
    const cleanupFallback = mountViaWebTorrentRenderTo(videoFile, videoElement, onError);
    return {
      destroy() {
        cleanupFallback?.();
      },
      onSeek() {},
      kick() {}
    };
  }

  let activeReadStream = null;
  let isStreamPaused = false;
  let bytesReadFromTorrent = 0;
  let mediaSource = null;
  let sourceBuffer = null;
  let objectUrl = "";
  let aborted = false;
  let fellBackToRenderTo = false;
  let headerResolved = false;
  let earlyStreamEnded = false;
  let pumpCallback = null;
  let backpressureTimer = null;
  let resumeWatchdogTimer = null;
  let wakeUpBufferPump = null;
  let cleanupFallbackObserver = null;

  let sniffBuffer = new Uint8Array(0);

  NanFlixP2PLog.info(`[MSE 1/4] Leyendo cabecera ISO BMFF de "${videoFile.name}"...`);

  const destroyCurrentReadStream = () => {
    if (!activeReadStream) return;
    try {
      activeReadStream.removeAllListeners?.("data");
      activeReadStream.removeAllListeners?.("end");
      activeReadStream.removeAllListeners?.("error");
      if (typeof activeReadStream.destroy === "function") {
        activeReadStream.destroy();
      }
    } catch (_) {}
    activeReadStream = null;
  };

  const cleanupAll = () => {
    pumpCallback = null;
    sniffBuffer = new Uint8Array(0);

    if (cleanupFallbackObserver) {
      cleanupFallbackObserver();
      cleanupFallbackObserver = null;
    }
    if (wakeUpBufferPump && videoElement) {
      videoElement.removeEventListener("timeupdate", wakeUpBufferPump);
      videoElement.removeEventListener("waiting", wakeUpBufferPump);
      wakeUpBufferPump = null;
    }
    if (backpressureTimer) {
      clearInterval(backpressureTimer);
      backpressureTimer = null;
    }
    if (resumeWatchdogTimer) {
      clearTimeout(resumeWatchdogTimer);
      resumeWatchdogTimer = null;
    }
    destroyCurrentReadStream();

    const sbRef = sourceBuffer;
    sourceBuffer = null;

    if (mediaSource) {
      if (mediaSource.readyState === "open" && (!sbRef || !sbRef.updating)) {
        try {
          mediaSource.endOfStream();
        } catch (_) {}
      }
      mediaSource = null;
    }

    if (objectUrl) {
      const urlToRevoke = objectUrl;
      objectUrl = "";
      setTimeout(() => {
        try {
          URL.revokeObjectURL(urlToRevoke);
        } catch (_) {}
      }, 0);
    }
  };

  const abortWithFatalMseError = (err) => {
    if (aborted || fellBackToRenderTo) return;
    aborted = true;
    cleanupAll();
    onError?.(err instanceof Error ? err : new Error(String(err)));
  };

  const fallbackToStandardPlayer = (reason) => {
    if (aborted || fellBackToRenderTo) return;
    fellBackToRenderTo = true;
    NanFlixP2PLog.warn(`${reason} Delegando a WebTorrent renderTo()...`);
    cleanupAll();
    cleanupFallbackObserver = mountViaWebTorrentRenderTo(videoFile, videoElement, onError);
  };

  const bindInitialSniffStream = (stream) => {
    stream.on("data", (chunk) => {
      if (aborted || fellBackToRenderTo || headerResolved) return;

      const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      bytesReadFromTorrent += bytes.byteLength;
      sniffBuffer =
        sniffBuffer.byteLength === 0 ? bytes : concatUint8Arrays([sniffBuffer, bytes]);

      const probe = inspectIsoBmffHeader(sniffBuffer);
      const fileLen = Number(videoFile.length) || 0;

      if (
        !probe.ready &&
        sniffBuffer.byteLength < MAX_SNIFF_BYTES &&
        (fileLen === 0 || sniffBuffer.byteLength < fileLen)
      ) {
        return;
      }

      const initialPayload = sniffBuffer;
      sniffBuffer = new Uint8Array(0);
      headerResolved = true;

      if (!probe.ready) {
        fallbackToStandardPlayer(
          "Cabecera fMP4 no resuelta en los primeros 8 MB (moov extenso o al final)."
        );
        return;
      }

      if (!probe.isFragmented) {
        fallbackToStandardPlayer(
          probe.hasFaststart
            ? "MP4 estándar (faststart) detectado."
            : "MP4 sin faststart / cabecera no fragmentada."
        );
        return;
      }

      if (!probe.mseCodecSupported) {
        fallbackToStandardPlayer(`Navegador sin soporte MSE directo para ${probe.mimeCodec}.`);
        return;
      }

      openMsePipeline(probe, initialPayload);
    });

    stream.on("end", () => {
      earlyStreamEnded = true;
      pumpCallback?.();
    });

    stream.on("error", (streamErr) => {
      if (!aborted && !fellBackToRenderTo) {
        NanFlixP2PLog.error("Error de lectura en flujo P2P:", streamErr?.message || streamErr);
        abortWithFatalMseError(streamErr);
      }
    });
  };

  activeReadStream = videoFile.createReadStream();
  bindInitialSniffStream(activeReadStream);

  const openMsePipeline = (probe, initialBytes) => {
    if (aborted || fellBackToRenderTo) return;

    NanFlixP2PLog.info(
      `[MSE 2/4] Cabecera fMP4 detectada (${probe.mimeCodec}). Abriendo MediaSource...`
    );

    mediaSource = new MediaSource();
    objectUrl = URL.createObjectURL(mediaSource);

    const pendingChunks = [initialBytes];
    let pendingBytes = initialBytes.byteLength;
    let autoplayTriggered = false;
    let appendedCount = 0;
    let quotaRetryCount = 0;

    const pushPendingChunk = (bytes) => {
      pendingChunks.push(bytes);
      pendingBytes += bytes.byteLength;
    };

    const unshiftPendingChunk = (bytes) => {
      pendingChunks.unshift(bytes);
      pendingBytes += bytes.byteLength;
    };

    const shiftPendingChunk = () => {
      const next = pendingChunks.shift();
      if (next) {
        pendingBytes = Math.max(0, pendingBytes - next.byteLength);
      }
      return next;
    };

    const clearPendingQueue = () => {
      pendingChunks.length = 0;
      pendingBytes = 0;
    };

    const bindReadStreamListeners = (stream) => {
      stream.removeAllListeners?.("data");
      stream.removeAllListeners?.("end");
      stream.removeAllListeners?.("error");

      stream.on("data", (chunk) => {
        if (aborted || fellBackToRenderTo) return;
        const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        bytesReadFromTorrent += bytes.byteLength;
        pushPendingChunk(bytes);
        pumpQueue();
      });

      stream.on("end", () => {
        earlyStreamEnded = true;
        pumpQueue();
      });

      stream.on("error", (streamErr) => {
        if (!aborted && !fellBackToRenderTo) {
          NanFlixP2PLog.error("Error de lectura en flujo P2P:", streamErr?.message || streamErr);
          abortWithFatalMseError(streamErr);
        }
      });
    };

    const prunePlayedBuffer = () => {
      if (!isSourceBufferAttached(mediaSource, sourceBuffer) || sourceBuffer.updating) {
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
          return true;
        } catch (_) {}
      }
      return false;
    };

    const syncStreamBackpressure = () => {
      if (!activeReadStream || earlyStreamEnded || aborted) return;
      const bufferedAhead = computeBufferedAheadSeconds(videoElement);
      const streamCurrentlyPaused =
        isStreamPaused ||
        (typeof activeReadStream.isPaused === "function" && activeReadStream.isPaused());

      const shouldPause =
        bufferedAhead >= BUFFER_HIGH_WATER_SEC ||
        pendingChunks.length >= MAX_QUEUE_CHUNKS ||
        pendingBytes >= MAX_PENDING_BYTES;

      if (shouldPause && !streamCurrentlyPaused) {
        isStreamPaused = true;
        try {
          activeReadStream.pause();
        } catch (_) {}
      } else if (
        !shouldPause &&
        bufferedAhead <= BUFFER_LOW_WATER_SEC &&
        pendingChunks.length < Math.ceil(MAX_QUEUE_CHUNKS / 2) &&
        pendingBytes < Math.floor(MAX_PENDING_BYTES / 2) &&
        streamCurrentlyPaused
      ) {
        isStreamPaused = false;
        try {
          activeReadStream.resume();
        } catch (_) {}

        if (resumeWatchdogTimer) clearTimeout(resumeWatchdogTimer);
        const checkOffset = bytesReadFromTorrent;
        resumeWatchdogTimer = setTimeout(() => {
          resumeWatchdogTimer = null;
          if (
            aborted ||
            fellBackToRenderTo ||
            earlyStreamEnded ||
            isStreamPaused ||
            bytesReadFromTorrent !== checkOffset ||
            (videoFile.length > 0 && bytesReadFromTorrent >= videoFile.length)
          ) {
            return;
          }
          destroyCurrentReadStream();
          activeReadStream = videoFile.createReadStream({ start: bytesReadFromTorrent });
          isStreamPaused = false;
          bindReadStreamListeners(activeReadStream);
        }, 1500);
      }
    };

    const takeNextCoalescedBuffer = () => {
      if (pendingChunks.length === 0) return null;
      if (pendingChunks.length === 1) {
        return toExactArrayBuffer(shiftPendingChunk());
      }
      const batch = [];
      let batchBytes = 0;
      while (pendingChunks.length > 0 && batchBytes < MAX_COALESCE_BYTES) {
        const next = shiftPendingChunk();
        batch.push(next);
        batchBytes += next.byteLength;
      }
      return toExactArrayBuffer(concatUint8Arrays(batch));
    };

    const tryStartPlaybackIfBuffered = () => {
      if (autoplayTriggered || aborted || fellBackToRenderTo) return;
      if (!videoElement.buffered || videoElement.buffered.length === 0) return;

      const firstBufferedStart = videoElement.buffered.start(0);
      if (videoElement.currentTime < firstBufferedStart) {
        try {
          videoElement.currentTime = firstBufferedStart + 0.01;
        } catch (_) {}
      }
      autoplayTriggered = true;
      NanFlixP2PLog.info(
        `[MSE 4/4] Primeros segmentos en búfer (${videoElement.buffered.start(0).toFixed(2)}s–${videoElement.buffered.end(0).toFixed(2)}s). Iniciando proyección...`
      );
      videoElement.play().catch((playErr) => {
        NanFlixP2PLog.warn("Autoplay en espera de interacción del espectador:", playErr.message);
      });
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

      if (!sourceBuffer) return;

      if (!isSourceBufferAttached(mediaSource, sourceBuffer)) {
        clearPendingQueue();
        abortWithFatalMseError(new Error("MSE_SOURCE_BUFFER_DETACHED"));
        return;
      }

      if (sourceBuffer.updating || prunePlayedBuffer()) {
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
      if (bufferedAhead >= BUFFER_HIGH_WATER_SEC) {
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
          unshiftPendingChunk(new Uint8Array(nextBuf));
          if (prunePlayedBuffer()) return;
        }
        if (appendedCount === 0 && sourceBuffer.mode === "segments") {
          try {
            sourceBuffer.mode = "sequence";
            unshiftPendingChunk(new Uint8Array(nextBuf));
            pumpQueue();
            return;
          } catch (_) {}
        }
        if (appendedCount === 0) {
          fallbackToStandardPlayer(
            `Segmento inicial fMP4 rechazado por MSE (${appendErr.message}).`
          );
          return;
        }
        NanFlixP2PLog.error(`Error MSE appendBuffer (#${appendedCount + 1}):`, appendErr.message);
        clearPendingQueue();
        abortWithFatalMseError(appendErr);
      }
    };

    pumpCallback = pumpQueue;

    wakeUpBufferPump = () => {
      if (!aborted && !fellBackToRenderTo) {
        tryStartPlaybackIfBuffered();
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
          if (aborted || fellBackToRenderTo) return;
          if (appendedCount === 0) {
            fallbackToStandardPlayer("Error de decodificación inicial en SourceBuffer MSE.");
            return;
          }
          NanFlixP2PLog.error("Error interno en SourceBuffer MSE durante reproducción fMP4.");
          clearPendingQueue();
          abortWithFatalMseError(new Error("MSE_SOURCE_BUFFER_ERROR"));
        });

        sourceBuffer.addEventListener("updateend", () => {
          if (aborted || fellBackToRenderTo) return;
          appendedCount += 1;
          tryStartPlaybackIfBuffered();
          pumpQueue();
        });

        pumpQueue();
      },
      { once: true }
    );

    videoElement.src = objectUrl;
  };

  return {
    onSeek() {
      pumpCallback?.();
    },
    kick() {
      if (aborted || fellBackToRenderTo) return;
      if (!headerResolved && bytesReadFromTorrent === 0 && (videoFile.length || 0) > 0) {
        destroyCurrentReadStream();
        activeReadStream = videoFile.createReadStream();
        bindInitialSniffStream(activeReadStream);
      } else {
        pumpCallback?.();
      }
    },
    destroy() {
      aborted = true;
      cleanupAll();
    }
  };
}