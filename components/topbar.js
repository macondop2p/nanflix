/* ========================================================================
   NANFLIX // 35MM — BARRA SUPERIOR (RELOJ SMPTE, BUSCADOR, IDENTIDAD Y SALDO)
   ubicacion: nanflix-pwa/components/topbar.js
   ======================================================================== */

export function renderTopbar() {
    return /* html */ `
        <header class="app-topbar">
            <div class="brand-lockup">
                <div class="brand-stamp">NANFLIX // 35MM</div>
                <time
                    class="smpte-clock"
                    id="smpteClock"
                    aria-live="off"
                    aria-label="Código de tiempo SMPTE de sala">00:00:00:00</time>
            </div>

            <search class="topbar-search" id="topbarSearch" role="search">
                <label for="searchInput" class="search-prefix">[BUSCAR]</label>
                <input
                    type="search"
                    id="searchInput"
                    class="tv-focusable"
                    aria-controls="filmGrid"
                    aria-label="Buscar película, director o rollo de 35mm"
                    placeholder="Título, director o rollo..."
                    autocomplete="off" />
            </search>

            <div class="topbar-actions">
                <div class="platform-switcher" role="group" aria-label="Simular dispositivo">
                    <button type="button" class="platform-btn active" data-set-platform="auto" aria-pressed="true">
                        AUTO
                    </button>
                    <button type="button" class="platform-btn" data-set-platform="pc" aria-pressed="false">PC</button>
                    <button type="button" class="platform-btn" data-set-platform="android" aria-pressed="false">
                        ANDROID
                    </button>
                    <button type="button" class="platform-btn" data-set-platform="tv" aria-pressed="false">
                        ANDROID TV
                    </button>
                </div>

                <!-- Indicador rápido de identidad PGP / Nano activa -->
                <button
                    type="button"
                    class="stamp-btn tv-focusable"
                    id="topbarProfileBtn"
                    aria-controls="perfilSection"
                    aria-label="Abrir Perfil, Credencial Nano y Llaves PGP">
                    <span id="topbarIdentityMode">[SIN CREDENCIAL]</span>
                    <span id="topbarPgpShort" class="text-burn">PGP:----</span>
                </button>

                <!-- Boleto de Saldo Nano (XNO) / Bloques CHK -->
                <button
                    type="button"
                    class="xno-ticket xno-ticket--gold tv-focusable"
                    id="openTaquillaBtn"
                    aria-haspopup="dialog"
                    aria-controls="taquillaModal"
                    aria-label="Abrir Taquilla Nano XNO">
                    <span class="xno-ticket__body">
                        <span class="ticket-kicker">ABONO TAQUILLA</span>
                        <strong class="ticket-amount" id="headerBalance" aria-live="polite">0.0000 Ӿ</strong>
                    </span>
                    <span class="xno-ticket__stub" aria-hidden="true">
                        <span>16KB</span>
                        <span>XNO</span>
                    </span>
                </button>
            </div>
        </header>
    `;
}