/* ========================================================================
   NANFLIX // 35MM — CONECTOR CON GOOGLE APPS SCRIPT (SHEETS API - PRODUCCIÓN)
   ubicacion: nanflix-pwa/js/sheets-api.js(NO BORRAR)
   ======================================================================== */

import { SHEETS_API_CONFIG } from "./constants.js";

// Exportado por compatibilidad con scripts de diagnóstico y módulos existentes
export const GAS_WEBAPP_URL = SHEETS_API_CONFIG.endpoint;

function isConfigured() {
  return Boolean(
    GAS_WEBAPP_URL &&
    GAS_WEBAPP_URL.startsWith("https://script.google.com/")
  );
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeoutMs = SHEETS_API_CONFIG.timeoutMs || 12000;
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      redirect: "follow",
      signal: controller.signal
    });

    const rawText = await response.text();
    try {
      return JSON.parse(rawText);
    } catch {
      throw new Error(
        `Respuesta no JSON desde Apps Script (HTTP ${response.status}). Verifica que el acceso esté en 'Cualquier usuario'.`
      );
    }
  } finally {
    clearTimeout(timerId);
  }
}

export async function gasGet(action, params = {}) {
  if (!isConfigured()) {
    return { ok: false, offline: true, error: "SHEETS_API_CONFIG.endpoint no configurado." };
  }

  try {
    const url = new URL(GAS_WEBAPP_URL);
    url.searchParams.set("action", action);
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== "") {
        url.searchParams.set(key, String(val));
      }
    });

    const data = await fetchWithTimeout(url.toString(), { method: "GET" });
    if (!data?.ok) {
      console.warn(`[NANFLIX SHEETS] ← GET ${action} rechazado:`, data?.error || data);
    }
    return data;
  } catch (err) {
    const isTimeout = err?.name === "AbortError";
    console.warn(
      `[NANFLIX SHEETS] ${isTimeout ? "Timeout" : "Error de red"} en GET "${action}":`,
      err.message
    );
    return {
      ok: false,
      offline: true,
      timeout: isTimeout,
      error: isTimeout ? "Tiempo de espera agotado con Google Sheets." : err.message
    };
  }
}

export async function gasPost(action, payload = {}) {
  if (!isConfigured()) {
    return { ok: false, offline: true, error: "SHEETS_API_CONFIG.endpoint no configurado." };
  }

  try {
    const data = await fetchWithTimeout(GAS_WEBAPP_URL, {
      method: "POST",
      // text/plain evita el preflight OPTIONS de CORS en Google Apps Script[cite: 1]
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...payload })
    });

    if (!data?.ok) {
      console.warn(`[NANFLIX SHEETS] ← POST ${action} rechazado:`, data?.error || data);
    }
    return data;
  } catch (err) {
    const isTimeout = err?.name === "AbortError";
    console.warn(
      `[NANFLIX SHEETS] ${isTimeout ? "Timeout" : "Error de red"} en POST "${action}":`,
      err.message
    );
    return {
      ok: false,
      offline: true,
      timeout: isTimeout,
      error: isTimeout ? "Tiempo de espera agotado con Google Sheets." : err.message
    };
  }
}

/* ------------------------------------------------------------------------
   ENDPOINTS DE CATÁLOGO P2P, IDENTIDAD Y GAMIFICACIÓN
   ------------------------------------------------------------------------ */

export const apiHealthCheck = () =>
  gasGet("health");

export const apiGetCatalogPointer = () =>
  gasGet("getCatalogPointer");

export const apiGetProfile = criteria =>
  gasGet("getProfile", criteria);

export const apiGetLeaderboard = (limit = 10) =>
  gasGet("getLeaderboard", { limit });

export const apiProvisionSimple = (alias, email = "", userId = "") =>
  gasPost("provisionSimpleIdentity", { alias, email, userId });

export const apiRegisterAdvanced = sovereignData =>
  gasPost("registerAdvancedIdentity", sovereignData);

export const apiMigrateIdentity = migrationData =>
  gasPost("migrateIdentity", migrationData);

export const apiVerifyPgpLogin = credentials =>
  gasPost("verifyPgpLogin", credentials);

export const apiClaimMilestone = (credentials, milestoneType, extra = {}) =>
  gasPost("claimMilestone", { ...credentials, milestoneType, ...extra });

export const apiSyncGamification = (credentials, balance, gamification) =>
  gasPost("syncGamification", { ...credentials, balance, gamification });