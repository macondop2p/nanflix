/* ========================================================================
   NANFLIX // 35MM — CONECTOR CON GOOGLE APPS SCRIPT (SHEETS API)
   ======================================================================== */

// Reemplaza esta constante con la URL /exec generada al implementar tu Apps Script
export const GAS_WEBAPP_URL = "https://script.google.com/macros/s/AKfycbxPIw7ZcarW_hx-amnkJdogHLyLYQpXqGZlNQ6Mcbz_u-PzzSbWwPpLv9dG2VAZXlZj9w/exec";

function isConfigured() {
  return Boolean(GAS_WEBAPP_URL && GAS_WEBAPP_URL.startsWith("https://"));
}

export async function gasGet(action, params = {}) {
  if (!isConfigured()) {
    console.warn(`[NANFLIX SHEETS] GET "${action}" omitido: GAS_WEBAPP_URL no configurada.`);
    return { ok: false, offline: true, error: "GAS_WEBAPP_URL no configurada." };
  }

  try {
    const url = new URL(GAS_WEBAPP_URL);
    url.searchParams.set("action", action);
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null && val !== "") {
        url.searchParams.set(key, String(val));
      }
    });

    console.debug(`[NANFLIX SHEETS] → GET ${action}`, params);
    const response = await fetch(url.toString(), { method: "GET" });
    const data = await response.json();

    if (data.ok) {
      console.info(`[NANFLIX SHEETS] ← GET ${action} OK`);
    } else {
      console.warn(`[NANFLIX SHEETS] ← GET ${action} rechazado:`, data.error || data);
    }

    return data;
  } catch (err) {
    console.warn(`[NANFLIX SHEETS] Error de red en GET "${action}" (modo offline):`, err.message);
    return { ok: false, offline: true, error: err.message };
  }
}

export async function gasPost(action, payload = {}) {
  if (!isConfigured()) {
    console.warn(`[NANFLIX SHEETS] POST "${action}" omitido: GAS_WEBAPP_URL no configurada.`);
    return { ok: false, offline: true, error: "GAS_WEBAPP_URL no configurada." };
  }

  try {
    console.debug(`[NANFLIX SHEETS] → POST ${action}`, {
      userId: payload.userId || "(nuevo)",
      alias: payload.alias || payload.toAlias || undefined,
      milestoneType: payload.milestoneType || undefined
    });

    const response = await fetch(GAS_WEBAPP_URL, {
      method: "POST",
      // text/plain evita el preflight OPTIONS de CORS en Google Apps Script
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...payload })
    });
    const data = await response.json();

    if (data.ok) {
      console.info(`[NANFLIX SHEETS] ← POST ${action} OK`);
    } else {
      console.warn(`[NANFLIX SHEETS] ← POST ${action} rechazado:`, data.error || data);
    }

    return data;
  } catch (err) {
    console.warn(`[NANFLIX SHEETS] Error de red en POST "${action}" (modo offline):`, err.message);
    return { ok: false, offline: true, error: err.message };
  }
}

/* Endpoints específicos de Identidad y Gamificación */
export const apiGetProfile = criteria =>
  gasGet("getProfile", criteria);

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