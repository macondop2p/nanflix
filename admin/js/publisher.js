/* ============================================================================
   NANFLIX ADMIN — FIRMA / CIFRADO PGP, SIEMBRA DE CATÁLOGO Y PUNTERO SHEETS
   Ubicación: nanflix/admin/js/publisher.js
   ============================================================================ */

import { ADMIN_CONFIG } from "./config.js";
import { getRuntimeSettings, getEffectiveTrackers } from "./settings-store.js";
import { initWebTorrentSeeder } from "./pricing-swarm.js";
import { logAdmin, isValidNanoAddress } from "./utils.js";

const BTIH_REGEX = /^magnet:\?xt=urn:btih:([a-fA-F0-9]{40}|[a-zA-Z2-7]{32})(?:&|$)/i;
const LOG_TAG = "[NANFLIX ADMIN // PUBLISHER]";

function logPublisher(level, message, meta = null) {
  const logger = console[level] || console.log;
  if (meta !== null && meta !== undefined) {
    logger(`${LOG_TAG} ${message}`, meta);
  } else {
    logger(`${LOG_TAG} ${message}`);
  }
  logAdmin(message);
}

function getOpenPgp() {
  if (!window.openpgp) {
    throw new Error("La librería openpgp.min.js no está disponible en window.openpgp.");
  }
  return window.openpgp;
}

function getOrCreateAdminTorrentClient() {
  if (window.adminTorrentClient && !window.adminTorrentClient.destroyed) {
    return window.adminTorrentClient;
  }
  const initialized = initWebTorrentSeeder();
  if (initialized) {
    return initialized;
  }
  if (!window.WebTorrent) {
    throw new Error("La librería webtorrent.min.js no está disponible en window.WebTorrent.");
  }
  window.adminTorrentClient = new window.WebTorrent();
  return window.adminTorrentClient;
}

export async function computeSha256Hex(text) {
  const data = new TextEncoder().encode(String(text || ""));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Consulta las llaves públicas PGP de suscriptores activos en Google Apps Script.
 */
export async function fetchActiveRecipientKeys(sheetsEndpoint = "", timeoutMs = 15000) {
  const settings = getRuntimeSettings();
  const endpoint = String(sheetsEndpoint || settings.sheetsEndpoint || "").trim();
  if (!endpoint) {
    throw new Error("No se ha configurado el endpoint de Google Apps Script (sheetsEndpoint).");
  }

  const url = new URL(endpoint);
  url.searchParams.set("action", "getActiveUsers");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url.toString(), {
      cache: "no-store",
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `Error consultando llaves PGP activas (HTTP ${res.status}).`);
    }

    const rawList = Array.isArray(data)
      ? data
      : Array.isArray(data?.users)
        ? data.users
        : Array.isArray(data?.recipients)
          ? data.recipients
          : [];

    return rawList
      .map((entry) => {
        if (typeof entry === "string") {
          return { pgpPublicKey: entry.trim() };
        }
        return {
          ...entry,
          pgpPublicKey: String(
            entry?.pgpPublicKey || entry?.publicKey || entry?.pgpKey || ""
          ).trim()
        };
      })
      .filter((u) => u.pgpPublicKey.includes("BEGIN PGP PUBLIC KEY BLOCK"));
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Tiempo agotado (${timeoutMs / 1000}s) obteniendo llaves públicas de Sheets.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Valida la integridad de las bobinas de la cartelera antes de firmar o publicar:
 * - Título obligatorio
 * - BTIH válido (40 caracteres hex o 32 caracteres Base32)
 * - Sin infoHash duplicados en el mismo catálogo
 * - Wallet del creador válida (si se especifica)
 */
export function validateCatalogItems(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("La cartelera está vacía. Agrega al menos una bobina antes de publicar.");
  }

  const seenHashes = new Set();

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx] || {};
    const label = String(item.title || `Bobina #${idx + 1}`).trim();

    if (!String(item.title || "").trim()) {
      throw new Error(`La bobina #${idx + 1} no tiene título asignado.`);
    }

    const magnetURI = String(item.magnetURI || "").trim();
    const btihMatch = magnetURI.match(BTIH_REGEX);
    if (!btihMatch) {
      throw new Error(
        `"${label}" tiene un enlace magnetURI o BTIH inválido (se requieren 40 caracteres hex o 32 Base32).`
      );
    }

    const normalizedHash = btihMatch[1].toLowerCase();
    if (seenHashes.has(normalizedHash)) {
      throw new Error(`El infoHash "${normalizedHash}" está duplicado en la cartelera ("${label}").`);
    }
    seenHashes.add(normalizedHash);

    const creatorWallet = String(item.creatorWallet || "").trim();
    if (creatorWallet && !isValidNanoAddress(creatorWallet)) {
      throw new Error(`La billetera Nano del creador en "${label}" es inválida: ${creatorWallet}`);
    }
  }

  return true;
}

/**
 * Construye, firma (cleartext) o cifra (encrypted) el manifiesto catalog.json.pgp.
 * Soporta tanto la firma de argumentos de pipeline-controller.js como llamadas directas.
 */
export async function buildSignedCatalogPgp({
  catalogItems,
  items,
  version = "v1.0.0",
  pgpMode = "cleartext",
  privateKeyArmored = "",
  passphrase = "",
  recipientArmoredKeys,
  viewerPublicKeysArmored,
  theaterWallet = "",
  metadata = {}
} = {}) {
  const resolvedItems = Array.isArray(catalogItems)
    ? catalogItems
    : Array.isArray(items)
      ? items
      : [];

  validateCatalogItems(resolvedItems);
  const openpgp = getOpenPgp();

  const armoredPriv = String(privateKeyArmored || "").trim();
  if (!armoredPriv) {
    throw new Error("Falta la llave privada PGP del administrador para firmar el catálogo.");
  }

  let signingKey = await openpgp.readPrivateKey({ armoredKey: armoredPriv });
  if (!signingKey.isDecrypted()) {
    const pass = String(passphrase || "");
    if (!pass) {
      throw new Error("La llave privada PGP está protegida con contraseña (passphrase vacía).");
    }
    signingKey = await openpgp.decryptKey({
      privateKey: signingKey,
      passphrase: pass
    });
  }

  const fingerprint = signingKey.getFingerprint().toUpperCase();
  const cleanTheaterWallet = String(theaterWallet || getRuntimeSettings().theaterWallet || "")
    .trim()
    .toLowerCase()
    .replace(/^xrb_/, "nano_");

  const catalogPayload = {
    schema: "nanflix-catalog-v1",
    version: String(version || "v1.0.0"),
    publishedAt: new Date().toISOString(),
    signerFingerprint: fingerprint,
    issuerFingerprint: fingerprint,
    ...(cleanTheaterWallet ? { theaterWallet: cleanTheaterWallet } : {}),
    totalReels: resolvedItems.length,
    ...metadata,
    catalog: resolvedItems,
    reels: resolvedItems
  };

  const jsonPlaintext = JSON.stringify(catalogPayload, null, 2);
  let armoredOutput = "";

  if (pgpMode === "encrypted") {
    const validRecipientKeys = [signingKey.toPublic()];
    const rawViewerKeys = Array.isArray(recipientArmoredKeys)
      ? recipientArmoredKeys
      : Array.isArray(viewerPublicKeysArmored)
        ? viewerPublicKeysArmored
        : [];

    for (let i = 0; i < rawViewerKeys.length; i += 1) {
      const armoredPub = String(rawViewerKeys[i] || "").trim();
      if (!armoredPub) continue;

      try {
        const parsedKey = await openpgp.readKey({ armoredKey: armoredPub });
        const expTime = await parsedKey.getExpirationTime().catch(() => null);
        if (expTime instanceof Date && expTime.getTime() <= Date.now()) {
          logPublisher(
            "warn",
            `Llave pública PGP de espectador #${i + 1} (${parsedKey.getFingerprint().toUpperCase()}) expirada; omitida del cifrado.`
          );
          continue;
        }
        validRecipientKeys.push(parsedKey);
      } catch (keyErr) {
        logPublisher(
          "warn",
          `Llave pública PGP de espectador #${i + 1} inválida y omitida: ${keyErr?.message || keyErr}`
        );
      }
    }

    const message = await openpgp.createMessage({ text: jsonPlaintext });
    armoredOutput = await openpgp.encrypt({
      message,
      encryptionKeys: validRecipientKeys,
      signingKeys: signingKey
    });
  } else {
    const message = await openpgp.createCleartextMessage({ text: jsonPlaintext });
    armoredOutput = await openpgp.sign({
      message,
      signingKeys: signingKey
    });
  }

  const sha256 = await computeSha256Hex(armoredOutput);
  const byteLength = new TextEncoder().encode(armoredOutput).byteLength;

  return {
    armoredOutput,
    armoredText: armoredOutput,
    sha256,
    byteLength,
    bytes: byteLength,
    version: catalogPayload.version,
    pgpMode,
    signerFingerprint: fingerprint,
    issuerFingerprint: fingerprint
  };
}

/**
 * Destruye instancias previas de 'catalog.json.pgp' en WebTorrent y siembra la nueva versión.
 * Soporta tanto `seedCatalogPgpTorrent(armoredText, { trackers })` como `seedCatalogPgpTorrent({ armoredText, trackers })`.
 */
export async function seedCatalogPgpTorrent(arg1, arg2 = {}) {
  const opts = typeof arg1 === "string"
    ? { armoredText: arg1, ...(arg2 || {}) }
    : (arg1 || {});

  const content = String(opts.armoredText || opts.armoredOutput || "").trim();
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 15000;

  if (!content) {
    throw new Error("El contenido firmado catalog.json.pgp está vacío.");
  }

  const client = getOrCreateAdminTorrentClient();
  const settings = getRuntimeSettings();

  const announceList = Array.isArray(opts.trackers) && opts.trackers.length > 0
    ? opts.trackers
    : getEffectiveTrackers().length > 0
      ? getEffectiveTrackers()
      : [
          settings.dedicatedTracker || ADMIN_CONFIG.dedicatedNode?.trackerWsUrl || "ws://127.0.0.1:8000",
          "ws://localhost:8000",
          "wss://tracker.openwebtorrent.com",
          "wss://tracker.webtorrent.dev"
        ].filter(Boolean);

  const staleTorrents = [...(client.torrents || [])].filter(
    (t) => t && t.name === "catalog.json.pgp"
  );
  for (const stale of staleTorrents) {
    await new Promise((resolve) => {
      try {
        stale.destroy({ destroyStore: true }, () => resolve());
      } catch {
        resolve();
      }
    });
  }

  const file = new File([content], "catalog.json.pgp", {
    type: "application/pgp-signature"
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let torrentRef = null;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        torrentRef?.destroy?.({ destroyStore: true });
      } catch {}
      reject(
        new Error(
          `Tiempo de espera agotado (${timeoutMs / 1000}s) sembrando catalog.json.pgp en WebTorrent.`
        )
      );
    }, timeoutMs);

    try {
      torrentRef = client.seed(file, { announce: announceList }, (torrent) => {
        if (settled) {
          try {
            torrent?.destroy?.({ destroyStore: true });
          } catch {}
          return;
        }
        settled = true;
        clearTimeout(timer);

        resolve({
          infoHash: torrent.infoHash,
          magnetURI: torrent.magnetURI,
          torrent,
          bytes: file.size,
          trackers: announceList
        });
      });

      torrentRef?.once?.("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    }
  });
}

/**
 * Publica el puntero maestro hacia Google Apps Script / Sheets evitando preflight CORS.
 */
export async function publishPointerToSheets({
  endpoint = "",
  sheetsEndpoint = "",
  version = "",
  magnetURI = "",
  sha256 = "",
  adminSecret = "",
  adminApiSecret = "",
  pointerPayload = {},
  timeoutMs = 15000
} = {}) {
  const settings = getRuntimeSettings();
  const targetEndpoint = String(endpoint || sheetsEndpoint || settings.sheetsEndpoint || "").trim();
  const resolvedSecret = String(adminSecret || adminApiSecret || settings.adminApiSecret || "").trim();

  if (!targetEndpoint) {
    throw new Error("No se ha configurado el endpoint de Google Apps Script (sheetsEndpoint).");
  }

  const normalizedPayload = {
    ...(version ? { version } : {}),
    ...(magnetURI ? { magnetURI } : {}),
    ...(sha256 ? { sha256 } : {}),
    ...pointerPayload
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // text/plain evita el preflight OPTIONS en Google Apps Script /exec
    const res = await fetch(targetEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action: "publishCatalogPointer",
        adminSecret: resolvedSecret,
        ...normalizedPayload
      }),
      signal: controller.signal
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      throw new Error(data?.error || `Error publicando puntero en Apps Script (HTTP ${res.status})`);
    }

    return {
      ok: true,
      pointer: data.pointer || normalizedPayload,
      magnetURI: normalizedPayload.magnetURI || ""
    };
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Tiempo de espera agotado (${timeoutMs / 1000}s) conectando con Google Apps Script.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const publishCatalogPointerToSheets = publishPointerToSheets;