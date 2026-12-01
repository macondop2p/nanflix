/* ========================================================================
   NANFLIX // 35MM — COMPONENTE MODAL: EDITOR DE BOBINAS Y CONVERSOR fMP4
   ubicacion: nanflix-admin/components/modal-reel-editor.js
   ======================================================================== */

export function renderReelEditorModal() {
  return /* html */ `
    <dialog id="reelEditorModal" class="admin-modal" aria-labelledby="reelModalTitle">
      <form id="reelEditorForm" method="dialog" class="modal-card">
        <div class="card-header">
          <h2 id="reelModalTitle">NUEVA BOBINA 35MM</h2>
          <button type="button" id="closeReelModalBtn" class="btn-icon" aria-label="Cerrar modal">✕</button>
        </div>

        <input type="hidden" id="reelIndexInput" value="-1" />

        <!-- PASO 1: PREPARACIÓN DE ROLLO (CONVERSOR MP4 -> fMP4 + SIEMBRA + CÁLCULO CHUNKS/XNO/CHK) -->
        <section class="fmp4-studio-box" aria-label="Conversor de rollo fMP4">
          <div class="fmp4-studio-header">
            <span>🎞️ PREPARACIÓN DE ROLLO (CONVERSOR fMP4 &amp; SIEMBRA P2P)</span>
            <span id="reelFmp4StatusBadge" class="pill">SIN ARCHIVO SELECCIONADO</span>
          </div>

          <div class="fmp4-studio-controls">
            <label class="btn btn-secondary file-upload-btn" for="reelVideoFileInput">
              📂 SELECCIONAR ROLLO (.MP4)
              <input type="file" id="reelVideoFileInput" accept=".mp4,.m4v,video/mp4" hidden />
            </label>
            <span id="reelSelectedFileName" class="fmp4-filename">Ningún archivo cargado</span>

            <button type="button" id="convertReelToFmp4Btn" class="btn btn-primary" disabled>
              ⚡ CONVERTIR EN FORMATO APTO
            </button>
          </div>

          <div id="reelFmp4ProgressWrap" class="fmp4-progress-wrap" hidden>
            <div id="reelFmp4ProgressBar" class="fmp4-progress-fill" style="width: 0%"></div>
            <span id="reelFmp4ProgressText" class="fmp4-progress-label">0%</span>
          </div>

          <div id="reelFmp4ResultGrid" class="fmp4-metrics-grid" hidden>
            <div class="metric-item">
              <small>CHUNKS TOTALES (16 KB)</small>
              <strong id="outReelChunks">0</strong>
            </div>
            <div class="metric-item">
              <small>PRECIO TOTAL (XNO)</small>
              <strong id="outReelPriceXno">0.0000 Ӿ</strong>
            </div>
            <div class="metric-item">
              <small>PRECIO TOTAL (CHK)</small>
              <strong id="outReelPriceChk">0 CHK</strong>
            </div>
            <div class="metric-item metric-item--wide">
              <small>ENLACE MAGNÉTICO GENERADO (SEMBRANDO EN CABINA)</small>
              <div class="input-with-action">
                <code id="outReelMagnet">magnet:?xt=urn:btih:...</code>
                <button
                  type="button"
                  id="copyOutReelMagnetBtn"
                  class="btn btn-secondary"
                  title="Copiar enlace magnético"
                  aria-label="Copiar enlace magnético">
                  📋
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- PASO 2: METADATOS DE CARTELERA -->
        <div class="form-row-3">
          <label>
            TÍTULO DE LA OBRA *
            <input
              type="text"
              id="reelTitleInput"
              required
              autocomplete="off"
              placeholder="Ej. LA ÚLTIMA BOBINA DE MEDIANOCHE" />
          </label>
          <label>
            CÓDIGO DE ROLLO
            <input
              type="text"
              id="reelFrameInput"
              autocomplete="off"
              placeholder="ROLLO 01A // 35MM" />
          </label>
          <label>
            TIPO / GÉNERO
            <div class="split-inputs">
              <select id="reelTypeSelect">
                <option value="peliculas">PELÍCULA</option>
                <option value="series">SERIE</option>
              </select>
              <input type="text" id="reelGenreInput" value="NOIR" placeholder="NOIR / SCI-FI" />
            </div>
          </label>
        </div>

        <label>
          ENLACE MAGNÉTICO DEL VIDEO (magnetURI) *
          <div class="input-with-action">
            <input
              type="text"
              id="reelMagnetInput"
              required
              spellcheck="false"
              autocomplete="off"
              pattern="^magnet:\?xt=urn:btih:[a-zA-Z0-9]{32,40}.*$"
              title="Debe comenzar con magnet:?xt=urn:btih:..."
              placeholder="magnet:?xt=urn:btih:..." />
            <button type="button" id="inspectMagnetChunksBtn" class="btn btn-secondary">
              🔍 CALCULAR CHUNKS Y PRECIO
            </button>
          </div>
        </label>

        <div class="form-row-3">
          <label>
            MODO DE LICENCIA (REPARTO)
            <select id="reelLicenseSelect">
              <option value="COMMUNITY_EXCLUSIVE">AUTOR EXCLUSIVO (60% Autor · 30% Proy. · 10% Teatro)</option>
              <option value="COMMUNITY_FREE">LIBRE EN RED (0% Autor · 90% Proy. · 10% Teatro)</option>
            </select>
          </label>

          <label>
            WALLET NANO DEL CREADOR (creatorWallet)
            <input
              type="text"
              id="reelCreatorWalletInput"
              spellcheck="false"
              autocomplete="off"
              pattern="^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$"
              title="Dirección Nano válida de 65 caracteres (nano_1... o nano_3...)"
              placeholder="nano_1... o nano_3..." />
          </label>

          <label>
            TARIFA VISIBLE (Ӿ / MIN)
            <input
              type="number"
              id="reelRatePerMinInput"
              step="any"
              min="0"
              value="0.0120" />
          </label>
        </div>

        <div class="form-row-3">
          <label>
            AÑO
            <input type="text" id="reelYearInput" inputmode="numeric" maxlength="9" value="2026" />
          </label>
          <label>
            DURACIÓN
            <input type="text" id="reelDurationInput" value="95 MIN" />
          </label>
          <label>
            CHUNKS 16 KB DETECTADOS
            <input type="number" id="reelChunksInput" readonly value="0" />
          </label>
        </div>

        <label>
          SINOPSIS
          <textarea id="reelSynopsisInput" rows="2" placeholder="Sinopsis breve para la cartelera..."></textarea>
        </label>

        <!-- ESTADO DE PAGO XNO Y REPLICACIÓN DIRECTA HACIA PTQVI -->
        <div id="reelPtqviDispatchStatus" class="fmp4-dispatch-status" role="status" aria-live="polite" hidden></div>

        <div class="modal-footer">
          <button type="button" id="cancelReelModalBtn" class="btn btn-secondary">CANCELAR</button>
          <button type="submit" id="saveReelSubmitBtn" class="btn btn-primary">💾 GUARDAR BOBINA EN CATÁLOGO</button>
        </div>
      </form>
    </dialog>
  `;
}