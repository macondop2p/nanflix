/* ========================================================================
   NANFLIX // 35MM — CONTABILIDAD EXACTA EN CHK / DECI-CHK Y POLÍTICA ESCROW
   ubicacion: nanflix-pwa/js/screening/accounting.js
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, NANO_CONFIG, CHK_CONFIG } from "../constants.js";
import {
  xnoToChk,
  chkToXno as utilsChkToXno,
  normalizeNanoAddress,
  isValidNanoAddress
} from "../utils.js";
import { WIRE_CHUNK_BYTES } from "../../webtorrent/wt-client.js";

function parseSafeRawBigInt(rawVal, fallbackBigInt) {
  const clean = String(rawVal ?? "").trim();
  return /^\d+$/.test(clean) ? BigInt(clean) : fallbackBigInt;
}

export const MIN_CHAIN_TX_CHK = Math.max(1, Number(NANO_CONFIG?.minChainTxChk) || 1);
export const MIN_CHAIN_TX_XNO = Number(NANO_CONFIG?.minChainTxXno) || 0.0000000001;
export const MIN_FLOOR_CHK = Math.max(1, Number(NANO_CONFIG?.minFloorChk) || 100);
export const MIN_FLOOR_XNO = Number(NANO_CONFIG?.minFloorXno) || 0.00000001;

export const RAW_PER_DECI_CHK = 10n ** 19n; // 0.1 CHK = 10^19 raw (10^-11 XNO)
export const MIN_RECIPIENT_RAW = parseSafeRawBigInt(
  NANO_CONFIG?.minRecipientRaw ?? NANO_CONFIG?.minReceivableRaw,
  10n ** 19n
); // 0.1 CHK = 10^19 raw

export function roundExactXno(val, decimals = 12) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

export function deciChkToRawString(deciChk) {
  const safeDeci = BigInt(Math.max(0, Math.round(Number(deciChk) || 0)));
  return (safeDeci * RAW_PER_DECI_CHK).toString();
}

export function deciChkToXno(deciChk) {
  const safeDeci = BigInt(Math.max(0, Math.round(Number(deciChk) || 0)));
  if (safeDeci <= 0n) return 0;

  const rawTotal = safeDeci * RAW_PER_DECI_CHK;
  const padded = rawTotal.toString().padStart(31, "0");
  const intPart = padded.slice(0, -30).replace(/^0+/, "") || "0";
  const fracPart = padded.slice(-30).slice(0, 12).replace(/0+$/, "");
  const numericStr = fracPart ? `${intPart}.${fracPart}` : intPart;
  return roundExactXno(Number(numericStr), 12);
}

export function chkToXno(chk) {
  return roundExactXno(utilsChkToXno(chk, 12), 12);
}

export function getPieceRateChk(film) {
  const explicitChk = Number(film?.chkPerChunk);
  if (Number.isFinite(explicitChk) && explicitChk > 0) {
    return Math.round(explicitChk);
  }

  const rateXno =
    Number(film?.pricePerChunkXno) > 0
      ? Number(film.pricePerChunkXno)
      : Number(NANO_CONFIG?.pricePerChunkXno) > 0
        ? Number(NANO_CONFIG.pricePerChunkXno)
        : CHK_CONFIG?.xnoPerChk || 0.0000000001;

  return Math.max(1, xnoToChk(rateXno));
}

function normalizeSplitRatios(rawSplit, fallback) {
  const c = Math.max(0, Number(rawSplit?.creator ?? fallback.creator) || 0);
  const s = Math.max(0, Number(rawSplit?.seeders ?? rawSplit?.nodes ?? fallback.seeders) || 0);
  const t = Math.max(0, Number(rawSplit?.theater ?? fallback.theater) || 0);
  const sum = c + s + t;

  if (sum <= 0) {
    return { ...fallback };
  }

  const creator = Number((c / sum).toFixed(4));
  const theater = Number((t / sum).toFixed(4));
  const seeders = Number(Math.max(0, 1 - creator - theater).toFixed(4));

  return { creator, seeders, theater };
}

export function resolveFilmSplitPolicy(film, senderAddress = "") {
  const defaultLicensed = DEDICATED_NODE_CONFIG?.enabled
    ? { creator: 0.60, seeders: 0.30, theater: 0.10 }
    : { creator: 0.50, seeders: 0.40, theater: 0.10 };

  const licensedRatios = normalizeSplitRatios(
    NANO_CONFIG?.revenueSplitLicensed || NANO_CONFIG?.revenueSplit,
    defaultLicensed
  );
  const freeRatios = normalizeSplitRatios(
    NANO_CONFIG?.revenueSplitFree,
    { creator: 0.00, seeders: 0.90, theater: 0.10 }
  );

  const creatorAddr = normalizeNanoAddress(film?.creatorWallet);
  const senderAddr = normalizeNanoAddress(senderAddress);

  const isLicensed =
    film?.licenseMode !== "COMMUNITY_FREE" &&
    isValidNanoAddress(creatorAddr) &&
    creatorAddr !== senderAddr;

  const active = isLicensed ? licensedRatios : freeRatios;

  return {
    mode: isLicensed ? "LICENSED" : "COMMUNITY_FREE",
    creator: active.creator,
    seeders: active.seeders,
    nodes: active.seeders,
    theater: active.theater,
    creatorPct: Math.round(active.creator * 100),
    nodesPct: Math.round(active.seeders * 100),
    theaterPct: Math.round(active.theater * 100)
  };
}

/**
 * Calcula la pre-autorización exclusivamente por tamaño real del archivo en bloques de 16 KB.
 * Nunca utiliza duración en minutos. Si el catálogo carece de metadatos de tamaño,
 * inicia en el piso operativo (100 CHK) y se reconcilia al recibir torrent.length.
 */
export function computeRequiredPreAuth(film) {
  const chkPerChunk = getPieceRateChk(film);
  const chunkSize = Math.max(1024, Number(film?.wireChunkBytes) || WIRE_CHUNK_BYTES || 16384);

  const signedTotalChk = Number(film?.totalChk) || 0;
  const signedChunks = Number(film?.totalChunks16KB) || 0;
  const signedBytes = Number(film?.totalBytes) || 0;
  const signedExactXno = Number(film?.exactTotalXno) || 0;

  let rawChk = 0;
  if (signedTotalChk > 0) {
    rawChk = Math.round(signedTotalChk);
  } else if (signedChunks > 0) {
    rawChk = Math.round(signedChunks) * chkPerChunk;
  } else if (signedBytes > 0) {
    rawChk = Math.ceil(signedBytes / chunkSize) * chkPerChunk;
  } else if (signedExactXno > 0) {
    rawChk = xnoToChk(signedExactXno);
  }

  const effectiveChk = Math.max(MIN_FLOOR_CHK, rawChk);
  return {
    chk: effectiveChk,
    xno: chkToXno(effectiveChk),
    hasExactMetadata: rawChk > 0
  };
}

/**
 * Calcula el costo exacto en CHK a partir del peso en bytes reportado por WebTorrent.
 */
export function computeActualTorrentChk(torrentBytes, film) {
  const safeBytes = Math.max(0, Number(torrentBytes) || 0);
  if (safeBytes <= 0) return 0;

  const chunkSize = Math.max(1024, Number(film?.wireChunkBytes) || WIRE_CHUNK_BYTES || 16384);
  const chunks16KB = Math.ceil(safeBytes / chunkSize);
  return chunks16KB * getPieceRateChk(film);
}