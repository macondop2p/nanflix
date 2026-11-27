/* ========================================================================
   NANFLIX // 35MM — ESTADO CENTRALIZADO Y PERSISTENCIA EN LOCALSTORAGE
   ubicacion: nanflix-pwa/js/state.js(NO BORRAR)
   ======================================================================== */

import {
  ENV_CONFIG,
  CUSTODIAL_IDENTITY,
  PLAYER_RANKS
} from "./constants.js";
import { isValidNanoAddress, formatXno } from "./utils.js";

const STORAGE_KEY = ENV_CONFIG.storageKey;

export const state = {
  // Economía Nano (XNO) on-chain + balance sincronizado
  balance: 0,
  pendingReceivable: 0,
  chainFrontier: "",
  chainRepresentative: "",
  lastChainSync: null,

  // Motor de cabina y reproducción P2P
  boothActive: false,
  boothEarned: 0,
  currentView: "cartelera",
  currentGenre: "ALL",
  searchQuery: "",
  activeFilm: null,
  screeningInterval: null,
  projectorRafId: null,
  sessionSpent: 0,
  elapsedSeconds: 0,

  // Catálogo P2P hidratado y verificado con la llave maestra PGP del administrador
  catalog: [],
  catalogVerified: false,
  catalogSignerFingerprint: "",

  // Libro mayor de movimientos reales
  ledger: [],

  // Méritos y rangos de sala
  gamification: {
    activeReels: 1,
    projectionistRewardClaimed: false,
    faucetVisited: false,
    faucetClaimedCount: 0,
    friendsInvited: 0,
    rewardsEarned: 0,
    rank: PLAYER_RANKS[0]
  },

  // Identidad criptográfica (arranca sin provisionar en producción)
  identity: {
    provisioned: false,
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
      pgpPrivateKey: "", // Armored cifrada con passphrase del usuario
      nanoAddress: "",
      nanoSeed: ""       // 64-hex Ed25519
    }
  }
};

/**
 * Detecta credenciales residuales del antiguo modo simulación para evitar fallos en RPC
 */
function isLegacySimulatedIdentity(savedIdentity) {
  if (!savedIdentity) return false;
  const addr = String(savedIdentity.activeNanoAddress || "");
  const pubKey = String(savedIdentity.activePgpPublicKey || "");
  if (addr.startsWith("nano_35mm89a7f4")) return true;
  if (pubKey.startsWith("pgp_custodia_")) return true;
  if (addr && !isValidNanoAddress(addr)) return true;
  return false;
}

/**
 * Limpia completamente la sesión almacenada (cierre de sesión o purga de simulación)
 */
export function clearSessionStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    // Eliminar también la clave heredada de simulación si existiera
    localStorage.removeItem("nanflix_35mm_session_v1");
  } catch (err) {
    console.warn("[NANFLIX STORAGE] Error al limpiar localStorage:", err);
  }
}

/**
 * Guarda la sesión persistente de producción en localStorage
 */
export function saveSessionToStorage() {
  try {
    const snapshot = {
      envMode: ENV_CONFIG.mode,
      balance: state.balance,
      pendingReceivable: state.pendingReceivable,
      chainFrontier: state.chainFrontier,
      chainRepresentative: state.chainRepresentative,
      lastChainSync: state.lastChainSync,
      boothEarned: state.boothEarned,
      ledger: state.ledger.slice(0, 50),
      gamification: state.gamification,
      identity: state.identity,
      savedAt: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.warn("[NANFLIX STORAGE] No se pudo guardar en localStorage:", err);
  }
}

/**
 * Restaura y valida la sesión desde localStorage al recargar la PWA
 */
export function loadSessionFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      console.info("[NANFLIX STORAGE] Sin sesión previa; esperando provisión de identidad real.");
      return false;
    }

    const saved = JSON.parse(raw);

    if (isLegacySimulatedIdentity(saved.identity)) {
      console.warn("[NANFLIX STORAGE] Sesión de simulación heredada detectada; purgando almacenamiento local.");
      clearSessionStorage();
      return false;
    }

    if (typeof saved.balance === "number" && Number.isFinite(saved.balance)) {
      state.balance = saved.balance;
    }
    if (typeof saved.pendingReceivable === "number" && Number.isFinite(saved.pendingReceivable)) {
      state.pendingReceivable = saved.pendingReceivable;
    }
    if (typeof saved.chainFrontier === "string") {
      state.chainFrontier = saved.chainFrontier;
    }
    if (typeof saved.chainRepresentative === "string") {
      state.chainRepresentative = saved.chainRepresentative;
    }
    if (saved.lastChainSync) {
      state.lastChainSync = saved.lastChainSync;
    }
    if (typeof saved.boothEarned === "number" && Number.isFinite(saved.boothEarned)) {
      state.boothEarned = saved.boothEarned;
    }
    if (Array.isArray(saved.ledger)) {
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
      state.identity.provisioned = Boolean(
        state.identity.activeNanoAddress && isValidNanoAddress(state.identity.activeNanoAddress)
      );
    }

    console.info(
      `[NANFLIX STORAGE] Sesión de producción restaurada: ${state.identity.activeAlias} [${state.identity.mode.toUpperCase()}] | Saldo: ${formatXno(state.balance)}.`
    );
    return true;
  } catch (err) {
    console.warn("[NANFLIX STORAGE] Error al leer sesión guardada:", err);
    return false;
  }
}

/**
 * Actualiza el estado con datos confirmados en vivo por el nodo RPC de Nano (XNO)
 */
export function applyOnChainAccountState({
  balanceXno,
  pendingXno = 0,
  frontier = "",
  representative = ""
}) {
  if (typeof balanceXno === "number" && Number.isFinite(balanceXno)) {
    state.balance = Number(balanceXno.toFixed(6));
  }
  if (typeof pendingXno === "number" && Number.isFinite(pendingXno)) {
    state.pendingReceivable = Number(pendingXno.toFixed(6));
  }
  if (frontier) state.chainFrontier = frontier;
  if (representative) state.chainRepresentative = representative;
  state.lastChainSync = new Date().toISOString();

  saveSessionToStorage();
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
    const incomingNano = String(res.identity.nanoAddress || state.identity.activeNanoAddress || "").trim();
    if (incomingNano && !isValidNanoAddress(incomingNano)) {
      console.error("[NANFLIX STATE] Dirección Nano remota rechazada por formato inválido:", incomingNano);
      return false;
    }

    const fp = String(res.identity.pgpFingerprint || state.identity.activePgpFingerprint || "").trim();
    const cleanFp = fp.replace(/\s+/g, "");

    state.identity.userId = res.identity.userId || state.identity.userId;
    state.identity.provisionedInSheets = true;
    state.identity.mode = res.identity.mode || state.identity.mode;
    state.identity.activeAlias = res.identity.alias || state.identity.activeAlias;
    state.identity.activePgpFingerprint = fp;
    state.identity.activePgpShort =
      res.identity.pgpShort || (cleanFp ? `0x${cleanFp.slice(-8)}` : "SIN PGP");
    state.identity.activePgpPublicKey = res.identity.pgpPublicKey || state.identity.activePgpPublicKey;
    state.identity.activeNanoAddress = incomingNano;
    state.identity.provisioned = Boolean(incomingNano && isValidNanoAddress(incomingNano));

    if (typeof res.identity.sovereignLinked === "boolean") {
      state.identity.sovereignLinked = res.identity.sovereignLinked;
    }
  }

  // Solo aplica balance de Sheets si aún no hay sincronización on-chain reciente
  if (typeof res.balance === "number" && Number.isFinite(res.balance) && !state.lastChainSync) {
    state.balance = res.balance;
  }

  if (res.gamification) {
    state.gamification = {
      ...state.gamification,
      ...res.gamification
    };
  }

  if (Array.isArray(res.ledger)) {
    state.ledger = res.ledger;
  }

  console.info(
    `[NANFLIX STATE] Estado sincronizado desde Google Sheets (${state.identity.activeAlias} | ${formatXno(state.balance)}).`
  );
  saveSessionToStorage();
  return true;
}