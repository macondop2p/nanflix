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
const PGP_FINGERPRINT_REGEX = /^[0-9A-F]{16,40}$/i;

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

function normalizePgpFingerprint(raw) {
  if (!raw) return "";
  const clean = String(raw).replace(/\s+/g, "").toUpperCase();
  return PGP_FINGERPRINT_REGEX.test(clean) ? clean : "";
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
    return `${String(wire.remoteAddress).trim().toLowerCase()}:${wire.remotePort || 0}`;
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
      connected: true,
      wallet: "",
      pgpFingerprint: "",
      trustState: "TRUST_ALLY",
      isDualVerified: false,
      uploadedPieces: 0,
      downloadedPieces: 0,
      billableDownloadedPieces: 0,
      totalPieces: 0,
      wire: null
    });
  }
  return peersMap.get(key);
}

function readLocalIdentitySnapshot() {
  const id = state?.identity || {};
  const winId = (typeof window !== "undefined" && window.appState?.identity) || {};
  const storedWallet =
    typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_nano_address") : "";
  const storedPgp =
    typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_pgp_fingerprint") : "";

  const wallet = normalizeNanoWallet(
    id.activeNanoAddress ||
      id.nanoAddress ||
      id.wallet ||
      winId.activeNanoAddress ||
      winId.nanoAddress ||
      (typeof window !== "undefined" ? window.appState?.myWallet : "") ||
      storedWallet
  );

  const pgpFingerprint = normalizePgpFingerprint(
    id.activePgpFingerprint ||
      id.sovereign?.pgpFingerprint ||
      id.pgpFingerprint ||
      winId.activePgpFingerprint ||
      winId.sovereign?.pgpFingerprint ||
      storedPgp
  );

  const trustState = String(
    id.trustState || winId.trustState || "TRUST_ALLY"
  )
    .trim()
    .toUpperCase();

  return { wallet, pgpFingerprint, trustState };
}

function resolveExtensionConstructor(customExtension, getLocalIdentity, onPeerVerified) {
  if (
    typeof customExtension === "function" &&
    customExtension.prototype?.name === nanoHandshakeModule.EXTENSION_NAME
  ) {
    return customExtension;
  }

  const factory =
    nanoHandshakeModule.createNanoWireExtension ||
    nanoHandshakeModule.nanoWireExtension ||
    nanoHandshakeModule.default ||
    null;

  if (typeof factory === "function") {
    return factory(getLocalIdentity, onPeerVerified);
  }

  return typeof customExtension === "function" ? customExtension : null;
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
  const numBytes = Number(bytes);
  if (!hash || !key || !Number.isFinite(numBytes) || numBytes <= 0) return;

  const piecesDelta = numBytes / WIRE_CHUNK_BYTES;
  const entry = ensurePeerEntry(hash, key);
  if (!entry) return;

  entry.connected = true;
  const isMitaSanctioned = String(entry.trustState || "").toUpperCase() === "TRUST_MITA";

  if (direction === "upload") {
    entry.uploadedPieces += piecesDelta;
  } else {
    entry.downloadedPieces += piecesDelta;
    if (!isMitaSanctioned) {
      entry.billableDownloadedPieces = (entry.billableDownloadedPieces || 0) + piecesDelta;
    }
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
          billable: direction === "download" ? !isMitaSanctioned : true,
          wallet: entry.wallet || null,
          pgpFingerprint: entry.pgpFingerprint || null,
          trustState: entry.trustState || "TRUST_ALLY",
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

export function bindWireAccountingAndHandshake(torrent, customNanoWireExtension = null) {
  if (!torrent || torrent._nanflixAccountingBound) return;
  torrent._nanflixAccountingBound = true;

  const magnetCreator = extractCreatorWalletFromMagnet(torrent.magnetURI);

  const syncCreatorEntry = () => {
    const activeHash = normalizeInfoHash(torrent.infoHash);
    const resolvedCreator =
      magnetCreator || normalizeNanoWallet(state.activeFilm?.creatorWallet);

    if (resolvedCreator && activeHash) {
      const creatorEntry = ensurePeerEntry(activeHash, "creator");
      if (creatorEntry && !creatorEntry.wallet) {
        creatorEntry.wallet = resolvedCreator;
      }
    }
  };

  const applyPeerVerification = ({
    peerId,
    wallet,
    pgpFingerprint,
    trustState,
    wire
  } = {}) => {
    const activeHash = normalizeInfoHash(torrent.infoHash);
    const resolvedKey = normalizePeerKey(peerId || resolveWirePeerKey(wire));
    if (!activeHash || !resolvedKey) return;

    const entry = ensurePeerEntry(activeHash, resolvedKey);
    if (!entry) return;

    const prevWallet = entry.wallet;
    const prevPgp = entry.pgpFingerprint;

    if (wire && !entry.wire) {
      entry.wire = wire;
    }

    const validWallet = normalizeNanoWallet(
      wallet || wire?.nanflixPeerWallet || wire?.nanflixRemoteNano
    );
    if (validWallet) {
      entry.wallet = validWallet;
    }

    const validPgp = normalizePgpFingerprint(
      pgpFingerprint ||
        wire?.nanflixPeerPgp ||
        wire?.nanflixPeerPgpFingerprint ||
        wire?.ptqviRemotePgp
    );
    if (validPgp) {
      entry.pgpFingerprint = validPgp;
    }

    const rawTrust = String(trustState || wire?.nanflixPeerTrust || "").trim().toUpperCase();
    if (rawTrust) {
      entry.trustState = rawTrust;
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
            peerId: resolvedKey,
            wallet: entry.wallet || null,
            pgpFingerprint: entry.pgpFingerprint || null,
            trustState: entry.trustState,
            isDualVerified: entry.isDualVerified
          }
        })
      );
    }
  };

  const WireExtensionClass = resolveExtensionConstructor(
    customNanoWireExtension,
    readLocalIdentitySnapshot,
    applyPeerVerification
  );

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

    if (typeof WireExtensionClass === "function" && !wire._nanflixWireExtAttached) {
      wire._nanflixWireExtAttached = true;
      try {
        wire.use(WireExtensionClass);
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
            targetEntry.connected = tempEntry.connected;
            targetEntry.uploadedPieces += tempEntry.uploadedPieces;
            targetEntry.downloadedPieces += tempEntry.downloadedPieces;
            targetEntry.billableDownloadedPieces =
              (targetEntry.billableDownloadedPieces || 0) +
              (tempEntry.billableDownloadedPieces || 0);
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

      applyPeerVerification({
        peerId: currentPeerKey,
        wire
      });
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

      const activeHash = normalizeInfoHash(torrent.infoHash);
      const entry = activeHash ? torrentPeerRegistry.get(activeHash)?.get(currentPeerKey) : null;
      if (entry) {
        entry.connected = false;
        entry.wire = null;
      }
    });
  };

  if (Array.isArray(torrent.wires)) {
    torrent.wires.forEach(attachSingleWire);
  }
  torrent.on("wire", attachSingleWire);

  torrent.once?.("close", () => {
    torrent.removeListener?.("infoHash", syncCreatorEntry);
    torrent.removeListener?.("metadata", syncCreatorEntry);
    torrent.removeListener?.("wire", attachSingleWire);
    torrent._nanflixAccountingBound = false;
  });
}