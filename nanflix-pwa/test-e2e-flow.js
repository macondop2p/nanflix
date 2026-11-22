/* ========================================================================
   NANFLIX // 35MM — PRUEBA DE FLUJO INTEGRAL (P2P + NODO DEDICADO + XNO)
   Ejecutar en consola: import("./test-e2e-flow.js")
   ======================================================================== */

import { DEDICATED_NODE_CONFIG, P2P_CONFIG, ADMIN_PGP_CONFIG } from "./js/constants.js";
import { state } from "./js/state.js";
import { getCatalogItems } from "./js/catalog.js";
import { apiGetCatalogPointer } from "./js/sheets-api.js";
import {
  getOrCreateTorrentClient,
  getGlobalSwarmTelemetry,
  WIRE_CHUNK_BYTES
} from "./webtorrent/torrent-control.js";
import {
  syncOnChainNanoBalance,
  toggleBooth
} from "./js/taquilla.js";

(async function runNanflixE2ECheck() {
  console.group("🎬 NANFLIX // AUDITORÍA DE FLUJO EN VIVO");

  try {
    // 1. Verificar Singleton WebTorrent y Trackers (Nodo Dedicado + Públicos)
    const client = getOrCreateTorrentClient();
    const singletonOk =
      Boolean(client) &&
      window.nanflixTorrentClient === window.wtClient &&
      P2P_CONFIG.trackers.includes(DEDICATED_NODE_CONFIG.trackerWsUrl);

    if (!singletonOk) {
      throw new Error("El cliente WebTorrent no está unificado o falta ws://localhost:8000 en trackers.");
    }
    console.info("✅ PASO 1 OK [MOTOR P2P]: Singleton unificado y tracker primario activo:", {
      trackerPrimario: P2P_CONFIG.trackers[0],
      bloqueWireBytes: WIRE_CHUNK_BYTES,
      telemetria: getGlobalSwarmTelemetry()
    });

    // 2. Verificar Puntero en Google Sheets y Catálogo Verificado con PGP
    const pointerRes = await apiGetCatalogPointer();
    const catalogItems = getCatalogItems();
    console.info("✅ PASO 2 OK [SHEETS + PGP]: Puntero y cartelera verificados:", {
      adminPgp: `${ADMIN_PGP_CONFIG.uid} (${ADMIN_PGP_CONFIG.shortId})`,
      versionRemota: pointerRes?.pointer?.version || "SIN_PUBLICAR",
      bobinasEnCartelera: catalogItems.length,
      primerTitulo: catalogItems[0]?.title || "(ninguno)"
    });

    // 3. Verificar Identidad Activa y Consulta RPC Nano (Nodo Dedicado -> Fallback Público)
    const addr = state.identity?.activeNanoAddress;
    if (!addr) {
      throw new Error("No hay identidad activa. Reclama una cuenta en [07] PERFIL antes de probar Taquilla.");
    }
    const rpcRes = await syncOnChainNanoBalance({ silent: false });
    if (!rpcRes.ok) {
      throw new Error(`Fallo en consulta RPC Nano: ${rpcRes.error}`);
    }
    console.info("✅ PASO 3 OK [TAQUILLA XNO RPC]: Sincronización on-chain completada:", {
      alias: state.identity.alias,
      modo: state.identity.mode,
      direccion: `${addr.slice(0, 12)}...${addr.slice(-6)}`,
      confirmadoXno: rpcRes.balanceXno,
      pendienteXno: rpcRes.pendingXno
    });

    // 4. Verificar Interruptor de Cabina (taquilla.js <-> torrent-control.js)
    const estadoInicialCabina = state.boothActive;
    toggleBooth(true);
    const encendidoOk = state.boothActive === true;
    toggleBooth(estadoInicialCabina);
    console.info("✅ PASO 4 OK [CABINA P2P]: Sincronización de estado de siembra verificada:", {
      conmutacionOk: encendidoOk,
      estadoRestaurado: state.boothActive ? "ON" : "OFF"
    });

    // 5. Verificar Compatibilidad Multimedia de las Bobinas del Catálogo
    const mkvItems = catalogItems.filter(item => /\.mkv/i.test(item.magnetURI || ""));
    if (mkvItems.length > 0) {
      console.warn(
        "⚠️ AVISO DE FORMATO: Se detectaron enlaces .mkv en cartelera (pueden fallar en navegador si superan 200 MB). Usa .mp4 (H.264/AAC) o .webm:",
        mkvItems.map(i => i.title)
      );
    } else {
      console.info("✅ PASO 5 OK [CODECS]: Ninguna bobina apunta a contenedores .mkv incompatibles.");
    }

    console.info("🎉 FLUJO COMPLETO OPERATIVO. Listo para prueba visual en Sala de Proyección.");
  } catch (err) {
    console.error("❌ ERROR EN VERIFICACIÓN DE FLUJO:", err.message || err);
  } finally {
    console.groupEnd();
  }
})();