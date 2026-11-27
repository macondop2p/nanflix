import { DEVICE_PROFILES } from "./constants.js";
import { state } from "./state.js";
import { $, copyToClipboard } from "./utils.js";
import { closeScreening } from "./screening.js";
import { openTaquilla, closeTaquilla } from "./taquilla.js";

let callbacks = {
  onCatalogChange: () => {},
  onGamificationEnter: () => {},
  onProfileEnter: () => {}
};

export function getDeviceProfile() {
  const forced = document.documentElement.getAttribute("data-platform");
  if (DEVICE_PROFILES[forced]) {
    console.debug(`[NANFLIX NAV] Perfil de dispositivo forzado: ${DEVICE_PROFILES[forced].name}`);
    return DEVICE_PROFILES[forced];
  }

  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("tv") || ua.includes("smarttv") || ua.includes("aft")) {
    return DEVICE_PROFILES.tv;
  }
  if (window.innerWidth <= 767 || ua.includes("android") || ua.includes("mobile")) {
    return DEVICE_PROFILES.android;
  }
  return DEVICE_PROFILES.pc;
}

export function switchView(view) {
  const prevView = state.currentView;
  state.currentView = view;

  console.info(`[NANFLIX NAV] Navegando: ${prevView || "inicio"} → ${view}`);

  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  document.querySelectorAll(".mobile-nav-btn[data-mobile-view]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.mobileView === view);
  });

  const sections = {
    catalog: $("catalogSection"),
    cabina: $("cabinaSection"),
    gamificacion: $("gamificacionSection"),
    teatro: $("teatroSection"),
    perfil: $("perfilSection")
  };

  Object.values(sections).forEach(sec => {
    if (sec) sec.hidden = true;
  });

  if (view === "cabina") {
    if (sections.cabina) sections.cabina.hidden = false;
    else console.warn("[NANFLIX NAV] Sección #cabinaSection no encontrada en el DOM.");
  } else if (view === "gamificacion") {
    if (sections.gamificacion) sections.gamificacion.hidden = false;
    callbacks.onGamificationEnter();
  } else if (view === "teatro") {
    if (sections.teatro) sections.teatro.hidden = false;
  } else if (view === "perfil") {
    if (sections.perfil) sections.perfil.hidden = false;
    callbacks.onProfileEnter();
  } else {
    if (sections.catalog) sections.catalog.hidden = false;
    if ($("heroBanner")) $("heroBanner").hidden = view !== "cartelera";
    if ($("sectionHeading")) {
      $("sectionHeading").textContent =
        view === "peliculas" ? "PELÍCULAS EN ROLLO DE 35MM" :
        view === "series"    ? "SERIES POR ROLLOS DE ARCHIVO" :
                               "CARTELERA DE HOY // FUNCIONES EN SALA";
    }
    callbacks.onCatalogChange();
  }
}

export function bindNavigationEvents(hooks) {
  callbacks = { ...callbacks, ...hooks };

  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.querySelectorAll(".mobile-nav-btn[data-mobile-view]").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.mobileView));
  });

  document.querySelectorAll("[data-genre]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.currentGenre = btn.dataset.genre;
      console.info(`[NANFLIX NAV] Filtro de género aplicado: ${state.currentGenre}`);
      callbacks.onCatalogChange();
    });
  });

  $("searchInput")?.addEventListener("input", e => {
    state.searchQuery = e.target.value;
    console.debug(`[NANFLIX NAV] Búsqueda en cartelera: "${state.searchQuery}"`);
    if (["cabina", "teatro", "gamificacion", "perfil"].includes(state.currentView)) {
      switchView("cartelera");
    } else {
      callbacks.onCatalogChange();
    }
  });

  $("mobileSearchToggle")?.addEventListener("click", () => {
    const searchBox = $("topbarSearch");
    searchBox.classList.toggle("mobile-open");
    const isOpen = searchBox.classList.contains("mobile-open");
    console.debug(`[NANFLIX NAV] Buscador móvil ${isOpen ? "abierto" : "cerrado"}.`);
    if (isOpen) {
      $("searchInput").focus();
    }
  });

  document.querySelectorAll("[data-set-platform]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-set-platform]").forEach(b => {
        b.classList.remove("active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-pressed", "true");
      const platform = btn.dataset.setPlatform;
      document.documentElement.setAttribute("data-platform", platform);
      console.info(`[NANFLIX NAV] Plataforma simulada cambiada a: ${platform.toUpperCase()}`);
      callbacks.onGamificationEnter();
    });
  });

  // Delegación global para botones de copiado rápido
  document.addEventListener("click", e => {
    const copyTrigger = e.target.closest("[data-copy-target]");
    if (!copyTrigger) return;

    const targetId = copyTrigger.dataset.copyTarget;
    const targetEl = $(targetId);
    if (targetEl) {
      copyToClipboard(targetEl.textContent.trim());
      console.debug(`[NANFLIX UI] Contenido copiado desde #${targetId}`);
      const originalText = copyTrigger.textContent;
      copyTrigger.textContent = "✔ COPIADO";
      setTimeout(() => { copyTrigger.textContent = originalText; }, 1400);
    } else {
      console.warn(`[NANFLIX UI] Objetivo de copiado no encontrado: #${targetId}`);
    }
  });

  window.addEventListener("resize", () => {
    if (state.currentView === "gamificacion") callbacks.onGamificationEnter();
  });

  // Navegación D-Pad (Android TV / Teclado)
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      console.debug("[NANFLIX NAV] Tecla Escape: cerrando modales activos.");
      closeScreening();
      closeTaquilla();
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA";

    if (!isTyping && (e.key === "t" || e.key === "T")) {
      console.debug("[NANFLIX NAV] Atajo de teclado [T]: abriendo Taquilla.");
      openTaquilla();
      return;
    }

    if (!isTyping && (e.key === "p" || e.key === "P")) {
      console.debug("[NANFLIX NAV] Atajo de teclado [P]: abriendo Perfil.");
      switchView("perfil");
      return;
    }

    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
      const focusables = Array.from(document.querySelectorAll(".tv-focusable"))
        .filter(el => el.offsetParent !== null && !el.disabled);
      if (!focusables.length) return;

      const idx = focusables.indexOf(document.activeElement);
      if (idx === -1) {
        focusables[0].focus();
        return;
      }
      const delta = (e.key === "ArrowDown" || e.key === "ArrowRight") ? 1 : -1;
      const nextEl = focusables[(idx + delta + focusables.length) % focusables.length];
      nextEl?.focus();
    }
  });

  const initialProfile = getDeviceProfile();
  console.info(`[NANFLIX NAV] Controladores enlazados (Perfil inicial: ${initialProfile.name}).`);
}