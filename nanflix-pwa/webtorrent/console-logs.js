/* ========================================================================
   NANFLIX // 35MM — TELEMETRÍA Y BITÁCORA DE CABINA P2P
   ======================================================================== */

export const NanFlixP2PLog = Object.freeze({
  info(msg, meta) {
    if (meta !== undefined) {
      console.info(`[NANFLIX P2P] ${msg}`, meta);
    } else {
      console.info(`[NANFLIX P2P] ${msg}`);
    }
  },
  warn(msg, meta) {
    if (meta !== undefined) {
      console.warn(`[NANFLIX P2P] ${msg}`, meta);
    } else {
      console.warn(`[NANFLIX P2P] ${msg}`);
    }
  },
  error(msg, err) {
    console.error(`[NANFLIX P2P] ${msg}`, err || "");
  }
});