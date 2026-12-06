/* ========================================================================
   NANFLIX // 35MM — PROCESADOR FMP4 (MP4BOX) + SIEMBRA P2P ZERO-COPY
   ubicacion: nanflix/admin/js/fmp4-processor.js
   ======================================================================== */

import { getEffectiveTrackers } from "./settings-store.js";

export const WIRE_CHUNK_BYTES = 16384; // 16 KB
export const XNO_PER_CHK = 0.0000000001; // 1e-10 XNO

const SLICE_READ_BYTES = 2 * 1024 * 1024; // 2 MB por bloque de lectura progresiva
const MIN_SEED_TIMEOUT_MS = 60000;
const MAX_SEED_TIMEOUT_MS = 180000;
const MS_PER_MB_HASH_BUDGET = 250;
const VISIBLE_XNO_DECIMALS = 6;
const LOG_TAG = "[NANFLIX ADMIN // FMP4-PROCESSOR]";

const BOX_MVEX = [0x6d, 0x76, 0x65, 0x78]; // 'mvex'
const BOX_MOOV = [0x6d, 0x6f, 0x6f, 0x76]; // 'moov'

/* ------------------------------------------------------------------------
   1. TELEMETRÍA Y UTILIDADES NUMÉRICAS
   ------------------------------------------------------------------------ */

function logFmp4(level, message, meta = null) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
}

function roundExact(val, decimals = 10) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function computeDynamicSeedTimeoutMs(sizeBytes) {
  const sizeMB = (Number(sizeBytes) || 0) / (1024 * 1024);
  const scaled = Math.round(sizeMB * MS_PER_MB_HASH_BUDGET);
  return Math.max(MIN_SEED_TIMEOUT_MS, Math.min(MAX_SEED_TIMEOUT_MS, scaled));
}

/* ------------------------------------------------------------------------
   2. CÁLCULO ECONÓMICO (CHUNKS 16 KB ↔ CHK ↔ XNO)
   ------------------------------------------------------------------------ */

export function computeReelPricingMetrics(totalBytes, pricePerChunkXno = XNO_PER_CHK, durationMinutes = 90) {
  const safeBytes = Math.max(0, Number(totalBytes) || 0);
  const totalChunks16KB = Math.ceil(safeBytes / WIRE_CHUNK_BYTES);
  const effectiveRateXno = Number(pricePerChunkXno) > 0 ? Number(pricePerChunkXno) : XNO_PER_CHK;
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);

  const exactTotalXno = roundExact(totalChunks16KB * effectiveRateXno, 10);
  const visibleTotalXno = roundExact(exactTotalXno, VISIBLE_XNO_DECIMALS);
  const exactRatePerMinXno = roundExact(exactTotalXno / safeMinutes, 10);
  const visibleRatePerMinXno = roundExact(exactRatePerMinXno, VISIBLE_XNO_DECIMALS);

  const chkPerChunk = Math.round(effectiveRateXno / XNO_PER_CHK);
  const totalChk = Math.round(exactTotalXno / XNO_PER_CHK);
  const chkPerMin = Math.round(totalChk / safeMinutes);

  return {
    wireChunkBytes: WIRE_CHUNK_BYTES,
    totalBytes: safeBytes,
    totalChunks16KB,
    pricePerChunkXno: roundExact(effectiveRateXno, 12),
    chkPerChunk,
    totalChk,
    chkPerMin,
    exactTotalXno,
    visibleTotalXno,
    exactRatePerMinXno,
    visibleRatePerMinXno
  };
}

/* ------------------------------------------------------------------------
   3. ORQUESTADOR PRINCIPAL: FRAGMENTACIÓN + SIEMBRA P2P + MÉTRICAS
   ------------------------------------------------------------------------ */

export async function processAndSeedReelVideo(file, {
  torrentClient,
  pricePerChunkXno = XNO_PER_CHK,
  durationMinutes = null,
  onProgress
} = {}) {
  const tStart = performance.now();

  assertValidProcessingInputs(file, torrentClient);

  logFmp4("info", `Iniciando pipeline fMP4 para "${file.name}"`, {
    originalSizeMB: Number((file.size / (1024 * 1024)).toFixed(2)),
    pricePerChunkXno,
    requestedDurationMinutes: durationMinutes
  });

  const report = (pct, label) => {
    if (typeof onProgress === "function") {
      onProgress({ percent: pct, label });
    }
  };

  report(5, "Inspeccionando cabecera ISO BMFF y códecs...");

  // 1. Fragmentación progresiva en memoria con MP4Box → File segmentado Zero-Copy
  const { fmp4File, mediaMeta } = await fragmentMp4ToFile(file, pct => {
    report(5 + Math.round(pct * 0.75), `Fragmentando fMP4 (${pct}%)...`);
  });

  const sizeMB = (fmp4File.size / (1024 * 1024)).toFixed(1);
  report(85, `Calculando SHA-1 y sembrando ${sizeMB} MB en swarm WebTorrent...`);

  // 2. Siembra P2P respaldada directamente por fmp4File sin duplicar en MemoryChunkStore
  const torrent = await seedFmp4FileInSwarm(torrentClient, fmp4File);
  const normalizedInfoHash = String(torrent?.infoHash || "").trim().toLowerCase();

  if (!normalizedInfoHash) {
    throw new Error("WebTorrent finalizó la siembra sin generar un infoHash válido.");
  }

  report(95, "Calculando chunks de 16 KB y tarifas XNO / CHK...");

  const effectiveDurationMin = Number(durationMinutes) > 0
    ? Number(durationMinutes)
    : mediaMeta.durationMinutes;

  const metrics = computeReelPricingMetrics(fmp4File.size, pricePerChunkXno, effectiveDurationMin);
  const elapsedSec = ((performance.now() - tStart) / 1000).toFixed(2);

  report(100, "Rollo fMP4 listo y sembrándose en cabina.");

  const output = {
    fileName: fmp4File.name,
    fmp4File,
    torrent,
    magnetURI: torrent.magnetURI,
    infoHash: normalizedInfoHash,
    detectedDurationMinutes: mediaMeta.durationMinutes,
    detectedDurationSeconds: mediaMeta.durationSeconds,
    mimeCodec: mediaMeta.mimeCodec,
    mseSupportedLocally: mediaMeta.mseSupportedLocally,
    ...metrics
  };

  logFmp4("info", `Pipeline completado en ${elapsedSec}s → "${fmp4File.name}"`, {
    infoHash: output.infoHash,
    durationMin: effectiveDurationMin,
    totalChunks16KB: output.totalChunks16KB,
    totalChk: output.totalChk,
    exactTotalXno: output.exactTotalXno,
    visibleTotalXno: output.visibleTotalXno
  });

  return output;
}

function assertValidProcessingInputs(file, torrentClient) {
  if (!file) {
    logFmp4("warn", "Abortado: no se recibió ningún archivo de video.");
    throw new Error("Selecciona primero un archivo de video (.mp4).");
  }
  if (/_fmp4(?:\s*\(\d+\))?\.mp4$/i.test(file.name)) {
    logFmp4("warn", `Abortado: el archivo "${file.name}" ya posee sufijo _FMP4.`);
    throw new Error(`El archivo "${file.name}" ya está fragmentado (_FMP4). Selecciona el .mp4 original.`);
  }
  if (!window.MP4Box) {
    logFmp4("error", "Dependencia faltante: window.MP4Box no está disponible.");
    throw new Error("Librería mp4box.all.min.js no cargada en nanflix-admin.");
  }
  if (!torrentClient) {
    logFmp4("error", "Dependencia faltante: torrentClient no inicializado.");
    throw new Error("Cliente WebTorrent administrativo no inicializado.");
  }
}

/* ------------------------------------------------------------------------
   4. SIEMBRA EN SWARM WEBTORRENT (CHUNK STORE ZERO-COPY SOBRE FILE)
   ------------------------------------------------------------------------ */

function computeOptimalPieceLength(sizeBytes) {
  const sizeMB = (Number(sizeBytes) || 0) / (1024 * 1024);
  if (sizeMB >= 400) return 4 * 1024 * 1024; // 4 MB
  if (sizeMB >= 150) return 2 * 1024 * 1024; // 2 MB
  return 524288;                             // 512 KB
}

function createZeroCopyFileStore(sourceFile) {
  return function ZeroCopyFileChunkStore(chunkLength, storeOpts = {}) {
    const totalLength = Number(storeOpts.length) || sourceFile.size;
    let closed = false;

    this.chunkLength = chunkLength;

    this.put = function (_index, _buf, cb) {
      if (typeof cb === "function") {
        queueMicrotask(() => cb(null));
      }
    };

    this.get = function (index, opts, cb) {
      if (typeof opts === "function") {
        cb = opts;
        opts = {};
      }
      opts = opts || {};

      if (closed) {
        cb?.(new Error("ZeroCopyFileChunkStore cerrado."));
        return;
      }

      const start = index * chunkLength + (Number(opts.offset) || 0);
      const maxLen = Math.max(0, totalLength - start);
      const requestedLen = typeof opts.length === "number"
        ? Math.min(opts.length, maxLen)
        : Math.min(chunkLength - (Number(opts.offset) || 0), maxLen);

      if (requestedLen <= 0) {
        cb?.(null, new Uint8Array(0));
        return;
      }

      sourceFile
        .slice(start, start + requestedLen)
        .arrayBuffer()
        .then(ab => cb?.(null, new Uint8Array(ab)))
        .catch(err => cb?.(err));
    };

    this.close = function (cb) {
      closed = true;
      cb?.(null);
    };

    this.destroy = function (cb) {
      closed = true;
      cb?.(null);
    };
  };
}

function seedFmp4FileInSwarm(torrentClient, fmp4File) {
  const trackers = getEffectiveTrackers();
  const seedStart = performance.now();
  const sizeMB = Number((fmp4File.size / (1024 * 1024)).toFixed(2));
  const pieceLength = computeOptimalPieceLength(fmp4File.size);
  const timeoutMs = computeDynamicSeedTimeoutMs(fmp4File.size);
  const ZeroCopyStore = createZeroCopyFileStore(fmp4File);

  // Si existe una siembra previa con el mismo nombre de archivo, reutilizarla o limpiarla
  const existingReady = torrentClient.torrents?.find(
    t => t && !t.destroyed && t.ready && t.infoHash && t.name === fmp4File.name && t.length === fmp4File.size
  );
  if (existingReady) {
    logFmp4("info", `Reutilizando siembra activa existente para "${fmp4File.name}" (${existingReady.infoHash}).`);
    return Promise.resolve(existingReady);
  }

  logFmp4("info", `Sembrando "${fmp4File.name}" en WebTorrent (${trackers.length} trackers)...`, {
    trackers,
    sizeMB,
    pieceLengthKB: Math.round(pieceLength / 1024),
    timeoutMs
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let torrentRef = null;
    let hashComputed = false;

    const destroyOrphanSeed = () => {
      try {
        if (torrentRef && typeof torrentRef.destroy === "function" && !torrentRef.destroyed) {
          torrentRef.destroy({ destroyStore: true });
          return;
        }
        const orphan = torrentClient.torrents?.find(
          t => t && !t.destroyed && !t.ready && t.name === fmp4File.name
        );
        if (orphan && typeof orphan.destroy === "function") {
          orphan.destroy({ destroyStore: true });
        }
      } catch (_) {}
    };

    const finishWithError = err => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      destroyOrphanSeed();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const timeout = setTimeout(() => {
      const stage = hashComputed ? "registrar store Zero-Copy" : "calcular hashes SHA-1";
      logFmp4("error", `Timeout (${timeoutMs} ms) al ${stage} de "${fmp4File.name}".`);
      finishWithError(
        new Error(`Tiempo agotado (${Math.round(timeoutMs / 1000)}s) al ${stage} (${sizeMB} MB) en WebTorrent.`)
      );
    }, timeoutMs);

    try {
      torrentRef = torrentClient.seed(
        fmp4File,
        {
          name: fmp4File.name,
          announce: trackers,
          pieceLength,
          store: ZeroCopyStore
        },
        seededTorrent => {
          if (settled) {
            try {
              seededTorrent?.destroy?.({ destroyStore: true });
            } catch (_) {}
            return;
          }
          settled = true;
          clearTimeout(timeout);

          const elapsedMs = (performance.now() - seedStart).toFixed(0);
          logFmp4("info", `Siembra activa en ${elapsedMs} ms | infoHash: ${seededTorrent.infoHash}`, {
            pieceLength: seededTorrent.pieceLength,
            magnetURI: seededTorrent.magnetURI
          });

          resolve(seededTorrent);
        }
      );

      if (torrentRef && typeof torrentRef.once === "function") {
        torrentRef.once("infoHash", hash => {
          hashComputed = true;
          const hashMs = (performance.now() - seedStart).toFixed(0);
          logFmp4("info", `SHA-1 completado en ${hashMs} ms (infoHash: ${hash}). Activando seeder...`);
        });

        torrentRef.once("error", err => {
          const msg = String(err?.message || err || "");
          const dupMatch = msg.match(/duplicate torrent\s+([0-9a-f]{40})/i);
          if (dupMatch) {
            const existing = torrentClient.get(dupMatch[1].toLowerCase());
            if (existing && !existing.destroyed && existing.infoHash) {
              settled = true;
              clearTimeout(timeout);
              logFmp4("info", `Torrent ya activo en cliente (${existing.infoHash}); enlazando instancia.`);
              resolve(existing);
              return;
            }
          }
          logFmp4("error", `Error de WebTorrent al sembrar "${fmp4File.name}": ${msg}`);
          finishWithError(err);
        });
      }
    } catch (seedErr) {
      finishWithError(seedErr);
    }
  });
}

/* ------------------------------------------------------------------------
   5. VALIDACIÓN DE PISTAS Y FRAGMENTACIÓN ISO BMFF (MP4BOX)
   ------------------------------------------------------------------------ */

function validateAndConfigureTracks(mp4boxfile, info) {
  const durationSeconds = info.duration && info.timescale
    ? Number((info.duration / info.timescale).toFixed(2))
    : 0;
  const durationMinutes = durationSeconds > 0
    ? Math.max(1, Math.round(durationSeconds / 60))
    : 90;

  logFmp4("debug", "Metadatos ISO BMFF extraídos por MP4Box:", {
    isFragmented: info.isFragmented,
    durationSeconds,
    durationMinutes,
    videoTracks: info.videoTracks?.map(t => ({
      id: t.id,
      codec: t.codec,
      width: t.video?.width,
      height: t.video?.height
    })),
    audioTracks: info.audioTracks?.map(t => ({
      id: t.id,
      codec: t.codec,
      sampleRate: t.audio?.sample_rate
    }))
  });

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

  if (/^avc1\.(6e|7a|f4)/i.test(vCodec)) {
    throw new Error(`Perfil H.264 (${vCodec}) no soportado en navegadores web. Exporta en 8-bit (yuv420p).`);
  }

  const aCodec = String(audioTrack?.codec || "");
  if (!audioTrack || !aCodec.startsWith("mp4a")) {
    throw new Error(
      `Audio incompatible (${aCodec || "sin pista de audio"}). Convierte la pista de audio a AAC (mp4a.40.2) en HandBrake.`
    );
  }

  const mimeCodec = `video/mp4; codecs="${vCodec}, ${aCodec}"`;
  const mseSupportedLocally = typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(mimeCodec);

  if (!mseSupportedLocally) {
    logFmp4(
      "warn",
      `Este navegador/SO no reporta soporte MSE local para ${mimeCodec}, pero el contenedor fMP4 generado será válido para clientes con soporte H.264/AAC.`
    );
  }

  const fps = videoTrack.nb_samples && videoTrack.duration && videoTrack.timescale
    ? Math.max(1, Math.round(videoTrack.nb_samples / (videoTrack.duration / videoTrack.timescale)))
    : 24;

  const videoSamplesPerFrag = fps * 2;
  mp4boxfile.setSegmentOptions(videoTrack.id, null, {
    nbSamples: videoSamplesPerFrag,
    rapAlignement: true
  });

  const audioSampleRate = audioTrack.audio?.sample_rate || 48000;
  const audioSamplesPerFrag = Math.max(1, Math.round((audioSampleRate / 1024) * 2));
  mp4boxfile.setSegmentOptions(audioTrack.id, null, {
    nbSamples: audioSamplesPerFrag
  });

  logFmp4(
    "info",
    `Pistas validadas (~2s/frag): Video=${vCodec} (${fps} fps, ${videoSamplesPerFrag} samples) | Audio=${aCodec} (${audioSampleRate} Hz) | Duración=${durationMinutes} min`
  );

  return {
    durationSeconds,
    durationMinutes,
    mimeCodec,
    mseSupportedLocally
  };
}

function fragmentMp4ToFile(sourceFile, onPct) {
  return new Promise((resolve, reject) => {
    let mp4boxfile = window.MP4Box.createFile();
    let outputChunks = [];
    let segmentCount = 0;
    let initialized = false;
    let failed = false;
    let lastLoggedMilestone = -1;
    let mediaMeta = {
      durationSeconds: 0,
      durationMinutes: 90,
      mimeCodec: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
      mseSupportedLocally: true
    };

    const fail = err => {
      if (failed) return;
      failed = true;
      outputChunks = [];
      mp4boxfile = null;
      const errorObj = err instanceof Error ? err : new Error(String(err));
      logFmp4("error", `Fallo durante fragmentación MP4Box: ${errorObj.message}`, errorObj);
      reject(errorObj);
    };

    mp4boxfile.onError = err => fail(`Error MP4Box: ${err}`);

    mp4boxfile.onReady = info => {
      try {
        mediaMeta = validateAndConfigureTracks(mp4boxfile, info);

        const initSegs = mp4boxfile.initializeSegmentation();
        const unifiedInitBuffer = mergeInitSegmentsToSingleMoov(initSegs);
        outputChunks.push(unifiedInitBuffer);

        initialized = true;
        logFmp4("debug", `Segmentación inicializada (${initSegs.length} pista(s) → cabecera unificada de ${unifiedInitBuffer.byteLength} bytes).`);
        mp4boxfile.start();
      } catch (err) {
        fail(err);
      }
    };

    mp4boxfile.onSegment = (id, _user, buffer, sampleNum) => {
      if (failed) return;
      outputChunks.push(buffer);
      segmentCount += 1;
      if (typeof mp4boxfile.releaseUsedSamples === "function") {
        mp4boxfile.releaseUsedSamples(id, sampleNum);
      }
    };

    (async () => {
      try {
        let offset = 0;
        let bytesProcessed = 0;
        let backwardSeekCount = 0;

        while (offset < sourceFile.size && !failed) {
          const slice = sourceFile.slice(offset, offset + SLICE_READ_BYTES);
          const buf = await slice.arrayBuffer();
          buf.fileStart = offset;
          bytesProcessed += buf.byteLength;

          const nextOffset = mp4boxfile.appendBuffer(buf);
          if (typeof nextOffset === "number" && nextOffset >= 0 && nextOffset !== offset) {
            if (nextOffset < offset) {
              backwardSeekCount += 1;
              if (backwardSeekCount > 4) {
                fail("Bucle de búsqueda detectado en el contenedor MP4.");
                return;
              }
            }
            offset = nextOffset;
          } else {
            offset += buf.byteLength;
          }

          const effectiveRatio = Math.min(0.99, Math.max(offset, bytesProcessed) / sourceFile.size);
          const pct = Math.min(99, Math.round(effectiveRatio * 100));
          const milestone = Math.floor(pct / 25) * 25;
          if (milestone > lastLoggedMilestone && milestone > 0) {
            lastLoggedMilestone = milestone;
            logFmp4("debug", `Lectura y fragmentación ISO BMFF: ${milestone}% (${segmentCount} fragmentos moof/mdat generados)`);
          }

          if (typeof onPct === "function") {
            onPct(pct);
          }
        }

        if (failed) return;
        mp4boxfile.flush();
        mp4boxfile = null;

        if (!initialized || outputChunks.length <= 1) {
          fail("No se generaron segmentos fMP4. Verifica que el MP4 tenga pistas H.264 y AAC válidas.");
          return;
        }

        const cleanBase = sourceFile.name.replace(/\.[^/.]+$/, "");
        const fmp4FileName = `${cleanBase}_FMP4.mp4`;

        const fmp4File = new File(outputChunks, fmp4FileName, {
          type: "video/mp4",
          lastModified: Date.now()
        });
        outputChunks = [];

        logFmp4("info", `Archivo fMP4 ensamblado (Zero-Copy): "${fmp4FileName}"`, {
          segmentCount,
          originalBytes: sourceFile.size,
          fmp4Bytes: fmp4File.size,
          overheadKB: Number(((fmp4File.size - sourceFile.size) / 1024).toFixed(2))
        });

        onPct?.(100);
        resolve({ fmp4File, mediaMeta });
      } catch (err) {
        fail(err);
      }
    })();
  });
}

/* ------------------------------------------------------------------------
   6. CONSTRUCCIÓN DE ÁTOMOS ISO BMFF ([ftyp + moov] UNIFICADO)
   ------------------------------------------------------------------------ */

function toUint8View(input) {
  if (!input) return new Uint8Array(0);
  if (input instanceof Uint8Array) return input;
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input);
  }
  return new Uint8Array(0);
}

function parseIsoBoxes(input) {
  const uint8View = toUint8View(input);
  const view = new DataView(uint8View.buffer, uint8View.byteOffset, uint8View.byteLength);
  const boxes = [];
  let off = 0;

  while (off + 8 <= uint8View.byteLength) {
    const size = view.getUint32(off);
    const type = String.fromCharCode(
      uint8View[off + 4],
      uint8View[off + 5],
      uint8View[off + 6],
      uint8View[off + 7]
    );
    if (size < 8 || off + size > uint8View.byteLength) break;
    boxes.push({
      type,
      offset: off,
      size,
      data: uint8View.subarray(off, off + size)
    });
    off += size;
  }

  return boxes;
}

function buildIsoBox(fourCCBytes, childArrays) {
  const totalSize = 8 + childArrays.reduce((acc, u8) => acc + u8.byteLength, 0);
  const box = new Uint8Array(totalSize);
  new DataView(box.buffer).setUint32(0, totalSize);
  box.set(fourCCBytes, 4);

  let pos = 8;
  for (const part of childArrays) {
    box.set(part, pos);
    pos += part.byteLength;
  }
  return box;
}

function mergeInitSegmentsToSingleMoov(initSegs) {
  if (!initSegs || initSegs.length === 0) {
    throw new Error("MP4Box no generó segmentos de inicialización.");
  }
  if (initSegs.length === 1) {
    logFmp4("debug", "Solo 1 segmento de inicialización detectado; omitiendo fusión moov.");
    return initSegs[0].buffer;
  }

  const primaryBoxes = parseIsoBoxes(initSegs[0].buffer);
  const ftypBox = primaryBoxes.find(b => b.type === "ftyp");
  const primaryMoov = primaryBoxes.find(b => b.type === "moov");
  if (!primaryMoov) return initSegs[0].buffer;

  const moovInner = parseIsoBoxes(primaryMoov.data.subarray(8));
  const mvhdBox = moovInner.find(b => b.type === "mvhd");
  const primaryTraks = moovInner.filter(b => b.type === "trak");
  const primaryMvex = moovInner.find(b => b.type === "mvex");
  const mvexChildren = primaryMvex ? parseIsoBoxes(primaryMvex.data.subarray(8)) : [];

  const extraTraks = [];
  const extraTrex = [];

  for (let i = 1; i < initSegs.length; i++) {
    const secBoxes = parseIsoBoxes(initSegs[i].buffer);
    const secMoov = secBoxes.find(b => b.type === "moov");
    if (!secMoov) continue;

    const secInner = parseIsoBoxes(secMoov.data.subarray(8));
    extraTraks.push(...secInner.filter(b => b.type === "trak"));

    const secMvex = secInner.find(b => b.type === "mvex");
    if (secMvex) {
      const secMvexInner = parseIsoBoxes(secMvex.data.subarray(8));
      extraTrex.push(...secMvexInner.filter(b => b.type === "trex"));
    }
  }

  const newMvex = buildIsoBox(BOX_MVEX, [
    ...mvexChildren.map(b => b.data),
    ...extraTrex.map(b => b.data)
  ]);

  const newMoov = buildIsoBox(BOX_MOOV, [
    ...(mvhdBox ? [mvhdBox.data] : []),
    ...primaryTraks.map(t => t.data),
    ...extraTraks.map(t => t.data),
    newMvex
  ]);

  const ftypBytes = ftypBox ? ftypBox.data : new Uint8Array(0);
  const finalInit = new Uint8Array(ftypBytes.byteLength + newMoov.byteLength);
  finalInit.set(ftypBytes, 0);
  finalInit.set(newMoov, ftypBytes.byteLength);

  logFmp4("debug", "Átomos [ftyp + moov] fusionados correctamente para MediaSource.", {
    totalTraks: primaryTraks.length + extraTraks.length,
    initHeaderBytes: finalInit.byteLength
  });

  return finalInit.buffer;
}