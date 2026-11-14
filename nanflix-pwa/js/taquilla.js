/* ========================================================================
   NANFLIX // 35MM — TAQUILLA NANO (XNO), LIBRO MAYOR Y CABINA
   ======================================================================== */

import { state, saveSessionToStorage } from "./state.js";
import { $, formatXno } from "./utils.js";
import { apiSyncGamification } from "./sheets-api.js";

let boothTickerId = null;
let boothTicksSinceSync = 0;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function roundXno(value) {
  return Number(Number(value || 0).toFixed(6));
}

function syncBalanceWithSheets() {
  if (!state.identity?.provisionedInSheets) return;

  const credentials = {
    userId: state.identity.userId,
    nanoAddress: state.identity.activeNanoAddress,
    pgpFingerprint: state.identity.activePgpFingerprint
  };

  console.debug(`[NANFLIX TAQUILLA] Sincronizando saldo (${formatXno(state.balance)}) con Google Sheets...`);

  // Sincronización en segundo plano sin bloquear la UI local-first
  apiSyncGamification(credentials, roundXno(state.balance), state.gamification).catch(err => {
    console.warn("[NANFLIX TAQUILLA] Sincronización remota diferida:", err);
  });
}

export function updateBalancesUI() {
  const formatted = formatXno(state.balance);
  const headerEl = $("headerBalance");
  const modalEl = $("modalBalance");
  const boothEarnedEl = $("boothEarnedText");
  const cabinaEarnedEl = $("cabinaEarnedLarge");

  if (headerEl) headerEl.textContent = formatted;
  if (modalEl) modalEl.textContent = formatted;
  if (boothEarnedEl) boothEarnedEl.textContent = formatXno(state.boothEarned);
  if (cabinaEarnedEl) cabinaEarnedEl.textContent = formatXno(state.boothEarned);
}

export function addLedgerEntry(label, amount, type = "in") {
  const entry = {
    label: String(label || "MOVIMIENTO DE TAQUILLA"),
    amount: String(amount || "0.0000 Ӿ"),
    type: type === "out" ? "out" : "in",
    date: new Date().toISOString()
  };

  state.ledger.unshift(entry);
  console.debug(`[NANFLIX LEDGER] Talón registrado (${entry.type.toUpperCase()}): ${entry.label} [${entry.amount}]`);

  if (state.ledger.length > 50) {
    state.ledger.length = 50;
  }

  saveSessionToStorage();
  renderLedger();

  if (type === "out") {
    syncBalanceWithSheets();
  }
}

export function renderLedger() {
  const list = $("ledgerList");
  if (!list) return;

  if (!state.ledger.length) {
    list.innerHTML = `
      <div class="xno-ticket ticket-full">
        <div class="xno-ticket__body ticket-body-full">
          <span class="ticket-kicker">SIN TALONES CORTADOS EN ESTA SESIÓN</span>
        </div>
        <div class="xno-ticket__stub"><span>XNO</span></div>
      </div>
    `;
    return;
  }

  list.innerHTML = state.ledger.map(entry => {
    const isIncoming = entry.type === "in";
    return `
      <div class="xno-ticket ticket-full ${isIncoming ? "xno-ticket--gold" : ""}">
        <div class="xno-ticket__body ticket-body-full" style="flex-direction:row; justify-content:space-between; align-items:center;">
          <span class="ticket-kicker">${escapeHtml(entry.label)}</span>
          <strong>${escapeHtml(entry.amount)}</strong>
        </div>
        <div class="xno-ticket__stub"><span>XNO</span></div>
      </div>
    `;
  }).join("");
}

export function addFunds(amount) {
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    console.warn("[NANFLIX TAQUILLA] Monto de recarga inválido ignorado:", amount);
    return;
  }

  state.balance = roundXno(state.balance + parsedAmount);
  console.info(
    `[NANFLIX XNO] Talonario adquirido: +${formatXno(parsedAmount)} | Nuevo saldo: ${formatXno(state.balance)}.`
  );

  updateBalancesUI();
  addLedgerEntry("COMPRA DE TALONARIO EN TAQUILLA", `+${formatXno(parsedAmount)}`, "in");
  syncBalanceWithSheets();
}

export function openTaquilla() {
  renderLedger();
  updateBalancesUI();

  const modal = $("taquillaModal");
  if (!modal) {
    console.warn("[NANFLIX TAQUILLA] Modal #taquillaModal no encontrado en el DOM.");
    return;
  }

  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  $("closeTaquillaBtn")?.focus();
  console.debug(`[NANFLIX TAQUILLA] Ventanilla abierta (Saldo: ${formatXno(state.balance)} | Movimientos: ${state.ledger.length}).`);
}

export function closeTaquilla() {
  const modal = $("taquillaModal");
  if (!modal) return;

  if (modal.classList.contains("open")) {
    console.debug("[NANFLIX TAQUILLA] Ventanilla cerrada.");
  }
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

export function toggleBooth(forceState) {
  state.boothActive = typeof forceState === "boolean" ? forceState : !state.boothActive;

  const badgeEl = $("sidebarBoothBadge");
  const statusEl = $("boothStateText");

  if (badgeEl) badgeEl.textContent = state.boothActive ? "ON" : "OFF";
  if (statusEl) statusEl.textContent = state.boothActive ? "PROYECTANDO" : "EN ESPERA";

  console.info(
    `[NANFLIX BOOTH] Estado de cabina: ${state.boothActive ? "PROYECTANDO (ON)" : "EN ESPERA (OFF)"}.`
  );
}

export function initBoothTicker() {
  if (boothTickerId !== null) {
    clearInterval(boothTickerId);
  }

  console.debug("[NANFLIX BOOTH] Ticker de recompensas de cabina inicializado (ciclo 3s).");

  boothTickerId = setInterval(() => {
    if (!state.boothActive) return;

    const tip = 0.0005;
    state.boothEarned = roundXno(state.boothEarned + tip);
    state.balance = roundXno(state.balance + tip);
    updateBalancesUI();

    boothTicksSinceSync += 1;
    // Guarda en localStorage cada 15 s (5 ciclos) y sincroniza en Sheets cada 60 s (20 ciclos)
    if (boothTicksSinceSync % 5 === 0) {
      console.debug(
        `[NANFLIX BOOTH] Acumulado en cabina: ${formatXno(state.boothEarned)} (guardado local).`
      );
      saveSessionToStorage();
    }
    if (boothTicksSinceSync >= 20) {
      boothTicksSinceSync = 0;
      console.info(
        `[NANFLIX BOOTH] Checkpoint de 60s alcanzado (${formatXno(state.boothEarned)} ganados); sincronizando...`
      );
      syncBalanceWithSheets();
    }
  }, 3000);
}

export function bindTaquillaEvents() {
  $("openTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("heroTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("mobileTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("closeTaquillaBtn")?.addEventListener("click", closeTaquilla);
  $("sidebarToggleBoothBtn")?.addEventListener("click", () => toggleBooth());
  $("mainToggleBoothBtn")?.addEventListener("click", () => toggleBooth());

  // Cierre al hacer clic fuera del cuadro del modal
  $("taquillaModal")?.addEventListener("click", e => {
    if (e.target === e.currentTarget) {
      closeTaquilla();
    }
  });

  document.addEventListener("click", e => {
    if (e.target.closest("[data-open-taquilla]")) {
      openTaquilla();
      return;
    }

    const fundsTrigger = e.target.closest("[data-add-funds]");
    if (fundsTrigger) {
      addFunds(Number(fundsTrigger.dataset.addFunds));
    }
  });

  console.debug("[NANFLIX TAQUILLA] Controladores de taquilla y cabina enlazados.");
}