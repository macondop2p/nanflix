export function renderTopbar() {
    return /* html */ `
        <header class="app-topbar">
            <div class="brand-lockup">
                <div class="brand-stamp">NANFLIX // 35MM</div>
                <time class="smpte-clock" id="smpteClock" aria-live="off">00:00:00:00</time>
            </div>

            <search class="topbar-search" id="topbarSearch" role="search">
                <label for="searchInput" class="search-prefix">[BUSCAR]</label>
                <input
                    type="search"
                    id="searchInput"
                    class="tv-focusable"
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

                <!-- Indicador rápido de identidad PGP activa -->
                <button
                    type="button"
                    class="stamp-btn tv-focusable"
                    id="topbarProfileBtn"
                    aria-label="Abrir Perfil y Llaves PGP">
                    <span id="topbarIdentityMode">[SENCILLO]</span>
                    <span id="topbarPgpShort" class="text-burn">PGP:0x9A3F</span>
                </button>

                <!-- Boleto de Saldo Nano (XNO) -->
                <button
                    type="button"
                    class="xno-ticket xno-ticket--gold tv-focusable"
                    id="openTaquillaBtn"
                    aria-label="Abrir Taquilla Nano XNO">
                    <span class="xno-ticket__body">
                        <span class="ticket-kicker">ABONO TAQUILLA</span>
                        <strong class="ticket-amount" id="headerBalance" aria-live="polite">1.2500 Ӿ</strong>
                    </span>
                    <span class="xno-ticket__stub" aria-hidden="true">
                        <span>NO.048</span>
                        <span>XNO</span>
                    </span>
                </button>
            </div>
        </header>
    `;
}