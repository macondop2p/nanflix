/* ========================================================================
   NANFLIX // 35MM — ESTADO CENTRALIZADO Y PERSISTENCIA EN LOCALSTORAGE
   ubicacion: nanflix-pwa/js/state.js (NO BORRAR)
   ======================================================================== */

import {
  ENV_CONFIG,
  CUSTODIAL_IDENTITY,
  PLAYER_RANKS
} from "./constants.js";
import { isValidNanoAddress, formatChkWithXno } from "./utils.js";

const STORAGE_KEY = ENV_CONFIG.storageKey;

function roundExactXno(val, decimals = 10) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(decimals)) : 0;
}

function normalizeNano(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  return clean.toLowerCase().replace(/^xrb_/, "nano_");
}

function normalizeFingerprint(raw) {
  return String(raw || "")
    .replace(/\s+/g, "")
    .toUpperCase();
}

function mergeDefined(target, patch) {
  if (!patch || typeof patch !== "object") return { ...target };
  const out = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined && v !== null) {
      out[k] = v;
    }
  }
  return out;
}

export const state = {
  // Economía Nano (XNO / CHK) on-chain + balance sincronizado (10 decimales = 1 CHK)
  balance: 0,
  pendingReceivable: 0,
  reservedEscrowXno: 0,
  chainFrontier: "",
  onChainFrontier: "",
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
    unlockedSeed: "", // Semilla activa solo en RAM
    sovereign: {
      alias: "",
      pgpFingerprint: "",
      pgpShort: "",
      pgpPublicKey: "",
      pgpPrivateKey: "",
      nanoAddress: "",
      nanoSeed: "",
      nanoMnemonic: ""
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
    const { unlockedSeed: _omitRamSeed, ...persistedIdentity } = state.identity;

    const snapshot = {
      envMode: ENV_CONFIG.mode,
      balance: roundExactXno(state.balance, 10),
      pendingReceivable: roundExactXno(state.pendingReceivable, 10),
      chainFrontier: state.chainFrontier || state.onChainFrontier || "",
      chainRepresentative: state.chainRepresentative,
      lastChainSync: state.lastChainSync,
      boothEarned: roundExactXno(state.boothEarned, 10),
      ledger: Array.isArray(state.ledger) ? state.ledger.slice(0, 50) : [],
      gamification: state.gamification,
      identity: persistedIdentity,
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
      console.warn(
        "[NANFLIX STORAGE] Sesión de simulación heredada detectada; purgando almacenamiento local."
      );
      clearSessionStorage();
      return false;
    }

    if (typeof saved.balance === "number" && Number.isFinite(saved.balance)) {
      state.balance = roundExactXno(saved.balance, 10);
    }
    if (typeof saved.pendingReceivable === "number" && Number.isFinite(saved.pendingReceivable)) {
      state.pendingReceivable = roundExactXno(saved.pendingReceivable, 10);
    }
    if (typeof saved.chainFrontier === "string") {
      state.chainFrontier = saved.chainFrontier;
      state.onChainFrontier = saved.chainFrontier;
    }
    if (typeof saved.chainRepresentative === "string") {
      state.chainRepresentative = saved.chainRepresentative;
    }
    if (saved.lastChainSync) {
      state.lastChainSync = saved.lastChainSync;
    }
    if (typeof saved.boothEarned === "number" && Number.isFinite(saved.boothEarned)) {
      state.boothEarned = roundExactXno(saved.boothEarned, 10);
    }
    if (Array.isArray(saved.ledger)) {
      state.ledger = saved.ledger;
    }
    if (saved.gamification) {
      state.gamification = mergeDefined(state.gamification, saved.gamification);
    }
    if (saved.identity) {
      const mergedSovereign = mergeDefined(state.identity.sovereign, saved.identity.sovereign);
      state.identity = {
        ...mergeDefined(state.identity, saved.identity),
        sovereign: {
          ...mergedSovereign,
          nanoAddress: normalizeNano(mergedSovereign.nanoAddress),
          pgpFingerprint: normalizeFingerprint(mergedSovereign.pgpFingerprint)
        }
      };

      const normalizedActiveNano = normalizeNano(state.identity.activeNanoAddress);
      const hasValidAddr = Boolean(normalizedActiveNano && isValidNanoAddress(normalizedActiveNano));
      state.identity.activeNanoAddress = normalizedActiveNano;
      state.identity.activePgpFingerprint = normalizeFingerprint(state.identity.activePgpFingerprint);
      state.identity.provisioned = hasValidAddr;

      if (state.identity.mode === "advanced" && state.identity.sovereign?.nanoSeed) {
        state.identity.unlockedSeed = state.identity.sovereign.nanoSeed;
      }
    }

    // Garantizar que ningún escrow interrumpido quede bloqueado tras recargar
    state.reservedEscrowXno = 0;

    console.info(
      `[NANFLIX STORAGE] Sesión de producción restaurada: ${state.identity.activeAlias} [${state.identity.mode.toUpperCase()}] | Saldo: ${formatChkWithXno(state.balance, { compactChk: true })}.`
    );
    return true;
  } catch (err) {
    console.warn("[NANFLIX STORAGE] Error al leer sesión guardada:", err);
    return false;
  }
}

/**
 * Actualiza el estado con datos confirmados en vivo por el nodo RPC de Nano (XNO / CHK)
 */
export function applyOnChainAccountState({
  balanceXno,
  pendingXno = 0,
  frontier = "",
  representative = ""
}) {
  if (typeof balanceXno === "number" && Number.isFinite(balanceXno)) {
    state.balance = roundExactXno(balanceXno, 10);
  }
  if (typeof pendingXno === "number" && Number.isFinite(pendingXno)) {
    state.pendingReceivable = roundExactXno(pendingXno, 10);
  }
  if (frontier) {
    state.chainFrontier = frontier;
    state.onChainFrontier = frontier;
  }
  if (representative) {
    state.chainRepresentative = representative;
  }
  state.lastChainSync = new Date().toISOString();

  saveSessionToStorage();
}

/**
 * Fusiona la respuesta oficial devuelta por Google Sheets en el estado local
 */
export function applyRemoteSessionPayload(res) {
  if (!res || !res.ok) {
    console.debug(
      "[NANFLIX STATE] Payload remoto inválido u offline; se conserva el estado local."
    );
    return false;
  }

  if (res.identity) {
    const incomingNano = normalizeNano(
      res.identity.nanoAddress || state.identity.activeNanoAddress || ""
    );
    if (incomingNano && !isValidNanoAddress(incomingNano)) {
      console.error(
        "[NANFLIX STATE] Dirección Nano remota rechazada por formato inválido:",
        incomingNano
      );
      return false;
    }

    const cleanFp = normalizeFingerprint(
      res.identity.pgpFingerprint || state.identity.activePgpFingerprint || ""
    );

    state.identity.userId = res.identity.userId || state.identity.userId;
    state.identity.provisionedInSheets = true;
    state.identity.mode = res.identity.mode || state.identity.mode;
    state.identity.activeAlias = res.identity.alias || state.identity.activeAlias;
    state.identity.activePgpFingerprint = cleanFp;
    state.identity.activePgpShort =
      res.identity.pgpShort || (cleanFp ? `0x${cleanFp.slice(-8)}` : "SIN PGP");
    state.identity.activePgpPublicKey =
      res.identity.pgpPublicKey || state.identity.activePgpPublicKey;
    state.identity.activeNanoAddress = incomingNano;
    state.identity.provisioned = Boolean(incomingNano && isValidNanoAddress(incomingNano));

    if (typeof res.identity.sovereignLinked === "boolean") {
      state.identity.sovereignLinked = res.identity.sovereignLinked;
    }

    if (state.identity.mode === "advanced" && state.identity.sovereign?.nanoSeed) {
      state.identity.unlockedSeed = state.identity.sovereign.nanoSeed;
    }
  }

  if (typeof res.balance === "number" && Number.isFinite(res.balance) && !state.lastChainSync) {
    state.balance = roundExactXno(res.balance, 10);
  }

  if (res.gamification) {
    state.gamification = mergeDefined(state.gamification, res.gamification);
  }

  if (Array.isArray(res.ledger) && res.ledger.length > 0 && state.ledger.length === 0) {
    state.ledger = res.ledger;
  }

  console.info(
    `[NANFLIX STATE] Estado sincronizado desde Google Sheets (${state.identity.activeAlias} | ${formatChkWithXno(state.balance, { compactChk: true })}).`
  );
  saveSessionToStorage();
  return true;
}