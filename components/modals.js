/* ========================================================================
   NANFLIX // 35MM — MODALES DE SALA DE PROYECCIÓN P2P Y TAQUILLA NANO (XNO / CHK)
   ubicacion: nanflix-pwa/components/modals.js (NO BORRAR)
   ======================================================================== */

export function renderModals() {
  return /* html */ `
    <!-- MODAL 1: SALA DE PROYECCIÓN EN VIVO -->
    <div
      class="modal-backdrop"
      id="screeningModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playerTitle"
      aria-hidden="true">
      <div class="modal-box">
        <header class="modal-header">
          <div>
            <div class="ticket-kicker text-burn" id="screeningModeKicker">
              SALA PRINCIPAL // PROYECCIÓN P2P EN CURSO (1 CHK = 0.0000000001 Ӿ)
            </div>
            <h2 id="playerTitle" class="modal-title">TÍTULO</h2>
          </div>
          <button
            type="button"
            class="stamp-btn tv-focusable"
            id="closePlayerBtn"
            aria-label="Cerrar sala de proyección y liquidar función">
            [X] SALIR DE LA SALA
          </button>
        </header>

        <div class="cinema-screen-wrap">
          <video
            id="projectorVideo"
            class="projector-video"
            playsinline
            preload="metadata"
            hidden></video>
          <canvas
            id="projectorCanvas"
            width="860"
            height="280"
            role="img"
            aria-label="Proyector 35mm en espera de bloques WebRTC"></canvas>
          <div class="reel-frames-bar" id="reelFramesBar" aria-hidden="true"></div>
        </div>

        <div class="player-telemetry">
          <div class="telemetry-stats">
            <div>
              ESPECTADORES EN SALA: <strong id="playerAudience">1</strong> // NODOS BEP-10 VERIFICADOS:
              <strong id="playerProjectionists">0</strong>
            </div>
            <div>
              CINTA: <strong id="playerTapeSpeed">24 FPS</strong> // BLOQUES (16 KB):
              <strong id="playerChunksStats">↓0 / ↑0 CHK</strong> // TIEMPO:
              <strong id="playerElapsed">00:00</strong>
            </div>
          </div>

          <div class="xno-ticket xno-ticket--salmon">
            <div class="xno-ticket__body">
              <span class="ticket-kicker" id="escrowStatusKicker">
                PRE-AUTORIZADO EN TAQUILLA (PAGO AUTO AL 100%)
              </span>
              <strong class="ticket-amount" id="sessionSpentText" aria-live="polite">
                0 CHK (0.0000 Ӿ)
              </strong>
            </div>
            <div class="xno-ticket__stub xno-ticket__stub--chk" aria-hidden="true">
              <span id="settlementBadgeStub">ESCROW</span>
              <span>CHK</span>
            </div>
          </div>
        </div>

        <div class="split-grid">
          <div class="xno-ticket ticket-full">
            <div class="xno-ticket__body ticket-body-full">
              <span class="ticket-kicker" id="splitCreatorsLabel">CREADORES Y AUTORES (50%)</span>
              <strong id="splitCreators">0 CHK (0.0000 Ӿ)</strong>
            </div>
          </div>
          <div class="xno-ticket xno-ticket--gold ticket-full">
            <div class="xno-ticket__body ticket-body-full">
              <span class="ticket-kicker" id="splitBoothLabel">NODOS P2P APORTANTES (40%)</span>
              <strong id="splitBooth">0 CHK (0.0000 Ӿ)</strong>
            </div>
          </div>
          <div class="xno-ticket xno-ticket--salmon ticket-full">
            <div class="xno-ticket__body ticket-body-full">
              <span class="ticket-kicker" id="splitTheaterLabel">TEATRO, VITRINAS Y PÁGINA (10%)</span>
              <strong id="splitTheater">0 CHK (0.0000 Ӿ)</strong>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL 2: TAQUILLA & MONEDERO NANO (XNO / CHK) ON-CHAIN -->
    <div
      class="modal-backdrop"
      id="taquillaModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="taquillaTitle"
      aria-hidden="true">
      <div class="modal-box modal-box--narrow">
        <header class="modal-header">
          <h2 id="taquillaTitle" class="modal-title">TAQUILLA DE CINE // MONEDERO NANO (XNO / CHK)</h2>
          <button
            type="button"
            class="stamp-btn tv-focusable"
            id="closeTaquillaBtn"
            aria-label="Cerrar ventana de Taquilla Nano">
            [X] CERRAR
          </button>
        </header>

        <div class="xno-ticket xno-ticket--gold ticket-full ticket-balance-hero">
          <div class="xno-ticket__body ticket-body-full">
            <span class="ticket-kicker">SALDO CONFIRMADO EN RED NANO (0 COMISIONES)</span>
            <strong class="ticket-amount--xl" id="modalBalance" aria-live="polite">0 CHK (0.0000 Ӿ)</strong>
            <span class="ticket-kicker" id="modalWalletAddressLabel">
              DIRECCIÓN: SIN CREDENCIAL ACTIVA // 1 CHK = 0.0000000001 Ӿ
            </span>
          </div>
          <div class="xno-ticket__stub xno-ticket__stub--chk" aria-hidden="true">
            <span>CHK</span>
            <span>XNO</span>
          </div>
        </div>

        <div class="topup-label">
          RECARGAR BILLETERA NANO (COPIA DIRECCIÓN CON MONTO SUGERIDO Y ENVÍA XNO REALES):
        </div>
        <div class="grid-3 topup-grid">
          <button
            type="button"
            class="xno-ticket tv-focusable"
            data-add-funds="0.5"
            aria-label="Copiar dirección Nano con monto sugerido de 0.50 XNO">
            <span class="xno-ticket__body ticket-body-center">
              <span class="ticket-kicker">COPIAR P/ MATINÉ</span>
              <strong>0.50 Ӿ</strong>
            </span>
          </button>
          <button
            type="button"
            class="xno-ticket xno-ticket--gold tv-focusable"
            data-add-funds="1.0"
            aria-label="Copiar dirección Nano con monto sugerido de 1.00 XNO">
            <span class="xno-ticket__body ticket-body-center">
              <span class="ticket-kicker">COPIAR P/ DOBLE</span>
              <strong>1.00 Ӿ</strong>
            </span>
          </button>
          <button
            type="button"
            class="xno-ticket xno-ticket--salmon tv-focusable"
            data-add-funds="5.0"
            aria-label="Copiar dirección Nano con monto sugerido de 5.00 XNO">
            <span class="xno-ticket__body ticket-body-center">
              <span class="ticket-kicker">COPIAR P/ ABONO</span>
              <strong>5.00 Ӿ</strong>
            </span>
          </button>
        </div>

        <div class="panel-actions taquilla-actions">
          <button
            type="button"
            class="stamp-btn stamp-btn--primary tv-focusable"
            data-add-funds="0"
            aria-label="Copiar dirección Nano activa al portapapeles">
            [⧉] COPIAR DIRECCIÓN NANO
          </button>
          <button
            type="button"
            class="stamp-btn tv-focusable"
            id="syncNanoBalanceBtn"
            aria-label="Consultar nodos RPC de Nano para verificar depósitos">
            [↻] VERIFICAR DEPÓSITOS RPC
          </button>
        </div>

        <!-- CONFIGURACIÓN DE NODO RPC NANO (rpc.nano.to / NODO PROPIO + API KEY) -->
        <details class="panel-box" style="margin-bottom: 14px; padding: 10px 12px;">
          <summary class="ticket-kicker text-burn tv-focusable" style="cursor: pointer;">
            ⚙ CONFIGURAR NODO API RPC NANO (RPC.NANO.TO / PERSONALIZADO)
          </summary>

          <div style="margin-top: 10px; display: flex; flex-direction: column; gap: 8px;">
            <div>
              <label class="ticket-kicker" for="customRpcPresetSelect">NODO PREDEFINIDO:</label>
              <select id="customRpcPresetSelect" class="film-select tv-focusable">
                <option value="https://rpc.nano.to">Nano.to RPC (https://rpc.nano.to)</option>
                <option value="https://rainstorm.city/api">Rainstorm City (https://rainstorm.city/api)</option>
                <option value="https://mynano.ninja/api/node">MyNano Ninja (https://mynano.ninja/api/node)</option>
                <option value="http://127.0.0.1:7076">Nodo Local (http://127.0.0.1:7076)</option>
              </select>
            </div>

            <div>
              <label class="ticket-kicker" for="customRpcUrlInput">ENDPOINT RPC URL:</label>
              <input
                type="url"
                id="customRpcUrlInput"
                class="film-input tv-focusable"
                placeholder="https://rpc.nano.to"
                autocomplete="off" />
            </div>

            <div>
              <label class="ticket-kicker" for="customRpcApiKeyInput">API KEY / TOKEN (OPCIONAL PARA RPC.NANO.TO):</label>
              <input
                type="password"
                id="customRpcApiKeyInput"
                class="film-input tv-focusable"
                placeholder="Pega tu API Key de nano.to si dispones de una..."
                autocomplete="off" />
            </div>

            <div class="panel-actions">
              <button
                type="button"
                class="stamp-btn stamp-btn--primary tv-focusable"
                id="saveCustomRpcBtn">
                [✓] GUARDAR Y PROBAR RPC
              </button>
            </div>

            <div class="ticket-kicker" id="customRpcStatusText" aria-live="polite">
              RPC ACTIVO: https://rpc.nano.to
            </div>
          </div>
        </details>

        <div class="ledger-heading">LIBRO MAYOR DE TAQUILLA (MOVIMIENTOS VERIFICADOS):</div>
        <div class="ledger-list" id="ledgerList" aria-live="polite"></div>
      </div>
    </div>
  `;
}