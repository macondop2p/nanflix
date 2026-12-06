/* ========================================================================
   NANFLIX // 35MM — BILLETERA SOBERANA NANO (XNO / CHK) Y FIRMA ED25519 LOCAL
   ubicacion: nanflix-pwa/js/nano.js
   ======================================================================== */

import { NANO_CONFIG, CHK_CONFIG } from "./constants.js";
import { normalizeNanoAddress, isValidNanoAddress } from "./utils.js";
import { callNanoRpc } from "./taquilla.js";

const ZERO_FRONTIER = "0000000000000000000000000000000000000000000000000000000000000000";
const MIN_RECEIVABLE_RAW = String(NANO_CONFIG?.minReceivableRaw || "10000000000000000000"); // 10^19 raw (0.1 CHK = 1e-11 XNO)
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_128_REGEX = /^[0-9a-fA-F]{128}$/;

// Umbrales PoW Nano v21+ (send/change vs receive/open)
const WORK_THRESHOLD_SEND = "fffffff800000000";
const WORK_THRESHOLD_RECEIVE = "fffffe0000000000";

// Cola serializada para evitar condiciones de carrera (forks) entre send y receive
let walletTxQueue = Promise.resolve();

function enqueueWalletTx(taskFn) {
  const run = walletTxQueue.then(() => taskFn());
  walletTxQueue = run.catch(() => {});
  return run;
}

function sanitizeAccountIndex(accountIndex) {
  const parsed = Number(accountIndex);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

/* ------------------------------------------------------------------------
   1. DETECCIÓN DE LIBRERÍA CRIPTOGRÁFICA Y CONVERSIÓN EXACTA RAW (BigInt)
   ------------------------------------------------------------------------ */

function getNanoLib() {
  if (typeof window !== "undefined") {
    if (window.NanocurrencyWeb) return window.NanocurrencyWeb;
    if (window.nanocurrency) return window.nanocurrency;
    if (window.NanoCurrency) return window.NanoCurrency;
  }
  return null;
}

function expandScientificString(str) {
  const match = str.match(/^\+?(\d+)(?:\.(\d+))?e([+-]?\d+)$/i);
  if (!match) return "";
  const intPart = match[1];
  const fracPart = match[2] || "";
  const exp = Number.parseInt(match[3], 10);
  const digits = intPart + fracPart;
  const pointPos = intPart.length + exp;

  if (pointPos <= 0) {
    return `0.${"0".repeat(-pointPos)}${digits}`;
  }
  if (pointPos >= digits.length) {
    return `${digits}${"0".repeat(pointPos - digits.length)}`;
  }
  return `${digits.slice(0, pointPos)}.${digits.slice(pointPos)}`;
}

/**
 * Convierte XNO (number o string) a BigInt RAW exacto (1 XNO = 10^30 raw | 1 CHK = 10^20 raw)
 * sin errores de coma flotante ni notación científica.
 */
export function xnoToRawBigInt(amountXno) {
  if (amountXno === null || amountXno === undefined) return 0n;
  let str = String(amountXno).trim().replace(/^\+/, "");
  if (!str) return 0n;

  if (/e/i.test(str)) {
    str = expandScientificString(str);
    if (!str) return 0n;
  }

  if (!/^\d+(?:\.\d+)?$/.test(str)) return 0n;
  const [whole, frac = ""] = str.split(".");
  return BigInt(whole + frac.padEnd(30, "0").slice(0, 30));
}

/**
 * Convierte CHK (entero o decimal hasta 0.001 CHK) a BigInt RAW exacto (1 CHK = 10^20 raw).
 */
export function chkToRawBigInt(amountChk) {
  const num = Number(amountChk);
  if (!Number.isFinite(num) || num <= 0) return 0n;
  const milliChk = BigInt(Math.round(num * 1000));
  const rawPerChkBig = BigInt(CHK_CONFIG?.rawPerChk ?? 10n ** 20n);
  const rawPerMilliChk = rawPerChkBig / 1000n; // 10^17 raw
  return milliChk * rawPerMilliChk;
}

export function rawToXnoString(rawStr, decimals = 12) {
  try {
    const raw = typeof rawStr === "bigint" ? rawStr : BigInt(String(rawStr || "0").trim() || "0");
    if (raw <= 0n) return "0";
    const padded = raw.toString().padStart(31, "0");
    const intPart = padded.slice(0, -30).replace(/^0+/, "") || "0";
    if (decimals <= 0) return intPart;
    const fracPart = padded.slice(-30).slice(0, decimals).replace(/0+$/, "");
    return fracPart ? `${intPart}.${fracPart}` : intPart;
  } catch (_) {
    return "0";
  }
}

export function rawToXnoExact(rawStr, decimals = 12) {
  const str = rawToXnoString(rawStr, decimals);
  const num = Number(str);
  return Number.isFinite(num) ? num : 0;
}

/* ------------------------------------------------------------------------
   2. GENERACIÓN Y DERIVACIÓN DE BÓVEDA SOBERANA (ED25519 / BLAKE2B)
   ------------------------------------------------------------------------ */

export function generateSovereignWallet() {
  const lib = getNanoLib();
  if (!lib) {
    throw new Error("Librería nanocurrency.min.js no cargada en nanflix-pwa.");
  }

  if (lib.wallet && typeof lib.wallet.generate === "function") {
    const created = lib.wallet.generate();
    const acc = created.accounts[0];
    return {
      mnemonic: created.mnemonic,
      seed: created.seed.toUpperCase(),
      privateKey: acc.privateKey,
      publicKey: acc.publicKey,
      address: normalizeNanoAddress(acc.address)
    };
  }

  if (typeof lib.generateSeed === "function") {
    const seed = lib.generateSeed().toUpperCase();
    const secretKey = lib.deriveSecretKey(seed, 0);
    const publicKey = lib.derivePublicKey(secretKey);
    const address = normalizeNanoAddress(lib.deriveAddress(publicKey, { useNanoPrefix: true }));
    return {
      mnemonic: "",
      seed,
      privateKey: secretKey,
      publicKey,
      address
    };
  }

  throw new Error("La librería Nano cargada no soporta generación de semillas.");
}

export function deriveAccountFromSecret(seedOrMnemonic, accountIndex = 0) {
  const lib = getNanoLib();
  if (!lib) {
    throw new Error("Librería nanocurrency.min.js no cargada en nanflix-pwa.");
  }

  const input = String(seedOrMnemonic || "").trim();
  if (!input) {
    throw new Error("Semilla o frase mnemónica vacía.");
  }

  const idx = sanitizeAccountIndex(accountIndex);

  if (lib.wallet) {
    if (input.includes(" ") && typeof lib.wallet.fromMnemonic === "function") {
      const restored = lib.wallet.fromMnemonic(input.toLowerCase());
      const acc =
        idx === 0
          ? restored.accounts[0]
          : lib.wallet.accounts(restored.seed, idx, idx)[0];
      return {
        seed: restored.seed.toUpperCase(),
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address: normalizeNanoAddress(acc.address)
      };
    }

    if (HEX_128_REGEX.test(input) && typeof lib.wallet.accounts === "function") {
      const seed128 = input.toUpperCase();
      const [acc] = lib.wallet.accounts(seed128, idx, idx);
      return {
        seed: seed128,
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address: normalizeNanoAddress(acc.address)
      };
    }

    if (HEX_64_REGEX.test(input) && typeof lib.wallet.fromLegacySeed === "function") {
      const seed64 = input.toUpperCase();
      const restored = lib.wallet.fromLegacySeed(seed64, idx, idx);
      const acc = restored.accounts[0];
      return {
        seed: seed64,
        privateKey: acc.privateKey,
        publicKey: acc.publicKey,
        address: normalizeNanoAddress(acc.address)
      };
    }
  }

  if (HEX_64_REGEX.test(input) && typeof lib.deriveSecretKey === "function") {
    const seed64 = input.toUpperCase();
    const secretKey = lib.deriveSecretKey(seed64, idx);
    const publicKey = lib.derivePublicKey(secretKey);
    const address = normalizeNanoAddress(lib.deriveAddress(publicKey, { useNanoPrefix: true }));
    return {
      seed: seed64,
      privateKey: secretKey,
      publicKey,
      address
    };
  }

  throw new Error("Formato de semilla inválido (se requiere 64 hex, 128 hex o 24 palabras).");
}

/* ------------------------------------------------------------------------
   3. GENERACIÓN DE PoW (RPC CON FALLBACK LOCAL) Y FIRMA DE BLOQUES STATE
   ------------------------------------------------------------------------ */

async function resolveBlockWork(lib, targetHash, subtype = "send") {
  const threshold = subtype === "receive" ? WORK_THRESHOLD_RECEIVE : WORK_THRESHOLD_SEND;
  const cleanTarget = String(targetHash || "").trim().toUpperCase();

  try {
    const workRes = await callNanoRpc({
      action: "work_generate",
      hash: cleanTarget,
      difficulty: threshold
    });
    if (workRes?.work) {
      return String(workRes.work).trim();
    }
  } catch (_) {
    // Fallback a cálculo PoW local en navegador
  }

  if (typeof lib.computeWork === "function") {
    const localWork = await lib.computeWork(cleanTarget, { workThreshold: threshold });
    if (localWork) {
      return String(localWork).trim();
    }
  }

  throw new Error(`No se pudo generar Proof-of-Work (${subtype}) ni por RPC ni localmente.`);
}

function signStateSendBlock(lib, params, privateKey) {
  const normalizedParams = {
    ...params,
    toAddress: normalizeNanoAddress(params.toAddress),
    representativeAddress: normalizeNanoAddress(params.representativeAddress)
  };

  if (lib.block && typeof lib.block.send === "function") {
    return lib.block.send(normalizedParams, privateKey);
  }

  if (typeof lib.createBlock === "function") {
    const nextBalanceRaw = (
      BigInt(normalizedParams.walletBalanceRaw) - BigInt(normalizedParams.amountRaw)
    ).toString();
    const created = lib.createBlock(privateKey, {
      work: normalizedParams.work,
      previous: normalizedParams.frontier,
      representative: normalizedParams.representativeAddress,
      balance: nextBalanceRaw,
      link: normalizedParams.toAddress
    });
    if (!created?.block) {
      throw new Error("createBlock no devolvió un bloque SEND válido.");
    }
    return created.block;
  }

  throw new Error("La librería Nano cargada no soporta firma de bloques SEND.");
}

function signStateReceiveBlock(lib, params, privateKey) {
  const normalizedParams = {
    ...params,
    toAddress: normalizeNanoAddress(params.toAddress),
    representativeAddress: normalizeNanoAddress(params.representativeAddress),
    transactionHash: String(params.transactionHash || "").trim().toUpperCase()
  };

  if (lib.block && typeof lib.block.receive === "function") {
    return lib.block.receive(normalizedParams, privateKey);
  }

  if (typeof lib.createBlock === "function") {
    const nextBalanceRaw = (
      BigInt(normalizedParams.walletBalanceRaw) + BigInt(normalizedParams.amountRaw)
    ).toString();
    const created = lib.createBlock(privateKey, {
      work: normalizedParams.work,
      previous: normalizedParams.frontier,
      representative: normalizedParams.representativeAddress,
      balance: nextBalanceRaw,
      link: normalizedParams.transactionHash
    });
    if (!created?.block) {
      throw new Error("createBlock no devolvió un bloque RECEIVE válido.");
    }
    return created.block;
  }

  throw new Error("La librería Nano cargada no soporta firma de bloques RECEIVE.");
}

/* ------------------------------------------------------------------------
   4. EMBOLSADO AUTOMÁTICO DE DEPÓSITOS PENDIENTES (RECEIVE / OPEN)
   ------------------------------------------------------------------------ */

function buildReceiveResultArray(hashes = [], sourceHashes = []) {
  const result = [...hashes];
  Object.defineProperties(result, {
    ok: { value: true, enumerable: false },
    hashes: { value: [...hashes], enumerable: false },
    sourceHashes: { value: [...sourceHashes], enumerable: false },
    pocketedCount: { value: hashes.length, enumerable: false }
  });
  return result;
}

async function executeReceivePendingInternal(lib, derived, address) {
  let pendingRes = null;
  try {
    pendingRes = await callNanoRpc({
      action: "receivable",
      account: address,
      count: "20",
      threshold: MIN_RECEIVABLE_RAW
    });
  } catch (_) {
    pendingRes = await callNanoRpc({
      action: "accounts_pending",
      accounts: [address],
      count: "20",
      threshold: MIN_RECEIVABLE_RAW
    });
  }

  const blocksMap = pendingRes?.blocks?.[address] || pendingRes?.blocks || {};
  const entries =
    blocksMap && typeof blocksMap === "object" && !Array.isArray(blocksMap)
      ? Object.entries(blocksMap)
      : [];

  if (entries.length === 0) {
    return buildReceiveResultArray([], []);
  }

  const accountInfo = await callNanoRpc({
    action: "account_info",
    account: address,
    representative: "true"
  });

  let isUnopened = accountInfo.error === "Account not found" || !accountInfo.frontier;
  let frontier = isUnopened ? ZERO_FRONTIER : String(accountInfo.frontier).trim().toUpperCase();
  let balanceRaw = isUnopened ? 0n : BigInt(String(accountInfo.balance || "0"));
  const representative = normalizeNanoAddress(
    (!isUnopened && accountInfo.representative) ||
    NANO_CONFIG?.defaultRepresentative ||
    address
  );

  const pocketedHashes = [];
  const sourceHashes = [];

  for (const [rawSendHash, rawVal] of entries) {
    const sendHash = String(rawSendHash || "").trim().toUpperCase();
    if (!HEX_64_REGEX.test(sendHash)) continue;

    const amountRawStr =
      typeof rawVal === "object" ? String(rawVal.amount || "0") : String(rawVal || "0");
    if (!/^\d+$/.test(amountRawStr) || BigInt(amountRawStr) <= 0n) continue;

    const workTarget = isUnopened ? derived.publicKey : frontier;
    const work = await resolveBlockWork(lib, workTarget, "receive");

    const signedBlock = signStateReceiveBlock(
      lib,
      {
        walletBalanceRaw: balanceRaw.toString(),
        toAddress: address,
        representativeAddress: representative,
        frontier,
        transactionHash: sendHash,
        amountRaw: amountRawStr,
        work
      },
      derived.privateKey
    );

    const processRes = await callNanoRpc({
      action: "process",
      json_block: "true",
      subtype: isUnopened ? "open" : "receive",
      block: signedBlock
    });

    const confirmedHash = String(processRes?.hash || "").trim().toUpperCase();
    if (HEX_64_REGEX.test(confirmedHash)) {
      pocketedHashes.push(confirmedHash);
      sourceHashes.push(sendHash);
      frontier = confirmedHash;
      balanceRaw += BigInt(amountRawStr);
      isUnopened = false;
      console.info(`[NANFLIX WALLET] ✔ Bloque RECEIVE confirmado: ${confirmedHash}`);
    }
  }

  return buildReceiveResultArray(pocketedHashes, sourceHashes);
}

export function receivePending(seedOrMnemonic, expectedAddress = "", accountIndex = 0) {
  return enqueueWalletTx(async () => {
    const lib = getNanoLib();
    if (!lib) return buildReceiveResultArray([], []);

    let derived = null;
    try {
      derived = deriveAccountFromSecret(seedOrMnemonic, accountIndex);
      const address = normalizeNanoAddress(expectedAddress || derived.address);

      if (!isValidNanoAddress(address) || address !== derived.address) {
        throw new Error("La dirección activa no coincide con la semilla local.");
      }

      return await executeReceivePendingInternal(lib, derived, address);
    } finally {
      if (derived) {
        derived.privateKey = null;
        derived.seed = null;
      }
    }
  });
}

/* ------------------------------------------------------------------------
   5. LIQUIDACIÓN MULTI-DESTINATARIO ENCADENADA (CREADOR + NODOS + TEATRO)
   ------------------------------------------------------------------------ */

function resolveRecipientRawAmount(recipient) {
  if (recipient?.amountRaw !== undefined && recipient?.amountRaw !== null) {
    const rawStr = String(recipient.amountRaw).trim();
    if (/^\d+$/.test(rawStr)) {
      return BigInt(rawStr);
    }
  }
  if (Number(recipient?.amountXno) > 0) {
    return xnoToRawBigInt(recipient.amountXno);
  }
  if (Number(recipient?.chk) > 0) {
    return chkToRawBigInt(recipient.chk);
  }
  return 0n;
}

export function sendBatchPayout({
  seed,
  fromAddress,
  recipients = [],
  infoHash = "",
  accountIndex = 0
} = {}) {
  return enqueueWalletTx(async () => {
    const lib = getNanoLib();
    if (!lib) {
      throw new Error("Librería nanocurrency.min.js no disponible.");
    }

    if (!seed) {
      throw new Error("No hay semilla soberana activa en RAM para firmar bloques.");
    }

    const defaultInfoHash = String(infoHash || "").trim().toLowerCase();

    const validRecipients = (Array.isArray(recipients) ? recipients : [])
      .map((r) => ({
        role: r.role || "PEER",
        address: normalizeNanoAddress(r.address),
        rawAmount: resolveRecipientRawAmount(r),
        infoHash: String(r.infoHash || defaultInfoHash).trim().toLowerCase(),
        peerId: String(r.peerId || "").trim().toLowerCase()
      }))
      .filter((r) => isValidNanoAddress(r.address) && r.rawAmount > 0n);

    if (validRecipients.length === 0) {
      return [];
    }

    let derived = null;
    try {
      derived = deriveAccountFromSecret(seed, accountIndex);
      const sender = normalizeNanoAddress(fromAddress || derived.address);

      if (sender !== derived.address) {
        throw new Error("La dirección origen no corresponde con la semilla desbloqueada.");
      }

      const externalRecipients = validRecipients.filter((r) => r.address !== sender);
      if (externalRecipients.length === 0) {
        return [];
      }

      const totalRequiredRaw = externalRecipients.reduce((acc, r) => acc + r.rawAmount, 0n);

      // 1. Obtener frontera y balance confirmado actual desde RPC
      let infoRes = await callNanoRpc({
        action: "account_info",
        account: sender,
        representative: "true"
      });

      let currentBalanceRaw =
        infoRes.error === "Account not found" ? 0n : BigInt(String(infoRes.balance || "0"));

      // Si la cuenta no tiene open block o le falta saldo confirmado, intentar embolsar pendientes primero
      if (infoRes.error === "Account not found" || !infoRes.frontier || currentBalanceRaw < totalRequiredRaw) {
        const pocketed = await executeReceivePendingInternal(lib, derived, sender);
        if (pocketed.length > 0) {
          await new Promise((r) => setTimeout(r, 350));
          infoRes = await callNanoRpc({
            action: "account_info",
            account: sender,
            representative: "true"
          });
          currentBalanceRaw =
            infoRes.error === "Account not found" ? 0n : BigInt(String(infoRes.balance || "0"));
        }
      }

      if (infoRes.error === "Account not found" || !infoRes.frontier) {
        throw new Error("La cuenta Nano aún no tiene bloques confirmados en la red.");
      }

      let currentFrontier = String(infoRes.frontier).trim().toUpperCase();
      const representative = normalizeNanoAddress(
        infoRes.representative || NANO_CONFIG?.defaultRepresentative || sender
      );

      if (currentBalanceRaw < totalRequiredRaw) {
        throw new Error(
          `Saldo on-chain insuficiente (${rawToXnoString(currentBalanceRaw)} XNO < ${rawToXnoString(totalRequiredRaw)} XNO).`
        );
      }

      const confirmedHashes = [];

      // 2. Firmar y transmitir cada bloque SEND encadenando currentFrontier
      for (const target of externalRecipients) {
        const work = await resolveBlockWork(lib, currentFrontier, "send");

        const signedBlock = signStateSendBlock(
          lib,
          {
            walletBalanceRaw: currentBalanceRaw.toString(),
            fromAddress: sender,
            toAddress: target.address,
            representativeAddress: representative,
            frontier: currentFrontier,
            amountRaw: target.rawAmount.toString(),
            work
          },
          derived.privateKey
        );

        const processRes = await callNanoRpc({
          action: "process",
          json_block: "true",
          subtype: "send",
          block: signedBlock
        });

        const txHash = String(processRes?.hash || "").trim().toUpperCase();
        if (!HEX_64_REGEX.test(txHash)) {
          throw new Error(processRes?.error || `El nodo RPC rechazó el bloque SEND para ${target.role}.`);
        }

        const amountXno = rawToXnoExact(target.rawAmount, 12);

        confirmedHashes.push(txHash);
        currentFrontier = txHash;
        currentBalanceRaw -= target.rawAmount;

        console.info(
          `[NANFLIX WALLET] ✔ SEND [${target.role}] (${rawToXnoString(target.rawAmount, 12)} XNO) → ${target.address.slice(0, 13)}... | Hash: ${txHash}`
        );

        if (typeof document !== "undefined") {
          document.dispatchEvent(
            new CustomEvent("nanflix:payment-settled", {
              detail: {
                role: target.role,
                infoHash: target.infoHash,
                peerId: target.peerId,
                recipientWallet: target.address,
                amountXno,
                txHash
              }
            })
          );
        }
      }

      return confirmedHashes;
    } finally {
      if (derived) {
        derived.privateKey = null;
        derived.seed = null;
      }
    }
  });
}

/* ------------------------------------------------------------------------
   6. PUENTE GLOBAL PARA screening.js, taquilla.js Y profile.js
   ------------------------------------------------------------------------ */

export const NanflixWallet = Object.freeze({
  generateSovereignWallet,
  deriveAccountFromSecret,
  receivePending,
  sendBatchPayout,
  xnoToRawBigInt,
  chkToRawBigInt,
  rawToXnoString,
  rawToXnoExact
});

if (typeof window !== "undefined") {
  window.NanflixWallet = NanflixWallet;
}