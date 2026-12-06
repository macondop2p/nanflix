/* ============================================================================
   NANFLIX ADMIN — BILLETERA NANO (XNO) CLIENT-SIDE, RPC Y FIRMA ED25519
   Ubicación: nanflix/admin/js/admin-wallet.js
   ============================================================================ */

import { ADMIN_CONFIG } from "./config.js";
import { getRuntimeSettings } from "./settings-store.js";
import { logAdmin, isValidNanoAddress } from "./utils.js";

const SESSION_SEED_KEY = "nanflix_admin_nano_seed";
const SESSION_KEYTYPE_KEY = "nanflix_admin_nano_keytype";
const SESSION_INDEX_KEY = "nanflix_admin_nano_index";
const SESSION_ADDR_KEY = "nanflix_admin_nano_addr";
const LOCAL_ADDR_KEY = "nanflix_admin_nano_addr";
const RAW_PER_XNO = 1000000000000000000000000000000n;
const ZERO_FRONTIER = "0000000000000000000000000000000000000000000000000000000000000000";
const LOG_TAG = "[NANFLIX ADMIN // WALLET]";

// Cola de serialización para evitar forks de frontier en transacciones consecutivas
let walletTxQueue = Promise.resolve();

function enqueueWalletTx(taskFn) {
  const run = walletTxQueue.then(() => taskFn());
  walletTxQueue = run.catch(() => {});
  return run;
}

function logWallet(level, message, meta = null) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
  logAdmin(message);
}

function getNanocurrencyLib() {
  const lib = window.nanocurrency || window.NanocurrencyWeb || null;
  if (!lib) {
    throw new Error("La librería nanocurrency.min.js no está cargada en el navegador.");
  }
  return lib;
}

export function normalizeNanoAddress(addr) {
  return String(addr || "").trim().toLowerCase().replace(/^xrb_/, "nano_");
}

/**
 * Convierte cualquier monto XNO (decimal o notación científica como 1.8e-8) a raw BigInt
 * sin ruido binario IEEE-754.
 */
export function xnoToRawBigInt(amountXno) {
  if (amountXno === null || amountXno === undefined) return 0n;
  const str = String(amountXno).trim();
  const match = str.match(/^\+?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return 0n;

  const [, whole, frac = "", expStr] = match;
  const exp = expStr ? Number.parseInt(expStr, 10) : 0;
  const digits = whole + frac;
  const decimalPos = whole.length + exp;
  const targetLen = decimalPos + 30;

  if (targetLen <= 0) return 0n;
  const rawDigits = targetLen >= digits.length
    ? digits.padEnd(targetLen, "0")
    : digits.slice(0, targetLen);

  return BigInt(rawDigits || "0");
}

/**
 * Formatea un raw BigInt (o string numérico) a cadena decimal XNO sin pérdida de precisión.
 */
export function rawBigIntToXnoString(rawValue, decimals = 11) {
  try {
    const raw = typeof rawValue === "bigint" ? rawValue : BigInt(String(rawValue || "0").trim() || "0");
    const isNeg = raw < 0n;
    const abs = isNeg ? -raw : raw;
    const whole = abs / RAW_PER_XNO;
    if (decimals <= 0) {
      return `${isNeg ? "-" : ""}${whole}`;
    }
    const frac = (abs % RAW_PER_XNO).toString().padStart(30, "0").slice(0, decimals);
    const trimmedFrac = frac.replace(/0+$/, "") || "0";
    return `${isNeg ? "-" : ""}${whole}.${trimmedFrac}`;
  } catch {
    return "0";
  }
}

export function isAdminWalletUnlocked() {
  const secret = String(sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
  return /^[0-9a-fA-F]{64}$/.test(secret);
}

export function getAdminSessionWalletInfo() {
  const secret = String(sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
  const keyType = String(sessionStorage.getItem(SESSION_KEYTYPE_KEY) || "seed").trim();
  const accountIndex = Number.parseInt(sessionStorage.getItem(SESSION_INDEX_KEY) || "0", 10) || 0;
  const address = normalizeNanoAddress(
    sessionStorage.getItem(SESSION_ADDR_KEY) ||
    localStorage.getItem(LOCAL_ADDR_KEY) ||
    ""
  );
  return {
    unlocked: /^[0-9a-fA-F]{64}$/.test(secret),
    keyType,
    accountIndex,
    address
  };
}

function emitWalletSessionChanged() {
  const info = getAdminSessionWalletInfo();
  window.dispatchEvent(
    new CustomEvent("nanflix:wallet-session-changed", {
      detail: info
    })
  );
}

function deriveKeypairFromSecret(secretHex, keyType = "seed", accountIndex = 0) {
  const nano = getNanocurrencyLib();
  const cleanHex = String(secretHex || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHex)) {
    throw new Error("La semilla o clave privada Nano debe tener exactamente 64 caracteres hexadecimales.");
  }

  let privateKey = cleanHex;
  if (keyType === "seed" && typeof nano.deriveSecretKey === "function") {
    privateKey = nano.deriveSecretKey(cleanHex, accountIndex);
  }
  const publicKey = nano.derivePublicKey(privateKey);
  const address = normalizeNanoAddress(nano.deriveAddress(publicKey, { useNanoPrefix: true }));
  return { privateKey, publicKey, address };
}

/**
 * Desbloquea la semilla o clave privada Nano en sessionStorage y sincroniza la UI.
 * Soporta llamada posicional `(secretVal, accountIndex, { keyType })` u objeto `{ seed, secretKey, keyType, accountIndex }`.
 */
export function unlockAdminNanoWalletInSession(arg1, arg2 = 0, arg3 = {}) {
  let rawSecret = "";
  let resolvedType = "seed";
  let idx = 0;

  if (typeof arg1 === "string") {
    rawSecret = arg1.trim();
    idx = Number.isInteger(arg2) && arg2 >= 0 ? arg2 : 0;
    resolvedType = String(arg3?.keyType || "seed").trim();
  } else if (arg1 && typeof arg1 === "object") {
    rawSecret = String(arg1.seed || arg1.secretKey || "").trim();
    resolvedType = arg1.secretKey && !arg1.seed ? "privateKey" : String(arg1.keyType || "seed").trim();
    idx = Number.isInteger(arg1.accountIndex) && arg1.accountIndex >= 0 ? arg1.accountIndex : 0;
  }

  const derived = deriveKeypairFromSecret(rawSecret, resolvedType, idx);

  sessionStorage.setItem(SESSION_SEED_KEY, rawSecret.toLowerCase());
  sessionStorage.setItem(SESSION_KEYTYPE_KEY, resolvedType);
  sessionStorage.setItem(SESSION_INDEX_KEY, String(idx));
  sessionStorage.setItem(SESSION_ADDR_KEY, derived.address);
  localStorage.setItem(LOCAL_ADDR_KEY, derived.address);

  logWallet(
    "info",
    `Billetera Nano desbloqueada en sesión: ${derived.address.slice(0, 14)}...${derived.address.slice(-6)}`,
    {
      address: derived.address,
      keyType: resolvedType,
      accountIndex: idx
    }
  );

  emitWalletSessionChanged();
  return {
    ok: true,
    address: derived.address,
    publicKey: derived.publicKey,
    accountIndex: idx
  };
}

/**
 * Bloquea la billetera Nano eliminando los secretos de sessionStorage.
 */
export function lockAdminNanoWalletSession({ clearStoredAddress = false } = {}) {
  sessionStorage.removeItem(SESSION_SEED_KEY);
  sessionStorage.removeItem(SESSION_KEYTYPE_KEY);
  sessionStorage.removeItem(SESSION_INDEX_KEY);
  sessionStorage.removeItem(SESSION_ADDR_KEY);
  if (clearStoredAddress) {
    localStorage.removeItem(LOCAL_ADDR_KEY);
  }
  logWallet("info", "Sesión de billetera Nano bloqueada y secretos eliminados de RAM.");
  emitWalletSessionChanged();
}

window.addEventListener("nanflix:secrets-cleared", () => {
  lockAdminNanoWalletSession({ clearStoredAddress: false });
});

function resolveRpcEndpoints() {
  const settings = getRuntimeSettings();
  const primaryUrl = String(
    settings.nanoRpcUrl || ADMIN_CONFIG.nano?.rpcUrl || "https://rpc.nano.to"
  ).trim();
  const apiKey = String(
    settings.nanoRpcApiKey ||
    settings.nanoToApiKey ||
    ADMIN_CONFIG.nano?.apiKey ||
    ""
  ).trim();
  const fallbacks = Array.isArray(settings.nanoFallbackRpcUrls) && settings.nanoFallbackRpcUrls.length > 0
    ? settings.nanoFallbackRpcUrls
    : (ADMIN_CONFIG.nano?.fallbackRpcUrls || [
        "https://rainstorm.city/api",
        "https://nodes.nanolify.com/0",
        "https://nano.app/api/rpc"
      ]);

  return { primaryUrl, apiKey, fallbacks };
}

/**
 * Ejecuta llamadas RPC hacia el nodo Nano enviando la API Key por cabecera Authorization
 * y con failover automático.
 */
export async function callAdminNanoRpc(rpcPayload, { timeoutMs = 10000 } = {}) {
  const { primaryUrl, apiKey, fallbacks } = resolveRpcEndpoints();
  const urls = [primaryUrl, ...fallbacks.filter((u) => u && u !== primaryUrl)];
  let lastError = null;

  for (let i = 0; i < urls.length; i += 1) {
    const endpoint = urls[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers = { "Content-Type": "application/json" };
      if (i === 0 && apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(rpcPayload),
        signal: controller.signal
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status} en ${endpoint}`);
      }
      if (data?.error) {
        if (String(data.error).toLowerCase().includes("account not found")) {
          return data;
        }
        throw new Error(data.error);
      }
      return data;
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error("No se pudo conectar con ningún nodo RPC Nano.");
}

/**
 * Consulta saldo confirmado y bloques pendientes (receivable con threshold: "1").
 */
export async function getAdminWalletBalance(addressOverride = "") {
  const addr = normalizeNanoAddress(
    addressOverride ||
    sessionStorage.getItem(SESSION_ADDR_KEY) ||
    localStorage.getItem(LOCAL_ADDR_KEY) ||
    getRuntimeSettings().theaterWallet ||
    ""
  );
  if (!addr || !isValidNanoAddress(addr)) {
    return {
      ok: false,
      error: "Dirección Nano inválida o no configurada."
    };
  }

  const [acctRes, recvRes] = await Promise.all([
    callAdminNanoRpc({ action: "account_info", account: addr, pending: "true" }),
    callAdminNanoRpc({ action: "receivable", account: addr, count: "20", threshold: "1" })
  ]);

  let pendingRaw = 0n;
  const pendingHashes = [];
  if (recvRes?.blocks && typeof recvRes.blocks === "object") {
    for (const [hash, info] of Object.entries(recvRes.blocks)) {
      const amtStr = typeof info === "object" ? info.amount : info;
      if (/^\d+$/.test(String(amtStr || ""))) {
        pendingRaw += BigInt(String(amtStr));
        pendingHashes.push({ hash, amountRaw: String(amtStr) });
      }
    }
  }

  if (acctRes?.error && String(acctRes.error).toLowerCase().includes("account not found")) {
    return {
      ok: true,
      address: addr,
      opened: false,
      frontier: null,
      balanceRaw: "0",
      balanceXno: 0,
      pendingRaw: pendingRaw.toString(),
      pendingXno: Number(rawBigIntToXnoString(pendingRaw, 11)),
      pendingHashes
    };
  }

  const balRaw = BigInt(String(acctRes?.balance || "0"));
  if (pendingRaw === 0n && acctRes?.pending) {
    pendingRaw = BigInt(String(acctRes.pending));
  }

  const balanceXno = Number(rawBigIntToXnoString(balRaw, 11));
  const pendingXno = Number(rawBigIntToXnoString(pendingRaw, 11));

  logWallet(
    "info",
    `Balance confirmado de ${addr.slice(0, 12)}...${addr.slice(-6)}: ${balanceXno} XNO (pendiente: ${pendingXno} XNO)`,
    { address: addr, balanceRaw: balRaw.toString(), pendingRaw: pendingRaw.toString() }
  );

  return {
    ok: true,
    address: addr,
    opened: true,
    frontier: acctRes.frontier,
    representative: acctRes.representative,
    balanceRaw: balRaw.toString(),
    balanceXno,
    pendingRaw: pendingRaw.toString(),
    pendingXno,
    pendingHashes
  };
}

/**
 * Embolsa bloques pendientes (open / receive) para la billetera desbloqueada en sesión.
 */
export function receivePendingNanoBlocks({ maxBlocks = 10, accountIndex } = {}) {
  return enqueueWalletTx(async () => {
    const nano = getNanocurrencyLib();
    const secret = String(sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
    if (!/^[0-9a-fA-F]{64}$/.test(secret)) {
      throw new Error("La billetera Nano está bloqueada en sesión.");
    }

    const keyType = String(sessionStorage.getItem(SESSION_KEYTYPE_KEY) || "seed").trim();
    const resolvedIndex = Number.isInteger(accountIndex)
      ? accountIndex
      : (Number.parseInt(sessionStorage.getItem(SESSION_INDEX_KEY) || "0", 10) || 0);

    const { privateKey, publicKey, address } = deriveKeypairFromSecret(secret, keyType, resolvedIndex);

    const recvRes = await callAdminNanoRpc({
      action: "receivable",
      account: address,
      count: String(Math.max(1, Math.min(50, maxBlocks))),
      threshold: "1"
    });

    const entries = recvRes?.blocks && typeof recvRes.blocks === "object"
      ? Object.entries(recvRes.blocks)
      : [];

    if (entries.length === 0) {
      return { ok: true, pocketedCount: 0, hashes: [] };
    }

    const acctInfo = await callAdminNanoRpc({
      action: "account_info",
      account: address,
      representative: "true"
    });

    const isUnopened = Boolean(
      acctInfo?.error && String(acctInfo.error).toLowerCase().includes("account not found")
    );
    let currentBalanceRaw = isUnopened ? 0n : BigInt(String(acctInfo.balance || "0"));
    let currentFrontier = isUnopened ? ZERO_FRONTIER : String(acctInfo.frontier || "").trim();
    const representative = normalizeNanoAddress(
      (!isUnopened && acctInfo.representative) ||
      ADMIN_CONFIG.nano?.defaultRepresentative ||
      address
    );

    const pocketedHashes = [];

    for (let i = 0; i < entries.length; i += 1) {
      const [sendHash, info] = entries[i];
      const amountRawStr = typeof info === "object" ? info.amount : info;
      if (!/^\d+$/.test(String(amountRawStr || ""))) continue;

      const amountRaw = BigInt(String(amountRawStr));
      const newBalanceRaw = currentBalanceRaw + amountRaw;
      const isOpeningBlock = currentFrontier === ZERO_FRONTIER;
      const workTargetHash = isOpeningBlock ? publicKey : currentFrontier;

      const workRes = await callAdminNanoRpc({
        action: "work_generate",
        hash: workTargetHash
      });
      if (!workRes?.work) {
        throw new Error(`El nodo RPC no devolvió Proof-of-Work para embolsar ${sendHash.slice(0, 12)}...`);
      }

      const signed = nano.createBlock(privateKey, {
        work: workRes.work,
        previous: currentFrontier,
        representative,
        balance: newBalanceRaw.toString(),
        link: sendHash.toUpperCase()
      });

      const processRes = await callAdminNanoRpc({
        action: "process",
        json_block: "true",
        subtype: isOpeningBlock ? "open" : "receive",
        block: signed.block
      });

      const confirmedHash = String(processRes?.hash || signed.hash || "").trim().toUpperCase();
      if (!confirmedHash) {
        throw new Error(`El nodo RPC no confirmó el bloque receive para ${sendHash.slice(0, 12)}...`);
      }

      currentFrontier = confirmedHash;
      currentBalanceRaw = newBalanceRaw;
      pocketedHashes.push(confirmedHash);
    }

    logWallet(
      "info",
      `Embolsados ${pocketedHashes.length} bloque(s) XNO | Nuevo saldo: ${rawBigIntToXnoString(currentBalanceRaw, 11)} XNO`
    );

    return {
      ok: true,
      pocketedCount: pocketedHashes.length,
      hashes: pocketedHashes,
      balanceRaw: currentBalanceRaw.toString(),
      balanceXno: Number(rawBigIntToXnoString(currentBalanceRaw, 11))
    };
  });
}

/**
 * Firma y publica un bloque SEND on-chain en Nano (XNO) desde la billetera activa en sesión.
 */
export function sendNanoPayment({ toAddress, amountXno, amountRaw, accountIndex } = {}) {
  return enqueueWalletTx(async () => {
    const startMs = performance.now();
    const nano = getNanocurrencyLib();

    const secret = String(sessionStorage.getItem(SESSION_SEED_KEY) || "").trim();
    if (!/^[0-9a-fA-F]{64}$/.test(secret)) {
      throw new Error("La billetera Nano está bloqueada en sesión. Desbloquéala antes de enviar pagos.");
    }

    const keyType = String(sessionStorage.getItem(SESSION_KEYTYPE_KEY) || "seed").trim();
    const resolvedIndex = Number.isInteger(accountIndex)
      ? accountIndex
      : (Number.parseInt(sessionStorage.getItem(SESSION_INDEX_KEY) || "0", 10) || 0);

    const { privateKey, address: fromAddress } = deriveKeypairFromSecret(secret, keyType, resolvedIndex);
    const recipient = normalizeNanoAddress(toAddress);

    if (!isValidNanoAddress(recipient)) {
      throw new Error(`Dirección Nano receptora inválida: ${toAddress}`);
    }
    if (fromAddress === recipient) {
      throw new Error("La cuenta origen y destino del pago Nano no pueden ser idénticas.");
    }

    const sendRaw = amountRaw !== undefined && amountRaw !== null
      ? BigInt(String(amountRaw).trim())
      : xnoToRawBigInt(amountXno);

    if (sendRaw <= 0n) {
      throw new Error(`Monto de envío XNO inválido: ${amountXno ?? amountRaw}`);
    }

    const displayAmountXno = amountXno !== undefined && amountXno !== null
      ? amountXno
      : rawBigIntToXnoString(sendRaw, 11);

    logWallet(
      "info",
      `Preparando bloque SEND: ${displayAmountXno} XNO (${sendRaw.toString()} raw) → ${recipient.slice(0, 13)}...${recipient.slice(-6)}`,
      { from: fromAddress, to: recipient, amountXno: displayAmountXno, rawAmount: sendRaw.toString(), accountIndex: resolvedIndex }
    );

    const acctInfo = await callAdminNanoRpc({ action: "account_info", account: fromAddress, representative: "true" });

    if (acctInfo?.error && String(acctInfo.error).toLowerCase().includes("account not found")) {
      const recvCheck = await callAdminNanoRpc({
        action: "receivable",
        account: fromAddress,
        count: "5",
        threshold: "1"
      });
      const pendingCount = recvCheck?.blocks ? Object.keys(recvCheck.blocks).length : 0;
      if (pendingCount > 0) {
        throw new Error(
          `La cuenta ${fromAddress} aún no tiene bloque OPEN en cadena, pero posee ${pendingCount} bloque(s) receivable sin embolsar. Embolsa los fondos antes de enviar.`
        );
      }
      throw new Error(`La cuenta ${fromAddress} no existe en la red Nano (balance 0 XNO).`);
    }

    const currentBalanceRaw = BigInt(String(acctInfo.balance || "0"));
    if (currentBalanceRaw < sendRaw) {
      throw new Error(
        `Saldo insuficiente en ${fromAddress}: disponible ${rawBigIntToXnoString(currentBalanceRaw, 11)} XNO, requerido ${displayAmountXno} XNO.`
      );
    }

    const newBalanceRaw = currentBalanceRaw - sendRaw;
    const frontier = String(acctInfo.frontier || "").trim();
    const representative = normalizeNanoAddress(
      acctInfo.representative || ADMIN_CONFIG.nano?.defaultRepresentative || fromAddress
    );

    const workRes = await callAdminNanoRpc({
      action: "work_generate",
      hash: frontier
    });
    if (!workRes?.work) {
      throw new Error("El nodo RPC no devolvió Proof-of-Work válido para el bloque SEND.");
    }

    const signed = nano.createBlock(privateKey, {
      work: workRes.work,
      previous: frontier,
      representative,
      balance: newBalanceRaw.toString(),
      link: recipient
    });

    const processRes = await callAdminNanoRpc({
      action: "process",
      json_block: "true",
      subtype: "send",
      block: signed.block
    });

    const txHash = String(processRes?.hash || signed.hash || "").trim().toUpperCase();
    if (!txHash) {
      throw new Error("El nodo RPC no confirmó el hash del bloque SEND publicado.");
    }

    const elapsedMs = Math.round(performance.now() - startMs);
    const remainingBalanceXno = Number(rawBigIntToXnoString(newBalanceRaw, 11));

    logWallet(
      "info",
      `Bloque SEND confirmado on-chain en ${elapsedMs} ms | Hash: ${txHash.slice(0, 14)}... (${displayAmountXno} XNO → ${recipient.slice(0, 13)}...${recipient.slice(-6)})`,
      {
        txHash,
        from: fromAddress,
        to: recipient,
        amountXno: displayAmountXno,
        rawAmount: sendRaw.toString(),
        remainingBalanceXno
      }
    );

    return {
      ok: true,
      txHash,
      from: fromAddress,
      to: recipient,
      amountXno: displayAmountXno,
      rawAmount: sendRaw.toString(),
      remainingBalanceXno
    };
  });
}