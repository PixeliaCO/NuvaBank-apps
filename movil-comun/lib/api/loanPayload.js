// =============================================================
// Global Bank · lib/api/loanPayload.js  (Paso 8.5 · créditos)
// Funciones PURAS (JavaScript estándar, sin React Native ni red) que arman
// los argumentos EXACTOS de las RPC de créditos de 26_prestamos.sql y
// convierten sus respuestas (sin confiar en la forma) en objetos de la app.
// Los montos llegan en pesos (numeric) y la app los maneja en CENTAVOS
// enteros, como el resto del dinero (lib/accounts/core.js).
// Las usa lib/api/index.ts y las prueba tests/check-loans-rpc.mjs contra el
// esquema real.
// V2.8.0 (28_creditos_hardening.sql): aceptar la oferta envía la tasa E.A., la
// mora E.A., la cuota y la versión de la oferta que la pantalla mostró
// (acceptArgs) y pagar la cuota envía su número (installmentPayArgs).
//
// V2.20.0 (40_tasas_y_mora.sql): la tasa la fija el banco. La app simula sin
// p_rate (en USD con p_purpose: la APR depende del destino), solicita con
// p_expected_rate = la tasa que MOSTRÓ (COP: % mensual; USD: APR) y, si el
// servidor dice que cambió, vuelve a simular (nunca reenvía a ciegas). Lee el
// bloque "mora" del crédito (parseLoanMora), lo aplicado de cada pago
// (applied: mora → interés → capital) y el desglose del comprobante de un pago
// de crédito (get_receipt.loan_payment → parseLoanPayment).
//
// V2.21.0 – V2.23.0 (41, 42 y 43):
//  - COTIZACIÓN guardada (cotizar_prestamo → parseQuote): la solicitud se envía
//    con p_quote_id y p_expected_rate (requestArgs); vencida, usada o distinta →
//    LOAN_QUOTE_RETRY_KEYS (la pantalla pide cotizar de nuevo).
//  - ETAPAS del proceso (process_stage), ACLARACIONES del banco y la respuesta
//    del cliente (clarifyArgs), OFERTA DEFINITIVA completa (monto, E.A./APR, tasa
//    periódica, cargos financieros = 0, fechas, condiciones de mora y de
//    aceptación, cambios frente a la cotización), REESTRUCTURACIÓN (antes y
//    después, restructureAnswerArgs), LIQUIDACIONES (parseLiquidation) y PAGOS
//    PARCIALES (partialPayArgs: monto ≤ partial.max_amount que da el servidor).
//  - Sin soportes de ingresos (43): ya no se piden ni se leen.
//  - Datos internos del banco (concepto, notas, revisión de ingresos, historial
//    interno) NUNCA se leen aquí: el servidor no se los da al cliente.
//
// Ninguna regla de dinero vive aquí: cuota, intereses, mora, capacidad de
// pago y lo que se paga hoy los calcula SIEMPRE el servidor; la app solo los
// muestra y devuelve el valor que el servidor mostró (p_expected_amount) para
// que este rechace el pago si cambió.
// =============================================================

import { centsToAmount, toCents } from '../accounts/core.js';

/** Estados de un crédito (loans.status). */
export const LOAN_STATUSES = ['en_estudio', 'aprobado', 'rechazado', 'cancelado', 'vencido', 'activo', 'en_mora', 'pagado'];
/** Estados en los que el crédito sigue "vivo" (solicitud, oferta o deuda). */
export const LOAN_OPEN_STATUSES = ['en_estudio', 'aprobado', 'activo', 'en_mora'];
/** Tipos de aviso de mis_avisos_prestamos(). */
export const LOAN_NOTICE_TYPES = ['oferta_disponible', 'oferta_por_vencer', 'cuota_por_vencer', 'cuota_vencida'];
/** Opciones de un abono a capital. */
export const PREPAY_OPTIONS = ['cuota', 'plazo'];
/**
 * V2.23.0 (43): etapa del proceso (_loan_process_stage), sin cambiar el estado.
 * Una etapa desconocida se muestra como 'recibida' (la más prudente).
 */
export const LOAN_PROCESS_STAGES = ['recibida', 'en_estudio', 'pendiente_aclaracion', 'oferta_pendiente',
  'oferta_aceptada_desembolsada', 'oferta_rechazada', 'rechazada_por_banco', 'cancelada', 'vencida',
  'desembolsada_activa', 'en_mora', 'pagada'];
/** Estados de una propuesta de reestructuración (41). */
export const RESTRUCTURING_STATUSES = ['propuesta', 'aceptada', 'rechazada', 'cancelada', 'vencida'];
/** Eventos de la liquidación de un crédito (loan_liquidations.event, 41 + 43). */
export const LIQUIDATION_EVENTS = ['desembolso', 'pago_cuota', 'pago_total', 'pago_parcial', 'abono_capital',
  'reestructuracion', 'condonacion', 'reverso_pago', 'historico'];
/** Respuesta de aclaración: de 10 a 500 caracteres (responder_aclaracion). */
export const CLARIFICATION_MIN = 10;
export const CLARIFICATION_MAX = 500;
/** Código de un crédito: "CR-4F2A9C1B" (CHECK de loans.code). */
export const LOAN_CODE_RX = /^CR-[0-9A-F]{8}$/;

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
/** Entero seguro de JavaScript (la versión de la oferta: ~16 dígitos, < 2^53). */
const safeInt = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,16}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const oneOf = (v, list, fallback) => (typeof v === 'string' && list.includes(v) ? v : fallback);
/** V2.11.0 (31): moneda del crédito (los de antes de la 31 son en COP). */
const curOf = (v) => (v === 'USD' ? 'USD' : 'COP');

/**
 * V2.11.0 (31): divulgación tipo TILA de la oferta de un crédito en USD (APR,
 * cargo financiero, monto financiado, total de pagos, número y valor de las
 * cuotas, cargo por mora y sin penalidad por prepago). null en COP.
 */
function parseTila(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    apr: num(d.apr),
    financeChargeCents: cents(d.finance_charge),
    amountFinancedCents: cents(d.amount_financed),
    totalOfPaymentsCents: cents(d.total_of_payments),
    numberOfPayments: int(d.number_of_payments),
    paymentAmountCents: cents(d.payment_amount),
    firstDueDate: str(d.first_due_date),
    lateFeeFixedCents: cents(d.late_fee_fixed),
    lateFeePct: num(d.late_fee_pct),
    graceDays: int(d.grace_days),
    prepaymentPenalty: d.prepayment_penalty === true,
  };
}

/** Cargo por mora de un crédito en USD (V2.11.0 · 31): fijo o % de la cuota (el menor), después de la gracia. */
function parseLateFee(v) {
  const d = obj(v);
  if (!d) return null;
  return { fixedCents: cents(d.fixed), pct: num(d.pct), graceDays: int(d.grace_days) };
}

/** { id, code } de un crédito relacionado (refinanciación, V2.12.0 · 32). */
function loanRef(v) {
  const d = obj(v);
  return d && str(d.id) && str(d.code) ? { id: String(d.id), code: String(d.code) } : null;
}

// ---------- Argumentos ----------

/**
 * Monto que se envía (centavos → unidades de la moneda del crédito): COP o,
 * desde la V2.11.0 (31), USD con centavos. null si no es un entero positivo.
 * Que en COP sean pesos enteros lo revisan el formulario y el servidor.
 */
function pesos(c) {
  return centsToAmount(c, 'USD');
}

/** Monto ≥ 0 (los gastos pueden ser 0). */
function pesosOrZero(c) {
  if (c === 0) return 0;
  return centsToAmount(c, 'USD');
}

/**
 * simular_prestamo(p_amount, p_months, p_rate default null, p_monthly_income,
 * p_monthly_expenses, p_purpose default null). La app NUNCA envía p_rate: la
 * tasa la fija el banco (40: si se envía otra, el servidor la rechaza con
 * "La tasa de interés la fija el banco…"). V2.20.0 (40): p_purpose (destino)
 * cuando se conoce: en USD la APR depende del tipo de crédito del destino; en
 * COP el servidor solo lo valida.
 * @param {{ amountCents: number, months: number, incomeCents?: number | null, expensesCents?: number | null,
 *   purpose?: string | null }} q
 */
export function simulateArgs(q) {
  /** @type {Record<string, unknown>} */
  let args = { p_amount: pesos(q.amountCents), p_months: q.months };
  if (typeof q.incomeCents === 'number' && typeof q.expensesCents === 'number') {
    args = { ...args, p_monthly_income: pesos(q.incomeCents), p_monthly_expenses: pesosOrZero(q.expensesCents) };
  }
  const purpose = String(q.purpose ?? '').trim().toUpperCase();
  return purpose ? { ...args, p_purpose: purpose } : args;
}

/**
 * Tasa que la app MOSTRÓ en la simulación y que se envía como p_expected_rate
 * al solicitar (V2.20.0 · 40): en COP la tasa mensual (rate); en USD la APR.
 * No se calcula nada: es el mismo número que dio el servidor. null si falta.
 * @param {{ currency?: string, rate?: number | null, apr?: number | null } | null | undefined} sim
 */
export function expectedRateOf(sim) {
  if (!sim) return null;
  const v = sim.currency === 'USD' ? sim.apr : sim.rate;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Claves de traducción de "La tasa de interés cambió…" (solicitar_prestamo, 40):
 * la pantalla muestra el aviso y vuelve a simular con la tasa nueva.
 */
export const LOAN_RATE_CHANGED_KEYS = ['errors.loanRateChanged', 'errors.loanRateChangedApr'];

/**
 * cotizar_prestamo(p_amount, p_months, p_purpose, p_monthly_income,
 * p_monthly_expenses) (V2.21.0 · 41): guarda la cotización con su vigencia.
 * Las mismas validaciones y valores de simular_prestamo (el servidor manda).
 * V2.24.0 (44): p_request_id (operationKey/requestIdFor): el doble toque con
 * los mismos datos devuelve la MISMA cotización (duplicate); solo se envía si
 * es un identificador válido.
 * @param {{ amountCents: number, months: number, purpose: string, incomeCents: number, expensesCents: number, requestId?: string | null }} q
 */
export function quoteArgs(q) {
  return {
    p_amount: pesos(q.amountCents),
    p_months: q.months,
    p_purpose: String(q.purpose ?? '').trim().toUpperCase(),
    p_monthly_income: pesos(q.incomeCents),
    p_monthly_expenses: pesosOrZero(q.expensesCents),
    ...(typeof q.requestId === 'string' && UUID_RX.test(q.requestId) ? { p_request_id: q.requestId } : {}),
  };
}

/**
 * Claves de "la cotización ya no sirve" (no encontrada, vencida, usada o que no
 * corresponde): no se creó nada; la pantalla avisa y vuelve a cotizar.
 */
export const LOAN_QUOTE_RETRY_KEYS = ['errors.loanQuoteNotFound', 'errors.loanQuoteExpired', 'errors.loanQuoteUsed', 'errors.loanQuoteMismatch'];

/**
 * solicitar_prestamo(p_account, p_amount, p_months, p_purpose, p_monthly_income,
 * p_monthly_expenses, p_request_id, p_expected_rate, p_quote_id).
 * V2.21.0 (41): quoteId = la cotización que se mostró; la solicitud toma SUS
 * condiciones. Sin cotización (null) no se envía.
 * V2.20.0 (40): expectedRate = la tasa que se mostró (expectedRateOf de la
 * simulación). Si ya no es la vigente, el servidor responde "La tasa de interés
 * cambió…" y no crea nada. Sin ella (null) el servidor no compara.
 * @param {{ accountId: string, amountCents: number, months: number, purpose: string,
 *   incomeCents: number, expensesCents: number, requestId: string, expectedRate?: number | null, quoteId?: string | null }} q
 */
export function requestArgs(q) {
  const rate = typeof q.expectedRate === 'number' && Number.isFinite(q.expectedRate) ? q.expectedRate : null;
  const quote = typeof q.quoteId === 'string' && UUID_RX.test(q.quoteId) ? q.quoteId : null;
  return {
    p_account: q.accountId,
    p_amount: pesos(q.amountCents),
    p_months: q.months,
    p_purpose: String(q.purpose ?? '').trim().toUpperCase(),
    p_monthly_income: pesos(q.incomeCents),
    p_monthly_expenses: pesosOrZero(q.expensesCents),
    p_request_id: q.requestId,
    ...(rate !== null ? { p_expected_rate: rate } : {}),
    ...(quote !== null ? { p_quote_id: quote } : {}),
  };
}

/**
 * pagar_parcial_prestamo(p_loan, p_account, p_amount, p_request_id) (V2.23.0 ·
 * 43): "Pagar otro valor". El monto lo escribe el cliente; que no pase de lo
 * que debe hoy (partial.max_amount) lo revisa el servidor.
 * @param {{ loanId: string, accountId: string, amountCents: number, requestId: string }} q
 */
export function partialPayArgs(q) {
  return { p_loan: q.loanId, p_account: q.accountId, p_amount: pesos(q.amountCents), p_request_id: q.requestId };
}

/**
 * responder_aclaracion(p_loan, p_message, p_request_id) (43 y 44): la respuesta
 * del cliente al banco; con el mismo id y mensaje, la misma respuesta (duplicate).
 */
export function clarifyArgs(q) {
  return {
    p_loan: q.loanId, p_message: String(q.message ?? '').trim(),
    ...(typeof q.requestId === 'string' && UUID_RX.test(q.requestId) ? { p_request_id: q.requestId } : {}),
  };
}

/** Largo de la respuesta (como lo cuenta el servidor: caracteres, sin espacios en los extremos). */
export function clarificationLength(text) {
  return [...String(text ?? '').trim()].length;
}

/**
 * responder_reestructuracion(p_id, p_accept, p_version, p_request_id) (41):
 * version = la versión de la propuesta que la pantalla mostró.
 * @param {{ id: string, accept: boolean, version: number | null, requestId: string }} q
 */
export function restructureAnswerArgs(q) {
  return {
    p_id: q.id,
    p_accept: q.accept === true,
    p_version: Number.isInteger(q.version) ? q.version : null,
    p_request_id: q.requestId,
  };
}

/**
 * aceptar_oferta_prestamo(p_loan, p_accept = true, p_request_id, p_rate_ea,
 * p_installment, p_late_rate_ea, p_offer_version) (V2.8.0 · 28, M-1/B-1).
 * offer = la oferta TAL COMO la pantalla la mostró (parseLoan(...).offer): se
 * envían exactamente su tasa E.A., su cuota, su mora E.A. y su versión. Si el
 * banco cambió la oferta mientras tanto, el servidor responde "Las condiciones
 * de la oferta cambiaron…" sin mover dinero. Sin oferta (o sin alguno de esos
 * datos) van en null y el servidor responde "Actualiza la app…".
 * @param {{ loanId: string, requestId: string, offer?: { rateEa: number | null, lateRateEa: number | null,
 *   installmentCents: number | null, version: number | null } | null }} q
 */
export function acceptArgs(q) {
  const o = q.offer ?? null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    p_loan: q.loanId,
    p_accept: true,
    p_request_id: q.requestId,
    p_rate_ea: n(o?.rateEa),
    p_installment: typeof o?.installmentCents === 'number' && Number.isSafeInteger(o.installmentCents) ? o.installmentCents / 100 : null,
    p_late_rate_ea: n(o?.lateRateEa),
    p_offer_version: typeof o?.version === 'number' && Number.isSafeInteger(o.version) ? o.version : null,
  };
}

/** ¿La oferta trae todo lo que exige aceptar_oferta_prestamo (tasa, mora, cuota y versión)? */
export function offerIsComplete(offer) {
  const a = acceptArgs({ loanId: '', requestId: '', offer });
  return a.p_rate_ea !== null && a.p_installment !== null && a.p_late_rate_ea !== null && a.p_offer_version !== null;
}

/**
 * pagar_cuota / pagar_prestamo_total(p_loan, p_account, p_expected_amount, p_request_id).
 * expectedCents = lo que el servidor dijo que se paga hoy (pay_today o payoff.total).
 * @param {{ loanId: string, accountId: string, expectedCents: number, requestId: string }} q
 */
export function payArgs(q) {
  return {
    p_loan: q.loanId,
    p_account: q.accountId,
    p_expected_amount: typeof q.expectedCents === 'number' && Number.isSafeInteger(q.expectedCents) ? q.expectedCents / 100 : null,
    p_request_id: q.requestId,
  };
}

/**
 * pagar_cuota(p_loan, p_account, p_expected_amount, p_request_id, p_installment)
 * (V2.8.0 · 28, B-2): installment = el número de la cuota que la pantalla
 * muestra como la siguiente (next_installment.number). Si ya no es la que toca,
 * el servidor rechaza ("La cuota N ya está pagada…" / "La cuota que sigue por
 * pagar es la N…") y la app recarga el crédito. pagar_prestamo_total no lo lleva.
 * @param {{ loanId: string, accountId: string, expectedCents: number, requestId: string, installment: number }} q
 */
export function installmentPayArgs(q) {
  return { ...payArgs(q), p_installment: Number.isInteger(q.installment) && q.installment > 0 ? q.installment : null };
}

/**
 * solicitar_refinanciacion_usd(p_old_loan, p_account, p_months, p_monthly_income,
 * p_monthly_expenses, p_request_id) (V2.12.0 · 32): ingresos y gastos en dólares
 * enteros; el monto lo calcula el servidor.
 * @param {{ oldLoanId: string, accountId: string, months: number, incomeCents: number, expensesCents: number, requestId: string }} q
 */
export function refinanceArgs(q) {
  return {
    p_old_loan: q.oldLoanId,
    p_account: q.accountId,
    p_months: q.months,
    p_monthly_income: pesos(q.incomeCents),
    p_monthly_expenses: pesosOrZero(q.expensesCents),
    p_request_id: q.requestId,
  };
}

/** simular_abono_capital(p_loan, p_amount, p_option). */
export function prepaySimArgs(q) {
  return { p_loan: q.loanId, p_amount: pesos(q.amountCents), p_option: oneOf(q.option, PREPAY_OPTIONS, '') };
}

/**
 * abonar_capital(p_loan, p_account, p_amount, p_option, p_expected_amount, p_request_id).
 * expectedInstallmentCents = after.installment de la simulación.
 */
export function prepayArgs(q) {
  return {
    p_loan: q.loanId,
    p_account: q.accountId,
    p_amount: pesos(q.amountCents),
    p_option: oneOf(q.option, PREPAY_OPTIONS, ''),
    p_expected_amount: typeof q.expectedInstallmentCents === 'number' ? q.expectedInstallmentCents / 100 : null,
    p_request_id: q.requestId,
  };
}

/**
 * Huella de una operación de crédito para la llave de idempotencia
 * (p_request_id): mismos datos → mismo identificador al reintentar; cualquier
 * cambio (incluido el valor a pagar de hoy) → uno nuevo.
 * @param {{ kind: string, loanId?: string | null, accountId?: string | null, cents?: number | null,
 *   months?: number | null, purpose?: string | null, incomeCents?: number | null,
 *   expensesCents?: number | null, option?: string | null, expectedCents?: number | null,
 *   installment?: number | null, rateEa?: number | null, lateRateEa?: number | null, version?: number | null,
 *   expectedRate?: number | null, quoteId?: string | null }} op
 * V2.8.0 (28): la huella incluye el número de la cuota (pagar cuota) y las
 * condiciones y la versión de la oferta (aceptar): si cambian, el id es otro.
 */
export function loanOperationKey(op) {
  return JSON.stringify([
    'loan', String(op?.kind ?? ''), String(op?.loanId ?? ''), String(op?.accountId ?? ''),
    typeof op?.cents === 'number' ? op.cents : null,
    typeof op?.months === 'number' ? op.months : null,
    String(op?.purpose ?? '').toUpperCase(),
    typeof op?.incomeCents === 'number' ? op.incomeCents : null,
    typeof op?.expensesCents === 'number' ? op.expensesCents : null,
    String(op?.option ?? ''),
    typeof op?.expectedCents === 'number' ? op.expectedCents : null,
    typeof op?.installment === 'number' ? op.installment : null,
    typeof op?.rateEa === 'number' ? op.rateEa : null,
    typeof op?.lateRateEa === 'number' ? op.lateRateEa : null,
    typeof op?.version === 'number' ? op.version : null,
    // V2.20.0 (40): la tasa esperada entra en la comparación del request_id en el
    // servidor; si se re-simula con otra tasa, la llave es otra
    typeof op?.expectedRate === 'number' ? op.expectedRate : null,
    // V2.21.0 (41): la cotización enviada (otra cotización → otra llave)
    String(op?.quoteId ?? ''),
  ]);
}

// ---------- Respuestas ----------

/** Fila de una tabla de cuotas (oferta, simulación o abono). */
export function parseScheduleRow(v) {
  const d = obj(v);
  if (!d) return null;
  const number = int(d.number);
  if (number === null) return null;
  return {
    number,
    dueDate: str(d.due_date) ?? '',
    amountCents: cents(d.amount),
    interestCents: cents(d.interest),
    principalCents: cents(d.principal),
    balanceAfterCents: cents(d.balance_after),
  };
}

const schedule = (v) => (Array.isArray(v) ? v.map(parseScheduleRow).filter(Boolean) : []);

/** Capacidad de pago (_loan_capacity), o null. */
export function parseCapacity(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    monthlyIncomeCents: cents(d.monthly_income),
    monthlyExpensesCents: cents(d.monthly_expenses),
    installmentCents: cents(d.installment),
    debtRatio: num(d.debt_ratio),
    freeIncomeCents: cents(d.free_income),
    maxDebtRatio: num(d.max_debt_ratio),
    overCapacity: bool(d.over_capacity),
    /** En estudio: cuota estimada con la tasa por defecto */
    estimated: bool(d.estimated),
    currency: curOf(d.currency),
    /**
     * V2.23.0 (43): obligaciones con Global Bank que el BANCO ya suma (cuotas de
     * otros créditos de la misma moneda y el pago mínimo de las tarjetas), el
     * total y el ingreso disponible. null si el servidor no las manda.
     */
    loanObligationsCents: cents(d.loan_obligations),
    cardObligationsCents: cents(d.card_obligations),
    totalObligationsCents: cents(d.total_obligations),
    availableIncomeCents: cents(d.available_income),
  };
}

/**
 * Cotización guardada (cotizar_prestamo / _cotizacion_json, V2.21.0 · 41): todo
 * lo calcula y guarda el servidor (también la fecha y la hora y su vigencia).
 * null si no tiene forma.
 */
export function parseQuote(v) {
  const d = obj(v);
  if (!d || !str(d.id) || cents(d.installment) === null) return null;
  const used = obj(d.used_by_loan);
  return {
    id: String(d.id),
    currency: curOf(d.currency),
    amountCents: cents(d.amount),
    months: int(d.months),
    installmentsCount: int(d.installments_count),
    purpose: str(d.purpose),
    /** COP: % mensual; USD: APR / 12 (la APR va en apr) */
    rate: num(d.rate),
    apr: num(d.apr),
    rateEa: num(d.rate_ea),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    lateFee: parseLateFee(d.late_fee),
    installmentCents: cents(d.installment),
    totalToPayCents: cents(d.total_to_pay),
    totalInterestCents: cents(d.total_interest),
    firstDueDate: str(d.first_due_date),
    schedule: schedule(d.schedule),
    usuryRateEa: num(d.usury_rate_ea),
    capacity: parseCapacity(d.capacity),
    createdAt: str(d.created_at),
    expiresAt: str(d.expires_at),
    expired: bool(d.expired),
    used: bool(d.used),
    usedByCode: used ? str(used.code) : null,
    /** V2.24.0 (44): la misma cotización devuelta por el mismo p_request_id */
    duplicate: bool(d.duplicate),
  };
}

/** Respuesta de simular_prestamo, o null si no tiene forma. */
export function parseSimulation(v) {
  const d = obj(v);
  if (!d || cents(d.installment) === null) return null;
  return {
    amountCents: cents(d.amount),
    months: int(d.months),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    maxRate: num(d.max_rate),
    usuryRateEa: num(d.usury_rate_ea),
    installmentCents: cents(d.installment),
    totalToPayCents: cents(d.total_to_pay),
    totalInterestCents: cents(d.total_interest),
    firstDueDate: str(d.first_due_date),
    capacity: parseCapacity(d.capacity),
    schedule: schedule(d.schedule),
    /** V2.11.0 (31): un cliente de EE. UU. simula en USD (con su APR) */
    currency: curOf(d.currency),
    apr: num(d.apr),
    /** V2.20.0 (40): cargo por mora del producto (USD), tipo de crédito y de dónde sale la tasa */
    lateFee: parseLateFee(d.late_fee),
    usLoanType: str(d.us_loan_type),
    rateSource: str(d.rate_source),
  };
}

/**
 * Condiciones que devuelve solicitar_prestamo (V2.20.0 · 40, _loan_terms): las
 * de la simulación con la tasa vigente. null si no vienen (servidor viejo o
 * solicitud sin cotización).
 */
export function parseRequestTerms(v) {
  const d = obj(v);
  if (!d || cents(d.installment) === null) return null;
  return {
    currency: curOf(d.currency),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    apr: num(d.apr),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    installmentCents: cents(d.installment),
    totalToPayCents: cents(d.total_to_pay),
    totalInterestCents: cents(d.total_interest),
    firstDueDate: str(d.first_due_date),
  };
}

/** Orden en que se aplica un pago (mora → interés → capital); solo valores conocidos. */
const PAYMENT_ORDER = ['mora', 'interes', 'capital'];
const payOrder = (v) => (Array.isArray(v) ? v.filter((x) => PAYMENT_ORDER.includes(x)) : []);

/**
 * Bloque "mora" de un crédito (V2.20.0 · 40, _loan_mora): la mora de HOY
 * calculada por el servidor. null si el crédito no se ha desembolsado.
 * late_rate es null en USD (allí hay cargo fijo: late_method 'cargo_fijo').
 */
export function parseLoanMora(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    paymentState: d.payment_state === 'en_mora' ? 'en_mora' : 'al_dia',
    overdueInstallments: int(d.overdue_installments) ?? 0,
    overduePrincipalCents: cents(d.overdue_principal) ?? 0,
    overdueInterestCents: cents(d.overdue_interest) ?? 0,
    overdueAmountCents: cents(d.overdue_amount) ?? 0,
    lateInterestCents: cents(d.late_interest) ?? 0,
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    lateMethod: d.late_method === 'cargo_fijo' ? 'cargo_fijo' : 'interes_moratorio',
    maxLateDays: int(d.max_late_days) ?? 0,
    totalDueTodayCents: cents(d.total_due_today),
    currency: curOf(d.currency),
    asOf: str(d.as_of),
    paymentOrder: payOrder(d.payment_order),
  };
}

/** Lo aplicado de un pago (pagar_cuota / pagar_prestamo_total, 40): mora, interés y capital. */
export function parseApplied(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    lateInterestCents: cents(d.late_interest) ?? 0,
    interestCents: cents(d.interest) ?? 0,
    principalCents: cents(d.principal) ?? 0,
    order: payOrder(d.order),
  };
}

/**
 * Desglose del comprobante de un pago de crédito (get_receipt.loan_payment,
 * V2.20.0 · 40): cuota(s) pagada(s), días de mora, tasa de mora y lo que se
 * aplicó a mora, interés y capital (en ese orden). null en otros comprobantes.
 */
export function parseLoanPayment(v) {
  const d = obj(v);
  if (!d || !str(d.loan_code)) return null;
  return {
    loanId: str(d.loan_id),
    loanCode: String(d.loan_code),
    currency: curOf(d.currency),
    // V2.23.0 (43): 'parcial' = pago de otro valor (pagar_parcial_prestamo)
    kind: d.kind === 'total' ? 'total' : d.kind === 'parcial' ? 'parcial' : 'cuota',
    installments: Array.isArray(d.installments) ? d.installments.map(int).filter((n) => n !== null) : [],
    installmentsTotal: int(d.installments_total),
    lateDays: int(d.late_days) ?? 0,
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    lateInterestCents: cents(d.late_interest) ?? 0,
    interestCents: cents(d.interest) ?? 0,
    principalCents: cents(d.principal) ?? 0,
    totalCents: cents(d.total),
    paymentOrder: payOrder(d.payment_order),
    reversed: bool(d.reversed),
    items: Array.isArray(d.items)
      ? d.items.map((x) => {
        const i = obj(x);
        if (!i || int(i.number) === null) return null;
        return {
          number: /** @type {number} */ (int(i.number)),
          dueDate: str(i.due_date),
          lateDays: int(i.late_days) ?? 0,
          lateInterestCents: cents(i.late_interest) ?? 0,
          interestCents: cents(i.interest) ?? 0,
          principalCents: cents(i.principal) ?? 0,
          amountCents: cents(i.amount),
          /** Pago parcial: ¿la cuota quedó pagada del todo? */
          completed: i.completed === true,
        };
      }).filter(Boolean)
      : [],
  };
}

/** Diferencia de la oferta frente a la cotización: { quoted, offered, difference } (43). */
function parseDiff(v, money) {
  const d = obj(v);
  if (!d) return null;
  return money
    ? { quoted: cents(d.quoted), offered: cents(d.offered), difference: cents(d.difference) }
    : { quoted: num(d.quoted), offered: num(d.offered), difference: num(d.difference) };
}

function parseOffer(v) {
  const d = obj(v);
  if (!d) return null;
  const late = obj(d.late_conditions);
  const acc = obj(d.acceptance);
  const quoted = obj(d.quoted);
  const diff = obj(d.differences) ?? {};
  return {
    /** V2.23.0 (43): oferta definitiva completa (todo del servidor) */
    amountCents: cents(d.amount),
    rateType: d.rate_type === 'APR' ? 'APR' : 'EA',
    periodicRate: num(d.periodic_rate),
    months: int(d.months),
    installmentsCount: int(d.installments_count),
    /** Cargos financieros: 0 explícito en el producto de demostración */
    financialChargesCents: cents(d.financial_charges),
    paymentDates: Array.isArray(d.payment_dates) ? d.payment_dates.map(str).filter(Boolean) : [],
    lateConditions: late ? {
      method: late.method === 'cargo_fijo' ? 'cargo_fijo' : 'interes_moratorio',
      lateRate: num(late.late_rate),
      lateRateEa: num(late.late_rate_ea),
      feeFixedCents: cents(late.fee_fixed),
      feePct: num(late.fee_pct),
      graceDays: int(late.grace_days),
      /** Tope: la usura vigente de cada periodo (COP) */
      usuryCap: late.cap === 'usura_vigente_del_periodo',
    } : null,
    acceptanceExpiresAt: acc ? str(acc.expires_at) : null,
    quoted: quoted ? {
      source: quoted.source === 'cotizacion' ? 'cotizacion' : 'simulacion',
      rate: num(quoted.rate),
      installmentCents: cents(quoted.installment),
      totalToPayCents: cents(quoted.total_to_pay),
    } : null,
    /** true: la oferta es distinta de lo cotizado (hay que aceptarla expresamente) */
    changedFromQuote: d.changed_from_quote === true ? true : d.changed_from_quote === false ? false : null,
    differences: {
      rate: parseDiff(diff.rate, false),
      rateUnit: obj(diff.rate)?.unit === 'APR' ? 'APR' : 'mensual',
      installment: parseDiff(diff.installment, true),
      totalToPay: parseDiff(diff.total_to_pay, true),
    },
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    /** V2.8.0 (28): versión de la oferta (cambia en cada (re)aprobación); la exige aceptar */
    version: safeInt(d.version),
    installmentCents: cents(d.installment),
    expiresAt: str(d.expires_at),
    firstDueDate: str(d.first_due_date),
    schedule: schedule(d.schedule),
    totalToPayCents: cents(d.total_to_pay),
    totalInterestCents: cents(d.total_interest),
    /** V2.11.0 (31): moneda, APR y divulgación TILA (solo en USD) */
    currency: curOf(d.currency),
    apr: num(d.apr),
    tila: parseTila(d.tila),
  };
}

function parseNext(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    number: int(d.number),
    of: int(d.of),
    dueDate: str(d.due_date) ?? '',
    amountCents: cents(d.amount),
    interestCents: cents(d.interest),
    principalCents: cents(d.principal),
    overdue: bool(d.overdue),
    lateDays: int(d.late_days) ?? 0,
    lateInterestCents: cents(d.late_interest) ?? 0,
    payTodayCents: cents(d.pay_today),
    /** V2.23.0 (43): lo que falta de la cuota y lo ya abonado con pagos parciales */
    remainingInterestCents: cents(d.remaining_interest),
    remainingPrincipalCents: cents(d.remaining_principal),
    paidPartialCents: cents(obj(d.paid_partial)?.total) ?? 0,
  };
}

/** Aclaración del banco o respuesta del cliente (43). Sin autor (eso es del panel). */
function parseClarification(v) {
  const d = obj(v);
  if (!d || !str(d.message)) return null;
  return { kind: d.kind === 'respuesta' ? 'respuesta' : 'solicitud', message: String(d.message), createdAt: str(d.created_at) };
}

/** Lado (antes / después) de una reestructuración. */
function parseRestrSide(v) {
  const d = obj(v) ?? {};
  return {
    months: int(d.months),
    rate: num(d.rate),
    apr: num(d.apr),
    lateRate: num(d.late_rate),
    installmentCents: cents(d.installment),
    principalCents: cents(d.principal),
    installmentsPending: int(d.installments_pending),
    totalToPayCents: cents(d.total_to_pay),
    totalInterestCents: cents(d.total_interest),
    firstDueDate: str(d.first_due_date),
  };
}

/**
 * Propuesta de reestructuración (_loan_restr_json, V2.21.0 · 41). El motivo
 * que escribió el analista NO se lee (es del estudio del banco).
 */
export function parseRestructuring(v) {
  const d = obj(v);
  if (!d || !str(d.id) || int(d.version) === null) return null;
  const cond = obj(d.condoned) ?? {};
  const after = obj(d.after) ?? {};
  return {
    id: String(d.id),
    loanId: str(d.loan_id),
    loanCode: str(d.loan_code),
    version: /** @type {number} */ (int(d.version)),
    status: oneOf(d.status, RESTRUCTURING_STATUSES, 'propuesta'),
    currency: curOf(d.currency),
    months: int(d.months),
    rate: num(d.rate),
    apr: num(d.apr),
    rateEa: num(d.rate_ea),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    installmentCents: cents(d.installment),
    principalCents: cents(d.principal),
    condoneLate: bool(d.condone_late),
    condonedInterestCents: cents(cond.interest) ?? 0,
    condonedLateCents: cents(cond.late_interest) ?? 0,
    condonedTotalCents: cents(cond.total) ?? 0,
    before: parseRestrSide(d.before),
    after: parseRestrSide(d.after),
    schedule: schedule(after.schedule),
    proposedAt: str(d.proposed_at),
    expiresAt: str(d.expires_at),
    respondedAt: str(d.responded_at),
  };
}

function parsePayoff(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    dueInstallments: int(d.due_installments) ?? 0,
    dueAmountCents: cents(d.due_amount) ?? 0,
    lateInterestCents: cents(d.late_interest) ?? 0,
    principalNotDueCents: cents(d.principal_not_due) ?? 0,
    interestWaivedCents: cents(d.interest_waived) ?? 0,
    totalCents: cents(d.total),
  };
}

/** Resumen de un crédito (_loan_json), o null si no tiene forma. */
export function parseLoan(v) {
  const d = obj(v);
  if (!d || !str(d.id) || !str(d.code)) return null;
  const cost = obj(d.cost);
  return {
    id: String(d.id),
    code: String(d.code),
    status: oneOf(d.status, LOAN_STATUSES, 'en_estudio'),
    accountId: str(d.account_id),
    accountNumber: str(d.account_number),
    amountCents: cents(d.amount),
    months: int(d.months),
    purpose: str(d.purpose),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    installmentCents: cents(d.installment),
    principalBalanceCents: cents(d.principal_balance),
    requestedAt: str(d.requested_at),
    decidedAt: str(d.decided_at),
    offerExpiresAt: str(d.offer_expires_at),
    acceptedAt: str(d.accepted_at),
    closedAt: str(d.closed_at),
    disbursedAt: str(d.disbursed_at),
    paidAt: str(d.paid_at),
    rejectReason: str(d.reject_reason),
    installmentsTotal: int(d.installments_total) ?? 0,
    installmentsPaid: int(d.installments_paid) ?? 0,
    installmentsOverdue: int(d.installments_overdue) ?? 0,
    disbursementReceipt: str(d.disbursement_receipt),
    offer: parseOffer(d.offer),
    cost: cost ? { totalToPayCents: cents(cost.total_to_pay), totalInterestCents: cents(cost.total_interest) } : null,
    capacity: parseCapacity(d.capacity),
    next: parseNext(d.next_installment),
    payoff: parsePayoff(d.payoff),
    today: str(d.today),
    /** V2.11.0 (31): moneda del crédito y datos de EE. UU. (APR, límites, cargo por mora) */
    currency: curOf(d.currency),
    apr: num(d.apr),
    usLoanType: str(d.us_loan_type),
    usState: str(d.us_state),
    legalMaxApr: num(d.legal_max_apr),
    internalMaxApr: num(d.internal_max_apr),
    lateFee: parseLateFee(d.late_fee),
    /** V2.12.0 (32): refinanciación COP → USD */
    refinancedByRefi: d.status_detail === 'pagado_por_refinanciacion',
    refinances: loanRef(d.refinances),
    refinancedBy: loanRef(d.refinanced_by),
    /** V2.20.0 (40): tasa cotizada al solicitar (COP: % mensual; USD: APR) y la mora de hoy */
    quotedRate: num(d.quoted_rate),
    quotedLateRate: num(d.quoted_late_rate),
    quotedInstallmentCents: cents(d.quoted_installment),
    mora: parseLoanMora(d.mora),
    /** V2.21.0 (41): cotización guardada, propuesta de reestructuración vigente y huella del contrato */
    quote: parseQuote(d.quote),
    restructuringOffer: parseRestructuring(d.restructuring_offer),
    restructurings: Array.isArray(d.restructurings) ? d.restructurings.map(parseRestructuring).filter(Boolean) : [],
    contractHash: str(obj(d.contract)?.hash),
    liquidationsCount: int(d.liquidations_count) ?? 0,
    /** V2.23.0 (43): etapa del proceso, aclaraciones y pago parcial de hoy */
    processStage: oneOf(d.process_stage, LOAN_PROCESS_STAGES, 'recibida'),
    clarifications: Array.isArray(d.clarifications) ? d.clarifications.map(parseClarification).filter(Boolean) : [],
    partial: obj(d.partial) ? {
      maxAmountCents: cents(obj(d.partial)?.max_amount),
      available: obj(d.partial)?.available === true,
    } : null,
  };
}

/** Cuota del detalle (_loan_installments_json). */
export function parseInstallment(v) {
  const row = parseScheduleRow(v);
  const d = obj(v);
  if (!row || !d) return null;
  return {
    ...row,
    status: oneOf(d.status, ['pendiente', 'en_mora', 'pagada'], 'pendiente'),
    paidAt: str(d.paid_at),
    paidAmountCents: cents(d.paid_amount),
    lateDays: int(d.late_days),
    lateInterestCents: cents(d.late_interest) ?? 0,
    receiptCode: str(d.receipt_code),
    lateDaysToday: int(d.late_days_today),
    lateInterestTodayCents: cents(d.late_interest_today),
    payTodayCents: cents(d.pay_today),
    /** V2.23.0 (43): lo abonado a la cuota con pagos parciales (null si nada) */
    partialPaidCents: cents(obj(d.partial)?.total),
  };
}

function parsePlanSide(v) {
  const d = obj(v) ?? {};
  return { installmentCents: cents(d.installment), installments: int(d.installments), principalCents: cents(d.principal) };
}

/** Detalle de un crédito (detalle_prestamo), o null. */
export function parseLoanDetail(v) {
  const base = parseLoan(v);
  const d = obj(v);
  if (!base || !d) return null;
  const rem = obj(d.remaining) ?? {};
  return {
    ...base,
    installments: Array.isArray(d.installments) ? d.installments.map(parseInstallment).filter(Boolean) : [],
    prepayments: Array.isArray(d.prepayments)
      ? d.prepayments.map((p) => {
        const x = obj(p);
        if (!x) return null;
        return {
          amountCents: cents(x.amount),
          reduces: oneOf(x.reduces, PREPAY_OPTIONS, 'cuota'),
          before: parsePlanSide(x.before),
          after: parsePlanSide(x.after),
          createdAt: str(x.created_at),
          receiptCode: str(x.receipt_code),
        };
      }).filter(Boolean)
      : [],
    remaining: {
      installments: int(rem.installments) ?? 0,
      principalCents: cents(rem.principal) ?? 0,
      scheduledCents: cents(rem.scheduled_amount) ?? 0,
    },
    /** V2.23.0 (43): pagos parciales del crédito */
    partialPayments: Array.isArray(d.partial_payments)
      ? d.partial_payments.map((p) => {
        const x = obj(p);
        if (!x || !str(x.receipt_code)) return null;
        return {
          receiptCode: String(x.receipt_code),
          amountCents: cents(x.amount),
          installments: Array.isArray(x.installments) ? x.installments.map(int).filter((n) => n !== null) : [],
          createdAt: str(x.created_at),
          reversed: bool(x.reversed),
        };
      }).filter(Boolean)
      : [],
  };
}

/** Aviso de mis_avisos_prestamos (tipos desconocidos se descartan). */
export function parseLoanNotice(v) {
  const d = obj(v);
  if (!d || !LOAN_NOTICE_TYPES.includes(/** @type {string} */ (d.type)) || !str(d.loan_id)) return null;
  return {
    type: /** @type {string} */ (d.type),
    loanId: String(d.loan_id),
    code: str(d.code) ?? '',
    date: str(d.date) ?? '',
    amountCents: cents(d.amount),
    number: int(d.number),
    lateDays: int(d.late_days),
    lateInterestCents: cents(d.late_interest),
    daysLeft: int(d.days_left),
    installmentCents: cents(d.installment),
    rate: num(d.rate),
    rateEa: num(d.rate_ea),
    /** V2.8.0 (28): mora y versión de la oferta (ofertas) */
    lateRate: num(d.late_rate),
    lateRateEa: num(d.late_rate_ea),
    offerVersion: safeInt(d.offer_version),
    /** V2.11.0 (31): moneda del crédito */
    currency: curOf(d.currency),
  };
}

/** Simulación de un abono a capital (simular_abono_capital), o null. */
export function parsePrepaySim(v) {
  const d = obj(v);
  if (!d || !obj(d.after)) return null;
  return {
    reduces: oneOf(d.reduces, PREPAY_OPTIONS, 'cuota'),
    amountCents: cents(d.amount),
    before: parsePlanSide(d.before),
    after: parsePlanSide(d.after),
    interestSavedCents: cents(d.interest_saved),
    schedule: schedule(d.schedule),
  };
}

/**
 * Resultado de solicitar / cancelar / rechazar oferta: { id, code, status,
 * duplicate } y, en solicitar_prestamo (40), las condiciones cotizadas (terms).
 */
export function parseLoanStatusResult(v) {
  const d = obj(v);
  if (!d || !str(d.id)) return null;
  return {
    id: String(d.id),
    code: str(d.code) ?? '',
    status: oneOf(d.status, LOAN_STATUSES, 'en_estudio'),
    duplicate: bool(d.duplicate),
    terms: parseRequestTerms(d),
    /** V2.21.0 (41): la cotización que tomó la solicitud */
    quote: parseQuote(d.quote),
  };
}

/** Resultado de una operación que mueve dinero: { receiptCode, duplicate } (+ estado del crédito). */
export function parseLoanMoneyResult(v) {
  const d = obj(v);
  if (!d || !str(d.receipt_code)) return null;
  return {
    receiptCode: String(d.receipt_code),
    duplicate: bool(d.duplicate),
    loanStatus: str(d.loan_status) ?? str(d.status),
    amountCents: cents(d.amount),
    /** V2.20.0 (40): lo aplicado a mora, interés y capital (null en un reintento duplicate) */
    applied: parseApplied(d.applied),
  };
}

/**
 * Resultado de pagar_parcial_prestamo (43): comprobante, lo aplicado (mora →
 * interés → capital) y lo que queda debiendo hoy. null sin comprobante.
 */
export function parsePartialResult(v) {
  const d = obj(v);
  if (!d || !str(d.receipt_code)) return null;
  return {
    receiptCode: String(d.receipt_code),
    duplicate: bool(d.duplicate),
    loanStatus: str(d.loan_status),
    amountCents: cents(d.amount),
    applied: parseApplied(d.applied),
    completed: Array.isArray(d.completed) ? d.completed.map(int).filter((n) => n !== null) : [],
    dueTodayAfterCents: cents(d.due_today_after),
  };
}

/** Tramo de mora con su tasa y la usura del periodo (liquidación, 41). */
function parseTramo(v) {
  const d = obj(v);
  if (!d) return null;
  return {
    from: str(d.desde),
    to: str(d.hasta),
    days: int(d.dias) ?? 0,
    contractRate: num(d.tasa_mora_contrato),
    usuryRateEa: num(d.usura_ea),
    usuryMonthly: num(d.usura_mensual),
    appliedRate: num(d.tasa_aplicada),
    amountCents: cents(d.valor),
  };
}

/** Cuota dentro de una liquidación (pago de cuota, total, parcial o condonación). */
function parseLiqItem(v) {
  const d = obj(v);
  if (!d || int(d.numero) === null) return null;
  const fee = obj(d.cargo_mora_usd);
  return {
    number: /** @type {number} */ (int(d.numero)),
    dueDate: str(d.vencimiento),
    lateDays: int(d.dias_mora) ?? int(d.dias) ?? 0,
    principalBaseCents: cents(d.base_capital),
    lateCents: cents(d.mora),
    interestCents: cents(d.interes),
    principalCents: cents(d.capital),
    totalCents: cents(d.total),
    tramos: Array.isArray(d.tramos_mora) ? d.tramos_mora.map(parseTramo).filter(Boolean) : [],
    usdFee: fee ? { fixedCents: cents(fee.fijo), pct: num(fee.pct), graceDays: int(fee.dias_gracia) } : null,
  };
}

/**
 * Liquidación de un crédito (liquidacion_prestamo, V2.21.0 · 41): un evento por
 * desembolso, pago, abono, reestructuración, condonación o reverso con los
 * valores del cálculo que guardó el servidor. La app NO recalcula nada: solo
 * lee los números y los explica con textos propios (es/en). Las fórmulas en
 * español del servidor no se muestran tal cual (se explican traducidas) y el
 * motivo de un reverso (texto del banco) no se lee.
 */
export function parseLiquidation(v) {
  const d = obj(v);
  if (!d || !str(d.code)) return null;
  const events = Array.isArray(d.events) ? d.events : [];
  const usd = curOf(d.currency) === 'USD';
  return {
    code: String(d.code),
    currency: curOf(d.currency),
    events: events.map((e) => {
      const x = obj(e);
      if (!x || !LIQUIDATION_EVENTS.includes(/** @type {string} */ (x.event))) return null;
      const det = obj(x.detail) ?? {};
      const antes = obj(det.antes) ?? {};
      const despues = obj(det.despues) ?? {};
      return {
        id: int(x.id) ?? 0,
        event: /** @type {string} */ (x.event),
        installments: Array.isArray(x.installments) ? x.installments.map(int).filter((n) => n !== null) : [],
        receiptCode: str(x.receipt_code),
        totalCents: cents(x.total),
        createdAt: str(x.created_at),
        reconstructed: bool(x.reconstructed),
        /** 'cliente' | 'banco' | 'sistema' (sin nombres de funcionarios) */
        actor: x.actor === 'cliente' ? 'cliente' : x.actor === 'banco' ? 'banco' : 'sistema',
        rate: num(det.tasa_corriente),
        rateIsApr: det.tasa_corriente_tipo === 'APR' || usd,
        rateEa: num(det.tasa_corriente_ea),
        contractLateRate: num(det.tasa_mora_contrato),
        lateCents: cents(det.mora),
        interestCents: cents(det.interes),
        principalCents: typeof det.capital === 'number' || typeof det.capital === 'string' ? cents(det.capital) : null,
        principalBeforeCents: cents(det.saldo_capital_antes),
        principalAfterCents: cents(det.saldo_capital_despues),
        amountCents: cents(det.monto),
        months: int(det.plazo),
        installmentCents: cents(det.cuota),
        installmentBeforeCents: cents(det.cuota_antes) ?? cents(antes.installment),
        installmentAfterCents: cents(det.cuota_despues) ?? cents(despues.installment),
        monthsBefore: int(antes.months),
        monthsAfter: int(despues.months),
        reduces: det.reduce === 'plazo' ? 'plazo' : det.reduce === 'cuota' ? 'cuota' : null,
        interestSavedCents: cents(det.intereses_ahorrados),
        condonedInterestCents: cents(det.interes_condonado),
        condonedLateCents: cents(det.mora_condonada),
        reversedReceipt: str(det.comprobante_reversado),
        items: Array.isArray(det.cuotas) ? det.cuotas.map(parseLiqItem).filter(Boolean) : [],
      };
    }).filter(Boolean),
  };
}

/** Paz y salvo (paz_y_salvo_prestamo), o null. */
export function parsePazYSalvo(v) {
  const d = obj(v);
  if (!d || !str(d.code) || !str(d.verification_code)) return null;
  return {
    code: String(d.code),
    holderName: str(d.holder_name) ?? '',
    docType: str(d.doc_type),
    docNumberMasked: str(d.doc_number_masked),
    amountCents: cents(d.amount),
    disbursedAt: str(d.disbursed_at),
    paidAt: str(d.paid_at),
    lastPaymentReceipt: str(d.last_payment_receipt),
    totalPaidCents: cents(d.total_paid),
    interestPaidCents: cents(d.interest_paid),
    verificationCode: String(d.verification_code),
    issuedAt: str(d.issued_at),
    /** V2.11.0 (31): moneda del crédito */
    currency: curOf(d.currency),
  };
}

// ---------- Ayudas de presentación (sin reglas de dinero) ----------

/** Tasa en % con coma decimal: 1.8 → "1,80 %". null → "—". */
export function formatRate(rate) {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—';
  return rate.toFixed(2).replace('.', ',') + ' %';
}

/**
 * Código del crédito dentro de la descripción que pone el servidor en los
 * movimientos de créditos ("Pago cuota 2/12 del crédito CR-4F2A9C1B"). Solo
 * con los tipos de crédito (un cliente no puede escribir esa descripción en
 * esos tipos). null si no hay.
 */
export function loanCodeFromDescription(text, kind) {
  if (!['desembolso_prestamo', 'pago_cuota_prestamo', 'pago_total_prestamo', 'abono_capital_prestamo', 'pago_parcial_prestamo'].includes(kind)) return null;
  const m = /\bdel crédito (CR-[0-9A-F]{8})\b/.exec(String(text ?? ''));
  return m ? m[1] : null;
}

/** ¿Es un número de meses de la lista de plazos de settings? */
export function isLoanTerm(months, terms) {
  return Array.isArray(terms) && Number.isInteger(months) && terms.includes(months);
}

/** Plazos de settings.loan_terms (enteros 1–60, sin repetir, ordenados). */
export function parseLoanTerms(v) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.replace(/[{}]/g, '').split(',') : [];
  /** @type {number[]} */
  const out = [];
  for (const x of list) {
    const n = int(typeof x === 'string' ? x.trim() : x);
    if (n !== null && n >= 1 && n <= 60 && !out.includes(n)) out.push(n);
  }
  return out.sort((a, b) => a - b);
}

/** Avisos ordenados: primero lo vencido, luego ofertas por vencer, cuotas por vencer y ofertas. */
export function sortLoanNotices(list) {
  const rank = { cuota_vencida: 0, oferta_por_vencer: 1, cuota_por_vencer: 2, oferta_disponible: 3 };
  return [...list].sort((a, b) => (rank[a.type] ?? 9) - (rank[b.type] ?? 9) || String(a.date).localeCompare(String(b.date)));
}
