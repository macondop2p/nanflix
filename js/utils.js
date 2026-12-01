/* ========================================================================
   NANFLIX // 35MM — UTILIDADES DOM, FORMATO XNO/CHK Y CRIPTOGRAFÍA CLIENTE
   ubicacion: nanflix-pwa/js/utils.js (NO BORRAR)
   ======================================================================== */

import { NANO_CONFIG, CHK_CONFIG } from "./constants.js";

// Guardia global de compatibilidad: evita "Invalid seed length (64 bytes)"
// si cualquier módulo pasa una semilla legacy de 64 hex a wallet.fromSeed / wallet.accounts
(function patchNanocurrencyWebLegacyGuard() {
  const applyGuard = () => {
    try {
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
    } catch (_) {
      // No bloquear la inicialización de la app si el objeto global aún no está listo
    }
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
  const safeSize = Math.max(8, Math.min(128, Number(size) || 14));
  const uid = `chkGrad_${safeSize}_${chkGradientSeq}`;
  const cyan = /^#[0-9a-fA-F]{6}$/.test(CHK_CONFIG?.brandColors?.cyan || "")
    ? CHK_CONFIG.brandColors.cyan
    : "#00F0FF";
  const emerald = /^#[0-9a-fA-F]{6}$/.test(CHK_CONFIG?.brandColors?.emerald || "")
    ? CHK_CONFIG.brandColors.emerald
    : "#00E676";

  return `
    <svg class="chk-icon" width="${safeSize}" height="${safeSize}" viewBox="0 0 100 100" fill="none" aria-hidden="true">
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

function expandScientificDecimal(value) {
  const str = String(value ?? "0").trim();
  if (/^\d+(\.\d+)?$/.test(str)) return str;

  const match = str.match(/^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  if (!match) return null;

  const whole = match[1];
  const frac = match[2] || "";
  const exp = parseInt(match[3], 10);
  const digits = whole + frac;
  const pointIndex = whole.length + exp;

  if (pointIndex <= 0) {
    return `0.${"0".repeat(Math.abs(pointIndex))}${digits}`;
  }
  if (pointIndex >= digits.length) {
    return `${digits}${"0".repeat(pointIndex - digits.length)}`;
  }
  return `${digits.slice(0, pointIndex)}.${digits.slice(pointIndex)}`;
}

export function xnoToChk(xnoAmount) {
  const num = Number(xnoAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;

  try {
    const raw = BigInt(xnoToRaw(num));
    const whole = raw / RAW_PER_CHK;
    const remainder = raw % RAW_PER_CHK;
    const rounded = remainder * 2n >= RAW_PER_CHK ? whole + 1n : whole;
    return rounded <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(rounded)
      : Number.MAX_SAFE_INTEGER;
  } catch {
    return Math.round(num * CHKS_PER_XNO);
  }
}

export function chkToXno(chkAmount, decimals = 10) {
  const num = Number(chkAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const raw = BigInt(Math.round(num)) * RAW_PER_CHK;
  return rawToXno(raw.toString(), decimals);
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
  if (num < 0.000001) {
    return `${num.toFixed(10).replace(/\.?0+$/, "")} ${symbol}`;
  }
  if (num < 0.0001) {
    return `${num.toFixed(6).replace(/\.?0+$/, "")} ${symbol}`;
  }
  return `${num.toFixed(decimals)} ${symbol}`;
}

/**
 * Formatea un monto XNO junto con su equivalente estético en CHK.
 * Ej: "1.00M CHK (0.0001 Ӿ)" o "851 CHK (0.0000000851 Ӿ)"
 */
export function formatChkWithXno(xnoAmount, { compactChk = true, xnoDecimals = 4 } = {}) {
  const chks = xnoToChk(xnoAmount);
  return `${formatChk(chks, { compact: compactChk })} (${formatXno(xnoAmount, xnoDecimals)})`;
}

export function normalizeNanoAddress(addr) {
  if (typeof addr !== "string") return "";
  return addr.trim().toLowerCase().replace(/^xrb_/, "nano_");
}

export function isValidNanoAddress(addr) {
  const normalized = normalizeNanoAddress(addr);
  if (!NANO_ADDRESS_REGEX.test(normalized)) return false;

  const nanoLib = getNanoCryptoLib();
  if (nanoLib?.tools?.validateAddress) {
    return nanoLib.tools.validateAddress(normalized);
  }
  if (typeof nanoLib?.checkAddress === "function") {
    return nanoLib.checkAddress(normalized);
  }
  return true;
}

export function shortenNano(addr) {
  const normalized = normalizeNanoAddress(addr);
  if (!normalized) return "SIN BILLETERA XNO";
  if (normalized.length < 20) return normalized;
  return `${normalized.slice(0, 11)}...${normalized.slice(-7)}`;
}

/* ------------------------------------------------------------------------
   2. CONVERSIÓN EXACTA XNO / CHK ↔ RAW (BIGINT 10^30 / 10^20 PARA RPC NANO)
   ------------------------------------------------------------------------ */

export function xnoToRaw(xnoAmount) {
  const expanded = expandScientificDecimal(xnoAmount);
  if (!expanded) {
    throw new Error(`[NANFLIX XNO] Monto inválido para conversión a raw: ${xnoAmount}`);
  }
  const [whole, frac = ""] = expanded.split(".");
  const paddedFrac = frac.padEnd(30, "0").slice(0, 30);
  return (BigInt(whole) * RAW_PER_XNO + BigInt(paddedFrac)).toString();
}

export function rawToXno(rawAmount, decimals = 10) {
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
  const chks = BigInt(cleaned) / RAW_PER_CHK;
  return chks <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(chks) : Number.MAX_SAFE_INTEGER;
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
 */
export function deriveRealNanoWallet(existingSeedOrMnemonic = null, accountIndex = 0) {
  const nanoLib = getNanoCryptoLib();
  if (!nanoLib) {
    throw new Error("[NANFLIX CRYPTO] Librería nanocurrency.min.js no cargada en el contexto global.");
  }

  const input = typeof existingSeedOrMnemonic === "string"
    ? existingSeedOrMnemonic.trim()
    : "";

  if (nanoLib.wallet) {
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
        address: normalizeNanoAddress(account.address)
      };
    }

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
        address: normalizeNanoAddress(account.address)
      };
    }

    if (HEX_128_REGEX.test(input)) {
      const seed128 = input.toUpperCase();
      const [account] = nanoLib.wallet.accounts(seed128, accountIndex, accountIndex);
      return {
        seed: seed128,
        mnemonic: "",
        privateKey: account.privateKey,
        publicKey: account.publicKey,
        address: normalizeNanoAddress(account.address)
      };
    }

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
        address: normalizeNanoAddress(account.address)
      };
    }

    throw new Error(
      "[NANFLIX CRYPTO] Formato de semilla inválido: usa 64 hex (legacy), 128 hex (BIP39) o frase de 24 palabras."
    );
  }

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
    const address = normalizeNanoAddress(
      nanoLib.deriveAddress(publicKey, { useNanoPrefix: true })
    );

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