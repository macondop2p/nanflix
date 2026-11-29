/* ========================================================================
   NANFLIX // 35MM — UTILIDADES DE CABINA Y CONVERSIÓN XNO / CHK
   ubicacion: nanflix-admin/js/utils.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

export const WIRE_CHUNK_BYTES = ADMIN_CONFIG.dedicatedNode?.wireChunkBytes || 16384; // 16 KB estándar Wire
export const XNO_PER_CHK = 0.0000000001; // 1 CHK = 1e-10 XNO (10^20 raw)

export const $ = id => document.getElementById(id);

export function logAdmin(msg) {
  const el = $("adminConsoleLog");
  if (!el) return;
  const ts = new Date().toLocaleTimeString("es-ES", { hour12: false });
  el.textContent += `\n[${ts}] ${msg}`;
  el.scrollTop = el.scrollHeight;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  return Math.round(num / XNO_PER_CHK);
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

export function isValidNanoAddress(addr) {
  return /^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i.test(String(addr || "").trim());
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