/* ========================================================================
   NANFLIX // 35MM — EXTENSIÓN WIRE BEP 10 (NANO XNO + CREDENCIAL PGP)
   ubicacion: nanflix-pwa/webtorrent/nano-handshake.js (NO BORRAR)
   ======================================================================== */

import { state } from "../js/state.js";
import { NanFlixP2PLog } from "./console-logs.js";

export const EXTENSION_NAME = "nanflix_xno_wire";
const NANO_ADDRESS_REGEX = /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;
const PGP_FINGERPRINT_REGEX = /^[0-9A-F]{16,40}$/i;
const HEX_40_REGEX = /^[0-9a-f]{40}$/i;
const NANO_TX_HASH_REGEX = /^[0-9A-F]{64}$/i;
const MAX_WIRE_PAYLOAD_BYTES = 4096;
const ALLOWED_TRUST_STATES = new Set(["TRUST_MINGUERO", "TRUST_ALLY", "TRUST_MITA"]);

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

function normalizeTrustState(raw, fallback = "TRUST_ALLY") {
  const clean = decodeWireText(raw).toUpperCase();
  return ALLOWED_TRUST_STATES.has(clean) ? clean : fallback;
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
  if (raw.byteLength > MAX_WIRE_PAYLOAD_BYTES) return null;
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

function readStoredSessionIdentity() {
  if (typeof localStorage === "undefined") return {};
  for (const key of ["nanflix_35mm_prod_session_v1", "nanflix_35mm_session_v1"]) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.identity && typeof parsed.identity === "object") {
        return parsed.identity;
      }
    } catch (_) {}
  }
  return {};
}

function readFallbackCredentialsFromSession() {
  const liveId = state?.identity || {};
  const appState = typeof window !== "undefined" ? window.appState || {} : {};
  const winId = appState.identity || {};
  const storedId = readStoredSessionIdentity();

  const rawWallet =
    liveId.activeNanoAddress ||
    liveId.nanoAddress ||
    liveId.wallet ||
    winId.activeNanoAddress ||
    winId.nanoAddress ||
    winId.wallet ||
    appState.activeNanoAddress ||
    appState.myWallet ||
    storedId.activeNanoAddress ||
    storedId.sovereign?.nanoAddress ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_nano_address") : "") ||
    "";

  const rawPgp =
    liveId.activePgpFingerprint ||
    liveId.sovereign?.pgpFingerprint ||
    liveId.pgpFingerprint ||
    winId.activePgpFingerprint ||
    winId.sovereign?.pgpFingerprint ||
    winId.pgpFingerprint ||
    appState.activePgpFingerprint ||
    appState.pgpFingerprint ||
    storedId.activePgpFingerprint ||
    storedId.sovereign?.pgpFingerprint ||
    (typeof localStorage !== "undefined" ? localStorage.getItem("nanflix_pgp_fingerprint") : "") ||
    "";

  const trustState = normalizeTrustState(
    liveId.trustState || winId.trustState || appState.trustState || storedId.trustState,
    "TRUST_ALLY"
  );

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
        trustState: normalizeTrustState(raw.trustState, fallback.trustState)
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
    this._infoHash = String(wire?.torrent?.infoHash || "").trim().toLowerCase();
    this._peerId = "";
    this._lastAnnouncedSig = "";
    const self = this;

    const extPayload = this.onHandshakeExtend();
    if (wire.extendedHandshake) {
      Object.assign(wire.extendedHandshake, extPayload);
    }

    wire.nanflixAnnounceCredentials = () => self._announceLocalCredentials(true);
    wire.nanflixAnnounceWallet = () => self._announceLocalCredentials(true);
    wire.nanflixSendPaymentReceipt = (receipt) => self.sendPaymentReceipt(receipt);

    if (typeof wire.once === "function") {
      wire.once("close", () => {
        self._lastAnnouncedSig = "";
        self.wire = null;
      });
    }

    if (wire.peerExtendedHandshake) {
      queueMicrotask(() => {
        if (!self.wire || self.wire.destroyed) return;
        self._ingestRemoteHandshake(wire.peerExtendedHandshake);
        if (wire.peerExtendedHandshake?.m?.[EXTENSION_NAME]) {
          self._announceLocalCredentials(false);
        }
      });
    }
  }

  NanflixNanoExtension.prototype.name = EXTENSION_NAME;

  NanflixNanoExtension.prototype.onHandshake = function (infoHash, peerId) {
    const cleanHash = String(infoHash || "").trim().toLowerCase();
    if (cleanHash) this._infoHash = cleanHash;
    const hexId = normalizePeerIdHex(peerId);
    if (hexId && this.wire) {
      this._peerId = hexId;
      this.wire.nanflixPeerIdHex = hexId;
    }
  };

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
    if (!this.wire || this.wire.destroyed) return;

    const wallet = normalizeNanoAddress(rawWallet);
    const pgpFingerprint = normalizePgpFingerprint(rawFp);
    if (!wallet && !pgpFingerprint) return;

    const local = resolveLocalCredentials();
    if (local.wallet && wallet && wallet === local.wallet) return;
    if (local.pgpFingerprint && pgpFingerprint && pgpFingerprint === local.pgpFingerprint) return;

    const prevWallet = this.wire.nanflixPeerWallet || "";
    const prevFp = this.wire.nanflixPeerPgp || "";

    const nextWallet = wallet || prevWallet;
    const nextFp = pgpFingerprint || prevFp;
    const nextTrust = normalizeTrustState(rawTrust, this.wire.nanflixPeerTrust || "TRUST_ALLY");

    if (nextWallet === prevWallet && nextFp === prevFp) return;

    const peerIdHex = normalizePeerIdHex(
      this.wire.peerId || this._peerId,
      this.wire.remoteAddress
    );
    const isDualVerified = Boolean(nextWallet && nextFp);

    this.wire.nanflixPeerWallet = nextWallet;
    this.wire.nanflixRemoteNano = nextWallet;
    this.wire.nanflixPeerPgp = nextFp;
    this.wire.nanflixPeerTrust = nextTrust;
    this.wire.nanflixDualVerified = isDualVerified;
    this.wire.nanflixPeerIdHex = peerIdHex;

    if (nextWallet || nextFp) {
      const walletLabel = nextWallet ? `${nextWallet.slice(0, 14)}...` : "XNO: PENDIENTE";
      NanFlixP2PLog.info(
        `Peer verificado (${peerIdHex.slice(0, 10)}...): ${walletLabel}` +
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

  NanflixNanoExtension.prototype._announceLocalCredentials = function (force = false) {
    const { wallet, pgpFingerprint, trustState } = resolveLocalCredentials();
    if ((!wallet && !pgpFingerprint) || !this.wire?.extended || this.wire?.destroyed) return;

    const sig = `${wallet}|${pgpFingerprint}|${trustState}`;
    if (!force && this._lastAnnouncedSig === sig) return;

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
      this._lastAnnouncedSig = sig;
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
      !this.wire?.extended ||
      this.wire?.destroyed
    ) {
      return false;
    }

    const resolvedHash = String(infoHash || this._infoHash || this.wire?.torrent?.infoHash || "")
      .trim()
      .toLowerCase();

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "NANO_PAYMENT_RECEIPT",
          txHash: cleanHash,
          infoHash: resolvedHash,
          amountXno: numericAmount,
          recipientWallet: recipient,
          destinatario: recipient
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
    if (handshake?.m?.[EXTENSION_NAME]) {
      this._announceLocalCredentials(false);
    }
  };

  NanflixNanoExtension.prototype.onMessage = function (buf) {
    const msg = decodePayloadObject(buf);
    if (!msg) return;

    if (msg.type === "NANO_PAYMENT_RECEIPT") {
      const cleanHash = decodeWireText(msg.txHash).toUpperCase();
      const numericAmount = Number(msg.amountXno);
      const recipient = normalizeNanoAddress(msg.recipientWallet ?? msg.destinatario);
      if (!NANO_TX_HASH_REGEX.test(cleanHash) || !Number.isFinite(numericAmount) || numericAmount <= 0) {
        return;
      }

      if (typeof document !== "undefined") {
        document.dispatchEvent(
          new CustomEvent("nanflix:payment-receipt", {
            detail: {
              txHash: cleanHash,
              infoHash: decodeWireText(msg.infoHash || this._infoHash).toLowerCase(),
              amountXno: numericAmount,
              recipientWallet: recipient,
              peerId: normalizePeerIdHex(
                this.wire?.peerId || this._peerId,
                this.wire?.remoteAddress
              )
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