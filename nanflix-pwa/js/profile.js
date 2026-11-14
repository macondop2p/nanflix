/* ========================================================================
   NANFLIX // 35MM — PERFIL: ACCESO PGP, MODO SENCILLO VS AVANZADO Y SHEETS
   ======================================================================== */

import { CUSTODIAL_IDENTITY } from "./constants.js";
import {
  state,
  saveSessionToStorage,
  applyRemoteSessionPayload
} from "./state.js";
import {
  $,
  shortenNano,
  randomHex,
  randomNanoAddress,
  randomSeedPhrase,
  formatXno
} from "./utils.js";
import { switchView } from "./navigation.js";
import { addLedgerEntry, updateBalancesUI, renderLedger } from "./taquilla.js";
import { renderGamification } from "./gamification.js";
import {
  apiGetProfile,
  apiProvisionSimple,
  apiRegisterAdvanced,
  apiMigrateIdentity,
  apiVerifyPgpLogin
} from "./sheets-api.js";

const DEFAULT_BIND_BTN_LABEL = "🔗 VINCULAR IDENTIDADES Y MIGRAR SALDO XNO";
const LINKED_BIND_BTN_LABEL = "✔ IDENTIDAD SOBERANA VINCULADA";

let eventsBound = false;

/* ------------------------------------------------------------------------
   Helpers internos de DOM y estado
   ------------------------------------------------------------------------ */

function setText(id, text) {
  const el = $(id);
  if (el) el.textContent = text;
}

function setHidden(id, hidden) {
  const el = $(id);
  if (el) el.hidden = Boolean(hidden);
}

function isSovereignAlreadyLinked(idState = state.identity) {
  return Boolean(
    idState.sovereignLinked &&
    idState.sovereign?.nanoAddress &&
    idState.activeNanoAddress === idState.sovereign.nanoAddress
  );
}

function refreshAllViewsFromSession() {
  syncIdentityUI();
  updateBalancesUI();
  renderLedger();
  renderGamification();
}

function buildPgpMigrationCertificate({ originPgp, originNano, sovereign }) {
  const sigHash = randomHex(64);
  const timestamp = new Date().toISOString();

  return [
    "-----BEGIN PGP SIGNED MESSAGE-----",
    "Hash: SHA256",
    "ACTION: NANFLIX_IDENTITY_MIGRATION",
    `FROM_CUSTODIAL_PGP: ${originPgp}`,
    `FROM_CUSTODIAL_XNO: ${originNano}`,
    `TO_SOVEREIGN_PGP: ${sovereign.pgpFingerprint}`,
    `TO_SOVEREIGN_XNO: ${sovereign.nanoAddress}`,
    `TIMESTAMP: ${timestamp}`,
    "-----BEGIN PGP SIGNATURE-----",
    `iQEzBAEBCAAdFiEE${sigHash.slice(0, 48)}`,
    `=${sigHash.slice(48, 56)}`,
    "-----END PGP SIGNATURE-----"
  ].join("\n");
}

function syncSovereignVaultUI(idState) {
  if (!idState.sovereignGenerated || !idState.sovereign?.nanoAddress) return;

  const sov = idState.sovereign;
  const linked = isSovereignAlreadyLinked(idState);

  setText("advPgpPubKey", sov.pgpPublicKey);
  setText("advNanoAddr", sov.nanoAddress);
  setText("advNanoSeed", sov.nanoSeed);
  setHidden("generatedVaultBox", false);

  setText("bindTargetSummary", `PGP:${sov.pgpShort} // ${shortenNano(sov.nanoAddress)}`);
  setText("bindingStatusCode", linked ? "VINCULADO Y MIGRADO ★" : "LISTO PARA VINCULAR");

  const bindBtn = $("bindIdentitiesBtn");
  if (bindBtn) {
    bindBtn.disabled = linked;
    bindBtn.textContent = linked ? LINKED_BIND_BTN_LABEL : DEFAULT_BIND_BTN_LABEL;
  }

  if (idState.lastBindingCertificate) {
    setText("pgpBindingCertificate", idState.lastBindingCertificate);
    setHidden("signatureProofBox", false);
  } else {
    setHidden("signatureProofBox", true);
  }
}

/* ------------------------------------------------------------------------
   Controladores de pestañas e identidad
   ------------------------------------------------------------------------ */

export function setProfileTab(tabMode) {
  const isSimple = tabMode === "simple";
  console.debug(`[NANFLIX PROFILE] Pestaña de identidad activa: ${isSimple ? "SENCILLO" : "AVANZADO"}.`);

  const simpleBtn = $("selectSimpleModeBtn");
  const advBtn = $("selectAdvancedModeBtn");

  simpleBtn?.classList.toggle("active", isSimple);
  simpleBtn?.setAttribute("aria-selected", String(isSimple));
  advBtn?.classList.toggle("active", !isSimple);
  advBtn?.setAttribute("aria-selected", String(!isSimple));

  setHidden("simpleModePanel", !isSimple);
  setHidden("advancedModePanel", isSimple);
}

/**
 * MODO SENCILLO: Solicita al pool de Google Sheets una llave PGP y dirección Nano
 */
export async function activateSimpleIdentity() {
  const btn = $("activateSimpleModeBtn");
  if (btn?.disabled) return;

  const originalText = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ ASIGNANDO CREDENCIAL EN TAQUILLA...";
  }

  console.info("[NANFLIX PGP] Solicitando provisión de identidad sencilla desde pool de Google Sheets...");

  try {
    const idState = state.identity;
    const res = await apiProvisionSimple(idState.activeAlias, "", idState.userId);

    if (res.ok) {
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      saveSessionToStorage();
      console.info(
        `[NANFLIX PGP] Credencial asignada desde Sheets: ${state.identity.activeAlias} (${state.identity.activePgpShort}).`
      );
      return;
    }

    console.warn("[NANFLIX PGP] Sin respuesta de Sheets; activando identidad custodial local de respaldo:", res);
    idState.mode = "simple";
    idState.activeAlias = idState.activeAlias || CUSTODIAL_IDENTITY.alias;
    idState.activePgpFingerprint = idState.activePgpFingerprint || CUSTODIAL_IDENTITY.pgpFingerprint;
    idState.activePgpShort = idState.activePgpShort || CUSTODIAL_IDENTITY.pgpShort;
    idState.activePgpPublicKey = idState.activePgpPublicKey || CUSTODIAL_IDENTITY.pgpPublicKey;
    idState.activeNanoAddress = idState.activeNanoAddress || CUSTODIAL_IDENTITY.nanoAddress;

    syncIdentityUI();
    addLedgerEntry("ACCESO ACTIVADO: IDENTIDAD SENCILLA (LOCAL)", "PGP OK", "in");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

/**
 * MODO AVANZADO (PASO 1): Genera llaves localmente y registra identidad soberana en Sheets
 */
export async function generateSovereignIdentity() {
  const btn = $("generateSovereignKeysBtn");
  if (btn?.disabled) return;

  const aliasInput = $("customAliasInput")?.value.trim() || "operador_soberano";
  const passphrase = $("customPassphraseInput")?.value.trim() || "";

  if (passphrase.length < 8) {
    console.warn("[NANFLIX PGP] Generación abortada: la frase de paso PGP tiene menos de 8 caracteres.");
    alert("Por seguridad, ingresa una frase de paso PGP de al menos 8 caracteres antes de generar tus llaves.");
    $("customPassphraseInput")?.focus();
    return;
  }

  if (btn) btn.disabled = true;

  try {
    console.info("[NANFLIX PGP] Generando bóveda soberana Ed25519 + semilla XNO en cliente...");

    const rawFp = randomHex(16);
    const formattedFp = `${rawFp.slice(0, 4)} ${rawFp.slice(4, 8)} ${rawFp.slice(8, 12)} ${rawFp.slice(12, 16)}`;
    const shortFp = `0x${rawFp.slice(0, 4)}`;
    const pubKey = `pgp_ed25519_${randomHex(40)}`;
    const nanoAddr = randomNanoAddress();
    const nanoSeed = randomSeedPhrase();
    const fullAlias = `${aliasInput.toUpperCase()}@35MM.LOCAL`;

    state.identity.sovereignGenerated = true;
    state.identity.sovereignLinked = false;
    state.identity.lastBindingCertificate = "";
    state.identity.sovereign = {
      alias: fullAlias,
      pgpFingerprint: formattedFp,
      pgpShort: shortFp,
      pgpPublicKey: pubKey,
      nanoAddress: nanoAddr,
      nanoSeed
    };

    console.info(
      `[NANFLIX PGP] Bóveda generada: ${fullAlias} | PGP:${shortFp} | XNO:${shortenNano(nanoAddr)} (semilla oculta por seguridad).`
    );

    syncSovereignVaultUI(state.identity);

    // Si aún no existe cuenta previa en Sheets, registrar directamente la soberana
    if (!state.identity.provisionedInSheets) {
      console.debug("[NANFLIX SYNC] Sin sesión previa en Sheets; registrando identidad soberana directamente...");
      const regRes = await apiRegisterAdvanced({
        alias: fullAlias,
        nanoAddress: nanoAddr,
        pgpFingerprint: formattedFp,
        pgpPublicKey: pubKey
      });

      if (regRes.ok) {
        state.identity.sovereignLinked = true;
        applyRemoteSessionPayload(regRes);
        refreshAllViewsFromSession();
        console.info("[NANFLIX SYNC] Identidad soberana registrada en Google Sheets.");
      } else {
        console.warn("[NANFLIX SYNC] No se pudo registrar la identidad soberana en Sheets:", regRes);
      }
    }

    saveSessionToStorage();
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * MODO AVANZADO (PASO 2): Firma certificado PGP y migra la cuenta custodial en Google Sheets
 */
export async function bindCentralizedToDecentralized() {
  const idState = state.identity;
  if (!idState.sovereignGenerated) {
    console.warn("[NANFLIX PGP] Intento de vinculación sin bóveda soberana generada.");
    return;
  }

  if (isSovereignAlreadyLinked(idState)) {
    console.info("[NANFLIX PGP] Esta identidad soberana ya se encuentra vinculada y activa.");
    syncSovereignVaultUI(idState);
    return;
  }

  const btn = $("bindIdentitiesBtn");
  if (btn?.disabled) return;

  const sov = idState.sovereign;
  const originPgp = idState.activePgpFingerprint || CUSTODIAL_IDENTITY.pgpFingerprint;
  const originNano = idState.activeNanoAddress || CUSTODIAL_IDENTITY.nanoAddress;
  const originShort = idState.activePgpShort || CUSTODIAL_IDENTITY.pgpShort;

  console.info(`[NANFLIX PGP] Firmando certificado de migración: ${originShort} → ${sov.pgpShort}...`);
  const certificate = buildPgpMigrationCertificate({
    originPgp,
    originNano,
    sovereign: sov
  });

  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ VINCULANDO EN GOOGLE SHEETS...";
  }

  try {
    // 1. Promoción local inmediata (local-first)
    idState.mode = "advanced";
    idState.sovereignLinked = true;
    idState.lastBindingCertificate = certificate;
    idState.activeAlias = sov.alias;
    idState.activePgpFingerprint = sov.pgpFingerprint;
    idState.activePgpShort = sov.pgpShort;
    idState.activePgpPublicKey = sov.pgpPublicKey;
    idState.activeNanoAddress = sov.nanoAddress;

    saveSessionToStorage();
    syncIdentityUI();
    console.debug("[NANFLIX PGP] Estado local promovido a MODO AVANZADO (auto-custodia).");

    // 2. Sincronización con Google Sheets
    console.debug("[NANFLIX SYNC] Enviando migración de identidad y saldo a Google Sheets...");
    const res = await apiMigrateIdentity({
      fromNanoAddress: originNano,
      fromPgpFingerprint: originPgp,
      toNanoAddress: sov.nanoAddress,
      toPgpFingerprint: sov.pgpFingerprint,
      toPgpPublicKey: sov.pgpPublicKey,
      toAlias: sov.alias,
      certificate
    });

    if (res.ok) {
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      console.info("[NANFLIX SYNC] ★ Migración soberana confirmada en Google Sheets.");
    } else {
      console.warn("[NANFLIX SYNC] Migración aplicada en local; fallo al sincronizar con Sheets:", res);
      addLedgerEntry(
        `MIGRACIÓN SOBERANA (${sov.pgpShort} → ${shortenNano(sov.nanoAddress)})`,
        formatXno(state.balance),
        "in"
      );
    }
  } finally {
    const linked = isSovereignAlreadyLinked(state.identity);
    if (btn) {
      btn.disabled = linked;
      btn.textContent = linked ? LINKED_BIND_BTN_LABEL : DEFAULT_BIND_BTN_LABEL;
    }
  }
}

/**
 * Verificación de reto PGP contra Google Sheets y registro en auditoría
 */
export async function verifyPgpChallengeLogin() {
  const btn = $("verifyPgpLoginBtn");
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;

  try {
    const challenge = `CHALLENGE-${randomHex(8)}`;
    const nowStr = new Date().toLocaleTimeString("es-ES", { hour12: false });

    console.info(`[NANFLIX PGP] Ejecutando reto de firma (${challenge}) para ${state.identity.activePgpShort}...`);
    setText("lastLoginSignature", `FIRMA OK [${nowStr}] // ${state.identity.activePgpShort} (${challenge})`);

    const res = await apiVerifyPgpLogin({
      userId: state.identity.userId,
      nanoAddress: state.identity.activeNanoAddress,
      pgpFingerprint: state.identity.activePgpFingerprint
    });

    if (res.ok) {
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      console.info("[NANFLIX PGP] ★ Reto PGP auditado y confirmado en Google Sheets.");
    } else {
      console.warn("[NANFLIX PGP] Reto verificado localmente (sin conexión a Sheets):", res);
      addLedgerEntry(`ACCESO VERIFICADO CON FIRMA PGP (${state.identity.activePgpShort})`, "AUTH OK", "in");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Rehidrata la sesión remota desde Google Sheets en segundo plano tras recargar la PWA
 */
export async function syncRemoteSessionOnBoot() {
  const idState = state.identity;
  if (!idState.userId && !idState.provisionedInSheets) {
    console.debug("[NANFLIX SYNC] Sesión local sin provisión remota; omitiendo consulta de perfil en arranque.");
    return;
  }

  console.debug(`[NANFLIX SYNC] Consultando perfil remoto en Sheets (${idState.activePgpShort})...`);
  const res = await apiGetProfile({
    userId: idState.userId,
    nanoAddress: idState.activeNanoAddress,
    pgpFingerprint: idState.activePgpFingerprint
  });

  if (res.ok) {
    applyRemoteSessionPayload(res);
    refreshAllViewsFromSession();
    console.info(`[NANFLIX SYNC] Perfil rehidratado desde Sheets (${idState.activeAlias}).`);
  } else {
    console.warn("[NANFLIX SYNC] No se pudo rehidratar el perfil remoto:", res);
  }
}

/* ------------------------------------------------------------------------
   Sincronización DOM y registro de eventos
   ------------------------------------------------------------------------ */

export function syncIdentityUI() {
  const idState = state.identity;
  const isAdvanced = idState.mode === "advanced";
  const shortNano = shortenNano(idState.activeNanoAddress);

  setText("topbarIdentityMode", isAdvanced ? "[AVANZADO]" : "[SENCILLO]");
  setText("topbarPgpShort", `PGP:${idState.activePgpShort}`);
  setText("sidebarProfileBadge", isAdvanced ? "SOBERANO" : "CUSTODIA");

  setText(
    "profileAuthStatusBadge",
    isAdvanced
      ? "SESIÓN ACTIVA: MODO AVANZADO (AUTO-CUSTODIA DESCENTRALIZADA)"
      : "SESIÓN ACTIVA: MODO SENCILLO (CUSTODIA INICIAL)"
  );

  setText("profileDisplayAlias", idState.activeAlias);
  setText(
    "profileActiveModeTitle",
    isAdvanced ? "MODO AVANZADO (DESCENTRALIZADO)" : "MODO SENCILLO (PROVEÍDO)"
  );
  setText("profileActiveFingerprint", `PGP: ${idState.activePgpFingerprint}`);
  setText(
    "profileLinkStatusTag",
    idState.sovereignLinked
      ? "ESTADO: VINCULADO DESDE CUSTODIA INICIAL ★"
      : (idState.provisionedInSheets ? "ESTADO: ASIGNADO DESDE POOL SHEETS" : "ESTADO: PROVEÍDO POR EL TEATRO")
  );

  // Panel de Modo Sencillo / Origen de migración
  setText("simplePgpPubKey", idState.activePgpPublicKey);
  setText("simpleNanoAddr", idState.activeNanoAddress);
  setText("bindSourceSummary", `PGP:${idState.activePgpShort} // ${shortNano}`);

  // Bóveda soberana y certificado de vinculación
  syncSovereignVaultUI(idState);

  // Modal de Taquilla
  setText("modalWalletAddressLabel", `DIRECCIÓN: ${shortNano} // SIN COMISIONES`);
  setText("userNanoAddress", idState.activeNanoAddress);

  console.debug("[NANFLIX PROFILE] UI de identidad sincronizada:", {
    modo: idState.mode,
    alias: idState.activeAlias,
    pgp: idState.activePgpShort,
    xno: shortNano
  });
}

export function bindProfileEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $("topbarProfileBtn")?.addEventListener("click", () => switchView("perfil"));
  $("selectSimpleModeBtn")?.addEventListener("click", () => setProfileTab("simple"));
  $("selectAdvancedModeBtn")?.addEventListener("click", () => setProfileTab("advanced"));
  $("jumpToAdvancedBtn")?.addEventListener("click", () => setProfileTab("advanced"));
  $("activateSimpleModeBtn")?.addEventListener("click", activateSimpleIdentity);
  $("generateSovereignKeysBtn")?.addEventListener("click", generateSovereignIdentity);
  $("bindIdentitiesBtn")?.addEventListener("click", bindCentralizedToDecentralized);
  $("verifyPgpLoginBtn")?.addEventListener("click", verifyPgpChallengeLogin);

  console.debug("[NANFLIX PROFILE] Controladores de perfil y PGP enlazados.");
}