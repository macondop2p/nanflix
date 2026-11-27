/* ========================================================================
   NANFLIX // 35MM — VISTA DE CARTELERA Y AFICHE ESTELAR (PRODUCCIÓN P2P)
   ubicacion: nanflix-pwa/components/view-catalog.js
   ======================================================================== */

export function renderCatalogView() {
    return /* html */ `
        <section id="catalogSection" aria-labelledby="sectionHeading">
            <article class="hero-marquee" id="heroBanner" aria-live="polite">
                <div>
                    <div class="hero-meta">
                        <span class="meta-tag meta-tag--burn" id="heroStatusTag">FUNCIÓN ESTELAR // P2P</span>
                        <span class="meta-tag">RED 35MM // SINCRONIZANDO</span>
                        <span class="meta-tag">AFORO: -- ESPECTADORES EN SALA</span>
                    </div>
                    <h1 class="hero-title">SINCRONIZANDO CARTELERA VERIFICADA...</h1>
                    <p class="hero-synopsis">
                        Enlazando cabina P2P vía WebRTC y validando el manifiesto de bobinas firmado
                        criptográficamente antes de abrir la sala.
                    </p>
                    <div class="hero-actions">
                        <button
                            type="button"
                            class="stamp-btn stamp-btn--primary tv-focusable"
                            data-screen-id=""
                            disabled>
                            ► ENTRAR A LA FUNCIÓN
                        </button>
                        <button
                            type="button"
                            class="xno-ticket xno-ticket--salmon tv-focusable"
                            id="heroTaquillaBtn"
                            data-open-taquilla="true"
                            aria-label="Abrir Taquilla Nano y ver tarifa por bloque de 16 KB">
                            <span class="xno-ticket__body">
                                <span class="ticket-kicker">TARIFA DE BUTACA (16 KB)</span>
                                <span>0 CHK // 0.0000 Ӿ</span>
                            </span>
                            <span class="xno-ticket__stub xno-ticket__stub--chk" aria-hidden="true">
                                <span>ADMIT</span>
                                <span>CHK</span>
                            </span>
                        </button>
                    </div>
                </div>

                <aside class="handbill-box" aria-label="Reparto de Taquilla">
                    <div class="handbill-title">PROGRAMA DE MANO // REPARTO DE TAQUILLA</div>
                    <ul class="handbill-list">
                        <li>■ <strong>60% DIRECTORES Y AUTORES</strong> (Obra original verificada)</li>
                        <li>■ <strong>30% PROYECCIONISTAS EN CABINA</strong> (90% en rollos libres)</li>
                        <li>■ <strong>10% MANTENIMIENTO DEL TEATRO</strong> (Cartelera y nodos)</li>
                    </ul>
                </aside>
            </article>

            <header class="section-header">
                <h2 class="section-title" id="sectionHeading">CARTELERA DE HOY // FUNCIONES EN SALA</h2>
                <div class="filter-pills" role="group" aria-label="Filtrar por género">
                    <button
                        type="button"
                        class="stamp-btn active tv-focusable"
                        data-genre="ALL"
                        aria-pressed="true">
                        TODAS
                    </button>
                    <button
                        type="button"
                        class="stamp-btn tv-focusable"
                        data-genre="NOIR"
                        aria-pressed="false">
                        CINE NOIR
                    </button>
                    <button
                        type="button"
                        class="stamp-btn tv-focusable"
                        data-genre="SCI-FI"
                        aria-pressed="false">
                        CIENCIA FICCIÓN
                    </button>
                    <button
                        type="button"
                        class="stamp-btn tv-focusable"
                        data-genre="DOCUMENTAL"
                        aria-pressed="false">
                        ARCHIVO
                    </button>
                </div>
            </header>

            <div class="film-grid" id="filmGrid" aria-live="polite"></div>
        </section>
    `;
}