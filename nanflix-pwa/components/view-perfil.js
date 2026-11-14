export function renderPerfilView() {
    return /* html */ `
        <section id="perfilSection" hidden aria-labelledby="perfilHeading">
            <header class="section-header">
                <h2 class="section-title" id="perfilHeading">
                    CREDENCIAL DE ESPECTADOR // ACCESO PGP & NANO (XNO)
                </h2>
                <div class="meta-tag meta-tag--burn" id="profileAuthStatusBadge">
                    SESIÓN ACTIVA: MODO SENCILLO (CUSTODIA INICIAL)
                </div>
            </header>

            <!-- Banner de Estado de Identidad y Verificación PGP -->
            <div class="profile-hero-banner">
                <div>
                    <div class="ticket-kicker text-burn">PASAPORTE CRIPTOGRÁFICO DE SALA</div>
                    <h3 class="hero-title hero-title--compact" id="profileDisplayAlias">
                        ESPECTADOR_048@NANFLIX.35MM
                    </h3>
                    <p class="hero-synopsis">
                        Tu ingreso a la sala se autentica firmando un desafío único con tu llave
                        <strong>PGP</strong> vinculada a tu talonario <strong>Nano (XNO)</strong>, sin contraseñas
                        tradicionales ni correo electrónico obligatorio.
                    </p>
                    <div class="hero-actions">
                        <button
                            type="button"
                            class="stamp-btn stamp-btn--primary tv-focusable"
                            id="verifyPgpLoginBtn">
                            [✓] PROBAR ACCESO / FIRMAR RETO PGP
                        </button>
                        <span class="meta-tag" id="lastLoginSignature">ÚLTIMA FIRMA: VERIFICADA EN LOCAL</span>
                    </div>
                </div>

                <div class="xno-ticket xno-ticket--gold">
                    <div class="xno-ticket__body">
                        <span class="ticket-kicker">IDENTIDAD ACTIVA EN TAQUILLA</span>
                        <strong id="profileActiveModeTitle">MODO SENCILLO</strong>
                        <span class="ticket-kicker" id="profileActiveFingerprint">PGP: 9A3F 88C1 44E0 7B12</span>
                        <span class="ticket-kicker" id="profileLinkStatusTag">ESTADO: PROVEÍDO POR EL TEATRO</span>
                    </div>
                    <div class="xno-ticket__stub" aria-hidden="true">
                        <span>PGP</span>
                        <span>XNO</span>
                    </div>
                </div>
            </div>

            <!-- Selector de Modalidad (Modo Sencillo vs Modo Avanzado) -->
            <div class="mode-selector-grid" role="tablist" aria-label="Modalidad de identidad PGP y Nano">
                <button
                    type="button"
                    class="mode-card-btn active tv-focusable"
                    id="selectSimpleModeBtn"
                    role="tab"
                    aria-selected="true">
                    <span class="ticket-kicker text-burn">MODALIDAD 01 // SIN FRICCIÓN</span>
                    <strong class="mode-card-title">MODO SENCILLO (CENTRALIZADO INICIAL)</strong>
                    <span class="mode-card-desc">
                        Identidad PGP y dirección Nano provistas automáticamente por el operador del teatro para
                        entrar de inmediato.
                    </span>
                </button>

                <button
                    type="button"
                    class="mode-card-btn tv-focusable"
                    id="selectAdvancedModeBtn"
                    role="tab"
                    aria-selected="false">
                    <span class="ticket-kicker text-burn">MODALIDAD 02 // AUTO-CUSTODIA TOTAL</span>
                    <strong class="mode-card-title">MODO AVANZADO (DESCENTRALIZADO + VÍNCULO)</strong>
                    <span class="mode-card-desc">
                        Genera tu propio par de llaves PGP y semilla Nano local, y firma la vinculación con tu
                        cuenta inicial.
                    </span>
                </button>
            </div>

            <!-- PANEL MODALIDAD 1: MODO SENCILLO -->
            <div class="profile-workspace" id="simpleModePanel">
                <article class="panel-box">
                    <div class="filmstrip-code">
                        <span>CREDENCIAL PROVEÍDA // CUSTODIA DEL TEATRO</span>
                        <span>LISTA PARA USAR</span>
                    </div>
                    <h3 class="panel-subtitle">IDENTIDAD INICIAL ASIGNADA POR EL OPERADOR</h3>
                    <p class="panel-copy">
                        Ideal para comenzar a ver películas y ganar propinas en cabina al instante. El servidor del
                        teatro custodia temporalmente tus llaves hasta que decidas migrar al
                        <strong>Modo Avanzado</strong>.
                    </p>

                    <div class="credential-field-group">
                        <label class="ticket-kicker text-burn" for="simplePgpPubKey">
                            LLAVE PÚBLICA PGP ASIGNADA (FINGERPRINT):
                        </label>
                        <div class="wallet-address-row">
                            <code id="simplePgpPubKey">pgp_custodia_9A3F88C144E07B12D901F4A8C3E2B109</code>
                            <button
                                type="button"
                                class="stamp-btn stamp-btn--sm tv-focusable"
                                data-copy-target="simplePgpPubKey">
                                COPIAR PGP
                            </button>
                        </div>
                    </div>

                    <div class="credential-field-group">
                        <label class="ticket-kicker text-burn" for="simpleNanoAddr">
                            DIRECCIÓN NANO (XNO) INICIAL:
                        </label>
                        <div class="wallet-address-row">
                            <code id="simpleNanoAddr">nano_35mm89a7f4c2e1b0d9a3c5e7f1b2d4a6c8e0f9a1cine89a</code>
                            <button
                                type="button"
                                class="stamp-btn stamp-btn--sm tv-focusable"
                                data-copy-target="simpleNanoAddr">
                                COPIAR XNO
                            </button>
                        </div>
                    </div>

                    <div class="panel-actions">
                        <button
                            type="button"
                            class="stamp-btn stamp-btn--primary tv-focusable"
                            id="activateSimpleModeBtn">
                            ► USAR ESTA IDENTIDAD SENCILLA PARA INGRESAR
                        </button>
                        <button type="button" class="stamp-btn tv-focusable" id="jumpToAdvancedBtn">
                            MIGRAR A MODO AVANZADO →
                        </button>
                    </div>
                </article>
            </div>

            <!-- PANEL MODALIDAD 2: MODO AVANZADO (GENERACIÓN + VINCULACIÓN) -->
            <div class="profile-workspace" id="advancedModePanel" hidden>
                <div class="profile-advanced-grid">
                    <!-- Paso 1: Generar o Importar PGP y Nano propios -->
                    <article class="panel-box panel-box--burn">
                        <div class="filmstrip-code">
                            <span>PASO 01 // GENERACIÓN LOCAL</span>
                            <span>CERO CUSTODIA</span>
                        </div>
                        <h3 class="panel-subtitle">GENERAR TU PROPIO PGP Y BILLETERA NANO</h3>
                        <p class="panel-copy">
                            Crea un par de llaves criptográficas PGP (Ed25519) y una dirección Nano soberana
                            directamente en la memoria de tu dispositivo.
                        </p>

                        <div class="credential-field-group">
                            <label class="ticket-kicker" for="customAliasInput">
                                ALIAS DE PROYECCIONISTA (OPCIONAL):
                            </label>
                            <input
                                type="text"
                                id="customAliasInput"
                                class="film-input tv-focusable"
                                placeholder="ej. operador_nocturno"
                                value="operador_soberano" />
                        </div>

                        <div class="credential-field-group">
                            <label class="ticket-kicker" for="customPassphraseInput">
                                FRASE DE PASO PGP (PARA CIFRAR LLAVE PRIVADA):
                            </label>
                            <input
                                type="password"
                                id="customPassphraseInput"
                                class="film-input tv-focusable"
                                placeholder="Mínimo 12 caracteres..." />
                        </div>

                        <button
                            type="button"
                            class="stamp-btn stamp-btn--primary stamp-btn--block tv-focusable"
                            id="generateSovereignKeysBtn">
                            ⚡ GENERAR NUEVO PAR PGP + SEMILLA NANO (XNO)
                        </button>

                        <div class="generated-vault-box" id="generatedVaultBox" hidden>
                            <div class="credential-field-group">
                                <span class="ticket-kicker text-burn">NUEVA LLAVE PÚBLICA PGP PROPIA:</span>
                                <div class="wallet-address-row">
                                    <code id="advPgpPubKey">---</code>
                                    <button
                                        type="button"
                                        class="stamp-btn stamp-btn--sm tv-focusable"
                                        data-copy-target="advPgpPubKey">
                                        COPIAR
                                    </button>
                                </div>
                            </div>

                            <div class="credential-field-group">
                                <span class="ticket-kicker text-burn">NUEVA DIRECCIÓN NANO (XNO) SOBERANA:</span>
                                <div class="wallet-address-row">
                                    <code id="advNanoAddr">---</code>
                                    <button
                                        type="button"
                                        class="stamp-btn stamp-btn--sm tv-focusable"
                                        data-copy-target="advNanoAddr">
                                        COPIAR
                                    </button>
                                </div>
                            </div>

                            <div class="seed-warning-box">
                                <div class="ticket-kicker text-burn">
                                    SEMILLA SECRETA NANO (24 PALABRAS — NO COMPARTIR):
                                </div>
                                <code id="advNanoSeed" class="seed-words">---</code>
                            </div>
                        </div>
                    </article>

                    <!-- Paso 2: Vincular identidad centralizada a la descentralizada -->
                    <article class="panel-box">
                        <div class="filmstrip-code">
                            <span>PASO 02 // PUENTE CRIPTOGRÁFICO</span>
                            <span id="bindingStatusCode">SIN VINCULAR</span>
                        </div>
                        <h3 class="panel-subtitle">VINCULAR IDENTIDAD CENTRALIZADA → DESCENTRALIZADA</h3>
                        <p class="panel-copy">
                            Firma una prueba criptográfica cruzada entre tu credencial inicial provista por el
                            teatro y tu nueva identidad PGP/Nano. Esto transfiere tu saldo y rango sin revelar tu
                            semilla privada.
                        </p>

                        <div class="binding-diagram">
                            <div class="binding-node">
                                <span class="ticket-kicker">ORIGEN (CENTRALIZADO)</span>
                                <strong id="bindSourceSummary">PGP:0x9A3F // nano_35mm...cine89a</strong>
                            </div>
                            <div class="binding-arrow" aria-hidden="true">
                                ▼ FIRMA CRUZADA PGP + TRANSFERENCIA XNO ▼
                            </div>
                            <div class="binding-node binding-node--target">
                                <span class="ticket-kicker text-burn">DESTINO (DESCENTRALIZADO)</span>
                                <strong id="bindTargetSummary">GENERA TUS LLAVES EN EL PASO 01</strong>
                            </div>
                        </div>

                        <div class="credential-field-group" id="signatureProofBox" hidden>
                            <span class="ticket-kicker text-burn">
                                CERTIFICADO DE VINCULACIÓN FIRMADO (PGP ARMORED):
                            </span>
                            <pre class="pgp-signature-block" id="pgpBindingCertificate"></pre>
                        </div>

                        <button
                            type="button"
                            class="stamp-btn stamp-btn--primary stamp-btn--block tv-focusable"
                            id="bindIdentitiesBtn"
                            disabled>
                            🔗 VINCULAR IDENTIDADES Y MIGRAR SALDO XNO
                        </button>
                    </article>
                </div>
            </div>

            <!-- RECOMENDACIONES DE SEGURIDAD -->
            <article class="security-manual-box" aria-labelledby="securityManualHeading">
                <div class="filmstrip-code">
                    <span>MANUAL DE SEGURIDAD DE CABINA // PROTOCOLO DE CUSTODIA</span>
                    <span>LECTURA OBLIGATORIA</span>
                </div>
                <h3 class="panel-subtitle" id="securityManualHeading">
                    RECOMENDACIONES DE SEGURIDAD PARA PGP Y NANO (XNO)
                </h3>

                <div class="security-grid">
                    <div class="security-rule">
                        <strong class="text-burn">[01] RESGUARDA TU SEMILLA EN PAPEL</strong>
                        <p>
                            En <strong>Modo Avanzado</strong>, nadie puede recuperar tus 24 palabras de Nano ni tu
                            llave privada PGP. Escríbelas en papel físico fuera de línea y nunca las subas a la nube
                            ni tomes capturas de pantalla.
                        </p>
                    </div>

                    <div class="security-rule">
                        <strong class="text-burn">[02] USA UNA FRASE DE PASO FUERTE</strong>
                        <p>
                            Protege tu llave privada PGP con una frase de paso de al menos 4 palabras aleatorias. Si
                            alguien accede a tu navegador o dispositivo Android, no podrá firmar ingresos ni
                            autorizar retiros sin ella.
                        </p>
                    </div>

                    <div class="security-rule">
                        <strong class="text-burn">[03] MIGRA PRONTO DEL MODO SENCILLO</strong>
                        <p>
                            El <strong>Modo Sencillo</strong> es útil para probar la sala rápidamente, pero el
                            operador custodia tus llaves. En cuanto acumules saldo XNO o méritos, genera tus propias
                            llaves y ejecuta la vinculación.
                        </p>
                    </div>

                    <div class="security-rule">
                        <strong class="text-burn">[04] VERIFICA LA DIRECCIÓN DE DESTINO</strong>
                        <p>
                            Las transacciones en la red Nano (XNO) son instantáneas e irreversibles. Antes de
                            vincular o recibir fondos externos, comprueba siempre los primeros 10 y últimos 7
                            caracteres de tu dirección <code>nano_...</code>.
                        </p>
                    </div>
                </div>
            </article>
        </section>
    `;
}