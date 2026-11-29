/* ========================================================================
   NANFLIX // 35MM — PROCESADOR FMP4 (MP4BOX) + SIEMBRA P2P Y CÁLCULO CHK/XNO
   ubicacion: nanflix-admin/js/fmp4-processor.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

export const WIRE_CHUNK_BYTES = 16384; // 16 KB
export const XNO_PER_CHK = 0.0000000001; // 1e-10 XNO

const SLICE_READ_BYTES = 2 * 1024 * 1024; // 2 MB por bloque de lectura progresiva
const SEED_TIMEOUT_MS = 25000;

function roundExact(val, decimals = 10) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

/**
 * Calcula los bloques de 16 KB y las tarifas exactas en XNO y CHK.
 */
export function computeReelPricingMetrics(totalBytes, pricePerChunkXno = XNO_PER_CHK, durationMinutes = 90) {
  const totalChunks16KB = Math.ceil(totalBytes / WIRE_CHUNK_BYTES);
  const effectiveRateXno = Number(pricePerChunkXno) > 0 ? Number(pricePerChunkXno) : XNO_PER_CHK;
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);

  const exactTotalXno = roundExact(totalChunks16KB * effectiveRateXno, 10);
  const visibleTotalXno = roundExact(exactTotalXno, 4);
  const exactRatePerMinXno = roundExact(exactTotalXno / safeMinutes, 10);
  const visibleRatePerMinXno = roundExact(exactRatePerMinXno, 4);

  const totalChk = Math.round(exactTotalXno / XNO_PER_CHK);
  const chkPerMin = Math.round(totalChk / safeMinutes);

  return {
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

/**
 * Fragmenta un archivo MP4 (H.264 8-bit + AAC) a fMP4 con cabecera moov multipista unificada,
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
    if (typeof onProgress === "function") {
      onProgress({ percent: pct, label });
    }
  };

  report(5, "Inspeccionando cabecera ISO BMFF y códecs...");

  // 1. Fragmentación progresiva en memoria con MP4Box + fusión de cabecera moov
  const fmp4File = await fragmentMp4ToFmp4File(file, pct => {
    report(5 + Math.round(pct * 0.75), `Fragmentando fMP4 (${pct}%)...`);
  });

  report(85, "Sembrando rollo fMP4 en swarm WebTorrent...");

  // 2. Siembra automática en WebTorrent para obtener magnetURI e infoHash
  const torrent = await seedFmp4FileInSwarm(torrentClient, fmp4File);

  report(95, "Calculando chunks de 16 KB y tarifas XNO / CHK...");

  // 3. Cálculo económico exacto por bloques de 16 KB
  const metrics = computeReelPricingMetrics(fmp4File.size, pricePerChunkXno, durationMinutes);

  report(100, "Rollo fMP4 listo y sembrándose en cabina.");

  return {
    fileName: fmp4File.name,
    fmp4File,
    magnetURI: torrent.magnetURI,
    infoHash: torrent.infoHash,
    ...metrics
  };
}

function seedFmp4FileInSwarm(torrentClient, fmp4File) {
  const trackers = ADMIN_CONFIG.trackers || [
    "ws://localhost:8000",
    "wss://tracker.openwebtorrent.com",
    "wss://tracker.btorrent.xyz",
    "wss://tracker.webtorrent.dev"
  ];

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Tiempo agotado al sembrar el archivo fMP4 en WebTorrent."));
    }, SEED_TIMEOUT_MS);

    torrentClient.seed(fmp4File, { announce: trackers }, seededTorrent => {
      clearTimeout(timeout);
      resolve(seededTorrent);
    });
  });
}

function validateAndConfigureTracks(mp4boxfile, info) {
  if (info.isFragmented) {
    throw new Error("El archivo seleccionado ya viene fragmentado. Usa el .mp4 estándar exportado desde HandBrake.");
  }

  const videoTrack = info.videoTracks?.[0];
  const audioTrack = info.audioTracks?.[0];

  if (!videoTrack) {
    throw new Error("El archivo no contiene pista de video válida.");
  }

  const vCodec = String(videoTrack.codec || "");
  if (!vCodec.startsWith("avc1")) {
    throw new Error(`Códec de video incompatible con MSE (${vCodec}). Exporta en H.264 (avc1).`);
  }

  if (/^avc1\.6e/i.test(vCodec)) {
    throw new Error(`Video H.264 10-bit (${vCodec}) no soportado en web. Exporta en 8-bit (yuv420p).`);
  }

  const aCodec = String(audioTrack?.codec || "");
  if (!audioTrack || !aCodec.startsWith("mp4a")) {
    throw new Error(
      `Audio incompatible (${aCodec || "sin pista de audio"}). Convierte la pista de audio a AAC (mp4a.40.2) en HandBrake.`
    );
  }

  // Configurar segmentos alineados de ~2 segundos en video y audio (descarta subtítulos/capítulos)
  const fps = videoTrack.nb_samples && videoTrack.duration && videoTrack.timescale
    ? Math.max(1, Math.round(videoTrack.nb_samples / (videoTrack.duration / videoTrack.timescale)))
    : 24;

  mp4boxfile.setSegmentOptions(videoTrack.id, null, {
    nbSamples: fps * 2,
    rapAlignement: true
  });

  const audioSampleRate = audioTrack.audio?.sample_rate || 48000;
  const audioSamplesPerFrag = Math.max(1, Math.round((audioSampleRate / 1024) * 2));
  mp4boxfile.setSegmentOptions(audioTrack.id, null, {
    nbSamples: audioSamplesPerFrag
  });
}

function fragmentMp4ToFmp4File(sourceFile, onPct) {
  return new Promise((resolve, reject) => {
    const mp4boxfile = window.MP4Box.createFile();
    const outputChunks = [];
    let initialized = false;
    let failed = false;

    const fail = err => {
      if (failed) return;
      failed = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    mp4boxfile.onError = err => fail(`Error MP4Box: ${err}`);

    mp4boxfile.onReady = info => {
      try {
        validateAndConfigureTracks(mp4boxfile, info);

        const initSegs = mp4boxfile.initializeSegmentation();
        const unifiedInitBuffer = mergeInitSegmentsToSingleMoov(initSegs);
        outputChunks.push(unifiedInitBuffer);

        initialized = true;
        mp4boxfile.start();
      } catch (err) {
        fail(err);
      }
    };

    mp4boxfile.onSegment = (id, _user, buffer, sampleNum) => {
      if (failed) return;
      outputChunks.push(buffer);
      if (typeof mp4boxfile.releaseUsedSamples === "function") {
        mp4boxfile.releaseUsedSamples(id, sampleNum);
      }
    };

    (async () => {
      try {
        let offset = 0;

        while (offset < sourceFile.size && !failed) {
          const slice = sourceFile.slice(offset, offset + SLICE_READ_BYTES);
          const buf = await slice.arrayBuffer();
          buf.fileStart = offset;

          const nextOffset = mp4boxfile.appendBuffer(buf);
          offset = (typeof nextOffset === "number" && nextOffset > offset)
            ? nextOffset
            : offset + buf.byteLength;

          if (typeof onPct === "function") {
            onPct(Math.min(99, Math.round((offset / sourceFile.size) * 100)));
          }
        }

        if (failed) return;
        mp4boxfile.flush();

        if (!initialized || outputChunks.length <= 1) {
          fail("No se generaron segmentos fMP4. Verifica que el MP4 tenga pistas H.264 y AAC válidas.");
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
        fail(err);
      }
    })();
  });
}

/**
 * Fusiona los segmentos de inicialización de MP4Box (initSegs[0] video + initSegs[1] audio)
 * en un único contenedor [ftyp + moov] con 2 pistas (trak + trex) válidas para MediaSource.
 */
function mergeInitSegmentsToSingleMoov(initSegs) {
  if (!initSegs || initSegs.length === 0) {
    throw new Error("MP4Box no generó segmentos de inicialización.");
  }
  if (initSegs.length === 1) {
    return initSegs[0].buffer;
  }

  const parseTopBoxes = buf => {
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const boxes = [];
    let off = 0;

    while (off + 8 <= bytes.length) {
      const size = view.getUint32(off);
      const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
      if (size < 8 || off + size > bytes.length) break;
      boxes.push({ type, offset: off, size, data: bytes.subarray(off, off + size) });
      off += size;
    }
    return boxes;
  };

  const primaryBoxes = parseTopBoxes(initSegs[0].buffer);
  const ftypBox = primaryBoxes.find(b => b.type === "ftyp");
  const primaryMoov = primaryBoxes.find(b => b.type === "moov");
  if (!primaryMoov) return initSegs[0].buffer;

  const moovInner = parseTopBoxes(primaryMoov.data.slice(8).buffer);
  const mvhdBox = moovInner.find(b => b.type === "mvhd");
  const primaryTraks = moovInner.filter(b => b.type === "trak");
  const primaryMvex = moovInner.find(b => b.type === "mvex");
  const mvexChildren = primaryMvex ? parseTopBoxes(primaryMvex.data.slice(8).buffer) : [];

  const extraTraks = [];
  const extraTrex = [];

  for (let i = 1; i < initSegs.length; i++) {
    const secBoxes = parseTopBoxes(initSegs[i].buffer);
    const secMoov = secBoxes.find(b => b.type === "moov");
    if (!secMoov) continue;

    const secInner = parseTopBoxes(secMoov.data.slice(8).buffer);
    extraTraks.push(...secInner.filter(b => b.type === "trak"));

    const secMvex = secInner.find(b => b.type === "mvex");
    if (secMvex) {
      const secMvexInner = parseTopBoxes(secMvex.data.slice(8).buffer);
      extraTrex.push(...secMvexInner.filter(b => b.type === "trex"));
    }
  }

  // Reconstruir mvex unificado (mehd + trex #1 + trex #2)
  const allMvexParts = [...mvexChildren, ...extraTrex];
  const mvexTotalSize = 8 + allMvexParts.reduce((acc, b) => acc + b.size, 0);
  const newMvex = new Uint8Array(mvexTotalSize);
  new DataView(newMvex.buffer).setUint32(0, mvexTotalSize);
  newMvex.set([0x6d, 0x76, 0x65, 0x78], 4); // 'mvex'

  let pos = 8;
  for (const part of allMvexParts) {
    newMvex.set(part.data, pos);
    pos += part.size;
  }

  // Reconstruir moov unificado (mvhd + trak #1 + trak #2 + mvex)
  const moovParts = [
    ...(mvhdBox ? [mvhdBox.data] : []),
    ...primaryTraks.map(t => t.data),
    ...extraTraks.map(t => t.data),
    newMvex
  ];
  const moovTotalSize = 8 + moovParts.reduce((acc, u8) => acc + u8.byteLength, 0);
  const newMoov = new Uint8Array(moovTotalSize);
  new DataView(newMoov.buffer).setUint32(0, moovTotalSize);
  newMoov.set([0x6d, 0x6f, 0x6f, 0x76], 4); // 'moov'

  pos = 8;
  for (const part of moovParts) {
    newMoov.set(part, pos);
    pos += part.byteLength;
  }

  // Concatenar ftyp + nuevo moov unificado
  const ftypBytes = ftypBox ? ftypBox.data : new Uint8Array(0);
  const finalInit = new Uint8Array(ftypBytes.byteLength + newMoov.byteLength);
  finalInit.set(ftypBytes, 0);
  finalInit.set(newMoov, ftypBytes.byteLength);

  return finalInit.buffer;
}