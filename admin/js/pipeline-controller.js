/* ========================================================================
   NANFLIX // 35MM — PIPELINE MAESTRO (PGP → P2P → SHEETS) Y PULL REMOTO
   ubicacion: nanflix-admin/js/pipeline-controller.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";
import {
  fetchActiveRecipientKeys,
  buildSignedCatalogPgp,
  computeSha256Hex,
  seedCatalogPgpTorrent,
  publishPointerToSheets
} from "./publisher.js";
import { $, logAdmin } from "./utils.js";
import { getRuntimeSettings, getEffectiveTrackers } from "./settings-store.js";
import { recalculateCatalogPricingFromTorrents } from "./pricing-swarm.js";
import { getCatalogArrayFromEditor, writeCatalogArrayToEditor } from "./reels-crud.js";

const LOG_TAG = "[NANFLIX ADMIN // PIPELINE]";
const PIPELINE_STEPS = Object.freeze(["stepValidate", "stepPgp", "stepSeed", "stepSheets"]);

let currentSignedArtifact = null;
let activeCatalogTorrentMagnet = "";
let isPublishing = false;

function logPipeline(level, message, { ui = false, meta = null } = {}) {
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

function bumpPatchVersion(versionStr) {
  const match = String(versionStr || "").trim().match(/^(v?\d+\.\d+\.)(\d+)$/i);
  if (!match) return versionStr || "v1.0.1";
  return `${match[1]}${Number(match[2]) + 1}`;
}

export function switchAdminTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  document.querySelectorAll(".tab-panel").forEach(panel => {
    const active = panel.id === `tab-${tabName}`;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  });
}

export function setPipelineStep(activeStepId, message, { show = true, isError = false } = {}) {
  const bar = $("publishPipelineBar");
  if (!bar) return;
  bar.hidden = !show;
  bar.classList.toggle("pipeline-error", isError);

  const isCompletedAll = activeStepId === "done" && !isError;
  const activeIdx = isCompletedAll ? PIPELINE_STEPS.length : PIPELINE_STEPS.indexOf(activeStepId);

  PIPELINE_STEPS.forEach((stepId, idx) => {
    const el = $(stepId);
    if (!el) return;
    el.classList.toggle("done", isCompletedAll || (activeIdx > idx && !isError));
    el.classList.toggle("active", !isCompletedAll && activeIdx === idx);
  });

  if ($("pipelineMessage")) {
    $("pipelineMessage").textContent = message;
  }
}

export async function handleMasterPublishPipeline() {
  if (isPublishing) return;
  isPublishing = true;

  const masterBtn = $("masterPublishBtn");
  if (masterBtn) masterBtn.disabled = true;

  const t0 = performance.now();
  let currentStep = "stepValidate";

  try {
    const settings = getRuntimeSettings();

    // PASO 1: VALIDAR CREDENCIALES Y CARTELERA
    currentStep = "stepValidate";
    setPipelineStep(currentStep, "Validando bobinas, llave PGP y secreto de Apps Script...");
    logPipeline("info", "Fase 1/4: Validando credenciales y cartelera...");

    const rawItems = getCatalogArrayFromEditor();
    if (!rawItems.length) {
      throw new Error("La cartelera está vacía. Agrega al menos una bobina antes de publicar.");
    }

    const privateKeyArmored = $("adminPrivateKeyInput")?.value.trim();
    if (!privateKeyArmored) {
      switchAdminTab("settings");
      throw new Error("Falta la clave privada PGP de administrador en la pestaña [3. CONFIGURACIÓN].");
    }

    const adminSecret = $("adminApiSecretInput")?.value.trim();
    const sheetsEndpoint = $("sheetsEndpointInput")?.value.trim() || settings.sheetsEndpoint;
    if (!adminSecret || !sheetsEndpoint) {
      switchAdminTab("settings");
      throw new Error("Configura el Endpoint (/exec) y ADMIN_API_SECRET en la pestaña [3. CONFIGURACIÓN].");
    }

    const version = $("catalogVersionInput")?.value.trim() || "v1.0.1";
    const pgpMode = $("pgpModeSelect")?.value || "cleartext";
    const passphrase = $("adminPassphraseInput")?.value || "";

    const catalogItems = await recalculateCatalogPricingFromTorrents(rawItems);
    writeCatalogArrayToEditor(catalogItems);
    logPipeline("debug", `Cartelera validada y tarifada (${catalogItems.length} bobinas, versión ${version}).`);

    // PASO 2: FIRMAR / CIFRAR CON OPENPGP.JS
    currentStep = "stepPgp";
    setPipelineStep(currentStep, `Firmando catálogo ${version} con OpenPGP (${pgpMode.toUpperCase()})...`);
    logPipeline("info", `Fase 2/4: Firmando catálogo ${version} en modo ${pgpMode.toUpperCase()}...`);

    let recipientKeys = [];
    if (pgpMode === "encrypted") {
      logPipeline("info", "Consultando llaves públicas PGP activas en Google Sheets...", { ui: true });
      const activeUsers = await fetchActiveRecipientKeys(sheetsEndpoint);
      recipientKeys = activeUsers.map(u => u.pgpPublicKey).filter(Boolean);
      logPipeline("info", `Llaves activas recuperadas: ${recipientKeys.length} destinatarios.`, { ui: true });
    }

    const signedResult = await buildSignedCatalogPgp({
      catalogItems,
      version,
      privateKeyArmored,
      passphrase,
      pgpMode,
      recipientArmoredKeys: recipientKeys,
      theaterWallet: settings.theaterWallet
    });

    const sha256 = await computeSha256Hex(signedResult.armoredOutput);

    currentSignedArtifact = {
      version,
      pgpMode,
      sha256,
      armoredOutput: signedResult.armoredOutput
    };

    if ($("outVersion")) $("outVersion").textContent = version;
    if ($("outSha256")) $("outSha256").textContent = sha256;
    if ($("pgpOutputPreview")) $("pgpOutputPreview").value = signedResult.armoredOutput;
    if ($("downloadPgpBtn")) $("downloadPgpBtn").disabled = false;

    logPipeline(
      "info",
      `✔ catalog.json.pgp firmado (${signedResult.byteLength} bytes | SHA-256: ${sha256.slice(0, 16)}...).`,
      { ui: true, meta: { version, pgpMode, sha256, bytes: signedResult.byteLength } }
    );

    // PASO 3: SEMBRAR TORRENT EN WEBTORRENT
    currentStep = "stepSeed";
    setPipelineStep(currentStep, "Sembrando catalog.json.pgp en trackers P2P...");
    logPipeline("info", "Fase 3/4: Sembrando catalog.json.pgp en swarm WebTorrent...");

    if (activeCatalogTorrentMagnet && window.adminTorrentClient) {
      try {
        window.adminTorrentClient.remove(activeCatalogTorrentMagnet, { destroyStore: true });
      } catch (_) {}
    }

    const { magnetURI, infoHash, torrent } = await seedCatalogPgpTorrent(
      signedResult.armoredOutput,
      { trackers: getEffectiveTrackers() }
    );
    activeCatalogTorrentMagnet = magnetURI;

    if ($("outMagnet")) $("outMagnet").textContent = magnetURI;
    if ($("copyMagnetBtn")) $("copyMagnetBtn").hidden = false;
    if ($("swarmStatus")) $("swarmStatus").textContent = `SEEDING: ${infoHash.slice(0, 10)}...`;
    if ($("outSeedingInfo")) {
      $("outSeedingInfo").textContent = `Activo (InfoHash: ${infoHash}) — Mantén esta pestaña abierta para servir el catálogo.`;
    }

    torrent.on("wire", () => {
      if ($("outSeedingInfo")) {
        $("outSeedingInfo").textContent = `Sirviendo a ${torrent.numPeers} peer(s) | Subido: ${(torrent.uploaded / 1024).toFixed(1)} KB`;
      }
    });

    logPipeline("info", `✔ Torrent sembrado en swarm (InfoHash: ${infoHash}).`, {
      ui: true,
      meta: { infoHash, magnetURI }
    });

    // PASO 4: PUBLICAR PUNTERO EN GOOGLE SHEETS
    currentStep = "stepSheets";
    setPipelineStep(currentStep, "Actualizando Catalogo_Puntero en Google Sheets...");
    logPipeline("info", `Fase 4/4: Publicando puntero ${version} en Apps Script...`);

    const sheetRes = await publishPointerToSheets({
      endpoint: sheetsEndpoint,
      version,
      magnetURI,
      sha256,
      adminSecret
    });

    const publishedVersion = sheetRes?.pointer?.version || version;
    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);

    // Preparar automáticamente la siguiente versión patch en el input para evitar colisiones
    if ($("catalogVersionInput")) {
      $("catalogVersionInput").value = bumpPatchVersion(publishedVersion);
    }

    setPipelineStep(
      "done",
      `✔ PUBLICADO EN PRODUCCIÓN: Versión ${publishedVersion} activa (SHA-256: ${sha256.slice(0, 12)}...)`
    );
    logPipeline(
      "info",
      `✔ PUBLICADO EN PRODUCCIÓN en ${elapsedSec}s: Versión ${publishedVersion} activa para nanflix-pwa.`,
      { ui: true, meta: sheetRes }
    );
  } catch (err) {
    setPipelineStep(currentStep, `ERROR en ${currentStep}: ${err.message}`, { isError: true });
    logPipeline("error", `ERROR EN PIPELINE (${currentStep}): ${err.message}`, {
      ui: true,
      meta: err
    });
    alert(err.message);
  } finally {
    isPublishing = false;
    if (masterBtn) masterBtn.disabled = false;
  }
}

export async function pullRemoteCurrentCatalog() {
  const btn = $("pullRemoteCatalogBtn");
  const endpoint = $("sheetsEndpointInput")?.value.trim() || getRuntimeSettings().sheetsEndpoint;
  if (!endpoint) {
    alert("Configura primero el Endpoint (/exec) de Apps Script.");
    return;
  }

  if (btn) btn.disabled = true;

  try {
    logPipeline("info", "Consultando puntero de catálogo vigente en Google Sheets...", { ui: true });
    const url = new URL(endpoint);
    url.searchParams.set("action", "getCatalogPointer");

    const res = await fetch(url.toString(), { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} consultando Apps Script.`);

    const data = await res.json();
    if (data && data.ok === false) {
      throw new Error(data.error || "Apps Script devolvió error al leer Catalogo_Puntero.");
    }

    const pointer = data?.pointer || data;
    if (!pointer?.magnetURI) {
      throw new Error("No hay ningún puntero magnético publicado aún en Google Sheets.");
    }

    logPipeline("info", `Descargando manifiesto vigente (${pointer.version || "actual"}) vía WebTorrent...`, {
      ui: true,
      meta: pointer
    });

    const client = window.adminTorrentClient;
    if (!client) throw new Error("Cliente WebTorrent no inicializado.");

    const armoredText = await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error("Tiempo agotado (25s) descargando catalog.json.pgp del swarm."));
      }, 25000);

      const readFilesFromTorrent = torrent => {
        const file =
          torrent.files.find(f => f.name.endsWith(".pgp") || f.name.endsWith(".asc") || f.name.endsWith(".json")) ||
          torrent.files[0];

        if (!file) {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(new Error("El torrent del catálogo no contiene archivos."));
          }
          return;
        }

        file.getBuffer((err, buf) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve(new TextDecoder("utf-8").decode(buf));
        });
      };

      const existing = client.get(pointer.magnetURI);
      if (existing) {
        if (existing.ready && existing.files?.length) {
          readFilesFromTorrent(existing);
        } else {
          existing.once("ready", () => readFilesFromTorrent(existing));
        }
        return;
      }

      client.add(pointer.magnetURI, { announce: getEffectiveTrackers() }, readFilesFromTorrent);
    });

    // Verificar integridad SHA-256 si el puntero en Sheets la declara
    if (pointer.sha256) {
      const actualSha256 = await computeSha256Hex(armoredText);
      if (actualSha256.toLowerCase() !== String(pointer.sha256).trim().toLowerCase()) {
        throw new Error(
          `Integridad SHA-256 comprometida: esperado ${pointer.sha256.slice(0, 12)}..., recibido ${actualSha256.slice(0, 12)}...`
        );
      }
      logPipeline("debug", `SHA-256 remoto verificado (${actualSha256.slice(0, 16)}...).`);
    }

    let jsonText = armoredText;
    if (armoredText.includes("BEGIN PGP SIGNED MESSAGE")) {
      const msg = await window.openpgp.readCleartextMessage({ cleartextMessage: armoredText });
      jsonText = msg.getText();
    } else if (armoredText.includes("BEGIN PGP MESSAGE")) {
      const privArmored = $("adminPrivateKeyInput")?.value.trim();
      if (!privArmored) {
        throw new Error("El catálogo remoto está cifrado. Carga tu clave privada PGP en Configuración para descifrarlo.");
      }
      let privKey = await window.openpgp.readPrivateKey({ armoredKey: privArmored });
      const pass = $("adminPassphraseInput")?.value || "";
      if (!privKey.isDecrypted()) {
        privKey = await window.openpgp.decryptKey({ privateKey: privKey, passphrase: pass });
      }
      const message = await window.openpgp.readMessage({ armoredMessage: armoredText });
      const { data: decrypted } = await window.openpgp.decrypt({ message, decryptionKeys: privKey });
      jsonText = decrypted;
    }

    const parsed = JSON.parse(jsonText);
    if (
      parsed.signerFingerprint &&
      parsed.signerFingerprint.toUpperCase() !== ADMIN_CONFIG.adminPgp.fingerprint
    ) {
      logPipeline("warn", `Advertencia: huella firmante (${parsed.signerFingerprint}) difiere de ADMIN_CONFIG.`);
    }

    const items = Array.isArray(parsed) ? parsed : parsed.catalog;
    if (!Array.isArray(items)) throw new Error("Formato de catálogo remoto no reconocido.");

    writeCatalogArrayToEditor(items);
    if (pointer.version && $("catalogVersionInput")) {
      $("catalogVersionInput").value = bumpPatchVersion(pointer.version);
    }

    logPipeline(
      "info",
      `✔ Catálogo vigente (${pointer.version || "remoto"}) cargado (${items.length} bobinas).`,
      { ui: true, meta: { version: pointer.version, count: items.length } }
    );
  } catch (err) {
    logPipeline("error", `ERROR cargando catálogo remoto: ${err.message}`, { ui: true, meta: err });
    alert(err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function downloadArtifact() {
  if (!currentSignedArtifact) return;
  const blob = new Blob([currentSignedArtifact.armoredOutput], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `catalog-${currentSignedArtifact.version || "signed"}.json.pgp`;
  a.click();
  URL.revokeObjectURL(a.href);
}