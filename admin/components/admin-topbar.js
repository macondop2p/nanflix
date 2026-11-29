export function renderAdminTopbar() {
  return /* html */ `
    <header class="admin-topbar">
      <div class="brand">
        <span class="badge-red">CABINA MASTER 35MM</span>
        <h1>NANFLIX // CONSOLA DE CARTELERA P2P</h1>
      </div>

      <div class="status-pills" role="status" aria-live="polite">
        <span id="adminPgpStatus" class="pill pill-warn" title="Estado de llave privada macondo-claves">
          PGP: SIN LLAVE (0x4CABCFB8)
        </span>
        <span id="sheetsStatus" class="pill pill-warn" title="Estado de secreto ADMIN_API_SECRET">
          SHEETS API: SIN SECRETO
        </span>
        <span id="swarmStatus" class="pill" title="Estado del nodo WebTorrent">
          SEEDER P2P: INACTIVO
        </span>
      </div>

      <div class="master-action-wrap">
        <button
          type="button"
          id="masterPublishBtn"
          class="btn btn-primary btn-master"
          title="Valida, firma con PGP, siembra en WebTorrent y actualiza el puntero en Google Sheets en un solo paso">
          ⚡ ACTUALIZAR Y PUBLICAR CATÁLOGO
        </button>
      </div>
    </header>

    <div id="publishPipelineBar" class="pipeline-bar" hidden>
      <div class="pipeline-steps">
        <span id="stepValidate" class="step">1. VALIDAR</span>
        <span id="stepPgp" class="step">2. FIRMAR/CIFRAR PGP</span>
        <span id="stepSeed" class="step">3. SEMBRAR P2P</span>
        <span id="stepSheets" class="step">4. PUBLICAR SHEETS</span>
      </div>
      <span id="pipelineMessage" class="pipeline-msg">En espera...</span>
    </div>
  `;
}