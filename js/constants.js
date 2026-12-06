/* ========================================================================
   NANFLIX // 35MM — CONFIGURACIÓN DE PRODUCCIÓN (PGP + NANO XNO + CHK + P2P)
   ubicacion: nanflix-pwa/js/constants.js
   ======================================================================== */

function deepFreeze(obj) {
  if (!obj || typeof obj !== "object" || Object.isFrozen(obj)) return obj;
  Object.getOwnPropertyNames(obj).forEach(prop => {
    const val = obj[prop];
    if (val && typeof val === "object") {
      deepFreeze(val);
    }
  });
  return Object.freeze(obj);
}

export const ENV_CONFIG = deepFreeze({
  mode: "production",
  version: "1.3.0",
  storageKey: "nanflix_35mm_prod_session_v1",
  catalogCacheKey: "nanflix_35mm_verified_catalog_v1",
  customRpcStorageKey: "nanflix_35mm_custom_rpc_v1"
});

/**
 * 1. CONFIGURACIÓN DEL NODO DEDICADO NANFLIX / PTQVI (TRACKER + SEEDER + NANO RPC)
 * Declarado en primer lugar para alimentar CHK_CONFIG, P2P_CONFIG y NANO_CONFIG sin TDZ.
 */
export const DEDICATED_NODE_CONFIG = deepFreeze({
  enabled: true,
  // Tracker WebSocket del nodo dedicado (prioritario en el swarm)
  trackerWsUrl: "ws://localhost:8000",
  // API HTTP de telemetría y catálogo del nodo dedicado
  seederHttpUrl: "http://127.0.0.1:9000/api",
  // Nodo RPC público primario con soporte CORS + fallback automático
  nanoRpcPrimary: "https://rpc.nano.to",
  nanoRpcFallbacks: [
    "https://rainstorm.city/api",
    "https://node.somenano.com/proxy"
  ],
  // Parámetros Wire BitTorrent (16 KB por bloque)
  wireChunkBytes: 16384,
  pricePerPieceXno: 0.0000000001 // 1e-10 XNO (1 CHK) por bloque de 16 KB
});

/**
 * 2. UNIDAD CONTABLE UNIVERSAL CHK (CHUNKS)
 * Vinculada a los bloques de 16 KB del protocolo Wire:
 * 1 CHK = 0.0000000001 XNO (10^-10 XNO = 10^20 raw) | 1 XNO = 10,000,000,000 CHK
 */
export const CHK_CONFIG = deepFreeze({
  code: "CHK",
  symbol: "CHK",
  name: "Chunks",
  xnoPerChk: 0.0000000001,        // 1e-10 XNO
  chksPerXno: 10_000_000_000,     // 10^10 CHK por 1 XNO
  rawPerChk: 10n ** 20n,          // 10^30 raw / 10^10 = 10^20 raw
  brandColors: {
    cyan: "#00F0FF",
    emerald: "#00E676",
    darkBg: "#121926"
  }
});

/**
 * 3. PUBLIC KEY PINNING DEL ADMINISTRADOR (Kleopatra Ed25519 / Curve25519)
 * Utilizada por OpenPGP.js para verificar la autenticidad del catálogo P2P
 * y rechazar cualquier enlace magnético alterado en tránsito.
 */
export const ADMIN_PGP_CONFIG = deepFreeze({
  uid: "macondo-claves",
  fingerprint: "43EDF890EE3FA07AA14A42033B17E4464CABCFB8",
  keyId: "3B17E4464CABCFB8",
  shortId: "0x4CABCFB8",
  validFrom: "2026-10-31T17:37:00-05:00",
  validUntil: "2029-10-31T12:00:00-05:00",
  publicKeyArmored: `-----BEGIN PGP PUBLIC KEY BLOCK-----
Comment: ID de usuario:	macondo-claves
Comment: Válido desde:	31/10/2026 5:37 p. m.
Comment: Válido hasta:	31/10/2029 12:00 p. m.
Comment: Tipo:	255-bit EdDSA (clave secreta disponible)
Comment: Uso:	Firmado, Cifrado, ID de la certificación
Comment: Huella digital:	43EDF890EE3FA07AA14A42033B17E4464CABCFB8


mDMEauZtwBYJKwYBBAHaRw8BAQdAnsMHJ0hTzrUMtPutCD35Ot6lUDKasDBdWrdT
aA3aWoS0Dm1hY29uZG8tY2xhdmVziJkEExYKAEEWIQRD7fiQ7j+geqFKQgM7F+RG
TKvPuAUCauZtwAIbAwUJBaSc0AULCQgHAgIiAgYVCgkICwIEFgIDAQIeBwIXgAAK
CRA7F+RGTKvPuJJ7AQCqntCY1xTy+wCGm2SxOgUTVPnLzhersQn0wb0Hy55ErQEA
3LDe8eiP5hn9wtjQzM8hlDw4ss8gQSrOuROyq7SlfgC4OARq5m3AEgorBgEEAZdV
AQUBAQdA9nQahzsohSltAyEvXOvLY9pJmXufuRMujBV/hdNk6HkDAQgHiH4EGBYK
ACYWIQRD7fiQ7j+geqFKQgM7F+RGTKvPuAUCauZtwAIbDAUJBaSc0AAKCRA7F+RG
TKvPuGnMAQDvyqNkcOcrwtVitprBYO/Vtwr8FHfD8pP3bemqSuVnnQEA16DTsVPV
4SHkXd+CgXbd5OlfKPuBrGk7CMhHnmbXTAo=
=C/yR
-----END PGP PUBLIC KEY BLOCK-----`
});

/**
 * 4. CONFIGURACIÓN DE RED NANO (XNO) Y ECONOMÍA P2P
 * - Licenciado: 50% Creador / 40% Nodos / 10% Teatro-Vitrinas-Página
 * - Libre:       0% Creador / 90% Nodos / 10% Teatro-Vitrinas-Página
 * - Umbral sesión on-chain: 1 CHK (10^20 raw) | Mínimo por destinatario split: 0.1 CHK (10^19 raw)
 * - Piso mínimo de cobro por recurso/función: 100 CHK (0.00000001 XNO)
 */
const ORDERED_NANO_RPCS = [
  DEDICATED_NODE_CONFIG.nanoRpcPrimary,
  ...DEDICATED_NODE_CONFIG.nanoRpcFallbacks
];

const MIN_CHAIN_TX_CHK = 1;            // 1 CHK = 0.0000000001 XNO (10^20 raw) mínimo de sesión
const MIN_FLOOR_CHARGE_CHK = 100;      // 100 CHK = 0.00000001 XNO piso mínimo por recurso/función

const LICENSED_SPLIT = deepFreeze({
  creator: 0.50, // 50% al creador (creator_wallet del torrent)
  seeders: 0.40, // 40% a los nodos WebRTC / PTQVI que aportan piezas
  theater: 0.10  // 10% teatro / vitrinas / página
});

const FREE_SPLIT = deepFreeze({
  creator: 0.00, // 0% sin regalías de creador
  seeders: 0.90, // 90% a los nodos WebRTC / PTQVI que aportan piezas
  theater: 0.10  // 10% teatro / vitrinas / página
});

export const NANO_CONFIG = deepFreeze({
  currency: "XNO",
  symbol: "Ӿ",
  decimals: 10,
  displayDecimals: 6,
  aestheticUnit: CHK_CONFIG,
  rpcStorageKey: ENV_CONFIG.customRpcStorageKey,
  rpcEndpoints: ORDERED_NANO_RPCS,
  rpcPresets: [
    { label: "Nano.to RPC (Recomendado / API Key)", url: "https://rpc.nano.to" },
    { label: "Rainstorm City (Público CORS)", url: "https://rainstorm.city/api" },
    { label: "SomeNano Proxy (Público CORS)", url: "https://node.somenano.com/proxy" },
    { label: "Nodo Local (127.0.0.1:7076)", url: "http://127.0.0.1:7076" }
  ],
  // Representante por defecto para cuentas soberanas nuevas
  defaultRepresentative: "nano_1natrium1o3z5519ifou7xii8crpxpk8y65qmkih8e8bpsjri651oza8imdd",
  // Cuenta recolectora del mantenimiento del teatro / vitrinas / página (10% del split)
  theaterWallet: "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4",

  // Políticas de reparto económico
  revenueSplit: LICENSED_SPLIT,
  revenueSplitLicensed: LICENSED_SPLIT,
  revenueSplitFree: FREE_SPLIT,

  pricePerChunkXno: DEDICATED_NODE_CONFIG.pricePerPieceXno,
  minChainTxChk: MIN_CHAIN_TX_CHK,
  minChainTxXno: Number((MIN_CHAIN_TX_CHK * CHK_CONFIG.xnoPerChk).toFixed(10)), // 0.0000000001 XNO (1 CHK)
  minRecipientRaw: (CHK_CONFIG.rawPerChk / 10n).toString(), // "10000000000000000000" (0.1 CHK = 1 deci-CHK)
  minReceivableRaw: (CHK_CONFIG.rawPerChk / 10n).toString(), // "10000000000000000000" (detecta bloques desde 0.1 CHK)
  minFloorChk: MIN_FLOOR_CHARGE_CHK,
  minFloorXno: Number((MIN_FLOOR_CHARGE_CHK * CHK_CONFIG.xnoPerChk).toFixed(10)), // 0.00000001 XNO (100 CHK)
  minBalanceToPlayChk: MIN_FLOOR_CHARGE_CHK,
  minBalanceToPlayXno: Number((MIN_FLOOR_CHARGE_CHK * CHK_CONFIG.xnoPerChk).toFixed(10)), // 0.00000001 XNO
  settlementIntervalMs: 10000
});

/**
 * 5. CONFIGURACIÓN WEBTORRENT & PROTOCOLO WIRE (BEP 10)
 */
const PUBLIC_WSS_TRACKERS = [
  "wss://tracker.openwebtorrent.com",
  "wss://tracker.webtorrent.dev"
];

const ORDERED_TRACKERS = DEDICATED_NODE_CONFIG.enabled
  ? [DEDICATED_NODE_CONFIG.trackerWsUrl, ...PUBLIC_WSS_TRACKERS]
  : [...PUBLIC_WSS_TRACKERS];

export const P2P_CONFIG = deepFreeze({
  pieceLengthBytes: DEDICATED_NODE_CONFIG.wireChunkBytes,
  wireChunkBytes: DEDICATED_NODE_CONFIG.wireChunkBytes,
  pricePerPieceXno: DEDICATED_NODE_CONFIG.pricePerPieceXno,
  pricePerPieceChk: Math.round(DEDICATED_NODE_CONFIG.pricePerPieceXno / CHK_CONFIG.xnoPerChk), // 1 CHK
  wireExtensionName: "nanflix_xno_wire",
  wireExtensionAliases: ["nanflix_xno_wire", "nanflix_nano_xno"],
  trackers: ORDERED_TRACKERS,
  rtcConfig: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:global.stun.twilio.com:3478" }
    ]
  }
});

/**
 * 6. BACKEND DE IDENTIDAD, PUNTERO DE CATÁLOGO Y GAMIFICACIÓN (APPS SCRIPT)
 */
export const SHEETS_API_CONFIG = deepFreeze({
  endpoint: "https://script.google.com/macros/s/AKfycbzZeAYB4wQLK4mdnd9wa3ZYVZGLPfVpUHMQgU6jftnsC-g1Pq0uyIomcF0aU833vrzzdw/exec",
  timeoutMs: 25000
});

/**
 * 7. ESTADO BASE DE IDENTIDAD (SIN CREDENCIALES SIMULADAS)
 */
export const CUSTODIAL_IDENTITY = deepFreeze({
  provisioned: false,
  alias: "INVITADO@NANFLIX.35MM",
  pgpFingerprint: "",
  pgpShort: "SIN PGP",
  pgpPublicKey: "",
  nanoAddress: ""
});

/**
 * 8. PERFILES DE HARDWARE Y RANGOS DE PROYECCIONISTA
 */
export const DEVICE_PROFILES = deepFreeze({
  android: { name: "ANDROID MÓVIL", targetReels: 2 },
  tv:      { name: "ANDROID TV",    targetReels: 4 },
  pc:      { name: "NAVEGADOR PC",  targetReels: 6 }
});

export const PLAYER_RANKS = deepFreeze([
  "NOVATO DE SALA",
  "OPERADOR DE CABINA",
  "DISTRIBUIDOR CLANDESTINO",
  "MAESTRO PROYECCIONISTA 35MM"
]);

/**
 * 9. CATÁLOGO DE PRODUCCIÓN (VACÍO POR DEFECTO)
 */
export const CATALOG = deepFreeze([]);

if (ENV_CONFIG.mode === "production") {
  const licTag = `${Math.round(LICENSED_SPLIT.creator * 100)}/${Math.round(LICENSED_SPLIT.seeders * 100)}/${Math.round(LICENSED_SPLIT.theater * 100)}`;
  const freeTag = `${Math.round(FREE_SPLIT.creator * 100)}/${Math.round(FREE_SPLIT.seeders * 100)}/${Math.round(FREE_SPLIT.theater * 100)}`;
  console.info(
    `[NANFLIX PROD] Configuración activa | Admin PGP: ${ADMIN_PGP_CONFIG.uid} (${ADMIN_PGP_CONFIG.shortId}) | Nodo dedicado: ${DEDICATED_NODE_CONFIG.enabled ? "ON" : "OFF"} | Tarifa base: ${P2P_CONFIG.pricePerPieceChk} ${CHK_CONFIG.code} | Umbral TX: ${NANO_CONFIG.minChainTxChk} CHK | Piso recurso: ${NANO_CONFIG.minFloorChk} CHK | Split Lic: ${licTag} | Libre: ${freeTag} | Trackers: ${P2P_CONFIG.trackers.length}`
  );
}