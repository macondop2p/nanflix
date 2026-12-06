/* ========================================================================
   NANFLIX // 35MM — CONSOLA DE DIAGNÓSTICO EN CABINA (IN-APP CONSOLE)
   ubicacion: nanflix-pwa/js/console.js
   ======================================================================== */

const MAX_LOGS = 200;
const logBuffer = [];
let isInitialized = false;
let isCapturing = false;
let activeFilter = "ALL";
let errorCount = 0;

const SENSITIVE_KEY_REGEX = /(seed|private|secret|mnemonic|pass|pin|key|auth|token)/i;
const HEX_SEED_64_REGEX = /\b[0-9a-f]{64}\b/gi;
const PGP_PRIV_BLOCK_REGEX = /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?-----END PGP PRIVATE KEY BLOCK-----/g;

const LEVEL_COLORS = {
  INFO: "#EAE6DF",
  LOG: "#A69F95",
  DEBUG: "#7A746B",
  WARN: "#FF5500",
  ERROR: "#D92525"
};

function sanitizeSecretText(text) {
  return String(text || "")
    .replace(PGP_PRIV_BLOCK_REGEX, "[REDACTED_PGP_PRIVATE_KEY]")
    .replace(HEX_SEED_64_REGEX, (match) => `${match.slice(0, 6)}…[REDACTED_64HEX]`);
}

function sanitizeStorageSnapshot() {
  const safeDump = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key) continue;
    const rawVal = localStorage.getItem(key) || "";
    if (SENSITIVE_KEY_REGEX.test(key)) {
      safeDump[key] = "[REDACTED_SECRET]";
      continue;
    }
    try {
      const parsed = JSON.parse(rawVal);
      safeDump[key] = JSON.parse(
        JSON.stringify(parsed, (k, v) => {
          if (SENSITIVE_KEY_REGEX.test(k)) return "[REDACTED_SECRET]";
          if (typeof v === "string") return sanitizeSecretText(v);
          return v;
        })
      );
    } catch {
      safeDump[key] = sanitizeSecretText(rawVal);
    }
  }
  return safeDump;
}

function formatArg(arg) {
  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack}` : ""}`;
  }
  if (typeof arg === "object" && arg !== null) {
    try {
      const seen = new WeakSet();
      return JSON.stringify(arg, (key, value) => {
        if (SENSITIVE_KEY_REGEX.test(key)) return "[REDACTED_SECRET]";
        if (typeof value === "object" && value !== null) {
          if (seen.has(value)) return "[Objeto circular]";
          seen.add(value);
        }
        return value;
      });
    } catch {
      return "[Objeto no serializable]";
    }
  }
  return String(arg);
}

function getTimestamp() {
  const now = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
}

function injectStyles() {
  if (document.getElementById("nanflix-console-styles")) return;

  const style = document.createElement("style");
  style.id = "nanflix-console-styles";
  style.textContent = `
    #nfxConsoleToggle {
      position: fixed;
      bottom: 52px;
      right: 14px;
      z-index: 9998;
      background: #0D0D0D;
      color: #EAE6DF;
      border: 2px solid #FF5500;
      box-shadow: 3px 3px 0px #D92525;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 6px 10px;
      cursor: pointer;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    #nfxConsoleToggle:hover {
      background: #FF5500;
      color: #0D0D0D;
    }
    #nfxConsolePanel {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      height: 42vh;
      min-height: 220px;
      max-height: 520px;
      z-index: 9999;
      background: #0D0D0D;
      color: #EAE6DF;
      border-top: 2px solid #FF5500;
      display: none;
      flex-direction: column;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.78rem;
    }
    #nfxConsolePanel.open {
      display: flex;
    }
    .nfx-console-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 12px;
      background: #131313;
      border-bottom: 1px solid rgba(234, 230, 223, 0.22);
      gap: 8px;
      flex-wrap: wrap;
    }
    .nfx-console-title {
      font-weight: 700;
      color: #FF5500;
      letter-spacing: 0.08em;
    }
    .nfx-console-controls {
      display: flex;
      gap: 6px;
      align-items: center;
      flex-wrap: wrap;
    }
    .nfx-cbtn {
      background: #181818;
      color: #EAE6DF;
      border: 1px solid rgba(234, 230, 223, 0.3);
      font-family: inherit;
      font-size: 0.7rem;
      padding: 3px 8px;
      cursor: pointer;
      text-transform: uppercase;
    }
    .nfx-cbtn.active, .nfx-cbtn:hover {
      background: #FF5500;
      color: #0D0D0D;
      border-color: #FF5500;
      font-weight: 700;
    }
    .nfx-cbtn--danger:hover {
      background: #D92525;
      color: #EAE6DF;
      border-color: #D92525;
    }
    #nfxConsoleOutput {
      flex: 1;
      overflow-y: auto;
      padding: 8px 12px;
      line-height: 1.45;
      user-select: text;
    }
    .nfx-log-row {
      border-bottom: 1px solid rgba(234, 230, 223, 0.07);
      padding: 3px 0;
      word-break: break-word;
      white-space: pre-wrap;
    }
    .nfx-log-time {
      color: #7A746B;
      margin-right: 6px;
    }
    .nfx-log-badge {
      font-weight: 700;
      margin-right: 6px;
    }
    .nfx-console-input-bar {
      display: flex;
      border-top: 1px solid rgba(234, 230, 223, 0.22);
      background: #131313;
    }
    .nfx-console-prompt {
      padding: 6px 8px;
      color: #FF5500;
      font-weight: 700;
    }
    #nfxConsoleCmd {
      flex: 1;
      background: transparent;
      border: none;
      color: #EAE6DF;
      font-family: inherit;
      font-size: 0.78rem;
      padding: 6px 4px;
      outline: none;
    }
  `;
  document.head.appendChild(style);
}

function createLogRowElement(entry) {
  const row = document.createElement("div");
  row.className = "nfx-log-row";
  row.style.color = LEVEL_COLORS[entry.level] || "#EAE6DF";

  const timeSpan = document.createElement("span");
  timeSpan.className = "nfx-log-time";
  timeSpan.textContent = entry.time;

  const badgeSpan = document.createElement("span");
  badgeSpan.className = "nfx-log-badge";
  badgeSpan.textContent = `[${entry.level}]`;

  const msgSpan = document.createElement("span");
  msgSpan.textContent = entry.message;

  row.append(timeSpan, badgeSpan, msgSpan);
  return row;
}

function buildConsoleDOM() {
  if (document.getElementById("nfxConsolePanel")) return;

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "nfxConsoleToggle";
  toggleBtn.type = "button";
  toggleBtn.title = "Abrir/Cerrar Consola de Cabina (Alt + C)";
  toggleBtn.textContent = "[LOG 0]";

  const panel = document.createElement("aside");
  panel.id = "nfxConsolePanel";
  panel.setAttribute("aria-label", "Consola de Diagnóstico Nanflix");
  panel.innerHTML = `
    <div class="nfx-console-header">
      <span class="nfx-console-title">CABINA // CONSOLA 35MM</span>
      <div class="nfx-console-controls">
        <button type="button" class="nfx-cbtn active" data-filter="ALL">TODOS</button>
        <button type="button" class="nfx-cbtn" data-filter="INFO">INFO</button>
        <button type="button" class="nfx-cbtn" data-filter="WARN">WARN</button>
        <button type="button" class="nfx-cbtn" data-filter="ERROR">ERR</button>
        <button type="button" class="nfx-cbtn" id="nfxConsoleCopy">COPIAR</button>
        <button type="button" class="nfx-cbtn nfx-cbtn--danger" id="nfxConsoleClear">LIMPIAR</button>
        <button type="button" class="nfx-cbtn" id="nfxConsoleClose">X</button>
      </div>
    </div>
    <div id="nfxConsoleOutput"></div>
    <form class="nfx-console-input-bar" id="nfxConsoleForm">
      <span class="nfx-console-prompt">&gt;</span>
      <input
        type="text"
        id="nfxConsoleCmd"
        placeholder="Comando: status | p2p | nano | storage | sw | help"
        autocomplete="off"
      />
    </form>
  `;

  document.body.appendChild(toggleBtn);
  document.body.appendChild(panel);

  const togglePanel = (force) => {
    const willOpen = typeof force === "boolean" ? force : !panel.classList.contains("open");
    panel.classList.toggle("open", willOpen);
    if (willOpen) {
      renderLogs();
      panel.querySelector("#nfxConsoleCmd")?.focus();
    }
  };

  toggleBtn.addEventListener("click", () => togglePanel());
  panel.querySelector("#nfxConsoleClose").addEventListener("click", () => togglePanel(false));

  panel.querySelector("#nfxConsoleClear").addEventListener("click", () => {
    logBuffer.length = 0;
    errorCount = 0;
    updateToggleBadge();
    renderLogs();
  });

  panel.querySelector("#nfxConsoleCopy").addEventListener("click", async () => {
    const visible =
      activeFilter === "ALL"
        ? logBuffer
        : logBuffer.filter((item) => item.level === activeFilter);
    const dump = visible.map((l) => `[${l.time}] [${l.level}] ${l.message}`).join("\n");
    try {
      await navigator.clipboard.writeText(dump);
      console.info(`[NANFLIX CONSOLE] ${visible.length} línea(s) copiadas al portapapeles.`);
    } catch {
      console.warn("[NANFLIX CONSOLE] No se pudo acceder al portapapeles.");
    }
  });

  panel.querySelectorAll("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter;
      panel.querySelectorAll("[data-filter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderLogs();
    });
  });

  panel.querySelector("#nfxConsoleForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = panel.querySelector("#nfxConsoleCmd");
    const cmd = input.value.trim();
    if (!cmd) return;
    input.value = "";
    runQuickCommand(cmd);
  });

  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      togglePanel();
    }
  });
}

function updateToggleBadge() {
  const btn = document.getElementById("nfxConsoleToggle");
  if (!btn) return;
  btn.textContent =
    errorCount > 0 ? `[LOG ${logBuffer.length} | ERR:${errorCount}]` : `[LOG ${logBuffer.length}]`;
  btn.style.borderColor = errorCount > 0 ? "#D92525" : "#FF5500";
}

function renderLogs() {
  const output = document.getElementById("nfxConsoleOutput");
  if (!output) return;

  const filtered =
    activeFilter === "ALL"
      ? logBuffer
      : logBuffer.filter((item) => item.level === activeFilter);

  const fragment = document.createDocumentFragment();
  for (const entry of filtered) {
    fragment.appendChild(createLogRowElement(entry));
  }

  output.replaceChildren(fragment);
  output.scrollTop = output.scrollHeight;
}

function appendLogEntryToDOM(entry, shifted) {
  const output = document.getElementById("nfxConsoleOutput");
  if (!output) return;

  if (shifted && output.firstChild) {
    output.removeChild(output.firstChild);
  }

  if (activeFilter !== "ALL" && entry.level !== activeFilter) return;

  const isNearBottom =
    output.scrollHeight - output.scrollTop - output.clientHeight < 48;

  output.appendChild(createLogRowElement(entry));

  if (isNearBottom) {
    output.scrollTop = output.scrollHeight;
  }
}

function pushEntry(level, args) {
  if (isCapturing) return;
  isCapturing = true;

  try {
    const message = args.map(formatArg).join(" ");
    const entry = {
      time: getTimestamp(),
      level,
      message
    };

    logBuffer.push(entry);

    let shifted = false;
    if (logBuffer.length > MAX_LOGS) {
      logBuffer.shift();
      shifted = true;
    }

    if (level === "ERROR") {
      errorCount += 1;
    }

    updateToggleBadge();

    const panel = document.getElementById("nfxConsolePanel");
    if (panel?.classList.contains("open")) {
      appendLogEntryToDOM(entry, shifted);
    }
  } finally {
    isCapturing = false;
  }
}

function runQuickCommand(rawCmd) {
  console.log(`> ${rawCmd}`);
  const normalized = rawCmd.trim().toLowerCase();

  switch (normalized) {
    case "help":
      console.info(
        "[COMANDOS] status | p2p | nano | storage | clear-storage --confirm | sw"
      );
      break;
    case "status":
      console.info("[DIAGNÓSTICO]", {
        url: window.location.href,
        online: navigator.onLine,
        swControlled: Boolean(navigator.serviceWorker?.controller),
        viewport: `${window.innerWidth}x${window.innerHeight}`
      });
      break;
    case "p2p": {
      const telemetry = window.NanflixP2P?.getGlobalSwarmTelemetry?.() || null;
      const client = window.nanflixTorrentClient || window.wtClient;
      const torrents = Array.isArray(client?.torrents)
        ? client.torrents.map((t) => ({
            infoHash: String(t.infoHash || "").slice(0, 12),
            peers: t.numPeers || 0,
            progress: `${((t.progress || 0) * 100).toFixed(1)}%`,
            paused: Boolean(t.paused)
          }))
        : [];
      console.info("[SWARM P2P]", { telemetry, torrents });
      break;
    }
    case "nano": {
      const appState = window.appState || {};
      const id = appState.identity || {};
      console.info("[IDENTIDAD NANO / PTQVI]", {
        provisioned: Boolean(id.provisioned),
        mode: id.mode || "SIMPLE",
        trustState: id.trustState || "TRUST_ALLY",
        address: id.activeNanoAddress || localStorage.getItem("nanflix_nano_address") || "(sin activar)",
        pgpFingerprint: id.activePgpFingerprint || localStorage.getItem("nanflix_pgp_fingerprint") || "(sin PGP)",
        balanceXno: appState.balance ?? 0
      });
      break;
    }
    case "storage":
      console.info("[LOCALSTORAGE SANITIZADO]", sanitizeStorageSnapshot());
      break;
    case "clear-storage":
      console.warn(
        "[LOCALSTORAGE] Operación protegida. Ejecuta 'clear-storage --confirm' para borrar la sesión local."
      );
      break;
    case "clear-storage --confirm":
      localStorage.clear();
      console.warn("[LOCALSTORAGE] Sesión local eliminada. Recarga la página para reiniciar.");
      break;
    case "sw":
      if (!navigator.serviceWorker) {
        console.warn("[SERVICE WORKERS] API no disponible en este contexto.");
        break;
      }
      navigator.serviceWorker.getRegistrations().then((regs) => {
        console.info(
          "[SERVICE WORKERS]",
          regs.map((r) => ({ scope: r.scope, active: Boolean(r.active) }))
        );
      });
      break;
    default:
      console.warn(`Comando desconocido: "${rawCmd}". Escribe "help" para ver opciones.`);
  }
}

/**
 * Inicializa la captura de consola y monta la interfaz en el DOM
 */
export function initConsole() {
  if (isInitialized) return;
  isInitialized = true;

  const methods = ["log", "info", "warn", "error", "debug"];
  methods.forEach((method) => {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      pushEntry(method.toUpperCase(), args);
    };
  });

  window.addEventListener(
    "error",
    (event) => {
      if (event.target && event.target !== window) {
        const src = event.target.src || event.target.href || event.target.tagName;
        pushEntry("ERROR", [`[RESOURCE ERROR] Fallo al cargar recurso: ${src}`]);
        return;
      }
      pushEntry("ERROR", [
        `[UNCAUGHT] ${event.message} (${event.filename || "inline"}:${event.lineno || 0})`
      ]);
    },
    true
  );

  window.addEventListener("unhandledrejection", (event) => {
    pushEntry("ERROR", ["[PROMISE REJECTED]", event.reason]);
  });

  const mount = () => {
    injectStyles();
    buildConsoleDOM();
    updateToggleBadge();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }

  console.info("[NANFLIX CONSOLE] Consola de diagnóstico inicializada (Atajo: Alt + C).");
}