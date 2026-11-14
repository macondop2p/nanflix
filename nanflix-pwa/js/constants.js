export const CUSTODIAL_IDENTITY = {
  alias: "ESPECTADOR_048@NANFLIX.35MM",
  pgpFingerprint: "9A3F 88C1 44E0 7B12",
  pgpShort: "0x9A3F",
  pgpPublicKey: "pgp_custodia_9A3F88C144E07B12D901F4A8C3E2B109",
  nanoAddress: "nano_35mm89a7f4c2e1b0d9a3c5e7f1b2d4a6c8e0f9a1cine89a"
};

export const SEED_WORDLIST = [
  "celuloide", "bobina", "proyector", "fotograma", "nitrato", "carrete",
  "obtulador", "linterna", "empalme", "butaca", "taquilla", "telon",
  "archivo", "sotano", "centella", "quimico", "revelado", "negativo",
  "cuadro", "sonido", "optico", "lampada", "lente", "cortina",
  "fanzine", "tinta", "sello", "nocturno", "sombra", "eclipse"
];

export const DEVICE_PROFILES = {
  android: { name: "ANDROID MÓVIL", targetReels: 2 },
  tv:      { name: "ANDROID TV",    targetReels: 4 },
  pc:      { name: "NAVEGADOR PC",  targetReels: 6 }
};

export const PLAYER_RANKS = [
  "NOVATO DE SALA",
  "OPERADOR DE CABINA",
  "DISTRIBUIDOR CLANDESTINO",
  "MAESTRO PROYECCIONISTA 35MM"
];

export const CATALOG = [
  {
    id: 0,
    frame: "ROLLO 01A // 35MM",
    type: "peliculas",
    genre: "NOIR",
    title: "LA ÚLTIMA BOBINA DE MEDIANOCHE",
    year: "1998",
    duration: "114 MIN",
    ratePerMin: 0.012,
    audience: 42,
    projectionists: 14,
    clarity: "99%",
    bg: "linear-gradient(135deg, #2b1111 0%, #0d0d0d 100%)"
  },
  {
    id: 1,
    frame: "ROLLO 02B // 35MM",
    type: "peliculas",
    genre: "SCI-FI",
    title: "FRECUENCIA FANTASMA EN EL PROYECTOR",
    year: "1984",
    duration: "98 MIN",
    ratePerMin: 0.010,
    audience: 31,
    projectionists: 9,
    clarity: "96%",
    bg: "linear-gradient(135deg, #2a180d 0%, #121212 100%)"
  },
  {
    id: 2,
    frame: "SERIE 03A // 6 ROLLOS",
    type: "series",
    genre: "NOIR",
    title: "CRÓNICAS DEL CUARTO OSCURO",
    year: "2025",
    duration: "6 CAPS",
    ratePerMin: 0.009,
    audience: 58,
    projectionists: 21,
    clarity: "100%",
    bg: "linear-gradient(135deg, #1f1c18 0%, #0d0d0d 100%)"
  },
  {
    id: 3,
    frame: "ARCHIVO 04C // 16MM",
    type: "peliculas",
    genre: "DOCUMENTAL",
    title: "LOS ÚLTIMOS OPERADORES DE CELULOIDE",
    year: "1979",
    duration: "82 MIN",
    ratePerMin: 0.008,
    audience: 19,
    projectionists: 7,
    clarity: "94%",
    bg: "linear-gradient(135deg, #241414 0%, #101010 100%)"
  },
  {
    id: 4,
    frame: "SERIE 05B // 4 ROLLOS",
    type: "series",
    genre: "SCI-FI",
    title: "SEÑAL PIRATA DESDE EL SÓTANO",
    year: "2026",
    duration: "4 CAPS",
    ratePerMin: 0.011,
    audience: 47,
    projectionists: 16,
    clarity: "98%",
    bg: "linear-gradient(135deg, #2c150c 0%, #0d0d0d 100%)"
  },
  {
    id: 5,
    frame: "ROLLO 06D // 35MM",
    type: "peliculas",
    genre: "DOCUMENTAL",
    title: "MANIFIESTO DEL CINE SIN DUEÑOS",
    year: "2024",
    duration: "76 MIN",
    ratePerMin: 0.006,
    audience: 64,
    projectionists: 28,
    clarity: "100%",
    bg: "linear-gradient(135deg, #1d1a16 0%, #0d0d0d 100%)"
  }
];

if (!CATALOG.length || !SEED_WORDLIST.length) {
  console.warn("[NANFLIX CONSTANTS] Advertencia: El catálogo o el diccionario semilla están vacíos.");
} else {
  console.info(
    `[NANFLIX CONSTANTS] Configuración cargada: ${CATALOG.length} títulos, ${SEED_WORDLIST.length} palabras semilla, ${PLAYER_RANKS.length} rangos.`
  );
  console.debug("[NANFLIX CONSTANTS] Identidad custodial por defecto:", CUSTODIAL_IDENTITY.alias, `(${CUSTODIAL_IDENTITY.pgpShort})`);
}