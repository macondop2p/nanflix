/* ========================================================================
   NANFLIX // 35MM — EXTENSIÓN WIRE BEP 10 (NANO XNO + CREDENCIAL PGP)
   ubicacion: nanflix-pwa/webtorrent/nano-handshake.js (NO BORRAR)
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";

export const EXTENSION_NAME = "nanflix_xno_wire";
const NANO_ADDRESS_REGEX = /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;
const PGP_FINGERPRINT_REGEX = /^[0-9A-F]{16,40}$/i;
const HEX_40_REGEX = /^[0-9a-f]{40}$/i;
const NANO_TX_HASH_REGEX = /^[0-9A-F]{64}$/i;

function decodeWireText(raw) {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "string") return raw.trim();
  if (raw instanceof Uint8Array || ArrayBuffer.isView(raw)) {
    return new TextDecoder("utf-8").decode(raw).trim();
  }
  return "";
}

export function normalizeNanoAddress(raw) {
  const str = decodeWireText(raw);
  if (!str) return "";
  const normalized = str.toLowerCase().replace(/^xrb_/, "nano_");
  return NANO_ADDRESS_REGEX.test(normalized) ? normalized : "";
}

export function normalizePgpFingerprint(raw) {
  const str = decodeWireText(raw);
  if (!str) return "";
  const clean = str.replace(/\s+/g, "").toUpperCase();
  return PGP_FINGERPRINT_REGEX.test(clean) ? clean : "";
}

function normalizePeerIdHex(rawPeerId, fallback = "") {
  if (!rawPeerId) return String(fallback || "").trim().toLowerCase();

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

  return String(fallback || "").trim().toLowerCase();
}

function decodePayloadObject(raw) {
  if (!raw) return null;
  if (typeof raw === "object" && !(raw instanceof Uint8Array) && !ArrayBuffer.isView(raw)) {
    return Array.isArray(raw) ? null : raw;
  }
  try {
    const text = new TextDecoder("utf-8").decode(raw).trim();
    const startIdx = text.indexOf("{");
    const endIdx = text.lastIndexOf("}");
    if (startIdx === -1 || endIdx <= startIdx) return null;
    const parsed = JSON.parse(text.slice(startIdx, endIdx + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (_) {
    return null;
  }
}

function readFallbackCredentialsFromSession() {
  if (typeof window === "undefined") {
    return { wallet: "", pgpFingerprint: "", trustState: "TRUST_ALLY" };
  }
  const appState = window.appState || {};
  const id = appState.identity || {};

  const rawWallet =
    id.activeNanoAddress ||
    id.nanoAddress ||
    id.wallet ||
    appState.activeNanoAddress ||
    appState.myWallet ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_nano_address") : "") ||
    "";

  const rawPgp =
    id.activePgpFingerprint ||
    id.sovereign?.pgpFingerprint ||
    id.pgpFingerprint ||
    appState.activePgpFingerprint ||
    appState.pgpFingerprint ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_pgp_fingerprint") : "") ||
    "";

  const trustState = String(id.trustState || appState.trustState || "TRUST_ALLY").trim();

  return {
    wallet: normalizeNanoAddress(rawWallet),
    pgpFingerprint: normalizePgpFingerprint(rawPgp),
    trustState
  };
}

/**
 * Crea una clase de extensión BEP-10 compatible con `wire.use(Extension)` en WebTorrent.
 * Soporta tanto callback de wallet string como proveedor completo `{ wallet, pgpFingerprint, trustState }`.
 */
export function createNanoWireExtension(getLocalIdentity, onPeerVerified) {
  function resolveLocalCredentials() {
    const fallback = readFallbackCredentialsFromSession();
    const raw = typeof getLocalIdentity === "function" ? getLocalIdentity() : null;

    if (raw && typeof raw === "object") {
      return {
        wallet: normalizeNanoAddress(raw.wallet || raw.nanoAddress) || fallback.wallet,
        pgpFingerprint: normalizePgpFingerprint(raw.pgpFingerprint) || fallback.pgpFingerprint,
        trustState: String(raw.trustState || fallback.trustState || "TRUST_ALLY").trim()
      };
    }

    const walletFromFn = normalizeNanoAddress(raw);
    return {
      wallet: walletFromFn || fallback.wallet,
      pgpFingerprint: fallback.pgpFingerprint,
      trustState: fallback.trustState
    };
  }

  function NanflixNanoExtension(wire) {
    this.wire = wire;
    const self = this;

    const extPayload = this.onHandshakeExtend();
    if (wire.extendedHandshake) {
      Object.assign(wire.extendedHandshake, extPayload);
    }

    wire.nanflixAnnounceCredentials = () => self._announceLocalCredentials();
    wire.nanflixAnnounceWallet = () => self._announceLocalCredentials();
    wire.nanflixSendPaymentReceipt = (receipt) => self.sendPaymentReceipt(receipt);

    if (wire.peerExtendedHandshake) {
      queueMicrotask(() => {
        self._ingestRemoteHandshake(wire.peerExtendedHandshake);
      });
    }
  }

  NanflixNanoExtension.prototype.name = EXTENSION_NAME;

  NanflixNanoExtension.prototype.onHandshakeExtend = function () {
    const { wallet, pgpFingerprint, trustState } = resolveLocalCredentials();
    return {
      nanflix_xno: wallet || "",
      ptqvi_trust: {
        pgpFingerprint: pgpFingerprint || "",
        trustState: trustState || "TRUST_ALLY"
      }
    };
  };

  NanflixNanoExtension.prototype._registerVerifiedPeer = function ({
    wallet: rawWallet,
    pgpFingerprint: rawFp,
    trustState: rawTrust
  } = {}) {
    const wallet = normalizeNanoAddress(rawWallet);
    const pgpFingerprint = normalizePgpFingerprint(rawFp);
    if (!wallet && !pgpFingerprint) return;

    const local = resolveLocalCredentials();
    if (local.wallet && wallet && wallet === local.wallet) return;

    const prevWallet = this.wire.nanflixPeerWallet || "";
    const prevFp = this.wire.nanflixPeerPgp || "";

    const nextWallet = wallet || prevWallet;
    const nextFp = pgpFingerprint || prevFp;
    const nextTrust = decodeWireText(rawTrust) || this.wire.nanflixPeerTrust || "TRUST_ALLY";

    if (nextWallet === prevWallet && nextFp === prevFp) return;

    const peerIdHex = normalizePeerIdHex(this.wire.peerId, this.wire.remoteAddress);
    const isDualVerified = Boolean(nextWallet && nextFp);

    this.wire.nanflixPeerWallet = nextWallet;
    this.wire.nanflixRemoteNano = nextWallet;
    this.wire.nanflixPeerPgp = nextFp;
    this.wire.nanflixPeerTrust = nextTrust;
    this.wire.nanflixDualVerified = isDualVerified;
    this.wire.nanflixPeerIdHex = peerIdHex;

    if (nextWallet) {
      NanFlixP2PLog.info(
        `Peer verificado (${peerIdHex.slice(0, 10)}...): ${nextWallet.slice(0, 14)}...` +
          (nextFp ? ` | PGP: ${nextFp.slice(-16)}` : " | PGP: PENDIENTE")
      );
    }

    onPeerVerified?.({
      peerId: peerIdHex,
      wallet: nextWallet,
      pgpFingerprint: nextFp,
      trustState: nextTrust,
      isDualVerified,
      wire: this.wire
    });
  };

  NanflixNanoExtension.prototype._ingestRemoteHandshake = function (handshake) {
    if (!handshake || typeof handshake !== "object") return;
    const remoteWallet = handshake.nanflix_xno ?? handshake.wallet;
    const remoteTrust =
      handshake.ptqvi_trust && typeof handshake.ptqvi_trust === "object"
        ? handshake.ptqvi_trust
        : {};

    this._registerVerifiedPeer({
      wallet: remoteWallet,
      pgpFingerprint: remoteTrust.pgpFingerprint ?? handshake.pgpFingerprint,
      trustState: remoteTrust.trustState
    });
  };

  NanflixNanoExtension.prototype._announceLocalCredentials = function () {
    const { wallet, pgpFingerprint, trustState } = resolveLocalCredentials();
    if ((!wallet && !pgpFingerprint) || !this.wire?.extended) return;

    if (this.wire.extendedHandshake) {
      this.wire.extendedHandshake.nanflix_xno = wallet || "";
      this.wire.extendedHandshake.ptqvi_trust = {
        pgpFingerprint: pgpFingerprint || "",
        trustState: trustState || "TRUST_ALLY"
      };
    }

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "WALLET_ANNOUNCE",
          wallet: wallet || "",
          pgpFingerprint: pgpFingerprint || "",
          trustState: trustState || "TRUST_ALLY"
        })
      );
      this.wire.extended(EXTENSION_NAME, payload);
    } catch (_) {
      // El peer remoto aún no anuncia soporte para la extensión
    }
  };

  NanflixNanoExtension.prototype.sendPaymentReceipt = function ({
    txHash,
    infoHash,
    amountXno,
    recipientWallet
  } = {}) {
    const cleanHash = String(txHash || "").trim().toUpperCase();
    const recipient = normalizeNanoAddress(recipientWallet || this.wire?.nanflixPeerWallet);
    const numericAmount = Number(amountXno);
    if (
      !NANO_TX_HASH_REGEX.test(cleanHash) ||
      !recipient ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      !this.wire?.extended
    ) {
      return false;
    }

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "NANO_PAYMENT_RECEIPT",
          txHash: cleanHash,
          infoHash: String(infoHash || "").trim().toLowerCase(),
          amountXno: numericAmount,
          recipientWallet: recipient
        })
      );
      this.wire.extended(EXTENSION_NAME, payload);
      return true;
    } catch (_) {
      return false;
    }
  };

  NanflixNanoExtension.prototype.onExtendedHandshake = function (handshake) {
    this._ingestRemoteHandshake(handshake);
  };

  NanflixNanoExtension.prototype.onMessage = function (buf) {
    const msg = decodePayloadObject(buf);
    if (!msg) return;

    if (msg.type === "NANO_PAYMENT_RECEIPT") {
      if (typeof document !== "undefined") {
        document.dispatchEvent(
          new CustomEvent("nanflix:payment-receipt", {
            detail: {
              txHash: String(msg.txHash || "").trim().toUpperCase(),
              infoHash: String(msg.infoHash || "").trim().toLowerCase(),
              amountXno: Number(msg.amountXno) || 0,
              recipientWallet: normalizeNanoAddress(msg.recipientWallet),
              peerId: normalizePeerIdHex(this.wire?.peerId, this.wire?.remoteAddress)
            }
          })
        );
      }
      return;
    }

    if (msg.type === "WALLET_ANNOUNCE" || msg.type === "HANDSHAKE" || msg.wallet || msg.pgpFingerprint) {
      this._registerVerifiedPeer({
        wallet: msg.wallet,
        pgpFingerprint: msg.pgpFingerprint,
        trustState: msg.trustState
      });
    }
  };

  return NanflixNanoExtension;
}