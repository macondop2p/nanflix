/* ========================================================================
   NANFLIX // 35MM — ESTADO CENTRALIZADO Y PERSISTENCIA EN LOCALSTORAGE
   ======================================================================== */

import { CUSTODIAL_IDENTITY } from "./constants.js";

const STORAGE_KEY = "nanflix_35mm_session_v1";

export const state = {
  balance: 1.2500,
  boothActive: false,
  boothEarned: 0.0000,
  currentView: "cartelera",
  currentGenre: "ALL",
  searchQuery: "",
  activeFilm: null,
  screeningInterval: null,
  projectorRafId: null,
  sessionSpent: 0,
  elapsedSeconds: 0,
  ledger: [
    { label: "TALONARIO INICIAL DE BIENVENIDA", amount: "+1.2500 Ӿ", type: "in" }
  ],
  gamification: {
    activeReels: 1,
    projectionistRewardClaimed: false,
    faucetVisited: false,
    faucetClaimedCount: 0,
    friendsInvited: 0,
    rewardsEarned: 0.0000,
    rank: "NOVATO DE SALA"
  },
  identity: {
    userId: "",
    provisionedInSheets: false,
    mode: "simple", // "simple" | "advanced"
    activeAlias: CUSTODIAL_IDENTITY.alias,
    activePgpFingerprint: CUSTODIAL_IDENTITY.pgpFingerprint,
    activePgpShort: CUSTODIAL_IDENTITY.pgpShort,
    activePgpPublicKey: CUSTODIAL_IDENTITY.pgpPublicKey,
    activeNanoAddress: CUSTODIAL_IDENTITY.nanoAddress,
    sovereignGenerated: false,
    sovereignLinked: false,
    lastBindingCertificate: "",
    sovereign: {
      alias: "",
      pgpFingerprint: "",
      pgpShort: "",
      pgpPublicKey: "",
      nanoAddress: "",
      nanoSeed: ""
    }
  }
};

/**
 * Guarda la sesión persistente en localStorage
 */
export function saveSessionToStorage() {
  try {
    const snapshot = {
      balance: state.balance,
      boothEarned: state.boothEarned,
      ledger: state.ledger.slice(0, 40),
      gamification: state.gamification,
      identity: state.identity,
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    console.debug(
      `[NANFLIX STORAGE] Sesión guardada (saldo: ${state.balance.toFixed(4)} Ӿ, movimientos: ${snapshot.ledger.length}).`
    );
  } catch (err) {
    console.warn("[NANFLIX STORAGE] No se pudo guardar en localStorage:", err);
  }
}

/**
 * Restaura la sesión desde localStorage al recargar la PWA
 */
export function loadSessionFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      console.info("[NANFLIX STORAGE] Sin sesión previa en localStorage; iniciando con talonario de bienvenida.");
      return false;
    }

    const saved = JSON.parse(raw);
    if (typeof saved.balance === "number") state.balance = saved.balance;
    if (typeof saved.boothEarned === "number") state.boothEarned = saved.boothEarned;
    if (Array.isArray(saved.ledger) && saved.ledger.length > 0) {
      state.ledger = saved.ledger;
    }
    if (saved.gamification) {
      state.gamification = { ...state.gamification, ...saved.gamification };
    }
    if (saved.identity) {
      state.identity = {
        ...state.identity,
        ...saved.identity,
        sovereign: {
          ...state.identity.sovereign,
          ...(saved.identity.sovereign || {})
        }
      };
    }

    console.info(
      `[NANFLIX STORAGE] Sesión restaurada: ${state.identity.activeAlias} [${state.identity.mode.toUpperCase()}] | Saldo: ${state.balance.toFixed(4)} Ӿ.`
    );
    return true;
  } catch (err) {
    console.warn("[NANFLIX STORAGE] Error al leer sesión guardada:", err);
    return false;
  }
}

/**
 * Fusiona la respuesta oficial devuelta por Google Sheets en el estado local
 */
export function applyRemoteSessionPayload(res) {
  if (!res || !res.ok) {
    console.debug("[NANFLIX STATE] Payload remoto inválido u offline; se conserva el estado local.");
    return false;
  }

  if (res.identity) {
    const fp = String(res.identity.pgpFingerprint || state.identity.activePgpFingerprint);
    state.identity.userId = res.identity.userId || state.identity.userId;
    state.identity.provisionedInSheets = true;
    state.identity.mode = res.identity.mode || state.identity.mode;
    state.identity.activeAlias = res.identity.alias || state.identity.activeAlias;
    state.identity.activePgpFingerprint = fp;
    state.identity.activePgpShort = res.identity.pgpShort || (fp ? `0x${fp.replace(/\s+/g, "").slice(0, 4)}` : "0x0000");
    state.identity.activePgpPublicKey = res.identity.pgpPublicKey || state.identity.activePgpPublicKey;
    state.identity.activeNanoAddress = res.identity.nanoAddress || state.identity.activeNanoAddress;
    if (typeof res.identity.sovereignLinked === "boolean") {
      state.identity.sovereignLinked = res.identity.sovereignLinked;
    }
  }

  if (typeof res.balance === "number") {
    state.balance = res.balance;
  }

  if (res.gamification) {
    state.gamification = {
      ...state.gamification,
      ...res.gamification
    };
  }

  if (Array.isArray(res.ledger) && res.ledger.length > 0) {
    state.ledger = res.ledger;
  }

  console.info(
    `[NANFLIX STATE] Estado sincronizado desde Google Sheets (${state.identity.activeAlias} | ${state.balance.toFixed(4)} Ӿ).`
  );
  saveSessionToStorage();
  return true;
}