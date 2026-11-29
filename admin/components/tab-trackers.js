/* ========================================================================
   NANFLIX ADMIN // PESTAÑA DE TRACKERS COMUNITARIOS Y NODOS PREFERIDOS
   ubicacion: admin/components/tab-trackers.js
   ======================================================================== */

export function renderTabTrackers() {
  return /* html */ `
    <section id="tab-trackers" class="tab-panel" role="tabpanel" hidden>
      <!-- Barra superior de estado del nodo preferido activo -->
      <div class="toolbar-card">
        <div class="toolbar-left">
          <div class="preferred-node-banner">
            <span class="badge-red">NODO PREFERIDO ACTIVO</span>
            <strong id="preferredTrackerLabel">ws://localhost:8000 (LOCAL)</strong>
          </div>
          <label class="inline-field">
            <span>FILTRAR NODO</span>
            <input type="search" id="searchTrackerInput" placeholder="Buscar por nombre, PGP o nano_..." />
          </label>
        </div>

        <div class="btn-group">
          <button type="button" id="refreshTrackersBtn" class="btn btn-secondary">
            🔄 ACTUALIZAR DIRECTORIO SHEETS
          </button>
          <button type="button" id="togglePublishTrackerFormBtn" class="btn btn-primary">
            + PUBLICAR MI TRACKER EN RED
          </button>
        </div>
      </div>

      <!-- Formulario plegable para publicar un tracker comunitario en Google Sheets -->
      <article id="publishTrackerCard" class="card tracker-publish-card" hidden>
        <div class="card-header">
          <h2>📡 REGISTRAR NODO / TRACKER EN HOJA COMUNITARIA (tracker)</h2>
          <button type="button" id="closePublishTrackerFormBtn" class="btn-icon" aria-label="Cerrar">✕</button>
        </div>

        <form id="publishTrackerForm">
          <div class="form-row-3">
            <label>
              NOMBRE DEL NODO *
              <input type="text" id="newTrkNameInput" required placeholder="Ej. NODO-MACONDO-SUR" />
            </label>
            <label>
              TRACKER WEBSOCKET (ws:// o wss://) *
              <input type="text" id="newTrkWsInput" required placeholder="wss://tracker.midominio.org:8000" />
            </label>
            <label>
              API HTTP SEEDER (OPCIONAL)
              <input type="url" id="newTrkHttpInput" placeholder="https://nodo.midominio.org/api" />
            </label>
          </div>

          <div class="form-row-3">
            <label>
              TARIFA POR CHUNK 16 KB (XNO) *
              <input type="number" id="newTrkRateXnoInput" step="0.0000000001" min="0.0000000001" value="0.0000000001" required />
            </label>
            <label>
              HUELLA DIGITAL PGP (40 HEX) *
              <input type="text" id="newTrkPgpInput" required placeholder="43EDF890EE3FA07AA14A42033B17E4464CABCFB8" />
            </label>
            <label>
              WALLET NANO DE COBRO (nano_...) *
              <input type="text" id="newTrkNanoInput" required placeholder="nano_1..." />
            </label>
          </div>

          <div class="modal-footer">
            <button type="submit" id="submitNewTrackerBtn" class="btn btn-primary">
              🚀 PUBLICAR TRACKER EN GOOGLE SHEETS
            </button>
          </div>
        </form>
      </article>

      <!-- Directorio de trackers activos -->
      <article class="card">
        <div class="card-header">
          <h2>DIRECTORIO DE TRACKERS ACTIVOS (ORDENADOS POR REPUTACIÓN)</h2>
          <span class="hint-text">Vincula un nodo para establecer su WebSocket, API y tarifa como preferidos en cabina</span>
        </div>

        <div id="communityTrackersList" class="trackers-grid" aria-live="polite">
          <!-- Renderizado dinámico por js/trackers-registry.js -->
        </div>
      </article>
    </section>
  `;
}