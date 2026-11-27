/* ========================================================================
   NANFLIX // 35MM — CONTABILIDAD DE PIEZAS (16 KB) Y HANDSHAKE NANO BEP 10
   ubicacion: nanflix-pwa/webtorrent/wire-accounting.js
   ======================================================================== */

import { state } from "../js/state.js";
import { isValidNanoAddress } from "../js/utils.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { WIRE_CHUNK_BYTES, torrentPeerRegistry } from "./wt-client.js";

function normalizeInfoHash(infoHash) {
  return String(infoHash || "").trim().toLowerCase();
}

function normalizeNanoWallet(raw) {
  if (!raw) return "";
  const normalized = String(raw).trim().toLowerCase().replace(/^xrb_/, "nano_");
  return isValidNanoAddress(normalized) ? normalized : "";
}

function resolveWirePeerKey(wire, fallbackKey = "") {
  if (wire?.peerId) {
    return typeof wire.peerId === "string"
      ? wire.peerId
      : Array.from(wire.peerId, b => b.toString(16).padStart(2, "0")).join("");
  }
  if (wire?.remoteAddress) {
    return `${wire.remoteAddress}:${wire.remotePort || 0}`;
  }
  return fallbackKey || `webrtc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function ensurePeerEntry(infoHash, peerKey) {
  const hash = normalizeInfoHash(infoHash);
  const key = String(peerKey || "").trim();
  if (!hash || !key) return null;

  if (!torrentPeerRegistry.has(hash)) {
    torrentPeerRegistry.set(hash, new Map());
  }

  const peersMap = torrentPeerRegistry.get(hash);
  if (!peersMap.has(key)) {
    peersMap.set(key, {
      wallet: "",
      uploadedPieces: 0,
      downloadedPieces: 0,
      totalPieces: 0
    });
  }
  return peersMap.get(key);
}

export function extractCreatorWalletFromMagnet(magnetURI) {
  try {
    const raw = String(magnetURI || "");
    const decoded = raw.includes("%") ? decodeURIComponent(raw) : raw;
    const match = decoded.match(
      /(?:creator_wallet=|creator=)((?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59})/i
    );
    if (!match) return null;
    return normalizeNanoWallet(match[1]) || null;
  } catch (_) {
    return null;
  }
}

export function recordPeerChunkActivity(infoHash, peerId, direction, bytes) {
  const hash = normalizeInfoHash(infoHash);
  const key = String(peerId || "").trim();
  if (!hash || !key || !bytes || bytes <= 0) return;

  const piecesDelta = bytes / WIRE_CHUNK_BYTES;
  const entry = ensurePeerEntry(hash, key);
  if (!entry) return;

  if (direction === "upload") {
    entry.uploadedPieces += piecesDelta;
  } else {
    entry.downloadedPieces += piecesDelta;
  }
  entry.totalPieces = entry.uploadedPieces + entry.downloadedPieces;

  if (!state.p2pMetrics) {
    state.p2pMetrics = { uploadedPieces: 0, downloadedPieces: 0 };
  }
  if (direction === "upload") {
    state.p2pMetrics.uploadedPieces += piecesDelta;
  } else {
    state.p2pMetrics.downloadedPieces += piecesDelta;
  }

  document.dispatchEvent(
    new CustomEvent("nanflix:p2p-chunk", {
      detail: {
        infoHash: hash,
        peerId: key,
        direction,
        piecesDelta,
        wallet: entry.wallet || null
      }
    })
  );
}

export function registerPeerWalletInRegistry(infoHash, peerId, wallet) {
  const hash = normalizeInfoHash(infoHash);
  const key = String(peerId || "").trim();
  const validWallet = normalizeNanoWallet(wallet);
  if (!hash || !key || !validWallet) return;

  // Crear la entrada si el handshake BEP-10 llegó antes que el primer bloque de datos
  const entry = ensurePeerEntry(hash, key);
  if (entry) {
    entry.wallet = validWallet;
  }
}

export function bindWireAccountingAndHandshake(torrent, nanoWireExtension) {
  if (!torrent || torrent._nanflixAccountingBound) return;
  torrent._nanflixAccountingBound = true;

  const torrentHash = normalizeInfoHash(torrent.infoHash);
  const embeddedCreator = extractCreatorWalletFromMagnet(torrent.magnetURI);

  if (embeddedCreator && torrentHash) {
    const creatorEntry = ensurePeerEntry(torrentHash, "creator");
    if (creatorEntry && !creatorEntry.wallet) {
      creatorEntry.wallet = embeddedCreator;
    }
  }

  const attachSingleWire = wire => {
    if (!wire || wire._nanflixWireBound) return;
    wire._nanflixWireBound = true;

    // Blindaje: evitar que propiedades externas rompan Wire.prototype.interested()
    if (typeof wire.interested !== "function") {
      const protoInterested = Object.getPrototypeOf(wire)?.interested;
      if (typeof protoInterested === "function") {
        wire.interested = protoInterested.bind(wire);
      }
    }

    if (typeof nanoWireExtension === "function") {
      try {
        wire.use(nanoWireExtension);
      } catch (extErr) {
        NanFlixP2PLog.warn("No se pudo registrar extensión BEP-10 en wire:", extErr.message);
      }
    }

    let currentPeerKey = resolveWirePeerKey(wire);

    // Si el handshake BitTorrent llega después de attachSingleWire, migrar la llave temporal al peerId definitivo
    const syncCanonicalPeerKey = () => {
      const resolved = resolveWirePeerKey(wire, currentPeerKey);
      const activeHash = normalizeInfoHash(torrent.infoHash || torrentHash);
      if (resolved !== currentPeerKey && activeHash) {
        const peersMap = torrentPeerRegistry.get(activeHash);
        const tempEntry = peersMap?.get(currentPeerKey);
        if (tempEntry) {
          const targetEntry = ensurePeerEntry(activeHash, resolved);
          if (targetEntry) {
            targetEntry.uploadedPieces += tempEntry.uploadedPieces;
            targetEntry.downloadedPieces += tempEntry.downloadedPieces;
            targetEntry.totalPieces = targetEntry.uploadedPieces + targetEntry.downloadedPieces;
            if (!targetEntry.wallet && tempEntry.wallet) {
              targetEntry.wallet = tempEntry.wallet;
            }
          }
          peersMap.delete(currentPeerKey);
        }
      }
      currentPeerKey = resolved;

      const knownWallet = wire.nanflixPeerWallet || wire.nanflixRemoteNano;
      if (knownWallet && activeHash) {
        registerPeerWalletInRegistry(activeHash, currentPeerKey, knownWallet);
      }
    };

    wire.on("handshake", syncCanonicalPeerKey);

    wire.on("upload", bytes => {
      syncCanonicalPeerKey();
      recordPeerChunkActivity(torrent.infoHash || torrentHash, currentPeerKey, "upload", bytes);
    });

    wire.on("download", bytes => {
      syncCanonicalPeerKey();
      recordPeerChunkActivity(torrent.infoHash || torrentHash, currentPeerKey, "download", bytes);
    });

    wire.once("close", () => {
      wire.removeListener("handshake", syncCanonicalPeerKey);
      wire._nanflixWireBound = false;
    });
  };

  if (Array.isArray(torrent.wires)) {
    torrent.wires.forEach(attachSingleWire);
  }
  torrent.on("wire", attachSingleWire);
}