import { ADMIN_CONFIG } from "./config.js";

/**
 * Envía comandos RPC al nodo dedicado de Nano (XNO)
 */
export async function callNanoRpc(action, params = {}) {
  const response = await fetch(ADMIN_CONFIG.dedicatedNode.nanoRpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...params })
  });
  if (!response.ok) throw new Error(`Error RPC Nano: ${response.status}`);
  return response.json();
}

/**
 * Obtiene estado de salud y bloques sincronizados del nodo dedicado
 */
export async function getDedicatedNodeHealth() {
  const [blockCount, telemetry] = await Promise.all([
    callNanoRpc("block_count"),
    fetch(`${ADMIN_CONFIG.dedicatedNode.seederHttpUrl}/status`).then(r => r.json())
  ]);

  return {
    nanoBlocksChecked: Number(blockCount.count || 0),
    nanoBlocksUnchecked: Number(blockCount.unchecked || 0),
    activeTorrents: telemetry.activeTorrents || 0,
    uploadSpeedMbps: telemetry.uploadSpeedMbps || 0,
    downloadSpeedMbps: telemetry.downloadSpeedMbps || 0,
    connectedPeers: telemetry.connectedPeers || 0
  };
}

/**
 * Control de subida (Seed), pausa, bajada (Leech) o eliminación en el nodo dedicado
 */
export async function controlContentTransfer(command, payload) {
  // command: "start_seed" | "pause_torrent" | "add_magnet_leech" | "remove_torrent"
  const response = await fetch(`${ADMIN_CONFIG.dedicatedNode.seederHttpUrl}/torrents/${command}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Fallo en comando ${command}`);
  return response.json();
}

/**
 * Sube un archivo multimedia al nodo dedicado para empaquetarlo como .torrent y generar su magnet
 */
export async function uploadAndSeedContent(formData) {
  const response = await fetch(`${ADMIN_CONFIG.dedicatedNode.seederHttpUrl}/upload-seed`, {
    method: "POST",
    body: formData // Incluye: videoFile, title, genre, ratePerMin, creatorWallet
  });
  if (!response.ok) throw new Error("Error subiendo y sembrando contenido en el nodo dedicado");
  return response.json(); // Devuelve { infoHash, magnetUri, pieceLength }
}