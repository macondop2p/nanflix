import { CATALOG } from "./constants.js";
import { state } from "./state.js";
import { $ } from "./utils.js";

export function renderCatalog() {
  const grid = $("filmGrid");
  if (!grid) {
    console.warn("[NANFLIX CATALOG] Contenedor #filmGrid no encontrado en el DOM.");
    return;
  }

  const query = state.searchQuery.trim().toLowerCase();
  console.debug("[NANFLIX CATALOG] Filtrando catálogo...", {
    vista: state.currentView,
    genero: state.currentGenre,
    busqueda: query || "(ninguna)"
  });

  const filtered = CATALOG.filter(item => {
    const matchType = state.currentView === "cartelera" || item.type === state.currentView;
    const matchGenre = state.currentGenre === "ALL" || item.genre === state.currentGenre;
    const matchSearch =
      !query ||
      item.title.toLowerCase().includes(query) ||
      item.genre.toLowerCase().includes(query);
    return matchType && matchGenre && matchSearch;
  });

  grid.innerHTML = filtered.map(item => `
    <article class="filmstrip-card">
      <div class="filmstrip-code">
        <span>${item.frame}</span>
        <span>NITIDEZ ${item.clarity}</span>
      </div>
      <div class="filmstrip-poster" style="background:${item.bg};">
        <span class="meta-tag">${item.genre} // ${item.year}</span>
        <h3 class="filmstrip-poster-title">${item.title}</h3>
      </div>
      <div class="filmstrip-body">
        <div class="filmstrip-stats">
          <div>AFORO: <strong>${item.audience} EN SALA</strong></div>
          <div>CABINA: <strong>${item.projectionists} PROY.</strong></div>
          <div>DURACIÓN: <strong>${item.duration}</strong></div>
          <div>FORMATO: <strong>35MM MONO</strong></div>
        </div>
        <div class="filmstrip-footer">
          <button type="button" class="xno-ticket" data-open-taquilla="true" title="Tarifa por minuto">
            <span class="xno-ticket__body">
              <span class="ticket-kicker">ENTRADA</span>
              <strong>${item.ratePerMin.toFixed(3)} Ӿ/M</strong>
            </span>
          </button>
          <button type="button" class="stamp-btn stamp-btn--primary tv-focusable" data-screen-id="${item.id}">
            ► PROYECTAR
          </button>
        </div>
      </div>
    </article>
  `).join("");

  if (filtered.length === 0) {
    console.warn("[NANFLIX CATALOG] Sin bobinas disponibles para los filtros actuales.");
  } else {
    console.info(`[NANFLIX CATALOG] Cartelera renderizada (${filtered.length}/${CATALOG.length} títulos).`);
  }
}