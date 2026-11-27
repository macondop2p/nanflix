import { renderTopbar } from './topbar.js';
import { renderSidebar } from './sidebar.js';
import { renderCatalogView } from './view-catalog.js';
import { renderCabinaView } from './view-cabina.js';
import { renderGamificacionView } from './view-gamificacion.js';
import { renderTeatroView } from './view-teatro.js';
import { renderPerfilView } from './view-perfil.js';
import { renderBottombar } from './bottombar.js';
import { renderModals } from './modals.js';

function mountComponent(placeholderId, htmlString) {
    const placeholder = document.getElementById(placeholderId);
    if (placeholder) {
        placeholder.outerHTML = htmlString;
    }
}

async function bootstrapUI() {
    mountComponent('mount-topbar', renderTopbar());
    mountComponent('mount-sidebar', renderSidebar());
    mountComponent('mount-view-catalog', renderCatalogView());
    mountComponent('mount-view-cabina', renderCabinaView());
    mountComponent('mount-view-gamificacion', renderGamificacionView());
    mountComponent('mount-view-teatro', renderTeatroView());
    mountComponent('mount-view-perfil', renderPerfilView());
    mountComponent('mount-bottombar', renderBottombar());
    mountComponent('mount-modals', renderModals());

    // Garantiza que todos los IDs estén disponibles antes de registrar listeners en app.js
    await import('../app.js');
}

bootstrapUI();