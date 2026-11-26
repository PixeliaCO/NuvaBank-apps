// =============================================================
// Global Bank · lib/api/loginLookup.js  (V2.5.0 · migración 25, A4)
// Funciones PURAS (JavaScript estándar, sin React Native) para el primer paso
// del inicio de sesión con usuario. Las usa lib/api/index.ts (signIn) y las
// prueba tests/check-money-rpc.mjs contra la login_lookup REAL de schema.sql.
//
// login_lookup(p_username, p_password) devuelve un jsonb:
//   { status: 'ok', email }                 → la app sigue con signInWithPassword
//   { status: 'invalid' }                   → usuario inexistente o contraseña mala
//                                             (indistinguibles: mensaje genérico)
//   { status: 'locked', retry_after_seconds } → 5 fallos en 15 min para ESE texto
//                                             de usuario, exista o no (no revela nada)
//   { status: 'inactive' }                  → SOLO con la contraseña correcta
// Si el servidor todavía no tiene la 25, signIn usa login_email_for_username
// (respaldo; isMissingFunction decide cuándo).
// =============================================================

/**
 * @typedef {{ status: 'ok', email: string, flipped?: boolean }
 *   | { status: 'invalid', attemptsLeft?: number }
 *   | { status: 'locked', retryAfterSeconds: number | null }
 *   | { status: 'inactive', email?: string, flipped?: boolean }} LoginLookup
 * 54: con 'ok' o 'inactive' puede venir flipped: true = la contraseña entró con la
 * primera letra cambiada (mayúscula ↔ minúscula); se inicia sesión con esa variante.
 */

/**
 * Lee la respuesta de login_lookup. Cualquier forma desconocida se trata como
 * 'invalid' (mensaje genérico): nunca se deja entrar ni se revela nada.
 * @param {unknown} data
 * @returns {LoginLookup}
 */
export function parseLoginLookup(data) {
  const d = data && typeof data === 'object' && !Array.isArray(data)
    ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d) return { status: 'invalid' };
  if (d.status === 'ok') {
    return typeof d.email === 'string' && d.email.includes('@')
      ? { status: 'ok', email: d.email, ...(d.flipped === true ? { flipped: true } : {}) } : { status: 'invalid' };
  }
  if (d.status === 'locked') {
    const s = Number(d.retry_after_seconds);
    return { status: 'locked', retryAfterSeconds: Number.isFinite(s) && s > 0 ? s : null };
  }
  // 52: con la contraseña correcta trae el correo para entrar en "modo bloqueado"
  if (d.status === 'inactive') {
    return typeof d.email === 'string' && d.email.includes('@')
      ? { status: 'inactive', email: d.email, ...(d.flipped === true ? { flipped: true } : {}) } : { status: 'inactive' };
  }
  // 55: en el 3.º y 4.º fallo seguidos el servidor dice cuántos intentos quedan (igual exista o no el usuario)
  const left = Number(d.attempts_left);
  return Number.isInteger(left) && left > 0 && left < 5 ? { status: 'invalid', attemptsLeft: left } : { status: 'invalid' };
}

/**
 * Clave de traducción (y parámetros) del resultado que NO deja entrar.
 * 'locked': los minutos se redondean hacia arriba (61 s → 2 minutos).
 * @param {LoginLookup} r
 * @returns {{ key: string, params: Record<string, string> } | null} null si es 'ok'
 */
export function loginLookupError(r) {
  if (r.status === 'ok') return null;
  if (r.status === 'inactive') return { key: 'errors.userInactive', params: {} };
  if (r.status === 'locked') {
    if (r.retryAfterSeconds === null) return { key: 'errors.rateLimit', params: {} };
    const minutes = Math.max(1, Math.ceil(r.retryAfterSeconds / 60));
    const seconds = String(Math.ceil(r.retryAfterSeconds));
    return minutes === 1
      ? { key: 'errors.loginLockedOne', params: { seconds } }
      : { key: 'errors.loginLocked', params: { minutes: String(minutes), seconds } };
  }
  // 55: "Te quedan X intentos antes de que tu cuenta se bloquee temporalmente."
  if (r.status === 'invalid' && r.attemptsLeft) {
    return r.attemptsLeft === 1
      ? { key: 'errors.loginAttemptsLeftOne', params: {} }
      : { key: 'errors.loginAttemptsLeft', params: { count: String(r.attemptsLeft) } };
  }
  return { key: 'errors.invalidCredentials', params: {} };
}

/**
 * ¿El error dice que la función no existe en el servidor (todavía sin la 25)?
 * PostgREST: PGRST202 ("Could not find the function … in the schema cache");
 * PostgreSQL: 42883 (undefined_function).
 * @param {unknown} err
 */
export function isMissingFunction(err) {
  const e = err && typeof err === 'object' ? /** @type {Record<string, unknown>} */ (err) : {};
  const code = String(e.code ?? '');
  return code === 'PGRST202' || code === '42883';
}

/**
 * 54: la contraseña con la PRIMERA letra cambiada (mayúscula ↔ minúscula), igual que
 * _flip_first_letter del servidor. null si no empieza por letra.
 * @param {string} password
 * @returns {string | null}
 */
export function flipFirstLetter(password) {
  const first = String(password ?? '').charAt(0);
  if (!first || first.toLowerCase() === first.toUpperCase()) return null;
  const other = first === first.toUpperCase() ? first.toLowerCase() : first.toUpperCase();
  return other + password.slice(1);
}
