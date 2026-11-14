/* ============================================================================
   NANFLIX // 35MM — SUITE DE VERIFICACIÓN: HITO 03 (DISTRIBUIDOR CLANDESTINO)
   ============================================================================ */

import { CATALOG, PLAYER_RANKS } from "./js/constants.js";
import { state, saveSessionToStorage, applyRemoteSessionPayload } from "./js/state.js";
import { apiClaimMilestone, apiGetProfile } from "./js/sheets-api.js";
import { updateBalancesUI, renderLedger } from "./js/taquilla.js";
import { renderGamification } from "./js/gamification.js";

export async function runDistributorDiagnostics() {
  console.group("🧲 NANFLIX // DIAGNÓSTICO HITO 03: DISTRIBUIDOR (3 BOBINAS MAGNÉTICAS)");

  // 1. Verificar sesión activa vinculada a Google Sheets
  const { userId, activeAlias, activeNanoAddress, activePgpFingerprint, provisionedInSheets } = state.identity;

  if (!provisionedInSheets || !userId || !activeNanoAddress?.startsWith("nano_")) {
    console.error("❌ PASO 1 FALLIDO: No hay sesión activa vinculada a Google Sheets en localStorage.");
    console.warn("👉 Ejecuta primero 'test-sheets-simple-mode.js' o activa una identidad en la vista Perfil.");
    console.groupEnd();
    return;
  }

  const creds = {
    userId,
    nanoAddress: activeNanoAddress,
    pgpFingerprint: activePgpFingerprint
  };

  const initialBalance = Number(state.balance || 0);
  const initialInvites = Number(state.gamification.friendsInvited || 0);
  const neededShares = Math.max(1, 3 - initialInvites);

  console.log("✅ PASO 1 OK: Operador activo listo para distribución:", {
    userId,
    alias: activeAlias,
    saldoInicialXNO: initialBalance,
    invitacionesPrevias: initialInvites,
    compartidosPorEjecutar: neededShares,
    rangoActual: state.gamification.rank
  });

  // 2. Compartir las 3 bobinas magnéticas de cartelera (+0.0250 XNO c/u)
  for (let i = 0; i < neededShares; i++) {
    const film = CATALOG[i % CATALOG.length];
    const slug = film.title.replace(/\s+/g, "_").toUpperCase();
    const magnetUri = `magnet:?xt=urn:btih:35mm00${film.id}nanflix98a7c6b5e4d3f2a1&dn=${slug}`;

    console.log(`⏳ PASO 2.${i + 1}: Compartiendo bobina "${film.title}" (${film.frame})...`);
    const shareRes = await apiClaimMilestone(creds, "DISTRIBUTOR", {
      filmId: film.id,
      magnetUri
    });

    if (!shareRes?.ok) {
      console.error(`❌ PASO 2.${i + 1} FALLIDO: Error al registrar enlace magnético #${i + 1}.`, shareRes);
      console.groupEnd();
      return;
    }

    applyRemoteSessionPayload(shareRes);
    console.log(`✅ PASO 2.${i + 1} OK (+0.0250 Ӿ):`, {
      amigosInvitados: `${shareRes.gamification.friendsInvited} / 3`,
      saldoActualXNO: shareRes.balance,
      rangoActual: shareRes.gamification.rank
    });
  }

  // 3. Rehidratar desde Google Sheets y confirmar rango máximo
  const finalCheck = await apiGetProfile({ userId });
  if (!finalCheck?.ok) {
    console.error("❌ PASO 3 FALLIDO: No se pudo verificar el estado final en Google Sheets.", finalCheck);
    console.groupEnd();
    return;
  }

  applyRemoteSessionPayload(finalCheck);
  saveSessionToStorage();
  updateBalancesUI();
  renderLedger();
  renderGamification();

  const expectedRank = PLAYER_RANKS[3]; // "MAESTRO PROYECCIONISTA 35MM"
  const deltaXno = Number((finalCheck.balance - initialBalance).toFixed(4));
  const rankReached = finalCheck.gamification.rank === expectedRank;

  if (!rankReached) {
    console.warn(`⚠️ PASO 3 AVISO: Invitaciones completadas (${finalCheck.gamification.friendsInvited}/3), pero el rango es '${finalCheck.gamification.rank}' (verifica que los hitos 1 y 2 estén completos).`);
  } else {
    console.log(`✅ PASO 3 OK: Ascenso confirmado a '${expectedRank}' (NV.4)!`);
  }

  console.log("📊 RESUMEN FINAL DE DISTRIBUCIÓN:", {
    alias: activeAlias,
    amigosInvitados: finalCheck.gamification.friendsInvited,
    recompensasTotalesXNO: finalCheck.gamification.rewardsEarned,
    incrementoEstaPruebaXNO: `+${deltaXno.toFixed(4)} Ӿ`,
    saldoFinalXNO: finalCheck.balance,
    rangoFinal: finalCheck.gamification.rank,
    ultimosMovimientosLedger: finalCheck.ledger.slice(0, 4)
  });

  console.log("🎉 PRUEBA DEL HITO 03 SUPERADA. Revisa la vista [05] MÉRITOS, Taquilla (T) y tu Google Sheet.");
  console.groupEnd();
}

runDistributorDiagnostics();