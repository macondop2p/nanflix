export function renderTeatroView() {
    return /* html */ `
        <section id="teatroSection" hidden aria-labelledby="teatroHeading">
            <header class="section-header">
                <h2 class="section-title" id="teatroHeading">ARQUITECTURA DEL TEATRO // WEB LIMPIA</h2>
            </header>
            <div class="film-grid">
                <article class="panel-box">
                    <h3 class="panel-subtitle">01. TAQUILLA LOCAL SIN RASTREO</h3>
                    <p class="panel-copy">
                        Tus llaves PGP y talonario de Nano (XNO) operan sin rastreadores ni intermediarios. Cero
                        anuncios y cero comisiones de red.
                    </p>
                </article>
                <article class="panel-box panel-box--burn">
                    <h3 class="panel-subtitle">02. PROYECCIÓN ENTRE ESPECTADORES</h3>
                    <p class="panel-copy">
                        Los rollos de 35mm viajan directamente de cabina a cabina entre los asistentes de la función
                        sin servidores centrales de video.
                    </p>
                </article>
                <div class="xno-ticket ticket-full">
                    <div class="xno-ticket__body ticket-body-full">
                        <span class="ticket-kicker">REPARTO INSTANTÁNEO DE TAQUILLA</span>
                        <strong class="ticket-split-headline">60% AUTORES // 30% CABINA // 10% TEATRO</strong>
                        <span class="ticket-kicker">CADA SEGUNDO DE PROYECCIÓN CORTA UN MICRO-TALÓN SIN INTERMEDIARIOS.</span>
                    </div>
                    <div class="xno-ticket__stub" aria-hidden="true"><span>0.000</span><span>FEES</span></div>
                </div>
            </div>
        </section>
    `;
}