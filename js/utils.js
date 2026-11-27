/* ========================================================================
   NANFLIX // 35MM — UTILIDADES DOM, FORMATO XNO/CHK Y CRIPTOGRAFÍA CLIENTE
   ubicacion: nanflix-pwa/js/utils.js(NO BORRAR)
   ======================================================================== */

import { NANO_CONFIG, CHK_CONFIG } from "./constants.js";

// Guardia global de compatibilidad: evita "Invalid seed length (64 bytes)"
// si cualquier módulo pasa una semilla legacy de 64 hex a wallet.fromSeed / wallet.accounts
(function patchNanocurrencyWebLegacyGuard() {
  const applyGuard = () => {
    const w = window.NanocurrencyWeb?.wallet;
    if (!w || w.__nanflixPatched) return;

    if (typeof w.fromSeed === "function" && typeof w.fromLegacySeed === "function") {
      const origFromSeed = w.fromSeed.bind(w);
      w.fromSeed = (seed, ...rest) => {
        if (typeof seed === "string" && /^[0-9a-fA-F]{64}$/.test(seed.trim())) {
          return w.fromLegacySeed(seed.trim(), ...rest);
        }
        return origFromSeed(seed, ...rest);
      };
    }

    if (typeof w.accounts === "function" && typeof w.legacyAccounts === "function") {
      const origAccounts = w.accounts.bind(w);
      w.accounts = (seed, ...rest) => {
        if (typeof seed === "string" && /^[0-9a-fA-F]{64}$/.test(seed.trim())) {
          return w.legacyAccounts(seed.trim(), ...rest);
        }
        return origAccounts(seed, ...rest);
      };
    }

    w.__nanflixPatched = true;
  };

  applyGuard();
  window.addEventListener("DOMContentLoaded", applyGuard, { once: true });
})();

const NANO_ADDRESS_REGEX = /^nano_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/;
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_128_REGEX = /^[0-9a-fA-F]{128}$/;

const RAW_PER_XNO = 10n ** 30n;
const RAW_PER_CHK = CHK_CONFIG?.rawPerChk || 10n ** 20n;
const CHKS_PER_XNO = CHK_CONFIG?.chksPerXno || 10_000_000_000;

let chkGradientSeq = 0;

/* ------------------------------------------------------------------------
   1. HELPERS DOM, ISOTIPO SVG Y FORMATEO DE INTERFAZ (XNO & CHK)
   ------------------------------------------------------------------------ */

export const $ = id => document.getElementById(id);

export const pad2 = num => String(num).padStart(2, "0");

/**
 * Renderiza el isotipo oficial de CHK (doble flecha en C + rombo central cian/esmeralda).
 */
export function renderChkIconSvg(size = 14) {
  chkGradientSeq += 1;
  const uid = `chkGrad_${size}_${chkGradientSeq}`;
  const cyan = CHK_CONFIG?.brandColors?.cyan || "#00F0FF";
  const emerald = CHK_CONFIG?.brandColors?.emerald || "#00E676";

  return `
    <svg class="chk-icon" width="${size}" height="${size}" viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="${uid}" x1="15%" y1="50%" x2="85%" y2="50%">
          <stop offset="0%" stop-color="${cyan}"/>
          <stop offset="100%" stop-color="${emerald}"/>
        </linearGradient>
      </defs>
      <polygon points="48,34 64,50 48,66 32,50" fill="url(#${uid})"/>
      <path d="M62 12 L84 30 L62 48 L62 37 L44 37 L27 50 L44 63 L62 63 L62 52 L84 70 L62 88 L62 76 L39 76 L13 50 L39 24 L62 24 Z" fill="url(#${uid})"/>
    </svg>
  `.trim();
}

export function xnoToChk(xnoAmount) {
  const num = Number(xnoAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * CHKS_PER_XNO);
}

export function chkToXno(chkAmount, decimals = 10) {
  const num = Number(chkAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Number((num / CHKS_PER_XNO).toFixed(decimals));
}

export function formatChk(chkAmount, { compact = false, withIcon = false } = {}) {
  const num = Number(chkAmount);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  let formatted;

  if (compact && Math.abs(safe) >= 1_000_000_000) {
    formatted = `${(safe / 1_000_000_000).toFixed(2)}B`;
  } else if (compact && Math.abs(safe) >= 1_000_000) {
    formatted = `${(safe / 1_000_000).toFixed(2)}M`;
  } else if (compact && Math.abs(safe) >= 10_000) {
    formatted = `${(safe / 1_000).toFixed(1)}K`;
  } else {
    formatted = safe.toLocaleString("es-ES");
  }

  const icon = withIcon ? `${renderChkIconSvg(13)} ` : "";
  return `${icon}${formatted} ${CHK_CONFIG?.symbol || "CHK"}`;
}

export function formatXno(amount, decimals = 4) {
  const num = Number(amount);
  const symbol = NANO_CONFIG?.symbol || "Ӿ";
  if (!Number.isFinite(num) || num <= 0) {
    return `${(0).toFixed(decimals)} ${symbol}`;
  }
  if (num < 0.0001) {
    return `${num.toFixed(6)} ${symbol}`;
  }
  return `${num.toFixed(decimals)} ${symbol}`;
}

/**
 * Formatea un monto XNO junto con su equivalente estético en CHK.
 * Ej: "1.00M CHK (0.0001 Ӿ)"
 */
export function formatChkWithXno(xnoAmount, { compactChk = true, xnoDecimals = 4 } = {}) {
  const chks = xnoToChk(xnoAmount);
  return `${formatChk(chks, { compact: compactChk })} (${formatXno(xnoAmount, xnoDecimals)})`;
}

export function isValidNanoAddress(addr) {
  if (typeof addr !== "string" || !NANO_ADDRESS_REGEX.test(addr)) return false;

  const nanoLib = getNanoCryptoLib();
  if (nanoLib?.tools?.validateAddress) {
    return nanoLib.tools.validateAddress(addr);
  }
  if (typeof nanoLib?.checkAddress === "function") {
    return nanoLib.checkAddress(addr);
  }
  return true;
}

export function shortenNano(addr) {
  if (!addr || typeof addr !== "string") return "SIN BILLETERA XNO";
  if (addr.length < 20) return addr;
  return `${addr.slice(0, 11)}...${addr.slice(-7)}`;
}

/* ------------------------------------------------------------------------
   2. CONVERSIÓN EXACTA XNO / CHK ↔ RAW (BIGINT 10^30 / 10^20 PARA RPC NANO)
   ------------------------------------------------------------------------ */

export function xnoToRaw(xnoAmount) {
  const str = String(xnoAmount ?? "0").trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new Error(`[NANFLIX XNO] Monto inválido para conversión a raw: ${xnoAmount}`);
  }
  const [whole, frac = ""] = str.split(".");
  const paddedFrac = frac.padEnd(30, "0").slice(0, 30);
  return (BigInt(whole) * RAW_PER_XNO + BigInt(paddedFrac)).toString();
}

export function rawToXno(rawAmount, decimals = 6) {
  const cleaned = String(rawAmount ?? "0").trim();
  if (!/^\d+$/.test(cleaned)) return 0;

  const raw = BigInt(cleaned);
  const whole = raw / RAW_PER_XNO;
  const remainder = raw % RAW_PER_XNO;
  const fracStr = remainder.toString().padStart(30, "0").slice(0, decimals);
  return Number(`${whole.toString()}.${fracStr}`);
}

export function chkToRaw(chkAmount) {
  const wholeChks = BigInt(Math.max(0, Math.round(Number(chkAmount) || 0)));
  return (wholeChks * RAW_PER_CHK).toString();
}

export function rawToChk(rawAmount) {
  const cleaned = String(rawAmount ?? "0").trim();
  if (!/^\d+$/.test(cleaned)) return 0;
  return Number(BigInt(cleaned) / RAW_PER_CHK);
}

/* ------------------------------------------------------------------------
   3. ENTROPÍA CSPRNG Y CRIPTOGRAFÍA REAL NANO (ED25519 / BLAKE2B)
   ------------------------------------------------------------------------ */

function getSecureRandomBytes(length) {
  if (!window.crypto?.getRandomValues) {
    throw new Error("[NANFLIX CRYPTO] Web Crypto API (CSPRNG) no disponible en este navegador.");
  }
  const bytes = new Uint8Array(length);
  window.crypto.getRandomValues(bytes);
  return bytes;
}

export function randomHex(length) {
  const bytes = getSecureRandomBytes(Math.ceil(length / 2));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, length)
    .toUpperCase();
}

export async function sha256Hex(message) {
  if (!window.crypto?.subtle) {
    throw new Error("[NANFLIX CRYPTO] Web Crypto SubtleDigest no disponible.");
  }
  const data = new TextEncoder().encode(message);
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer), b => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/**
 * Resuelve el namespace global expuesto por nanocurrency.min.js
 * (soporta tanto nanocurrency-web como nanocurrency standalone).
 */
function getNanoCryptoLib() {
  return window.NanocurrencyWeb || window.nanocurrency || null;
}

/**
 * Genera o restaura una billetera Nano (XNO) real mediante Ed25519 + Blake2b.
 * Soporta semillas BIP39 (128 hex), mnemónicos (24 palabras) y semillas legacy (64 hex).
 *
 * @param {string} [existingSeedOrMnemonic] - Semilla hex (64 o 128 chars) o frase de 24 palabras.
 * @param {number} [accountIndex=0] - Índice de derivación de cuenta.
 * @returns {{ seed: string, mnemonic: string, privateKey: string, publicKey: string, address: string }}
 */
export function deriveRealNanoWallet(existingSeedOrMnemonic = null, accountIndex = 0) {
  const nanoLib = getNanoCryptoLib();
  if (!nanoLib) {
    throw new Error("[NANFLIX CRYPTO] Librería nanocurrency.min.js no cargada en el contexto global.");
  }

  const input = typeof existingSeedOrMnemonic === "string"
    ? existingSeedOrMnemonic.trim()
    : "";

  // A. Soporte para nanocurrency-web (window.NanocurrencyWeb)
  if (nanoLib.wallet) {
    // Caso 1: Generación nueva estándar BIP39 (128 hex / 64 bytes + 24 palabras)
    if (!input) {
      const generated = nanoLib.wallet.generate();
      const account = accountIndex === 0
        ? generated.accounts[0]
        : nanoLib.wallet.accounts(generated.seed, accountIndex, accountIndex)[0];

      return {
        seed: generated.seed.toUpperCase(),
        mnemonic: generated.mnemonic || "",
        privateKey: account.privateKey,
        publicKey: account.publicKey,
        address: account.address
      };
    }

    // Caso 2: Restauración desde frase mnemónica BIP39 (palabras separadas por espacio)
    if (input.includes(" ") && typeof nanoLib.wallet.fromMnemonic === "function") {
      const restored = nanoLib.wallet.fromMnemonic(input.toLowerCase());
      const account = accountIndex === 0
        ? restored.accounts[0]
        : nanoLib.wallet.accounts(restored.seed, accountIndex, accountIndex)[0];

      return {
        seed: restored.seed.toUpperCase(),
        mnemonic: restored.mnemonic || input.toLowerCase(),
        privateKey: account.privateKey,
        publicKey: account.publicKey,
        address: account.address
      };
    }

    // Caso 3: Restauración desde semilla BIP39 de 128 caracteres hex (64 bytes)
    if (HEX_128_REGEX.test(input)) {
      const seed128 = input.toUpperCase();
      const [account] = nanoLib.wallet.accounts(seed128, accountIndex, accountIndex);
      return {
        seed: seed128,
        mnemonic: "",
        privateKey: account.privateKey,
        publicKey: account.publicKey,
        address: account.address
      };
    }

    // Caso 4: Restauración desde semilla Legacy de 64 caracteres hex (32 bytes)
    if (HEX_64_REGEX.test(input)) {
      const seed64 = input.toUpperCase();
      const account = typeof nanoLib.wallet.legacyAccounts === "function"
        ? nanoLib.wallet.legacyAccounts(seed64, accountIndex, accountIndex)[0]
        : nanoLib.wallet.fromLegacySeed(seed64).accounts[0];

      return {
        seed: seed64,
        mnemonic: "",
        privateKey: account.privateKey,
        publicKey: account.publicKey,
        address: account.address
      };
    }

    throw new Error(
      "[NANFLIX CRYPTO] Formato de semilla inválido: usa 64 hex (legacy), 128 hex (BIP39) o frase de 24 palabras."
    );
  }

  // B. Soporte para nanocurrency standalone (semillas de 64 hex / 32 bytes)
  if (
    typeof nanoLib.deriveSecretKey === "function" &&
    typeof nanoLib.derivePublicKey === "function" &&
    typeof nanoLib.deriveAddress === "function"
  ) {
    const seed = input ? input.toUpperCase() : randomHex(64);
    if (!HEX_64_REGEX.test(seed)) {
      throw new Error("[NANFLIX CRYPTO] La semilla Nano standalone debe tener exactamente 64 caracteres hexadecimales.");
    }
    const privateKey = nanoLib.deriveSecretKey(seed, accountIndex);
    const publicKey = nanoLib.derivePublicKey(privateKey);
    const address = nanoLib.deriveAddress(publicKey, { useNanoPrefix: true });

    return {
      seed,
      mnemonic: "",
      privateKey,
      publicKey,
      address
    };
  }

  throw new Error("[NANFLIX CRYPTO] API de derivación Ed25519 incompatible en nanocurrency.min.js.");
}

/* ------------------------------------------------------------------------
   4. PORTAPAPELES
   ------------------------------------------------------------------------ */

export async function copyToClipboard(text) {
  if (!text) return;

  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const helper = document.createElement("textarea");
  helper.value = text;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.appendChild(helper);
  helper.select();

  try {
    const ok = document.execCommand("copy");
    if (!ok) throw new Error("[NANFLIX UTILS] No se pudo copiar al portapapeles.");
  } finally {
    helper.remove();
  }
}