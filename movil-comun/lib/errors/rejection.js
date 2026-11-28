// =============================================================
// GlobitiFib · lib/errors/rejection.js  (23 nov 2026)
// Función PURA: ¿un error de una RPC que la app no tiene traducido es un RECHAZO
// DEFINITIVO de la base de datos?
//  - Trae un código SQLSTATE de PostgreSQL (5 caracteres; p. ej. P0001 = raise
//    exception de una regla del banco): la función corrió y la transacción se deshizo
//    completa → no se movió dinero → es definitivo (no queda "en duda").
//  - P0001 trae el texto de la regla (en español): se muestra como detalle.
//  - Los códigos de PostgREST (PGRST…) y los errores sin código (502/504, corte de
//    red) NO son rechazos de la base: siguen en duda.
// Caso real: una app vieja llamó a "transferir" sin el routing number; el servidor la
// rechazó con un mensaje que esa versión no conocía y la app dijo "no sabemos si se hizo".
// =============================================================

/**
 * @param {unknown} code    código del error (error.code de supabase-js)
 * @param {string}  message texto del error
 * @returns {{ key: string, params: Record<string, string> } | null}
 */
export function serverRejection(code, message) {
  const c = String(code ?? '');
  if (!/^[0-9A-Z]{5}$/.test(c) || c.startsWith('PGRST')) return null;
  const detail = c === 'P0001' ? String(message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return detail
    ? { key: 'errors.serverRejectedDetail', params: { detail } }
    : { key: 'errors.serverRejected', params: {} };
}
