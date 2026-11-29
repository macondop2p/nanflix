/* ========================================================================
   NANFLIX // 35MM — PIPELINE MAESTRO (PGP → P2P → SHEETS) Y PULL REMOTO
   ubicacion: nanflix-admin/js/pipeline-controller.js
   ======================================================================== */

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

let currentSignedArtifact = null;
let activeCatalogTorrentMagnet = "";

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

  const steps = ["stepValidate", "stepPgp", "stepSeed", "stepSheets"];
  const activeIdx = steps.indexOf(activeStepId);

  steps.forEach((stepId, idx) => {
    const el = $(stepId);
    if (!el) return;
    el.classList.toggle("done", activeIdx > idx && !isError);
    el.classList.toggle("active", activeIdx === idx);
  });

  if ($("pipelineMessage")) {
    $("pipelineMessage").textContent = message;
  }
}

export async function handleMasterPublishPipeline() {
  const masterBtn = $("masterPublishBtn");
  if (masterBtn) masterBtn.disabled = true;

  try {
    const settings = getRuntimeSettings();

    // PASO 1: VALIDAR CREDENCIALES Y CARTELERA
    setPipelineStep("stepValidate", "Validando bobinas, llave PGP y secreto de Apps Script...");
    const rawItems = getCatalogArrayFromEditor();
    if (!rawItems.length) {
      throw new Error("La cartelera está vacía. Agrega al menos una bobina antes de publicar.");
    }

    const privateKeyArmored = $("adminPrivateKeyInput")?.value.trim();
    if (!privateKeyArmored) {
      switchAdminTab("settings");
      throw new Error("Falta la clave privada PGP de administrador en la pestaña [2. CONFIGURACIÓN].");
    }

    const adminSecret = $("adminApiSecretInput")?.value.trim();
    const sheetsEndpoint = $("sheetsEndpointInput")?.value.trim() || settings.sheetsEndpoint;
    if (!adminSecret || !sheetsEndpoint) {
      switchAdminTab("settings");
      throw new Error("Configura el Endpoint (/exec) y ADMIN_API_SECRET en la pestaña [2. CONFIGURACIÓN].");
    }

    const version = $("catalogVersionInput")?.value.trim() || "v1.0.1";
    const pgpMode = $("pgpModeSelect")?.value || "cleartext";
    const passphrase = $("adminPassphraseInput")?.value || "";

    const catalogItems = await recalculateCatalogPricingFromTorrents(rawItems);
    writeCatalogArrayToEditor(catalogItems);

    // PASO 2: FIRMAR / CIFRAR CON OPENPGP.JS
    setPipelineStep("stepPgp", `Firmando catálogo ${version} con OpenPGP (${pgpMode.toUpperCase()})...`);
    let recipientKeys = [];
    if (pgpMode === "encrypted") {
      logAdmin("Consultando llaves públicas PGP activas en Google Sheets...");
      const activeUsers = await fetchActiveRecipientKeys(sheetsEndpoint);
      recipientKeys = activeUsers.map(u => u.pgpPublicKey).filter(Boolean);
      logAdmin(`Llaves activas recuperadas: ${recipientKeys.length} destinatarios.`);
    }

    const signedResult = await buildSignedCatalogPgp({
      catalogItems,
      version,
      privateKeyArmored,
      passphrase,
      pgpMode,
      recipientArmoredKeys: recipientKeys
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

    logAdmin(`✔ catalog.json.pgp firmado (${signedResult.byteLength} bytes | SHA-256: ${sha256.slice(0, 16)}...).`);

    // PASO 3: SEMBRAR TORRENT EN WEBTORRENT
    setPipelineStep("stepSeed", "Sembrando catalog.json.pgp en trackers P2P...");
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

    logAdmin(`✔ Torrent sembrado en swarm: ${magnetURI}`);

    // PASO 4: PUBLICAR PUNTERO EN GOOGLE SHEETS
    setPipelineStep("stepSheets", "Actualizando Catalogo_Puntero en Google Sheets...");
    const sheetRes = await publishPointerToSheets({
      endpoint: sheetsEndpoint,
      version,
      magnetURI,
      sha256,
      adminSecret
    });

    const publishedVersion = sheetRes?.pointer?.version || version;
    setPipelineStep(
      "done",
      `✔ PUBLICADO EN PRODUCCIÓN: Versión ${publishedVersion} activa (SHA-256: ${sha256.slice(0, 12)}...)`
    );
    logAdmin(`✔ PUBLICADO EN PRODUCCIÓN: Versión ${publishedVersion} activa para nanflix-pwa.`);
  } catch (err) {
    setPipelineStep("stepValidate", `ERROR: ${err.message}`, { isError: true });
    logAdmin(`ERROR EN PIPELINE: ${err.message}`);
    alert(err.message);
  } finally {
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

  btn.disabled = true;
  try {
    logAdmin("Consultando puntero de catálogo vigente en Google Sheets...");
    const res = await fetch(`${endpoint}?action=getCatalogPointer`);
    const data = await res.json();
    const pointer = data?.pointer || data;
    if (!pointer?.magnetURI) {
      throw new Error("No hay ningún puntero magnético publicado aún en Google Sheets.");
    }

    logAdmin(`Descargando manifiesto vigente (${pointer.version || "actual"}) vía WebTorrent...`);
    const client = window.adminTorrentClient;
    if (!client) throw new Error("Cliente WebTorrent no inicializado.");

    const armoredText = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Tiempo agotado descargando catalog.json.pgp del swarm.")), 20000);
      client.add(pointer.magnetURI, { announce: getEffectiveTrackers() }, torrent => {
        const file = torrent.files.find(f => f.name.endsWith(".pgp") || f.name.endsWith(".json")) || torrent.files[0];
        if (!file) {
          clearTimeout(timer);
          reject(new Error("El torrent del catálogo no contiene archivos."));
          return;
        }
        file.getBuffer((err, buf) => {
          clearTimeout(timer);
          if (err) reject(err);
          else resolve(new TextDecoder("utf-8").decode(buf));
        });
      });
    });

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
    const items = Array.isArray(parsed) ? parsed : parsed.catalog;
    if (!Array.isArray(items)) throw new Error("Formato de catálogo remoto no reconocido.");

    writeCatalogArrayToEditor(items);
    if (pointer.version && $("catalogVersionInput")) {
      $("catalogVersionInput").value = pointer.version;
    }
    logAdmin(`✔ Catálogo vigente cargado (${items.length} bobinas).`);
  } catch (err) {
    logAdmin(`ERROR cargando catálogo remoto: ${err.message}`);
    alert(err.message);
  } finally {
    btn.disabled = false;
  }
}

export function downloadArtifact() {
  if (!currentSignedArtifact) return;
  const blob = new Blob([currentSignedArtifact.armoredOutput], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "catalog.json.pgp";
  a.click();
  URL.revokeObjectURL(a.href);
}