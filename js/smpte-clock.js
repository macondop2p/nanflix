import { $, pad2 } from "./utils.js";

export function initSmpteClock() {
  let frame = 0;
  const clockEl = $("smpteClock");
  if (!clockEl) {
    console.warn("[NANFLIX SMPTE] Elemento #smpteClock no encontrado en el DOM.");
    return;
  }

  console.info("[NANFLIX SMPTE] Código de tiempo sincronizado a 24 FPS (intervalo 42ms).");

  setInterval(() => {
    frame = (frame + 1) % 24;
    const now = new Date();
    const timecode = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}:${pad2(frame)}`;
    clockEl.textContent = timecode;

    // Latido discreto cada minuto exacto para evitar saturar el búfer de consola (MAX_LOGS: 200)
    if (frame === 0 && now.getSeconds() === 0) {
      console.debug(`[NANFLIX SMPTE] Pulso de cabina activo: ${timecode}`);
    }
  }, 42);
}