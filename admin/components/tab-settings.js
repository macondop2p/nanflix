export function renderTabSettings() {
  return /* html */ `
    <section id="tab-settings" class="tab-panel" role="tabpanel" hidden>
      <div class="settings-grid">
        <!-- BLOQUE A: SEGURIDAD Y FIRMA PGP -->
        <article class="card">
          <div class="card-header">
            <h2>🔐 CREDENCIAL MAESTRA PGP (ADMINISTRADOR)</h2>
            <label class="btn btn-secondary file-upload-btn">
              📂 IMPORTAR .ASC
              <input type="file" id="importPgpFileInput" accept=".asc,.pgp,.txt" hidden />
            </label>
          </div>

          <label>
            CLAVE PRIVADA PGP (macondo-claves · 0x4CABCFB8)
            <textarea
              id="adminPrivateKeyInput"
              rows="6"
              spellcheck="false"
              placeholder="-----BEGIN PGP PRIVATE KEY BLOCK-----"></textarea>
          </label>

          <div class="form-row">
            <label>
              FRASE DE PASO PGP <small class="optional-tag">(OPCIONAL)</small>
              <div class="password-wrap">
                <input
                  type="password"
                  id="adminPassphraseInput"
                  autocomplete="off"
                  placeholder="Dejar vacío si la llave no tiene contraseña" />
                <button type="button" class="btn-icon" data-toggle-pass="adminPassphraseInput" aria-label="Mostrar/ocultar frase de paso">
                  👁
                </button>
              </div>
            </label>

            <label>
              MODO DE SALIDA DEL CATÁLOGO
              <select id="pgpModeSelect">
                <option value="cleartext">FIRMADO CLEARTEXT (Lectura pública verificada)</option>
                <option value="encrypted">FIRMADO + CIFRADO MULTIDESTINATARIO (Solo usuarios PGP)</option>
              </select>
            </label>
          </div>

          <p class="security-note">
            La clave privada y la frase de paso permanecen exclusivamente en la memoria volátil de este navegador y nunca se envían a Google Sheets.
          </p>
        </article>

        <!-- BLOQUE B: GOOGLE APPS SCRIPT -->
        <article class="card">
          <div class="card-header">
            <h2>📊 BACKEND GOOGLE APPS SCRIPT</h2>
          </div>

          <label>
            ENDPOINT WEB APP (/exec)
            <input
              type="url"
              id="sheetsEndpointInput"
              placeholder="https://script.google.com/macros/s/.../exec" />
          </label>

          <label>
            ADMIN_API_SECRET (ScriptProperties)
            <div class="password-wrap">
              <input
                type="password"
                id="adminApiSecretInput"
                autocomplete="off"
                placeholder="Secreto configurado en Apps Script" />
              <button type="button" class="btn-icon" data-toggle-pass="adminApiSecretInput" aria-label="Mostrar/ocultar secreto">
                👁
              </button>
            </div>
          </label>

          <label class="checkbox-line">
            <input type="checkbox" id="rememberInSessionCheck" checked />
            <span>Recordar credenciales en esta pestaña (<code>sessionStorage</code>, se borra al cerrar)</span>
          </label>

          <div class="btn-group">
            <button type="button" id="testSheetsConnectionBtn" class="btn btn-secondary">
              🔌 PROBAR CONEXIÓN SHEETS
            </button>
            <button type="button" id="clearSecretsBtn" class="btn btn-danger">
              🧹 LIMPIAR CREDENCIALES EN RAM
            </button>
          </div>
        </article>

        <!-- BLOQUE C: RED NANO (XNO) Y NODO DEDICADO -->
        <article class="card card-full">
          <div class="card-header">
            <h2>Ӿ ECONOMÍA NANO (XNO) Y NODO DEDICADO P2P</h2>
            <button type="button" id="saveNetworkConfigBtn" class="btn btn-secondary">
              💾 GUARDAR PARÁMETROS DE RED
            </button>
          </div>

          <div class="form-row-3">
            <label>
              WALLET RECOLECTORA DEL TEATRO (10%)
              <input type="text" id="theaterWalletInput" placeholder="nano_1..." />
            </label>

            <label>
              TARIFA POR BLOQUE DE 16 KB (XNO)
              <input
                type="number"
                id="pricePerChunkInput"
                step="0.0000000001"
                min="0"
                value="0.0000000001" />
            </label>

            <label>
              NODO RPC NANO PRIMARIO
              <input type="url" id="nanoRpcUrlInput" value="http://127.0.0.1:7076" />
            </label>
          </div>

          <div class="form-row">
            <label>
              TRACKER WEBSOCKET DEL NODO DEDICADO
              <input type="text" id="dedicatedTrackerInput" value="ws://localhost:8000" />
            </label>

            <label>
              API HTTP SEEDER DEDICADO (INSPECCIÓN DE CHUNKS)
              <input type="url" id="dedicatedSeederApiInput" value="http://127.0.0.1:9000/api" />
            </label>
          </div>
        </article>
      </div>
    </section>
  `;
}