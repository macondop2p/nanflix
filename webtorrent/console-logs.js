/* ========================================================================
   NANFLIX // 35MM — TELEMETRÍA Y BITÁCORA DE CABINA P2P
   ubicacion: nanflix-pwa/webtorrent/console-logs.js
   ======================================================================== */

const MAX_LOG_ENTRIES = 150;
const logHistory = [];

function recordEntry(level, msg, meta) {
  const entry = {
    ts: Date.now(),
    level,
    message: String(msg || ""),
    meta: meta !== undefined ? meta : null
  };

  logHistory.push(entry);
  if (logHistory.length > MAX_LOG_ENTRIES) {
    logHistory.splice(0, logHistory.length - MAX_LOG_ENTRIES);
  }

  if (typeof document !== "undefined" && typeof CustomEvent === "function") {
    try {
      document.dispatchEvent(new CustomEvent("nanflix:p2p-log", { detail: entry }));
    } catch (_) {}
  }
}

export const NanFlixP2PLog = Object.freeze({
  info(msg, meta) {
    recordEntry("info", msg, meta);
    if (meta !== undefined) {
      console.info(`[NANFLIX P2P] ${msg}`, meta);
    } else {
      console.info(`[NANFLIX P2P] ${msg}`);
    }
  },
  warn(msg, meta) {
    recordEntry("warn", msg, meta);
    if (meta !== undefined) {
      console.warn(`[NANFLIX P2P] ${msg}`, meta);
    } else {
      console.warn(`[NANFLIX P2P] ${msg}`);
    }
  },
  error(msg, err) {
    recordEntry("error", msg, err);
    console.error(`[NANFLIX P2P] ${msg}`, err || "");
  },
  getHistory() {
    return logHistory.slice();
  },
  clear() {
    logHistory.length = 0;
  }
});

export const NanFlixDebug = NanFlixP2PLog;