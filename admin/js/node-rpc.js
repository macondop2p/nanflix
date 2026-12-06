/* ========================================================================
   NANFLIX // 35MM — CLIENTE RPC DE NODO DEDICADO (NANO XNO + SEEDER HTTP)
   ubicacion: admin/js/node-rpc.js
   ======================================================================== */

import { ADMIN_CONFIG } from "./config.js";

const DEFAULT_RPC_TIMEOUT_MS = 12000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000; // 10 min para bobinas de video

const ALLOWED_TRANSFER_COMMANDS = new Set([
  "start_seed",
  "pause_torrent",
  "add_magnet_leech",
  "remove_torrent"
]);

function getDedicatedConfig() {
  const nodeCfg = ADMIN_CONFIG?.dedicatedNode || {};
  const nanoRpcUrl = String(nodeCfg.nanoRpcUrl || "").trim();
  const seederHttpUrl = String(nodeCfg.seederHttpUrl || "")
    .trim()
    .replace(/\/+$/, "");
  const apiToken = String(nodeCfg.apiToken || nodeCfg.authToken || "").trim();

  return { nanoRpcUrl, seederHttpUrl, apiToken };
}

function buildAuthHeaders(extraHeaders = {}) {
  const { apiToken } = getDedicatedConfig();
  const headers = { ...extraHeaders };
  if (apiToken) {
    headers.Authorization = `Bearer ${apiToken}`;
  }
  return headers;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_RPC_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) conectando a ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function parseResponsePayload(response) {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText);
  } catch {
    return { rawText };
  }
}

/**
 * Envía comandos RPC al nodo dedicado de Nano (XNO)
 */
export async function callNanoRpc(action, params = {}, { timeoutMs = DEFAULT_RPC_TIMEOUT_MS } = {}) {
  const cleanAction = String(action || "").trim();
  if (!cleanAction) {
    throw new Error("Acción RPC Nano no especificada.");
  }

  const { nanoRpcUrl } = getDedicatedConfig();
  if (!nanoRpcUrl) {
    throw new Error("URL de nodo RPC Nano no configurada en ADMIN_CONFIG.");
  }

  const response = await fetchWithTimeout(
    nanoRpcUrl,
    {
      method: "POST",
      headers: buildAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ action: cleanAction, ...params })
    },
    timeoutMs
  );

  const data = await parseResponsePayload(response);

  if (!response.ok) {
    const detail = data?.error || data?.message || data?.rawText || `HTTP ${response.status}`;
    throw new Error(`Error HTTP RPC Nano (${response.status}): ${detail}`);
  }

  if (data && typeof data === "object" && data.error) {
    throw new Error(`Error lógico RPC Nano (${cleanAction}): ${data.error}`);
  }

  return data;
}

/**
 * Obtiene estado de salud y bloques sincronizados del nodo dedicado
 */
export async function getDedicatedNodeHealth({ timeoutMs = 8000 } = {}) {
  const { seederHttpUrl } = getDedicatedConfig();

  const [rpcResult, seederResult] = await Promise.allSettled([
    callNanoRpc("block_count", {}, { timeoutMs }),
    (async () => {
      if (!seederHttpUrl) {
        throw new Error("URL de seeder HTTP no configurada.");
      }
      const res = await fetchWithTimeout(
        `${seederHttpUrl}/status`,
        {
          method: "GET",
          headers: buildAuthHeaders({ Accept: "application/json" })
        },
        timeoutMs
      );
      const payload = await parseResponsePayload(res);
      if (!res.ok) {
        throw new Error(payload?.error || `HTTP ${res.status}`);
      }
      return payload;
    })()
  ]);

  const nanoOnline = rpcResult.status === "fulfilled";
  const seederOnline = seederResult.status === "fulfilled";
  const blockCount = nanoOnline ? rpcResult.value || {} : {};
  const telemetry = seederOnline ? seederResult.value || {} : {};

  return {
    nanoOnline,
    seederOnline,
    nanoError: nanoOnline ? "" : rpcResult.reason?.message || "Nodo RPC sin respuesta",
    seederError: seederOnline ? "" : seederResult.reason?.message || "Seeder HTTP sin respuesta",
    nanoBlocksChecked: Number(blockCount.count) || 0,
    nanoBlocksUnchecked: Number(blockCount.unchecked) || 0,
    activeTorrents: Number(telemetry.activeTorrents) || 0,
    uploadSpeedMbps: Number(telemetry.uploadSpeedMbps) || 0,
    downloadSpeedMbps: Number(telemetry.downloadSpeedMbps) || 0,
    connectedPeers: Number(telemetry.connectedPeers) || 0
  };
}

/**
 * Control de subida (Seed), pausa, bajada (Leech) o eliminación en el nodo dedicado
 */
export async function controlContentTransfer(command, payload = {}, { timeoutMs = DEFAULT_RPC_TIMEOUT_MS } = {}) {
  const cleanCommand = String(command || "").trim();
  if (!ALLOWED_TRANSFER_COMMANDS.has(cleanCommand)) {
    throw new Error(`Comando de transferencia no permitido: "${cleanCommand}"`);
  }

  const { seederHttpUrl } = getDedicatedConfig();
  if (!seederHttpUrl) {
    throw new Error("URL de seeder HTTP no configurada en ADMIN_CONFIG.");
  }

  const response = await fetchWithTimeout(
    `${seederHttpUrl}/torrents/${cleanCommand}`,
    {
      method: "POST",
      headers: buildAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload)
    },
    timeoutMs
  );

  const data = await parseResponsePayload(response);
  if (!response.ok) {
    const detail = data?.error || data?.message || data?.rawText || `HTTP ${response.status}`;
    throw new Error(`Fallo en comando ${cleanCommand}: ${detail}`);
  }

  return data;
}

/**
 * Sube un archivo multimedia al nodo dedicado para empaquetarlo como .torrent y generar su magnet
 */
export async function uploadAndSeedContent(
  formData,
  { onProgress = null, timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS } = {}
) {
  if (!(formData instanceof FormData)) {
    throw new Error("Se requiere una instancia válida de FormData para subir contenido.");
  }

  const { seederHttpUrl, apiToken } = getDedicatedConfig();
  if (!seederHttpUrl) {
    throw new Error("URL de seeder HTTP no configurada en ADMIN_CONFIG.");
  }

  const endpoint = `${seederHttpUrl}/upload-seed`;

  const rawResult = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpoint, true);
    xhr.timeout = timeoutMs;

    if (apiToken) {
      xhr.setRequestHeader("Authorization", `Bearer ${apiToken}`);
    }

    if (typeof onProgress === "function" && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Number(((event.loaded / event.total) * 100).toFixed(1));
          onProgress({ loaded: event.loaded, total: event.total, percent: pct });
        }
      };
    }

    xhr.onload = () => {
      let parsed = {};
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        parsed = { rawText: xhr.responseText };
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed);
      } else {
        const detail =
          parsed?.error || parsed?.message || parsed?.rawText || `HTTP ${xhr.status}`;
        reject(new Error(`Error subiendo y sembrando contenido (${xhr.status}): ${detail}`));
      }
    };

    xhr.onerror = () => {
      reject(new Error("Error de red al transferir la bobina al nodo dedicado."));
    };

    xhr.ontimeout = () => {
      reject(
        new Error(
          `Tiempo de espera agotado (${Math.round(timeoutMs / 1000)}s) subiendo bobina al seeder.`
        )
      );
    };

    xhr.send(formData);
  });

  const normalizedMagnet = String(
    rawResult?.magnetURI || rawResult?.magnetUri || rawResult?.magnet || ""
  ).trim();
  const normalizedHash = String(rawResult?.infoHash || "")
    .trim()
    .toLowerCase();

  return {
    ...rawResult,
    infoHash: normalizedHash,
    magnetURI: normalizedMagnet,
    magnetUri: normalizedMagnet,
    pieceLength: Number(rawResult?.pieceLength) || 262144
  };
}