/* ========================================================================
   NANFLIX // 35MM — CONTABILIDAD EXACTA EN CHK / DECI-CHK Y POLÍTICA ESCROW
   ubicacion: nanflix-pwa/js/screening/accounting.js
   ======================================================================== */

import { NANO_CONFIG, CHK_CONFIG } from "../constants.js";
import {
  xnoToChk,
  chkToXno as utilsChkToXno,
  normalizeNanoAddress,
  isValidNanoAddress
} from "../utils.js";
import { PRICE_PER_PIECE, WIRE_CHUNK_BYTES } from "../../webtorrent/torrent-control.js";

export const MIN_CHAIN_TX_CHK = Math.max(1, Number(NANO_CONFIG.minChainTxChk) || 1);
export const MIN_CHAIN_TX_XNO = Number(NANO_CONFIG.minChainTxXno) || 0.0000000001;
export const MIN_FLOOR_CHK = Math.max(1, Number(NANO_CONFIG.minFloorChk) || 100);
export const MIN_FLOOR_XNO = Number(NANO_CONFIG.minFloorXno) || 0.00000001;

export const RAW_PER_DECI_CHK = 10n ** 19n; // 0.1 CHK = 10^19 raw
export const MIN_RECIPIENT_RAW = BigInt(
  NANO_CONFIG.minReceivableRaw || "100000000000000000000"
); // 1 CHK = 10^20 raw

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
  const wholeChks = Number(safeDeci / 10n);
  const tenthChk = Number(safeDeci % 10n);
  return roundExactXno(utilsChkToXno(wholeChks, 12) + tenthChk * 1e-11, 12);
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
      : PRICE_PER_PIECE || CHK_CONFIG.xnoPerChk;

  return Math.max(1, xnoToChk(rateXno));
}

export function resolveFilmSplitPolicy(film, senderAddress = "") {
  const licensedSplit = NANO_CONFIG.revenueSplitLicensed || NANO_CONFIG.revenueSplit || {
    creator: 0.50,
    seeders: 0.40,
    theater: 0.10
  };
  const freeSplit = NANO_CONFIG.revenueSplitFree || {
    creator: 0.00,
    seeders: 0.90,
    theater: 0.10
  };

  const creatorAddr = normalizeNanoAddress(film?.creatorWallet);
  const senderAddr = normalizeNanoAddress(senderAddress);

  const isLicensed =
    film?.licenseMode !== "COMMUNITY_FREE" &&
    isValidNanoAddress(creatorAddr) &&
    creatorAddr !== senderAddr;

  return isLicensed
    ? { mode: "LICENSED", ...licensedSplit }
    : { mode: "COMMUNITY_FREE", ...freeSplit };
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