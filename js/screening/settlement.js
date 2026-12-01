/* ========================================================================
   NANFLIX // 35MM — LIQUIDACIÓN ON-CHAIN PONDERADA POR NODOS P2P (BEP-10)
   ubicacion: nanflix-pwa/js/screening/settlement.js
   ======================================================================== */

import { NANO_CONFIG } from "../constants.js";
import { state, saveSessionToStorage } from "../state.js";
import {
  formatChk,
  formatChkWithXno,
  normalizeNanoAddress,
  isValidNanoAddress
} from "../utils.js";
import { updateBalancesUI, addLedgerEntry } from "../taquilla.js";
import { torrentPeerRegistry } from "../../webtorrent/wt-client.js";
import { NanFlixP2PLog } from "../../webtorrent/console-logs.js";
import {
  MIN_CHAIN_TX_CHK,
  MIN_CHAIN_TX_XNO,
  MIN_FLOOR_CHK,
  MIN_RECIPIENT_RAW,
  roundExactXno,
  deciChkToRawString,
  deciChkToXno,
  chkToXno,
  resolveFilmSplitPolicy
} from "./accounting.js";

export function getWeightedPeerContributions(infoHash, fallbackWallets, senderAddress) {
  const senderLower = normalizeNanoAddress(senderAddress);
  const peersMap = infoHash ? torrentPeerRegistry.get(infoHash) : null;
  const aggregatedByWallet = new Map();

  if (peersMap) {
    for (const [peerId, entry] of peersMap.entries()) {
      if (peerId === "creator") continue;
      const wallet = normalizeNanoAddress(entry?.wallet);
      const pieces = Math.max(0, Number(entry?.downloadedPieces) || 0);
      if (isValidNanoAddress(wallet) && wallet !== senderLower && pieces > 0) {
        aggregatedByWallet.set(wallet, (aggregatedByWallet.get(wallet) || 0) + pieces);
      }
    }
  }

  if (aggregatedByWallet.size === 0) {
    for (const w of fallbackWallets || []) {
      const clean = normalizeNanoAddress(w);
      if (isValidNanoAddress(clean) && clean !== senderLower) {
        aggregatedByWallet.set(clean, 1);
      }
    }
  }

  return Array.from(aggregatedByWallet.entries()).map(([wallet, pieces]) => ({ wallet, pieces }));
}

export function buildSettlementRecipients({
  film,
  totalChkToSettle,
  senderAddr,
  infoHash,
  fallbackWallets
}) {
  const normalizedSender = normalizeNanoAddress(senderAddr);
  const totalDeciChk = Math.round(totalChkToSettle * 10);
  const split = resolveFilmSplitPolicy(film, normalizedSender);

  let creatorDeciChk = Math.floor(totalDeciChk * split.creator);
  let theaterDeciChk = Math.floor(totalDeciChk * split.theater);
  let nodesPoolDeciChk = Math.max(0, totalDeciChk - creatorDeciChk - theaterDeciChk);

  const peerContributions = getWeightedPeerContributions(infoHash, fallbackWallets, normalizedSender);
  const totalPeerPieces = peerContributions.reduce((acc, p) => acc + p.pieces, 0);

  const recipients = [];

  if (nodesPoolDeciChk > 0 && peerContributions.length > 0 && totalPeerPieces > 0) {
    let distributedNodesDeci = 0;
    peerContributions.forEach((peer, idx) => {
      const peerDeci =
        idx === peerContributions.length - 1
          ? nodesPoolDeciChk - distributedNodesDeci
          : Math.floor(nodesPoolDeciChk * (peer.pieces / totalPeerPieces));
      distributedNodesDeci += peerDeci;

      const peerRaw = deciChkToRawString(peerDeci);
      if (BigInt(peerRaw) >= MIN_RECIPIENT_RAW) {
        recipients.push({
          role: "NODE_SEEDER",
          address: peer.wallet,
          deciChk: peerDeci,
          chk: peerDeci / 10,
          amountXno: deciChkToXno(peerDeci),
          amountRaw: peerRaw
        });
      }
    });
  } else if (split.mode === "LICENSED" && nodesPoolDeciChk > 0) {
    creatorDeciChk += nodesPoolDeciChk;
    nodesPoolDeciChk = 0;
  }

  const creatorRaw = deciChkToRawString(creatorDeciChk);
  const creatorAddr = normalizeNanoAddress(film.creatorWallet);
  if (
    split.mode === "LICENSED" &&
    BigInt(creatorRaw) >= MIN_RECIPIENT_RAW &&
    isValidNanoAddress(creatorAddr)
  ) {
    recipients.unshift({
      role: "CREATOR",
      address: creatorAddr,
      deciChk: creatorDeciChk,
      chk: creatorDeciChk / 10,
      amountXno: deciChkToXno(creatorDeciChk),
      amountRaw: creatorRaw
    });
  }

  const theaterRaw = deciChkToRawString(theaterDeciChk);
  const theaterAddr = normalizeNanoAddress(NANO_CONFIG.theaterWallet);
  if (
    BigInt(theaterRaw) >= MIN_RECIPIENT_RAW &&
    isValidNanoAddress(theaterAddr) &&
    theaterAddr !== normalizedSender
  ) {
    recipients.push({
      role: "THEATER",
      address: theaterAddr,
      deciChk: theaterDeciChk,
      chk: theaterDeciChk / 10,
      amountXno: deciChkToXno(theaterDeciChk),
      amountRaw: theaterRaw
    });
  }

  return { recipients, split };
}

export async function settleScreeningSession({
  film,
  session,
  trigger = "DOWNLOAD_COMPLETE",
  infoHash = "",
  fallbackWallets = [],
  onStatusChange = () => {},
  onSettledSync = () => {}
}) {
  if (!film || session.autoSettlementDone || session.settlementInFlight) return null;

  const senderAddr = normalizeNanoAddress(state.identity?.activeNanoAddress);
  const seed = state.identity?.unlockedSeed || state.identity?.sovereign?.nanoSeed || "";

  const isCompleted =
    session.downloadCompleted100 ||
    trigger === "DOWNLOAD_COMPLETE" ||
    trigger === "CACHED_COMPLETE" ||
    trigger === "PROGRESS_100";

  // Si salió antes de descargar al menos 1 chunk real, reembolsar escrow completo sin cobrar
  if (!isCompleted && session.exactConsumedChk < MIN_CHAIN_TX_CHK) {
    refundSessionEscrow(session);
    return null;
  }

  // Cobrar únicamente los chunks reales descargados (o el tamaño real del archivo si ya estaba en caché)
  let measuredFileChk = session.exactConsumedChk;
  if (measuredFileChk <= 0 && isCompleted) {
    measuredFileChk =
      Number(session.actualTorrentChk) ||
      Number(film?.totalChk) ||
      Number(film?.totalChunks16KB) ||
      session.preAuthorizedEscrowChk;
  }

  const totalChkToSettle = Math.max(MIN_FLOOR_CHK, Math.round(measuredFileChk));
  const amountToSettleXno = chkToXno(totalChkToSettle);

  if (amountToSettleXno < MIN_CHAIN_TX_XNO || totalChkToSettle < MIN_CHAIN_TX_CHK) {
    refundSessionEscrow(session);
    return null;
  }

  const { recipients, split } = buildSettlementRecipients({
    film,
    totalChkToSettle,
    senderAddr,
    infoHash,
    fallbackWallets
  });

  if (!recipients.length) {
    refundSessionEscrow(session);
    return null;
  }

  session.settlementInFlight = true;
  onStatusChange("SETTLING");

  try {
    const totalPaidDeciChk = recipients.reduce((acc, r) => acc + (r.deciChk || 0), 0);
    const totalPaidChk = totalPaidDeciChk / 10;
    const totalPaidXno = deciChkToXno(totalPaidDeciChk);
    const paidLabel = formatChkWithXno(totalPaidXno, { compactChk: true });

    let txHashes = null;
    if (
      state.identity?.mode === "advanced" &&
      seed &&
      typeof window.NanflixWallet?.sendBatchPayout === "function"
    ) {
      txHashes = await window.NanflixWallet.sendBatchPayout({
        seed,
        fromAddress: senderAddr,
        recipients
      });
    }

    // Reconciliar diferencia entre el escrow reservado y el pago real efectuado
    const escrowDelta = roundExactXno(session.preAuthorizedEscrowXno - totalPaidXno, 12);
    state.balance = roundExactXno(Math.max(0, state.balance + escrowDelta), 12);

    session.preAuthorizedEscrowXno = 0;
    session.preAuthorizedEscrowChk = 0;
    session.exactConsumedChk = Math.max(session.exactConsumedChk, Math.round(totalPaidChk));
    session.exactConsumedXno = chkToXno(session.exactConsumedChk);
    session.autoSettlementDone = true;

    onSettledSync();
    updateBalancesUI();
    onStatusChange("SETTLED");
    saveSessionToStorage();

    const primaryHash = Array.isArray(txHashes) ? txHashes[0] : String(txHashes || "");
    if (txHashes) {
      addLedgerEntry(
        `FUNCIÓN [${split.mode === "LICENSED" ? "50/40/10" : "90/10"}]: ${film.title} (${formatChk(totalPaidChk, { compact: true })})`,
        `-${paidLabel}`,
        "out",
        primaryHash
      );
      NanFlixP2PLog.info(
        `Liquidación automática (${trigger}) completada: -${paidLabel} a ${recipients.length} nodo(s) | Hash: ${primaryHash}`
      );
    } else {
      addLedgerEntry(
        `FUNCIÓN (MODO SENC.): ${film.title} (${formatChk(totalPaidChk, { compact: true })})`,
        `-${paidLabel}`,
        "out"
      );
      NanFlixP2PLog.warn(
        "Sesión en Modo Sencillo: activa [07] PERFIL > MODO AVANZADO para firmar bloques SEND reales."
      );
    }

    return txHashes;
  } catch (err) {
    onStatusChange("ESCROW");
    NanFlixP2PLog.warn("Error en liquidación automática RPC:", err.message || err);
    return null;
  } finally {
    session.settlementInFlight = false;
  }
}

export function refundSessionEscrow(session) {
  if (session.preAuthorizedEscrowXno > 0) {
    state.balance = roundExactXno(state.balance + session.preAuthorizedEscrowXno, 12);
    session.preAuthorizedEscrowXno = 0;
    session.preAuthorizedEscrowChk = 0;
    updateBalancesUI();
    saveSessionToStorage();
  }
}