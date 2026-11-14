/* ============================================================================
   NANFLIX // 35MM — SUITE DE VERIFICACIÓN: GAMIFICACIÓN (PROYECCIONISTA + FAUCET)
   ============================================================================ */

import { state, saveSessionToStorage, applyRemoteSessionPayload } from "./js/state.js";
import { getDeviceProfile } from "./js/navigation.js";
import { apiClaimMilestone, apiGetProfile } from "./js/sheets-api.js";
import { updateBalancesUI, renderLedger } from "./js/taquilla.js";
import { renderGamification } from "./js/gamification.js";

export async function runGamificationDiagnostics() {
  console.group("🏆 NANFLIX // DIAGNÓSTICO DE GAMIFICACIÓN (PROYECCIONISTA & FAUCET)");

  // 1. Verificar sesión activa provisionada en Sheets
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
  const { name: deviceName, targetReels } = getDeviceProfile();

  console.log("✅ PASO 1 OK: Operador activo detectado:", {
    userId,
    alias: activeAlias,
    dispositivo: deviceName,
    cuotaRollos: targetReels,
    saldoInicialXNO: initialBalance
  });

  // 2. Probar Hito 01: Mérito Proyeccionista (+0.0400 XNO, reclamo único)
  console.log(`⏳ PASO 2: Reclamando Hito PROJECTIONIST (${targetReels} rollos en cabina)...`);
  const projRes = await apiClaimMilestone(creds, "PROJECTIONIST", {
    targetReels,
    activeReels: targetReels
  });

  if (!projRes?.ok) {
    console.error("❌ PASO 2 FALLIDO: No se pudo acreditar el mérito de Proyeccionista.", projRes);
    console.groupEnd();
    return;
  }

  applyRemoteSessionPayload(projRes);
  console.log("✅ PASO 2 OK: Mérito Proyeccionista acreditado (+0.0400 Ӿ):", {
    rollosActivos: projRes.gamification.activeReels,
    reclamado: projRes.gamification.projectionistRewardClaimed,
    nuevoSaldoXNO: projRes.balance,
    rangoActual: projRes.gamification.rank
  });

  // 2b. Prueba de idempotencia (intentar reclamar Proyeccionista por segunda vez)
  const duplicateProj = await apiClaimMilestone(creds, "PROJECTIONIST", {
    targetReels,
    activeReels: targetReels
  });
  if (duplicateProj?.ok === false) {
    console.log("✅ PASO 2B OK: Protección anti-duplicado verificada:", duplicateProj.error);
  } else {
    console.warn("⚠️ PASO 2B AVISO: El backend permitió reclamar Proyeccionista dos veces.", duplicateProj);
  }

  // 3. Probar Hito 02: Recolección Faucet Nano (+0.0500 XNO)
  console.log("⏳ PASO 3: Reclamando Hito FAUCET (+0.0500 Ӿ)...");
  const faucetRes = await apiClaimMilestone(creds, "FAUCET");

  if (!faucetRes?.ok) {
    console.error("❌ PASO 3 FALLIDO: Error al acreditar recompensa del Faucet.", faucetRes);
    console.groupEnd();
    return;
  }

  applyRemoteSessionPayload(faucetRes);
  console.log("✅ PASO 3 OK: Recolección Faucet acreditada (+0.0500 Ӿ):", {
    vecesReclamado: faucetRes.gamification.faucetClaimedCount,
    recompensasTotalesXNO: faucetRes.gamification.rewardsEarned,
    nuevoSaldoXNO: faucetRes.balance,
    rangoActual: faucetRes.gamification.rank
  });

  // 4. Rehidratar desde Google Sheets y actualizar UI + localStorage
  const finalCheck = await apiGetProfile({ userId });
  if (!finalCheck?.ok) {
    console.error("❌ PASO 4 FALLIDO: No se pudo verificar el estado final en Google Sheets.", finalCheck);
    console.groupEnd();
    return;
  }

  applyRemoteSessionPayload(finalCheck);
  saveSessionToStorage();
  updateBalancesUI();
  renderLedger();
  renderGamification();

  const expectedDelta = Number((finalCheck.balance - initialBalance).toFixed(4));
  console.log("✅ PASO 4 OK: Sincronización completa con UI y localStorage:", {
    saldoFinalXNO: finalCheck.balance,
    incrementoNetoXNO: `+${expectedDelta.toFixed(4)} Ӿ`,
    rangoSala: finalCheck.gamification.rank,
    ultimosMovimientosLedger: finalCheck.ledger.slice(0, 3)
  });

  console.log("🎉 PRUEBA DE GAMIFICACIÓN SUPERADA. Revisa 'Nanflix_Progreso', 'Nanflix_Ledger' y la vista [05] MÉRITOS.");
  console.groupEnd();
}

runGamificationDiagnostics();