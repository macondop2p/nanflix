export function renderCabinaView() {
    return /* html */ `
        <section id="cabinaSection" hidden aria-labelledby="cabinaHeading">
            <header class="section-header">
                <h2 class="section-title" id="cabinaHeading">CABINA DE PROYECCIÓN // MODO PROYECCIONISTA</h2>
            </header>
            <div class="panel-box">
                <p class="panel-lead">
                    Al encender tu proyector, mantienes vivos los rollos de celuloide para otros espectadores en la
                    sala. Por cada minuto de cinta proyectada, la taquilla te entrega automáticamente el
                    <strong>30% de las entradas</strong> en Nano (Ӿ).
                </p>
                <div class="panel-actions">
                    <button type="button" class="stamp-btn stamp-btn--primary tv-focusable" id="mainToggleBoothBtn">
                        ENCENDER / APAGAR PROYECTOR
                    </button>
                    <div class="xno-ticket xno-ticket--gold">
                        <div class="xno-ticket__body">
                            <span class="ticket-kicker">PROPINAS DE CABINA ACUMULADAS</span>
                            <strong id="cabinaEarnedLarge">0.0000 Ӿ</strong>
                        </div>
                        <div class="xno-ticket__stub" aria-hidden="true"><span>30%</span><span>SHARE</span></div>
                    </div>
                </div>
            </div>
        </section>
    `;
}