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
import {
  updateBalancesUI,
  addLedgerEntry,
  notifyPeerPaymentReceipt
} from "../taquilla.js";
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

const HEX_64_REGEX = /^[0-9A-F]{64}$/;

function normalizeInfoHash(infoHash) {
  return String(infoHash || "").trim().toLowerCase();
}

function safeParseRawBigInt(rawStr) {
  const clean = String(rawStr || "").trim();
  return /^\d+$/.test(clean) ? BigInt(clean) : 0n;
}

function resolveTxHashesForRecipients(txHashes, recipients) {
  if (!txHashes || !Array.isArray(recipients) || recipients.length === 0) {
    return [];
  }

  if (Array.isArray(txHashes)) {
    return recipients.map((recipient, idx) => {
      const item = txHashes[idx];
      if (typeof item === "string") {
        const clean = item.trim().toUpperCase();
        return {
          recipient,
          txHash: HEX_64_REGEX.test(clean) ? clean : ""
        };
      }
      if (item && typeof item === "object") {
        const matched =
          txHashes.find(
            (entry) =>
              normalizeNanoAddress(entry?.address || entry?.toAddress) === recipient.address
          ) || item;
        const clean = String(matched?.txHash || matched?.hash || "").trim().toUpperCase();
        return {
          recipient,
          txHash: HEX_64_REGEX.test(clean) ? clean : ""
        };
      }
      return { recipient, txHash: "" };
    });
  }

  if (typeof txHashes === "string") {
    const clean = txHashes.trim().toUpperCase();
    return [
      {
        recipient: recipients[0],
        txHash: HEX_64_REGEX.test(clean) ? clean : ""
      }
    ];
  }

  return [];
}

function dispatchRecipientReceipts(settledEntries, infoHash) {
  for (const { recipient, txHash } of settledEntries) {
    if (!recipient || !HEX_64_REGEX.test(txHash)) continue;

    const detail = {
      infoHash,
      peerId: recipient.peerId || "",
      role: recipient.role,
      recipientWallet: recipient.address,
      amountXno: recipient.amountXno,
      txHash
    };

    notifyPeerPaymentReceipt(detail);

    if (typeof document !== "undefined") {
      document.dispatchEvent(
        new CustomEvent("nanflix:payment-settled", { detail })
      );
    }
  }
}

export function getWeightedPeerContributions(infoHash, fallbackWallets, senderAddress) {
  const senderLower = normalizeNanoAddress(senderAddress);
  const cleanHash = normalizeInfoHash(infoHash);
  const peersMap = cleanHash ? torrentPeerRegistry.get(cleanHash) : null;
  const aggregatedByWallet = new Map();
  const zeroPieceWallets = new Map();

  if (peersMap instanceof Map) {
    for (const [peerId, entry] of peersMap.entries()) {
      if (peerId === "creator") continue;
      const wallet = normalizeNanoAddress(entry?.wallet);
      const pieces = Math.max(0, Number(entry?.downloadedPieces) || 0);
      if (!isValidNanoAddress(wallet) || wallet === senderLower) continue;

      if (pieces > 0) {
        const existing = aggregatedByWallet.get(wallet);
        if (existing) {
          existing.pieces += pieces;
        } else {
          aggregatedByWallet.set(wallet, { wallet, pieces, peerId: String(peerId || "") });
        }
      } else if (!zeroPieceWallets.has(wallet)) {
        zeroPieceWallets.set(wallet, { wallet, pieces: 1, peerId: String(peerId || "") });
      }
    }
  }

  if (aggregatedByWallet.size === 0 && zeroPieceWallets.size > 0) {
    for (const [wallet, item] of zeroPieceWallets.entries()) {
      aggregatedByWallet.set(wallet, item);
    }
  }

  if (aggregatedByWallet.size === 0) {
    for (const w of fallbackWallets || []) {
      const clean = normalizeNanoAddress(w);
      if (isValidNanoAddress(clean) && clean !== senderLower && !aggregatedByWallet.has(clean)) {
        aggregatedByWallet.set(clean, { wallet: clean, pieces: 1, peerId: "" });
      }
    }
  }

  return Array.from(aggregatedByWallet.values());
}

export function buildSettlementRecipients({
  film,
  totalChkToSettle,
  senderAddr,
  infoHash,
  fallbackWallets
}) {
  const normalizedSender = normalizeNanoAddress(senderAddr);
  const cleanHash = normalizeInfoHash(infoHash);
  const totalDeciChk = Math.round(totalChkToSettle * 10);
  const split = resolveFilmSplitPolicy(film, normalizedSender);

  let creatorDeciChk = Math.floor(totalDeciChk * split.creator);
  let theaterDeciChk = Math.floor(totalDeciChk * split.theater);
  let nodesPoolDeciChk = Math.max(0, totalDeciChk - creatorDeciChk - theaterDeciChk);

  const peerContributions = getWeightedPeerContributions(cleanHash, fallbackWallets, normalizedSender);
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
      if (safeParseRawBigInt(peerRaw) >= MIN_RECIPIENT_RAW) {
        recipients.push({
          role: "SEEDER",
          address: peer.wallet,
          peerId: peer.peerId || "",
          infoHash: cleanHash,
          deciChk: peerDeci,
          chk: peerDeci / 10,
          amountXno: deciChkToXno(peerDeci),
          amountRaw: peerRaw
        });
      }
    });
  } else if (nodesPoolDeciChk > 0) {
    if (split.mode === "LICENSED") {
      creatorDeciChk += nodesPoolDeciChk;
      nodesPoolDeciChk = 0;
    } else {
      theaterDeciChk += nodesPoolDeciChk;
      nodesPoolDeciChk = 0;
    }
  }

  const creatorRaw = deciChkToRawString(creatorDeciChk);
  const creatorAddr = normalizeNanoAddress(film.creatorWallet);
  if (
    split.mode === "LICENSED" &&
    safeParseRawBigInt(creatorRaw) >= MIN_RECIPIENT_RAW &&
    isValidNanoAddress(creatorAddr) &&
    creatorAddr !== normalizedSender
  ) {
    recipients.unshift({
      role: "CREATOR",
      address: creatorAddr,
      peerId: "creator",
      infoHash: cleanHash,
      deciChk: creatorDeciChk,
      chk: creatorDeciChk / 10,
      amountXno: deciChkToXno(creatorDeciChk),
      amountRaw: creatorRaw
    });
  }

  const theaterRaw = deciChkToRawString(theaterDeciChk);
  const theaterAddr = normalizeNanoAddress(NANO_CONFIG.theaterWallet);
  if (
    safeParseRawBigInt(theaterRaw) >= MIN_RECIPIENT_RAW &&
    isValidNanoAddress(theaterAddr) &&
    theaterAddr !== normalizedSender
  ) {
    recipients.push({
      role: "THEATER",
      address: theaterAddr,
      peerId: "theater",
      infoHash: cleanHash,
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
  if (!film || !session || session.autoSettlementDone || session.settlementInFlight) {
    return null;
  }

  const cleanHash = normalizeInfoHash(infoHash);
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
    infoHash: cleanHash,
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
        recipients,
        infoHash: cleanHash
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

    const cPct = Math.round((split.creator || 0) * 100);
    const nPct = Math.round((split.nodes || 0) * 100);
    const tPct = Math.round((split.theater || 0) * 100);
    const splitTag = split.mode === "LICENSED" ? `${cPct}/${nPct}/${tPct}` : `${nPct}/${tPct}`;

    const settledEntries = resolveTxHashesForRecipients(txHashes, recipients);
    const primaryHash =
      settledEntries.find((entry) => entry.txHash)?.txHash || "";

    if (txHashes) {
      dispatchRecipientReceipts(settledEntries, cleanHash);

      addLedgerEntry(
        `FUNCIÓN [${splitTag}]: ${film.title} (${formatChk(totalPaidChk, { compact: true })})`,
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
  if (!session) return;
  if (session.preAuthorizedEscrowXno > 0) {
    state.balance = roundExactXno(state.balance + session.preAuthorizedEscrowXno, 12);
    session.preAuthorizedEscrowXno = 0;
    session.preAuthorizedEscrowChk = 0;
    updateBalancesUI();
    saveSessionToStorage();
  }
}