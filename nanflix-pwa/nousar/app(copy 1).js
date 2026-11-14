/* ========================================================================
   1. CONSTANTES Y DATOS DE CARTELERA DE 35MM
   ======================================================================== */
const CUSTODIAL_IDENTITY = {
  alias: "ESPECTADOR_048@NANFLIX.35MM",
  pgpFingerprint: "9A3F 88C1 44E0 7B12",
  pgpShort: "0x9A3F",
  pgpPublicKey: "pgp_custodia_9A3F88C144E07B12D901F4A8C3E2B109",
  nanoAddress: "nano_35mm89a7f4c2e1b0d9a3c5e7f1b2d4a6c8e0f9a1cine89a"
};

const SEED_WORDLIST = [
  "celuloide", "bobina", "proyector", "fotograma", "nitrato", "carrete",
  "obtulador", "linterna", "empalme", "butaca", "taquilla", "telon",
  "archivo", "sotano", "centella", "quimico", "revelado", "negativo",
  "cuadro", "sonido", "optico", "lampada", "lente", "cortina",
  "fanzine", "tinta", "sello", "nocturno", "sombra", "eclipse"
];

const DEVICE_PROFILES = {
  android: { name: "ANDROID MÓVIL", targetReels: 2 },
  tv:      { name: "ANDROID TV",    targetReels: 4 },
  pc:      { name: "NAVEGADOR PC",  targetReels: 6 }
};

const PLAYER_RANKS = [
  "NOVATO DE SALA",
  "OPERADOR DE CABINA",
  "DISTRIBUIDOR CLANDESTINO",
  "MAESTRO PROYECCIONISTA 35MM"
];

const CATALOG = [
  {
    id: 0,
    frame: "ROLLO 01A // 35MM",
    type: "peliculas",
    genre: "NOIR",
    title: "LA ÚLTIMA BOBINA DE MEDIANOCHE",
    year: "1998",
    duration: "114 MIN",
    ratePerMin: 0.012,
    audience: 42,
    projectionists: 14,
    clarity: "99%",
    bg: "linear-gradient(135deg, #2b1111 0%, #0d0d0d 100%)"
  },
  {
    id: 1,
    frame: "ROLLO 02B // 35MM",
    type: "peliculas",
    genre: "SCI-FI",
    title: "FRECUENCIA FANTASMA EN EL PROYECTOR",
    year: "1984",
    duration: "98 MIN",
    ratePerMin: 0.010,
    audience: 31,
    projectionists: 9,
    clarity: "96%",
    bg: "linear-gradient(135deg, #2a180d 0%, #121212 100%)"
  },
  {
    id: 2,
    frame: "SERIE 03A // 6 ROLLOS",
    type: "series",
    genre: "NOIR",
    title: "CRÓNICAS DEL CUARTO OSCURO",
    year: "2025",
    duration: "6 CAPS",
    ratePerMin: 0.009,
    audience: 58,
    projectionists: 21,
    clarity: "100%",
    bg: "linear-gradient(135deg, #1f1c18 0%, #0d0d0d 100%)"
  },
  {
    id: 3,
    frame: "ARCHIVO 04C // 16MM",
    type: "peliculas",
    genre: "DOCUMENTAL",
    title: "LOS ÚLTIMOS OPERADORES DE CELULOIDE",
    year: "1979",
    duration: "82 MIN",
    ratePerMin: 0.008,
    audience: 19,
    projectionists: 7,
    clarity: "94%",
    bg: "linear-gradient(135deg, #241414 0%, #101010 100%)"
  },
  {
    id: 4,
    frame: "SERIE 05B // 4 ROLLOS",
    type: "series",
    genre: "SCI-FI",
    title: "SEÑAL PIRATA DESDE EL SÓTANO",
    year: "2026",
    duration: "4 CAPS",
    ratePerMin: 0.011,
    audience: 47,
    projectionists: 16,
    clarity: "98%",
    bg: "linear-gradient(135deg, #2c150c 0%, #0d0d0d 100%)"
  },
  {
    id: 5,
    frame: "ROLLO 06D // 35MM",
    type: "peliculas",
    genre: "DOCUMENTAL",
    title: "MANIFIESTO DEL CINE SIN DUEÑOS",
    year: "2024",
    duration: "76 MIN",
    ratePerMin: 0.006,
    audience: 64,
    projectionists: 28,
    clarity: "100%",
    bg: "linear-gradient(135deg, #1d1a16 0%, #0d0d0d 100%)"
  }
];

/* ========================================================================
   2. ESTADO CENTRALIZADO DE LA APLICACIÓN
   ======================================================================== */
const state = {
  balance: 1.2500,
  boothActive: false,
  boothEarned: 0.0000,
  currentView: "cartelera",
  currentGenre: "ALL",
  searchQuery: "",
  activeFilm: null,
  screeningInterval: null,
  projectorRafId: null,
  sessionSpent: 0,
  elapsedSeconds: 0,
  ledger: [
    { label: "TALONARIO INICIAL DE BIENVENIDA", amount: "+1.2500 Ӿ", type: "in" }
  ],
  gamification: {
    activeReels: 1,
    projectionistRewardClaimed: false,
    faucetVisited: false,
    faucetClaimedCount: 0,
    friendsInvited: 0,
    rewardsEarned: 0.0000
  },
  identity: {
    mode: "simple", // "simple" | "advanced"
    activeAlias: CUSTODIAL_IDENTITY.alias,
    activePgpFingerprint: CUSTODIAL_IDENTITY.pgpFingerprint,
    activePgpShort: CUSTODIAL_IDENTITY.pgpShort,
    activePgpPublicKey: CUSTODIAL_IDENTITY.pgpPublicKey,
    activeNanoAddress: CUSTODIAL_IDENTITY.nanoAddress,
    sovereignGenerated: false,
    sovereignLinked: false,
    sovereign: {
      alias: "",
      pgpFingerprint: "",
      pgpShort: "",
      pgpPublicKey: "",
      nanoAddress: "",
      nanoSeed: ""
    }
  }
};

/* ========================================================================
   3. UTILIDADES DOM, FORMATEO Y GENERACIÓN CRIPTOGRÁFICA LOCAL
   ======================================================================== */
const $ = id => document.getElementById(id);
const pad2 = num => String(num).padStart(2, "0");
const formatXno = amount => `${Number(amount).toFixed(4)} Ӿ`;

function shortenNano(addr) {
  return `${addr.slice(0, 11)}...${addr.slice(-7)}`;
}

function randomHex(length) {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("").slice(0, length).toUpperCase();
}

function randomNanoAddress() {
  const alphabet = "13456789abcdefghijkmnopqrstuwxyz";
  const bytes = new Uint8Array(52);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const body = Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
  return `nano_3${body}`;
}

function randomSeedPhrase() {
  const bytes = new Uint8Array(24);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, b => SEED_WORDLIST[b % SEED_WORDLIST.length]).join(" ");
}

function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const helper = document.createElement("textarea");
  helper.value = text;
  document.body.appendChild(helper);
  helper.select();
  document.execCommand("copy");
  helper.remove();
  return Promise.resolve();
}

/* ========================================================================
   4. RELOJ SMPTE (24 FPS)
   ======================================================================== */
function initSmpteClock() {
  let frame = 0;
  const clockEl = $("smpteClock");
  if (!clockEl) return;

  setInterval(() => {
    frame = (frame + 1) % 24;
    const now = new Date();
    clockEl.textContent = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}:${pad2(frame)}`;
  }, 42);
}

/* ========================================================================
   5. DETECCIÓN DE DISPOSITIVO Y NAVEGACIÓN MULTIPLATAFORMA
   ======================================================================== */
function getDeviceProfile() {
  const forced = document.documentElement.getAttribute("data-platform");
  if (DEVICE_PROFILES[forced]) return DEVICE_PROFILES[forced];

  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("tv") || ua.includes("smarttv") || ua.includes("aft")) {
    return DEVICE_PROFILES.tv;
  }
  if (window.innerWidth <= 767 || ua.includes("android") || ua.includes("mobile")) {
    return DEVICE_PROFILES.android;
  }
  return DEVICE_PROFILES.pc;
}

function switchView(view) {
  state.currentView = view;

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
    sections.cabina.hidden = false;
  } else if (view === "gamificacion") {
    sections.gamificacion.hidden = false;
    renderGamification();
  } else if (view === "teatro") {
    sections.teatro.hidden = false;
  } else if (view === "perfil") {
    sections.perfil.hidden = false;
    syncIdentityUI();
  } else {
    sections.catalog.hidden = false;
    $("heroBanner").hidden = view !== "cartelera";
    $("sectionHeading").textContent =
      view === "peliculas" ? "PELÍCULAS EN ROLLO DE 35MM" :
      view === "series"    ? "SERIES POR ROLLOS DE ARCHIVO" :
                             "CARTELERA DE HOY // FUNCIONES EN SALA";
    renderCatalog();
  }
}

/* ========================================================================
   6. RENDERIZADO DE CARTELERA DE CELULOIDE
   ======================================================================== */
function renderCatalog() {
  const grid = $("filmGrid");
  if (!grid) return;

  const query = state.searchQuery.trim().toLowerCase();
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
}

/* ========================================================================
   7. SALA DE PROYECCIÓN & CORTE DE BOLETOS EN VIVO (60 / 30 / 10)
   ======================================================================== */
function openScreening(filmId) {
  const film = CATALOG.find(f => f.id === filmId) || CATALOG[0];
  state.activeFilm = film;
  state.sessionSpent = 0;
  state.elapsedSeconds = 0;

  $("playerTitle").textContent = film.title;
  $("playerAudience").textContent = film.audience + 1;
  $("playerProjectionists").textContent = film.projectionists;
  $("playerElapsed").textContent = "00:00";
  $("sessionSpentText").textContent = formatXno(0);
  $("splitCreators").textContent = formatXno(0);
  $("splitBooth").textContent = formatXno(0);
  $("splitTheater").textContent = formatXno(0);

  const modal = $("screeningModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");

  $("reelFramesBar").innerHTML = Array.from({ length: 24 }, (_, i) =>
    `<div class="reel-frame ${i < 4 ? "exposed" : ""}"></div>`
  ).join("");

  startProjectorCanvas();

  if (state.screeningInterval) clearInterval(state.screeningInterval);
  state.screeningInterval = setInterval(() => {
    const costPerSec = film.ratePerMin / 60;
    if (state.balance < costPerSec) {
      closeScreening();
      alert("Tu talonario de taquilla llegó a 0.0000 Ӿ. Compra un nuevo talonario para continuar la función.");
      openTaquilla();
      return;
    }

    state.balance -= costPerSec;
    state.sessionSpent += costPerSec;
    state.elapsedSeconds += 1;
    updateBalancesUI();

    const mins = pad2(Math.floor(state.elapsedSeconds / 60));
    const secs = pad2(state.elapsedSeconds % 60);
    $("playerElapsed").textContent = `${mins}:${secs}`;
    $("sessionSpentText").textContent = formatXno(state.sessionSpent);
    $("splitCreators").textContent = formatXno(state.sessionSpent * 0.6);
    $("splitBooth").textContent = formatXno(state.sessionSpent * 0.3);
    $("splitTheater").textContent = formatXno(state.sessionSpent * 0.1);

    const litCount = Math.min(24, 4 + (state.elapsedSeconds % 21));
    document.querySelectorAll(".reel-frame").forEach((frameEl, idx) => {
      frameEl.classList.toggle("exposed", idx < litCount);
    });
  }, 1000);
}

function closeScreening() {
  if (state.screeningInterval) {
    clearInterval(state.screeningInterval);
    state.screeningInterval = null;
  }
  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }
  if (state.activeFilm && state.sessionSpent > 0) {
    addLedgerEntry(`FUNCIÓN: ${state.activeFilm.title}`, `-${formatXno(state.sessionSpent)}`, "out");
    state.sessionSpent = 0;
  }
  const modal = $("screeningModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function startProjectorCanvas() {
  const canvas = $("projectorCanvas");
  const ctx = canvas.getContext("2d");
  let tick = 0;

  function drawFrame() {
    if (!$("screeningModal").classList.contains("open")) return;
    tick++;

    ctx.fillStyle = "#0b0a09";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(234, 230, 223, 0.15)";
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 18, canvas.width - 48, canvas.height - 36);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 68, 0, Math.PI * 2);
    ctx.strokeStyle = "#EAE6DF";
    ctx.lineWidth = 3;
    ctx.stroke();

    const angle = (tick * 0.09) % (Math.PI * 2);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * 68, cy + Math.sin(angle) * 68);
    ctx.strokeStyle = "#FF5500";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = "#EAE6DF";
    ctx.font = "bold 16px 'Courier New', monospace";
    ctx.textAlign = "center";
    ctx.fillText("PROYECCIÓN EN VIVO // ROLLO DE 35MM", cx, cy + 98);

    if (tick % 7 === 0) {
      const sx = Math.random() * canvas.width;
      ctx.strokeStyle = "rgba(255, 85, 0, 0.25)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, canvas.height);
      ctx.stroke();
    }

    state.projectorRafId = requestAnimationFrame(drawFrame);
  }

  state.projectorRafId = requestAnimationFrame(drawFrame);
}

/* ========================================================================
   8. TAQUILLA NANO (XNO), LIBRO MAYOR Y CABINA PROYECCIONISTA
   ======================================================================== */
function updateBalancesUI() {
  const formatted = formatXno(state.balance);
  $("headerBalance").textContent = formatted;
  $("modalBalance").textContent = formatted;
}

function addLedgerEntry(label, amount, type) {
  state.ledger.unshift({ label, amount, type });
  renderLedger();
}

function renderLedger() {
  const list = $("ledgerList");
  if (!list) return;

  list.innerHTML = state.ledger.map(entry => `
    <div class="xno-ticket ticket-full ${entry.type === "in" ? "xno-ticket--gold" : ""}">
      <div class="xno-ticket__body ticket-body-full" style="flex-direction:row; justify-content:space-between; align-items:center;">
        <span class="ticket-kicker">${entry.label}</span>
        <strong>${entry.amount}</strong>
      </div>
      <div class="xno-ticket__stub"><span>XNO</span></div>
    </div>
  `).join("");
}

function addFunds(amount) {
  state.balance += amount;
  updateBalancesUI();
  addLedgerEntry("COMPRA DE TALONARIO EN TAQUILLA", `+${formatXno(amount)}`, "in");
}

function openTaquilla() {
  renderLedger();
  const modal = $("taquillaModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

function closeTaquilla() {
  const modal = $("taquillaModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function toggleBooth(forceState) {
  state.boothActive = typeof forceState === "boolean" ? forceState : !state.boothActive;
  $("sidebarBoothBadge").textContent = state.boothActive ? "ON" : "OFF";
  $("boothStateText").textContent = state.boothActive ? "PROYECTANDO" : "EN ESPERA";
}

function initBoothTicker() {
  setInterval(() => {
    if (!state.boothActive) return;
    const tip = 0.0005;
    state.boothEarned += tip;
    state.balance += tip;
    updateBalancesUI();
    $("boothEarnedText").textContent = formatXno(state.boothEarned);
    $("cabinaEarnedLarge").textContent = formatXno(state.boothEarned);
  }, 3000);
}

/* ========================================================================
   9. SISTEMA DE GAMIFICACIÓN (MÉRITOS DE SALA)
   ======================================================================== */
function initMagnetSelector() {
  const select = $("magnetFilmSelect");
  if (!select) return;

  select.innerHTML = CATALOG.map(item =>
    `<option value="${item.id}">${item.title} (${item.frame})</option>`
  ).join("");
  updateMagnetPreview();
}

function updateMagnetPreview() {
  const select = $("magnetFilmSelect");
  const preview = $("magnetLinkPreview");
  if (!select || !preview) return;

  const film = CATALOG.find(f => f.id === Number(select.value)) || CATALOG[0];
  const slug = film.title.replace(/\s+/g, "_").toUpperCase();
  const hash = `35mm00${film.id}nanflix98a7c6b5e4d3f2a1`;
  preview.textContent = `magnet:?xt=urn:btih:${hash}&dn=${slug}&tr=wss%3A%2F%2Fcabina.nanflix.35mm`;
}

function changeBoothReels(delta) {
  const g = state.gamification;
  const { targetReels } = getDeviceProfile();
  g.activeReels = Math.max(0, Math.min(8, g.activeReels + delta));

  if (g.activeReels > 0 && !state.boothActive) {
    toggleBooth(true);
  }

  if (g.activeReels >= targetReels && !g.projectionistRewardClaimed) {
    g.projectionistRewardClaimed = true;
    const bonus = 0.0400;
    g.rewardsEarned += bonus;
    state.balance += bonus;
    updateBalancesUI();
    addLedgerEntry(`MÉRITO PROYECCIONISTA (${targetReels} ROLLOS EN CABINA)`, `+${formatXno(bonus)}`, "in");
  }

  renderGamification();
}

function claimFaucetReward() {
  const g = state.gamification;
  const reward = 0.0500;
  g.faucetClaimedCount += 1;
  g.rewardsEarned += reward;
  state.balance += reward;
  updateBalancesUI();
  addLedgerEntry(`RECOLECCIÓN FAUCET NANO (#${g.faucetClaimedCount})`, `+${formatXno(reward)}`, "in");
  renderGamification();
}

async function shareMagnetLink() {
  const magnetUrl = $("magnetLinkPreview").textContent;
  const shareText = `Únete a la sala de cine 35mm en Nanflix con esta bobina magnética: ${magnetUrl}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "Nanflix 35mm // Bobina Magnética", text: shareText });
    } catch (_) {}
  }
  copyToClipboard(magnetUrl);

  const g = state.gamification;
  const referralBonus = 0.0250;
  g.friendsInvited += 1;
  g.rewardsEarned += referralBonus;
  state.balance += referralBonus;
  updateBalancesUI();
  addLedgerEntry(`DISTRIBUIDOR: ENLACE MAGNÉTICO COMPARTIDO (#${g.friendsInvited})`, `+${formatXno(referralBonus)}`, "in");
  renderGamification();
}

function renderCelluloidBar(elementId, ratio) {
  const container = $(elementId);
  if (!container) return;
  const filledCells = Math.round(ratio * 12);
  container.innerHTML = Array.from({ length: 12 }, (_, i) =>
    `<div class="celluloid-cell ${i < filledCells ? "filled" : ""}"></div>`
  ).join("");
}

function renderGamification() {
  const g = state.gamification;
  const profile = getDeviceProfile();
  const target = profile.targetReels;

  $("deviceCapacityBadge").textContent =
    `DISPOSITIVO: ${profile.name} // CAPACIDAD CABINA: ${target} ROLLOS`;

  document.querySelectorAll(".tier-box").forEach(box => {
    box.classList.toggle("active-device", Number(box.dataset.tier) === target);
  });

  const projRatio = Math.min(1, g.activeReels / target);
  const projDone = g.activeReels >= target;
  $("activeReelsCount").textContent = g.activeReels;
  $("targetReelsCount").textContent = target;
  $("projPercentText").textContent = `${Math.round(projRatio * 100)}%`;
  $("projStatusTag").textContent = projDone ? "COMPLETADO ★" : "EN CURSO";
  $("milestoneProjectionist").classList.toggle("completed", projDone);
  renderCelluloidBar("projProgressBar", projRatio);

  const faucetDone = g.faucetClaimedCount > 0;
  $("faucetStatusTag").textContent = faucetDone
    ? `RECLAMADO (${g.faucetClaimedCount}x) ★`
    : (g.faucetVisited ? "GRIFO ABIERTO" : "DISPONIBLE");
  $("milestoneFaucet").classList.toggle("completed", faucetDone);

  const distTarget = 3;
  const distRatio = Math.min(1, g.friendsInvited / distTarget);
  const distDone = g.friendsInvited >= distTarget;
  $("friendsInvitedCount").textContent = g.friendsInvited;
  $("distStatusTag").textContent = distDone
    ? "COMPLETADO ★"
    : `${g.friendsInvited} / ${distTarget} AMIGOS`;
  $("distBonusText").textContent = `BONO: ${formatXno(g.friendsInvited * 0.025)}`;
  $("milestoneDistributor").classList.toggle("completed", distDone);
  renderCelluloidBar("distProgressBar", distRatio);

  const completedCount = [projDone, faucetDone, distDone].filter(Boolean).length;
  $("playerRankTitle").textContent = PLAYER_RANKS[completedCount];
  $("sidebarRankBadge").textContent = `NV.${completedCount + 1}`;
  $("milestonesCompletedCount").textContent = `${completedCount} / 3 HITOS COMPLETADOS`;
  $("gamificationRewardsTotal").textContent = formatXno(g.rewardsEarned);
}

/* ========================================================================
   10. PERFIL: ACCESO PGP, MODO SENCILLO VS AVANZADO Y VINCULACIÓN NANO
   ======================================================================== */
function setProfileTab(tabMode) {
  const isSimple = tabMode === "simple";
  $("selectSimpleModeBtn").classList.toggle("active", isSimple);
  $("selectSimpleModeBtn").setAttribute("aria-selected", String(isSimple));
  $("selectAdvancedModeBtn").classList.toggle("active", !isSimple);
  $("selectAdvancedModeBtn").setAttribute("aria-selected", String(!isSimple));

  $("simpleModePanel").hidden = !isSimple;
  $("advancedModePanel").hidden = isSimple;
}

function activateSimpleIdentity() {
  const idState = state.identity;
  idState.mode = "simple";
  idState.activeAlias = CUSTODIAL_IDENTITY.alias;
  idState.activePgpFingerprint = CUSTODIAL_IDENTITY.pgpFingerprint;
  idState.activePgpShort = CUSTODIAL_IDENTITY.pgpShort;
  idState.activePgpPublicKey = CUSTODIAL_IDENTITY.pgpPublicKey;
  idState.activeNanoAddress = CUSTODIAL_IDENTITY.nanoAddress;

  syncIdentityUI();
  addLedgerEntry("ACCESO ACTIVADO: IDENTIDAD SENCILLA (CUSTODIA)", "PGP OK", "in");
}

function generateSovereignIdentity() {
  const aliasInput = $("customAliasInput").value.trim() || "operador_soberano";
  const passphrase = $("customPassphraseInput").value.trim();

  if (passphrase.length < 8) {
    alert("Por seguridad, ingresa una frase de paso PGP de al menos 8 caracteres antes de generar tus llaves.");
    $("customPassphraseInput").focus();
    return;
  }

  const rawFp = randomHex(16);
  const formattedFp = `${rawFp.slice(0, 4)} ${rawFp.slice(4, 8)} ${rawFp.slice(8, 12)} ${rawFp.slice(12, 16)}`;
  const shortFp = `0x${rawFp.slice(0, 4)}`;
  const pubKey = `pgp_ed25519_${randomHex(40)}`;
  const nanoAddr = randomNanoAddress();
  const nanoSeed = randomSeedPhrase();

  state.identity.sovereignGenerated = true;
  state.identity.sovereignLinked = false;
  state.identity.sovereign = {
    alias: `${aliasInput.toUpperCase()}@35MM.LOCAL`,
    pgpFingerprint: formattedFp,
    pgpShort: shortFp,
    pgpPublicKey: pubKey,
    nanoAddress: nanoAddr,
    nanoSeed
  };

  $("advPgpPubKey").textContent = pubKey;
  $("advNanoAddr").textContent = nanoAddr;
  $("advNanoSeed").textContent = nanoSeed;
  $("generatedVaultBox").hidden = false;

  $("bindTargetSummary").textContent = `PGP:${shortFp} // ${shortenNano(nanoAddr)}`;
  $("bindingStatusCode").textContent = "LISTO PARA VINCULAR";
  $("bindIdentitiesBtn").disabled = false;
  $("signatureProofBox").hidden = true;
}

function bindCentralizedToDecentralized() {
  const idState = state.identity;
  if (!idState.sovereignGenerated) return;

  const sov = idState.sovereign;
  const sigHash = randomHex(64);
  const timestamp = new Date().toISOString();

  const certificate = [
    "-----BEGIN PGP SIGNED MESSAGE-----",
    "Hash: SHA256",
    `ACTION: NANFLIX_IDENTITY_MIGRATION`,
    `FROM_CUSTODIAL_PGP: ${CUSTODIAL_IDENTITY.pgpFingerprint}`,
    `FROM_CUSTODIAL_XNO: ${CUSTODIAL_IDENTITY.nanoAddress}`,
    `TO_SOVEREIGN_PGP: ${sov.pgpFingerprint}`,
    `TO_SOVEREIGN_XNO: ${sov.nanoAddress}`,
    `TIMESTAMP: ${timestamp}`,
    "-----BEGIN PGP SIGNATURE-----",
    `iQEzBAEBCAAdFiEE${sigHash.slice(0, 48)}`,
    `=${sigHash.slice(48, 56)}`,
    "-----END PGP SIGNATURE-----"
  ].join("\n");

  idState.mode = "advanced";
  idState.sovereignLinked = true;
  idState.activeAlias = sov.alias;
  idState.activePgpFingerprint = sov.pgpFingerprint;
  idState.activePgpShort = sov.pgpShort;
  idState.activePgpPublicKey = sov.pgpPublicKey;
  idState.activeNanoAddress = sov.nanoAddress;

  $("pgpBindingCertificate").textContent = certificate;
  $("signatureProofBox").hidden = false;
  $("bindingStatusCode").textContent = "VINCULADO Y MIGRADO ★";

  syncIdentityUI();
  addLedgerEntry(`MIGRACIÓN SOBERANA (${sov.pgpShort} → ${shortenNano(sov.nanoAddress)})`, formatXno(state.balance), "in");
}

function verifyPgpChallengeLogin() {
  const challenge = `CHALLENGE-${randomHex(8)}`;
  const nowStr = new Date().toLocaleTimeString("es-ES", { hour12: false });
  $("lastLoginSignature").textContent = `FIRMA OK [${nowStr}] // ${state.identity.activePgpShort} (${challenge})`;
  addLedgerEntry(`ACCESO VERIFICADO CON FIRMA PGP (${state.identity.activePgpShort})`, "AUTH OK", "in");
}

function syncIdentityUI() {
  const idState = state.identity;
  const isAdvanced = idState.mode === "advanced";

  $("topbarIdentityMode").textContent = isAdvanced ? "[AVANZADO]" : "[SENCILLO]";
  $("topbarPgpShort").textContent = `PGP:${idState.activePgpShort}`;
  $("sidebarProfileBadge").textContent = isAdvanced ? "SOBERANO" : "CUSTODIA";

  $("profileAuthStatusBadge").textContent = isAdvanced
    ? "SESIÓN ACTIVA: MODO AVANZADO (AUTO-CUSTODIA DESCENTRALIZADA)"
    : "SESIÓN ACTIVA: MODO SENCILLO (CUSTODIA INICIAL)";

  $("profileDisplayAlias").textContent = idState.activeAlias;
  $("profileActiveModeTitle").textContent = isAdvanced
    ? "MODO AVANZADO (DESCENTRALIZADO)"
    : "MODO SENCILLO (PROVEÍDO)";
  $("profileActiveFingerprint").textContent = `PGP: ${idState.activePgpFingerprint}`;
  $("profileLinkStatusTag").textContent = idState.sovereignLinked
    ? "ESTADO: VINCULADO DESDE CUSTODIA INICIAL ★"
    : "ESTADO: PROVEÍDO POR EL TEATRO";

  const shortNano = shortenNano(idState.activeNanoAddress);
  $("modalWalletAddressLabel").textContent = `DIRECCIÓN: ${shortNano} // SIN COMISIONES`;
  $("userNanoAddress").textContent = idState.activeNanoAddress;
}

/* ========================================================================
   11. EVENTOS DE INTERFAZ Y NAVEGACIÓN D-PAD (ANDROID TV / TECLADO)
   ======================================================================== */
function bindEvents() {
  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.querySelectorAll(".mobile-nav-btn[data-mobile-view]").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.mobileView));
  });

  document.querySelectorAll("[data-genre]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.currentGenre = btn.dataset.genre;
      renderCatalog();
    });
  });

  document.addEventListener("click", e => {
    const screenTrigger = e.target.closest("[data-screen-id]");
    if (screenTrigger) {
      openScreening(Number(screenTrigger.dataset.screenId));
      return;
    }

    if (e.target.closest("[data-open-taquilla]")) {
      openTaquilla();
      return;
    }

    const fundsTrigger = e.target.closest("[data-add-funds]");
    if (fundsTrigger) {
      addFunds(Number(fundsTrigger.dataset.addFunds));
      return;
    }

    const reelTrigger = e.target.closest("[data-reel-delta]");
    if (reelTrigger) {
      changeBoothReels(Number(reelTrigger.dataset.reelDelta));
      return;
    }

    const copyTrigger = e.target.closest("[data-copy-target]");
    if (copyTrigger) {
      const targetEl = $(copyTrigger.dataset.copyTarget);
      if (targetEl) {
        copyToClipboard(targetEl.textContent.trim());
        const originalText = copyTrigger.textContent;
        copyTrigger.textContent = "✔ COPIADO";
        setTimeout(() => { copyTrigger.textContent = originalText; }, 1400);
      }
    }
  });

  $("searchInput")?.addEventListener("input", e => {
    state.searchQuery = e.target.value;
    if (["cabina", "teatro", "gamificacion", "perfil"].includes(state.currentView)) {
      switchView("cartelera");
    } else {
      renderCatalog();
    }
  });

  $("mobileSearchToggle")?.addEventListener("click", () => {
    const searchBox = $("topbarSearch");
    searchBox.classList.toggle("mobile-open");
    if (searchBox.classList.contains("mobile-open")) {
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
      document.documentElement.setAttribute("data-platform", btn.dataset.setPlatform);
      renderGamification();
    });
  });

  // Eventos de Taquilla, Sala y Cabina
  $("closePlayerBtn")?.addEventListener("click", closeScreening);
  $("openTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("heroTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("mobileTaquillaBtn")?.addEventListener("click", openTaquilla);
  $("closeTaquillaBtn")?.addEventListener("click", closeTaquilla);
  $("sidebarToggleBoothBtn")?.addEventListener("click", () => toggleBooth());
  $("mainToggleBoothBtn")?.addEventListener("click", () => toggleBooth());

  // Eventos de Gamificación
  $("magnetFilmSelect")?.addEventListener("change", updateMagnetPreview);
  $("copyFaucetNanoBtn")?.addEventListener("click", () => {
    copyToClipboard(state.identity.activeNanoAddress);
    alert("Dirección Nano activa copiada al portapapeles.");
  });
  $("faucetExternalLink")?.addEventListener("click", () => {
    state.gamification.faucetVisited = true;
    $("faucetStatusTag").textContent = "GRIFO ABIERTO";
  });
  $("claimFaucetBtn")?.addEventListener("click", claimFaucetReward);
  $("shareMagnetBtn")?.addEventListener("click", shareMagnetLink);

  // Eventos de Perfil PGP & Nano
  $("topbarProfileBtn")?.addEventListener("click", () => switchView("perfil"));
  $("selectSimpleModeBtn")?.addEventListener("click", () => setProfileTab("simple"));
  $("selectAdvancedModeBtn")?.addEventListener("click", () => setProfileTab("advanced"));
  $("jumpToAdvancedBtn")?.addEventListener("click", () => setProfileTab("advanced"));
  $("activateSimpleModeBtn")?.addEventListener("click", activateSimpleIdentity);
  $("generateSovereignKeysBtn")?.addEventListener("click", generateSovereignIdentity);
  $("bindIdentitiesBtn")?.addEventListener("click", bindCentralizedToDecentralized);
  $("verifyPgpLoginBtn")?.addEventListener("click", verifyPgpChallengeLogin);

  window.addEventListener("resize", () => {
    if (state.currentView === "gamificacion") renderGamification();
  });

  // Navegación D-Pad (Android TV / Teclado)
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      closeScreening();
      closeTaquilla();
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA";

    if (!isTyping && (e.key === "t" || e.key === "T")) {
      openTaquilla();
      return;
    }

    if (!isTyping && (e.key === "p" || e.key === "P")) {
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
      focusables[(idx + delta + focusables.length) % focusables.length]?.focus();
    }
  });
}

/* ========================================================================
   12. INICIALIZACIÓN DE LA APLICACIÓN
   ======================================================================== */
function initApp() {
  initSmpteClock();
  initBoothTicker();
  initMagnetSelector();
  bindEvents();
  syncIdentityUI();
  updateBalancesUI();
  renderCatalog();
  renderLedger();
  renderGamification();
}

initApp();