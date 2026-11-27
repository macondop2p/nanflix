/* ========================================================================
   NANFLIX // 35MM — EXTENSIÓN WIRE BEP 10 PARA INTERCAMBIO DE BILLETERAS NANO
   ubicacion: nanflix-pwa/webtorrent/nano-handshake.js(NO BORRAR)
   ======================================================================== */

import { NanFlixP2PLog } from "./console-logs.js";

export const EXTENSION_NAME = "nanflix_xno_wire";
const NANO_ADDRESS_REGEX = /^(?:nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;

function normalizeNanoAddress(raw) {
  if (!raw) return "";
  const str = typeof raw === "string" ? raw.trim() : new TextDecoder().decode(raw).trim();
  const normalized = str.toLowerCase().replace(/^xrb_/, "nano_");
  return NANO_ADDRESS_REGEX.test(normalized) ? normalized : "";
}

function decodePayloadObject(raw) {
  if (!raw) return null;
  if (typeof raw === "object" && !(raw instanceof Uint8Array)) {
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
 * @param {(peerInfo: { peerId: string, wallet: string }) => void} [onPeerWalletVerified]
 */
export function createNanoWireExtension(getLocalNanoAddress, onPeerWalletVerified) {
  function NanflixNanoExtension(wire) {
    this.wire = wire;

    const localWallet = normalizeNanoAddress(getLocalNanoAddress?.());
    if (wire.extendedHandshake) {
      wire.extendedHandshake.nanflix_xno = localWallet || "";
    }
  }

  // Requerido por bittorrent-protocol en wire.use()
  NanflixNanoExtension.prototype.name = EXTENSION_NAME;

  NanflixNanoExtension.prototype._registerVerifiedWallet = function (rawWallet) {
    const wallet = normalizeNanoAddress(rawWallet);
    if (!wallet || this.wire.nanflixPeerWallet === wallet) return;

    this.wire.nanflixPeerWallet = wallet;
    this.wire.nanflixRemoteNano = wallet;

    NanFlixP2PLog.info(`Proyeccionista verificado en línea: ${wallet.slice(0, 14)}...`);
    onPeerWalletVerified?.({
      peerId: String(this.wire.peerId || this.wire.remoteAddress || ""),
      wallet
    });
  };

  NanflixNanoExtension.prototype._announceLocalWallet = function () {
    const localWallet = normalizeNanoAddress(getLocalNanoAddress?.());
    if (!localWallet || !this.wire?.extended) return;

    try {
      const payload = new TextEncoder().encode(
        JSON.stringify({ type: "WALLET_ANNOUNCE", wallet: localWallet })
      );
      this.wire.extended(EXTENSION_NAME, payload);
    } catch (_) {
      // El peer remoto aún no anuncia soporte para la extensión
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
    if (msg?.type === "WALLET_ANNOUNCE" && msg.wallet) {
      this._registerVerifiedWallet(msg.wallet);
    }
  };

  return NanflixNanoExtension;
}