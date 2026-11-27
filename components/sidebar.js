export function renderSidebar() {
    return /* html */ `
        <aside class="app-sidebar" aria-label="Navegación Principal">
            <div>
                <div class="sidebar-section-label">PROGRAMACIÓN DE SALA</div>
                <nav class="nav-list">
                    <button type="button" class="nav-item active tv-focusable" data-view="cartelera">
                        <span>[01] CARTELERA HOY</span><span aria-hidden="true">►</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="peliculas">
                        <span>[02] PELÍCULAS 35MM</span><span aria-hidden="true">●</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="series">
                        <span>[03] SERIES POR ROLLOS</span><span aria-hidden="true">●</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="cabina">
                        <span>[04] CABINA PROYECCIÓN</span>
                        <span id="sidebarBoothBadge" class="text-burn">OFF</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="gamificacion">
                        <span>[05] MÉRITOS & PREMIOS</span>
                        <span id="sidebarRankBadge" class="text-burn">NV.1</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="teatro">
                        <span>[06] EL TEATRO (ARQ.)</span><span aria-hidden="true">■</span>
                    </button>
                    <button type="button" class="nav-item tv-focusable" data-view="perfil">
                        <span>[07] PERFIL & LLAVES</span>
                        <span id="sidebarProfileBadge" class="text-burn">CUSTODIA</span>
                    </button>
                </nav>
            </div>

            <section class="booth-status-box" aria-label="Estado del Proyector">
                <div class="booth-status-content">
                    <div>PROYECCIONISTA: <strong id="boothStateText" class="text-burn">EN ESPERA</strong></div>
                    <div>PROPINAS GANADAS: <strong id="boothEarnedText">0.0000 Ӿ</strong></div>
                    <p class="booth-hint">Comparte bobinas de 35mm con la sala y recibe entradas en taquilla.</p>
                    <button type="button" class="stamp-btn stamp-btn--block tv-focusable" id="sidebarToggleBoothBtn">
                        ENCENDER PROYECTOR
                    </button>
                </div>
            </section>
        </aside>
    `;
}