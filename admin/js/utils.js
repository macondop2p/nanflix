/* ========================================================================
   NANFLIX // 35MM — UTILIDADES DE CABINA Y CONVERSIÓN XNO / CHK
   ubicacion: nanflix-admin/js/utils.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

export const WIRE_CHUNK_BYTES = Number(ADMIN_CONFIG.dedicatedNode?.wireChunkBytes) || 16384; // 16 KB estándar Wire
export const XNO_PER_CHK = 0.0000000001; // 1 CHK = 1e-10 XNO (10^20 raw)
export const CHK_PER_XNO = 10_000_000_000; // 1 XNO = 10^10 CHK

const MAX_ADMIN_LOG_CHARS = 12000;
const NANO_ADDR_REGEX = /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;

export const $ = (id) => document.getElementById(id);

export function logAdmin(msg) {
  const el = $("adminConsoleLog");
  if (!el) return;
  const ts = new Date().toLocaleTimeString("es-ES", { hour12: false });
  const nextText = `${el.textContent}\n[${ts}] ${msg}`;
  el.textContent =
    nextText.length > MAX_ADMIN_LOG_CHARS
      ? nextText.slice(nextText.length - MAX_ADMIN_LOG_CHARS)
      : nextText;
  el.scrollTop = el.scrollHeight;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function roundVisibleXno(value, decimals = 4) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

export function exactSettlementXno(value, decimals = 10) {
  const num = Number(value);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

export function xnoToChk(xnoAmount) {
  const num = Number(xnoAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * CHK_PER_XNO);
}

export function chkToXno(chkAmount) {
  const num = Number(chkAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Number((Math.round(num) * XNO_PER_CHK).toFixed(10));
}

export function bytesToChunks16KB(totalBytes) {
  const bytes = Number(totalBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.ceil(bytes / WIRE_CHUNK_BYTES);
}

export function formatChk(chkAmount, compact = false) {
  const safe = Math.round(Number(chkAmount) || 0);
  if (compact && Math.abs(safe) >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2)}B CHK`;
  }
  if (compact && Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)}M CHK`;
  }
  if (compact && Math.abs(safe) >= 10_000) {
    return `${(safe / 1_000).toFixed(1)}K CHK`;
  }
  return `${safe.toLocaleString("es-ES")} CHK`;
}

export function formatChkWithXno(xnoAmount, { compactChk = false, xnoDecimals = 6 } = {}) {
  const safeXno = exactSettlementXno(xnoAmount, 10);
  const chk = xnoToChk(safeXno);
  const xnoFormatted = Number(safeXno.toFixed(xnoDecimals)).toString();
  return `${formatChk(chk, compactChk)} (${xnoFormatted} XNO)`;
}

export function normalizeNanoAddress(addr) {
  const clean = String(addr || "").trim();
  if (!clean) return "";
  const normalized = clean.toLowerCase().replace(/^xrb_/, "nano_");
  return NANO_ADDR_REGEX.test(normalized) ? normalized : "";
}

export function isValidNanoAddress(addr) {
  return NANO_ADDR_REGEX.test(String(addr || "").trim());
}

export function parseDurationMinutes(durationStr) {
  const str = String(durationStr || "").trim().toUpperCase();
  const minMatch = str.match(/(\d+(?:\.\d+)?)\s*MIN/);
  if (minMatch) return Math.max(1, Number(minMatch[1]));

  const capsMatch = str.match(/(\d+)\s*CAP/);
  if (capsMatch) return Math.max(1, Number(capsMatch[1]) * 45);

  const numeric = Number(str);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 90;
}