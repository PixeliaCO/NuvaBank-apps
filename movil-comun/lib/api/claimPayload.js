// =============================================================
// Global Bank · lib/api/claimPayload.js  (reclamos, V2.7.0 · 27_reclamos.sql)
// Funciones PURAS (sin React Native ni red): argumentos de crear_reclamo y
// lectura del objeto reclamo (_claim_json) sin confiar en su forma. Las prueba
// tests/check-claims-rpc.mjs contra el esquema real.
// Un reclamo NO mueve dinero: lo decide y responde el banco desde el panel.
// =============================================================

import { cleanName } from '../../../shared/validation.js';
import { toCents } from '../accounts/core.js';

export const CLAIM_STATUSES = ['radicado', 'en_tramite', 'resuelto_a_favor', 'resuelto_en_contra', 'cancelado'];
/** Estados en los que el reclamo sigue abierto (el banco aún no responde). */
export const CLAIM_OPEN_STATUSES = ['radicado', 'en_tramite'];
/** Radicado: "RC-20261112-000123". */
export const CLAIM_RADICADO_RX = /^RC-\d{8}-\d{6}$/;

const str = (v) => (typeof v === 'string' && v ? v : null);

/**
 * Argumentos de crear_reclamo(p_receipt_code, p_category, p_description, p_request_id).
 * La descripción va limpia en una línea (igual que _clean_name del servidor).
 */
export function claimArgs(q) {
  return {
    p_receipt_code: String(q.receiptCode ?? '').trim().toUpperCase(),
    p_category: String(q.category ?? '').trim().toUpperCase(),
    p_description: cleanName(q.description ?? ''),
    p_request_id: q.requestId,
  };
}

/** Huella de un reclamo: mismo comprobante, tipo y texto → mismo p_request_id al reintentar. */
export function claimKey(q) {
  return JSON.stringify(['claim', String(q.receiptCode ?? '').toUpperCase(), String(q.category ?? '').toUpperCase(),
    cleanName(q.description ?? '')]);
}

/** Objeto reclamo (crear, cancelar, mis_reclamos, detalle_reclamo), o null. */
export function parseClaim(v) {
  const d = v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d || !str(d.id) || !str(d.radicado)) return null;
  const days = typeof d.business_days_left === 'number' && Number.isInteger(d.business_days_left) ? d.business_days_left : null;
  return {
    id: String(d.id),
    radicado: String(d.radicado),
    status: typeof d.status === 'string' && CLAIM_STATUSES.includes(d.status) ? d.status : 'radicado',
    category: str(d.category) ?? 'OTRO',
    description: str(d.description) ?? '',
    response: str(d.response),
    createdAt: str(d.created_at) ?? '',
    takenAt: str(d.taken_at),
    respondedAt: str(d.responded_at),
    cancelledAt: str(d.cancelled_at),
    dueDate: str(d.due_date),
    businessDaysLeft: days,
    overdue: d.overdue === true,
    receiptCode: str(d.receipt_code),
    kind: str(d.kind),
    amountCents: d.amount == null ? null : toCents(d.amount),
    // V2.9.0 (29): moneda del movimiento reclamado (COP si el servidor no la manda)
    currency: d.currency === 'USD' ? 'USD' : 'COP',
    transactionAt: str(d.transaction_at),
    correctionReceipt: str(d.correction_receipt),
    // 52: PQR (tipo que clasificó el banco), tema y cuenta (enmascarada)
    pqrType: str(d.pqr_type) ?? 'RECLAMO',
    topic: str(d.topic) ?? 'TRANSACCION',
    accountNumber: str(d.account_number),
    duplicate: d.duplicate === true,
  };
}

/** El "claim" que trae get_receipt: { id, radicado, status } o null. */
export function parseReceiptClaim(v) {
  const d = v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d || !str(d.id) || !str(d.radicado)) return null;
  return {
    id: String(d.id),
    radicado: String(d.radicado),
    status: typeof d.status === 'string' && CLAIM_STATUSES.includes(d.status) ? d.status : 'radicado',
  };
}

/** ¿Sigue abierto (radicado o en trámite)? */
export function isClaimOpen(status) {
  return CLAIM_OPEN_STATUSES.includes(status);
}
