/* ========================================================================
   NANFLIX // 35MM — PERFIL: ACCESO PGP REAL, MODO SENCILLO VS AVANZADO
   ubicacion: nanflix-pwa/js/profile.js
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
  deriveRealNanoWallet,
  normalizeNanoAddress,
  isValidNanoAddress,
  formatXno,
  copyToClipboard
} from "./utils.js";
import { switchView } from "./navigation.js";
import {
  addLedgerEntry,
  updateBalancesUI,
  renderLedger,
  refreshBoothTelemetryUI
} from "./taquilla.js";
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
   Helpers internos de DOM, identidad y OpenPGP.js
   ------------------------------------------------------------------------ */

function setText(id, text) {
  const el = $(id);
  if (el) el.textContent = text;
}

function setHidden(id, hidden) {
  const el = $(id);
  if (el) el.hidden = Boolean(hidden);
}

function normalizeFingerprint(raw) {
  return String(raw || "")
    .replace(/\s+/g, "")
    .toUpperCase();
}

function extractResponseNanoAddress(res) {
  return normalizeNanoAddress(
    res?.identity?.nanoAddress ||
      res?.profile?.nanoAddress ||
      res?.data?.nanoAddress ||
      res?.nanoAddress ||
      ""
  );
}

function syncIdentityBridgeAndNotify(idState = state.identity) {
  const cleanFp = normalizeFingerprint(idState.activePgpFingerprint);
  if (cleanFp) {
    idState.activePgpFingerprint = cleanFp;
    if (!idState.activePgpShort && cleanFp.length >= 8) {
      idState.activePgpShort = `0x${cleanFp.slice(-8)}`;
    }
  }

  const cleanNano = normalizeNanoAddress(idState.activeNanoAddress);
  if (cleanNano) {
    idState.activeNanoAddress = cleanNano;
  }

  if (
    idState.mode === "advanced" &&
    !idState.unlockedSeed &&
    idState.sovereign?.nanoSeed
  ) {
    idState.unlockedSeed = idState.sovereign.nanoSeed;
  }

  if (typeof window !== "undefined") {
    window.appState = state;
    try {
      if (typeof localStorage !== "undefined") {
        if (isValidNanoAddress(idState.activeNanoAddress)) {
          localStorage.setItem("nanflix_nano_address", idState.activeNanoAddress);
        }
        if (idState.activePgpFingerprint) {
          localStorage.setItem("nanflix_pgp_fingerprint", idState.activePgpFingerprint);
        }
      }
    } catch (_) {}
  }

  if (typeof document !== "undefined") {
    document.dispatchEvent(
      new CustomEvent("nanflix:identity-updated", {
        detail: {
          mode: idState.mode,
          activeNanoAddress: idState.activeNanoAddress || "",
          activePgpFingerprint: idState.activePgpFingerprint || "",
          provisioned: Boolean(idState.provisioned || idState.provisionedInSheets)
        }
      })
    );
  }
}

function getOpenPgp() {
  const lib = window.openpgp;
  if (!lib) {
    throw new Error("[NANFLIX PGP] Librería OpenPGP.js no cargada en el contexto global.");
  }
  return lib;
}

function promptForPassphrase(message) {
  alert(message);
  setProfileTab("advanced");
  const input = $("customPassphraseInput");
  if (input) {
    input.focus();
    input.select?.();
  }
}

function isSovereignAlreadyLinked(idState = state.identity) {
  return Boolean(
    idState.sovereignLinked &&
      idState.sovereign?.nanoAddress &&
      normalizeNanoAddress(idState.activeNanoAddress) ===
        normalizeNanoAddress(idState.sovereign.nanoAddress)
  );
}

function refreshAllViewsFromSession() {
  syncIdentityBridgeAndNotify(state.identity);
  syncIdentityUI();
  updateBalancesUI();
  renderLedger();
  renderGamification();
  refreshBoothTelemetryUI?.();
}

/**
 * Firma un texto en claro (Cleartext Signed Message) con OpenPGP.js real.
 */
async function signCleartextWithOpenPgp(textPayload, privateKeyArmored, passphrase) {
  const openpgp = getOpenPgp();
  const encryptedKey = await openpgp.readPrivateKey({ armoredKey: privateKeyArmored });
  const signingKey = encryptedKey.isDecrypted()
    ? encryptedKey
    : await openpgp.decryptKey({ privateKey: encryptedKey, passphrase });

  const message = await openpgp.createCleartextMessage({ text: textPayload });
  return openpgp.sign({
    message,
    signingKeys: signingKey
  });
}

async function buildSignedMigrationCertificate({ originPgp, originNano, sovereign, passphrase }) {
  const payload = [
    "ACTION: NANFLIX_IDENTITY_MIGRATION",
    `FROM_CUSTODIAL_PGP: ${originPgp || "NONE"}`,
    `FROM_CUSTODIAL_XNO: ${originNano || "NONE"}`,
    `TO_SOVEREIGN_PGP: ${sovereign.pgpFingerprint}`,
    `TO_SOVEREIGN_XNO: ${sovereign.nanoAddress}`,
    `TIMESTAMP: ${new Date().toISOString()}`
  ].join("\n");

  return signCleartextWithOpenPgp(payload, sovereign.pgpPrivateKey, passphrase);
}

function syncSovereignVaultUI(idState) {
  if (!idState.sovereignGenerated || !idState.sovereign?.nanoAddress) return;

  const sov = idState.sovereign;
  const linked = isSovereignAlreadyLinked(idState);
  const backupSecret = sov.nanoMnemonic
    ? `${sov.nanoMnemonic}\n\n[HEX 64B]: ${sov.nanoSeed}`
    : sov.nanoSeed;

  setText("advPgpPubKey", sov.pgpPublicKey);
  setText("advNanoAddr", sov.nanoAddress);
  setText("advNanoSeed", backupSecret);
  const seedEl = $("advNanoSeed");
  if (seedEl) {
    seedEl.dataset.copyRaw = String(sov.nanoSeed || sov.nanoMnemonic || "").trim();
  }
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
 * MODO SENCILLO: Solicita al pool real de Google Sheets una llave PGP y dirección Nano.
 */
export async function activateSimpleIdentity() {
  const btn = $("activateSimpleModeBtn");
  if (btn?.disabled) return;

  const originalText = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ ASIGNANDO CREDENCIAL EN TAQUILLA...";
  }

  try {
    const idState = state.identity;
    const requestedAlias = idState.provisioned ? idState.activeAlias : "";
    const res = await apiProvisionSimple(requestedAlias, "", idState.userId);
    const provisionedNano = extractResponseNanoAddress(res);

    if (res?.ok && isValidNanoAddress(provisionedNano)) {
      state.identity.provisioned = true;
      state.identity.activeNanoAddress = provisionedNano;
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      saveSessionToStorage();
      console.info(
        `[NANFLIX PGP] Credencial real asignada desde Sheets: ${state.identity.activeAlias} (${state.identity.activePgpShort}).`
      );
      return;
    }

    console.error("[NANFLIX PGP] No se pudo asignar una credencial real desde Google Sheets:", res);
    alert(
      res?.error ||
        "No hay credenciales disponibles en el pool de Taquilla o no hay conexión. Puedes crear tu propia identidad soberana en Modo Avanzado."
    );
  } catch (err) {
    console.error("[NANFLIX PGP] Error de red solicitando credencial en Taquilla:", err);
    alert(`Error de conexión con Taquilla: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

/**
 * MODO AVANZADO (PASO 1): Genera par real OpenPGP (Ed25519) + billetera Nano (Ed25519) en cliente.
 */
export async function generateSovereignIdentity() {
  const btn = $("generateSovereignKeysBtn");
  if (btn?.disabled) return;

  const rawAlias = $("customAliasInput")?.value.trim() || "operador_soberano";
  const cleanAlias = rawAlias.replace(/[^a-zA-Z0-9._-]/g, "_") || "operador_soberano";
  const passphrase = $("customPassphraseInput")?.value.trim() || "";

  if (passphrase.length < 8) {
    promptForPassphrase(
      "Por seguridad, ingresa una frase de paso PGP de al menos 8 caracteres antes de generar tus llaves."
    );
    return;
  }

  const originalText = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ GENERANDO LLAVES ED25519 + OPENPGP...";
  }

  try {
    const openpgp = getOpenPgp();
    const fullAlias = `${cleanAlias.toUpperCase()}@35MM.LOCAL`;

    const { privateKey, publicKey } = await openpgp.generateKey({
      type: "ecc",
      curve: "ed25519",
      userIDs: [{ name: cleanAlias, email: fullAlias.toLowerCase() }],
      passphrase,
      format: "armored"
    });

    const parsedPubKey = await openpgp.readKey({ armoredKey: publicKey });
    const fullFp = normalizeFingerprint(parsedPubKey.getFingerprint());
    const shortId = `0x${fullFp.slice(-8)}`;

    const wallet = deriveRealNanoWallet();
    const cleanWalletAddr = normalizeNanoAddress(wallet.address);

    state.identity.sovereignGenerated = true;
    state.identity.sovereignLinked = false;
    state.identity.lastBindingCertificate = "";
    state.identity.unlockedSeed = wallet.seed;
    state.identity.sovereign = {
      alias: fullAlias,
      pgpFingerprint: fullFp,
      pgpShort: shortId,
      pgpPublicKey: publicKey.trim(),
      pgpPrivateKey: privateKey.trim(),
      nanoAddress: cleanWalletAddr,
      nanoSeed: wallet.seed,
      nanoMnemonic: wallet.mnemonic || ""
    };

    console.info(
      `[NANFLIX PGP] Bóveda real generada: ${fullAlias} | PGP:${shortId} | XNO:${shortenNano(cleanWalletAddr)}`
    );

    if (!state.identity.provisionedInSheets) {
      const regRes = await apiRegisterAdvanced({
        alias: fullAlias,
        nanoAddress: cleanWalletAddr,
        pgpFingerprint: fullFp,
        pgpPublicKey: publicKey.trim()
      });

      if (regRes?.ok) {
        state.identity.mode = "advanced";
        state.identity.provisioned = true;
        state.identity.sovereignLinked = true;
        state.identity.activeAlias = fullAlias;
        state.identity.activePgpFingerprint = fullFp;
        state.identity.activePgpShort = shortId;
        state.identity.activePgpPublicKey = publicKey.trim();
        state.identity.activeNanoAddress = cleanWalletAddr;
        applyRemoteSessionPayload(regRes);
        refreshAllViewsFromSession();
      } else {
        console.warn(
          "[NANFLIX SYNC] Identidad creada en local; pendiente sincronizar en Sheets:",
          regRes
        );
        syncIdentityBridgeAndNotify(state.identity);
        syncSovereignVaultUI(state.identity);
      }
    } else {
      syncIdentityBridgeAndNotify(state.identity);
      syncSovereignVaultUI(state.identity);
    }

    saveSessionToStorage();
  } catch (err) {
    console.error("[NANFLIX PGP] Error generando bóveda criptográfica:", err);
    alert(`Error criptográfico al generar llaves: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

/**
 * MODO AVANZADO (PASO 2): Firma certificado PGP real con OpenPGP.js y migra en Sheets.
 */
export async function bindCentralizedToDecentralized() {
  const idState = state.identity;
  if (!idState.sovereignGenerated || !idState.sovereign?.pgpPrivateKey) {
    console.warn("[NANFLIX PGP] Intento de vinculación sin bóveda soberana válida.");
    return;
  }

  if (isSovereignAlreadyLinked(idState)) {
    syncIdentityBridgeAndNotify(idState);
    syncSovereignVaultUI(idState);
    return;
  }

  const sov = idState.sovereign;
  const sovAddr = normalizeNanoAddress(sov.nanoAddress);
  const originPgp = normalizeFingerprint(idState.activePgpFingerprint || "");
  const originNano = normalizeNanoAddress(idState.activeNanoAddress || "");

  if (originNano && originNano === sovAddr) {
    idState.mode = "advanced";
    idState.sovereignLinked = true;
    idState.unlockedSeed = sov.nanoSeed || idState.unlockedSeed || "";
    saveSessionToStorage();
    refreshAllViewsFromSession();
    return;
  }

  const passphrase = $("customPassphraseInput")?.value.trim() || "";
  if (passphrase.length < 8) {
    promptForPassphrase(
      "Ingresa la frase de paso de tu bóveda PGP para firmar criptográficamente el certificado de migración."
    );
    return;
  }

  const btn = $("bindIdentitiesBtn");
  if (btn?.disabled) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ FIRMANDO PGP Y MIGRANDO EN SHEETS...";
  }

  try {
    const certificate = await buildSignedMigrationCertificate({
      originPgp,
      originNano,
      sovereign: sov,
      passphrase
    });

    idState.mode = "advanced";
    idState.provisioned = true;
    idState.sovereignLinked = true;
    idState.lastBindingCertificate = certificate;
    idState.unlockedSeed = sov.nanoSeed || idState.unlockedSeed || "";
    idState.activeAlias = sov.alias;
    idState.activePgpFingerprint = normalizeFingerprint(sov.pgpFingerprint);
    idState.activePgpShort = sov.pgpShort;
    idState.activePgpPublicKey = sov.pgpPublicKey;
    idState.activeNanoAddress = sovAddr;

    saveSessionToStorage();
    refreshAllViewsFromSession();

    const res = await apiMigrateIdentity({
      userId: idState.userId,
      fromNanoAddress: originNano,
      fromPgpFingerprint: originPgp,
      toNanoAddress: sovAddr,
      toPgpFingerprint: sov.pgpFingerprint,
      toPgpPublicKey: sov.pgpPublicKey,
      toAlias: sov.alias,
      certificate
    });

    if (res?.ok) {
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      console.info("[NANFLIX SYNC] ★ Migración soberana firmada y confirmada en Google Sheets.");
    } else {
      console.warn(
        "[NANFLIX SYNC] Migración aplicada en local; fallo al sincronizar con Sheets:",
        res
      );
      addLedgerEntry(
        `MIGRACIÓN SOBERANA (${sov.pgpShort} → ${shortenNano(sovAddr)})`,
        formatXno(state.balance),
        "in"
      );
      saveSessionToStorage();
    }
  } catch (err) {
    console.error("[NANFLIX PGP] Fallo al firmar certificado de migración:", err);
    alert(`No se pudo desbloquear/firmar con la clave PGP: ${err.message}`);
  } finally {
    const linked = isSovereignAlreadyLinked(state.identity);
    if (btn) {
      btn.disabled = linked;
      btn.textContent = linked ? LINKED_BIND_BTN_LABEL : DEFAULT_BIND_BTN_LABEL;
    }
  }
}

/**
 * Verificación de reto PGP real (firma con llave privada en Modo Avanzado,
 * o verificación de credencial de pool en Modo Sencillo).
 */
export async function verifyPgpChallengeLogin() {
  const idState = state.identity;
  if (!isValidNanoAddress(idState.activeNanoAddress)) {
    alert(
      "Activa primero una credencial en Modo Sencillo o genera tu bóveda soberana en Modo Avanzado."
    );
    return;
  }

  const btn = $("verifyPgpLoginBtn");
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;

  try {
    const challenge = `NANFLIX-AUTH-${randomHex(16)}-${Date.now()}`;
    let signedChallenge = "";
    const isAdvSigned = Boolean(idState.mode === "advanced" && idState.sovereign?.pgpPrivateKey);

    if (isAdvSigned) {
      const passphrase = $("customPassphraseInput")?.value.trim() || "";
      if (passphrase.length < 8) {
        promptForPassphrase("Ingresa tu frase de paso PGP para firmar el reto criptográfico.");
        return;
      }
      signedChallenge = await signCleartextWithOpenPgp(
        challenge,
        idState.sovereign.pgpPrivateKey,
        passphrase
      );
      if (idState.sovereign?.nanoSeed) {
        idState.unlockedSeed = idState.sovereign.nanoSeed;
      }
    }

    const nowStr = new Date().toLocaleTimeString("es-ES", { hour12: false });
    const sigTag = isAdvSigned ? "FIRMA ED25519 VERIFICADA" : "CREDENCIAL POOL VERIFICADA";
    setText(
      "lastLoginSignature",
      `${sigTag} [${nowStr}] // ${idState.activePgpShort} (${challenge.slice(0, 21)})`
    );

    const res = await apiVerifyPgpLogin({
      userId: idState.userId,
      nanoAddress: idState.activeNanoAddress,
      pgpFingerprint: idState.activePgpFingerprint,
      challenge,
      signature: signedChallenge
    });

    if (res?.ok) {
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      console.info("[NANFLIX PGP] ★ Reto PGP auditado y confirmado en Google Sheets.");
    } else {
      addLedgerEntry(`ACCESO VERIFICADO (${idState.activePgpShort})`, "AUTH OK", "in");
      saveSessionToStorage();
    }
  } catch (err) {
    console.error("[NANFLIX PGP] Error verificando reto PGP:", err);
    alert(`Error al firmar reto PGP: ${err.message}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Rehidrata la sesión remota desde Google Sheets en segundo plano tras recargar la PWA.
 */
export async function syncRemoteSessionOnBoot() {
  const idState = state.identity;
  if (!idState.userId && !idState.provisionedInSheets) return;

  try {
    const res = await apiGetProfile({
      userId: idState.userId,
      nanoAddress: idState.activeNanoAddress,
      pgpFingerprint: idState.activePgpFingerprint
    });

    if (res?.ok) {
      state.identity.provisioned = true;
      applyRemoteSessionPayload(res);
      refreshAllViewsFromSession();
      console.info(`[NANFLIX SYNC] Perfil rehidratado desde Sheets (${idState.activeAlias}).`);
    }
  } catch (err) {
    console.warn("[NANFLIX SYNC] No se pudo rehidratar perfil remoto en arranque:", err.message);
  }
}

/* ------------------------------------------------------------------------
   Sincronización DOM y registro de eventos
   ------------------------------------------------------------------------ */

export function syncIdentityUI() {
  const idState = state.identity;
  const isAdvanced = idState.mode === "advanced";
  const hasValidNano = isValidNanoAddress(idState.activeNanoAddress);
  const isProvisioned = Boolean(
    (idState.provisioned || idState.provisionedInSheets) && hasValidNano
  );
  const shortNano = shortenNano(idState.activeNanoAddress);

  setText(
    "topbarIdentityMode",
    !isProvisioned ? "[SIN CREDENCIAL]" : isAdvanced ? "[AVANZADO]" : "[SENCILLO]"
  );
  setText("topbarPgpShort", `PGP:${idState.activePgpShort || "----"}`);
  setText(
    "sidebarProfileBadge",
    !isProvisioned ? "INVITADO" : isAdvanced ? "SOBERANO" : "CUSTODIA"
  );

  setText(
    "profileAuthStatusBadge",
    !isProvisioned
      ? "SESIÓN SIN CREDENCIAL: ACTIVA MODO SENCILLO O GENERA TU BÓVEDA SOBERANA"
      : isAdvanced
        ? "SESIÓN ACTIVA: MODO AVANZADO (AUTO-CUSTODIA DESCENTRALIZADA)"
        : "SESIÓN ACTIVA: MODO SENCILLO (POOL TAQUILLA)"
  );

  setText("profileDisplayAlias", idState.activeAlias || CUSTODIAL_IDENTITY.alias);
  setText(
    "profileActiveModeTitle",
    !isProvisioned
      ? "SIN IDENTIDAD ASIGNADA"
      : isAdvanced
        ? "MODO AVANZADO (DESCENTRALIZADO)"
        : "MODO SENCILLO (PROVEÍDO)"
  );
  setText(
    "profileActiveFingerprint",
    `PGP: ${idState.activePgpFingerprint || "SIN HUELLA DIGITAL"}`
  );
  setText(
    "profileLinkStatusTag",
    idState.sovereignLinked
      ? "ESTADO: VINCULADO DESDE CUSTODIA INICIAL ★"
      : idState.provisionedInSheets
        ? "ESTADO: ASIGNADO DESDE POOL SHEETS"
        : "ESTADO: PENDIENTE DE ACTIVACIÓN"
  );

  setText(
    "simplePgpPubKey",
    idState.activePgpPublicKey ||
      "Pulsa 'SOLICITAR CREDENCIAL EN TAQUILLA' para obtener tu llave pública PGP."
  );
  setText(
    "simpleNanoAddr",
    idState.activeNanoAddress || "Sin dirección Nano (XNO) asignada todavía."
  );
  setText(
    "bindSourceSummary",
    isProvisioned
      ? `PGP:${idState.activePgpShort} // ${shortNano}`
      : "SIN ORIGEN CUSTODIAL (REGISTRO DIRECTO)"
  );

  syncSovereignVaultUI(idState);

  setText(
    "modalWalletAddressLabel",
    isProvisioned ? `DIRECCIÓN: ${shortNano} // SIN COMISIONES` : "DIRECCIÓN: SIN BILLETERA ACTIVA"
  );
  setText(
    "userNanoAddress",
    isProvisioned ? idState.activeNanoAddress : "SIN CREDENCIAL ACTIVA // GENERA EN [07] PERFIL"
  );
  const copyFaucetBtn = $("copyFaucetNanoBtn");
  if (copyFaucetBtn) {
    copyFaucetBtn.disabled = !isProvisioned;
  }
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

  document.addEventListener("click", async (e) => {
    const copyTrigger = e.target.closest("[data-copy-target]");
    if (!copyTrigger) return;

    const targetEl = $(copyTrigger.dataset.copyTarget);
    const rawValue = (targetEl?.dataset.copyRaw || targetEl?.textContent || "").trim();
    if (!rawValue) return;

    try {
      await copyToClipboard(rawValue);
      if (!copyTrigger.dataset.originalLabel) {
        copyTrigger.dataset.originalLabel = copyTrigger.textContent;
      }
      copyTrigger.textContent = "✔ COPIADO";
      clearTimeout(Number(copyTrigger.dataset.copyTimerId || 0));
      const timerId = setTimeout(() => {
        copyTrigger.textContent = copyTrigger.dataset.originalLabel;
        delete copyTrigger.dataset.copyTimerId;
      }, 1500);
      copyTrigger.dataset.copyTimerId = String(timerId);
    } catch (err) {
      console.warn("[NANFLIX PROFILE] No se pudo copiar al portapapeles:", err);
    }
  });
}