export function renderBottombar() {
    return /* html */ `
        <footer class="app-bottombar">
            <nav class="mobile-bottom-nav" aria-label="Navegación Móvil">
                <button type="button" class="mobile-nav-btn active" data-mobile-view="cartelera">
                    <span aria-hidden="true">[►]</span><span>CARTELERA</span>
                </button>
                <button type="button" class="mobile-nav-btn" id="mobileSearchToggle">
                    <span aria-hidden="true">[?]</span><span>BUSCAR</span>
                </button>
                <button type="button" class="mobile-nav-btn" data-mobile-view="cabina">
                    <span aria-hidden="true">[◎]</span><span>CABINA</span>
                </button>
                <button type="button" class="mobile-nav-btn" data-mobile-view="gamificacion">
                    <span aria-hidden="true">[★]</span><span>MÉRITOS</span>
                </button>
                <button type="button" class="mobile-nav-btn" data-mobile-view="perfil">
                    <span aria-hidden="true">[🔑]</span><span>PERFIL</span>
                </button>
                <button type="button" class="mobile-nav-btn mobile-nav-btn--gold" id="mobileTaquillaBtn">
                    <span aria-hidden="true">[Ӿ]</span><span>TAQUILLA</span>
                </button>
            </nav>

            <div class="desktop-dock-info">
                <div>
                    <span class="text-burn">● SALA ABIERTA</span> // NITIDEZ DE CINTA: <strong>98.4% (24 FPS)</strong>
                </div>
                <div class="dock-shortcuts">
                    [↑↓←→] MOVER FOCO &nbsp; [ENTER] PROYECTAR &nbsp; [T] TAQUILLA XNO &nbsp; [P] PERFIL PGP
                </div>
                <div>AFORO TOTAL: <strong>148 ESPECTADORES EN SALA</strong></div>
            </div>
        </footer>
    `;
}