/* ========================================================================
   NANFLIX // 35MM — PROCESADOR FMP4 (MP4BOX) + SIEMBRA P2P Y CÁLCULO CHK/XNO
   ubicacion: nanflix-admin/js/fmp4-processor.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

export const WIRE_CHUNK_BYTES = 16384; // 16 KB
export const XNO_PER_CHK = 0.0000000001; // 1e-10 XNO

function roundExact(val, decimals = 10) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

/**
 * Fragmenta un archivo MP4 (H.264 + AAC) a fMP4 compatible con MSE,
 * lo siembra en WebTorrent y devuelve magnetURI + métricas exactas de Chunks, XNO y CHK.
 */
export async function processAndSeedReelVideo(file, {
  torrentClient,
  pricePerChunkXno = XNO_PER_CHK,
  durationMinutes = 90,
  onProgress
} = {}) {
  if (!file) {
    throw new Error("Selecciona primero un archivo de video (.mp4).");
  }
  if (/_fmp4\.mp4$/i.test(file.name)) {
    throw new Error(`El archivo "${file.name}" ya está fragmentado (_FMP4). Selecciona el .mp4 original.`);
  }
  if (!window.MP4Box) {
    throw new Error("Librería mp4box.all.min.js no cargada en nanflix-admin.");
  }
  if (!torrentClient) {
    throw new Error("Cliente WebTorrent administrativo no inicializado.");
  }

  const report = (pct, label) => {
    if (typeof onProgress === "function") onProgress({ percent: pct, label });
  };

  report(5, "Inspeccionando cabecera ISO BMFF...");

  // 1. Fragmentación progresiva en memoria con MP4Box
  const fmp4File = await fragmentMp4ToFmp4File(file, pct => {
    report(5 + Math.round(pct * 0.75), `Fragmentando fMP4 (${pct}%)...`);
  });

  report(85, "Sembrando rollo fMP4 en swarm WebTorrent...");

  // 2. Siembra automática en WebTorrent para obtener magnetURI e infoHash
  const trackers = ADMIN_CONFIG.trackers || [
    "ws://localhost:8000",
    "wss://tracker.openwebtorrent.com",
    "wss://tracker.btorrent.xyz",
    "wss://tracker.webtorrent.dev"
  ];

  const torrent = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Tiempo agotado al sembrar el archivo fMP4 en WebTorrent."));
    }, 20000);

    torrentClient.seed(fmp4File, { announce: trackers }, seededTorrent => {
      clearTimeout(timeout);
      resolve(seededTorrent);
    });
  });

  report(95, "Calculando chunks de 16 KB y tarifas XNO / CHK...");

  // 3. Cálculo económico exacto por bloques de 16 KB
  const totalBytes = fmp4File.size;
  const totalChunks16KB = Math.ceil(totalBytes / WIRE_CHUNK_BYTES);
  const effectiveRateXno = Number(pricePerChunkXno) > 0 ? Number(pricePerChunkXno) : XNO_PER_CHK;
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);

  const exactTotalXno = roundExact(totalChunks16KB * effectiveRateXno, 10);
  const visibleTotalXno = roundExact(exactTotalXno, 4);
  const exactRatePerMinXno = roundExact(exactTotalXno / safeMinutes, 10);
  const visibleRatePerMinXno = roundExact(exactRatePerMinXno, 4);

  const totalChk = Math.round(exactTotalXno / XNO_PER_CHK);
  const chkPerMin = Math.round(totalChk / safeMinutes);

  report(100, "Rollo fMP4 listo y sembrándose en cabina.");

  return {
    fileName: fmp4File.name,
    fmp4File,
    magnetURI: torrent.magnetURI,
    infoHash: torrent.infoHash,
    totalBytes,
    totalChunks16KB,
    pricePerChunkXno: roundExact(effectiveRateXno, 12),
    exactTotalXno,
    visibleTotalXno,
    exactRatePerMinXno,
    visibleRatePerMinXno,
    totalChk,
    chkPerMin
  };
}

function fragmentMp4ToFmp4File(sourceFile, onPct) {
  return new Promise((resolve, reject) => {
    const mp4boxfile = window.MP4Box.createFile();
    const outputChunks = [];
    let selectedTrackIds = [];
    let initialized = false;

    mp4boxfile.onError = err => {
      reject(new Error(`Error MP4Box: ${err}`));
    };

    mp4boxfile.onReady = info => {
      const videoTrack = info.videoTracks?.[0];
      const audioTrack = info.audioTracks?.[0];

      if (!videoTrack) {
        reject(new Error("El archivo no contiene pista de video válida."));
        return;
      }

      if (!String(videoTrack.codec || "").startsWith("avc1")) {
        reject(new Error(`Códec de video incompatible con MSE (${videoTrack.codec}). Exporta en H.264 (avc1).`));
        return;
      }

      // Solo conservamos 1 pista de video y 1 de audio (descarta capítulos/subtítulos)
      selectedTrackIds = [videoTrack.id];
      const fps = videoTrack.nb_samples && videoTrack.duration && videoTrack.timescale
        ? Math.max(1, Math.round(videoTrack.nb_samples / (videoTrack.duration / videoTrack.timescale)))
        : 24;
      const videoSamplesPerFrag = fps * 2; // ~2 segundos por fragmento

      mp4boxfile.setSegmentOptions(videoTrack.id, null, {
        nbSamples: videoSamplesPerFrag,
        rapAlignement: true
      });

      if (audioTrack && String(audioTrack.codec || "").startsWith("mp4a")) {
        selectedTrackIds.push(audioTrack.id);
        const audioSampleRate = audioTrack.audio?.sample_rate || 48000;
        const audioSamplesPerFrag = Math.max(1, Math.round((audioSampleRate / 1024) * 2));
        mp4boxfile.setSegmentOptions(audioTrack.id, null, {
          nbSamples: audioSamplesPerFrag
        });
      }

      const initSegs = mp4boxfile.initializeSegmentation();
      for (const seg of initSegs) {
        outputChunks.push(seg.buffer);
      }

      initialized = true;
      mp4boxfile.start();
    };

    mp4boxfile.onSegment = (id, _user, buffer, sampleNum) => {
      outputChunks.push(buffer);
      // Liberar muestras procesadas para evitar picos de memoria en películas largas
      if (typeof mp4boxfile.releaseUsedSamples === "function") {
        mp4boxfile.releaseUsedSamples(id, sampleNum);
      }
    };

    (async () => {
      try {
        const SLICE_BYTES = 2 * 1024 * 1024; // 2 MB por lectura
        let offset = 0;

        while (offset < sourceFile.size) {
          const slice = sourceFile.slice(offset, offset + SLICE_BYTES);
          const buf = await slice.arrayBuffer();
          buf.fileStart = offset;

          const nextOffset = mp4boxfile.appendBuffer(buf);
          if (typeof nextOffset === "number" && nextOffset > offset) {
            offset = nextOffset;
          } else {
            offset += buf.byteLength;
          }

          if (typeof onPct === "function") {
            onPct(Math.min(99, Math.round((offset / sourceFile.size) * 100)));
          }
        }

        mp4boxfile.flush();

        if (!initialized || outputChunks.length <= 1) {
          reject(new Error("No se generaron segmentos fMP4. Verifica que el MP4 tenga pista H.264."));
          return;
        }

        const cleanBase = sourceFile.name.replace(/\.[^/.]+$/, "");
        const fmp4Blob = new Blob(outputChunks, { type: "video/mp4" });
        const fmp4File = new File([fmp4Blob], `${cleanBase}_FMP4.mp4`, {
          type: "video/mp4",
          lastModified: Date.now()
        });

        onPct?.(100);
        resolve(fmp4File);
      } catch (err) {
        reject(err);
      }
    })();
  });
}