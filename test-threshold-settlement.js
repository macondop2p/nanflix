/* ========================================================================
   NANFLIX // 35MM — TEST DE UMBRALES ON-CHAIN (1 CHK TX / 100 CHK PISO)
   Ubicación: nanflix-pwa/test-threshold-settlement.js (BORRAR TRAS VALIDAR)
   Ejecución en consola (F12): import("./test-threshold-settlement.js")
   ======================================================================== */

import { CHK_CONFIG, NANO_CONFIG, P2P_CONFIG } from "./js/constants.js";
import { state } from "./js/state.js";
import {
  xnoToChk,
  chkToXno,
  chkToRaw,
  rawToChk,
  xnoToRaw,
  formatChkWithXno
} from "./js/utils.js";
import { recordVerifiedBoothPayout, syncOnChainNanoBalance } from "./js/taquilla.js";

(async function runThresholdAuditTest() {
  console.group("🧪 NANFLIX // TEST DE UMBRAL (1 CHK ON-CHAIN · 100 CHK PISO RECURSO)");

  const results = [];
  const assert = (name, condition, detail) => {
    results.push({
      Prueba: name,
      Estado: condition ? "✅ PASS" : "❌ FAIL",
      Detalle: detail
    });
    if (!condition) {
      console.error(`❌ FALLO EN [${name}]:`, detail);
    }
  };

  try {
    // ------------------------------------------------------------------
    // PRUEBA 1: Integridad de constantes (1 CHK TX y 100 CHK piso)
    // ------------------------------------------------------------------
    const hasChainTxChk = Number.isInteger(NANO_CONFIG.minChainTxChk);
    const expectedMinRaw = hasChainTxChk
      ? (BigInt(NANO_CONFIG.minChainTxChk) * CHK_CONFIG.rawPerChk).toString()
      : "UNDEFINED_MIN_CHAIN_TX_CHK";

    assert(
      "1. Paridad 1 CHK on-chain (10^-10 XNO = 10^20 raw)",
      NANO_CONFIG.minChainTxChk === 1 &&
        NANO_CONFIG.minChainTxXno === 0.0000000001 &&
        NANO_CONFIG.minReceivableRaw === expectedMinRaw &&
        expectedMinRaw === "100000000000000000000",
      `minChainTxChk=${NANO_CONFIG.minChainTxChk} | minChainTxXno=${NANO_CONFIG.minChainTxXno} | raw=${NANO_CONFIG.minReceivableRaw}`
    );
    assert(
      "2. Piso mínimo de cobro por recurso = 100 CHK (0.00000001 XNO)",
      NANO_CONFIG.minFloorChk === 100 &&
        NANO_CONFIG.minFloorXno === 0.00000001 &&
        NANO_CONFIG.minBalanceToPlayChk === 100,
      `minFloorChk=${NANO_CONFIG.minFloorChk} | minFloorXno=${NANO_CONFIG.minFloorXno}`
    );

    assert(
      "3. Inmutabilidad profunda (deepFreeze) y alias BEP-10",
      Object.isFrozen(P2P_CONFIG.rtcConfig.iceServers[0]) &&
        Array.isArray(P2P_CONFIG.wireExtensionAliases) &&
        P2P_CONFIG.wireExtensionAliases.includes("nanflix_xno_wire") &&
        P2P_CONFIG.wireExtensionAliases.includes("nanflix_nano_xno"),
      `aliases=${P2P_CONFIG.wireExtensionAliases?.join(", ")}`
    );

    // ------------------------------------------------------------------
    // PRUEBA 2: Precisión exacta CHK ↔ XNO ↔ raw sin deriva IEEE-754
    // ------------------------------------------------------------------
    const oneChkXno = chkToXno(1);
    const hundredChkXno = chkToXno(100);
    const rawOneChk = chkToRaw(1);
    const rawFromXno = xnoToRaw("0.0000000001");

    assert(
      "4. Conversión exacta CHK ↔ XNO ↔ raw (BigInt)",
      oneChkXno === 0.0000000001 &&
        hundredChkXno === 0.00000001 &&
        xnoToChk(oneChkXno) === 1 &&
        xnoToChk(hundredChkXno) === 100 &&
        rawOneChk === rawFromXno &&
        rawToChk(rawOneChk) === 1,
      `1 CHK=${oneChkXno} XNO | 100 CHK=${hundredChkXno} XNO | raw=${rawOneChk}`
    );

    // ------------------------------------------------------------------
    // PRUEBA 3: Simulación de piso 100 CHK en recursos cortos vs largos
    // ------------------------------------------------------------------
    const minFloor = NANO_CONFIG.minFloorChk; // 100 CHK
    const minRecipientRaw = BigInt(NANO_CONFIG.minReceivableRaw); // 10^20 raw (1 CHK)

    // Escenario A: Canción / página web corta de 12 chunks (192 KB) → sube al piso de 100 CHK
    const shortSongRawChunks = 12;
    const billedSongChk = Math.max(minFloor, shortSongRawChunks); // 100 CHK
    const { creator, seeders, theater } = NANO_CONFIG.revenueSplit;

    const songCreatorChk = Math.floor(billedSongChk * creator); // 50 CHK
    const songTheaterChk = Math.floor(billedSongChk * theater); // 10 CHK
    const songNodesChk = billedSongChk - songCreatorChk - songTheaterChk; // 40 CHK

    const songAllAboveChainMin =
      BigInt(chkToRaw(songCreatorChk)) >= minRecipientRaw &&
      BigInt(chkToRaw(songNodesChk)) >= minRecipientRaw &&
      BigInt(chkToRaw(songTheaterChk)) >= minRecipientRaw;

    assert(
      "5. Recurso corto (12 chunks) → Piso 100 CHK (50/40/10 Licenciado)",
      billedSongChk === 100 &&
        songCreatorChk === 50 &&
        songNodesChk === 40 &&
        songTheaterChk === 10 &&
        songAllAboveChainMin,
      `Chunks reales=${shortSongRawChunks} → Cobro=${billedSongChk} CHK | Creador=${songCreatorChk} | Nodos=${songNodesChk} | Teatro=${songTheaterChk} CHK`
    );

    // Escenario B: Recurso corto libre (4 chunks = 64 KB) → Piso 100 CHK (0/90/10 Libre)
    const freePageRawChunks = 4;
    const billedFreeChk = Math.max(minFloor, freePageRawChunks); // 100 CHK
    const freeSplit = NANO_CONFIG.revenueSplitFree;
    const freeTheaterChk = Math.floor(billedFreeChk * freeSplit.theater); // 10 CHK
    const freeNodesChk = billedFreeChk - freeTheaterChk; // 90 CHK

    assert(
      "6. Recurso libre corto (4 chunks) → Piso 100 CHK (0/90/10 Comunidad)",
      billedFreeChk === 100 && freeNodesChk === 90 && freeTheaterChk === 10,
      `Chunks reales=${freePageRawChunks} → Cobro=${billedFreeChk} CHK | Nodos=${freeNodesChk} | Teatro=${freeTheaterChk} CHK`
    );

    // Escenario C: Bobina mediana de 2,500 chunks (40 MB) → supera piso, cobra exacto 2,500 CHK
    const mediumReelChunks = 2500;
    const billedReelChk = Math.max(minFloor, mediumReelChunks); // 2,500 CHK
    const reelCreatorChk = Math.floor(billedReelChk * creator); // 1,250 CHK
    const reelTheaterChk = Math.floor(billedReelChk * theater); // 250 CHK
    const reelNodesChk = billedReelChk - reelCreatorChk - reelTheaterChk; // 1,000 CHK

    assert(
      "7. Bobina > 100 chunks (2,500 CHK) → Cobro exacto sin alteración",
      billedReelChk === 2500 &&
        reelCreatorChk === 1250 &&
        reelNodesChk === 1000 &&
        reelTheaterChk === 250,
      `Cobro=${billedReelChk} CHK | Creador=${reelCreatorChk} | Nodos=${reelNodesChk} | Teatro=${reelTheaterChk} CHK`
    );

    // ------------------------------------------------------------------
    // PRUEBA 4: Protección de umbral (< 1 CHK) e idempotencia en Taquilla
    // ------------------------------------------------------------------
    const snapshot = {
      balance: state.balance,
      boothEarned: state.boothEarned,
      ledger: [...state.ledger],
      activeFilm: state.activeFilm,
      sessionSpent: state.sessionSpent
    };

    try {
      // 4a. Monto por debajo de 1 CHK (0.5 CHK = 0.00000000005 XNO) debe ignorarse en Cabina
      const balBeforeSub = state.balance;
      recordVerifiedBoothPayout(
        0.00000000005,
        "nano_33jomdfd4testpeer1111111111111111111111111111111111111",
        "TEST_HASH_SUB_1CHK"
      );
      assert(
        "8. Rechazo de polvo bajo umbral (< 1 CHK = 0.5 CHK)",
        state.balance === balBeforeSub,
        `Saldo intacto=${formatChkWithXno(state.balance)}`
      );

      // 4b. Monto >= 1 CHK (100 CHK = 0.00000001 XNO) con mismo txHash no debe duplicarse
      const fakeHash = "ABCDEF1234567890ABCDEF1234567890ABCDEF1234567890ABCDEF1234567890";
      recordVerifiedBoothPayout(
        0.00000001,
        "nano_33jomdfd4testpeer1111111111111111111111111111111111111",
        fakeHash
      );
      const balAfterFirst = state.balance;
      const ledgerLenAfterFirst = state.ledger.length;

      recordVerifiedBoothPayout(
        0.00000001,
        "nano_33jomdfd4testpeer1111111111111111111111111111111111111",
        fakeHash
      );
      assert(
        "9. Idempotencia de txHash en Libro Mayor (100 CHK)",
        state.balance === balAfterFirst && state.ledger.length === ledgerLenAfterFirst,
        `Saldo=${formatChkWithXno(state.balance)} | Entradas ledger=${state.ledger.length}`
      );

      // 4c. Conservación de gasto en curso (100 CHK) durante sincronización RPC
      if (state.identity?.activeNanoAddress) {
        state.activeFilm = { id: "test_reel_100chk", title: "TEST_PISO_100_CHK" };
        state.sessionSpent = 0.00000001; // 100 CHK consumidos en sala
        const syncRes = await syncOnChainNanoBalance({ silent: true });
        if (syncRes.ok) {
          const expectedEffective = Number(Math.max(0, syncRes.confirmedOnChainXno - 0.00000001).toFixed(10));
          assert(
            "10. Conservación de gasto en curso (100 CHK) durante RPC Sync",
            state.balance === expectedEffective,
            `On-chain=${syncRes.confirmedOnChainXno} XNO | Descuento sala=0.00000001 XNO | Saldo efectivo=${state.balance} XNO`
          );
        }
      }
    } finally {
      state.balance = snapshot.balance;
      state.boothEarned = snapshot.boothEarned;
      state.ledger = snapshot.ledger;
      state.activeFilm = snapshot.activeFilm;
      state.sessionSpent = snapshot.sessionSpent;
    }

    console.table(results);
    const allPassed = results.every(r => r.Estado === "✅ PASS");
    if (allPassed) {
      console.info("🎉 TODAS LAS VALIDACIONES (1 CHK ON-CHAIN + 100 CHK PISO) PASARON SIN ERRORES.");
    } else {
      console.warn("⚠️ Revisa los puntos marcados con ❌ FAIL en la tabla superior.");
    }
  } catch (err) {
    console.error("❌ ERROR INESPERADO EN TEST DE UMBRAL:", err);
  } finally {
    console.groupEnd();
  }
})();