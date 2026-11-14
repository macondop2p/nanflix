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
                        <div class="ticket-kicker text-burn">SALA PRINCIPAL // PROYECCIÓN EN CURSO</div>
                        <h2 id="playerTitle" class="modal-title">TÍTULO</h2>
                    </div>
                    <button type="button" class="stamp-btn tv-focusable" id="closePlayerBtn">
                        [X] SALIR DE LA SALA
                    </button>
                </header>

                <div class="cinema-screen-wrap">
                    <canvas id="projectorCanvas" width="860" height="280"></canvas>
                    <div class="reel-frames-bar" id="reelFramesBar" aria-hidden="true"></div>
                </div>

                <div class="player-telemetry">
                    <div class="telemetry-stats">
                        <div>
                            ESPECTADORES EN SALA: <strong id="playerAudience">42</strong> // PROYECCIONISTAS:
                            <strong id="playerProjectionists">14</strong>
                        </div>
                        <div>
                            AVANCE DE CINTA: <strong id="playerTapeSpeed">1.8 ft/s</strong> // TIEMPO EN SALA:
                            <strong id="playerElapsed">00:00</strong>
                        </div>
                    </div>

                    <div class="xno-ticket xno-ticket--salmon">
                        <div class="xno-ticket__body">
                            <span class="ticket-kicker">TALÓN CORTADO EN ESTA FUNCIÓN</span>
                            <strong class="ticket-amount" id="sessionSpentText">0.0000 Ӿ</strong>
                        </div>
                        <div class="xno-ticket__stub" aria-hidden="true"><span>EN VIVO</span><span>XNO</span></div>
                    </div>
                </div>

                <div class="split-grid">
                    <div class="xno-ticket ticket-full">
                        <div class="xno-ticket__body ticket-body-full">
                            <span class="ticket-kicker">DIRECTORES Y AUTORES (60%)</span>
                            <strong id="splitCreators">0.0000 Ӿ</strong>
                        </div>
                    </div>
                    <div class="xno-ticket xno-ticket--gold ticket-full">
                        <div class="xno-ticket__body ticket-body-full">
                            <span class="ticket-kicker">PROYECCIONISTAS CABINA (30%)</span>
                            <strong id="splitBooth">0.0000 Ӿ</strong>
                        </div>
                    </div>
                    <div class="xno-ticket xno-ticket--salmon ticket-full">
                        <div class="xno-ticket__body ticket-body-full">
                            <span class="ticket-kicker">MANTENIMIENTO TEATRO (10%)</span>
                            <strong id="splitTheater">0.0000 Ӿ</strong>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <!-- MODAL 2: TAQUILLA & TALONARIO NANO (XNO) -->
        <div
            class="modal-backdrop"
            id="taquillaModal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="taquillaTitle"
            aria-hidden="true">
            <div class="modal-box modal-box--narrow">
                <header class="modal-header">
                    <h2 id="taquillaTitle" class="modal-title">TAQUILLA DE CINE // MONEDERO NANO (XNO)</h2>
                    <button type="button" class="stamp-btn tv-focusable" id="closeTaquillaBtn">[X] CERRAR</button>
                </header>

                <div class="xno-ticket xno-ticket--gold ticket-full ticket-balance-hero">
                    <div class="xno-ticket__body ticket-body-full">
                        <span class="ticket-kicker">SALDO DISPONIBLE EN TALONARIO LOCAL</span>
                        <strong class="ticket-amount--xl" id="modalBalance">1.2500 Ӿ</strong>
                        <span class="ticket-kicker" id="modalWalletAddressLabel">
                            DIRECCIÓN: nano_35mm...cine89a // SIN COMISIONES
                        </span>
                    </div>
                    <div class="xno-ticket__stub" aria-hidden="true"><span>ADMIT</span><span>ALL</span></div>
                </div>

                <div class="topup-label">COMPRAR TALONARIO DE ENTRADAS (RECARGA INSTANTÁNEA):</div>
                <div class="grid-3 topup-grid">
                    <button type="button" class="xno-ticket tv-focusable" data-add-funds="0.5">
                        <span class="xno-ticket__body ticket-body-center">
                            <span class="ticket-kicker">MATINÉ</span>
                            <strong>+0.50 Ӿ</strong>
                        </span>
                    </button>
                    <button type="button" class="xno-ticket xno-ticket--gold tv-focusable" data-add-funds="1.0">
                        <span class="xno-ticket__body ticket-body-center">
                            <span class="ticket-kicker">FUNCIÓN DOBLE</span>
                            <strong>+1.00 Ӿ</strong>
                        </span>
                    </button>
                    <button type="button" class="xno-ticket xno-ticket--salmon tv-focusable" data-add-funds="5.0">
                        <span class="xno-ticket__body ticket-body-center">
                            <span class="ticket-kicker">ABONO ANUAL</span>
                            <strong>+5.00 Ӿ</strong>
                        </span>
                    </button>
                </div>

                <div class="ledger-heading">LIBRO MAYOR DE TAQUILLA (TALONES CORTADOS EN ESTA SESIÓN):</div>
                <div class="ledger-list" id="ledgerList"></div>
            </div>
        </div>
    `;
}