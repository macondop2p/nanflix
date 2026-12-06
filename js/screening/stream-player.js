/* ========================================================================
   NANFLIX // 35MM — CONTROL DE FLUJO WEBTORRENT Y REPRODUCTOR <video>
   ubicacion: nanflix-pwa/js/screening/stream-player.js
   ======================================================================== */

import { $ } from "../utils.js";
import { streamFilmToVideoElement } from "../../webtorrent/torrent-control.js";
import { NanFlixP2PLog } from "../../webtorrent/console-logs.js";

const REBUFFER_OVERLAY_DELAY_MS = 450;

export function extractInfoHashFromMagnet(magnetURI) {
  const match = String(magnetURI || "").match(/btih:([a-fA-F0-9]{40})/i);
  return match ? match[1].toLowerCase() : "";
}

export function createStreamPlayerManager({
  onVideoStateChange = () => {},
  onSwarmStats = () => {},
  onDownloadComplete = () => {},
  onPeerWallet = () => {},
  onStreamError = () => {}
}) {
  let activeStreamController = null;
  let activeUnmuteCleanup = null;
  let activeTorrentCleanup = null;
  let bufferingDebounceTimer = null;
  let isVideoRendering = false;
  let completionNotified = false;
  let attachGeneration = 0;

  function clearBufferingTimer() {
    if (bufferingDebounceTimer) {
      clearTimeout(bufferingDebounceTimer);
      bufferingDebounceTimer = null;
    }
  }

  function clearTorrentListeners() {
    if (typeof activeTorrentCleanup === "function") {
      try {
        activeTorrentCleanup();
      } catch (_) {}
      activeTorrentCleanup = null;
    }
  }

  function markVideoAsPlaying() {
    clearBufferingTimer();
    isVideoRendering = true;
    const videoEl = $("projectorVideo");
    const canvas = $("projectorCanvas");
    if (videoEl) videoEl.hidden = false;
    if (canvas) canvas.hidden = true;
    onVideoStateChange({ isRendering: true, error: "" });
  }

  function markVideoAsBuffering({ immediate = false } = {}) {
    const showOverlay = () => {
      isVideoRendering = false;
      const canvas = $("projectorCanvas");
      if (canvas) canvas.hidden = false;
      onVideoStateChange({ isRendering: false });
    };

    if (immediate) {
      clearBufferingTimer();
      showOverlay();
      return;
    }

    if (bufferingDebounceTimer || !isVideoRendering) return;
    bufferingDebounceTimer = setTimeout(() => {
      bufferingDebounceTimer = null;
      const videoEl = $("projectorVideo");
      if (videoEl && videoEl.readyState < 3 && !videoEl.paused) {
        showOverlay();
      }
    }, REBUFFER_OVERLAY_DELAY_MS);
  }

  function bindAutoUnmuteOnUserGesture(videoEl) {
    const modal = $("screeningModal");
    if (!modal || !videoEl) return;

    if (typeof activeUnmuteCleanup === "function") {
      activeUnmuteCleanup();
      activeUnmuteCleanup = null;
    }

    const unlockAudio = () => {
      if (videoEl && videoEl.muted) {
        videoEl.muted = false;
        videoEl.defaultMuted = false;
        if (videoEl.volume === 0) videoEl.volume = 1;
        NanFlixP2PLog.info("Audio de sala activado tras interacción del espectador.");
      }
      cleanup();
    };

    const cleanup = () => {
      modal.removeEventListener("pointerdown", unlockAudio);
      modal.removeEventListener("keydown", unlockAudio);
      activeUnmuteCleanup = null;
    };

    modal.addEventListener("pointerdown", unlockAudio, { once: true });
    modal.addEventListener("keydown", unlockAudio, { once: true });
    activeUnmuteCleanup = cleanup;
  }

  async function ensureVideoPlayback(videoEl) {
    if (!videoEl) return;
    videoEl.hidden = false;
    videoEl.playsInline = true;
    videoEl.preload = "auto";

    try {
      await videoEl.play();
      markVideoAsPlaying();
    } catch (err) {
      NanFlixP2PLog.warn(
        "Autoplay con audio bloqueado por navegador; iniciando proyección silenciada:",
        err.message
      );
      videoEl.muted = true;
      try {
        await videoEl.play();
        markVideoAsPlaying();
      } catch (mutedErr) {
        NanFlixP2PLog.warn(
          "El reproductor requiere interacción directa para iniciar:",
          mutedErr.message
        );
      }
    }
  }

  function notifyCompleteOnce(trigger, torrent) {
    if (completionNotified) return;
    completionNotified = true;
    onDownloadComplete(trigger, torrent);
  }

  async function attach(film) {
    detach({ preserveBoothSeeding: true });
    const currentGen = ++attachGeneration;
    completionNotified = false;

    const videoEl = $("projectorVideo");
    if (!film?.magnetURI) {
      NanFlixP2PLog.warn("Bobina sin magnetURI; operando sala en modo proyección de archivo.");
      return;
    }

    if (videoEl) {
      videoEl.hidden = false;
      videoEl.playsInline = true;
      videoEl.controls = true;
      videoEl.onloadeddata = () => ensureVideoPlayback(videoEl);
      videoEl.oncanplay = markVideoAsPlaying;
      videoEl.onplaying = markVideoAsPlaying;
      videoEl.ontimeupdate = () => {
        if (!isVideoRendering && videoEl.readyState >= 3 && !videoEl.paused) {
          markVideoAsPlaying();
        }
      };
      videoEl.onwaiting = () => markVideoAsBuffering({ immediate: false });
      videoEl.onstalled = () => markVideoAsBuffering({ immediate: false });
      videoEl.onerror = () => {
        if (currentGen !== attachGeneration) return;
        const mediaErr = videoEl.error;
        const msg = mediaErr?.message || "Error de reproducción multimedia en el navegador.";
        onStreamError(msg);
        markVideoAsBuffering({ immediate: true });
      };

      bindAutoUnmuteOnUserGesture(videoEl);
    }

    try {
      const controller = await streamFilmToVideoElement({
        magnetURI: film.magnetURI,
        videoElement: videoEl,
        onReady: (torrent) => {
          if (currentGen !== attachGeneration) return;
          ensureVideoPlayback(videoEl);
          if (torrent?.progress === 1) {
            notifyCompleteOnce("CACHED_COMPLETE", torrent);
          } else if (torrent && typeof torrent.on === "function") {
            clearTorrentListeners();
            const onDone = () => {
              clearTorrentListeners();
              if (currentGen === attachGeneration) {
                notifyCompleteOnce("DOWNLOAD_COMPLETE", torrent);
              }
            };
            torrent.on("done", onDone);
            activeTorrentCleanup = () => {
              torrent.removeListener?.("done", onDone);
            };
          }
        },
        onStats: (stats) => {
          if (currentGen !== attachGeneration) return;
          onSwarmStats(stats);
          if (Number(stats?.progress) >= 100) {
            notifyCompleteOnce("PROGRESS_100", controller?.torrent || null);
          }
        },
        onPeerWallet: (info) => {
          if (currentGen === attachGeneration) onPeerWallet(info);
        },
        onError: (err) => {
          if (currentGen !== attachGeneration) return;
          const msg = err?.message || "Error de decodificación en reproductor.";
          onStreamError(msg);
          markVideoAsBuffering({ immediate: true });
        }
      });

      if (currentGen !== attachGeneration) {
        controller?.stop?.({ destroyIfBoothOff: true });
        return;
      }

      activeStreamController = controller;
    } catch (err) {
      if (currentGen !== attachGeneration) return;
      const msg = err?.message || "No se pudo enlazar el flujo P2P.";
      onStreamError(msg);
      NanFlixP2PLog.warn("No se pudo iniciar flujo P2P de video:", msg);
    }
  }

  function detach({ preserveBoothSeeding = false } = {}) {
    attachGeneration += 1;
    clearBufferingTimer();
    clearTorrentListeners();
    completionNotified = false;

    if (typeof activeUnmuteCleanup === "function") {
      activeUnmuteCleanup();
      activeUnmuteCleanup = null;
    }
    isVideoRendering = false;

    if (activeStreamController) {
      try {
        activeStreamController.stop({
          destroyIfBoothOff: !preserveBoothSeeding
        });
      } catch (err) {
        NanFlixP2PLog.warn("Aviso al desmontar reproductor P2P:", err.message || err);
      }
      activeStreamController = null;
    }

    const videoEl = $("projectorVideo");
    if (videoEl) {
      videoEl.onloadeddata = null;
      videoEl.oncanplay = null;
      videoEl.onplaying = null;
      videoEl.ontimeupdate = null;
      videoEl.onwaiting = null;
      videoEl.onstalled = null;
      videoEl.onerror = null;
      try {
        videoEl.pause();
        videoEl.removeAttribute("src");
        videoEl.srcObject = null;
        videoEl.load();
      } catch (_) {}
    }

    const canvas = $("projectorCanvas");
    if (canvas) canvas.hidden = false;
  }

  function getPeerWallets() {
    return activeStreamController?.getPeerWallets?.() || [];
  }

  return {
    attach,
    detach,
    getPeerWallets,
    isRendering: () => isVideoRendering
  };
}