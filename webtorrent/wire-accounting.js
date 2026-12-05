/* ========================================================================
   NANFLIX // 35MM — CONTABILIDAD DE PIEZAS (16 KB) Y HANDSHAKE NANO BEP 10
   ubicacion: nanflix-pwa/webtorrent/wire-accounting.js
   ======================================================================== */

import { state } from "../js/state.js";
import { isValidNanoAddress } from "../js/utils.js";
import { NanFlixP2PLog } from "./console-logs.js";
import { WIRE_CHUNK_BYTES, torrentPeerRegistry } from "./wt-client.js";
import * as nanoHandshakeModule from "./nano-handshake.js";

const HEX_40_REGEX = /^[0-9a-f]{40}$/i;

const DEFAULT_NANO_WIRE_EXTENSION =
  nanoHandshakeModule.createNanoWireExtension ||
  nanoHandshakeModule.nanoWireExtension ||
  nanoHandshakeModule.default ||
  null;

function normalizeInfoHash(infoHash) {
  return String(infoHash || "").trim().toLowerCase();
}

function normalizeNanoWallet(raw) {
  if (!raw) return "";
  let str = "";
  if (typeof raw === "string") {
    str = raw.trim();
  } else if (raw instanceof Uint8Array || ArrayBuffer.isView(raw)) {
    str = new TextDecoder("utf-8").decode(raw).trim();
  } else {
    str = String(raw).trim();
  }
  const normalized = str.toLowerCase().replace(/^xrb_/, "nano_");
  return isValidNanoAddress(normalized) ? normalized : "";
}

/**
 * Normaliza cualquier identificador de peer (40-hex, string 20-bytes o Uint8Array)
 * a formato canónico de 40 caracteres hexadecimales en minúsculas.
 */
export function normalizePeerKey(rawPeerId, fallbackKey = "") {
  if (!rawPeerId) return String(fallbackKey || "").trim().toLowerCase();

  if (typeof rawPeerId === "string") {
    const clean = rawPeerId.trim();
    if (HEX_40_REGEX.test(clean)) return clean.toLowerCase();
    if (clean.length === 20) {
      return Array.from(new TextEncoder().encode(clean))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
    return clean.toLowerCase();
  }

  if (rawPeerId instanceof Uint8Array || ArrayBuffer.isView(rawPeerId)) {
    const bytes = new Uint8Array(rawPeerId.buffer, rawPeerId.byteOffset, rawPeerId.byteLength);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  return String(fallbackKey || "").trim().toLowerCase();
}

function resolveWirePeerKey(wire, fallbackKey = "") {
  if (wire?.nanflixPeerIdHex) {
    return normalizePeerKey(wire.nanflixPeerIdHex, fallbackKey);
  }
  if (wire?.peerId) {
    return normalizePeerKey(wire.peerId, fallbackKey);
  }
  if (wire?.remoteAddress) {
    return `${wire.remoteAddress}:${wire.remotePort || 0}`;
  }
  return fallbackKey || `webrtc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function ensurePeerEntry(infoHash, peerKey) {
  const hash = normalizeInfoHash(infoHash);
  const key = normalizePeerKey(peerKey);
  if (!hash || !key) return null;

  if (!torrentPeerRegistry.has(hash)) {
    torrentPeerRegistry.set(hash, new Map());
  }

  const peersMap = torrentPeerRegistry.get(hash);
  if (!peersMap.has(key)) {
    peersMap.set(key, {
      peerId: key,
      wallet: "",
      pgpFingerprint: "",
      trustState: "TRUST_ALLY",
      isDualVerified: false,
      uploadedPieces: 0,
      downloadedPieces: 0,
      totalPieces: 0,
      wire: null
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
  const key = normalizePeerKey(peerId);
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

  if (typeof document !== "undefined") {
    document.dispatchEvent(
      new CustomEvent("nanflix:p2p-chunk", {
        detail: {
          infoHash: hash,
          peerId: key,
          direction,
          piecesDelta,
          wallet: entry.wallet || null,
          pgpFingerprint: entry.pgpFingerprint || null,
          isDualVerified: Boolean(entry.isDualVerified)
        }
      })
    );
  }
}

export function registerPeerWalletInRegistry(infoHash, peerId, wallet, wireRef = null) {
  const hash = normalizeInfoHash(infoHash);
  const key = normalizePeerKey(peerId);
  const validWallet = normalizeNanoWallet(wallet);
  if (!hash || !key || !validWallet) return;

  const entry = ensurePeerEntry(hash, key);
  if (entry) {
    entry.wallet = validWallet;
    entry.isDualVerified = Boolean(entry.wallet && entry.pgpFingerprint);
    if (wireRef) {
      entry.wire = wireRef;
    }
  }
}

export function bindWireAccountingAndHandshake(
  torrent,
  nanoWireExtension = DEFAULT_NANO_WIRE_EXTENSION
) {
  if (!torrent || torrent._nanflixAccountingBound) return;
  torrent._nanflixAccountingBound = true;

  const embeddedCreator =
    extractCreatorWalletFromMagnet(torrent.magnetURI) ||
    normalizeNanoWallet(state.activeFilm?.creatorWallet);

  const syncCreatorEntry = () => {
    const activeHash = normalizeInfoHash(torrent.infoHash);
    if (embeddedCreator && activeHash) {
      const creatorEntry = ensurePeerEntry(activeHash, "creator");
      if (creatorEntry && !creatorEntry.wallet) {
        creatorEntry.wallet = embeddedCreator;
      }
    }
  };

  syncCreatorEntry();
  torrent.on?.("infoHash", syncCreatorEntry);
  torrent.on?.("metadata", syncCreatorEntry);

  const attachSingleWire = (wire) => {
    if (!wire || wire._nanflixWireBound) return;
    wire._nanflixWireBound = true;

    // Blindaje: evitar que propiedades externas rompan Wire.prototype.interested()
    if (typeof wire.interested !== "function") {
      const protoInterested = Object.getPrototypeOf(wire)?.interested;
      if (typeof protoInterested === "function") {
        wire.interested = protoInterested.bind(wire);
      }
    }

    if (typeof nanoWireExtension === "function" && !wire._nanflixWireExtAttached) {
      wire._nanflixWireExtAttached = true;
      try {
        wire.use(nanoWireExtension);
      } catch (extErr) {
        NanFlixP2PLog.warn("No se pudo registrar extensión BEP-10 en wire:", extErr.message);
      }
    }

    let currentPeerKey = resolveWirePeerKey(wire);

    const syncCanonicalPeerKey = () => {
      syncCreatorEntry();
      const resolved = resolveWirePeerKey(wire, currentPeerKey);
      const activeHash = normalizeInfoHash(torrent.infoHash);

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
            if (!targetEntry.pgpFingerprint && tempEntry.pgpFingerprint) {
              targetEntry.pgpFingerprint = tempEntry.pgpFingerprint;
            }
            if (tempEntry.trustState && targetEntry.trustState === "TRUST_ALLY") {
              targetEntry.trustState = tempEntry.trustState;
            }
            targetEntry.isDualVerified = Boolean(
              targetEntry.wallet && targetEntry.pgpFingerprint
            );
            if (!targetEntry.wire && tempEntry.wire) {
              targetEntry.wire = tempEntry.wire;
            }
          }
          peersMap.delete(currentPeerKey);
        }
      }
      currentPeerKey = resolved;

      if (activeHash) {
        const entry = ensurePeerEntry(activeHash, currentPeerKey);
        if (!entry) return;

        const prevWallet = entry.wallet;
        const prevPgp = entry.pgpFingerprint;

        if (!entry.wire) {
          entry.wire = wire;
        }
        const knownWallet = wire.nanflixPeerWallet || wire.nanflixRemoteNano;
        if (knownWallet) {
          registerPeerWalletInRegistry(activeHash, currentPeerKey, knownWallet, wire);
        }
        const knownPgp =
          wire.nanflixPeerPgp || wire.nanflixPeerPgpFingerprint || wire.ptqviRemotePgp;
        if (knownPgp && !entry.pgpFingerprint) {
          entry.pgpFingerprint = String(knownPgp).trim().toUpperCase();
        }
        if (wire.nanflixPeerTrust) {
          entry.trustState = String(wire.nanflixPeerTrust).trim();
        }
        entry.isDualVerified = Boolean(entry.wallet && entry.pgpFingerprint);

        if (
          typeof document !== "undefined" &&
          (entry.wallet !== prevWallet || entry.pgpFingerprint !== prevPgp)
        ) {
          document.dispatchEvent(
            new CustomEvent("nanflix:peer-verified", {
              detail: {
                infoHash: activeHash,
                peerId: currentPeerKey,
                wallet: entry.wallet || null,
                pgpFingerprint: entry.pgpFingerprint || null,
                trustState: entry.trustState,
                isDualVerified: entry.isDualVerified
              }
            })
          );
        }
      }
    };

    const onUpload = (bytes) => {
      syncCanonicalPeerKey();
      recordPeerChunkActivity(torrent.infoHash, currentPeerKey, "upload", bytes);
    };

    const onDownload = (bytes) => {
      syncCanonicalPeerKey();
      recordPeerChunkActivity(torrent.infoHash, currentPeerKey, "download", bytes);
    };

    syncCanonicalPeerKey();

    wire.on("handshake", syncCanonicalPeerKey);
    wire.on("extended", syncCanonicalPeerKey);
    wire.on("upload", onUpload);
    wire.on("download", onDownload);

    wire.once("close", () => {
      wire.removeListener("handshake", syncCanonicalPeerKey);
      wire.removeListener("extended", syncCanonicalPeerKey);
      wire.removeListener("upload", onUpload);
      wire.removeListener("download", onDownload);
      wire._nanflixWireBound = false;
    });
  };

  if (Array.isArray(torrent.wires)) {
    torrent.wires.forEach(attachSingleWire);
  }
  torrent.on("wire", attachSingleWire);
}