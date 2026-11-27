/* ========================================================================
   NANFLIX // 35MM — FIRMA/CIFRADO PGP, HASH SHA-256 Y SIEMBRA WEBTORRENT
   ubicacion: nanflix-admin/js/publisher.js(NO BORRAR)
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

const NANO_REGEX = /^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$/i;
const DEFAULT_FETCH_TIMEOUT_MS = ADMIN_CONFIG.sheetsApi?.timeoutMs || 15000;
const DEFAULT_SEED_TIMEOUT_MS = 15000;

/* ------------------------------------------------------------------------
   1. UTILIDADES DE RED Y VALIDACIÓN DE CARTELERA
   ------------------------------------------------------------------------ */

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await res.text();

    let data;
    try {
      data = JSON.parse(rawText);
    } catch (_) {
      throw new Error(
        `Respuesta no válida de Apps Script (HTTP ${res.status}). Verifica que el Web App esté desplegado para "Cualquier usuario".`
      );
    }

    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Apps Script devolvió error HTTP ${res.status}.`);
    }

    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Tiempo de espera agotado (${timeoutMs / 1000}s) conectando con Google Apps Script.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function validateCatalogItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("El catálogo debe contener al menos una película o serie.");
  }

  items.forEach((item, idx) => {
    const title = String(item?.title || "").trim();
    if (!title) {
      throw new Error(`El ítem #${idx + 1} no tiene título.`);
    }

    const magnetURI = String(item?.magnetURI || "").trim();
    if (!magnetURI.startsWith("magnet:?xt=urn:btih:")) {
      throw new Error(`"${title}" tiene un magnetURI inválido (debe empezar por magnet:?xt=urn:btih:).`);
    }

    const wallet = String(item?.creatorWallet || "").trim();
    if (!NANO_REGEX.test(wallet)) {
      throw new Error(`"${title}" tiene una creatorWallet Nano inválida.`);
    }

    const rate = Number(item?.ratePerMin);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error(`"${title}" tiene una tarifa ratePerMin inválida.`);
    }
  });
}

/* ------------------------------------------------------------------------
   2. CONSULTA DE LLAVES PÚBLICAS ACTIVAS EN GOOGLE SHEETS
   ------------------------------------------------------------------------ */

/**
 * Obtiene las llaves públicas PGP de los espectadores activos desde Google Sheets.
 * @param {string} [endpoint] - URL /exec editable desde la pestaña de Configuración
 */
export async function fetchActiveRecipientKeys(endpoint = ADMIN_CONFIG.sheetsApi.endpoint) {
  const cleanEndpoint = String(endpoint || "").trim();
  if (!cleanEndpoint) {
    throw new Error("Endpoint de Google Apps Script no configurado.");
  }

  const separator = cleanEndpoint.includes("?") ? "&" : "?";
  const url = `${cleanEndpoint}${separator}action=getActivePgpKeys`;
  const data = await fetchJsonWithTimeout(url, { method: "GET", cache: "no-store" });

  return Array.isArray(data.keys) ? data.keys : [];
}

/* ------------------------------------------------------------------------
   3. FIRMA Y CIFRADO PGP (SOPORTE FRASE DE PASO OPCIONAL)
   ------------------------------------------------------------------------ */

/**
 * Firma (y opcionalmente cifra para múltiples destinatarios) el JSON del catálogo.
 * @param {Object} opts
 * @param {Array} opts.catalogItems
 * @param {string} opts.version
 * @param {string} opts.privateKeyArmored - Clave privada de macondo-claves
 * @param {string} [opts.passphrase] - Frase de paso de Kleopatra (opcional si la llave no tiene)
 * @param {"cleartext"|"encrypted"} [opts.pgpMode]
 * @param {Array<string>} [opts.recipientArmoredKeys]
 * @param {string} [opts.theaterWallet]
 */
export async function buildSignedCatalogPgp({
  catalogItems,
  version,
  privateKeyArmored,
  passphrase = "",
  pgpMode = "cleartext",
  recipientArmoredKeys = [],
  theaterWallet = ADMIN_CONFIG.theaterWallet
}) {
  const openpgp = window.openpgp;
  if (!openpgp) {
    throw new Error("OpenPGP.js no está cargado en nanflix-admin/libs/openpgp.min.js.");
  }

  validateCatalogItems(catalogItems);

  const importedPrivKey = await openpgp.readPrivateKey({
    armoredKey: String(privateKeyArmored || "").trim()
  });

  const actualFp = importedPrivKey.getFingerprint().toUpperCase();
  if (actualFp !== ADMIN_CONFIG.adminPgp.fingerprint) {
    throw new Error(
      `La clave privada cargada (${actualFp}) no corresponde a ${ADMIN_CONFIG.adminPgp.uid} (${ADMIN_CONFIG.adminPgp.fingerprint}).`
    );
  }

  // Manejo seguro de frase de paso opcional
  let signingKey = importedPrivKey;
  if (!importedPrivKey.isDecrypted()) {
    if (!passphrase) {
      throw new Error(
        "Esta llave privada PGP está protegida con contraseña. Ingresa la frase de paso en Configuración."
      );
    }
    try {
      signingKey = await openpgp.decryptKey({
        privateKey: importedPrivKey,
        passphrase
      });
    } catch (decryptErr) {
      throw new Error(`Frase de paso PGP incorrecta: ${decryptErr.message}`);
    }
  }

  const payloadObject = {
    schema: "nanflix.catalog.v1",
    version,
    issuedAt: new Date().toISOString(),
    signerFingerprint: ADMIN_CONFIG.adminPgp.fingerprint,
    theaterWallet: String(theaterWallet || ADMIN_CONFIG.theaterWallet).trim(),
    catalog: catalogItems
  };

  const jsonString = JSON.stringify(payloadObject, null, 2);
  const message = await openpgp.createMessage({ text: jsonString });

  if (pgpMode === "encrypted") {
    const publicKeys = [signingKey.toPublic()];
    const seenFingerprints = new Set([actualFp]);

    for (const armored of recipientArmoredKeys) {
      try {
        if (armored && armored.includes("BEGIN PGP PUBLIC KEY BLOCK")) {
          const parsedKey = await openpgp.readKey({ armoredKey: armored });
          const fp = parsedKey.getFingerprint().toUpperCase();
          if (!seenFingerprints.has(fp)) {
            seenFingerprints.add(fp);
            publicKeys.push(parsedKey);
          }
        }
      } catch (_) {
        // Ignorar entradas corruptas o no-ASCII-armor en la hoja
      }
    }

    const encryptedArmored = await openpgp.encrypt({
      message,
      encryptionKeys: publicKeys,
      signingKeys: signingKey
    });

    return {
      armoredOutput: encryptedArmored,
      recipientsCount: publicKeys.length,
      byteLength: new TextEncoder().encode(encryptedArmored).length
    };
  }

  // Modo Cleartext Signed Message
  const cleartextSigned = await openpgp.sign({
    message,
    signingKeys: signingKey
  });

  return {
    armoredOutput: cleartextSigned,
    recipientsCount: 0,
    byteLength: new TextEncoder().encode(cleartextSigned).length
  };
}

/* ------------------------------------------------------------------------
   4. HASH SHA-256 Y SIEMBRA EN WEBTORRENT
   ------------------------------------------------------------------------ */

/**
 * Calcula SHA-256 hexadecimal del archivo catalog.json.pgp generado.
 */
export async function computeSha256Hex(textContent) {
  const bytes = new TextEncoder().encode(textContent);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Siembra catalog.json.pgp vía WebTorrent y devuelve el magnetURI activo.
 * @param {string} armoredContent
 * @param {{ client?: Object, trackers?: string[], timeoutMs?: number }} [options]
 */
export function seedCatalogPgpTorrent(armoredContent, options = {}) {
  const client = options.client || window.adminTorrentClient;
  const trackers = Array.isArray(options.trackers) && options.trackers.length > 0
    ? options.trackers
    : ADMIN_CONFIG.trackers;
  const timeoutMs = options.timeoutMs || DEFAULT_SEED_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    if (!client) {
      reject(new Error("Cliente WebTorrent no inicializado en nanflix-admin."));
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`Tiempo agotado (${timeoutMs / 1000}s) inicializando la siembra WebTorrent.`));
    }, timeoutMs);

    const blob = new Blob([armoredContent], {
      type: "application/pgp-encrypted;charset=utf-8"
    });
    const file = new File([blob], "catalog.json.pgp", {
      type: "application/pgp-encrypted"
    });

    client.seed(file, { announce: trackers }, torrent => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      resolve({
        magnetURI: torrent.magnetURI,
        infoHash: torrent.infoHash,
        torrent
      });
    });
  });
}

/* ------------------------------------------------------------------------
   5. PUBLICACIÓN DEL PUNTERO EN GOOGLE SHEETS (Codigo.gs)
   ------------------------------------------------------------------------ */

/**
 * Envía el nuevo puntero magnético a Google Sheets (Codigo.gs -> updateCatalogPointer).
 */
export async function publishPointerToSheets({
  endpoint = ADMIN_CONFIG.sheetsApi.endpoint,
  version,
  magnetURI,
  sha256,
  adminSecret
}) {
  const cleanEndpoint = String(endpoint || "").trim();
  if (!cleanEndpoint) {
    throw new Error("Endpoint de Google Apps Script no configurado.");
  }
  if (!adminSecret) {
    throw new Error("Debes ingresar el ADMIN_API_SECRET configurado en Apps Script.");
  }

  return fetchJsonWithTimeout(cleanEndpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      action: "updateCatalogPointer",
      version,
      magnetURI,
      sha256,
      adminFingerprint: ADMIN_CONFIG.adminPgp.fingerprint,
      adminSecret
    })
  });
}