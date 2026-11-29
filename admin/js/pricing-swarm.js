/* ========================================================================
   NANFLIX // 35MM — MOTOR P2P, TARIFA NODO DEDICADO E INSPECCIÓN DE CHUNKS
   ubicacion: nanflix-admin/js/pricing-swarm.js
   ======================================================================== */

import {
  $,
  WIRE_CHUNK_BYTES,
  XNO_PER_CHK,
  logAdmin,
  roundVisibleXno,
  exactSettlementXno,
  xnoToChk,
  parseDurationMinutes
} from "./utils.js";
import {
  getRuntimeSettings,
  setRuntimePricePerChunk,
  getEffectiveTrackers
} from "./settings-store.js";

export function initWebTorrentSeeder() {
  if (!window.WebTorrent) {
    logAdmin("ADVERTENCIA: WebTorrent.js no está cargado.");
    return;
  }
  window.adminTorrentClient = new window.WebTorrent();
  const trackers = getEffectiveTrackers();
  if ($("swarmStatus")) {
    $("swarmStatus").textContent = `SEEDER P2P: LISTO (${trackers.length} TRACKERS)`;
  }
}

export async function syncDedicatedNodeChunkRate() {
  const settings = getRuntimeSettings();
  const seederUrl = String(settings.dedicatedSeederApi || "").trim().replace(/\/+$/, "");
  if (!seederUrl) return Number(settings.pricePerChunkXno);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${seederUrl}/status`, { signal: controller.signal });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const remoteRate = Number(data?.pricePerPieceXno ?? data?.ratePerChunkXno);
      if (Number.isFinite(remoteRate) && remoteRate > 0) {
        setRuntimePricePerChunk(remoteRate);
        if ($("pricePerChunkInput")) $("pricePerChunkInput").value = remoteRate;
        const chkPerChunk = xnoToChk(remoteRate);
        logAdmin(
          `Tarifa sincronizada desde Nodo Dedicado: ${chkPerChunk} CHK (${remoteRate} XNO) / chunk de 16 KB.`
        );
      }
    }
  } catch (_) {
    // Nodo dedicado local opcional: usa tarifa configurada en pestaña 2
  }

  return Number(getRuntimeSettings().pricePerChunkXno) || XNO_PER_CHK;
}

export function computeChunkPricingMetrics({ totalBytes, durationMinutes, pricePerChunkXno }) {
  const safeBytes = Math.max(0, Number(totalBytes) || 0);
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);
  const ratePerChunk = Number(pricePerChunkXno) > 0
    ? Number(pricePerChunkXno)
    : Number(getRuntimeSettings().pricePerChunkXno) || XNO_PER_CHK;

  const totalChunks16KB = Math.ceil(safeBytes / WIRE_CHUNK_BYTES);
  const exactTotalXno = exactSettlementXno(totalChunks16KB * ratePerChunk, 10);
  const exactRatePerMinXno = exactSettlementXno(exactTotalXno / safeMinutes, 10);

  const chkPerChunk = xnoToChk(ratePerChunk);
  const totalChk = xnoToChk(exactTotalXno);
  const chkPerMin = Math.round(totalChk / safeMinutes);

  return {
    wireChunkBytes: WIRE_CHUNK_BYTES,
    totalBytes: safeBytes,
    totalChunks16KB,
    pricePerChunkXno: exactSettlementXno(ratePerChunk, 12),
    chkPerChunk,
    totalChk,
    chkPerMin,
    exactTotalXno,
    exactRatePerMinXno,
    visibleTotalXno: roundVisibleXno(exactTotalXno, 4),
    visibleRatePerMinXno: roundVisibleXno(exactRatePerMinXno, 4)
  };
}

export function inspectTorrentMetadata(magnetURI, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const client = window.adminTorrentClient;
    if (!client) {
      reject(new Error("Cliente WebTorrent administrativo no inicializado."));
      return;
    }
    if (!magnetURI || !String(magnetURI).startsWith("magnet:?xt=urn:btih:")) {
      reject(new Error("El magnetURI de la bobina no es válido."));
      return;
    }

    const trackers = getEffectiveTrackers();
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Tiempo agotado (${timeoutMs / 1000}s) leyendo metadatos en el swarm.`));
    }, timeoutMs);

    const extractAndCleanup = (torrent, shouldRemoveAfter) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const totalBytes =
        Number(torrent.length) ||
        (torrent.files || []).reduce((acc, f) => acc + (Number(f.length) || 0), 0);
      const nativePieceLength = Number(torrent.pieceLength) || WIRE_CHUNK_BYTES;
      const nativePiecesCount = Array.isArray(torrent.pieces)
        ? torrent.pieces.length
        : Math.ceil(totalBytes / nativePieceLength);

      const meta = {
        infoHash: torrent.infoHash,
        name: torrent.name,
        totalBytes,
        nativePieceLength,
        nativePiecesCount,
        totalChunks16KB: Math.ceil(totalBytes / WIRE_CHUNK_BYTES)
      };

      if (shouldRemoveAfter && !torrent.destroyed) {
        try {
          client.remove(torrent.infoHash, { destroyStore: true });
        } catch (_) {}
      }

      resolve(meta);
    };

    const existing = client.get(magnetURI);
    if (existing) {
      if (existing.ready && existing.length > 0) {
        extractAndCleanup(existing, false);
      } else {
        existing.once("metadata", () => extractAndCleanup(existing, false));
      }
      return;
    }

    client.add(magnetURI, { announce: trackers }, torrent => {
      extractAndCleanup(torrent, true);
    });
  });
}

export async function recalculateCatalogPricingFromTorrents(catalogItems) {
  const ratePerChunk = await syncDedicatedNodeChunkRate();

  for (let i = 0; i < catalogItems.length; i++) {
    const item = catalogItems[i];
    const hasRealHash =
      item.magnetURI &&
      !item.magnetURI.includes("0000000000000000000000000000000000000000");
    let totalBytes = Number(item.totalBytes) || 0;

    if (hasRealHash) {
      try {
        logAdmin(`Inspeccionando chunks de "${item.title}" en swarm P2P...`);
        const meta = await inspectTorrentMetadata(item.magnetURI);
        totalBytes = meta.totalBytes;
        item.infoHash = meta.infoHash;
        item.nativePieceLength = meta.nativePieceLength;
        item.nativePiecesCount = meta.nativePiecesCount;
      } catch (inspectErr) {
        logAdmin(`Aviso en "${item.title}": ${inspectErr.message} (usando bytes cacheados).`);
      }
    }

    const durationMinutes = parseDurationMinutes(item.duration);
    const pricing = computeChunkPricingMetrics({
      totalBytes,
      durationMinutes,
      pricePerChunkXno: ratePerChunk
    });

    item.id = i;
    item.totalBytes = pricing.totalBytes;
    item.wireChunkBytes = pricing.wireChunkBytes;
    item.totalChunks16KB = pricing.totalChunks16KB;
    item.pricePerChunkXno = pricing.pricePerChunkXno;
    item.chkPerChunk = pricing.chkPerChunk;
    item.totalChk = pricing.totalChk;
    item.chkPerMin = pricing.chkPerMin;
    item.ratePerMin = pricing.visibleRatePerMinXno;
    item.visibleTotalXno = pricing.visibleTotalXno;
    item.exactRatePerMinXno = pricing.exactRatePerMinXno;
    item.exactTotalXno = pricing.exactTotalXno;
  }

  return catalogItems;
}