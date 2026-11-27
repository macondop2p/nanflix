/* ========================================================================
   NANFLIX // 35MM — VISTA DE CABINA DE PROYECCIÓN (SEEDING P2P & CHUNKS 16KB)
   ubicacion: nanflix-pwa/components/view-cabina.js
   ======================================================================== */

export function renderCabinaView() {
    return /* html */ `
        <section id="cabinaSection" hidden aria-labelledby="cabinaHeading">
            <header class="section-header">
                <h2 class="section-title" id="cabinaHeading">CABINA DE PROYECCIÓN // MODO PROYECCIONISTA</h2>
                <span class="meta-tag meta-tag--burn" id="cabinaStatusBadge">ESTADO: EN ESPERA</span>
            </header>

            <div class="panel-box">
                <p class="panel-lead">
                    Al encender tu proyector, siembras los rollos verificados vía WebRTC y anuncias tu
                    dirección <code>nano_</code> por extensión BEP-10. Por cada <strong>bloque de 16 KB (CHK)</strong>
                    entregado a otros espectadores en sala, recibes automáticamente el
                    <strong>30% de la taquilla</strong> (o el <strong>90% en rollos libres</strong>) en Nano (Ӿ).
                </p>

                <div class="filmstrip-stats" id="cabinaTelemetryGrid" aria-live="polite">
                    <div>ROLLOS SEMBRADOS: <strong id="cabinaSeededReels">0 / 0</strong></div>
                    <div>ESPECTADORES CONECTADOS: <strong id="cabinaConnectedPeers">0 PARES</strong></div>
                    <div>BLOQUES SERVIDOS (16 KB): <strong id="cabinaUploadedChunks">0 CHK</strong></div>
                    <div>FLUJO DE SUBIDA: <strong id="cabinaUploadSpeed">0.0 KB/s</strong></div>
                </div>

                <div class="panel-actions">
                    <button
                        type="button"
                        class="stamp-btn stamp-btn--primary tv-focusable"
                        id="mainToggleBoothBtn"
                        aria-pressed="false"
                        aria-label="Encender o apagar cabina de proyección P2P">
                        ENCENDER PROYECTOR
                    </button>

                    <div class="xno-ticket xno-ticket--gold">
                        <div class="xno-ticket__body">
                            <span class="ticket-kicker">PROPINAS DE CABINA ACUMULADAS</span>
                            <strong id="cabinaEarnedLarge" aria-live="polite">0.0000 Ӿ</strong>
                        </div>
                        <div class="xno-ticket__stub" aria-hidden="true"><span>30%</span><span>CHK</span></div>
                    </div>
                </div>

                <p class="ticket-kicker" id="cabinaWalletNotice">
                    DESTINO DE COBRO BEP-10: VERIFICA TU DIRECCIÓN NANO EN [07] PERFIL ANTES DE PROYECTAR.
                </p>
            </div>
        </section>
    `;
}