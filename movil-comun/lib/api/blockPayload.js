// =============================================================
// Global Bank · lib/api/blockPayload.js  (bloqueo, novedades y PQR, migración 52)
// Funciones PURAS (sin React Native ni red) para:
//  - mi_bloqueo(): usuario bloqueado (motivo y fecha), cuentas bloqueadas, solicitudes
//    de desbloqueo y novedades sin leer;
//  - mis_novedades(): avisos del banco (bloqueos, desbloqueos y respuestas a las PQR);
//  - argumentos de crear_solicitud_desbloqueo y crear_pqr.
// Las prueba tests/check-block-rpc.mjs contra el esquema real.
// =============================================================

import { cleanName } from '../../../shared/validation.js';
import { parseClaim } from './claimPayload.js';

const str = (v) => (typeof v === 'string' && v ? v : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

/** Tipos de PQR (los clasifica el servidor). */
export const PQR_TYPES = ['SOLICITUD', 'QUEJA', 'RECLAMO', 'SUGERENCIA', 'TICKET'];
export const NOTICE_KINDS = ['usuario_bloqueado', 'usuario_desbloqueado', 'cuenta_bloqueada', 'cuenta_desbloqueada', 'pqr_radicada', 'pqr_respondida',
  'bloqueo_temporal', 'usuario_restringido', 'usuario_en_revision',
  'verificacion_aprobada', 'verificacion_rechazada'];

/** Respuesta de mi_bloqueo() → estado para la app, o null si no tiene la forma esperada. */
export function parseBlock(v) {
  const d = obj(v);
  if (!d || typeof d.user_blocked !== 'boolean') return null;
  const c = obj(d.contact) ?? {};
  return {
    userBlocked: d.user_blocked,
    userReason: str(d.user_reason),
    userBlockedAt: str(d.user_blocked_at),
    contact: { phone: str(c.phone) ?? '', email: str(c.email) ?? '', country: c.country === 'US' ? 'US' : 'CO' },
    accounts: (Array.isArray(d.accounts) ? d.accounts : []).map((a) => {
      const x = obj(a);
      return x && str(x.id) ? { id: String(x.id), number: str(x.number) ?? '', alias: str(x.alias), reason: str(x.reason), blockedAt: str(x.blocked_at) } : null;
    }).filter(Boolean),
    requests: (Array.isArray(d.requests) ? d.requests : []).map(parseClaim).filter(Boolean),
    unreadNotices: Number.isInteger(d.unread_notices) ? d.unread_notices : 0,
  };
}

/** Una novedad de mis_novedades(), o null. */
export function parseNotice(v) {
  const d = obj(v);
  if (!d || !str(d.id) || !NOTICE_KINDS.includes(d.kind)) return null;
  return {
    id: String(d.id), kind: d.kind, title: str(d.title) ?? '', message: str(d.message) ?? '', reason: str(d.reason),
    accountNumber: str(d.account_number), radicado: str(d.radicado), createdAt: str(d.created_at) ?? '', readAt: str(d.read_at),
  };
}

export function parseNotices(v) {
  return (Array.isArray(v) ? v : []).map(parseNotice).filter(Boolean);
}

/** Argumentos de crear_solicitud_desbloqueo (p_account null = desbloqueo del usuario). */
export function unblockArgs(q) {
  return {
    p_account: q.accountId || null,
    p_phone: String(q.phone ?? '').trim(),
    p_email: String(q.email ?? '').trim().toLowerCase(),
    p_description: cleanName(q.description ?? ''),
    p_request_id: q.requestId,
  };
}

/** Huella de la solicitud: mismos datos → mismo p_request_id al reintentar. */
export function unblockKey(q) {
  return JSON.stringify(['unblock', q.accountId || null, cleanName(q.description ?? '')]);
}

/** Argumentos de crear_pqr (PQR general; el servidor la clasifica). */
export function pqrArgs(q) {
  return { p_description: cleanName(q.description ?? ''), p_request_id: q.requestId };
}

/** Validación previa (la que manda es la del servidor, con los mismos límites). */
export function pqrDescriptionIssue(text) {
  const n = [...cleanName(text ?? '')].length;
  return n < 10 || n > 1000 ? 'errors.pqrDescription' : null;
}

// 55 · Estado de la cuenta (mi_estado_cuenta)
export const ACCOUNT_STATES = ['activa', 'bloqueo_temporal', 'bloqueada', 'restringida', 'en_revision'];
/** @param {unknown} v */
export function parseAccountState(v) {
  const d = obj(v);
  if (!d || !ACCOUNT_STATES.includes(d.state)) return null;
  return {
    state: d.state, canOperate: d.can_operate === true, canView: d.can_view === true, reasonCode: str(d.reason_code),
    reasonEs: str(d.reason_es), reasonEn: str(d.reason_en), since: str(d.since), lockedUntil: str(d.locked_until),
    message: str(d.message), openClaim: d.open_claim === true, fullName: str(d.full_name), docType: str(d.doc_type),
    docLast4: str(d.doc_last4), accountLast4: str(d.account_last4),
  };
}
