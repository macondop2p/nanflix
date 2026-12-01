/* ========================================================================
   NANFLIX // 35MM — BILLETERA OPERATIVA NANO (XNO) Y FIRMA DE BLOQUES ADMIN
   ubicacion: nanflix-admin/js/admin-wallet.js
   ======================================================================== */

import { logAdmin, isValidNanoAddress } from "./utils.js";
import { getRuntimeSettings } from "./settings-store.js";

const SESSION_SEED_KEY = "nanflix_admin_nano_seed";
const SESSION_KEYTYPE_KEY = "nanflix_admin_nano_keytype"; // "seed" | "privateKey"
const SESSION_INDEX_KEY = "nanflix_admin_nano_index";
const LOCAL_ADDR_KEY = "nanflix_admin_nano_addr";

const FALLBACK_RPC_ENDPOINTS = Object.freeze([
  "https://rpc.nano.to",
  "https://nano.app/api/rpc",
  "https://nodes.nanolify.com/0"
]);

const LOGICAL_RPC_ERROR_REGEX =
  /^(Account not found|Insufficient balance|Fork|Old block|Gap previous block|Invalid signature|Invalid work|Block is invalid|Bad account number)/i;

const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_128_REGEX = /^[0-9a-fA-F]{128}$/;
const LOG_TAG = "[NANFLIX ADMIN // WALLET]";

let sendLockPromise = Promise.resolve();

function logWallet(level, message, { ui = false, meta = null } = {}) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
  if (ui) {
    logAdmin(message);
  }
}

function shortAddr(addr) {
  const str = String(addr || "");
  return str.length >= 18 ? `${str.slice(0, 12)}...${str.slice(-6)}` : str;
}

function normalizeNanoAddress(addr) {
  return String(addr || "").trim().toLowerCase().replace(/^xrb_/, "nano_");
}

function normalizeAccountIndex(idx) {
  const parsed = Number.parseInt(String(idx ?? "0"), 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 1000 ? parsed : 0;
}

function isStrictAdminNanoAddress(addr) {
  const normalized = normalizeNanoAddress(addr);
  if (!isValidNanoAddress(normalized)) return false;
  const nanoLib = getNanoCryptoLib();
  if (typeof nanoLib?.tools?.validateAddress === "function") {
    return nanoLib.tools.validateAddress(normalized);
  }
  if (typeof nanoLib?.checkAddress === "function") {
    return nanoLib.checkAddress(normalized);
  }
  return true;
}

/* ------------------------------------------------------------------------
   1. DETECCIÓN DE LIBRERÍA CRIPTOGRÁFICA Y CONVERSIÓN EXACTA RAW (10^30)
   ------------------------------------------------------------------------ */

function getNanoCryptoLib() {
  if (typeof window !== "undefined") {
    if (window.NanocurrencyWeb) return window.NanocurrencyWeb;
    if (window.nanocurrency) return window.nanocurrency;
    if (window.NanoCurrency) return window.NanoCurrency;
  }
  return null;
}

/**
 * Convierte un monto decimal en XNO (number o string) a BigInt RAW exacto (1 XNO = 10^30 RAW)
 * sin errores de coma flotante ni notación científica.
 */
export function xnoToRawBigInt(amountXno) {
  if (amountXno === null || amountXno === undefined) return 0n;
  let str = String(amountXno).trim();
  if (!str) return 0n;

  if (/e/i.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0) return 0n;
    str = num.toFixed(30);
  }

  if (!/^\d+(?:\.\d+)?$/.test(str)) return 0n;
  const [whole, frac = ""] = str.split(".");
  return BigInt(whole + frac.padEnd(30, "0").slice(0, 30));
}

export function rawToXnoNumber(rawStr, decimals = 6) {
  try {
    const raw = BigInt(String(rawStr || "0"));
    if (raw <= 0n) return 0;
    const padded = raw.toString().padStart(31, "0");
    const whole = padded.slice(0, -30);
    const frac = padded.slice(-30);
    return Number(Number(`${whole}.${frac}`).toFixed(decimals));
  } catch {
    return 0;
  }
}

/* ------------------------------------------------------------------------
   2. DERIVACIÓN DE LLAVES ED25519 / BLAKE2B (64 HEX, 128 HEX, MNEMÓNICO O PK)
   ------------------------------------------------------------------------ */

/**
 * Deriva dirección pública y llave privada desde semilla legacy (64 hex),
 * semilla BIP39 (128 hex), frase mnemónica de 24 palabras o clave privada directa (64 hex).
 */
export function deriveAdminNanoAccount(seedOrMnemonic, accountIndex = 0, { keyType = "seed" } = {}) {
  const nanoLib = getNanoCryptoLib();
  if (!nanoLib) {
    logWallet("error", "Librería nanocurrency.min.js no detectada en window.");
    throw new Error("Librería nanocurrency.min.js no cargada en nanflix-admin.");
  }

  const input = String(seedOrMnemonic || "").trim();
  if (!input) {
    logWallet("warn", "Intento de derivación con credencial Nano vacía.");
    throw new Error("Semilla, clave privada o frase mnemónica vacía.");
  }

  const safeIndex = normalizeAccountIndex(accountIndex);

  // Caso especial: llave privada Ed25519 directa de 64 caracteres hex
  if (keyType === "privateKey") {
    if (!HEX_64_REGEX.test(input)) {
      throw new Error("La clave privada Nano debe tener exactamente 64 caracteres hexadecimales.");
    }
    const privateKey = input.toUpperCase();
    if (typeof nanoLib.derivePublicKey === "function" && typeof nanoLib.deriveAddress === "function") {
      const publicKey = nanoLib.derivePublicKey(privateKey);
      const address = normalizeNanoAddress(nanoLib.deriveAddress(publicKey, { useNanoPrefix: true }));
      logWallet("debug", `Cuenta derivada vía Clave Privada directa: ${shortAddr(address)}`);
      return { seed: privateKey, keyType: "privateKey", accountIndex: 0, privateKey, publicKey, address };
    }
    if (nanoLib.tools?.publicKey && nanoLib.tools?.address) {
      const publicKey = nanoLib.tools.publicKey(privateKey);
      const address = normalizeNanoAddress(nanoLib.tools.address(publicKey));
      logWallet("debug", `Cuenta derivada vía Clave Privada directa (tools): ${shortAddr(address)}`);
      return { seed: privateKey, keyType: "privateKey", accountIndex: 0, privateKey, publicKey, address };
    }
    throw new Error("La librería Nano cargada no soporta derivación desde clave privada directa.");
  }

  // Soporte para nanocurrency-web (window.NanocurrencyWeb)
  if (nanoLib.wallet) {
    if (input.includes(" ") && typeof nanoLib.wallet.fromMnemonic === "function") {
      const restored = nanoLib.wallet.fromMnemonic(input.toLowerCase());
      const acc = safeIndex === 0
        ? restored.accounts[0]
        : nanoLib.wallet.accounts(restored.seed, safeIndex, safeIndex)[0];
      const address = normalizeNanoAddress(acc.address);
      logWallet("debug", `Cuenta derivada vía BIP39 Mnemónico (idx ${safeIndex}): ${shortAddr(address)}`);
      return {
        seed: restored.seed.toUpperCase(),
        keyType: "seed",
        accountIndex: safeIndex,
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address
      };
    }

    if (HEX_128_REGEX.test(input)) {
      const seed128 = input.toUpperCase();
      const [acc] = nanoLib.wallet.accounts(seed128, safeIndex, safeIndex);
      const address = normalizeNanoAddress(acc.address);
      logWallet("debug", `Cuenta derivada vía BIP39 Seed 128-hex (idx ${safeIndex}): ${shortAddr(address)}`);
      return {
        seed: seed128,
        keyType: "seed",
        accountIndex: safeIndex,
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address
      };
    }

    if (HEX_64_REGEX.test(input)) {
      const seed64 = input.toUpperCase();
      const acc = typeof nanoLib.wallet.legacyAccounts === "function"
        ? nanoLib.wallet.legacyAccounts(seed64, safeIndex, safeIndex)[0]
        : nanoLib.wallet.fromLegacySeed(seed64).accounts[0];
      const address = normalizeNanoAddress(acc.address);
      logWallet("debug", `Cuenta derivada vía Legacy Seed 64-hex (idx ${safeIndex}): ${shortAddr(address)}`);
      return {
        seed: seed64,
        keyType: "seed",
        accountIndex: safeIndex,
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address
      };
    }
  }

  // Soporte para nanocurrency standalone (window.nanocurrency)
  if (HEX_64_REGEX.test(input) && typeof nanoLib.deriveSecretKey === "function") {
    const seed64 = input.toUpperCase();
    const privateKey = nanoLib.deriveSecretKey(seed64, safeIndex);
    const publicKey = nanoLib.derivePublicKey(privateKey);
    const address = normalizeNanoAddress(nanoLib.deriveAddress(publicKey, { useNanoPrefix: true }));
    logWallet("debug", `Cuenta derivada vía nanocurrency standalone (idx ${safeIndex}): ${shortAddr(address)}`);
    return { seed: seed64, keyType: "seed", accountIndex: safeIndex, privateKey, publicKey, address };
  }

  logWallet("warn", "Formato de credencial rechazado (no coincide con 64-hex, 128-hex ni 24 palabras).");
  throw new Error("Formato de semilla Nano inválido (usa 64 hex, 128 hex o 24 palabras).");
}

/**
 * Guarda la credencial operativa en sessionStorage (volátil hasta cerrar pestaña)
 * y su dirección derivada en localStorage.
 */
export function unlockAdminNanoWalletInSession(seedOrMnemonic, accountIndex = 0, options = {}) {
  const keyType = options.keyType === "privateKey" ? "privateKey" : "seed";
  const safeIndex = normalizeAccountIndex(accountIndex);
  const derived = deriveAdminNanoAccount(seedOrMnemonic, safeIndex, { keyType });

  sessionStorage.setItem(SESSION_SEED_KEY, derived.seed);
  sessionStorage.setItem(SESSION_KEYTYPE_KEY, derived.keyType);
  sessionStorage.setItem(SESSION_INDEX_KEY, String(derived.accountIndex));
  localStorage.setItem(LOCAL_ADDR_KEY, derived.address);

  // Soltar referencia de llave privada en memoria
  derived.privateKey = null;

  logWallet(
    "info",
    `Billetera operativa Nano desbloqueada en sesión: ${shortAddr(derived.address)} (idx ${derived.accountIndex})`,
    { ui: true, meta: { address: derived.address, accountIndex: derived.accountIndex, keyType: derived.keyType } }
  );
  return { address: derived.address, publicKey: derived.publicKey, accountIndex: derived.accountIndex };
}

export function lockAdminNanoWalletSession() {
  sessionStorage.removeItem(SESSION_SEED_KEY);
  sessionStorage.removeItem(SESSION_KEYTYPE_KEY);
  sessionStorage.removeItem(SESSION_INDEX_KEY);
  logWallet("info", "Credencial Nano operativa eliminada de la sesión.", { ui: true });
}

export function isAdminWalletUnlocked() {
  return Boolean(sessionStorage.getItem(SESSION_SEED_KEY));
}

// Sincronización automática cuando settings-store.js limpia los secretos en RAM
if (typeof window !== "undefined") {
  window.addEventListener("nanflix:secrets-cleared", () => {
    lockAdminNanoWalletSession();
  });
}

/* ------------------------------------------------------------------------
   3. CLIENTE RPC NANO (NODO DEDICADO PRIMARIO + NANO.TO + RESPALDOS)
   ------------------------------------------------------------------------ */

function getOrderedRpcEndpoints() {
  const settings = getRuntimeSettings();
  const list = [];
  if (settings.nanoRpcUrl) {
    list.push(String(settings.nanoRpcUrl).trim());
  }
  for (const url of FALLBACK_RPC_ENDPOINTS) {
    if (!list.includes(url)) list.push(url);
  }
  return list;
}

export async function callAdminNanoRpc(payload) {
  const endpoints = getOrderedRpcEndpoints();
  const settings = getRuntimeSettings();
  const action = payload?.action || "unknown";
  let lastErr = null;

  for (const endpoint of endpoints) {
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?/i.test(endpoint);
    const isNanoTo = /^https?:\/\/[^/]*nano\.to(?:\/|$)/i.test(endpoint);
    const apiKey = isNanoTo ? String(settings.nanoToApiKey || "").trim() : "";

    const headers = { "Content-Type": "application/json" };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const requestBody = apiKey ? { ...payload, key: apiKey } : payload;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), isLocal ? 2500 : 8500);
    const t0 = performance.now();

    try {
      logWallet("debug", `RPC [${action}] → ${endpoint}${apiKey ? " (con API Key)" : ""}`);
      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal
      });
      clearTimeout(timer);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} en ${endpoint}`);
      }

      const data = await res.json();
      if (data.error && data.error !== "Account not found") {
        const rpcErr = new Error(data.error);
        if (LOGICAL_RPC_ERROR_REGEX.test(data.error)) {
          rpcErr.isLogicalRpcError = true;
        }
        throw rpcErr;
      }

      const ms = (performance.now() - t0).toFixed(0);
      logWallet("debug", `RPC [${action}] OK (${ms} ms) desde ${endpoint}`);
      return data;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      logWallet("warn", `RPC [${action}] falló en ${endpoint}: ${err.message}`);
      if (err?.isLogicalRpcError) {
        break;
      }
    }
  }

  logWallet("error", `RPC [${action}] agotó nodos disponibles (${endpoints.length}).`, { meta: lastErr });
  throw lastErr || new Error("Ningún nodo RPC de Nano respondió.");
}

/* ------------------------------------------------------------------------
   4. FIRMA LOCAL, POW CON RESPALDO CPU Y TRANSMISIÓN DE BLOQUE SEND
   ------------------------------------------------------------------------ */

async function resolveWorkForSendBlock(nanoLib, frontierHash) {
  try {
    const workRes = await callAdminNanoRpc({
      action: "work_generate",
      hash: frontierHash
    });
    if (workRes?.work) {
      return workRes.work;
    }
  } catch (err) {
    logWallet("warn", `RPC work_generate no disponible (${err.message}); intentando PoW local en navegador...`);
  }

  if (typeof nanoLib?.computeWork === "function") {
    const localWork = await nanoLib.computeWork(frontierHash);
    if (localWork) return localWork;
  }
  if (typeof nanoLib?.tools?.work === "function") {
    const localWork = await nanoLib.tools.work(frontierHash);
    if (localWork) return localWork;
  }

  throw new Error("Ni los nodos RPC ni el motor local pudieron generar el PoW para el bloque send.");
}

function signSendBlockWithLib(nanoLib, blockParams, privateKey) {
  // 1. nanocurrency-web
  if (nanoLib.block && typeof nanoLib.block.send === "function") {
    return nanoLib.block.send(blockParams, privateKey);
  }

  // 2. nanocurrency standalone
  if (typeof nanoLib.createBlock === "function") {
    const newBalanceRaw = (BigInt(blockParams.walletBalanceRaw) - BigInt(blockParams.amountRaw)).toString();
    const created = nanoLib.createBlock(privateKey, {
      work: blockParams.work,
      previous: blockParams.frontier,
      representative: blockParams.representativeAddress,
      balance: newBalanceRaw,
      link: blockParams.toAddress
    });
    return created.block;
  }

  throw new Error("La librería Nano cargada no soporta firma de bloques send.");
}

/**
 * Ejecuta y confirma en cadena un bloque `send` desde la billetera operativa del Admin
 * hacia el nodo PTQVI (o cualquier destinatario Nano válido).
 * Cola secuencial para evitar forks si se guardan varias bobinas seguidas.
 */
export function sendNanoPayment({
  seed = "",
  fromAddress = "",
  toAddress = "",
  amountXno = 0,
  accountIndex = null,
  keyType = ""
} = {}) {
  const task = async () => {
    const txStart = performance.now();
    const nanoLib = getNanoCryptoLib();
    if (!nanoLib) {
      logWallet("error", "Abortando envío XNO: nanocurrency.min.js no disponible.");
      throw new Error("Librería nanocurrency.min.js no disponible.");
    }

    const activeSecret = String(seed || sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
    const activeKeyType = String(keyType || sessionStorage.getItem(SESSION_KEYTYPE_KEY) || "seed");
    const activeIndex = normalizeAccountIndex(
      accountIndex !== null && accountIndex !== undefined
        ? accountIndex
        : sessionStorage.getItem(SESSION_INDEX_KEY) || 0
    );

    if (!activeSecret) {
      logWallet("warn", "Abortando envío XNO: no hay credencial Nano desbloqueada en sessionStorage.");
      throw new Error("No hay semilla/clave Nano cargada en sesión (nanflix_admin_nano_seed).");
    }

    const recipient = normalizeNanoAddress(toAddress);
    if (!isStrictAdminNanoAddress(recipient)) {
      logWallet("warn", `Abortando envío XNO: dirección destino inválida (${recipient}).`);
      throw new Error(`Dirección Nano destino inválida o checksum incorrecto: ${recipient}`);
    }

    const rawAmount = xnoToRawBigInt(amountXno);
    if (rawAmount <= 0n) {
      logWallet("warn", `Abortando envío XNO: monto inválido (${amountXno}).`);
      throw new Error("El monto a transferir debe ser mayor a 0 XNO.");
    }

    let account = null;
    try {
      account = deriveAdminNanoAccount(activeSecret, activeIndex, { keyType: activeKeyType });
      const sender = normalizeNanoAddress(fromAddress || account.address);

      if (sender !== account.address) {
        throw new Error(
          `La dirección remitente (${shortAddr(sender)}) no coincide con la credencial cargada (${shortAddr(account.address)}).`
        );
      }

      logWallet("info", `Preparando bloque SEND: ${amountXno} XNO (${rawAmount.toString()} raw) → ${shortAddr(recipient)}`, {
        meta: { from: sender, to: recipient, amountXno, rawAmount: rawAmount.toString(), accountIndex: activeIndex }
      });

      const info = await callAdminNanoRpc({
        action: "account_info",
        account: sender,
        representative: "true"
      });

      if (info.error === "Account not found" || !info.frontier) {
        throw new Error(`La cuenta operativa del Admin (${shortAddr(sender)}) aún no está abierta en la red Nano.`);
      }

      const balanceRaw = BigInt(String(info.balance || "0"));
      if (balanceRaw < rawAmount) {
        throw new Error(
          `Saldo insuficiente en cabina: ${rawToXnoNumber(balanceRaw.toString(), 6)} XNO disponibles, ${Number(amountXno)} XNO requeridos.`
        );
      }

      logWallet("debug", `Solicitando PoW sobre frontier ${info.frontier.slice(0, 12)}...`);
      const work = await resolveWorkForSendBlock(nanoLib, info.frontier);

      logWallet("debug", "Firmando bloque state/send localmente con llave Ed25519...");
      const signedBlock = signSendBlockWithLib(
        nanoLib,
        {
          walletBalanceRaw: balanceRaw.toString(),
          fromAddress: sender,
          toAddress: recipient,
          representativeAddress: info.representative || sender,
          frontier: info.frontier,
          amountRaw: rawAmount.toString(),
          work
        },
        account.privateKey
      );

      const processRes = await callAdminNanoRpc({
        action: "process",
        json_block: "true",
        subtype: "send",
        block: signedBlock
      });

      if (!processRes?.hash) {
        throw new Error(processRes?.error || "El nodo RPC rechazó el bloque send.");
      }

      const txHash = String(processRes.hash).toUpperCase();
      const elapsedMs = (performance.now() - txStart).toFixed(0);

      logWallet(
        "info",
        `Bloque SEND confirmado on-chain en ${elapsedMs} ms | Hash: ${txHash.slice(0, 14)}... (${amountXno} XNO → ${shortAddr(recipient)})`,
        {
          ui: true,
          meta: {
            txHash,
            from: sender,
            to: recipient,
            amountXno,
            remainingBalanceXno: rawToXnoNumber((balanceRaw - rawAmount).toString(), 6)
          }
        }
      );

      return txHash;
    } catch (err) {
      logWallet("error", `Error ejecutando pago Nano SEND: ${err.message}`, {
        ui: true,
        meta: err
      });
      throw err;
    } finally {
      if (account) {
        account.privateKey = null;
        account.seed = null;
      }
    }
  };

  const chained = sendLockPromise.then(task, task);
  sendLockPromise = chained.catch(() => {});
  return chained;
}

/**
 * Consulta el balance confirmado y pendiente (receivable) de la billetera operativa del Admin.
 */
export async function getAdminWalletBalance(addressOverride = "") {
  const addr = normalizeNanoAddress(
    addressOverride || localStorage.getItem(LOCAL_ADDR_KEY) || getRuntimeSettings().theaterWallet || ""
  );

  if (!isStrictAdminNanoAddress(addr)) {
    logWallet("warn", `Consulta de balance omitida: dirección inválida o vacía (${addr || "vacía"}).`);
    return { ok: false, error: "Dirección Nano inválida o no configurada." };
  }

  logWallet("debug", `Consultando balance on-chain de ${shortAddr(addr)}...`);
  const [info, receivable] = await Promise.all([
    callAdminNanoRpc({ action: "account_info", account: addr, representative: "true" }),
    callAdminNanoRpc({ action: "receivable", account: addr, count: "10" }).catch(() => ({ blocks: {} }))
  ]);

  let pendingRaw = 0n;
  if (receivable?.blocks && typeof receivable.blocks === "object" && !Array.isArray(receivable.blocks)) {
    for (const val of Object.values(receivable.blocks)) {
      const amt = typeof val === "object" ? val.amount : val;
      if (/^\d+$/.test(String(amt || ""))) pendingRaw += BigInt(String(amt));
    }
  }
  const pendingXno = rawToXnoNumber(pendingRaw.toString(), 6);

  if (info.error === "Account not found") {
    logWallet("info", `Cuenta ${shortAddr(addr)} sin bloques publicados aún (balance: 0 XNO, pendiente: ${pendingXno} XNO).`);
    return { ok: true, address: addr, balanceXno: 0, pendingXno, frontier: null };
  }

  const balanceXno = rawToXnoNumber(info.balance || "0", 6);
  logWallet("info", `Balance confirmado de ${shortAddr(addr)}: ${balanceXno} XNO (pendiente: ${pendingXno} XNO)`, {
    meta: { address: addr, balanceXno, pendingXno, frontier: info.frontier }
  });

  return {
    ok: true,
    address: addr,
    balanceXno,
    pendingXno,
    frontier: info.frontier || null
  };
}

// Exposición global compatible con ptqvi-notifier.js y consola de cabina
window.NanflixAdminWallet = Object.freeze({
  sendNanoPayment,
  unlockAdminNanoWalletInSession,
  lockAdminNanoWalletSession,
  isAdminWalletUnlocked,
  deriveAdminNanoAccount,
  getAdminWalletBalance
});

window.sendNanoBlock = (seed, fromAddress, toAddress, amountXno) =>
  sendNanoPayment({ seed, fromAddress, toAddress, amountXno });