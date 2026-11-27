/* ========================================================================
   NANFLIX // 35MM — BARRA INFERIOR (NAVEGACIÓN MÓVIL Y CONSOLA DE CABINA)
   ubicacion: nanflix-pwa/components/bottombar.js
   ======================================================================== */

export function renderBottombar() {
    return /* html */ `
        <footer class="app-bottombar">
            <nav class="mobile-bottom-nav" aria-label="Navegación Móvil">
                <button
                    type="button"
                    class="mobile-nav-btn active"
                    data-mobile-view="cartelera"
                    aria-current="page"
                    aria-label="Ver Cartelera">
                    <span aria-hidden="true">[►]</span><span>CARTELERA</span>
                </button>
                <button
                    type="button"
                    class="mobile-nav-btn"
                    id="mobileSearchToggle"
                    aria-expanded="false"
                    aria-controls="topbarSearch"
                    aria-label="Alternar buscador">
                    <span aria-hidden="true">[?]</span><span>BUSCAR</span>
                </button>
                <button
                    type="button"
                    class="mobile-nav-btn"
                    data-mobile-view="cabina"
                    aria-label="Abrir Cabina de Proyección">
                    <span aria-hidden="true">[◎]</span><span>CABINA</span>
                </button>
                <button
                    type="button"
                    class="mobile-nav-btn"
                    data-mobile-view="gamificacion"
                    aria-label="Ver Méritos y Faucet">
                    <span aria-hidden="true">[★]</span><span>MÉRITOS</span>
                </button>
                <button
                    type="button"
                    class="mobile-nav-btn"
                    data-mobile-view="perfil"
                    aria-label="Abrir Perfil y Llaves PGP">
                    <span aria-hidden="true">[🔑]</span><span>PERFIL</span>
                </button>
                <button
                    type="button"
                    class="mobile-nav-btn mobile-nav-btn--gold"
                    id="mobileTaquillaBtn"
                    aria-haspopup="dialog"
                    aria-controls="taquillaModal"
                    aria-label="Abrir Taquilla Nano XNO">
                    <span aria-hidden="true">[Ӿ]</span><span>TAQUILLA</span>
                </button>
            </nav>

            <div class="desktop-dock-info" aria-live="polite">
                <div>
                    <span class="text-burn" id="dockRoomStatus">● SALA ABIERTA</span> //
                    ENLACE P2P: <strong id="dockStreamQuality">24 FPS · WEBRTC LISTO</strong>
                </div>
                <div class="dock-shortcuts" aria-label="Atajos de teclado y control remoto">
                    [↑↓←→] FOCO &nbsp; [ENTER] PROYECTAR &nbsp; [T] TAQUILLA &nbsp; [P] PERFIL &nbsp; [ESC] CERRAR
                </div>
                <div>
                    RED DE SALA: <strong id="dockSwarmAudience">0 PARES · 0 ROLLOS ACTIVOS</strong>
                </div>
            </div>
        </footer>
    `;
}