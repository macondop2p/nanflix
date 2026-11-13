// ============================================================
// GENERACIÓN Y ACTUALIZACIÓN DINÁMICA DE LA TABLA DE TORRENTS
// ============================================================

const rowElementsCache = new Map();

function sanitizarInfoHash(hash) {
  return String(hash || "").toLowerCase().replace(/[^a-f0-9]/g, "");
}

function formatearXNO(valor, decimales = 8) {
  const num = Number(valor);
  return `${(Number.isFinite(num) ? num : 0).toFixed(decimales)} XNO`;
}

function agregarFilaTabla(torrent, esCreador = false) {
  if (!torrent || !torrent.infoHash) return;

  const infoHash = sanitizarInfoHash(torrent.infoHash);
  if (!infoHash) return;

  const tbody = document.getElementById("torrents-table-body") || document.getElementById("torrent-table-body");
  if (!tbody || document.getElementById(`row-${infoHash}`)) return;

  const tr = document.createElement("tr");
  tr.id = `row-${infoHash}`;
  tr.dataset.estado = esCreador ? "sembrando" : "descargando";
  tr.dataset.creador = esCreador ? "1" : "0";
  tr.className = "hover:bg-slate-900 border-b border-slate-800/50 cursor-pointer select-none transition-colors";

  tr.oncontextmenu = (event) => {
    if (typeof window.mostrarContextMenu === "function") {
      window.mostrarContextMenu(event, torrent.infoHash);
    }
  };

  const saldoActualWallet = formatearXNO(window.appState?.saldoWallet, 6);

  tr.innerHTML = `
    <td class="p-2.5 font-semibold ${esCreador ? "text-amber-400" : "text-emerald-400"}" id="status-${infoHash}">${esCreador ? "Sembrando" : "Descargando"}</td>
    <td class="p-2.5 font-sans font-medium text-slate-100 truncate" id="name-${infoHash}"></td>
    <td class="p-2.5" id="prog-${infoHash}">${esCreador ? "100.0%" : "0.0%"}</td>
    <td class="p-2.5" id="peers-${infoHash}">0</td>
    <td class="p-2.5 text-cyan-400" id="down-speed-${infoHash}">0.0 KB/s</td>
    <td class="p-2.5 text-indigo-400" id="up-speed-${infoHash}">0.0 KB/s</td>
    <td class="p-2.5 text-slate-300 font-mono" id="cost-piece-${infoHash}">0.00000000 XNO</td>
    <td class="p-2.5 text-slate-300 font-mono" id="profit-piece-${infoHash}">0.00000000 XNO</td>
    <td class="p-2.5 text-emerald-400 font-bold font-mono" id="earnings-${infoHash}">0.00000000 XNO</td>
    <td class="p-2.5 text-amber-400 font-bold font-mono" id="wallet-balance-${infoHash}">${saldoActualWallet}</td>
  `;

  // Cachear referencias DOM para evitar búsquedas repetidas
  const refs = {
    row: tr,
    statusEl: tr.querySelector(`#status-${infoHash}`),
    nameEl: tr.querySelector(`#name-${infoHash}`),
    progEl: tr.querySelector(`#prog-${infoHash}`),
    peersEl: tr.querySelector(`#peers-${infoHash}`),
    downSpeedEl: tr.querySelector(`#down-speed-${infoHash}`),
    upSpeedEl: tr.querySelector(`#up-speed-${infoHash}`),
    costPieceEl: tr.querySelector(`#cost-piece-${infoHash}`),
    profitPieceEl: tr.querySelector(`#profit-piece-${infoHash}`),
    earnEl: tr.querySelector(`#earnings-${infoHash}`),
    balanceEl: tr.querySelector(`#wallet-balance-${infoHash}`)
  };

  if (refs.nameEl) {
    refs.nameEl.textContent = torrent.name || infoHash.substring(0, 12);
  }

  rowElementsCache.set(infoHash, refs);
  tbody.appendChild(tr);
}

// ============================================================
// ACTUALIZACIÓN DE FILA EN TABLA (REGLAS DE GASTO Y GANANCIA)
// ============================================================

function actualizarFilaTabla(torrent, esCreadorParam = null) {
  if (!torrent || !torrent.infoHash) return;

  const infoHash = sanitizarInfoHash(torrent.infoHash);
  let refs = rowElementsCache.get(infoHash);

  // Rehidratar caché si la fila existe en DOM pero no en Map
  if (!refs || !refs.row?.isConnected) {
    const row = document.getElementById(`row-${infoHash}`);
    if (!row) return;
    refs = {
      row,
      statusEl: document.getElementById(`status-${infoHash}`),
      nameEl: document.getElementById(`name-${infoHash}`),
      progEl: document.getElementById(`prog-${infoHash}`),
      peersEl: document.getElementById(`peers-${infoHash}`),
      downSpeedEl: document.getElementById(`down-speed-${infoHash}`),
      upSpeedEl: document.getElementById(`up-speed-${infoHash}`),
      costPieceEl: document.getElementById(`cost-piece-${infoHash}`),
      profitPieceEl: document.getElementById(`profit-piece-${infoHash}`),
      earnEl: document.getElementById(`earnings-${infoHash}`),
      balanceEl: document.getElementById(`wallet-balance-${infoHash}`)
    };
    rowElementsCache.set(infoHash, refs);
  }

  // Persistir y respetar rol de creador original
  if (esCreadorParam === true) {
    refs.row.dataset.creador = "1";
  }
  const esCreador = refs.row.dataset.creador === "1";
  const estaPausado = refs.row.dataset.estado === "pausados" || torrent.paused === true;

  const progreso = Number(torrent.progress) || 0;
  const esCompletado = progreso >= 1 || esCreador;

  // Actualizar nombre cuando los metadatos del magnet terminan de resolverse
  if (refs.nameEl && torrent.name && refs.nameEl.textContent !== torrent.name) {
    refs.nameEl.textContent = torrent.name;
  }

  // 1. Métricas de red (textContent evita reflows)
  if (refs.progEl) {
    refs.progEl.textContent = esCompletado ? "100.0%" : `${(progreso * 100).toFixed(1)}%`;
  }
  if (refs.peersEl) {
    refs.peersEl.textContent = String(torrent.numPeers || 0);
  }
  if (refs.downSpeedEl) {
    refs.downSpeedEl.textContent = estaPausado
      ? "0.0 KB/s"
      : `${((torrent.downloadSpeed || 0) / 1024).toFixed(1)} KB/s`;
  }
  if (refs.upSpeedEl) {
    refs.upSpeedEl.textContent = estaPausado
      ? "0.0 KB/s"
      : `${((torrent.uploadSpeed || 0) / 1024).toFixed(1)} KB/s`;
  }

  // 2. Contabilidad histórica por torrent (BigInt -> XNO si existe raw)
  const db = typeof window.obtenerBDTorrents === "function" ? window.obtenerBDTorrents() : {};
  const datosHistoricos = db[torrent.infoHash] || db[infoHash] || { gastoTotal: 0, gananciaTotal: 0 };

  const gastoTorrentXNO = datosHistoricos.gastoRaw
    ? Number(BigInt(datosHistoricos.gastoRaw)) / 1e30
    : Number(datosHistoricos.gastoTotal) || 0;

  const gananciaTorrentXNO = datosHistoricos.gananciaRaw
    ? Number(BigInt(datosHistoricos.gananciaRaw)) / 1e30
    : Number(datosHistoricos.gananciaTotal) || 0;

  if (refs.costPieceEl) {
    refs.costPieceEl.textContent = esCreador ? "0.00000000 XNO" : formatearXNO(gastoTorrentXNO, 8);
  }
  if (refs.profitPieceEl) {
    refs.profitPieceEl.textContent = formatearXNO(gananciaTorrentXNO, 8);
  }

  // 3. Estado visual sin pisar torrents pausados manualmente
  if (!estaPausado && refs.statusEl) {
    if (esCompletado) {
      refs.statusEl.textContent = "Sembrando";
      refs.statusEl.className = "p-2.5 text-amber-400 font-semibold";
      refs.row.dataset.estado = "sembrando";
    } else {
      refs.statusEl.textContent = "Descargando";
      refs.statusEl.className = "p-2.5 text-emerald-400 font-semibold";
      refs.row.dataset.estado = "descargando";
    }
  }

  // 4. Ganancia neta devengada/liquidada del torrent y saldo de billetera
  const gananciasTorrentLiquidadas = Number(datosHistoricos.gananciasLiquidadas ?? gananciaTorrentXNO) || 0;
  if (refs.earnEl) {
    refs.earnEl.textContent = formatearXNO(gananciasTorrentLiquidadas, 8);
  }

  const saldoActual = Number(window.appState?.saldoWallet) || 0;
  if (refs.balanceEl) {
    refs.balanceEl.textContent = formatearXNO(saldoActual, 6);
  }
}

function limpiarCacheFilaTabla(infoHash) {
  rowElementsCache.delete(sanitizarInfoHash(infoHash));
}

// Exposición global
window.agregarFilaTabla = agregarFilaTabla;
window.actualizarFilaTabla = actualizarFilaTabla;
window.limpiarCacheFilaTabla = limpiarCacheFilaTabla;