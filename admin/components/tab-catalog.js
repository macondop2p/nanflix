export function renderTabCatalog() {
  return /* html */ `
    <section id="tab-catalog" class="tab-panel active" role="tabpanel">
      <div class="toolbar-card">
        <div class="toolbar-left">
          <label class="inline-field">
            <span>VERSIÓN</span>
            <input type="text" id="catalogVersionInput" value="v1.0.1" placeholder="v1.0.1" />
          </label>
          <label class="inline-field">
            <span>FILTRAR</span>
            <input type="search" id="adminSearchReelInput" placeholder="Buscar por título, rollo o wallet..." />
          </label>
        </div>

        <div class="btn-group">
          <button type="button" id="pullRemoteCatalogBtn" class="btn btn-secondary" title="Descargar puntero vigente desde Sheets">
            ⬇ CARGAR CATÁLOGO ACTUAL
          </button>
          <button type="button" id="openNewReelModalBtn" class="btn btn-primary">
            + NUEVA BOBINA (VIDEO)
          </button>
        </div>
      </div>

      <div class="catalog-workspace">
        <div class="card">
          <div class="card-header">
            <h2>CARTELERA DE BOBINAS ACTIVAS</h2>
            <span class="hint-text">Edita, prepara rollos fMP4 o elimina títulos antes de publicar</span>
          </div>
          <div id="reelsVisualList" class="reels-list" aria-live="polite"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2>MANIFIESTO JSON (SINCRONIZADO)</h2>
            <div class="btn-group">
              <button type="button" id="formatJsonBtn" class="btn btn-secondary">FORMATEAR</button>
              <button type="button" id="exportJsonBtn" class="btn btn-secondary">EXPORTAR .JSON</button>
            </div>
          </div>
          <label class="sr-only" for="catalogJsonEditor">JSON de Cartelera</label>
          <textarea
            id="catalogJsonEditor"
            rows="22"
            spellcheck="false"
            placeholder="[]"></textarea>
          <div id="jsonSyntaxStatus" class="syntax-bar syntax-ok">✔ JSON válido y sincronizado con tarjetas</div>
        </div>
      </div>
    </section>
  `;
}