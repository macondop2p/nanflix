/* ========================================================================
   NANFLIX // 35MM — CARTELERA P2P, VERIFICACIÓN PGP Y RENDERIZADO DE SALA
   ubicacion: nanflix/js/catalog.js (NO BORRAR)
   ======================================================================== */

import {
  ADMIN_PGP_CONFIG,
  CATALOG,
  CHK_CONFIG,
  ENV_CONFIG
} from "./constants.js";
import { state } from "./state.js";
import {
  $,
  formatXno,
  formatChk,
  xnoToChk,
  isValidNanoAddress
} from "./utils.js";
import {
  fetchTextFromMagnet,
  removeTorrentByMagnet
} from "../webtorrent/torrent-control.js";
import { NanFlixP2PLog } from "../webtorrent/console-logs.js";

const SAFE_BG_REGEX = /^(linear-gradient\([#a-zA-Z0-9(),.\s%-]+\)|#[0-9a-fA-F]{3,8})$/;
const CATALOG_FETCH_TIMEOUT_MS = 20000;
const WIRE_CHUNK_BYTES_DEFAULT = 16384;

/* ------------------------------------------------------------------------
   1. SANITIZACIÓN Y VALIDACIÓN DE METADATOS P2P (CONSERVANDO MÉTRICAS CHK/XNO)
   ------------------------------------------------------------------------ */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeBackground(bg) {
  const clean = String(bg || "").trim();
  return SAFE_BG_REGEX.test(clean)
    ? clean
    : "linear-gradient(135deg, #2b1111 0%, #0d0d0d 100%)";
}

function extractInfoHash(magnetURI) {
  const match = String(magnetURI).match(/xt=urn:btih:([a-zA-Z0-9]+)/i);
  return match ? match[1].toLowerCase() : "";
}

function parseDurationMinutes(durationStr, explicitMinutes) {
  const explicit = Number(explicitMinutes);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;

  const str = String(durationStr || "").trim().toUpperCase();
  const minMatch = str.match(/(\d+(?:\.\d+)?)\s*MIN/);
  if (minMatch) return Math.max(1, Number(minMatch[1]));

  const capsMatch = str.match(/(\d+)\s*CAP/);
  if (capsMatch) return Math.max(1, Number(capsMatch[1]) * 45);

  const numeric = Number(str);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

function normalizeAndValidateFilm(raw, index) {
  if (!raw || typeof raw !== "object") return null;

  const title = String(raw.title || "").trim();
  const magnetURI = String(raw.magnetURI || raw.magnet || "").trim();
  const creatorWallet = String(raw.creatorWallet || raw.creator_wallet || "").trim();
  const ratePerMin = Number(raw.ratePerMin ?? raw.rate_per_min ?? 0);

  if (!title || !magnetURI.startsWith("magnet:?xt=urn:btih:")) {
    NanFlixP2PLog.warn(`Título descartado por magnetURI inválido en índice ${index}.`);
    return null;
  }

  if (!isValidNanoAddress(creatorWallet)) {
    NanFlixP2PLog.warn(`"${title}" descartada por creatorWallet Nano inválida:`, creatorWallet);
    return null;
  }

  if (!Number.isFinite(ratePerMin) || ratePerMin < 0) {
    NanFlixP2PLog.warn(`"${title}" descartada por tarifa inválida:`, ratePerMin);
    return null;
  }

  const rawType = String(raw.type || "peliculas").toLowerCase();
  const type = rawType === "series" ? "series" : "peliculas";
  const duration = String(raw.duration || "35MM");
  const durationMinutes = parseDurationMinutes(duration, raw.durationMinutes);

  // Preservar métricas exactas de chunks (16 KB), CHK y XNO firmadas por nanflix-admin
  const wireChunkBytes = Math.max(1024, Number(raw.wireChunkBytes) || WIRE_CHUNK_BYTES_DEFAULT);
  const totalBytes = Math.max(0, Number(raw.totalBytes) || 0);
  const derivedChunks = totalBytes > 0 ? Math.ceil(totalBytes / wireChunkBytes) : 0;
  const totalChunks16KB = Math.max(0, Number(raw.totalChunks16KB) || derivedChunks);

  const pricePerChunkXno =
    Number(raw.pricePerChunkXno) > 0
      ? Number(raw.pricePerChunkXno)
      : CHK_CONFIG.xnoPerChk;

  const chkPerChunk = Math.max(
    1,
    Number(raw.chkPerChunk) || Math.round(pricePerChunkXno / CHK_CONFIG.xnoPerChk)
  );

  const exactTotalXno =
    Number(raw.exactTotalXno) > 0
      ? Number(raw.exactTotalXno)
      : totalChunks16KB > 0
        ? Number((totalChunks16KB * pricePerChunkXno).toFixed(10))
        : 0;

  const visibleTotalXno =
    Number(raw.visibleTotalXno) > 0
      ? Number(raw.visibleTotalXno)
      : Number(exactTotalXno.toFixed(6));

  const exactRatePerMinXno =
    Number(raw.exactRatePerMinXno) > 0
      ? Number(raw.exactRatePerMinXno)
      : exactTotalXno > 0
        ? Number((exactTotalXno / durationMinutes).toFixed(10))
        : ratePerMin;

  const totalChk =
    Number(raw.totalChk) > 0
      ? Math.round(Number(raw.totalChk))
      : totalChunks16KB > 0
        ? totalChunks16KB * chkPerChunk
        : xnoToChk(exactTotalXno);

  const chkPerMin =
    Number(raw.chkPerMin) > 0
      ? Math.round(Number(raw.chkPerMin))
      : totalChk > 0
        ? Math.max(1, Math.round(totalChk / durationMinutes))
        : xnoToChk(ratePerMin);

  const licenseMode =
    String(raw.licenseMode || "").toUpperCase() === "COMMUNITY_FREE"
      ? "COMMUNITY_FREE"
      : "LICENSED";

  return {
    id: raw.id ?? index,
    frame: String(raw.frame || `ROLLO ${String(index + 1).padStart(2, "0")}A // 35MM`),
    type,
    genre: String(raw.genre || "ARCHIVO").toUpperCase(),
    title,
    synopsis: String(
      raw.synopsis ||
      "Proyección directa entre espectadores sin intermediarios. Cada bloque de 16 KB corta un talón verificable hacia el autor y la cabina."
    ),
    year: String(raw.year || "2026"),
    duration,
    durationMinutes,
    format: String(raw.format || "35MM MONO"),
    licenseMode,
    wireChunkBytes,
    totalBytes,
    totalChunks16KB,
    pricePerChunkXno,
    chkPerChunk,
    totalChk,
    chkPerMin,
    ratePerMin,
    visibleTotalXno,
    exactRatePerMinXno,
    exactTotalXno,
    creatorWallet,
    magnetURI,
    infoHash: String(raw.infoHash || extractInfoHash(magnetURI)).toLowerCase(),
    audience: Math.max(0, Number(raw.audience) || 0),
    projectionists: Math.max(0, Number(raw.projectionists) || 0),
    clarity: String(raw.clarity || "100%"),
    featured: Boolean(raw.featured),
    bg: sanitizeBackground(raw.bg)
  };
}

/* ------------------------------------------------------------------------
   2. VERIFICACIÓN CRIPTOGRÁFICA PGP (macondo-claves) Y CACHÉ OFFLINE
   ------------------------------------------------------------------------ */

async function verifyArmoredManifest(armoredText, openpgp, adminPublicKey) {
  const trimmed = String(armoredText || "").trim();

  if (trimmed.startsWith("-----BEGIN PGP SIGNED MESSAGE-----")) {
    const cleartextMessage = await openpgp.readCleartextMessage({
      cleartextMessage: trimmed
    });
    const verificationResult = await openpgp.verify({
      message: cleartextMessage,
      verificationKeys: adminPublicKey
    });

    const primarySignature = verificationResult.signatures?.[0];
    if (!primarySignature) {
      throw new Error("[NANFLIX CATALOG] El manifiesto carece de firma PGP.");
    }

    await primarySignature.verified;
    assertAdminSignerKeyId(primarySignature);
    return cleartextMessage.getText();
  }

  if (trimmed.startsWith("-----BEGIN PGP MESSAGE-----")) {
    const message = await openpgp.readMessage({ armoredMessage: trimmed });
    const verificationResult = await openpgp.verify({
      message,
      verificationKeys: adminPublicKey
    });

    const primarySignature = verificationResult.signatures?.[0];
    if (!primarySignature) {
      throw new Error("[NANFLIX CATALOG] El paquete PGP carece de firma del administrador.");
    }

    await primarySignature.verified;
    assertAdminSignerKeyId(primarySignature);

    const data = verificationResult.data;
    return typeof data === "string" ? data : new TextDecoder("utf-8").decode(data);
  }

  throw new Error("[NANFLIX CATALOG] Formato PGP no reconocido en catalog.json.pgp.");
}

function assertAdminSignerKeyId(signatureObj) {
  const signerKeyId = signatureObj.keyID?.toHex?.().toUpperCase() || "";
  if (signerKeyId && signerKeyId !== ADMIN_PGP_CONFIG.keyId.toUpperCase()) {
    throw new Error(
      `[NANFLIX CATALOG] KeyID firmante (${signerKeyId}) no coincide con ${ADMIN_PGP_CONFIG.uid} (${ADMIN_PGP_CONFIG.keyId}).`
    );
  }
}

export async function verifyAndIngestSignedCatalog(armoredSignedCatalog, sourceMagnetUri = "") {
  const openpgp = window.openpgp;
  if (!openpgp) {
    throw new Error("[NANFLIX CATALOG] OpenPGP.js no disponible para verificar el catálogo.");
  }

  const adminPublicKey = await openpgp.readKey({
    armoredKey: ADMIN_PGP_CONFIG.publicKeyArmored
  });

  const verifiedPlainText = await verifyArmoredManifest(
    armoredSignedCatalog,
    openpgp,
    adminPublicKey
  );

  const parsed = JSON.parse(verifiedPlainText);
  const rawList = Array.isArray(parsed) ? parsed : parsed.catalog;
  if (!Array.isArray(rawList)) {
    throw new Error("[NANFLIX CATALOG] Estructura de catálogo firmado inválida.");
  }

  const validatedCatalog = rawList
    .map((item, idx) => normalizeAndValidateFilm(item, idx))
    .filter(Boolean);

  state.catalog = validatedCatalog;
  state.catalogVerified = true;
  state.catalogSignerFingerprint = ADMIN_PGP_CONFIG.fingerprint;
  if (sourceMagnetUri) {
    state.catalogMagnetUri = sourceMagnetUri;
  }

  persistVerifiedCatalogCache(validatedCatalog, sourceMagnetUri);
  renderCatalog();
  document.dispatchEvent(
    new CustomEvent("nanflix:catalog-updated", { detail: { count: validatedCatalog.length } })
  );

  NanFlixP2PLog.info(
    `Catálogo verificado con PGP ${ADMIN_PGP_CONFIG.shortId} (${validatedCatalog.length} bobinas válidas).`
  );
  return validatedCatalog;
}

export async function syncCatalogFromMagnetPointer(
  catalogMagnetUri,
  { forceRefresh = false, timeoutMs = CATALOG_FETCH_TIMEOUT_MS } = {}
) {
  if (!catalogMagnetUri || !catalogMagnetUri.startsWith("magnet:?xt=urn:btih:")) {
    throw new Error("[NANFLIX CATALOG] Puntero magnet del catálogo inválido o vacío.");
  }

  if (
    !forceRefresh &&
    state.catalogVerified &&
    state.catalog.length > 0 &&
    state.catalogMagnetUri === catalogMagnetUri
  ) {
    NanFlixP2PLog.info("Catálogo P2P al día (mismo InfoHash verificado).");
    return state.catalog;
  }

  const previousMagnet = state.catalogMagnetUri;

  try {
    const armoredText = await fetchTextFromMagnet(catalogMagnetUri, {
      timeoutMs,
      keepSeeding: true,
      fileExtensions: [".pgp", ".asc", ".json"]
    });

    const verifiedList = await verifyAndIngestSignedCatalog(armoredText, catalogMagnetUri);

    if (previousMagnet && previousMagnet !== catalogMagnetUri) {
      removeTorrentByMagnet(previousMagnet);
    }

    return verifiedList;
  } catch (err) {
    removeTorrentByMagnet(catalogMagnetUri);
    NanFlixP2PLog.error("Error sincronizando o verificando catálogo P2P:", err.message || err);
    throw err;
  }
}

function persistVerifiedCatalogCache(catalogItems, magnetURI = "") {
  try {
    localStorage.setItem(
      ENV_CONFIG.catalogCacheKey,
      JSON.stringify({
        signerFingerprint: ADMIN_PGP_CONFIG.fingerprint,
        magnetURI: magnetURI || state.catalogMagnetUri || "",
        cachedAt: new Date().toISOString(),
        items: catalogItems
      })
    );
  } catch (err) {
    NanFlixP2PLog.warn("No se pudo cachear el catálogo verificado:", err.message || err);
  }
}

export function loadCachedCatalogFromStorage() {
  try {
    const raw = localStorage.getItem(ENV_CONFIG.catalogCacheKey);
    if (!raw) return false;

    const cached = JSON.parse(raw);
    if (cached.signerFingerprint !== ADMIN_PGP_CONFIG.fingerprint || !Array.isArray(cached.items)) {
      localStorage.removeItem(ENV_CONFIG.catalogCacheKey);
      return false;
    }

    const validated = cached.items
      .map((item, idx) => normalizeAndValidateFilm(item, idx))
      .filter(Boolean);

    if (!validated.length) return false;

    state.catalog = validated;
    state.catalogVerified = true;
    state.catalogSignerFingerprint = cached.signerFingerprint;
    state.catalogMagnetUri = String(cached.magnetURI || "");

    NanFlixP2PLog.info(`Caché local restaurada (${validated.length} títulos verificados).`);
    return true;
  } catch (err) {
    NanFlixP2PLog.warn("Error leyendo caché de catálogo:", err.message || err);
    return false;
  }
}

/* ------------------------------------------------------------------------
   3. CONSULTORES DE CATÁLOGO PARA OTROS MÓDULOS (SCREENING / GAMIFICATION)
   ------------------------------------------------------------------------ */

export function getCatalogItems() {
  return state.catalog.length > 0 ? state.catalog : CATALOG;
}

export function getFilmById(filmId) {
  const items = getCatalogItems();
  return items.find(f => String(f.id) === String(filmId)) || items[0] || null;
}

/* ------------------------------------------------------------------------
   4. RENDERIZADO DE CARTELERA Y BANNER ESTELAR (UNIFICADO EN CHK + XNO)
   ------------------------------------------------------------------------ */

function formatTicketBadgeText(item) {
  if (item.totalChk > 0) {
    return `${formatChk(item.totalChk, { compact: true })}`;
  }
  if (item.chkPerMin > 0) {
    return `${formatChk(item.chkPerMin, { compact: true })}/M`;
  }
  return `${formatXno(item.ratePerMin)} / M`;
}

function syncHeroBanner(items) {
  const hero = $("heroBanner");
  if (!hero) return;

  const featured = items.find(item => item.featured) || items[0];
  if (!featured) return;

  const titleEl = hero.querySelector(".hero-title");
  const synopsisEl = hero.querySelector(".hero-synopsis");
  const metaTags = hero.querySelectorAll(".hero-meta .meta-tag");
  const playBtn = hero.querySelector("[data-screen-id]");
  const rateBtn = $("heroTaquillaBtn");

  if (titleEl) titleEl.textContent = featured.title;
  if (synopsisEl) synopsisEl.textContent = featured.synopsis;
  if (metaTags[1]) metaTags[1].textContent = `${featured.year} // ${featured.format}`;
  if (metaTags[2]) metaTags[2].textContent = `AFORO: ${featured.audience} ESPECTADORES EN SALA`;
  if (playBtn) playBtn.setAttribute("data-screen-id", String(featured.id));
  if (rateBtn) {
    const spans = rateBtn.querySelectorAll(".xno-ticket__body span");
    if (spans[1]) {
      spans[1].textContent = featured.totalChk > 0
        ? `${formatChk(featured.totalChk, { compact: true })} (${formatXno(featured.exactTotalXno, 8)})`
        : `${formatChk(featured.chkPerMin, { compact: true })} / MIN`;
    }
  }
}

export function renderCatalog() {
  const grid = $("filmGrid");
  if (!grid) return;

  const items = getCatalogItems();
  syncHeroBanner(items);

  if (items.length === 0) {
    grid.innerHTML = `
      <article class="panel-box" style="grid-column: 1 / -1;">
        <div class="filmstrip-code">
          <span>RED P2P // WEBTORRENT</span>
          <span>PGP ${escapeHtml(ADMIN_PGP_CONFIG.shortId)}</span>
        </div>
        <h3 class="panel-subtitle">SINCRONIZANDO CARTELERA VERIFICADA...</h3>
        <p class="panel-copy">
          Descargando manifiesto de bobinas desde los trackers WebRTC y validando la firma criptográfica de <strong>${escapeHtml(ADMIN_PGP_CONFIG.uid)}</strong>.
        </p>
      </article>
    `;
    return;
  }

  const query = state.searchQuery.trim().toLowerCase();
  const filtered = items.filter(item => {
    const matchType = state.currentView === "cartelera" || item.type === state.currentView;
    const matchGenre = state.currentGenre === "ALL" || item.genre === state.currentGenre;
    const matchSearch =
      !query ||
      item.title.toLowerCase().includes(query) ||
      item.genre.toLowerCase().includes(query) ||
      item.frame.toLowerCase().includes(query);
    return matchType && matchGenre && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <article class="panel-box" style="grid-column: 1 / -1;">
        <div class="filmstrip-code">
          <span>ARCHIVO DE SALA</span>
          <span>0 COINCIDENCIAS</span>
        </div>
        <h3 class="panel-subtitle">NO HAY BOBINAS PARA EL FILTRO ACTUAL</h3>
        <p class="panel-copy">
          Prueba limpiando el buscador o seleccionando la pestaña <strong>TODAS</strong> en la cartelera.
        </p>
      </article>
    `;
    return;
  }

  grid.innerHTML = filtered.map(item => `
    <article class="filmstrip-card">
      <div class="filmstrip-code">
        <span>${escapeHtml(item.frame)}</span>
        <span>${state.catalogVerified ? `PGP ${escapeHtml(ADMIN_PGP_CONFIG.shortId)} ✔` : `NITIDEZ ${escapeHtml(item.clarity)}`}</span>
      </div>
      <div class="filmstrip-poster" style="background:${item.bg};">
        <span class="meta-tag">${escapeHtml(item.genre)} // ${escapeHtml(item.year)}</span>
        <h3 class="filmstrip-poster-title">${escapeHtml(item.title)}</h3>
      </div>
      <div class="filmstrip-body">
        <div class="filmstrip-stats">
          <div>AFORO: <strong>${item.audience} EN SALA</strong></div>
          <div>CABINA: <strong>${item.projectionists} PROY.</strong></div>
          <div>DURACIÓN: <strong>${escapeHtml(item.duration)}</strong></div>
          <div>FORMATO: <strong>${escapeHtml(item.format)}</strong></div>
        </div>
        <div class="filmstrip-footer">
          <button type="button" class="xno-ticket" data-open-taquilla="true" title="Bobina: ${item.totalChunks16KB} chunks de 16 KB (${formatChk(item.totalChk)} = ${formatXno(item.exactTotalXno, 8)}) hacia ${escapeHtml(item.creatorWallet)}">
            <span class="xno-ticket__body">
              <span class="ticket-kicker">${item.totalChk > 0 ? "BOBINA" : "ENTRADA"}</span>
              <strong>${escapeHtml(formatTicketBadgeText(item))}</strong>
            </span>
          </button>
          <button type="button" class="stamp-btn stamp-btn--primary tv-focusable" data-screen-id="${escapeHtml(item.id)}">
            ► PROYECTAR
          </button>
        </div>
      </div>
    </article>
  `).join("");
}