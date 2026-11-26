// =============================================================
// Global Bank · lib/api/profilePayload.js  (V2.13.0 · 33 y V2.15.0 · 35)
// Funciones PURAS del perfil y las cuentas que usa el paso 8.4:
//  - "Mis datos" (actualizar_mis_datos / actualizar_datos_empresa, 35): el
//    cliente cambia su contacto y perfil financiero y el contacto de su
//    empresa. Solo se envían las claves que CAMBIARON (el servidor rechaza las
//    que no se editan desde la app: nombre, documento, país, razón social…).
//  - Cerrar una cuenta (cerrar_cuenta, 33).
// Las reglas las aplica el servidor; aquí solo se arman los argumentos y se
// leen las respuestas sin confiar en la forma.
// =============================================================

/** Campos propios que se editan desde la app (actualizar_mis_datos). */
export const MY_FIELDS = ['address', 'city', 'region', 'postal_code', 'phone', 'occupation', 'employment_status', 'source_of_funds'];
/** Campos de la empresa que se editan desde la app (actualizar_datos_empresa). */
export const BUSINESS_FIELDS = ['dba', 'industry', 'description', 'business_phone', 'business_email', 'business_address',
  'business_city', 'business_region', 'business_postal_code', 'website'];

const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

/**
 * Datos editables de una fila (profiles o business_details) como textos.
 * @param {Record<string, unknown> | null | undefined} row
 * @param {readonly string[]} fields
 * @returns {Record<string, string>}
 */
export function editableFrom(row, fields) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const f of fields) out[f] = text(row?.[f]);
  return out;
}

/**
 * Solo lo que cambió (sin espacios en los extremos), para enviarlo como p.
 * Vacío → {} (no hay nada que enviar).
 * @param {Record<string, string>} before
 * @param {Record<string, string>} after
 * @param {readonly string[]} fields
 * @returns {Record<string, string>}
 */
export function changedFields(before, after, fields) {
  /** @type {Record<string, string>} */
  const p = {};
  for (const f of fields) {
    const a = text(after?.[f]).trim();
    if (a !== text(before?.[f]).trim()) p[f] = a;
  }
  return p;
}

/**
 * Respuesta de actualizar_mis_datos / actualizar_datos_empresa: { changed, duplicate }.
 * @param {unknown} v
 */
export function parseUpdateResult(v) {
  const d = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d) return null;
  return {
    changed: Array.isArray(d.changed) ? d.changed.filter((x) => typeof x === 'string') : [],
    duplicate: d.duplicate === true,
  };
}

/**
 * Argumentos de cerrar_cuenta(p_account, p_to_account, p_reason). Sin saldo no
 * hace falta la cuenta que lo recibe; el motivo es opcional (de 5 a 300).
 * @param {{ accountId: string, toAccountId?: string | null, reason?: string | null }} q
 */
export function closeAccountArgs(q) {
  const reason = text(q.reason).trim();
  return {
    p_account: String(q.accountId),
    p_to_account: q.toAccountId ? String(q.toAccountId) : null,
    p_reason: reason || null,
  };
}

/**
 * Respuesta de cerrar_cuenta: la cuenta queda 'cerrada'; si tenía saldo, pasó a
 * to_number con el comprobante receipt_code.
 * @param {unknown} v
 */
export function parseCloseResult(v) {
  const d = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d || d.status !== 'cerrada') return null;
  return {
    accountId: typeof d.account_id === 'string' ? d.account_id : '',
    receiptCode: typeof d.receipt_code === 'string' && d.receipt_code ? d.receipt_code : null,
    toNumber: typeof d.to_number === 'string' ? d.to_number : null,
    duplicate: d.duplicate === true,
  };
}
