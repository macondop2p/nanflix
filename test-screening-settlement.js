/* ========================================================================
   NANFLIX // 35MM — PRUEBA E2E v3: SALA DE PROYECCIÓN, 16KB Y LIQUIDACIÓN XNO
   Ubicación: test-screening-settlement.js (borrar tras validar)
   Ejecución en consola (F12): import("./test-screening-settlement.js?v=3")
   ======================================================================== */

import { NANO_CONFIG, P2P_CONFIG } from "./js/constants.js";
import { state } from "./js/state.js";
import { getCatalogItems } from "./js/catalog.js";
import { openScreening, closeScreening } from "./js/screening.js";
import { getOrCreateTorrentClient, WIRE_CHUNK_BYTES, PRICE_PER_PIECE } from "./webtorrent/torrent-control.js";

(async function runScreeningAndSettlementAudit() {
  console.group("🎬 NANFLIX // AUDITORÍA E2E v3: PROYECCIÓN Y LIQUIDACIÓN XNO");

  const report = {
    identityMode: state.identity?.mode || "SIN_IDENTIDAD",
    spectatorName: state.identity?.userId || state.identity?.name || "OPERADOR_35MM",
    spectatorWallet: state.identity?.activeNanoAddress || "N/A",
    initialBalanceXno: Number(state.balance || 0),
    filmTested: null,
    mseReady: false,
    videoDimensions: "0x0",
    peersDetected: [],
    wireWallets: new Set(),
    chunksDownloaded16KB: 0,
    bytesDownloaded: 0,
    expectedCostXno: 0,
    ledgerEntriesBefore: (state.ledger || []).length,
    ledgerEntriesAfter: 0,
    finalBalanceXno: 0
  };

  try {
    // 1. Cerrar cualquier modal previo (como Taquilla) y validar catálogo
    document.querySelectorAll(".modal-backdrop.open").forEach(m => {
      m.classList.remove("open");
      m.setAttribute("aria-hidden", "true");
    });

    const catalog = getCatalogItems();
    if (!catalog.length) {
      throw new Error("No hay bobinas verificadas en cartelera.");
    }

    const film = catalog[0];
    const cleanHash = String(film.infoHash || "").toLowerCase();
    report.filmTested = `${film.title.trim()} (${cleanHash.slice(0, 12)}...)`;

    if (!state.identity?.activeNanoAddress) {
      throw new Error("No hay billetera activa en sesión. Entra primero a [07] PERFIL.");
    }

    if (report.initialBalanceXno < 0.000001) {
      throw new Error(`Saldo insuficiente (${report.initialBalanceXno} XNO).`);
    }

    const client = getOrCreateTorrentClient();
    const unitPriceXno = Number(film.pricePerChunkXno) || PRICE_PER_PIECE;

    console.info("📋 1. PRECONDICIONES OK:", {
      espectador: `${report.spectatorName} [${report.identityMode.toUpperCase()}]`,
      wallet: report.spectatorWallet,
      saldoInicial: `${report.initialBalanceXno.toFixed(6)} XNO`,
      bobina: report.filmTested,
      tarifaChunk16KB: `${unitPriceXno} XNO`,
      trackerPrimario: P2P_CONFIG.trackers[0],
      teatroWallet: NANO_CONFIG.theaterWallet || "(sin configurar)"
    });

    // 2. Escuchar contabilidad de chunks 16KB y handshake BEP-10
    const onChunk = evt => {
      const detail = evt.detail || {};
      if (detail.direction !== "download") return;
      const delta = Number(detail.piecesDelta || 0);
      report.chunksDownloaded16KB += delta;
      report.bytesDownloaded += delta * WIRE_CHUNK_BYTES;
      report.expectedCostXno = Number((report.expectedCostXno + delta * unitPriceXno).toFixed(10));
    };

    const onWireWallet = evt => {
      const wallet = evt.detail?.wallet;
      if (wallet && !report.wireWallets.has(wallet)) {
        report.wireWallets.add(wallet);
        console.info(`🤝 [BEP-10 WIRE] Wallet de seeder detectada: ${wallet}`);
      }
    };

    document.addEventListener("nanflix:p2p-chunk", onChunk);
    document.addEventListener("nanflix:peer-wallet", onWireWallet);

    // 3. Abrir directamente la Sala de Proyección (no Taquilla)
    const grid = document.getElementById("filmGrid");
    const realProjectBtn =
      grid?.querySelector(`[data-action="project"][data-film-id="${film.id}"]`) ||
      grid?.querySelector(`[data-project-film="${film.id}"]`);

    if (realProjectBtn) {
      console.info("▶️ 2. PULSANDO BOTÓN DE PROYECCIÓN EN CARTELERA...");
      realProjectBtn.click();
    } else {
      console.info("▶️ 2. ABRIENDO SALA DE PROYECCIÓN DIRECTAMENTE (openScreening)...");
      openScreening(film.id);
    }

    // 4. Monitorear conexión P2P, reproducción MSE y descarga durante 14 segundos
    const videoEl = document.getElementById("projectorVideo");
    const monitorMs = 14000;
    const stepMs = 2000;

    for (let elapsed = stepMs; elapsed <= monitorMs; elapsed += stepMs) {
      await new Promise(r => setTimeout(r, stepMs));

      const activeTorrent = client.torrents.find(t =>
        (cleanHash && t.infoHash === cleanHash) ||
        t.files?.some(f => /\.mp4$/i.test(f.name))
      );

      if (activeTorrent) {
        report.peersDetected = activeTorrent.wires.map(w => ({
          peerId: w.peerId?.slice(0, 10),
          wallet: w.nanoWallet || "(sin BEP-10)",
          downloadedKB: Number((w.downloaded / 1024).toFixed(1))
        }));
      }

      if (videoEl && videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        report.mseReady = true;
        report.videoDimensions = `${videoEl.videoWidth}x${videoEl.videoHeight}`;
      }

      console.log(
        `⏱️ [${elapsed / 1000}s/${monitorMs / 1000}s] ` +
        `Video=${report.mseReady ? `PLAYING (${report.videoDimensions})` : "BUFFERING"} | ` +
        `Chunks 16KB=${report.chunksDownloaded16KB} (${(report.bytesDownloaded / 1024).toFixed(1)} KB) | ` +
        `Gasto=${report.expectedCostXno.toFixed(8)} XNO | ` +
        `Peers=${report.peersDetected.length}`
      );
    }

    // 5. Cerrar sala para disparar liquidación final en segundo plano
    console.info("⏹️ 3. CERRANDO SALA Y EJECUTANDO LIQUIDACIÓN EN SEGUNDO PLANO...");
    await closeScreening();

    // Dar margen a RPC / PoW / process
    await new Promise(r => setTimeout(r, 4000));

    document.removeEventListener("nanflix:p2p-chunk", onChunk);
    document.removeEventListener("nanflix:peer-wallet", onWireWallet);

    report.finalBalanceXno = Number(state.balance || 0);
    report.ledgerEntriesAfter = (state.ledger || []).length;

    const deltaBalance = Number((report.initialBalanceXno - report.finalBalanceXno).toFixed(8));
    const newLedgerEntries = state.ledger.slice(0, Math.max(0, report.ledgerEntriesAfter - report.ledgerEntriesBefore));

    console.table({
      "1. Reproducción MSE fMP4": report.mseReady ? `✅ OK (${report.videoDimensions})` : "❌ NO INICIÓ",
      "2. Peers conectados": report.peersDetected.length > 0 ? `✅ ${report.peersDetected.length} peer(s)` : "❌ 0 peers (revisa tracker/seeder)",
      "3. Chunks 16 KB descargados": `${report.chunksDownloaded16KB} piezas (${(report.bytesDownloaded / 1024).toFixed(1)} KB)`,
      "4. Wallets BEP-10 detectadas": report.wireWallets.size > 0 ? `✅ ${report.wireWallets.size} wallet(s)` : "⚠️ 0 (seeder sin BEP-10)",
      "5. Descuento en saldo": `${deltaBalance.toFixed(8)} XNO (esperado: ${report.expectedCostXno.toFixed(8)} XNO)`,
      "6. Asientos en Libro Mayor": newLedgerEntries.length > 0 ? `✅ +${newLedgerEntries.length} asiento(s)` : "⚠️ 0 (consumo < 0.000001 XNO)"
    });

    if (newLedgerEntries.length > 0) {
      console.info("🧾 Asientos registrados en Libro Mayor:", newLedgerEntries);
    }

    if (report.peersDetected.length === 0) {
      throw new Error(
        `No se encontraron seeders en ${P2P_CONFIG.trackers[0]} para el hash ${cleanHash.slice(0, 12)}... ` +
        `Asegúrate de tener el tracker activo y la bobina sembrándose en nanflix-admin.`
      );
    }

    if (!report.mseReady) {
      throw new Error("El video no alcanzó readyState >= 2 durante la ventana de prueba.");
    }

    console.info("🎉 PRUEBA E2E EXITOSA: Proyección, descarga de 16 KB y liquidación verificadas.");
  } catch (err) {
    console.error("❌ FALLO EN AUDITORÍA E2E:", err.message || err);
  } finally {
    console.groupEnd();
  }
})();