
# 🎬 NanFlix — Cliente WebTorrent + Micropagos Nano (XNO) y CHK

> **Nota de arquitectura y alcance:** **NanFlix** es un **prototipo de "vitrina"** dentro del ecosistema **Macondo P2P**, concebido para **probar y validar la tecnología** de streaming multimedia P2P en el navegador, la verificación criptográfica de catálogos firmados con **OpenPGP** y los micropagos instantáneos sin comisiones sobre **Nano (XNO)** contabilizados en **CHK** (bloques de **16 KB**). La infraestructura persistente de red, nodos dedicados y *trackers* corresponde a la capa hermana **PTQVI**, mientras que este repositorio agrupa la aplicación espectador (`nanflix-pwa/`), la consola de operación (`nanflix-admin/`) y los módulos de soporte/pruebas.

---

## 🚀 Características Principales

* **Arquitectura modular y *local-first*:** sin *frameworks* pesados; construida con JavaScript modular estándar (ES Modules), Web Components y persistencia local/sincronización con Google Sheets.
* **Contabilidad estricta por bloques de 16 KB (CHK):** medición por piezas (`16384` bytes), cálculo basado en el tamaño real del archivo/torrent, reconciliación de *escrow* y liquidación automática con reembolso del excedente no consumido.
* **Reparto económico configurable:** soporte para esquemas de distribución (como `50/40/10` en contenido licenciado o `0/90/10` en obra libre comunitaria, entre creador, nodos sembradores y teatro/plataforma).
* **Protocolo Wire BEP-10 (`nano-handshake.js`):** intercambio de direcciones `nano_` entre *peers* WebRTC y registro de piezas transferidas para ponderar pagos.
* **Gestión dual de billetera y firma local:** derivación y firma `ED25519` cliente-side con `nanocurrency.min.js` en modo autocustodia/avanzado y soporte para modo sencillo/sesión, manteniendo las semillas en el cliente.
* **Consola administrativa (`nanflix-admin/`):** gestión de bobinas y catálogo, conversión/procesamiento fMP4 (`mp4box.all.min.js`), firma y publicación PGP (`openpgp.min.js`), control de *trackers*, telemetría y reportes.
* **Soporte PWA y caché *offline*:** `manifest.json` y `sw.js` para instalación y operación en caché local.

---

## 🛠️ Tecnología y Librerías Utilizadas

* **WebTorrent (`webtorrent.min.js`):** motor P2P sobre WebRTC y WebSockets.
* **OpenPGP (`openpgp.min.js`):** verificación de firmas y cifrado de catálogos (`catalog.json.pgp`).
* **MP4Box (`mp4box.all.min.js`):** procesamiento y fragmentación de video fMP4 en la consola administrativa.
* **Nanocurrency (`nanocurrency.min.js`):** derivación de claves/semillas y firma local `ED25519` para bloques `send`/`receive`.
* **RPC Nano y *Trackers*:** consulta de saldos, PoW, publicación de bloques vía RPC y señalización WebTorrent/WebSocket.

---

## 📁 Estructura Actual del Proyecto

```text
C:\xampp\htdocs\nanflix-client-webtorrent-nano
│   .gitattributes
│   .gitignore
│   app.js
│   browser@4.js
│   icon-192.png
│   icon-512.png
│   index.html
│   jsconfig.json
│   LICENSE
│   manifest.json
│   nanocurrency.min.js
│   opciones-der.js
│   README.md
│   sw.js
│   tasks.json
│   ui-buttons.js
│
├───components
│       details-panel.js
│       header-bar.js
│       modals-container.js
│       peerwallets.js
│       sidebar-filters.js
│       torrents-table.js
│
├───nanflix-admin
│   │   app.js
│   │   estructura.txt
│   │   index.html
│   │   jsconfig.json
│   │   styles.css
│   │
│   ├───clave-pgp
│   │       macondo-claves_0x4CABCFB8_public.asc
│   │       macondo-claves_0x4CABCFB8_SECRET.asc
│   │
│   ├───components
│   │       admin-nav.js
│   │       view-catalogo-mgr.js
│   │       view-reports.js
│   │       view-transfers.js
│   │
│   ├───herramientas
│   │       fmp4-converter.html
│   │
│   ├───js
│   │       config.js
│   │       node-rpc.js
│   │       publisher.js
│   │       reports-export.js
│   │       utils.js
│   │
│   └───libs
│           nanocurrency.min.js
│           openpgp.min.js
│           webtorrent.min.js
│
├───nanflix-pwa
│   │   app.js
│   │   estructura.txt
│   │   index.html
│   │   jsconfig.json
│   │   manifest.json
│   │   styles.css
│   │   sw.js
│   │   test-distributor.js
│   │   test-e2e-flow.js
│   │   test-gamification.js
│   │   test-sheets-simple-mode.js
│   │
│   ├───components
│   │       bottombar.js
│   │       modals.js
│   │       sidebar.js
│   │       topbar.js
│   │       ui-loader.js
│   │       view-cabina.js
│   │       view-catalog.js
│   │       view-gamificacion.js
│   │       view-perfil.js
│   │       view-teatro.js
│   │
│   ├───js
│   │       catalog.js
│   │       console.js
│   │       constants.js
│   │       gamification.js
│   │       nano.js
│   │       navigation.js
│   │       profile.js
│   │       screening.js
│   │       sheets-api.js
│   │       smpte-clock.js
│   │       state.js
│   │       taquilla.js
│   │       utils.js
│   │
│   └───screening
│           accounting.js
│           projector-ui.js
│           settlement.js
│           stream-player.js
│
│   ├───libs
│   │       nanocurrency.min.js
│   │       openpgp.min.js
│   │       webtorrent.min.js
│
│   ├───nousar
│   │       app(copy 1).js
│   │       index(copy 1).html
│   │
│   ├───style
│   │       01-tokens-reset.css
│   │       02-tickets-buttons.css
│   │       03-shell-navigation.css
│   │       04-catalog-cards.css
│   │       05-gamification.css
│   │       06-profile-security.css
│   │       07-modals-projector.css
│   │       08-responsive.css
│   │
│   ├───style-op
│   │       style-80.css
│   │
│   └───webtorrent
│           booth-telemetry.js
│           console-logs.js
│           magnet-text-fetcher.js
│           nano-handshake.js
│           progressive-stream.js
│           torrent-control.js
│           wire-accounting.js
│           wt-client.js
│
├───nano
│       recep-envios.js
│       wallet.js
│
├───nano-extension
│       wire-handshake.js
│       wire-payment.js
│
└───tracker
        package-lock.json
        package.json
        tracker.js

```

---

## ⚙️ Módulos Clave y Flujo de Reproducción / Liquidación

* **Contabilidad y *escrow* (`nanflix-pwa/js/screening/accounting.js`):** calcula la pre-autorización y tarifas por bloques de 16 KB a partir de los metadatos del archivo/catálogo y del tamaño del *torrent*, con redondeo y conversión exactos en `BigInt` (`raw` / `deci-CHK`).
* **Liquidación ponderada (`nanflix-pwa/js/screening/settlement.js`):** agrega las contribuciones de piezas por *peer* desde el registro de *peers* y construye los destinatarios (`CREATOR`, `NODE_SEEDER`, `THEATER`) para ejecutar el pago y reembolsar el *escrow* sobrante.
* **Reproductor y UI de sala (`nanflix-pwa/js/screening/stream-player.js`, `projector-ui.js`, `screening.js`):** gestiona el enlace WebTorrent, la reproducción `<video>` / *canvas*, la sincronización de telemetría y el disparo de liquidación al completar la descarga.
* **Motor WebTorrent (`nanflix-pwa/webtorrent/`):** centraliza la instancia singleton (`wt-client.js`), la contabilidad de piezas y *handshake* BEP-10 (`wire-accounting.js`, `nano-handshake.js`), la descarga de manifiestos (`magnet-text-fetcher.js`), el *streaming* progresivo (`progressive-stream.js`), la cabina (`booth-telemetry.js`) y la fachada (`torrent-control.js`).
* **Consola administrativa (`nanflix-admin/`):** organiza la configuración (`js/config.js`), publicación y firma PGP (`js/publisher.js`), RPC (`js/node-rpc.js`), reportes (`js/reports-export.js`) y vistas en `components/`.
