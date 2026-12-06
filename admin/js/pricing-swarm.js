/* ========================================================================
   NANFLIX // 35MM — MOTOR P2P, TARIFA NODO DEDICADO E INSPECCIÓN DE CHUNKS
   ubicacion: nanflix/admin/js/pricing-swarm.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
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

const DEFAULT_INSPECT_TIMEOUT_MS = 15000;
const STATUS_FETCH_TIMEOUT_MS = 2500;
const INSPECT_CONCURRENCY = 3;
const VISIBLE_XNO_DECIMALS = 6;
const MAGNET_BTIH_REGEX = /^magnet:\?xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})/i;
const PGP_FINGERPRINT_40_REGEX = /^[A-F0-9]{40}$/;
const FALLBACK_ADMIN_FINGERPRINT = "0000000000000000000000000000000000000001";

const inFlightInspections = new Map();

function extractInfoHashFromMagnet(magnetURI) {
  const match = String(magnetURI || "").trim().match(MAGNET_BTIH_REGEX);
  return match ? match[1].toLowerCase() : "";
}

function resolveCabinWalletAddress(settings) {
  const raw =
    settings?.theaterWallet ||
    sessionStorage.getItem("nanflix_admin_nano_addr") ||
    localStorage.getItem("nanflix_admin_nano_addr") ||
    "";
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");
}

function resolveAdminPgpFingerprint(settings) {
  const candidates = [
    settings?.adminFingerprint,
    ADMIN_CONFIG?.adminPgp?.fingerprint,
    FALLBACK_ADMIN_FINGERPRINT
  ];
  for (const candidate of candidates) {
    const clean = String(candidate || "").replace(/\s+/g, "").toUpperCase();
    if (PGP_FINGERPRINT_40_REGEX.test(clean)) {
      return clean;
    }
  }
  return FALLBACK_ADMIN_FINGERPRINT;
}

/**
 * Construye la extensión BEP-10 (nanflix_xno_wire) para que el nodo dedicado PTQVI
 * reconozca la cabina administrativa y no cierre el túnel WebRTC a los 8 segundos.
 */
function createAdminBep10Extension() {
  const textEncoder = new TextEncoder();

  function NanflixAdminWireExtension(wire) {
    this._wire = wire;
  }

  NanflixAdminWireExtension.prototype.name = "nanflix_xno_wire";

  NanflixAdminWireExtension.prototype.onExtendedHandshake = function (handshake) {
    const peerSupportsExt =
      Boolean(handshake?.m?.nanflix_xno_wire) ||
      Boolean(this._wire?.peerExtendedMapping?.nanflix_xno_wire);
    if (!peerSupportsExt) return;

    const settings = getRuntimeSettings();
    const wallet = resolveCabinWalletAddress(settings);
    if (!wallet) return;

    const pgpFingerprint = resolveAdminPgpFingerprint(settings);

    try {
      const payload = JSON.stringify({
        protocol: "nanflix_xno_wire",
        role: "ADMIN_CABIN",
        wallet,
        pgpFingerprint
      });
      this._wire.extended("nanflix_xno_wire", textEncoder.encode(payload));
    } catch (_) {}
  };

  NanflixAdminWireExtension.prototype.onMessage = function () {
    // El seeder administrativo solo anuncia credenciales para mantener el canal abierto
  };

  return NanflixAdminWireExtension;
}

function attachAdminBep10ToTorrent(torrent) {
  if (!torrent || torrent._nanflixAdminBep10Bound) return;
  torrent._nanflixAdminBep10Bound = true;

  const AdminExtension = createAdminBep10Extension();
  const bindWire = wire => {
    if (!wire || wire._nanflixAdminWireBound) return;
    wire._nanflixAdminWireBound = true;
    try {
      wire.use(AdminExtension);
    } catch (_) {}
  };

  if (Array.isArray(torrent.wires)) {
    torrent.wires.forEach(bindWire);
  }
  torrent.on("wire", bindWire);
}

export function initWebTorrentSeeder() {
  if (!window.WebTorrent) {
    logAdmin("ADVERTENCIA: WebTorrent.js no está cargado.");
    return null;
  }

  if (!window.adminTorrentClient || window.adminTorrentClient.destroyed) {
    window.adminTorrentClient = new window.WebTorrent();
    window.adminTorrentClient.on("torrent", attachAdminBep10ToTorrent);
    window.adminTorrentClient.on("error", err => {
      logAdmin(`Aviso motor WebTorrent admin: ${err?.message || err}`);
    });
  } else if (Array.isArray(window.adminTorrentClient.torrents)) {
    window.adminTorrentClient.torrents.forEach(attachAdminBep10ToTorrent);
  }

  const trackers = getEffectiveTrackers();
  if ($("swarmStatus")) {
    $("swarmStatus").textContent = `SEEDER P2P: LISTO (${trackers.length} TRACKERS)`;
  }
  return window.adminTorrentClient;
}

async function fetchJsonWithTimeout(url, headers = {}, timeoutMs = STATUS_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers,
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function syncDedicatedNodeChunkRate() {
  const settings = getRuntimeSettings();
  const seederUrl = String(settings.dedicatedSeederApi || "").trim().replace(/\/+$/, "");
  if (!seederUrl) return Number(settings.pricePerChunkXno) || XNO_PER_CHK;

  const ptqviToken = String(
    sessionStorage.getItem("ptqvi_admin_token") ||
    localStorage.getItem("ptqvi_admin_token") ||
    ""
  ).trim();
  const headers = ptqviToken ? { "X-PTQVI-Token": ptqviToken } : {};

  let data = await fetchJsonWithTimeout(`${seederUrl}/status`, headers);
  if (!data && !/\/api$/i.test(seederUrl)) {
    data = await fetchJsonWithTimeout(`${seederUrl}/api/status`, headers);
  }

  if (data) {
    const remoteRate = Number(
      data?.pricePerPieceXno ??
      data?.ratePerChunkXno ??
      data?.p2p?.pricePerPieceXno
    );
    if (Number.isFinite(remoteRate) && remoteRate > 0) {
      setRuntimePricePerChunk(remoteRate);
      if ($("pricePerChunkInput")) $("pricePerChunkInput").value = remoteRate;
      const chkPerChunk = xnoToChk(remoteRate);
      logAdmin(
        `Tarifa sincronizada desde Nodo Dedicado: ${chkPerChunk} CHK (${remoteRate} XNO) / chunk de 16 KB.`
      );
    }
  }

  return Number(getRuntimeSettings().pricePerChunkXno) || XNO_PER_CHK;
}

export function computeChunkPricingMetrics({ totalBytes, durationMinutes, pricePerChunkXno }) {
  const safeBytes = Math.max(0, Number(totalBytes) || 0);
  const safeMinutes = Math.max(1, Number(durationMinutes) || 90);
  const rawRate = Number(pricePerChunkXno);
  const ratePerChunk = Number.isFinite(rawRate) && rawRate > 0
    ? rawRate
    : Number(getRuntimeSettings().pricePerChunkXno) || XNO_PER_CHK;

  const totalChunks16KB = Math.ceil(safeBytes / WIRE_CHUNK_BYTES);
  const chkPerChunk = ratePerChunk > 0 ? Math.max(1, xnoToChk(ratePerChunk)) : 0;
  const totalChk = totalChunks16KB * chkPerChunk;
  const chkPerMin = Math.round(totalChk / safeMinutes);

  const exactPricePerChunkXno = exactSettlementXno(ratePerChunk, 12);
  const exactTotalXno = exactSettlementXno(totalChunks16KB * exactPricePerChunkXno, 12);
  const exactRatePerMinXno = exactSettlementXno(exactTotalXno / safeMinutes, 12);

  return {
    wireChunkBytes: WIRE_CHUNK_BYTES,
    totalBytes: safeBytes,
    totalChunks16KB,
    pricePerChunkXno: exactPricePerChunkXno,
    chkPerChunk,
    totalChk,
    chkPerMin,
    exactTotalXno,
    exactRatePerMinXno,
    visibleTotalXno: roundVisibleXno(exactTotalXno, VISIBLE_XNO_DECIMALS),
    visibleRatePerMinXno: roundVisibleXno(exactRatePerMinXno, VISIBLE_XNO_DECIMALS)
  };
}

export function inspectTorrentMetadata(magnetURI, timeoutMs = DEFAULT_INSPECT_TIMEOUT_MS) {
  const cleanMagnet = String(magnetURI || "").trim();
  const expectedHash = extractInfoHashFromMagnet(cleanMagnet);

  if (!expectedHash) {
    return Promise.reject(new Error("El magnetURI de la bobina no es válido."));
  }

  if (inFlightInspections.has(expectedHash)) {
    return inFlightInspections.get(expectedHash);
  }

  const inspectionPromise = new Promise((resolve, reject) => {
    const client = window.adminTorrentClient;
    if (!client || client.destroyed) {
      reject(new Error("Cliente WebTorrent administrativo no inicializado."));
      return;
    }

    const trackers = getEffectiveTrackers();
    let settled = false;
    let addedTorrent = null;
    let existingTorrent = null;

    const removeIfTemporary = torrent => {
      const target = torrent || addedTorrent;
      if (!target || target.destroyed) return;
      try {
        if (Array.isArray(target.files)) {
          target.files.forEach(f => f.deselect?.());
        }
        if (Array.isArray(target.pieces) && target.pieces.length > 0) {
          target.deselect(0, target.pieces.length - 1, false);
        }
        client.remove(target, { destroyStore: true });
      } catch (_) {}
    };

    const detachExistingListeners = () => {
      if (!existingTorrent) return;
      existingTorrent.removeListener("metadata", onExistingReady);
      existingTorrent.removeListener("ready", onExistingReady);
      existingTorrent.removeListener("error", onExistingError);
    };

    const failWith = err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      detachExistingListeners();
      if (addedTorrent) {
        removeIfTemporary(addedTorrent);
      }
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const timer = setTimeout(() => {
      failWith(new Error(`Tiempo agotado (${timeoutMs / 1000}s) leyendo metadatos en el swarm.`));
    }, timeoutMs);

    const extractAndCleanup = (torrent, shouldRemoveAfter) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      detachExistingListeners();

      const totalBytes =
        Number(torrent.length) ||
        (torrent.files || []).reduce((acc, f) => acc + (Number(f.length) || 0), 0);
      const nativePieceLength = Number(torrent.pieceLength) || WIRE_CHUNK_BYTES;
      const nativePiecesCount = Array.isArray(torrent.pieces) && torrent.pieces.length > 0
        ? torrent.pieces.length
        : Math.ceil(totalBytes / nativePieceLength);

      const meta = {
        infoHash: String(torrent.infoHash || expectedHash).toLowerCase(),
        name: torrent.name || "",
        totalBytes,
        nativePieceLength,
        nativePiecesCount,
        totalChunks16KB: Math.ceil(totalBytes / WIRE_CHUNK_BYTES)
      };

      if (shouldRemoveAfter) {
        removeIfTemporary(torrent);
      }

      resolve(meta);
    };

    const onExistingReady = () => extractAndCleanup(existingTorrent, false);
    const onExistingError = err => failWith(err);

    existingTorrent = client.get(cleanMagnet) || client.get(expectedHash);
    if (existingTorrent && !existingTorrent.destroyed) {
      if (existingTorrent.ready || existingTorrent.length > 0 || existingTorrent.info) {
        extractAndCleanup(existingTorrent, false);
      } else {
        existingTorrent.once("metadata", onExistingReady);
        existingTorrent.once("ready", onExistingReady);
        existingTorrent.once("error", onExistingError);
      }
      return;
    }

    addedTorrent = client.add(
      cleanMagnet,
      { announce: trackers, deselect: true },
      torrent => extractAndCleanup(torrent, true)
    );

    if (addedTorrent && typeof addedTorrent.once === "function") {
      addedTorrent.once("metadata", () => extractAndCleanup(addedTorrent, true));
      addedTorrent.once("error", err => failWith(err));
    }
  }).finally(() => {
    inFlightInspections.delete(expectedHash);
  });

  inFlightInspections.set(expectedHash, inspectionPromise);
  return inspectionPromise;
}

async function runWithConcurrency(tasks, concurrency = INSPECT_CONCURRENCY) {
  if (!tasks.length) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      await tasks[idx]();
    }
  });
  await Promise.all(workers);
}

export async function recalculateCatalogPricingFromTorrents(catalogItems) {
  if (!Array.isArray(catalogItems)) return [];

  const ratePerChunk = await syncDedicatedNodeChunkRate();

  const tasks = catalogItems.map((item, idx) => async () => {
    const parsedHash = extractInfoHashFromMagnet(item.magnetURI);
    const hasRealHash = Boolean(parsedHash) && !/^(0+|a+)$/i.test(parsedHash);
    let totalBytes = Number(item.totalBytes) || 0;

    if (hasRealHash) {
      item.infoHash = parsedHash;
      try {
        logAdmin(`Inspeccionando chunks de "${item.title}" en swarm P2P...`);
        const meta = await inspectTorrentMetadata(item.magnetURI);
        if (meta.totalBytes > 0) {
          totalBytes = meta.totalBytes;
        }
        item.infoHash = meta.infoHash || parsedHash;
        item.nativePieceLength = meta.nativePieceLength;
        item.nativePiecesCount = meta.nativePiecesCount;
      } catch (inspectErr) {
        logAdmin(`Aviso en "${item.title}": ${inspectErr.message} (usando bytes cacheados).`);
      }
    } else {
      item.infoHash = "";
    }

    const durationMinutes = parseDurationMinutes(item.duration);
    const pricing = computeChunkPricingMetrics({
      totalBytes,
      durationMinutes,
      pricePerChunkXno: ratePerChunk
    });

    item.id = idx;
    item.durationMinutes = durationMinutes;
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
  });

  await runWithConcurrency(tasks, INSPECT_CONCURRENCY);
  return catalogItems;
}