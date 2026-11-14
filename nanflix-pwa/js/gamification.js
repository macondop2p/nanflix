/* ========================================================================
   NANFLIX // 35MM — GAMIFICACIÓN: MÉRITOS DE SALA Y SINCRONIZACIÓN SHEETS
   ======================================================================== */

import { CATALOG, PLAYER_RANKS } from "./constants.js";
import {
  state,
  saveSessionToStorage,
  applyRemoteSessionPayload
} from "./state.js";
import { $, formatXno, copyToClipboard } from "./utils.js";
import { getDeviceProfile } from "./navigation.js";
import {
  updateBalancesUI,
  addLedgerEntry,
  renderLedger,
  toggleBooth
} from "./taquilla.js";
import { apiClaimMilestone, apiSyncGamification } from "./sheets-api.js";

function getActiveCredentials() {
  return {
    userId: state.identity.userId,
    nanoAddress: state.identity.activeNanoAddress,
    pgpFingerprint: state.identity.activePgpFingerprint
  };
}

export function initMagnetSelector() {
  const select = $("magnetFilmSelect");
  if (!select) {
    console.warn("[NANFLIX GAMIFICATION] Selector #magnetFilmSelect no encontrado en el DOM.");
    return;
  }

  select.innerHTML = CATALOG.map(item =>
    `<option value="${item.id}">${item.title} (${item.frame})</option>`
  ).join("");
  console.debug(`[NANFLIX GAMIFICATION] Selector magnético inicializado con ${CATALOG.length} bobinas.`);
  updateMagnetPreview();
}

export function updateMagnetPreview() {
  const select = $("magnetFilmSelect");
  const preview = $("magnetLinkPreview");
  if (!select || !preview) return;

  const film = CATALOG.find(f => f.id === Number(select.value)) || CATALOG[0];
  const slug = film.title.replace(/\s+/g, "_").toUpperCase();
  const hash = `35mm00${film.id}nanflix98a7c6b5e4d3f2a1`;
  preview.textContent = `magnet:?xt=urn:btih:${hash}&dn=${slug}&tr=wss%3A%2F%2Fcabina.nanflix.35mm`;
  console.debug(`[NANFLIX P2P] Vista previa magnet actualizada para "${film.title}" (${film.frame}).`);
}

export async function changeBoothReels(delta) {
  const g = state.gamification;
  const { targetReels } = getDeviceProfile();
  const prevReels = g.activeReels;
  g.activeReels = Math.max(0, Math.min(8, g.activeReels + delta));

  console.info(`[NANFLIX GAMIFICATION] Rollos en cabina: ${prevReels} → ${g.activeReels} (meta: ${targetReels}).`);

  if (g.activeReels > 0 && !state.boothActive) {
    console.debug("[NANFLIX GAMIFICATION] Activando cabina automáticamente al cargar rollos.");
    toggleBooth(true);
  }

  let unlockedNow = false;
  if (g.activeReels >= targetReels && !g.projectionistRewardClaimed) {
    g.projectionistRewardClaimed = true;
    unlockedNow = true;
    const bonus = 0.0400;
    g.rewardsEarned += bonus;
    state.balance += bonus;
    updateBalancesUI();
    addLedgerEntry(`MÉRITO PROYECCIONISTA (${targetReels} ROLLOS EN CABINA)`, `+${formatXno(bonus)}`, "in");
    console.info(`[NANFLIX GAMIFICATION] ★ Hito PROYECCIONISTA desbloqueado (+${formatXno(bonus)}).`);
  }

  saveSessionToStorage();
  renderGamification();

  // Sincronizar hito o conteo de rollos con Google Sheets
  if (state.identity.provisionedInSheets) {
    const creds = getActiveCredentials();
    console.debug(
      unlockedNow
        ? "[NANFLIX SYNC] Reclamando hito PROJECTIONIST en Sheets..."
        : "[NANFLIX SYNC] Sincronizando progreso de gamificación en Sheets..."
    );

    const res = unlockedNow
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
      console.info("[NANFLIX SYNC] Estado de cabina sincronizado con Google Sheets.");
    } else {
      console.warn("[NANFLIX SYNC] No se pudo sincronizar el cambio de rollos en Sheets:", res);
    }
  }
}

export async function claimFaucetReward() {
  const g = state.gamification;
  const reward = 0.0500;
  g.faucetClaimedCount += 1;
  g.rewardsEarned += reward;
  state.balance += reward;

  console.info(`[NANFLIX GAMIFICATION] ★ Recompensa Faucet reclamada (#${g.faucetClaimedCount}): +${formatXno(reward)}.`);

  updateBalancesUI();
  addLedgerEntry(`RECOLECCIÓN FAUCET NANO (#${g.faucetClaimedCount})`, `+${formatXno(reward)}`, "in");
  saveSessionToStorage();
  renderGamification();

  if (state.identity.provisionedInSheets) {
    console.debug("[NANFLIX SYNC] Registrando hito FAUCET en Google Sheets...");
    const res = await apiClaimMilestone(getActiveCredentials(), "FAUCET");
    if (res.ok) {
      applyRemoteSessionPayload(res);
      updateBalancesUI();
      renderLedger();
      renderGamification();
      console.info("[NANFLIX SYNC] Hito FAUCET confirmado en Sheets.");
    } else {
      console.warn("[NANFLIX SYNC] Error al registrar hito FAUCET en Sheets:", res);
    }
  }
}

export async function shareMagnetLink() {
  const magnetUrl = $("magnetLinkPreview")?.textContent || "";
  const shareText = `Únete a la sala de cine 35mm en Nanflix con esta bobina magnética: ${magnetUrl}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "Nanflix 35mm // Bobina Magnética", text: shareText });
      console.debug("[NANFLIX P2P] Enlace magnético compartido mediante Web Share API.");
    } catch (err) {
      console.debug("[NANFLIX P2P] Web Share cancelado o no completado:", err?.message || err);
    }
  }
  copyToClipboard(magnetUrl);

  const g = state.gamification;
  const referralBonus = 0.0250;
  g.friendsInvited += 1;
  g.rewardsEarned += referralBonus;
  state.balance += referralBonus;

  console.info(`[NANFLIX GAMIFICATION] ★ Enlace magnético compartido (#${g.friendsInvited}): +${formatXno(referralBonus)}.`);

  updateBalancesUI();
  addLedgerEntry(`DISTRIBUIDOR: ENLACE MAGNÉTICO COMPARTIDO (#${g.friendsInvited})`, `+${formatXno(referralBonus)}`, "in");
  saveSessionToStorage();
  renderGamification();

  if (state.identity.provisionedInSheets) {
    console.debug("[NANFLIX SYNC] Registrando hito DISTRIBUTOR en Google Sheets...");
    const res = await apiClaimMilestone(getActiveCredentials(), "DISTRIBUTOR");
    if (res.ok) {
      applyRemoteSessionPayload(res);
      updateBalancesUI();
      renderLedger();
      renderGamification();
      console.info("[NANFLIX SYNC] Hito DISTRIBUTOR confirmado en Sheets.");
    } else {
      console.warn("[NANFLIX SYNC] Error al registrar hito DISTRIBUTOR en Sheets:", res);
    }
  }
}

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

  if ($("deviceCapacityBadge")) {
    $("deviceCapacityBadge").textContent =
      `DISPOSITIVO: ${profile.name} // CAPACIDAD CABINA: ${target} ROLLOS`;
  }

  document.querySelectorAll(".tier-box").forEach(box => {
    box.classList.toggle("active-device", Number(box.dataset.tier) === target);
  });

  // Hito 1: Proyeccionista
  const projRatio = Math.min(1, g.activeReels / target);
  const projDone = g.activeReels >= target;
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
  const prevRank = g.rank;
  g.rank = PLAYER_RANKS[completedCount];

  if (prevRank && prevRank !== g.rank) {
    console.info(`[NANFLIX GAMIFICATION] Ascenso de rango: "${prevRank}" → "${g.rank}".`);
  }

  if ($("playerRankTitle")) $("playerRankTitle").textContent = g.rank;
  if ($("sidebarRankBadge")) $("sidebarRankBadge").textContent = `NV.${completedCount + 1}`;
  if ($("milestonesCompletedCount")) {
    $("milestonesCompletedCount").textContent = `${completedCount} / 3 HITOS COMPLETADOS`;
  }
  if ($("gamificationRewardsTotal")) {
    $("gamificationRewardsTotal").textContent = formatXno(g.rewardsEarned);
  }

  console.debug("[NANFLIX GAMIFICATION] Panel renderizado:", {
    rango: g.rank,
    hitos: `${completedCount}/3`,
    recompensas: formatXno(g.rewardsEarned)
  });
}

export function bindGamificationEvents() {
  $("magnetFilmSelect")?.addEventListener("change", updateMagnetPreview);

  $("copyFaucetNanoBtn")?.addEventListener("click", () => {
    copyToClipboard(state.identity.activeNanoAddress);
    console.info("[NANFLIX XNO] Dirección Nano copiada para Faucet:", state.identity.activeNanoAddress);
    alert("Dirección Nano activa copiada al portapapeles.");
  });

  $("faucetExternalLink")?.addEventListener("click", () => {
    state.gamification.faucetVisited = true;
    saveSessionToStorage();
    if ($("faucetStatusTag")) $("faucetStatusTag").textContent = "GRIFO ABIERTO";
    console.info("[NANFLIX GAMIFICATION] Enlace externo de Faucet Nano abierto.");
  });

  $("claimFaucetBtn")?.addEventListener("click", claimFaucetReward);
  $("shareMagnetBtn")?.addEventListener("click", shareMagnetLink);
  console.debug("[NANFLIX GAMIFICATION] Eventos de gamificación enlazados.");
}