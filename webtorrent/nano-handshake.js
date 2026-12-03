/* ========================================================================
   NANFLIX // 35MM — EXTENSIÓN WIRE BEP 10 PARA INTERCAMBIO DE BILLETERAS NANO
   ubicacion: nanflix-pwa/webtorrent/nano-handshake.js (NO BORRAR)
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";

export const EXTENSION_NAME = "nanflix_xno_wire";
const NANO_ADDRESS_REGEX = /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;
const HEX_40_REGEX = /^[0-9a-f]{40}$/i;

function normalizeNanoAddress(raw) {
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
  return NANO_ADDRESS_REGEX.test(normalized) ? normalized : "";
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
    return raw;
  }
  try {
    const text = new TextDecoder("utf-8").decode(raw);
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

/**
 * Crea una clase de extensión BEP-10 compatible con `wire.use(Extension)` en WebTorrent.
 * @param {() => string} getLocalNanoAddress - Callback que devuelve la cuenta nano_ activa
 * @param {(peerInfo: { peerId: string, wallet: string, wire: object }) => void} [onPeerWalletVerified]
 */
export function createNanoWireExtension(getLocalNanoAddress, onPeerWalletVerified) {
  function NanflixNanoExtension(wire) {
    this.wire = wire;
    const self = this;

    const localWallet = normalizeNanoAddress(getLocalNanoAddress?.());
    if (wire.extendedHandshake) {
      wire.extendedHandshake.nanflix_xno = localWallet || "";
    }

    // Helpers públicos en el wire para re-anunciar wallet o enviar recibos on-chain
    wire.nanflixAnnounceWallet = () => self._announceLocalWallet();
    wire.nanflixSendPaymentReceipt = (receipt) => self.sendPaymentReceipt(receipt);

    // Captura inmediata si el handshake extendido del peer llegó antes de wire.use()
    if (wire.peerExtendedHandshake?.nanflix_xno) {
      queueMicrotask(() => {
        self._registerVerifiedWallet(wire.peerExtendedHandshake.nanflix_xno);
        self._announceLocalWallet();
      });
    }
  }

  // Requerido por bittorrent-protocol en wire.use()
  NanflixNanoExtension.prototype.name = EXTENSION_NAME;

  NanflixNanoExtension.prototype._registerVerifiedWallet = function (rawWallet) {
    const wallet = normalizeNanoAddress(rawWallet);
    if (!wallet) return;

    const localWallet = normalizeNanoAddress(getLocalNanoAddress?.());
    if (localWallet && wallet === localWallet) return;
    if (this.wire.nanflixPeerWallet === wallet) return;

    const peerIdHex = normalizePeerIdHex(this.wire.peerId, this.wire.remoteAddress);

    this.wire.nanflixPeerWallet = wallet;
    this.wire.nanflixRemoteNano = wallet;
    this.wire.nanflixPeerIdHex = peerIdHex;

    NanFlixP2PLog.info(
      `Proyeccionista verificado en línea (${peerIdHex.slice(0, 10)}...): ${wallet.slice(0, 14)}...`
    );

    onPeerWalletVerified?.({
      peerId: peerIdHex,
      wallet,
      wire: this.wire
    });
  };

  NanflixNanoExtension.prototype._announceLocalWallet = function () {
    const localWallet = normalizeNanoAddress(getLocalNanoAddress?.());
    if (!localWallet || !this.wire?.extended) return;

    if (this.wire.extendedHandshake) {
      this.wire.extendedHandshake.nanflix_xno = localWallet;
    }

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "WALLET_ANNOUNCE",
          wallet: localWallet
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
    if (!cleanHash || !recipient || !this.wire?.extended) return false;

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({
          type: "NANO_PAYMENT_RECEIPT",
          txHash: cleanHash,
          infoHash: String(infoHash || "").trim().toLowerCase(),
          amountXno: Number(amountXno) || 0,
          recipientWallet: recipient
        })
      );
      this.wire.extended(EXTENSION_NAME, payload);
      return true;
    } catch (_) {
      return false;
    }
  };

  // Se dispara al recibir el handshake extendido BEP-10 del peer remoto
  NanflixNanoExtension.prototype.onExtendedHandshake = function (handshake) {
    if (handshake?.nanflix_xno) {
      this._registerVerifiedWallet(handshake.nanflix_xno);
    }
    this._announceLocalWallet();
  };

  // Se dispara al recibir un mensaje específico bajo el canal "nanflix_xno_wire"
  NanflixNanoExtension.prototype.onMessage = function (buf) {
    const msg = decodePayloadObject(buf);
    if (!msg) return;

    if ((msg.type === "WALLET_ANNOUNCE" || msg.type === "HANDSHAKE") && msg.wallet) {
      this._registerVerifiedWallet(msg.wallet);
    }
  };

  return NanflixNanoExtension;
}