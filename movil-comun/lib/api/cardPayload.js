// =============================================================
// Global Bank · lib/api/cardPayload.js  (V2.22.0 · 42, tarjeta de crédito)
// Funciones PURAS (JavaScript estándar, sin React Native ni red) que arman
// los argumentos EXACTOS de las RPC de la tarjeta de crédito Global Bank de
// 42_tarjeta_credito.sql y convierten sus respuestas (sin confiar en la forma)
// en objetos de la app. Los montos llegan en unidades de la moneda (numeric) y
// la app los maneja en CENTAVOS enteros, como el resto del dinero.
//
// Producto SIN número de tarjeta: el identificador es "TC-" + 8 hexadecimales
// (nunca un número tipo PAN, CVV ni fecha de expiración; el servidor no los
// tiene). Los saldos de la tarjeta NO son una cuenta: no suman al saldo total.
//
// Ninguna regla de dinero vive aquí: cupo disponible, utilización, extracto,
// pago mínimo, intereses, mora y fecha límite los calcula SIEMPRE el servidor.
// La app solo los muestra y devuelve el valor que vio (p_expected_amount) para
// que el servidor rechace el pago si cambió.
// Las usa lib/api/index.ts y las prueba tests/check-cards-rpc.mjs contra el
// esquema real.
// =============================================================

import { centsToAmount, toCents } from '../accounts/core.js';

/** Estados de una tarjeta (credit_cards.status). */
export const CARD_STATUSES = ['en_estudio', 'aprobada', 'activa', 'bloqueada', 'rechazada', 'oferta_rechazada', 'cancelada', 'vencida'];
/** Estados en los que la tarjeta sigue vigente (una por cliente y moneda). */
export const CARD_OPEN_STATUSES = ['en_estudio', 'aprobada', 'activa', 'bloqueada'];
/** Tipos de pago de pagar_tarjeta. */
export const CARD_PAY_KINDS = ['minimo', 'total', 'otro'];
/** Tipos de movimiento de la tarjeta (card_movements.kind). */
export const CARD_MOVEMENT_KINDS = ['compra', 'avance', 'pago', 'interes', 'mora', 'cargo'];
/** V2.24.0 (44) y V2.26.0 (46): tipos de tarjeta (NORMAL pasó a llamarse GOLD). */
export const CARD_TIER_CODES = ['BASICA', 'GOLD', 'PREMIUM'];
/** Tipos de cobro de un movimiento 'cargo' (44). */
export const CARD_FEE_KINDS = ['costo_tarjeta', 'retiro', 'otra_red', 'cuota_manejo'];
/** Canales del avance (44): cajero Global Bank (por defecto) u otra red. */
export const CARD_CHANNELS = ['cajero_global_bank', 'otra_red'];
/** Estados de la entrega de la tarjeta (44), en orden. */
// 49: + pendiente_emision, pendiente_despacho y en_transito (en orden)
export const CARD_DELIVERY_STATUSES = ['pendiente_emision', 'en_preparacion', 'pendiente_despacho', 'enviada', 'en_transito', 'entregada'];
/** Tipos de vivienda de la solicitud (44). */
export const CARD_HOUSING_TYPES = ['PROPIA', 'ARRIENDO', 'FAMILIAR', 'OTRA'];
/** Identificador de la tarjeta: "TC-4F2A9C1B" (nunca un número tipo PAN). */
export const CARD_CODE_RX = /^TC-[0-9A-F]{8}$/;
/** Comercio de la compra simulada: de 2 a 60 caracteres (compra_tarjeta). */
export const MERCHANT_MIN = 2;
export const MERCHANT_MAX = 60;
/** Movimientos por página (movimientos_tarjeta: 1 a 100). */
export const CARD_MOVEMENTS_PAGE = 20;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : null);
const str = (v) => (typeof v === 'string' && v ? v : null);
const int = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) ? n : null;
};
const num = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const cents = (v) => (v === null || v === undefined ? null : toCents(v));
const bool = (v) => v === true;
const oneOf = (v, list, fallback) => (typeof v === 'string' && list.includes(v) ? v : fallback);
const curOf = (v) => (v === 'USD' ? 'USD' : 'COP');
/** Tipo de tarjeta; 'NORMAL' (lo histórico de antes de la 46) se lee como GOLD. */
const tierOf = (v) => (v === 'NORMAL' ? 'GOLD' : oneOf(v, CARD_TIER_CODES, null));
const boolOrNull = (v) => (v === true ? true : v === false ? false : null);
/** Centavos → unidades de la moneda (USD con centavos; COP los valida el servidor). */
const units = (c) => centsToAmount(c, 'USD');
const unitsOrNull = (c) => (typeof c === 'number' && Number.isSafeInteger(c) ? c / 100 : null);

// ---------- Argumentos ----------

const txt = (v) => String(v ?? '').trim();

/**
 * solicitar_tarjeta (49): SIN cupo (lo asigna el banco); ingresos, gastos y obligaciones en unidades enteras de la
 * moneda del país del cliente (el servidor rechaza centavos), el TIPO pedido,
 * la confirmación de contacto (celular y correo), la RESIDENCIA (dirección,
 * ciudad, departamento/estado, código postal, tipo de vivienda y meses) y la
 * dirección de ENTREGA. Con deliverySame = true la entrega va vacía (el
 * servidor usa la residencia). Nombre y documento salen del perfil.
 * @param {{ incomeCents: number, expensesCents: number, requestId: string,
 *   tier?: string, phone?: string, email?: string, address?: string, city?: string, region?: string,
 *   postalCode?: string, housingType?: string, neighborhood?: string,
 *   deliverySame?: boolean | null, deliveryAddress?: string, deliveryCity?: string,
 *   deliveryRegion?: string, deliveryPostalCode?: string, employmentStatus?: string, occupation?: string, employer?: string,
 *   jobMonths?: number | string | null, debtsCents?: number, authorizeData?: boolean, authorizeBureau?: boolean }} q
 */
export function requestCardArgs(q) {
  const same = q.deliverySame === true ? true : q.deliverySame === false ? false : null;
  const other = (v) => (same === false ? txt(v) || null : null);
  return {
    p_monthly_income: units(q.incomeCents),
    p_monthly_expenses: q.expensesCents === 0 ? 0 : units(q.expensesCents),
    p_request_id: q.requestId,
    p_tier: txt(q.tier).toUpperCase() || null,
    p_phone: txt(q.phone) || null,
    p_email: txt(q.email).toLowerCase() || null,
    p_address: txt(q.address) || null,
    p_city: txt(q.city) || null,
    p_region: txt(q.region) || null,
    p_postal_code: txt(q.postalCode) || null,
    p_housing_type: txt(q.housingType).toUpperCase() || null,
    p_delivery_same: same,
    p_delivery_address: other(q.deliveryAddress),
    p_delivery_city: other(q.deliveryCity),
    p_delivery_region: other(q.deliveryRegion),
    p_delivery_postal_code: other(q.deliveryPostalCode),
    // 49: información laboral, obligaciones financieras y autorizaciones
    p_employment_status: txt(q.employmentStatus).toUpperCase() || null,
    p_occupation: txt(q.occupation).toUpperCase() || null,
    p_employer: txt(q.employer) || null,
    p_job_months: typeof q.jobMonths === 'number' ? q.jobMonths : /^\d{1,4}$/.test(txt(q.jobMonths)) ? Number(txt(q.jobMonths)) : null,
    p_monthly_debts: q.debtsCents === 0 ? 0 : typeof q.debtsCents === 'number' ? units(q.debtsCents) : null,
    p_authorize_data: q.authorizeData === true,
    p_authorize_bureau: q.authorizeBureau === true,
    // 54: barrio (los meses en la residencia ya no se piden)
    p_neighborhood: txt(q.neighborhood) || null,
  };
}

/**
 * aceptar_oferta_tarjeta(p_card, p_accept = true, p_version, p_rate, p_limit,
 * p_request_id): se envían la versión, la tasa mensual y el cupo de la oferta
 * TAL COMO se mostraron. Si el banco la cambió, el servidor responde "Las
 * condiciones de la oferta cambiaron…" sin activar nada.
 * V2.24.0 (44): también el TIPO (p_tier) y el COSTO de la tarjeta (p_issue_fee)
 * mostrados; si el banco los cambió, "Las condiciones de la oferta cambiaron:
 * ahora la tarjeta es…" sin activar nada.
 * @param {{ cardId: string, requestId: string, offer: { version: number | null, rate: number | null,
 *   creditLimitCents: number | null, tier?: string | null, issueFeeCents?: number | null, shippingFeeCents?: number | null } | null,
 *   shippingAccountId?: string | null }} q
 * 49: también el VALOR DEL ENVÍO mostrado y la cuenta propia de donde se paga (si cuesta).
 */
export function acceptCardArgs(q) {
  const o = q.offer ?? null;
  return {
    p_card: q.cardId,
    p_accept: true,
    p_version: typeof o?.version === 'number' && Number.isInteger(o.version) ? o.version : null,
    p_rate: typeof o?.rate === 'number' && Number.isFinite(o.rate) ? o.rate : null,
    p_limit: unitsOrNull(o?.creditLimitCents),
    p_request_id: q.requestId,
    p_tier: typeof o?.tier === 'string' && CARD_TIER_CODES.includes(o.tier) ? o.tier : null,
    p_issue_fee: unitsOrNull(o?.issueFeeCents),
    p_shipping_fee: o?.shippingFeeCents === 0 ? 0 : unitsOrNull(o?.shippingFeeCents),
    p_shipping_account: q.shippingAccountId || null,
  };
}

/** ¿La oferta trae todo lo que exige aceptar (versión, tasa, cupo, tipo y costo)? */
export function cardOfferIsComplete(offer) {
  const a = acceptCardArgs({ cardId: '', requestId: '', offer });
  return a.p_version !== null && a.p_rate !== null && a.p_limit !== null && a.p_tier !== null && a.p_issue_fee !== null
    && a.p_shipping_fee !== null;
}

/** Rechazar la oferta (no mueve dinero): aceptar_oferta_tarjeta(p_card, false). */
export function rejectCardArgs(cardId) {
  return { p_card: cardId, p_accept: false };
}

/**
 * compra_tarjeta(p_card, p_amount, p_merchant, p_request_id): compra simulada
 * en un comercio (texto limpio de 2 a 60 caracteres que revisa el servidor).
 * @param {{ cardId: string, amountCents: number, merchant: string, requestId: string }} q
 */
export function purchaseArgs(q) {
  return { p_card: q.cardId, p_amount: units(q.amountCents), p_merchant: String(q.merchant ?? '').trim(), p_request_id: q.requestId };
}

/**
 * cotizar_avance_tarjeta(p_card, p_amount, p_channel) (44): el cobro del avance
 * HOY según el tipo y el canal (sin mover dinero), para mostrarlo ANTES de confirmar.
 * @param {{ cardId: string, amountCents: number, channel?: string | null }} q
 */
export function quoteAdvanceArgs(q) {
  return { p_card: q.cardId, p_amount: units(q.amountCents), p_channel: oneOf(q.channel, CARD_CHANNELS, 'cajero_global_bank') };
}

/**
 * avance_tarjeta(p_card, p_to_account, p_amount, p_request_id, p_channel,
 * p_expected_fee): a una cuenta propia activa de la MISMA moneda de la
 * tarjeta, por el canal elegido y con el cobro que mostró la cotización (44):
 * si el de hoy es otro, el servidor no mueve dinero.
 * @param {{ cardId: string, toAccountId: string, amountCents: number, requestId: string,
 *   channel?: string | null, expectedFeeCents?: number | null }} q
 */
export function advanceArgs(q) {
  return {
    p_card: q.cardId, p_to_account: q.toAccountId, p_amount: units(q.amountCents), p_request_id: q.requestId,
    p_channel: oneOf(q.channel, CARD_CHANNELS, 'cajero_global_bank'),
    p_expected_fee: unitsOrNull(q.expectedFeeCents),
  };
}

/**
 * pagar_tarjeta(p_card, p_from_account, p_amount, p_kind, p_expected_amount,
 * p_request_id). 'minimo' y 'total': el valor es el que mostró el servidor
 * (min_payment / total_payment) y va en p_expected_amount; si cambió, el
 * servidor rechaza. 'otro': el valor que escribió el cliente.
 * @param {{ cardId: string, accountId: string, kind: string, amountCents: number, requestId: string }} q
 */
export function payCardArgs(q) {
  const kind = oneOf(q.kind, CARD_PAY_KINDS, '');
  const value = unitsOrNull(q.amountCents);
  return {
    p_card: q.cardId,
    p_from_account: q.accountId,
    p_amount: value,
    p_kind: kind,
    p_expected_amount: value,
    p_request_id: q.requestId,
  };
}

/** movimientos_tarjeta(p_card, p_limit, p_offset). */
export function cardMovementsArgs(cardId, offset = 0, limit = CARD_MOVEMENTS_PAGE) {
  return { p_card: cardId, p_limit: limit, p_offset: Math.max(0, Math.trunc(offset) || 0) };
}

/**
 * Huella de una operación de tarjeta para la llave de idempotencia
 * (p_request_id): mismos datos → mismo identificador al reintentar; cualquier
 * cambio (incluido el valor a pagar o las condiciones de la oferta) → otro.
 * @param {{ kind: string, cardId?: string | null, accountId?: string | null, cents?: number | null,
 *   merchant?: string | null, payKind?: string | null, version?: number | null, rate?: number | null,
 *   limitCents?: number | null, incomeCents?: number | null, expensesCents?: number | null,
 *   tier?: string | null, issueFeeCents?: number | null, channel?: string | null, feeCents?: number | null,
 *   application?: Record<string, unknown> | null, debtsCents?: number | null, shippingFeeCents?: number | null,
 *   shippingAccountId?: string | null }} op
 * V2.24.0 (44): también el tipo, el costo, el canal y el cobro del avance, y los
 * datos de la solicitud (application): cambiar cualquiera → otra llave.
 */
export function cardOperationKey(op) {
  const app = op?.application && typeof op.application === 'object' ? op.application : null;
  const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v ?? null);
  return JSON.stringify([
    String(op?.tier ?? ''),
    typeof op?.issueFeeCents === 'number' ? op.issueFeeCents : null,
    String(op?.channel ?? ''),
    typeof op?.feeCents === 'number' ? op.feeCents : null,
    app ? Object.keys(app).sort().map((k) => [k, clean(app[k])]) : null,
    'card', String(op?.kind ?? ''), String(op?.cardId ?? ''), String(op?.accountId ?? ''),
    typeof op?.cents === 'number' ? op.cents : null,
    String(op?.merchant ?? '').trim().replace(/\s+/g, ' '),
    String(op?.payKind ?? ''),
    typeof op?.version === 'number' ? op.version : null,
    typeof op?.rate === 'number' ? op.rate : null,
    typeof op?.limitCents === 'number' ? op.limitCents : null,
    typeof op?.incomeCents === 'number' ? op.incomeCents : null,
    typeof op?.expensesCents === 'number' ? op.expensesCents : null,
    // 49: obligaciones (solicitar), valor del envío y cuenta de pago (aceptar)
    typeof op?.debtsCents === 'number' ? op.debtsCents : null,
    typeof op?.shippingFeeCents === 'number' ? op.shippingFeeCents : null,
    String(op?.shippingAccountId ?? ''),
  ]);
}

/** ¿El comercio tiene un largo válido? (forma; el servidor lo limpia y lo revisa igual). */
export function merchantLength(text) {
  return [...String(text ?? '').trim().replace(/\s+/g, ' ')].length;
}

// ---------- Respuestas ----------

/** Desglose (capital, interés, mora, cargos y total). */
function parseBalances(v) {
  const d = obj(v) ?? {};
  return {
    principalCents: cents(d.principal) ?? 0,
    interestCents: cents(d.interest) ?? 0,
    lateInterestCents: cents(d.late_interest) ?? 0,
    feesCents: cents(d.fees) ?? 0,
    totalCents: cents(d.total),
  };
}

/** Extracto (_card_stmt_json), o null. */
export function parseStatement(v) {
  const d = obj(v);
  if (!d || !str(d.cutoff_date)) return null;
  return {
    id: str(d.id),
    cutoffDate: String(d.cutoff_date),
    dueDate: str(d.due_date),
    periodStart: str(d.period_start),
    previousBalanceCents: cents(d.previous_balance),
    purchasesCents: cents(d.purchases),
    advancesCents: cents(d.advances),
    paymentsCents: cents(d.payments),
    interestCents: cents(d.interest),
    lateInterestCents: cents(d.late_interest),
    feesCents: cents(d.fees),
    principalBalanceCents: cents(d.principal_balance),
    totalBalanceCents: cents(d.total_balance),
    minPaymentCents: cents(d.min_payment),
    pastDueCents: cents(d.past_due_amount),
    rate: num(d.rate),
    lateRate: num(d.late_rate),
    /** pendiente / pagado_minimo / pagado_total / vencido (lo calcula el servidor) */
    status: str(d.status),
    behavior: str(d.behavior),
    daysLate: int(d.days_late),
    /** 46: cuota de manejo cobrada en el corte y si se exoneró por no usar la tarjeta (null antes de la 46) */
    handlingFeeCents: cents(d.handling_fee),
    handlingFeeWaived: boolOrNull(d.handling_fee_waived),
  };
}

/** Movimiento de la tarjeta (_card_mov_json), o null. */
export function parseCardMovement(v) {
  const d = obj(v);
  if (!d || int(d.id) === null) return null;
  return {
    id: /** @type {number} */ (int(d.id)),
    kind: oneOf(d.kind, CARD_MOVEMENT_KINDS, 'compra'),
    amountCents: cents(d.amount),
    currency: curOf(d.currency),
    valueDate: str(d.value_date),
    createdAt: str(d.created_at),
    merchant: str(d.merchant),
    payKind: str(d.pay_kind),
    receiptCode: str(d.receipt_code),
    /** Cuenta del avance o del pago: ya viene ••••1234 del servidor */
    accountNumber: str(d.account_number),
    applied: parseBalances(d.applied),
    balanceAfter: parseBalances(d.balance_after),
    statementCutoff: str(d.statement_cutoff),
    // 44: canal del avance, tipo y detalle del cobro y el comprobante del avance ligado
    channel: d.channel ? oneOf(d.channel, CARD_CHANNELS, 'cajero_global_bank') : null,
    feeKind: d.fee_kind ? oneOf(d.fee_kind, CARD_FEE_KINDS, null) : null,
    feeDetail: parseFeeDetail(d.fee_detail),
    relatedReceiptCode: str(d.related_receipt_code),
  };
}

/**
 * Detalle de un cobro (fee_detail, 44): solo lo que la app muestra (tipo de la
 * tarjeta, número de retiro del mes, mes, canal, retiros gratis y corte).
 */
export function parseFeeDetail(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    tier: tierOf(d.tipo_tarjeta ?? d.tier),
    withdrawalNumber: int(d.retiro_del_mes ?? d.withdrawal_number),
    month: str(d.mes ?? d.month),
    channel: d.canal ? oneOf(d.canal, CARD_CHANNELS, null) : null,
    freeWithdrawals: int(d.retiros_gratis ?? d.free_withdrawals),
    cutoff: str(d.corte),
  };
}

/** Cobros de una operación ([{ kind, amount, receipt_code, detail }], 44). */
export function parseFeeItems(v) {
  return (Array.isArray(v) ? v : []).map((x) => {
    const d = obj(x);
    if (!d) return null;
    const kind = oneOf(d.kind, CARD_FEE_KINDS, null);
    if (!kind) return null;
    return { kind, amountCents: cents(d.amount), receiptCode: str(d.receipt_code), detail: parseFeeDetail(d.detail) };
  }).filter(Boolean);
}

/**
 * Reglas de un tipo (tier_rules, 44): cuota de manejo, cobro por retiro,
 * retiros gratis (null = ilimitados), cobro en otra red y si es una tarjeta de
 * antes de los tipos (legacy, sin cobros). El texto en español del servidor
 * NO se muestra: la app arma el suyo traducido con estos números.
 */
export function parseTierRules(v) {
  const d = obj(v);
  if (!d) return null;
  const tier = tierOf(d.tier);
  if (!tier) return null;
  return {
    tier,
    currency: curOf(d.currency),
    monthlyFeeCents: cents(d.monthly_fee) ?? 0,
    /** 46: la cuota de manejo solo se cobra los meses con compras o avances */
    monthlyFeeOnlyWithUse: bool(d.monthly_fee_only_with_use),
    withdrawalFeeCents: cents(d.withdrawal_fee) ?? 0,
    freeWithdrawals: int(d.free_withdrawals),
    unlimitedFree: bool(d.unlimited_free_withdrawals),
    otherNetworkFeeCents: cents(d.other_network_fee) ?? 0,
    legacy: bool(d.legacy),
    // 49 (condiciones_tarjeta): rango INFORMATIVO de cupo y tasas del tipo
    minLimitCents: cents(d.min_limit), maxLimitCents: cents(d.max_limit),
    rate: num(d.rate), rateEa: num(d.rate_ea), apr: num(d.apr),
    lateRate: num(d.late_rate), lateRateEa: num(d.late_rate_ea), lateApr: num(d.late_apr),
  };
}

/** Dirección de entrega ({ address, city, region, postal_code, same_as_residence }). */
function parsePlace(v) {
  const d = obj(v);
  if (!d || !str(d.address)) return null;
  return {
    address: String(d.address), city: str(d.city), region: str(d.region), postalCode: str(d.postal_code),
    sameAsResidence: bool(d.same_as_residence),
  };
}

/** Aviso del banco (notice, 44): aprobada (costo, fecha máxima de entrega), rechazada o (49) pendiente. */
function parseNotice(v) {
  const d = obj(v);
  if (!d || (d.kind !== 'aprobada' && d.kind !== 'rechazada' && d.kind !== 'pendiente')) return null;
  return {
    kind: /** @type {'aprobada' | 'rechazada' | 'pendiente'} */ (d.kind),
    message: str(d.message),
    issueFeeCents: cents(d.issue_fee),
    deliveryBy: str(d.delivery_by),
    creditLimitCents: cents(d.credit_limit), shippingFeeCents: cents(d.shipping_fee), infoRequest: str(d.info_request),   // 49
    tier: tierOf(d.tier),
    createdAt: str(d.created_at),
  };
}

/** Seguimiento de la entrega (delivery, 44). */
function parseDelivery(v) {
  const d = obj(v);
  if (!d || !CARD_DELIVERY_STATUSES.includes(/** @type {string} */ (d.status))) return null;
  return {
    status: String(d.status),
    deliveryBy: str(d.delivery_by),
    address: parsePlace(d.address),
    updatedAt: str(d.updated_at),
    // 49: transportadora, guía y fechas
    carrier: str(d.carrier), tracking: str(d.tracking), dispatchedOn: str(d.dispatched_on), deliveredOn: str(d.delivered_on),
    events: (Array.isArray(d.events) ? d.events : []).map((e) => {
      const x = obj(e);
      return x && CARD_DELIVERY_STATUSES.includes(/** @type {string} */ (x.status))
        ? { status: String(x.status), note: str(x.note), createdAt: str(x.created_at),
            carrier: str(x.carrier), tracking: str(x.tracking), eventDate: str(x.event_date) } : null;
    }).filter(Boolean),
  };
}

/** Solicitud guardada (application, 44). */
function parseApplication(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    phone: str(d.phone), email: str(d.email), address: str(d.address), city: str(d.city), region: str(d.region),
    postalCode: str(d.postal_code), housingType: oneOf(d.housing_type, CARD_HOUSING_TYPES, null),
    residenceMonths: int(d.residence_months), neighborhood: str(d.neighborhood), deliverySame: bool(d.delivery_same),
    deliveryAddress: str(d.delivery_address), deliveryCity: str(d.delivery_city), deliveryRegion: str(d.delivery_region),
    deliveryPostalCode: str(d.delivery_postal_code), createdAt: str(d.created_at),
    // 49
    employmentStatus: str(d.employment_status), occupation: str(d.occupation), employer: str(d.employer),
    jobMonths: int(d.job_months), monthlyDebtsCents: cents(d.monthly_debts),
    monthlyIncomeCents: cents(d.monthly_income), monthlyExpensesCents: cents(d.monthly_expenses),
    authorizedDataAt: str(d.authorized_data_at), authorizedBureauAt: str(d.authorized_bureau_at),
  };
}

/** Retiros (avances) del mes (withdrawals, 44): free null = ilimitados. */
function parseWithdrawals(v) {
  const d = obj(v);
  if (!d) return null;
  return { month: str(d.month), used: int(d.used) ?? 0, free: int(d.free), freeLeft: int(d.free_left) };
}

/** Cambio de tipo programado (tier_next, 44). */
function parseTierNext(v) {
  const d = obj(v);
  const tier = d ? tierOf(d.tier) : null;
  if (!d || !tier) return null;
  return { tier, effectiveFrom: str(d.effective_from), rules: parseTierRules(d.rules) };
}

/** Cobros de la oferta (offer.fees, 44). */
function parseOfferFees(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    issueFeeCents: cents(d.issue_fee), monthlyFeeCents: cents(d.monthly_fee), withdrawalFeeCents: cents(d.withdrawal_fee),
    freeWithdrawals: int(d.free_withdrawals), otherNetworkFeeCents: cents(d.other_network_fee),
  };
}

/**
 * condiciones_tarjeta() (44): lo que el cliente ve ANTES de solicitar (rango de
 * cupo, tasas, tipos con sus reglas y cobros, costo y días de entrega). null si
 * no llega la forma esperada.
 */
export function parseCardConditions(v) {
  const d = obj(v);
  if (!d || !str(d.currency)) return null;
  const currency = curOf(d.currency);
  return {
    currency,
    cardsEnabled: d.cards_enabled !== false,
    minLimitCents: cents(d.min_limit),
    maxLimitCents: cents(d.max_limit),
    rate: num(d.rate), rateEa: num(d.rate_ea), apr: num(d.apr),
    lateRate: num(d.late_rate), lateRateEa: num(d.late_rate_ea), lateApr: num(d.late_apr),
    maxRate: num(d.max_rate),
    cutoffDay: int(d.cutoff_day), dueDays: int(d.due_days),
    minPaymentPct: num(d.min_payment_pct), minPaymentAmountCents: cents(d.min_payment_amount),
    advancePct: num(d.advance_pct),
    issueFeeCents: cents(d.issue_fee), deliveryDays: int(d.delivery_days), offerDays: int(d.offer_days),
    tiers: (Array.isArray(d.tiers) ? d.tiers : []).map(parseTierRules).filter(Boolean),
  };
}

/**
 * cotizar_avance_tarjeta (44): cobro, retiros gratis y total del avance HOY.
 * null sin la forma esperada.
 */
export function parseAdvanceQuote(v) {
  const d = obj(v);
  if (!d || cents(d.fee) === null) return null;
  return {
    currency: curOf(d.currency),
    amountCents: cents(d.amount),
    channel: oneOf(d.channel, CARD_CHANNELS, 'cajero_global_bank'),
    tier: tierOf(d.tier),
    month: str(d.month),
    withdrawalNumber: int(d.withdrawal_number),
    freeWithdrawals: int(d.free_withdrawals),
    freeWithdrawalsUsed: int(d.free_withdrawals_used),
    freeWithdrawalsLeft: int(d.free_withdrawals_left),
    feeCents: /** @type {number} */ (cents(d.fee)),
    fees: parseFeeItems(d.fees),
    totalCents: cents(d.total),
    availableCents: cents(d.available),
    advanceAvailableCents: cents(d.advance_available),
  };
}

/** Página de movimientos ({ items, total, limit, offset }). */
export function parseCardMovements(v) {
  const d = obj(v) ?? {};
  return {
    items: Array.isArray(d.items) ? d.items.map(parseCardMovement).filter(Boolean) : [],
    total: int(d.total) ?? 0,
    limit: int(d.limit) ?? CARD_MOVEMENTS_PAGE,
    offset: int(d.offset) ?? 0,
  };
}

function parseCardOffer(v, currency) {
  const d = obj(v);
  if (!d) return null;
  return {
    version: int(d.version),
    creditLimitCents: cents(d.credit_limit),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    apr: num(d.apr),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    lateApr: num(d.late_apr),
    expiresAt: str(d.expires_at),
    cutoffDay: int(d.cutoff_day),
    dueDays: int(d.due_days),
    minPaymentPct: num(d.min_payment_pct),
    minPaymentAmountCents: cents(d.min_payment_amount),
    advancePct: num(d.advance_pct),
    currency,
    // 44: tipo, reglas, cuota de manejo, costo de la tarjeta y entrega
    tier: tierOf(d.tier),
    tierRules: parseTierRules(d.tier_rules),
    monthlyFeeCents: cents(d.monthly_fee),
    issueFeeCents: cents(d.issue_fee),
    deliveryDays: int(d.delivery_days),
    deliveryBy: str(d.delivery_by),
    deliveryAddress: parsePlace(d.delivery_address),
    fees: parseOfferFees(d.fees),
    // 49: valor del envío (independiente del cupo), su nota y condiciones particulares
    shippingFeeCents: cents(d.shipping_fee), shippingNote: str(d.shipping_note), conditions: str(d.conditions),
  };
}

/** Envío de la tarjeta (49): valor, nota y si ya se pagó. */
function parseShipping(v) {
  const d = obj(v);
  if (!d) return null;
  return { feeCents: cents(d.fee), note: str(d.note), paid: bool(d.paid), receipt: str(d.receipt) };
}

/** Información que pidió el banco y respuestas del cliente (49). */
function parseInfo(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    request: str(d.request), requestedAt: str(d.requested_at), pending: bool(d.pending),
    events: (Array.isArray(d.events) ? d.events : []).map((e) => {
      const x = obj(e);
      return x && (x.kind === 'solicitud' || x.kind === 'respuesta')
        ? { kind: String(x.kind), message: str(x.message), createdAt: str(x.created_at) } : null;
    }).filter(Boolean),
  };
}

/** Tarjeta (_card_json de mis_tarjetas / detalle_tarjeta), o null. */
export function parseCard(v) {
  const d = obj(v);
  if (!d || !str(d.id) || !str(d.code)) return null;
  const currency = curOf(d.currency);
  const blocked = obj(d.blocked);
  const cancelled = obj(d.cancelled);
  return {
    id: String(d.id),
    code: String(d.code),
    currency,
    status: oneOf(d.status, CARD_STATUSES, 'en_estudio'),
    requestedLimitCents: cents(d.requested_limit),
    creditLimitCents: cents(d.credit_limit),
    usedCents: cents(d.used) ?? 0,
    availableCents: cents(d.available) ?? 0,
    utilizationPct: num(d.utilization_pct) ?? 0,
    balances: parseBalances(d.balances),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    apr: num(d.apr),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    lateApr: num(d.late_apr),
    cutoffDay: int(d.cutoff_day),
    dueDays: int(d.due_days),
    minPaymentPct: num(d.min_payment_pct),
    minPaymentAmountCents: cents(d.min_payment_amount),
    advancePct: num(d.advance_pct),
    advanceAvailableCents: cents(d.advance_available),
    activatedOn: str(d.activated_on),
    nextCutoff: str(d.next_cutoff),
    createdAt: str(d.created_at),
    rejectReason: str(d.reject_reason),
    offer: parseCardOffer(d.offer, currency),
    currentStatement: parseStatement(d.current_statement),
    /** Pago mínimo pendiente HOY, lo vencido y el total (del servidor) */
    minPaymentCents: cents(d.min_payment) ?? 0,
    pastDueCents: cents(d.past_due) ?? 0,
    totalPaymentCents: cents(d.total_payment) ?? 0,
    dueDate: str(d.due_date),
    paymentStatus: d.payment_status === 'en_mora' ? 'en_mora' : 'al_dia',
    daysPastDue: int(d.days_past_due) ?? 0,
    oldestDueDate: str(d.oldest_due_date),
    blocked: blocked ? { at: str(blocked.at), automatic: bool(blocked.automatic) } : null,
    cancelledAt: cancelled ? str(cancelled.at) : null,
    statements: Array.isArray(d.statements) ? d.statements.map(parseStatement).filter(Boolean) : [],
    movements: d.movements ? parseCardMovements(d.movements) : null,
    duplicate: bool(d.duplicate),
    // V2.24.0 (44)
    requestedTier: tierOf(d.requested_tier),
    tier: tierOf(d.tier),
    tierRules: parseTierRules(d.tier_rules),
    tierNext: parseTierNext(d.tier_next),
    issueFeeCents: cents(d.issue_fee),
    deliveryDays: int(d.delivery_days),
    deliveryBy: str(d.delivery_by),
    notice: parseNotice(d.notice),
    delivery: parseDelivery(d.delivery),
    application: parseApplication(d.application),
    withdrawals: parseWithdrawals(d.withdrawals),
    /** Comprobante del costo de la tarjeta al aceptar la oferta (null sin costo) */
    issueFeeReceipt: str(d.issue_fee_receipt),
    // 49: etapa del estudio, envío, información pedida por el banco y condiciones particulares
    studyStage: str(d.study_stage),
    shipping: parseShipping(d.shipping),
    info: parseInfo(d.info),
    conditions: str(d.conditions),
    shippingReceipt: str(d.shipping_receipt),
  };
}

/**
 * Resultado de compra / avance / pago: { receiptCode, duplicate, amount,
 * applied (pago: mora → interés → cargos → capital), card }. null sin
 * comprobante (la pantalla lo trata como resultado en duda).
 */
export function parseCardMoneyResult(v) {
  const d = obj(v);
  if (!d || !str(d.receipt_code)) return null;
  const ap = obj(d.applied);
  return {
    receiptCode: String(d.receipt_code),
    duplicate: bool(d.duplicate),
    amountCents: cents(d.amount),
    payKind: str(d.kind),
    applied: ap ? {
      lateInterestCents: cents(ap.late_interest) ?? 0,
      interestCents: cents(ap.interest) ?? 0,
      feesCents: cents(ap.fees) ?? 0,
      principalCents: cents(ap.principal) ?? 0,
    } : null,
    card: parseCard(d.card),
    // 44 (avance): canal, cobros con su comprobante, total y retiros del mes
    channel: d.channel ? oneOf(d.channel, CARD_CHANNELS, 'cajero_global_bank') : null,
    feeCents: cents(d.fee),
    fees: parseFeeItems(d.fees),
    totalCents: cents(d.total),
    withdrawalNumber: int(d.withdrawal_number),
    freeWithdrawalsLeft: int(d.free_withdrawals_left),
  };
}

/** Bloque "card" del comprobante (get_receipt, 42), o null. */
export function parseReceiptCard(v) {
  const d = obj(v);
  if (!d || !str(d.code)) return null;
  return {
    code: String(d.code),
    currency: curOf(d.currency),
    kind: oneOf(d.kind, CARD_MOVEMENT_KINDS, 'compra'),
    merchant: str(d.merchant),
    payKind: str(d.pay_kind),
    amountCents: cents(d.amount),
    applied: parseBalances(d.applied),
    balanceAfter: parseBalances(d.balance_after),
    creditLimitCents: cents(d.credit_limit),
    availableAfterCents: cents(d.available_after),
    // 44: canal del avance, tipo del cobro, comprobante ligado y cobros
    channel: d.channel ? oneOf(d.channel, CARD_CHANNELS, 'cajero_global_bank') : null,
    feeKind: d.fee_kind ? oneOf(d.fee_kind, CARD_FEE_KINDS, null) : null,
    feeDetail: parseFeeDetail(d.fee_detail),
    relatedReceipt: str(d.related_receipt),
    fees: parseFeeItems(d.fees),
    feesTotalCents: cents(d.fees_total) ?? 0,
  };
}

/**
 * Código de la tarjeta dentro de la descripción que pone el servidor en los
 * movimientos de tarjeta ("Pago de la tarjeta TC-4F2A9C1B"). Solo con los
 * tipos de tarjeta. null si no hay.
 */
export function cardCodeFromDescription(text, kind) {
  if (!['compra_tarjeta', 'avance_tarjeta', 'pago_tarjeta', 'cargo_tarjeta'].includes(kind)) return null;
  const m = /\btarjeta (TC-[0-9A-F]{8})\b/.exec(String(text ?? ''));
  return m ? m[1] : null;
}

/** Tarjeta vigente de una moneda (en estudio, con oferta, activa o bloqueada), o null. */
export function openCardOf(cards, currency) {
  return (Array.isArray(cards) ? cards : []).find((c) => c && c.currency === currency && CARD_OPEN_STATUSES.includes(c.status)) ?? null;
}
