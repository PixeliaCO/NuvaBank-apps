// =============================================================
// Global Bank · lib/api/moneyPayload.js  (Paso 7)
// Funciones PURAS (JavaScript estándar, sin React Native ni supabase-js)
// que arman los ARGUMENTOS de las RPC de dinero y leen sus RESPUESTAS sin
// confiar en la forma. Las usa lib/api/index.ts (el único módulo que llama a
// Supabase) y la prueba de punta a punta tests/check-money-rpc.mjs, que
// llama a las funciones REALES de supabase/schema.sql con estos mismos
// argumentos.
//
// Aquí no hay reglas de dinero: el servidor valida dueño, saldo, estado,
// límites y banco abierto. Solo se arman los argumentos con la forma que
// esperan las funciones (nombres p_*, monto en pesos, número sin espacios).
// =============================================================

import { parseReceiptClaim } from './claimPayload.js';
import { parseReceiptCard } from './cardPayload.js';
import { parseLoanPayment } from './loanPayload.js';
import { centsToAmount, currencyOf, normalizeAccountNumber, normalizeDescription, toCents } from '../accounts/core.js';

/**
 * Monto en centavos → p_amount en la moneda de la cuenta (V2.9.0 · 29):
 * centavos / 100 (exacto con dos decimales). Que en COP no lleve centavos lo
 * revisa el formulario (parseAmountInput en COP) y el servidor ("El monto en
 * COP no admite decimales…"). Lanza si no es un entero positivo (error de
 * programación).
 */
function amountParam(cents) {
  const amount = centsToAmount(cents, 'USD');
  if (amount === null) throw new Error('monto inválido');
  return amount;
}

/**
 * Argumentos de transfer(p_from, p_to_number, p_amount, p_description, p_request_id).
 * @param {{ fromId: string, toNumber: string, cents: number, description?: string | null, requestId: string }} op
 */
export function transferArgs(op) {
  return {
    p_from: String(op.fromId),
    p_to_number: normalizeAccountNumber(op.toNumber),
    p_amount: amountParam(op.cents),
    p_description: normalizeDescription(op.description),
    p_request_id: String(op.requestId),
  };
}

/** Tipos de transferencia (V2.25.0 · 45) y de llave Bre-B. */
export const TRANSFER_TYPE_CODES = ['llave', 'otro_banco', 'interna'];
export const BREB_KEY_TYPE_CODES = ['celular', 'correo', 'documento', 'alfanumerica'];   // 47: + alfanumérica

/**
 * Argumentos de transferir(p_from, p_type, p_amount, p_to_number, p_key_type,
 * p_key, p_bank, p_account_number, p_holder, p_description, p_request_id) (45).
 * Solo se envían los datos del tipo elegido (los demás van null); el servidor
 * los normaliza y valida igual.
 * @param {{ fromId: string, type: string, cents: number, toNumber?: string, keyType?: string, key?: string,
 *   bank?: string, accountNumber?: string, holder?: string, description?: string | null, requestId: string }} op
 */
export function transferirArgs(op) {
  const type = TRANSFER_TYPE_CODES.includes(op.type) ? op.type : String(op.type ?? '');
  const t = (v) => (String(v ?? '').trim() || null);
  return {
    p_from: String(op.fromId),
    p_type: type,
    p_amount: amountParam(op.cents),
    p_to_number: type === 'interna' ? normalizeAccountNumber(op.toNumber ?? '') : null,
    p_key_type: type === 'llave' ? t(op.keyType) : null,
    p_key: type === 'llave' ? t(op.key) : null,
    p_bank: type === 'otro_banco' ? t(op.bank) : null,
    p_account_number: type === 'otro_banco' ? t(op.accountNumber) : null,
    p_holder: type === 'interna' ? null : t(op.holder),
    p_description: normalizeDescription(op.description),
    p_request_id: String(op.requestId),
    // 47: tipo de cuenta y documento de quien recibe (otro banco) y guardar en favoritos
    p_account_type: type === 'otro_banco' ? t(op.accountType) : null,
    p_holder_doc_type: type === 'otro_banco' ? t(op.holderDocType) : null,
    p_holder_doc_number: type === 'otro_banco' ? t(op.holderDoc) : null,
    p_save_favorite: type !== 'interna' && op.saveFavorite === true,
    // 48: moneda que recibe, routing (EE. UU.) y, con cambio, la tasa y lo que recibe que se mostraron
    p_dest_currency: type === 'interna' ? null : t(op.destCurrency),
    p_routing_number: type === 'otro_banco' ? t(op.routing) : null,
    p_rate_id: type !== 'interna' && op.quote ? String(op.quote.rateId) : null,
    p_expected_to: type !== 'interna' && op.quote ? amountParam(op.quote.amountToCents) : null,
  };
}

/**
 * Huella de una transferencia por tipo para p_request_id: TODOS los datos
 * (tipo, cuenta, monto, destino normalizado y descripción). Cualquier cambio → otra llave.
 * @param {{ type: string, fromId: string, cents: number | null, toNumber?: string, keyType?: string, key?: string,
 *   bank?: string, accountNumber?: string, holder?: string, description?: string | null,
 *   accountType?: string, holderDocType?: string, holderDoc?: string, destCurrency?: string, routing?: string }} op
 */
export function transferirKey(op) {
  const n = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
  return JSON.stringify(['transferir', n(op.type), n(op.fromId), typeof op.cents === 'number' ? op.cents : null,
    normalizeAccountNumber(op.toNumber ?? ''), n(op.keyType), n(op.key).toLowerCase(), n(op.bank).toUpperCase(),
    n(op.accountNumber).replace(/[ .-]/g, ''), n(op.holder), normalizeDescription(op.description) ?? '',
    // 47: tipo de cuenta y documento (guardar en favoritos no cambia la operación)
    n(op.accountType).toLowerCase(), n(op.holderDocType).toUpperCase(), n(op.holderDoc).replace(/[\s.]/g, '').toUpperCase(),
    // 48 (la tasa no entra: el reintento en duda devuelve el mismo comprobante)
    n(op.destCurrency).toUpperCase(), n(op.routing).replace(/[\s.-]/g, '')]);
}

/** bancos_destino() → [{ code, name, kind: 'banco' | 'billetera' }] (solo nombres, sin logos). */
export function parseBanks(data) {
  return (Array.isArray(data) ? data : []).map((b) => {
    const d = b && typeof b === 'object' ? /** @type {Record<string, unknown>} */ (b) : null;
    if (!d || typeof d.code !== 'string' || typeof d.name !== 'string' || !d.code || !d.name) return null;
    // 48: país del banco y monedas en que recibe
    const country = d.country === 'US' || d.country === 'INTL' ? d.country : 'CO';
    const currencies = Array.isArray(d.currencies) ? d.currencies.filter((c) => c === 'COP' || c === 'USD') : [];
    return { code: d.code, name: d.name, kind: d.kind === 'billetera' ? 'billetera' : 'banco', country,
      currencies: currencies.length ? currencies : (country === 'US' ? ['USD'] : country === 'INTL' ? ['COP', 'USD'] : ['COP']) };
  }).filter(Boolean);
}

/** get_receipt.transfer (45): tipo y destino (llave, cuenta y titular ya ENMASCARADOS por el servidor). */
export function parseReceiptTransfer(v) {
  const d = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d || !TRANSFER_TYPE_CODES.includes(/** @type {string} */ (d.type))) return null;
  const s = (x) => (typeof x === 'string' && x ? x : null);
  return {
    type: /** @type {'llave' | 'otro_banco' | 'interna'} */ (d.type),
    keyType: BREB_KEY_TYPE_CODES.includes(/** @type {string} */ (d.key_type)) ? /** @type {string} */ (d.key_type) : null,
    key: s(d.key), bankCode: s(d.bank_code), bankName: s(d.bank_name), accountNumber: s(d.account_number), holder: s(d.holder),
    // 47 (null en los de antes de la 47)
    accountType: d.account_type === 'ahorros' || d.account_type === 'corriente' ? d.account_type : null,
    holderDocType: s(d.holder_doc_type), holderDoc: s(d.holder_doc),
    // 48: moneda que recibió el destino y routing enmascarado
    destCurrency: d.dest_currency === 'COP' || d.dest_currency === 'USD' ? d.dest_currency : null, routing: s(d.routing),
  };
}

/**
 * mis_favoritos_transferencia() (47) → favoritos del cliente (datos completos: son suyos;
 * la pantalla los muestra enmascarados). Filas raras se descartan.
 */
export function parseFavorites(data) {
  const s = (x) => (typeof x === 'string' && x ? x : null);
  return (Array.isArray(data) ? data : []).map((f) => {
    const d = f && typeof f === 'object' ? /** @type {Record<string, unknown>} */ (f) : null;
    if (!d || typeof d.id !== 'string' || (d.type !== 'llave' && d.type !== 'otro_banco')) return null;
    if (d.type === 'llave' && (!BREB_KEY_TYPE_CODES.includes(/** @type {string} */ (d.key_type)) || !s(d.key))) return null;
    if (d.type === 'otro_banco' && (!s(d.bank_code) || !s(d.account_number))) return null;
    return {
      id: d.id, type: d.type, keyType: d.type === 'llave' ? d.key_type : null, key: s(d.key),
      bankCode: s(d.bank_code), bankName: s(d.bank_name), bankKind: d.bank_kind === 'billetera' ? 'billetera' : 'banco',
      accountType: d.account_type === 'ahorros' || d.account_type === 'corriente' ? d.account_type : null,
      accountNumber: s(d.account_number), holder: s(d.holder), holderDocType: s(d.holder_doc_type), holderDoc: s(d.holder_doc_number),
      // 48
      bankCountry: d.bank_country === 'US' || d.bank_country === 'INTL' ? d.bank_country : 'CO',
      destCurrency: d.dest_currency === 'USD' ? 'USD' : 'COP', routing: s(d.routing_number),
    };
  }).filter(Boolean);
}

/**
 * Argumentos de deposit(...) y withdraw(...): (p_account, p_amount, p_description, p_request_id).
 * Sin descripción el servidor pone "Consignación simulada" o "Retiro simulado".
 * @param {{ accountId: string, cents: number, description?: string | null, requestId: string }} op
 */
export function cashArgs(op) {
  return {
    p_account: String(op.accountId),
    p_amount: amountParam(op.cents),
    p_description: normalizeDescription(op.description),
    p_request_id: String(op.requestId),
  };
}

/**
 * Respuesta de transfer / deposit / withdraw: { receipt_code, duplicate? }.
 * duplicate = true: el servidor ya había procesado ese p_request_id y devuelve
 * el MISMO comprobante (no se cobró dos veces).
 * @param {unknown} data
 * @returns {{ receiptCode: string, duplicate: boolean } | null} null si no trae código
 */
export function parseOperationResult(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : {};
  const code = typeof d.receipt_code === 'string' ? d.receipt_code.trim() : '';
  if (!code) return null;
  return { receiptCode: code, duplicate: d.duplicate === true };
}

/**
 * Respuesta de lookup_account: { number, type, holder, own, can_receive }.
 * holder viene ENMASCARADO por el servidor si la cuenta es de otra persona
 * ("Laura G. D."); si es propia, el nombre completo.
 * @param {unknown} data
 * @returns {{ number: string, type: 'ahorros' | 'corriente', holder: string, own: boolean, canReceive: boolean } | null}
 */
export function parseLookup(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.number !== 'string') return null;
  return {
    number: d.number,
    type: d.type === 'corriente' ? 'corriente' : 'ahorros',
    holder: typeof d.holder === 'string' ? d.holder : '',
    own: d.own === true,
    canReceive: d.can_receive === true,
    // V2.9.0 (29): moneda de la cuenta destino (null si el servidor no la manda)
    currency: d.currency === 'USD' || d.currency === 'COP' ? d.currency : null,
  };
}

/**
 * Destinatario inscrito (add_beneficiary / my_beneficiaries, migración 18):
 * { id, alias, number, holder, type, can_receive, created_at, trusted_at, duplicate? }.
 * number viene completo (lo escribió el cliente; la pantalla lo muestra como
 * ••••1234) y holder ENMASCARADO. trusted_at: desde cuándo ya no aplica el
 * tope a cuentas nuevas.
 * @param {unknown} data
 * @returns {{ id: string, alias: string | null, number: string, holder: string, type: 'ahorros' | 'corriente',
 *   canReceive: boolean, createdAt: string, trustedAt: string, duplicate: boolean } | null}
 */
export function parseBeneficiary(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.id !== 'string' || typeof d.number !== 'string' || !/^[0-9]{10}$/.test(d.number)) return null;
  return {
    id: d.id,
    alias: typeof d.alias === 'string' && d.alias ? d.alias : null,
    number: d.number,
    holder: typeof d.holder === 'string' ? d.holder : '',
    type: d.type === 'corriente' ? 'corriente' : 'ahorros',
    // Migración 22 (B-7): my_beneficiaries devuelve null (no revela si un tercero está
    // bloqueado); solo false explícito (add_beneficiary al inscribir) cuenta como "no puede".
    // V2.5.0 (25, T8): add_beneficiary con duplicate: true también devuelve null (se
    // trata como "puede"; si no puede, transfer lo rechaza con su mensaje)
    canReceive: d.can_receive !== false,
    createdAt: typeof d.created_at === 'string' ? d.created_at : '',
    trustedAt: typeof d.trusted_at === 'string' ? d.trusted_at : '',
    duplicate: d.duplicate === true,
    // V2.16.0 (36): moneda de la cuenta (mis_destinatarios y add_beneficiary); null sin la 36
    currency: d.currency === 'USD' || d.currency === 'COP' ? d.currency : null,
  };
}

/**
 * ¿Ya pasó la espera del destinatario recién inscrito? (solo para informar;
 * el tope lo aplica el servidor en transfer).
 * @param {{ trustedAt: string } | null | undefined} b
 * @param {number} [now] milisegundos (para las pruebas)
 */
export function isTrustedBeneficiary(b, now = Date.now()) {
  if (!b || !b.trustedAt) return false;
  const t = Date.parse(b.trustedAt);
  return Number.isFinite(t) && t <= now;
}

/**
 * Código de retiro sin tarjeta (migración 19): create_withdrawal_code devuelve
 * { id, code, amount, status, expires_at, receipt_code, duplicate } (code solo
 * al crearlo; null en un reintento) y my_withdrawal_codes filas sin el código.
 * @param {unknown} data
 */
export function parseWithdrawalCode(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.id !== 'string') return null;
  const st = d.status;
  return {
    id: d.id,
    code: typeof d.code === 'string' && /^[0-9]{6}$/.test(d.code) ? d.code : null,
    amountCents: toCents(d.amount),
    status: st === 'cobrado' || st === 'vencido' || st === 'cancelado' ? st : 'pendiente',
    expiresAt: typeof d.expires_at === 'string' ? d.expires_at : '',
    createdAt: typeof d.created_at === 'string' ? d.created_at : '',
    accountId: typeof d.account_id === 'string' ? d.account_id : null,
    accountNumber: typeof d.account_number === 'string' ? d.account_number : null,
    receiptCode: typeof d.receipt_code === 'string' && d.receipt_code ? d.receipt_code : null,
    resolveReceipt: typeof d.resolve_receipt === 'string' && d.resolve_receipt ? d.resolve_receipt : null,
    duplicate: d.duplicate === true,
  };
}

/** Reglas de FORMA del retiro sin tarjeta (las aplica el servidor; aquí solo para avisar antes). */
export const CARDLESS_MIN_CENTS = 2000000;      // $ 20.000
export const CARDLESS_STEP_CENTS = 1000000;     // múltiplos de $ 10.000
/** @param {number | null} cents @returns {string | null} clave del error o null */
export function cardlessAmountError(cents) {
  if (cents === null || !Number.isInteger(cents) || cents <= 0) return null;   // lo revisa amountError
  if (cents < CARDLESS_MIN_CENTS) return 'errors.cardlessMin';
  if (cents % CARDLESS_STEP_CENTS !== 0) return 'errors.cardlessMultiple';
  return null;
}

/**
 * Referencia de consignación (migración 20): create_deposit_reference y
 * my_deposit_references → { id, reference, amount, status, expires_at, ... }.
 * @param {unknown} data
 */
export function parseDepositReference(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.id !== 'string' || typeof d.reference !== 'string' || !/^[0-9]{8}$/.test(d.reference)) return null;
  const st = d.status;
  return {
    id: d.id,
    reference: d.reference,
    amountCents: toCents(d.amount),
    status: st === 'consignado' || st === 'vencido' || st === 'cancelado' ? st : 'pendiente',
    expiresAt: typeof d.expires_at === 'string' ? d.expires_at : '',
    accountId: typeof d.account_id === 'string' ? d.account_id : null,
    accountNumber: typeof d.account_number === 'string' ? d.account_number : null,
    receiptCode: typeof d.receipt_code === 'string' && d.receipt_code ? d.receipt_code : null,
    duplicate: d.duplicate === true,
  };
}

/** "12345678" → "1234 5678" (para leerla y dictarla). */
export function groupReference(ref) {
  const v = String(ref ?? '').replace(/\D/g, '');
  return v.length === 8 ? v.slice(0, 4) + ' ' + v.slice(4) : v;
}

/** Reglas de FORMA de la consignación en efectivo (las aplica el servidor). */
export const CASH_DEPOSIT_MIN_CENTS = 1000000;   // $ 10.000
export const CASH_DEPOSIT_STEP_CENTS = 100000;   // múltiplos de $ 1.000
/** @param {number | null} cents @returns {string | null} clave del error o null */
export function cashDepositAmountError(cents) {
  if (cents === null || !Number.isInteger(cents) || cents <= 0) return null;
  if (cents < CASH_DEPOSIT_MIN_CENTS) return 'errors.depositMin';
  if (cents % CASH_DEPOSIT_STEP_CENTS !== 0) return 'errors.depositMultiple';
  return null;
}

/**
 * V2.9.0 (29) · Reglas de FORMA del efectivo POR MONEDA (las aplica el
 * servidor con _min_amount, _withdraw_step y _deposit_step; aquí solo se avisa
 * antes). COP: retiro sin tarjeta desde $ 20.000 en múltiplos de $ 10.000 y
 * consignación desde $ 10.000 en múltiplos de $ 1.000. USD: los de
 * country_settings (demostración: retiro desde USD 20 en múltiplos de 20 y
 * consignación desde USD 10 en dólares enteros).
 * Devuelve { key, params } (los montos ya con formato) o null.
 * @param {'retiro' | 'consignacion'} kind
 * @param {number | null} cents
 * @param {'COP' | 'USD'} currency
 * @param {{ minWithdrawCents?: number | null, withdrawStepCents?: number | null, minDepositCents?: number | null } | null} [limits]
 * @param {(cents: number, currency: string) => string} format
 * @returns {{ key: string, params?: Record<string, string> } | null}
 */
export function cashAmountIssue(kind, cents, currency, limits, format) {
  if (cents === null || !Number.isInteger(cents) || cents <= 0) return null;   // lo revisa amountError
  const usd = currency === 'USD';
  const min = kind === 'retiro'
    ? (usd ? (limits?.minWithdrawCents ?? 2000) : CARDLESS_MIN_CENTS)
    : (usd ? (limits?.minDepositCents ?? 1000) : CASH_DEPOSIT_MIN_CENTS);
  const step = kind === 'retiro'
    ? (usd ? (limits?.withdrawStepCents ?? 2000) : CARDLESS_STEP_CENTS)
    : (usd ? 100 : CASH_DEPOSIT_STEP_CENTS);
  if (cents < min) {
    return { key: kind === 'retiro' ? 'errors.cardlessMinAmount' : 'errors.depositMinAmount', params: { amount: format(min, currency) } };
  }
  if (cents % step !== 0) {
    return { key: kind === 'retiro' ? 'errors.cardlessMultipleOf' : 'errors.depositMultipleOf', params: { amount: format(step, currency) } };
  }
  return null;
}

// =============================================================
// V2.10.0 (30) · Cambio de moneda CO ↔ US
// La tasa la registra el admin; el servidor calcula TODO (diferencial,
// comisión, redondeo, mínimos, máximo de cambios al día, límites). La app
// solo muestra la cotización de simular_conversion ANTES de confirmar y
// devuelve la tasa (p_rate_id) y lo que se recibe (p_expected_to) que se
// mostraron: si cambiaron, el servidor rechaza sin mover dinero.
// =============================================================

/** Número del servidor (number o texto) o null. */
function fxNum(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * tasa_cambio_vigente() → reglas del cambio para informar. available = false
 * si no hay tasa vigente o el admin apagó el cambio de moneda.
 * @param {unknown} data
 */
export function parseFxRate(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d) return null;
  return {
    available: d.available === true,
    enabled: d.enabled !== false,
    rateId: typeof d.rate_id === 'string' ? d.rate_id : null,
    rate: fxNum(d.rate),
    sellRate: fxNum(d.sell_rate),
    buyRate: fxNum(d.buy_rate),
    spreadPct: fxNum(d.spread_pct),
    feePct: fxNum(d.fee_pct),
    minCopCents: d.min_cop == null ? null : toCents(d.min_cop),
    minUsdCents: d.min_usd == null ? null : toCents(d.min_usd),
    maxPerDay: fxNum(d.max_per_day),
    usedToday: fxNum(d.used_today) ?? 0,
    validFrom: typeof d.valid_from === 'string' ? d.valid_from : null,
    validUntil: typeof d.valid_until === 'string' ? d.valid_until : null,
    source: typeof d.source === 'string' ? d.source : null,
    isDemo: d.is_demo === true,
  };
}

/**
 * Argumentos de simular_conversion(p_from, p_to_currency, p_amount, p_amount_is_target).
 * isTarget: el monto es lo que se quiere RECIBIR (en la moneda de destino).
 * @param {{ fromId: string, toCurrency: 'COP' | 'USD', cents: number, isTarget?: boolean }} q
 */
export function fxSimulateArgs(q) {
  return {
    p_from: String(q.fromId),
    p_to_currency: q.toCurrency === 'USD' ? 'USD' : 'COP',
    p_amount: amountParam(q.cents),
    p_amount_is_target: q.isTarget === true,
  };
}

/**
 * Cotización de simular_conversion: lo que sale (monto, comisión y total, en la
 * moneda de origen), lo que se recibe (en la de destino), la tasa usada y su id.
 * null si falta algo esencial (la pantalla no confirma sin cotización completa).
 * @param {unknown} data
 */
export function parseFxQuote(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.rate_id !== 'string') return null;
  const from = d.from_currency, to = d.to_currency;
  if ((from !== 'COP' && from !== 'USD') || (to !== 'COP' && to !== 'USD') || from === to) return null;
  const amountFromCents = toCents(d.amount_from), amountToCents = toCents(d.amount_to);
  const feeCents = toCents(d.fee), totalDebitCents = toCents(d.total_debit);
  if (amountFromCents === null || amountToCents === null || feeCents === null || totalDebitCents === null) return null;
  return {
    fromCurrency: from,
    toCurrency: to,
    amountFromCents,
    feeCents,
    totalDebitCents,
    amountToCents,
    rateId: d.rate_id,
    rate: fxNum(d.rate),
    effectiveRate: fxNum(d.effective_rate),
    spreadPct: fxNum(d.spread_pct),
    feePct: fxNum(d.fee_pct),
    validUntil: typeof d.valid_until === 'string' ? d.valid_until : null,
    isDemo: d.is_demo === true,
    minFromCents: d.min_from == null ? null : toCents(d.min_from),
    minToCents: d.min_to == null ? null : toCents(d.min_to),
    balanceCents: d.balance == null ? null : toCents(d.balance),
  };
}

/**
 * Argumentos de convertir_moneda(p_from, p_to, p_amount, p_rate_id, p_expected_to, p_request_id)
 * (entre cuentas PROPIAS; p_to es el id de la cuenta propia destino).
 * @param {{ fromId: string, toId: string, quote: { amountFromCents: number, amountToCents: number, rateId: string }, requestId: string }} q
 */
export function fxConvertArgs(q) {
  return {
    p_from: String(q.fromId),
    p_to: String(q.toId),
    p_amount: amountParam(q.quote.amountFromCents),
    p_rate_id: String(q.quote.rateId),
    p_expected_to: amountParam(q.quote.amountToCents),
    p_request_id: String(q.requestId),
  };
}

/**
 * Argumentos de transferir_con_cambio(p_from, p_to_number, p_amount, p_rate_id,
 * p_expected_to, p_description, p_request_id) (a una cuenta en OTRA moneda).
 * @param {{ fromId: string, toNumber: string, quote: { amountFromCents: number, amountToCents: number, rateId: string }, description?: string | null, requestId: string }} q
 */
export function fxTransferArgs(q) {
  return {
    p_from: String(q.fromId),
    p_to_number: normalizeAccountNumber(q.toNumber),
    p_amount: amountParam(q.quote.amountFromCents),
    p_rate_id: String(q.quote.rateId),
    p_expected_to: amountParam(q.quote.amountToCents),
    p_description: normalizeDescription(q.description),
    p_request_id: String(q.requestId),
  };
}

/**
 * Respuesta de convertir_moneda / transferir_con_cambio: los DOS comprobantes
 * (receipt_code = la salida, receipt_in = la entrada) y duplicate. null si no
 * trae el de la salida (resultado en duda: se reintenta con la misma llave).
 * @param {unknown} data
 */
export function parseFxResult(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.receipt_code !== 'string' || !d.receipt_code) return null;
  return {
    receiptCode: d.receipt_code,
    receiptIn: typeof d.receipt_in === 'string' && d.receipt_in ? d.receipt_in : null,
    duplicate: d.duplicate === true,
    amountFromCents: toCents(d.amount_from),
    amountToCents: toCents(d.amount_to),
  };
}

/** Tipos de operación que puede devolver get_receipt. */
export const RECEIPT_KINDS = ['transferencia', 'consignacion', 'retiro', 'abono_admin', 'debito_admin', 'reverso', 'devolucion_retiro',
  // Créditos (V2.6.0 · 26)
  'desembolso_prestamo', 'pago_cuota_prestamo', 'pago_total_prestamo', 'abono_capital_prestamo',
  // V2.22.0 (42): tarjeta de crédito · V2.23.0 (43): pago parcial de un crédito
  'compra_tarjeta', 'avance_tarjeta', 'pago_tarjeta', 'pago_parcial_prestamo',
  // V2.24.0 (44): cobro de la tarjeta (costo, retiro, otra red o cuota de manejo)
  'cargo_tarjeta'];

/**
 * Respuesta de get_receipt (el cliente ve su lado completo y el otro
 * enmascarado; las cuentas del sistema llegan sin número).
 * @param {unknown} data
 */
export function parseReceipt(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d || typeof d.receipt_code !== 'string' || !d.receipt_code) return null;
  const str = (v) => (typeof v === 'string' && v ? v : null);
  const kind = typeof d.kind === 'string' && RECEIPT_KINDS.includes(d.kind) ? d.kind : 'otro';
  const dir = d.direction;
  return {
    code: d.receipt_code,
    kind,
    amountCents: toCents(d.amount),
    description: str(d.description),
    createdAt: typeof d.created_at === 'string' ? d.created_at : '',
    /** out: salió de una cuenta propia · in: entró · both: entre cuentas propias */
    direction: dir === 'out' || dir === 'in' || dir === 'both' ? dir : 'admin',
    fromNumber: str(d.from_number),
    fromName: str(d.from_name),
    toNumber: str(d.to_number),
    toName: str(d.to_name),
    fromBalanceAfterCents: d.from_balance_after == null ? null : toCents(d.from_balance_after),
    toBalanceAfterCents: d.to_balance_after == null ? null : toCents(d.to_balance_after),
    reversalOf: str(d.reversal_of),
    reversedBy: str(d.reversed_by),
    // V2.7.0 (27): reclamo abierto (o el último) sobre este comprobante, o null
    claim: parseReceiptClaim(d.claim),
    // V2.9.0 (29): moneda del movimiento (antes de la 29, todo era COP)
    currency: currencyOf(d.currency),
    // V2.10.0 (30): datos del cambio de moneda si es parte de uno, o null
    fx: parseReceiptFx(d.fx),
    // V2.20.0 (40): desglose de un pago de crédito (mora → interés → capital), o null
    loanPayment: parseLoanPayment(d.loan_payment),
    // V2.22.0 (42): compra, avance o pago de la tarjeta de crédito, o null
    card: parseReceiptCard(d.card),
    // V2.25.0 (45): tipo de transferencia y destino (enmascarado), o null
    transfer: parseReceiptTransfer(d.transfer),
  };
}

/**
 * Datos del cambio de moneda de un comprobante (get_receipt.fx, V2.10.0 · 30):
 * cada cambio son DOS movimientos (uno por moneda); `leg` dice cuál es este y
 * `otherReceipt` el comprobante del otro (solo para quien hizo el cambio). Lo
 * que sale (monto, comisión y total) va en la moneda de origen y lo que se
 * recibe en la de destino. null si no es un cambio o la forma no es válida.
 * @param {unknown} data
 */
export function parseReceiptFx(data) {
  const d = data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null;
  if (!d) return null;
  const from = d.from_currency, to = d.to_currency;
  if ((from !== 'COP' && from !== 'USD') || (to !== 'COP' && to !== 'USD') || from === to) return null;
  const str = (v) => (typeof v === 'string' && v ? v : null);
  const num = (v) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  return {
    kind: d.kind === 'transferencia' ? 'transferencia' : 'conversion',
    leg: d.leg === 'in' ? 'in' : 'out',
    fromCurrency: from,
    toCurrency: to,
    amountFromCents: toCents(d.amount_from),
    feeCents: toCents(d.fee),
    totalDebitCents: toCents(d.total_debit),
    amountToCents: toCents(d.amount_to),
    rate: num(d.rate),
    spreadPct: num(d.spread_pct),
    feePct: num(d.fee_pct),
    effectiveRate: num(d.effective_rate),
    senderNumber: str(d.sender_number),
    senderName: str(d.sender_name),
    recipientNumber: str(d.recipient_number),
    recipientName: str(d.recipient_name),
    otherReceipt: str(d.other_receipt),
  };
}

// ---------- Historial de movimientos (Paso 8) ----------

/** Máximo de filas por página que acepta my_movements (el servidor recorta a 500). */
export const MOVEMENTS_LIMIT_MAX = 500;

/**
 * Argumentos de my_movements(p_account, p_limit, p_offset).
 * accountId null = todas las cuentas propias (el servidor filtra por dueño:
 * con una cuenta ajena simplemente no devuelve filas).
 * @param {{ accountId?: string | null, limit: number, offset: number }} q
 */
export function movementsArgs(q) {
  const limit = Number.isInteger(q.limit) ? Math.min(Math.max(q.limit, 1), MOVEMENTS_LIMIT_MAX) : 30;
  const offset = Number.isInteger(q.offset) && q.offset > 0 ? q.offset : 0;
  return { p_account: q.accountId ? String(q.accountId) : null, p_limit: limit, p_offset: offset };
}

/**
 * Una fila de my_movements:
 * { tx_id, receipt_code, kind, direction ('in' | 'out'), amount, account_number,
 *   counterparty_number (ya "••••1234", o null si es una cuenta del sistema),
 *   counterparty_name (enmascarado; el nombre del sistema en español si es del sistema),
 *   balance_after, description, reversed, created_at }.
 * Se lee sin confiar en la forma: lo que no tenga código de comprobante se descarta.
 * @param {unknown} row
 */
export function parseMovement(row) {
  const d = row && typeof row === 'object' ? /** @type {Record<string, unknown>} */ (row) : null;
  if (!d || typeof d.receipt_code !== 'string' || !d.receipt_code) return null;
  const str = (v) => (typeof v === 'string' && v ? v : null);
  return {
    txId: str(d.tx_id) ?? d.receipt_code,
    receiptCode: d.receipt_code,
    kind: typeof d.kind === 'string' && RECEIPT_KINDS.includes(d.kind) ? d.kind : 'otro',
    direction: d.direction === 'out' ? 'out' : 'in',
    amountCents: toCents(d.amount),
    accountNumber: str(d.account_number),
    counterpartyNumber: str(d.counterparty_number),
    counterpartyName: str(d.counterparty_name),
    /** null cuando el servidor no da el saldo (no se calcula en el celular) */
    balanceAfterCents: d.balance_after == null ? null : toCents(d.balance_after),
    description: str(d.description),
    reversed: d.reversed === true,
    createdAt: typeof d.created_at === 'string' ? d.created_at : '',
    // V2.9.0 (29): my_movements no trae la moneda; la pantalla usa la de la
    // cuenta propia (accountNumber). Si algún día la trae, se usa esa.
    currency: d.currency === 'USD' || d.currency === 'COP' ? d.currency : null,
  };
}

/**
 * Llave única de una fila: una transferencia entre cuentas propias aparece DOS
 * veces (la salida de una y la entrada de la otra) con el mismo tx_id.
 * @param {{ txId: string, direction: string, accountNumber: string | null }} m
 */
export function movementKey(m) {
  return `${m.txId}|${m.direction}|${m.accountNumber ?? ''}`;
}

/**
 * Junta una página nueva con lo ya cargado sin repetir filas. Con p_offset, si
 * entra un movimiento nuevo mientras se pagina, la página siguiente repite la
 * última fila: aquí se descarta. El orden es el del servidor (más reciente primero).
 * @template {{ txId: string, direction: string, accountNumber: string | null }} M
 * @param {M[]} current
 * @param {M[]} page
 * @returns {M[]}
 */
export function mergeMovements(current, page) {
  const seen = new Set(current.map(movementKey));
  const out = current.slice();
  for (const m of page) {
    const k = movementKey(m);
    if (!seen.has(k)) { seen.add(k); out.push(m); }
  }
  return out;
}

/**
 * Filtros por tipo del historial. my_movements NO filtra por tipo: el filtro se
 * aplica en el celular sobre las filas ya traídas (solo cambia qué se muestra;
 * nunca saldos ni dinero). Las devoluciones de retiro van con los retiros y el
 * abono y débito del administrador juntos.
 */
export const MOVEMENT_KIND_FILTERS = ['all', 'transferencia', 'consignacion', 'retiro', 'admin', 'reverso', 'credito'];

/** @param {{ kind: string }} m @param {string} filter */
export function matchesKindFilter(m, filter) {
  switch (filter) {
    case 'all': return true;
    case 'retiro': return m.kind === 'retiro' || m.kind === 'devolucion_retiro';
    case 'admin': return m.kind === 'abono_admin' || m.kind === 'debito_admin';
    // Créditos (V2.6.0): desembolso, pago de cuota, pago total y abono a capital
    // V2.23.0 (43): también el pago parcial; V2.22.0 (42): el avance y el pago de la tarjeta de crédito
    case 'credito': return m.kind === 'desembolso_prestamo' || m.kind === 'pago_cuota_prestamo'
      || m.kind === 'pago_total_prestamo' || m.kind === 'abono_capital_prestamo' || m.kind === 'pago_parcial_prestamo'
      || m.kind === 'avance_tarjeta' || m.kind === 'pago_tarjeta';
    case 'transferencia': case 'consignacion': case 'reverso': return m.kind === filter;
    default: return true;
  }
}

/**
 * ¿Hay que pedir otra página automáticamente? Con un filtro por tipo, las
 * páginas pueden traer pocas filas que coincidan: se sigue pidiendo hasta
 * tener `target` filas visibles, hasta que el servidor no tenga más o hasta
 * `maxPages` páginas en esta ronda (luego el cliente decide con "Cargar más",
 * así una cuenta con miles de movimientos no descarga todo de una vez).
 * @param {{ visible: number, target: number, exhausted: boolean, pagesThisRound: number, maxPages: number }} s
 */
export function shouldAutoLoadMore(s) {
  return !s.exhausted && s.visible < s.target && s.pagesThisRound < s.maxPages;
}
