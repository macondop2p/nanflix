/* ========================================================================
   NANFLIX // 35MM — VISTA DE ARQUITECTURA DEL TEATRO (PROTOCOLO P2P & XNO)
   ubicacion: nanflix-pwa/components/view-teatro.js
   ======================================================================== */

export function renderTeatroView() {
    return /* html */ `
        <section id="teatroSection" hidden aria-labelledby="teatroHeading">
            <header class="section-header">
                <h2 class="section-title" id="teatroHeading">ARQUITECTURA DEL TEATRO // WEB LIMPIA</h2>
                <span class="meta-tag meta-tag--burn">PROTOCOLO: WEBRTC + BEP-10 + NANO (XNO)</span>
            </header>

            <div class="film-grid">
                <article class="panel-box">
                    <div class="filmstrip-code">
                        <span>CAPA 01 // IDENTIDAD & SALDO</span>
                        <span>ED25519</span>
                    </div>
                    <h3 class="panel-subtitle">01. TAQUILLA LOCAL SIN RASTREO</h3>
                    <p class="panel-copy">
                        Tus llaves <strong>OpenPGP (Ed25519)</strong> y semilla de <strong>Nano (XNO)</strong> se
                        generan y firman localmente en tu dispositivo. Cero anuncios, cero rastreadores y cero
                        comisiones de red on-chain.
                    </p>
                </article>

                <article class="panel-box panel-box--burn">
                    <div class="filmstrip-code">
                        <span>CAPA 02 // TRANSPORTE P2P</span>
                        <span>BEP-10</span>
                    </div>
                    <h3 class="panel-subtitle">02. PROYECCIÓN ENTRE ESPECTADORES</h3>
                    <p class="panel-copy">
                        Los rollos viajan directamente vía <strong>WebTorrent / WebRTC</strong> entre las cabinas
                        conectadas, intercambiando direcciones <code>nano_</code> en el handshake wire BEP-10 sin
                        servidores centrales de video.
                    </p>
                </article>

                <article class="panel-box">
                    <div class="filmstrip-code">
                        <span>CAPA 03 // INTEGRIDAD DE CARTELERA</span>
                        <span>PGP PINNING</span>
                    </div>
                    <h3 class="panel-subtitle">03. CATÁLOGO FIRMADO CRIPTOGRÁFICAMENTE</h3>
                    <p class="panel-copy">
                        Cada manifiesto distribuido por el enjambre se valida contra la llave pública maestra del
                        teatro (<code>macondo-claves</code>) antes de montar las bobinas en sala.
                    </p>
                </article>

                <div class="xno-ticket ticket-full">
                    <div class="xno-ticket__body ticket-body-full">
                        <span class="ticket-kicker">REPARTO INSTANTÁNEO DE TAQUILLA POR BLOQUE DE 16 KB (CHK)</span>
                        <strong class="ticket-split-headline">
                            60% AUTORES // 30% CABINA // 10% TEATRO (90% CABINA EN ROLLOS LIBRES)
                        </strong>
                        <span class="ticket-kicker">
                            CADA PIEZA DE 16 KB RECIBIDA LIQUIDA UN MICRO-TALÓN DIRECTO EN NANO SIN INTERMEDIARIOS.
                        </span>
                    </div>
                    <div class="xno-ticket__stub" aria-hidden="true"><span>16KB</span><span>0 FEES</span></div>
                </div>
            </div>
        </section>
    `;
}