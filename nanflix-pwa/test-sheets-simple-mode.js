/* ============================================================================
   NANFLIX // 35MM — SUITE DE VERIFICACIÓN: GOOGLE SHEETS + MODO SENCILLO
   ============================================================================ */

import { GAS_WEBAPP_URL, gasGet, apiProvisionSimple, apiGetProfile } from "./js/sheets-api.js";

const STORAGE_KEY = "nanflix_35mm_session_v1";

export async function runSheetsSimpleModeDiagnostics() {
  console.group("🎞️ NANFLIX // DIAGNÓSTICO DE CONEXIÓN SHEETS & MODO SENCILLO");

  // 1. Verificar que la URL /exec esté configurada
  if (!GAS_WEBAPP_URL || !GAS_WEBAPP_URL.startsWith("https://script.google.com/")) {
    console.error("❌ PASO 1 FALLIDO: Configura GAS_WEBAPP_URL en nanflix-pwa/js/sheets-api.js con tu URL /exec.");
    console.groupEnd();
    return;
  }
  console.log("✅ PASO 1 OK: URL de Apps Script configurada:", GAS_WEBAPP_URL);

  // 2. Verificar disponibilidad del endpoint GET (health)
  const health = await gasGet("health");
  if (!health?.ok) {
    console.error("❌ PASO 2 FALLIDO: No hubo respuesta válida de ?action=health.", health);
    console.warn("👉 Revisa que la implementación web tenga acceso configurado como 'Cualquier usuario'.");
    console.groupEnd();
    return;
  }
  console.log("✅ PASO 2 OK: Backend Apps Script activo:", health);

  // 3. Probar alta en Modo Sencillo (reclamo de pool Nano + PGP)
  const testAlias = `TEST_CABINA_${Math.floor(100 + Math.random() * 899)}`;
  console.log(`⏳ PASO 3: Solicitando credencial en Modo Sencillo para '${testAlias}'...`);
  const provision = await apiProvisionSimple(testAlias);

  if (!provision?.ok || !provision.identity?.nanoAddress?.startsWith("nano_")) {
    console.error("❌ PASO 3 FALLIDO: Error al aprovisionar identidad sencilla.", provision);
    console.warn("👉 Verifica que existan filas con estado 'DISPONIBLE' en 'pool-direcciones' y 'pgp' (o 'pool_pgp').");
    console.groupEnd();
    return;
  }

  console.log("✅ PASO 3 OK: Credencial asignada desde Google Sheets:", {
    userId: provision.identity.userId,
    alias: provision.identity.alias,
    nanoAddress: provision.identity.nanoAddress,
    pgpShort: provision.identity.pgpShort,
    balanceXNO: provision.balance
  });

  // 4. Verificar lectura posterior con getProfile (simula recarga de PWA)
  const profileCheck = await apiGetProfile({ userId: provision.identity.userId });
  if (!profileCheck?.ok || profileCheck.identity?.userId !== provision.identity.userId) {
    console.error("❌ PASO 4 FALLIDO: No se pudo recuperar el perfil creado desde Sheets.", profileCheck);
    console.groupEnd();
    return;
  }
  console.log("✅ PASO 4 OK: Perfil recuperado correctamente tras consultar Google Sheets.");

  // 5. Verificar escritura y lectura en localStorage
  try {
    const mockSession = {
      identity: { ...provision.identity, provisionedInSheets: true },
      balance: provision.balance,
      gamification: provision.gamification,
      ledger: provision.ledger
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mockSession));
    const restored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");

    if (restored?.identity?.userId === provision.identity.userId) {
      console.log("✅ PASO 5 OK: Persistencia en localStorage verificada bajo clave:", STORAGE_KEY);
    } else {
      throw new Error("Los datos restaurados no coinciden.");
    }
  } catch (err) {
    console.error("❌ PASO 5 FALLIDO: Error leyendo/escribiendo en localStorage:", err);
  }

  console.log("🎉 TODAS LAS PRUEBAS SUPERADAS. Revisa las pestañas 'Usuarios', 'Nanflix_Progreso' y 'Nanflix_Ledger' en tu Google Sheet.");
  console.groupEnd();
}

// Ejecutar automáticamente si se carga como módulo de prueba
runSheetsSimpleModeDiagnostics();