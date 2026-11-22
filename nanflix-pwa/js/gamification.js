/* ========================================================================
   NANFLIX // 35MM — GAMIFICACIÓN: MÉRITOS DE SALA, P2P Y SINCRONIZACIÓN
   ubicacion: nanflix-pwa/js/gamification.js(NO BORRAR)
   ======================================================================== */

import { PLAYER_RANKS } from "./constants.js";
import {
  state,
  saveSessionToStorage,
  applyRemoteSessionPayload
} from "./state.js";
import { $, formatXno, copyToClipboard, isValidNanoAddress } from "./utils.js";
import { getDeviceProfile } from "./navigation.js";
import { getCatalogItems, getFilmById } from "./catalog.js";
import {
  updateBalancesUI,
  addLedgerEntry,
  renderLedger,
  toggleBooth,
  syncOnChainNanoBalance
} from "./taquilla.js";
import { apiClaimMilestone, apiSyncGamification } from "./sheets-api.js";

let eventsBound = false;
let claimInFlight = false;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getActiveCredentials() {
  return {
    userId: state.identity.userId,
    nanoAddress: state.identity.activeNanoAddress,
    pgpFingerprint: state.identity.activePgpFingerprint
  };
}

function ensureProvisionedOperator() {
  if (!state.identity?.provisioned || !isValidNanoAddress(state.identity.activeNanoAddress)) {
    alert("Activa primero tu identidad PGP y dirección Nano (XNO) en [07] PERFIL para acumular méritos.");
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------------
   1. SELECTOR DE BOBINAS MAGNÉTICAS REALES (VERIFICADAS POR PGP)
   ------------------------------------------------------------------------ */

export function initMagnetSelector() {
  const select = $("magnetFilmSelect");
  if (!select) return;

  const items = getCatalogItems();
  if (!items.length) {
    select.innerHTML = `<option value="">Sincronizando bobinas verificadas...</option>`;
    select.disabled = true;
    updateMagnetPreview();
    return;
  }

  select.disabled = false;
  select.innerHTML = items
    .map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)} (${escapeHtml(item.frame)})</option>`)
    .join("");

  updateMagnetPreview();
}

export function updateMagnetPreview() {
  const select = $("magnetFilmSelect");
  const preview = $("magnetLinkPreview");
  if (!select || !preview) return;

  const items = getCatalogItems();
  if (!items.length || !select.value) {
    preview.textContent = "Esperando catálogo firmado por macondo-claves...";
    return;
  }

  const film = getFilmById(select.value);
  if (!film?.magnetURI) {
    preview.textContent = "Bobina sin enlace magnético válido.";
    return;
  }

  preview.textContent = film.magnetURI;
}

/* ------------------------------------------------------------------------
   2. HITO 01: PROYECCIONISTA EN CABINA (ROLLOS ACTIVOS EN SEEDING)
   ------------------------------------------------------------------------ */

export async function changeBoothReels(delta) {
  if (!ensureProvisionedOperator()) return;

  const g = state.gamification;
  const { targetReels } = getDeviceProfile();
  const maxCatalogReels = Math.max(targetReels, getCatalogItems().length || 8);

  g.activeReels = Math.max(0, Math.min(maxCatalogReels, g.activeReels + delta));

  if (g.activeReels > 0 && !state.boothActive) {
    toggleBooth(true);
  } else if (g.activeReels === 0 && state.boothActive) {
    toggleBooth(false);
  }

  const reachedTargetNow = g.activeReels >= targetReels && !g.projectionistRewardClaimed;

  saveSessionToStorage();
  renderGamification();

  if (!state.identity.provisionedInSheets) {
    if (reachedTargetNow) {
      alert("Vincula tu identidad con Taquilla (Google Sheets) en [07] PERFIL para reclamar el bono on-chain de Proyeccionista.");
    }
    return;
  }

  const creds = getActiveCredentials();
  const res = reachedTargetNow
    ? await apiClaimMilestone(creds, "PROJECTIONIST", {
        targetReels,
        activeReels: g.activeReels
      })
    : await apiSyncGamification(creds, state.balance, g);

  if (res.ok) {
    applyRemoteSessionPayload(res);
    updateBalancesUI();
    renderLedger();
    renderGamification();
  } else if (reachedTargetNow) {
    console.warn("[NANFLIX GAMIFICATION] No se pudo reclamar hito PROJECTIONIST en Sheets:", res);
  }
}

/* ------------------------------------------------------------------------
   3. HITO 02: RECOLECCIÓN EN GRIFO NANO (VERIFICACIÓN ON-CHAIN + SHEETS)
   ------------------------------------------------------------------------ */

export async function claimFaucetReward() {
  if (claimInFlight || !ensureProvisionedOperator()) return;

  const btn = $("claimFaucetBtn");
  const originalText = btn ? btn.textContent : "";
  claimInFlight = true;

  if (btn) {
    btn.disabled = true;
    btn.textContent = "⏳ VERIFICANDO EN RED NANO Y TAQUILLA...";
  }

  try {
    // 1. Consultar y embolsar cualquier depósito real recibido desde nanodrop.io
    await syncOnChainNanoBalance({ silent: true });

    // 2. Validar y acreditar el hito de primer uso del Faucet en Google Sheets
    if (!state.identity.provisionedInSheets) {
      alert("Saldo on-chain sincronizado. Para reclamar el bono extra de sala (+0.0500 Ӿ), activa tu credencial en Taquilla.");
      return;
    }

    const res = await apiClaimMilestone(getActiveCredentials(), "FAUCET");
    if (res.ok) {
      applyRemoteSessionPayload(res);
      updateBalancesUI();
      renderLedger();
      renderGamification();
      console.info("[NANFLIX GAMIFICATION] Hito FAUCET validado y acreditado por Taquilla.");
    } else {
      alert(res.error || "No se pudo validar el reclamo del Faucet en este momento.");
    }
  } finally {
    claimInFlight = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  }
}

/* ------------------------------------------------------------------------
   4. HITO 03: DISTRIBUIDOR CLANDESTINO (COMPARTIR MAGNET REAL)
   ------------------------------------------------------------------------ */

export async function shareMagnetLink() {
  if (claimInFlight || !ensureProvisionedOperator()) return;

  const magnetUrl = $("magnetLinkPreview")?.textContent?.trim() || "";
  if (!magnetUrl.startsWith("magnet:?xt=urn:btih:")) {
    alert("Selecciona primero una bobina verificada de la cartelera para compartir su enlace magnético.");
    return;
  }

  const shareText = `Únete a la sala de cine 35mm en Nanflix con esta bobina magnética: ${magnetUrl}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "Nanflix 35mm // Bobina Magnética", text: shareText });
    } catch (err) {
      // Si el usuario cancela explícitamente el diálogo nativo, no registrar invitación
      if (err?.name === "AbortError") return;
    }
  }

  await copyToClipboard(magnetUrl);

  if (!state.identity.provisionedInSheets) {
    addLedgerEntry("ENLACE MAGNÉTICO COPIADO PARA DISTRIBUCIÓN P2P", "MAGNET OK", "in");
    return;
  }

  claimInFlight = true;
  try {
    const res = await apiClaimMilestone(getActiveCredentials(), "DISTRIBUTOR", {
      magnetUri: magnetUrl
    });

    if (res.ok) {
      applyRemoteSessionPayload(res);
      updateBalancesUI();
      renderLedger();
      renderGamification();
      console.info("[NANFLIX GAMIFICATION] Hito DISTRIBUTOR confirmado en Taquilla.");
    } else {
      console.warn("[NANFLIX GAMIFICATION] Error validando DISTRIBUTOR en Sheets:", res);
    }
  } finally {
    claimInFlight = false;
  }
}

/* ------------------------------------------------------------------------
   5. RENDERIZADO DE PROGRESO Y RANGO DE PROYECCIONISTA
   ------------------------------------------------------------------------ */

function renderCelluloidBar(elementId, ratio) {
  const container = $(elementId);
  if (!container) return;
  const filledCells = Math.round(ratio * 12);
  container.innerHTML = Array.from({ length: 12 }, (_, i) =>
    `<div class="celluloid-cell ${i < filledCells ? "filled" : ""}"></div>`
  ).join("");
}

export function renderGamification() {
  const g = state.gamification;
  const profile = getDeviceProfile();
  const target = profile.targetReels;

  // Mantener sincronizado el selector de películas si el catálogo acaba de hidratarse
  const select = $("magnetFilmSelect");
  if (select && select.disabled && getCatalogItems().length > 0) {
    initMagnetSelector();
  }

  if ($("deviceCapacityBadge")) {
    $("deviceCapacityBadge").textContent =
      `DISPOSITIVO: ${profile.name} // CAPACIDAD CABINA: ${target} ROLLOS`;
  }

  document.querySelectorAll(".tier-box").forEach(box => {
    box.classList.toggle("active-device", Number(box.dataset.tier) === target);
  });

  // Hito 1: Proyeccionista
  const projRatio = Math.min(1, g.activeReels / target);
  const projDone = Boolean(g.projectionistRewardClaimed || g.activeReels >= target);
  if ($("activeReelsCount")) $("activeReelsCount").textContent = g.activeReels;
  if ($("targetReelsCount")) $("targetReelsCount").textContent = target;
  if ($("projPercentText")) $("projPercentText").textContent = `${Math.round(projRatio * 100)}%`;
  if ($("projStatusTag")) $("projStatusTag").textContent = projDone ? "COMPLETADO ★" : "EN CURSO";
  $("milestoneProjectionist")?.classList.toggle("completed", projDone);
  renderCelluloidBar("projProgressBar", projRatio);

  // Hito 2: Faucet Nano
  const faucetDone = g.faucetClaimedCount > 0;
  if ($("faucetStatusTag")) {
    $("faucetStatusTag").textContent = faucetDone
      ? `RECLAMADO (${g.faucetClaimedCount}x) ★`
      : (g.faucetVisited ? "GRIFO ABIERTO" : "DISPONIBLE");
  }
  $("milestoneFaucet")?.classList.toggle("completed", faucetDone);

  // Hito 3: Distribuidor
  const distTarget = 3;
  const distRatio = Math.min(1, g.friendsInvited / distTarget);
  const distDone = g.friendsInvited >= distTarget;
  if ($("friendsInvitedCount")) $("friendsInvitedCount").textContent = g.friendsInvited;
  if ($("distStatusTag")) {
    $("distStatusTag").textContent = distDone
      ? "COMPLETADO ★"
      : `${g.friendsInvited} / ${distTarget} AMIGOS`;
  }
  if ($("distBonusText")) $("distBonusText").textContent = `BONO: ${formatXno(g.friendsInvited * 0.025)}`;
  $("milestoneDistributor")?.classList.toggle("completed", distDone);
  renderCelluloidBar("distProgressBar", distRatio);

  // Rango Global
  const completedCount = [projDone, faucetDone, distDone].filter(Boolean).length;
  g.rank = PLAYER_RANKS[completedCount] || PLAYER_RANKS[0];

  if ($("playerRankTitle")) $("playerRankTitle").textContent = g.rank;
  if ($("sidebarRankBadge")) $("sidebarRankBadge").textContent = `NV.${completedCount + 1}`;
  if ($("milestonesCompletedCount")) {
    $("milestonesCompletedCount").textContent = `${completedCount} / 3 HITOS COMPLETADOS`;
  }
  if ($("gamificationRewardsTotal")) {
    $("gamificationRewardsTotal").textContent = formatXno(g.rewardsEarned);
  }
}

export function bindGamificationEvents() {
  if (eventsBound) return;
  eventsBound = true;

  $("magnetFilmSelect")?.addEventListener("change", updateMagnetPreview);

  $("copyFaucetNanoBtn")?.addEventListener("click", () => {
    if (!ensureProvisionedOperator()) return;
    copyToClipboard(state.identity.activeNanoAddress);
    alert("Dirección Nano activa copiada al portapapeles.");
  });

  $("faucetExternalLink")?.addEventListener("click", () => {
    state.gamification.faucetVisited = true;
    saveSessionToStorage();
    if ($("faucetStatusTag")) $("faucetStatusTag").textContent = "GRIFO ABIERTO";
  });

  $("claimFaucetBtn")?.addEventListener("click", claimFaucetReward);
  $("shareMagnetBtn")?.addEventListener("click", shareMagnetLink);
}