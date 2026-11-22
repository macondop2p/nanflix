/* ========================================================================
   NANFLIX // 35MM — VISTA DE GAMIFICACIÓN Y MÉRITOS DE SALA (PRODUCCIÓN)
   ubicacion: nanflix-pwa/components/view-gamificacion.js
   ======================================================================== */

export function renderGamificacionView() {
    return /* html */ `
        <section id="gamificacionSection" hidden aria-labelledby="gamifHeading">
            <header class="section-header">
                <h2 class="section-title" id="gamifHeading">MÉRITOS DEL CINECLUB // SISTEMA DE GAMIFICACIÓN</h2>
                <div class="meta-tag meta-tag--burn" id="deviceCapacityBadge">
                    DISPOSITIVO: NAVEGADOR PC // CAPACIDAD CABINA: 6 ROLLOS
                </div>
            </header>

            <div class="gamification-banner">
                <div>
                    <div class="ticket-kicker text-burn">CREDENCIAL DE OPERADOR ACTIVA</div>
                    <h3 class="hero-title hero-title--compact" id="playerRankTitle">NOVATO DE SALA</h3>
                    <p class="hero-synopsis">
                        Completa los hitos de cabina P2P, verifica depósitos reales en el grifo de Nano y
                        distribuye bobinas magnéticas firmadas para acumular saldo en taquilla.
                    </p>
                </div>
                <div class="xno-ticket xno-ticket--gold">
                    <div class="xno-ticket__body">
                        <span class="ticket-kicker">RECOMPENSAS DE MÉRITOS</span>
                        <strong class="ticket-amount--lg" id="gamificationRewardsTotal" aria-live="polite">0.0000 Ӿ</strong>
                        <span class="ticket-kicker" id="milestonesCompletedCount" aria-live="polite">0 / 3 HITOS COMPLETADOS</span>
                    </div>
                    <div class="xno-ticket__stub" aria-hidden="true"><span>CLUB</span><span>VIP</span></div>
                </div>
            </div>

            <div class="gamification-grid">
                <article class="milestone-card" id="milestoneProjectionist">
                    <div class="filmstrip-code">
                        <span>HITO 01 // PROYECCIONISTA</span>
                        <span id="projStatusTag" aria-live="polite">EN CURSO</span>
                    </div>
                    <div class="milestone-body">
                        <h3 class="milestone-title">MANTENER ROLLOS EN CABINA</h3>
                        <p class="milestone-desc">
                            Conserva rollos activos en siembra WebRTC según la capacidad de tu dispositivo:
                            <strong>Android (2)</strong>, <strong>Android TV (4)</strong> o <strong>PC (6)</strong>.
                        </p>
                        <div class="capacity-tiers" id="capacityTiers">
                            <div class="tier-box" data-tier="2"><span>ANDROID</span><strong>2 ROLLOS</strong></div>
                            <div class="tier-box" data-tier="4">
                                <span>ANDROID TV</span><strong>4 ROLLOS</strong>
                            </div>
                            <div class="tier-box" data-tier="6">
                                <span>PC CABINA</span><strong>6 ROLLOS</strong>
                            </div>
                        </div>
                        <div class="progress-meta">
                            <span>EN CABINA: <strong id="activeReelsCount">0</strong> / <strong id="targetReelsCount">6</strong> ROLLOS</span>
                            <span id="projPercentText">0%</span>
                        </div>
                        <div class="celluloid-progress" id="projProgressBar" aria-hidden="true"></div>
                        <div class="milestone-actions">
                            <button
                                type="button"
                                class="stamp-btn tv-focusable"
                                data-reel-delta="-1"
                                aria-label="Retirar un rollo de la cabina de proyección">
                                [-] RETIRAR
                            </button>
                            <button
                                type="button"
                                class="stamp-btn stamp-btn--primary tv-focusable"
                                data-reel-delta="1"
                                aria-label="Cargar un rollo en la cabina de proyección">
                                [+] CARGAR ROLLO
                            </button>
                        </div>
                    </div>
                </article>

                <article class="milestone-card" id="milestoneFaucet">
                    <div class="filmstrip-code">
                        <span>HITO 02 // TAQUILLA GRATUITA</span>
                        <span id="faucetStatusTag" aria-live="polite">DISPONIBLE</span>
                    </div>
                    <div class="milestone-body">
                        <h3 class="milestone-title">RECOLECCIÓN DE MONEDAS (XNO)</h3>
                        <p class="milestone-desc">
                            Copia tu dirección Nano activa, solicítala en el grifo oficial y verifica el
                            depósito on-chain para acreditar monedas reales y el bono de sala.
                        </p>
                        <div class="wallet-copy-box">
                            <span class="ticket-kicker text-burn">TU DIRECCIÓN NANO (XNO):</span>
                            <div class="wallet-address-row">
                                <code id="userNanoAddress">SIN CREDENCIAL ACTIVA // GENERA EN [07] PERFIL</code>
                                <button
                                    type="button"
                                    class="stamp-btn stamp-btn--sm tv-focusable"
                                    id="copyFaucetNanoBtn"
                                    aria-label="Copiar dirección Nano activa al portapapeles">
                                    COPIAR
                                </button>
                            </div>
                        </div>
                        <ol class="faucet-steps">
                            <li>Copia tu dirección <code>nano_</code> activa con el botón superior.</li>
                            <li>Entra a <strong>nanodrop.io</strong> y solicítala en el dispensador.</li>
                            <li>Regresa para verificar el bloque RPC y reclamar tu bono.</li>
                        </ol>
                        <div class="milestone-actions milestone-actions--stack">
                            <a
                                href="https://nanodrop.io/"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="xno-ticket xno-ticket--gold ticket-full tv-focusable"
                                id="faucetExternalLink"
                                aria-label="Abrir dispensador externo nanodrop.io en una pestaña nueva">
                                <span class="xno-ticket__body">
                                    <span class="ticket-kicker">ABRIR DISPENSADOR EXTERNO</span>
                                    <strong>IR A NANODROP.IO ↗</strong>
                                </span>
                                <span class="xno-ticket__stub" aria-hidden="true"><span>FREE</span><span>XNO</span></span>
                            </a>
                            <button
                                type="button"
                                class="stamp-btn stamp-btn--primary stamp-btn--block tv-focusable"
                                id="claimFaucetBtn"
                                aria-label="Verificar depósito on-chain en RPC Nano y reclamar mérito de Faucet">
                                ✔ VERIFICAR DEPÓSITO Y RECLAMAR (+0.0500 Ӿ)
                            </button>
                        </div>
                    </div>
                </article>

                <article class="milestone-card" id="milestoneDistributor">
                    <div class="filmstrip-code">
                        <span>HITO 03 // DISTRIBUIDOR</span>
                        <span id="distStatusTag" aria-live="polite">0 / 3 AMIGOS</span>
                    </div>
                    <div class="milestone-body">
                        <h3 class="milestone-title">COMPARTIR ENLACE MAGNÉTICO</h3>
                        <p class="milestone-desc">
                            Comparte la bobina magnética verificada de una película con otros espectadores.
                            Gana <strong>+0.0250 Ӿ</strong> en taquilla por cada distribución (meta: 3).
                        </p>
                        <label class="ticket-kicker" for="magnetFilmSelect">SELECCIONAR BOBINA DE CARTELERA:</label>
                        <select id="magnetFilmSelect" class="film-select tv-focusable" disabled>
                            <option value="">Sincronizando bobinas verificadas...</option>
                        </select>
                        <div class="wallet-copy-box">
                            <span class="ticket-kicker text-burn">ENLACE MAGNÉTICO VERIFICADO:</span>
                            <div class="wallet-address-row">
                                <code id="magnetLinkPreview">Esperando catálogo firmado por macondo-claves...</code>
                            </div>
                        </div>
                        <div class="progress-meta">
                            <span>AMIGOS INVITADOS: <strong id="friendsInvitedCount">0</strong> / 3</span>
                            <span id="distBonusText">BONO: 0.0000 Ӿ</span>
                        </div>
                        <div class="celluloid-progress" id="distProgressBar" aria-hidden="true"></div>
                        <div class="milestone-actions">
                            <button
                                type="button"
                                class="stamp-btn stamp-btn--primary stamp-btn--block tv-focusable"
                                id="shareMagnetBtn"
                                aria-label="Compartir y copiar enlace magnético de la bobina seleccionada">
                                ► COMPARTIR ENLACE MAGNÉTICO
                            </button>
                        </div>
                    </div>
                </article>
            </div>
        </section>
    `;
}