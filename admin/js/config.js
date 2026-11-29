/* ========================================================================
   NANFLIX // 35MM — CONFIGURACIÓN DE CONSOLA ADMINISTRATIVA
   ======================================================================== */

export const ADMIN_CONFIG = Object.freeze({
  versionPrefix: "v1.0.",
  storageDraftKey: "nanflix_admin_catalog_draft_v1",

  // Llave maestra autorizada (Public Key Pinning)
  adminPgp: Object.freeze({
    uid: "macondo-claves",
    fingerprint: "43EDF890EE3FA07AA14A42033B17E4464CABCFB8",
    keyId: "3B17E4464CABCFB8",
    shortId: "0x4CABCFB8"
  }),

  // Nuevo enlace /exec de Google Apps Script
  sheetsApi: Object.freeze({
    endpoint:
      "https://script.google.com/macros/s/AKfycbyN3T480wTutlBjFoLZybGRp0Mxe6fK7pfsiNMFkZQwnN-YW4UUhHwKSrM4jB6dwkPoog/exec",
    timeoutMs: 15000
  }),

  // Trackers WebRTC compartidos con nanflix-pwa
  trackers: Object.freeze([
    "ws://127.0.0.1:8000",
    "wss://tracker.openwebtorrent.com",
    "wss://tracker.btorrent.xyz",
    "wss://tracker.webtorrent.dev",
    "wss://tracker.files.fm:7073/announce"
  ]),

  // Cuenta recolectora del teatro (10%)
  theaterWallet: "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4"
});

// Plantilla inicial de bobinas para el primer catalog.json.pgp
export const INITIAL_CATALOG_TEMPLATE = [
  {
    id: 0,
    frame: "ROLLO 01A // 35MM",
    type: "peliculas",
    genre: "NOIR",
    title: "LA ÚLTIMA BOBINA DE MEDIANOCHE",
    synopsis:
      "Un proyeccionista nocturno descubre un rollo sin etiquetar que transmite bloques en vivo desde un cine clausurado.",
    year: "1998",
    duration: "114 MIN",
    format: "35MM MONO",
    ratePerMin: 0.012,
    creatorWallet: "nano_1b5teny6iyuhtfu4tnbkaxxbhno3mmjydpkh4npqe79fo8xcfwbi8yd395a4",
    magnetURI: "magnet:?xt=urn:btih:35mm0001nanflix98a7c6b5e4d3f2a100000001&dn=LA_ULTIMA_BOBINA_35MM",
    audience: 1,
    projectionists: 1,
    clarity: "99%",
    featured: true,
    bg: "linear-gradient(135deg, #2b1111 0%, #0d0d0d 100%)"
  }
];
