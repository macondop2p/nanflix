/* ========================================================================
   NANFLIX ADMIN // VISTA DE CONFIGURACIÓN (PGP · NANO XNO · APPS SCRIPT)
   ubicacion: nanflix-admin/components/tab-settings.js
   ======================================================================== */

export function renderTabSettings() {
  return /* html */ `
    <section id="tab-settings" class="tab-panel" role="tabpanel" aria-label="Configuración PGP, Nano y Apps Script" hidden>
      <div class="settings-grid">
        <!-- BLOQUE A: SEGURIDAD Y FIRMA PGP -->
        <article class="card">
          <div class="card-header">
            <h2>🔐 CREDENCIAL MAESTRA PGP (ADMINISTRADOR)</h2>
            <label class="btn btn-secondary file-upload-btn" for="importPgpFileInput">
              📂 IMPORTAR .ASC
              <input type="file" id="importPgpFileInput" accept=".asc,.pgp,.txt" hidden />
            </label>
          </div>

          <div class="field-block">
            <label for="adminPrivateKeyInput">CLAVE PRIVADA PGP (macondo-claves · 0x4CABCFB8)</label>
            <textarea
              id="adminPrivateKeyInput"
              rows="6"
              spellcheck="false"
              autocomplete="off"
              placeholder="-----BEGIN PGP PRIVATE KEY BLOCK-----"></textarea>
          </div>

          <div class="form-row">
            <div class="field-block">
              <label for="adminPassphraseInput">
                FRASE DE PASO PGP <small class="optional-tag">(OPCIONAL)</small>
              </label>
              <div class="password-wrap">
                <input
                  type="password"
                  id="adminPassphraseInput"
                  autocomplete="new-password"
                  spellcheck="false"
                  placeholder="Dejar vacío si la llave no tiene contraseña" />
                <button
                  type="button"
                  class="btn-icon"
                  data-toggle-pass="adminPassphraseInput"
                  aria-label="Mostrar u ocultar frase de paso PGP">
                  👁
                </button>
              </div>
            </div>

            <div class="field-block">
              <label for="pgpModeSelect">MODO DE SALIDA DEL CATÁLOGO</label>
              <select id="pgpModeSelect">
                <option value="cleartext">FIRMADO CLEARTEXT (Lectura pública verificada)</option>
                <option value="encrypted">FIRMADO + CIFRADO MULTIDESTINATARIO (Solo usuarios PGP)</option>
              </select>
            </div>
          </div>

          <p class="security-note">
            La clave privada y la frase de paso permanecen exclusivamente en la memoria volátil de este navegador y nunca se envían a Google Sheets.
          </p>
        </article>

        <!-- BLOQUE B: GOOGLE APPS SCRIPT Y RETENCIÓN DE SESIÓN -->
        <article class="card">
          <div class="card-header">
            <h2>📊 BACKEND GOOGLE APPS SCRIPT</h2>
          </div>

          <div class="field-block">
            <label for="sheetsEndpointInput">ENDPOINT WEB APP (/exec)</label>
            <input
              type="url"
              id="sheetsEndpointInput"
              spellcheck="false"
              autocomplete="off"
              placeholder="https://script.google.com/macros/s/.../exec" />
          </div>

          <div class="field-block">
            <label for="adminApiSecretInput">ADMIN_API_SECRET (ScriptProperties)</label>
            <div class="password-wrap">
              <input
                type="password"
                id="adminApiSecretInput"
                autocomplete="new-password"
                spellcheck="false"
                placeholder="Secreto configurado en Apps Script" />
              <button
                type="button"
                class="btn-icon"
                data-toggle-pass="adminApiSecretInput"
                aria-label="Mostrar u ocultar secreto de Apps Script">
                👁
              </button>
            </div>
          </div>

          <label class="checkbox-line" for="rememberInSessionCheck">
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

        <!-- BLOQUE C: RED NANO (XNO), BILLETERA OPERATIVA Y NODO DEDICADO P2P -->
        <article class="card card-full">
          <div class="card-header">
            <h2>Ӿ ECONOMÍA NANO (XNO), BILLETERA OPERATIVA Y NODO P2P</h2>
            <div class="btn-group">
              <span id="adminActiveWalletPill" class="pill" title="Cuenta operativa activa para pagos a seeders/PTQVI">
                Wallet: Sin desbloquear
              </span>
              <span id="adminNanoBalanceDisplay" class="pill" aria-live="polite">Balance: —</span>
              <button
                type="button"
                id="refreshAdminNanoBalanceBtn"
                class="btn btn-secondary"
                title="Consultar saldo confirmado y pendiente on-chain">
                🔄 ACTUALIZAR SALDO
              </button>
              <button type="button" id="saveNetworkConfigBtn" class="btn btn-primary">
                💾 GUARDAR PARÁMETROS DE RED
              </button>
            </div>
          </div>

          <div class="form-row-3">
            <div class="field-block">
              <label for="theaterWalletInput">WALLET TEATRO / OPERATIVA ADMIN (10%)</label>
              <input
                type="text"
                id="theaterWalletInput"
                spellcheck="false"
                autocomplete="off"
                pattern="^(nano|xrb)_[13][13456789abcdefghijkmnopqrstuwxyz]{59}$"
                title="Dirección Nano válida (nano_1... o nano_3...)"
                placeholder="nano_1..." />
            </div>

            <div class="field-block">
              <label for="pricePerChunkInput">TARIFA POR BLOQUE DE 16 KB (XNO)</label>
              <input
                type="number"
                id="pricePerChunkInput"
                step="any"
                min="0"
                value="0.0000000001" />
            </div>

            <div class="field-block">
              <label for="nanoRpcPresetSelect">PERFIL NODO RPC NANO (CON CORS)</label>
              <select id="nanoRpcPresetSelect">
                <option value="https://rpc.nano.to" selected>Público Rápido CORS (rpc.nano.to)</option>
                <option value="http://127.0.0.1:9000/api/nano-rpc">Puente PTQVI Local (127.0.0.1:9000/api/nano-rpc)</option>
                <option value="https://nano.app/api/rpc">Respaldo Comunitario (nano.app)</option>
                <option value="http://127.0.0.1:7076">Nodo nano_node directo (127.0.0.1:7076 · Sin CORS)</option>
                <option value="custom">Endpoint Personalizado...</option>
              </select>
            </div>
          </div>

          <div class="form-row">
            <div class="field-block">
              <label for="nanoRpcUrlInput">URL NODO RPC NANO PRIMARIO</label>
              <input
                type="url"
                id="nanoRpcUrlInput"
                spellcheck="false"
                autocomplete="off"
                value="https://rpc.nano.to" />
            </div>

            <div class="field-block">
              <label for="nanoToApiKeyInput">
                API KEY RPC NANO.TO <small class="optional-tag">(OPCIONAL · SOLO SESSION RAM)</small>
              </label>
              <div class="password-wrap">
                <input
                  type="password"
                  id="nanoToApiKeyInput"
                  autocomplete="new-password"
                  spellcheck="false"
                  placeholder="Clave Bearer para evitar rate-limit en rpc.nano.to" />
                <button
                  type="button"
                  class="btn-icon"
                  data-toggle-pass="nanoToApiKeyInput"
                  aria-label="Mostrar u ocultar API Key de nano.to">
                  👁
                </button>
              </div>
            </div>
          </div>

          <div class="form-row">
            <div class="field-block">
              <label for="dedicatedTrackerInput">TRACKER WEBSOCKET DEL NODO DEDICADO</label>
              <input
                type="text"
                id="dedicatedTrackerInput"
                spellcheck="false"
                autocomplete="off"
                value="ws://localhost:8000" />
            </div>

            <div class="field-block">
              <label for="dedicatedSeederApiInput">API HTTP SEEDER DEDICADO (PTQVI / CHUNKS)</label>
              <input
                type="url"
                id="dedicatedSeederApiInput"
                spellcheck="false"
                autocomplete="off"
                value="http://127.0.0.1:9000/api" />
            </div>
          </div>

          <!-- DESBLOQUEO VOLÁTIL DE SEMILLA / CLAVE PRIVADA NANO PARA PAGOS ON-CHAIN A SEEDERS -->
          <div class="wallet-unlock-box">
            <div class="form-row-3">
              <div class="field-block">
                <label for="adminNanoKeyTypeSelect">FORMATO DE CREDENCIAL NANO</label>
                <select id="adminNanoKeyTypeSelect">
                  <option value="seed">Semilla (64 hex / 128 hex / 24 palabras)</option>
                  <option value="privateKey">Clave Privada Ed25519 directa (64 hex)</option>
                </select>
              </div>

              <div class="field-block">
                <label for="adminNanoAccountIndexInput">ÍNDICE DE CUENTA</label>
                <input
                  type="number"
                  id="adminNanoAccountIndexInput"
                  min="0"
                  max="100"
                  step="1"
                  value="0" />
              </div>

              <div class="field-block">
                <label for="adminNanoSecretInput">SEMILLA O CLAVE PRIVADA NANO (VOLÁTIL EN RAM)</label>
                <div class="password-wrap">
                  <input
                    type="password"
                    id="adminNanoSecretInput"
                    autocomplete="new-password"
                    spellcheck="false"
                    placeholder="64/128 hex o frase mnemónica de 24 palabras" />
                  <button
                    type="button"
                    class="btn-icon"
                    data-toggle-pass="adminNanoSecretInput"
                    aria-label="Mostrar u ocultar semilla Nano">
                    👁
                  </button>
                </div>
              </div>
            </div>

            <div class="btn-group">
              <button type="button" id="unlockAdminNanoWalletBtn" class="btn btn-secondary">
                🔓 DESBLOQUEAR BILLETERA EN SESIÓN
              </button>
              <button type="button" id="lockAdminNanoWalletBtn" class="btn btn-danger">
                🔒 BLOQUEAR SEMILLA NANO
              </button>
            </div>
          </div>
        </article>
      </div>
    </section>
  `;
}