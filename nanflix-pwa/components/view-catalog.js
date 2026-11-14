export function renderCatalogView() {
    return /* html */ `
        <section id="catalogSection" aria-labelledby="sectionHeading">
            <article class="hero-marquee" id="heroBanner">
                <div>
                    <div class="hero-meta">
                        <span class="meta-tag meta-tag--burn">FUNCIÓN ESTELAR</span>
                        <span class="meta-tag">1998 // BLANCO Y NEGRO 35MM</span>
                        <span class="meta-tag">AFORO: 42 ESPECTADORES EN SALA</span>
                    </div>
                    <h1 class="hero-title">LA ÚLTIMA BOBINA DE MEDIANOCHE</h1>
                    <p class="hero-synopsis">
                        En un cine subterráneo sin anunciantes ni rastreadores, cada fotograma proyectado corta
                        directamente un talón hacia los autores y proyeccionistas de la sala.
                    </p>
                    <div class="hero-actions">
                        <button type="button" class="stamp-btn stamp-btn--primary tv-focusable" data-screen-id="0">
                            ► ENTRAR A LA FUNCIÓN
                        </button>
                        <button
                            type="button"
                            class="xno-ticket xno-ticket--salmon tv-focusable"
                            id="heroTaquillaBtn">
                            <span class="xno-ticket__body">
                                <span class="ticket-kicker">TARIFA DE BUTACA</span>
                                <span>0.0120 Ӿ / MIN</span>
                            </span>
                            <span class="xno-ticket__stub" aria-hidden="true">
                                <span>ADMIT</span>
                                <span>ONE</span>
                            </span>
                        </button>
                    </div>
                </div>

                <aside class="handbill-box" aria-label="Reparto de Taquilla">
                    <div class="handbill-title">PROGRAMA DE MANO // REPARTO DE TAQUILLA</div>
                    <ul class="handbill-list">
                        <li>■ <strong>60% DIRECTORES Y AUTORES</strong> (Creación original)</li>
                        <li>■ <strong>30% PROYECCIONISTAS EN CABINA</strong> (Tu equipo compartiendo rollo)</li>
                        <li>■ <strong>10% MANTENIMIENTO DEL TEATRO</strong> (Cartelera libre)</li>
                    </ul>
                </aside>
            </article>

            <header class="section-header">
                <h2 class="section-title" id="sectionHeading">CARTELERA DE HOY // FUNCIONES EN SALA</h2>
                <div class="filter-pills" role="group" aria-label="Filtrar por género">
                    <button type="button" class="stamp-btn tv-focusable" data-genre="ALL">TODAS</button>
                    <button type="button" class="stamp-btn tv-focusable" data-genre="NOIR">CINE NOIR</button>
                    <button type="button" class="stamp-btn tv-focusable" data-genre="SCI-FI">
                        CIENCIA FICCIÓN
                    </button>
                    <button type="button" class="stamp-btn tv-focusable" data-genre="DOCUMENTAL">ARCHIVO</button>
                </div>
            </header>

            <div class="film-grid" id="filmGrid"></div>
        </section>
    `;
}