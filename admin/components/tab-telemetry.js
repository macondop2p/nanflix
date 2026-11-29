export function renderTabTelemetry() {
  return /* html */ `
    <section id="tab-telemetry" class="tab-panel" role="tabpanel" hidden>
      <div class="card">
        <div class="card-header">
          <h2>📡 ÚLTIMO CATÁLOGO FIRMADO Y SEMBRADO (catalog.json.pgp)</h2>
          <button type="button" id="downloadPgpBtn" class="btn btn-secondary" disabled>
            ⬇ DESCARGAR catalog.json.pgp
          </button>
        </div>

        <div id="outputBox" class="output-box">
          <div class="meta-line"><strong>VERSIÓN ACTIVA:</strong> <code id="outVersion">—</code></div>
          <div class="meta-line"><strong>SHA-256:</strong> <code id="outSha256">—</code></div>
          <div class="meta-line">
            <strong>MAGNET PUNTERO:</strong>
            <code id="outMagnet">—</code>
            <button type="button" id="copyMagnetBtn" class="btn-mini" hidden>COPIAR</button>
          </div>
          <div class="meta-line"><strong>PEERS / SEEDING:</strong> <span id="outSeedingInfo">Sin siembra activa aún.</span></div>

          <label>
            CONTENIDO FIRMADO / CIFRADO (catalog.json.pgp)
            <textarea
              id="pgpOutputPreview"
              rows="10"
              readonly
              placeholder="Aquí aparecerá el bloque PGP generado tras pulsar ACTUALIZAR Y PUBLICAR..."></textarea>
          </label>
        </div>

        <h3>REGISTRO DE CABINA</h3>
        <pre id="adminConsoleLog" class="console-log">[ADMIN] Cabina inicializada. Configura PGP/Sheets o edita tus bobinas y pulsa ACTUALIZAR.</pre>
      </div>
    </section>
  `;
}