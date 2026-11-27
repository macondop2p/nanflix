/* ========================================================================
   NANFLIX // 35MM — CONFIGURACIÓN DE PRODUCCIÓN (PGP + NANO XNO + CHK + P2P)
   ubicacion: nanflix-pwa/js/constants.js
   ======================================================================== */

export const ENV_CONFIG = Object.freeze({
  mode: "production",
  version: "1.1.0",
  storageKey: "nanflix_35mm_prod_session_v1",
  catalogCacheKey: "nanflix_35mm_verified_catalog_v1"
});

/**
 * 1. CONFIGURACIÓN DEL NODO DEDICADO NANFLIX (TRACKER + SEEDER + NANO RPC)
 * Declarado en primer lugar para alimentar CHK_CONFIG, P2P_CONFIG y NANO_CONFIG sin TDZ.
 */
export const DEDICATED_NODE_CONFIG = Object.freeze({
  enabled: true,
  // Tracker WebSocket del nodo dedicado (prioritario en el swarm)
  trackerWsUrl: "ws://localhost:8000",
  // API HTTP de telemetría y catálogo del nodo dedicado
  seederHttpUrl: "http://127.0.0.1:9000/api",
  // Nodo RPC dedicado de Nano (XNO) con fallback automático a nodos públicos
  nanoRpcPrimary: "http://127.0.0.1:7076",
  nanoRpcFallbacks: Object.freeze([
    "https://rpc.nano.to",
    "https://mynano.ninja/api/node",
    "https://rainstorm.city/api"
  ]),
  // Parámetros Wire BitTorrent (16 KB por bloque)
  wireChunkBytes: 16384,
  pricePerPieceXno: 0.0000000001 // 1e-10 XNO (1 CHK) por bloque de 16 KB
});

/**
 * 2. MONEDA ESTÉTICA CHK (CHUNKS)
 * Unidad de visualización vinculada a los bloques de 16 KB del protocolo Wire:
 * 1 CHK = 0.0000000001 XNO (10^-10 XNO = 10^20 raw) | 1 XNO = 10,000,000,000 CHK
 */
export const CHK_CONFIG = Object.freeze({
  code: "CHK",
  symbol: "CHK",
  name: "Chunks",
  xnoPerChk: 0.0000000001,        // 1e-10 XNO
  chksPerXno: 10_000_000_000,     // 10^10 CHK por 1 XNO
  rawPerChk: 10n ** 20n,          // 10^30 raw / 10^10 = 10^20 raw
  brandColors: Object.freeze({
    cyan: "#00F0FF",
    emerald: "#00E676",
    darkBg: "#121926"
  })
});

/**
 * 3. PUBLIC KEY PINNING DEL ADMINISTRADOR (Kleopatra Ed25519 / Curve25519)
 * Utilizada por OpenPGP.js para verificar la autenticidad del catálogo P2P
 * y rechazar cualquier enlace magnético alterado en tránsito.
 */
export const ADMIN_PGP_CONFIG = Object.freeze({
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
 * 4. CONFIGURACIÓN DE RED NANO (XNO) Y ECONOMÍA P2P (60 / 30 / 10)
 */
const ORDERED_NANO_RPCS = DEDICATED_NODE_CONFIG.enabled
  ? [DEDICATED_NODE_CONFIG.nanoRpcPrimary, ...DEDICATED_NODE_CONFIG.nanoRpcFallbacks]
  : [...DEDICATED_NODE_CONFIG.nanoRpcFallbacks];

export const NANO_CONFIG = Object.freeze({
  currency: "XNO",
  symbol: "Ӿ",
  decimals: 6,
  aestheticUnit: CHK_CONFIG,
  // Nodo dedicado primero + fallbacks públicos con soporte CORS
  rpcEndpoints: Object.freeze(ORDERED_NANO_RPCS),
  // Representante por defecto para cuentas soberanas nuevas
  defaultRepresentative: "nano_1natrium1o3z5519ifou7xii8crpxpk8y65qmkih8e8bpsjri651oza8imdd",
  // Cuenta recolectora del mantenimiento del teatro (10% del split)
  theaterWallet: "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4",
  // Distribución automática de micropagos por pieza servida (16 KB)
  revenueSplit: Object.freeze({
    creator: 0.60, // 60% al creador (creator_wallet del torrent)
    seeders: 0.30, // 30% a los peers WebRTC que sirven piezas
    theater: 0.10  // 10% infraestructura / trackers / mantenimiento
  }),
  minBalanceToPlayXno: 0.001,
  minBalanceToPlayChk: Math.round(0.001 / CHK_CONFIG.xnoPerChk), // 10,000,000 CHK
  settlementIntervalMs: 10000
});

/**
 * 5. CONFIGURACIÓN WEBTORRENT & PROTOCOLO WIRE (BEP 10)
 */
const ORDERED_TRACKERS = DEDICATED_NODE_CONFIG.enabled
  ? [
      DEDICATED_NODE_CONFIG.trackerWsUrl,
      "wss://tracker.openwebtorrent.com",
      "wss://tracker.btorrent.xyz",
      "wss://tracker.webtorrent.dev",
      "wss://tracker.files.fm:7073/announce"
    ]
  : [
      "wss://tracker.openwebtorrent.com",
      "wss://tracker.btorrent.xyz",
      "wss://tracker.webtorrent.dev",
      "wss://tracker.files.fm:7073/announce"
    ];

export const P2P_CONFIG = Object.freeze({
  pieceLengthBytes: DEDICATED_NODE_CONFIG.wireChunkBytes,
  wireChunkBytes: DEDICATED_NODE_CONFIG.wireChunkBytes,
  pricePerPieceXno: DEDICATED_NODE_CONFIG.pricePerPieceXno,
  pricePerPieceChk: Math.round(DEDICATED_NODE_CONFIG.pricePerPieceXno / CHK_CONFIG.xnoPerChk), // 1 CHK
  wireExtensionName: "nanflix_xno_wire",
  trackers: Object.freeze(ORDERED_TRACKERS),
  rtcConfig: Object.freeze({
    iceServers: Object.freeze([
      Object.freeze({ urls: "stun:stun.l.google.com:19302" }),
      Object.freeze({ urls: "stun:global.stun.twilio.com:3478" })
    ])
  })
});

/**
 * 6. BACKEND DE IDENTIDAD, PUNTERO DE CATÁLOGO Y GAMIFICACIÓN (APPS SCRIPT)
 */
export const SHEETS_API_CONFIG = Object.freeze({
  endpoint: "https://script.google.com/macros/s/AKfycbzZeAYB4wQLK4mdnd9wa3ZYVZGLPfVpUHMQgU6jftnsC-g1Pq0uyIomcF0aU833vrzzdw/exec",
  timeoutMs: 25000
});

/**
 * 7. ESTADO BASE DE IDENTIDAD (SIN CREDENCIALES SIMULADAS)
 * En producción arranca sin asignar; el usuario reclama una credencial real
 * del pool de Google Sheets (Modo Sencillo) o genera su bóveda Ed25519 (Modo Avanzado).
 */
export const CUSTODIAL_IDENTITY = Object.freeze({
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
export const DEVICE_PROFILES = Object.freeze({
  android: Object.freeze({ name: "ANDROID MÓVIL", targetReels: 2 }),
  tv:      Object.freeze({ name: "ANDROID TV",    targetReels: 4 }),
  pc:      Object.freeze({ name: "NAVEGADOR PC",  targetReels: 6 })
});

export const PLAYER_RANKS = Object.freeze([
  "NOVATO DE SALA",
  "OPERADOR DE CABINA",
  "DISTRIBUIDOR CLANDESTINO",
  "MAESTRO PROYECCIONISTA 35MM"
]);

/**
 * 9. CATÁLOGO DE PRODUCCIÓN (VACÍO POR DEFECTO)
 * Se hidrata dinámicamente descargando el JSON cifrado/firmado por `macondo-claves`
 * mediante el `magnetURI` publicado en Google Sheets (`getCatalogPointer`).
 */
export const CATALOG = Object.freeze([]);

if (ENV_CONFIG.mode === "production") {
  console.info(
    `[NANFLIX PROD] Configuración activa | Admin PGP: ${ADMIN_PGP_CONFIG.uid} (${ADMIN_PGP_CONFIG.shortId}) | Nodo dedicado: ${DEDICATED_NODE_CONFIG.enabled ? "ON" : "OFF"} | Tarifa base: ${P2P_CONFIG.pricePerPieceChk} ${CHK_CONFIG.code} (${P2P_CONFIG.pricePerPieceXno} ${NANO_CONFIG.currency}) | Trackers: ${P2P_CONFIG.trackers.length}`
  );
}