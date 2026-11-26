// =============================================================
// Global Bank · lib/session/inactivityCore.js
// Reglas PURAS (sin React Native) del cierre por inactividad. Las usan
// lib/session/inactivity.ts y la prueba tests/check-deeplink-inactivity.mjs.
//
// Revisión de seguridad del Paso 5 (M2): la marca de la última actividad se
// guarda en AsyncStorage (no cifrada) y el reloj del sistema se puede
// cambiar. Para que nada de eso alargue la sesión:
//  - Marca ausente, que no es un número o "del futuro" (más de 60 s
//    adelante) con una sesión guardada → se trata como VENCIDA.
//  - Si el reloj del sistema quedó más de 60 s ANTES de la última
//    actividad (lo atrasaron) → vencida.
//  - Con la app abierta se mide además el tiempo con un reloj monotónico
//    (performance.now), que no cambia aunque se mueva la hora del sistema.
//  - N5: como el monotónico no avanza con el celular en reposo profundo, hay
//    una tercera referencia que no se puede manipular desde el celular: la
//    HORA DEL SERVIDOR (cabecera Date de Supabase). La última actividad se
//    guarda también en "hora de servidor estimada" (hora local + diferencia
//    servidor-celular medida en la última sincronización). Sin red se aplican
//    solo las otras reglas (riesgo residual).
// =============================================================

/** 15 minutos sin actividad cierran la sesión (CLAUDE.md, V1). */
export const INACTIVITY_MS = 15 * 60 * 1000;
/** Tolerancia por pequeñas diferencias del reloj. */
export const CLOCK_SKEW_MS = 60 * 1000;

/**
 * Interpreta la marca guardada de la última actividad.
 * @param {string | null | undefined} raw valor guardado
 * @param {number} now hora actual (ms)
 * @param {boolean} hasSession ¿hay una sesión guardada?
 * @returns {number} hora de la última actividad; 0 = vencida
 */
export function parseSavedActivity(raw, now, hasSession) {
  const valid = typeof raw === 'string' && /^[0-9]{1,16}$/.test(raw);
  const n = valid ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > now + CLOCK_SKEW_MS) {
    // Sin una marca confiable: con sesión guardada se exige iniciar sesión de nuevo
    return hasSession ? 0 : now;
  }
  return n;
}

/**
 * Lee la cabecera HTTP Date (RFC 7231, p. ej. "Tue, 10 Nov 2026 21:05:09 GMT").
 * Se interpreta a mano (no depende de Date.parse del motor).
 * @param {string | null | undefined} value
 * @returns {number | null} milisegundos UTC, o null si no es válida
 */
export function parseHttpDate(value) {
  const m = /^[A-Za-z]{3}, ([0-9]{2}) ([A-Za-z]{3}) ([0-9]{4}) ([0-9]{2}):([0-9]{2}):([0-9]{2}) GMT$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[2]);
  const [d, y, h, mi, se] = [m[1], m[3], m[4], m[5], m[6]].map(Number);
  if (month < 0 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 60) return null;
  const ms = Date.UTC(y, month, d, h, mi, se);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Diferencia estimada entre la hora del servidor y la del celular (ms).
 * Se toma la mitad del tiempo de ida y vuelta como retraso de la respuesta.
 * @param {{ serverDateMs: number | null, sentAt: number, receivedAt: number }} p
 * @returns {number | null} servidor - celular, o null si no se pudo medir
 */
export function estimateServerOffset({ serverDateMs, sentAt, receivedAt }) {
  if (typeof serverDateMs !== 'number' || !Number.isFinite(serverDateMs)) return null;
  if (!Number.isFinite(sentAt) || !Number.isFinite(receivedAt) || receivedAt < sentAt) return null;
  return serverDateMs + (receivedAt - sentAt) / 2 - receivedAt;
}

/**
 * Interpreta la marca guardada en hora de servidor (null si falta o no es válida:
 * entonces deciden las demás reglas).
 * @param {string | null | undefined} raw
 * @returns {number | null}
 */
export function parseSavedServerActivity(raw) {
  if (typeof raw !== 'string' || !/^[0-9]{1,16}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * ¿Venció la sesión por inactividad?
 * @param {{ now: number, lastWall: number, monoNow?: number | null, lastMono?: number | null,
 *   serverNow?: number | null, lastServer?: number | null, limit?: number }} p
 *   now / lastWall: reloj del sistema (ms) ahora y en la última actividad;
 *   monoNow / lastMono: reloj monotónico (ms) ahora y en la última actividad (si se conocen);
 *   serverNow / lastServer: hora de servidor estimada ahora y en la última actividad
 *   (null si no hubo red: se aplican solo las demás reglas).
 */
export function isExpiredAt({
  now, lastWall, monoNow = null, lastMono = null, serverNow = null, lastServer = null, limit = INACTIVITY_MS,
}) {
  if (!Number.isFinite(lastWall) || lastWall <= 0) return true;    // marca vencida o inválida
  if (now < lastWall - CLOCK_SKEW_MS) return true;                  // reloj atrasado
  if (now - lastWall > limit) return true;                          // 15 min por el reloj del sistema
  if (typeof monoNow === 'number' && typeof lastMono === 'number'
      && monoNow - lastMono > limit) return true;                   // 15 min por el reloj monotónico
  if (typeof serverNow === 'number' && typeof lastServer === 'number') {
    if (serverNow < lastServer - CLOCK_SKEW_MS) return true;        // marca "del futuro" en hora de servidor
    if (serverNow - lastServer > limit) return true;                // 15 min según el servidor
  }
  return false;
}
