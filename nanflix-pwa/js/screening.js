import { CATALOG } from "./constants.js";
import { state } from "./state.js";
import { $, pad2, formatXno } from "./utils.js";
import { updateBalancesUI, addLedgerEntry, openTaquilla } from "./taquilla.js";

export function openScreening(filmId) {
  const film = CATALOG.find(f => f.id === filmId) || CATALOG[0];
  state.activeFilm = film;
  state.sessionSpent = 0;
  state.elapsedSeconds = 0;

  console.info(
    `[NANFLIX SCREENING] Iniciando función: "${film.title}" (${film.frame}) | Tarifa: ${film.ratePerMin.toFixed(3)} Ӿ/min.`
  );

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
      console.warn(
        `[NANFLIX SCREENING] Saldo agotado (${formatXno(state.balance)}). Deteniendo proyección y abriendo Taquilla...`
      );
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

    if (state.elapsedSeconds % 30 === 0) {
      console.debug(
        `[NANFLIX SCREENING] Telemetría (${mins}:${secs}): gastado ${formatXno(state.sessionSpent)} | saldo restante ${formatXno(state.balance)}.`
      );
    }

    const litCount = Math.min(24, 4 + (state.elapsedSeconds % 21));
    document.querySelectorAll(".reel-frame").forEach((frameEl, idx) => {
      frameEl.classList.toggle("exposed", idx < litCount);
    });
  }, 1000);
}

export function closeScreening() {
  if (state.screeningInterval) {
    clearInterval(state.screeningInterval);
    state.screeningInterval = null;
  }
  if (state.projectorRafId) {
    cancelAnimationFrame(state.projectorRafId);
    state.projectorRafId = null;
  }
  if (state.activeFilm && state.sessionSpent > 0) {
    console.info(
      `[NANFLIX SCREENING] Función finalizada: "${state.activeFilm.title}" | Duración: ${state.elapsedSeconds}s | Total: -${formatXno(state.sessionSpent)}.`
    );
    addLedgerEntry(`FUNCIÓN: ${state.activeFilm.title}`, `-${formatXno(state.sessionSpent)}`, "out");
    state.sessionSpent = 0;
  } else if (state.activeFilm) {
    console.debug(`[NANFLIX SCREENING] Sala cerrada sin consumo registrado ("${state.activeFilm.title}").`);
  }

  const modal = $("screeningModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
}

function startProjectorCanvas() {
  const canvas = $("projectorCanvas");
  if (!canvas) {
    console.warn("[NANFLIX SCREENING] Elemento #projectorCanvas no encontrado en el DOM.");
    return;
  }

  const ctx = canvas.getContext("2d");
  let tick = 0;
  console.debug(`[NANFLIX SCREENING] Motor de proyección 35mm iniciado (${canvas.width}x${canvas.height}).`);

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

export function bindScreeningEvents() {
  $("closePlayerBtn")?.addEventListener("click", closeScreening);

  document.addEventListener("click", e => {
    const screenTrigger = e.target.closest("[data-screen-id]");
    if (screenTrigger) {
      openScreening(Number(screenTrigger.dataset.screenId));
    }
  });

  console.debug("[NANFLIX SCREENING] Controladores de sala de proyección enlazados.");
}