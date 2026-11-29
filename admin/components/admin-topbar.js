/* ========================================================================
   NANFLIX ADMIN // CABECERA MAESTRA, PIPELINE ATÓMICO Y NAVEGACIÓN DE PESTAÑAS
   ubicacion: admin/components/admin-topbar.js
   ======================================================================== */

const HEALTH_PILLS = [
  {
    id: "adminPgpStatus",
    className: "pill pill-warn",
    title: "Estado de llave privada macondo-claves",
    initialText: "PGP: SIN LLAVE (0x4CABCFB8)"
  },
  {
    id: "sheetsStatus",
    className: "pill pill-warn",
    title: "Estado de secreto ADMIN_API_SECRET",
    initialText: "SHEETS API: SIN SECRETO"
  },
  {
    id: "swarmStatus",
    className: "pill",
    title: "Estado del nodo WebTorrent",
    initialText: "SEEDER P2P: INACTIVO"
  }
];

const PIPELINE_STEPS = [
  { id: "stepValidate", label: "1. VALIDAR" },
  { id: "stepPgp", label: "2. FIRMAR/CIFRAR PGP" },
  { id: "stepSeed", label: "3. SEMBRAR P2P" },
  { id: "stepSheets", label: "4. PUBLICAR SHEETS" }
];

const ADMIN_TABS = [
  {
    tab: "catalog",
    label: "🎞️ 1. BOBINAS Y CATÁLOGO",
    badgeId: "reelsCountBadge",
    active: true
  },
  {
    tab: "trackers",
    label: "🌐 2. TRACKERS COMUNITARIOS",
    badgeId: "trackersCountBadge",
    active: false
  },
  {
    tab: "settings",
    label: "🔐 3. CONFIGURACIÓN (PGP · NANO · APPS SCRIPT)",
    badgeId: null,
    active: false
  },
  {
    tab: "telemetry",
    label: "📡 4. ESTADO P2P Y CONSOLA",
    badgeId: null,
    active: false
  }
];

function renderHealthPills() {
  return HEALTH_PILLS.map(
    pill => `
      <span id="${pill.id}" class="${pill.className}" title="${pill.title}">
        ${pill.initialText}
      </span>
    `
  ).join("");
}

function renderPipelineSteps() {
  return PIPELINE_STEPS.map(
    step => `<span id="${step.id}" class="step">${step.label}</span>`
  ).join("");
}

function renderAdminTabs() {
  return ADMIN_TABS.map(item => {
    const badgeMarkup = item.badgeId
      ? ` (<span id="${item.badgeId}">0</span>)`
      : "";

    return `
      <button
        type="button"
        role="tab"
        class="tab-btn${item.active ? " active" : ""}"
        data-tab="${item.tab}"
        aria-selected="${item.active ? "true" : "false"}"
        aria-controls="tab-${item.tab}">
        ${item.label}${badgeMarkup}
      </button>
    `;
  }).join("");
}

export function renderAdminTopbar() {
  return /* html */ `
    <header class="admin-topbar">
      <div class="brand">
        <span class="badge-red">CABINA MASTER 35MM</span>
        <h1>NANFLIX // CONSOLA DE CARTELERA P2P</h1>
      </div>

      <div class="status-pills" role="status" aria-live="polite">
        ${renderHealthPills()}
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

    <div id="publishPipelineBar" class="pipeline-bar" role="region" aria-label="Progreso de publicación" hidden>
      <div class="pipeline-steps">
        ${renderPipelineSteps()}
      </div>
      <span id="pipelineMessage" class="pipeline-msg" aria-live="polite">En espera...</span>
    </div>

    <nav class="admin-tabs" role="tablist" aria-label="Secciones de administración">
      ${renderAdminTabs()}
    </nav>
  `;
}