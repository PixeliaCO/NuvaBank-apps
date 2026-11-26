// =============================================================
// Global Bank · lib/receipts/receiptLayout.ts  (Paso 8.5)
// ESTRUCTURA del comprobante, la misma para la pantalla, el PDF y el texto
// compartido. El cliente pidió la información y el ORDEN de un comprobante
// de banca digital colombiana, pero con la identidad propia de Global Bank
// (sus colores, su logo y sus textos). Para TODOS los tipos, en este orden:
//   1. título con ícono y color (verde entradas, rojo coral salidas);
//   2. "Para" / "De": titular de la otra parte;
//   3. "¿Cuánto?";
//   4. "Cuenta destino" / "Cuenta de origen": ••••1234;
//   5. "¿De qué banco?" (solo lo recibido): Global Bank;
//   6. "Fecha": "09 de noviembre de 2026 a las 2:18 p. m. (GMT-5)";
//   7. "Referencia": el código GB…;
//   8. "¿De dónde salió la plata?" (cuenta propia con alias y ••••1234) y, en
//      los pagos de créditos o lo recibido, "¿A dónde llegó la plata?";
//   9. "Nota" (descripción);
//  V2.10.0 (30): si el movimiento es parte de un CAMBIO DE MONEDA, después de
//  "¿Cuánto?" van la tasa usada, la comisión, el total debitado y lo que se
//  recibe (cada monto en su moneda), y la otra parte es quien envió o recibió
//  (no la Posición de cambio del banco). Todos los montos llevan su moneda ISO
//  ("COP 1.250.000" / "USD 1.250,50", V2.9.0 · 29).
//  V2.20.0 (40): en un PAGO DE CRÉDITO (get_receipt.loan_payment), después de
//  "¿Cuánto?" va el desglose del servidor en el orden en que se aplicó: cuota(s)
//  pagada(s), días de mora, tasa de mora (COP), mora (o cargo por mora en USD),
//  intereses, capital, total y "Mora → intereses → capital". Son datos del
//  propio crédito (no de terceros ni saldos): van igual en pantalla, PDF y texto.
//  V2.23.0 (43): el PAGO PARCIAL ("Pagar otro valor") lleva el mismo desglose
//  con las cuotas abonadas y cuáles quedaron pagadas del todo.
//  V2.22.0 (42): TARJETA DE CRÉDITO (get_receipt.card): identificador TC-… (nunca
//  un número tipo PAN), comercio de la compra simulada, tipo de pago y lo
//  aplicado (mora → interés → cargos → capital); el saldo de la tarjeta y el
//  cupo disponible después, SOLO en pantalla (como los saldos de las cuentas).
//  10. QR verificable (lo dibuja la pantalla / el PDF con qrText);
//  12. aviso "Comprobante de simulación · Sin validez financiera".
//  (11 = compartir y PDF, en la pantalla.)
//
// Enmascarado:
//  - Los terceros SIEMPRE enmascarados (ya vienen así del servidor y aquí
//    nunca se desenmascaran). Los números de cuenta salen siempre ••••1234.
//  - mode 'screen' y 'pdf': el nombre propio va completo (M-1 del Paso 8: el
//    PDF sirve como prueba de pago).
//  - mode 'share' (texto, B-3 del Paso 7): también el nombre propio va
//    enmascarado ("Laura G. D."); los nombres de las cuentas del sistema no
//    son personas y se dejan.
//  - Los saldos después SOLO en la pantalla (M-1: nunca salen del celular).
//
// Sin React Native: lo prueba tests/check-receipt-layout.mjs.
// =============================================================

import { formatMoney, formatRate, maskName, maskNumber } from '../accounts/core.js';
import { accountName, descriptionText, partyName, receiptTitle } from '../accounts/labels';
import type { Account, Receipt } from '../api';
import { formatRate as formatPct, loanCodeFromDescription } from '../api/loanPayload.js';
import type { Translate } from '../errors';
import type { Lang } from '../i18n';
import { channelLabel, feeItemText } from '../cards/labels';
import { receiptQrText } from './receiptQr.js';

export type ReceiptMode = 'screen' | 'pdf' | 'share';
export type ReceiptTone = 'in' | 'out' | 'neutral';
export type ReceiptIconName = 'send' | 'receive' | 'swap' | 'loan' | 'card' | 'cash' | 'atm' | 'bank' | 'reverse';

export type ReceiptRowId =
  | 'party' | 'amount' | 'counterAccount' | 'bank' | 'date' | 'reference' | 'source' | 'target' | 'note'
  | 'balance' | 'balanceFrom' | 'balanceTo' | 'reversalOf' | 'reversedBy'
  | 'fxRate' | 'fxFee' | 'fxTotal' | 'fxReceived' | 'fxSent' | 'fxOther'
  | 'loanInstallments' | 'loanLateDays' | 'loanLateRate' | 'loanLate' | 'loanInterest' | 'loanPrincipal'
  | 'loanTotal' | 'loanOrder' | 'loanCompleted'
  | 'cardCode' | 'cardMerchant' | 'cardPayKind' | 'cardLate' | 'cardInterest' | 'cardFees' | 'cardPrincipal'
  | 'cardOrder' | 'cardBalanceAfter' | 'cardAvailableAfter'
  // V2.24.0 (44): canal del avance, cobros (con su comprobante), tipo del cobro y avance ligado
  | 'cardChannel' | 'cardFeeItem' | 'cardFeesTotal' | 'cardFeeKind' | 'cardRelated'
  // V2.25.0 (45): tipo de transferencia y destino externo
  | 'transferType' | 'transferKey' | 'transferBank' | 'transferAccount' | 'transferAccountType' | 'transferHolderDoc'
  | 'transferRouting' | 'transferDestCurrency';

/** Tipo de transferencia en texto claro (45). */
export function transferTypeLabel(type: string | null | undefined, t: Translate): string {
  return type === 'llave' ? t('transfers.typeKey') : type === 'otro_banco' ? t('transfers.typeBank') : t('transfers.typeInternal');
}

/** Tipo de llave Bre-B (45). */
export function keyTypeLabel(type: string | null | undefined, t: Translate): string {
  if (type === 'alfanumerica') return t('transfers.keyAlnum');   // 47
  return type === 'correo' ? t('transfers.keyEmail') : type === 'documento' ? t('transfers.keyDocument') : t('transfers.keyPhone');
}

export type ReceiptRow = { id: ReceiptRowId; label: string; value: string; sub?: string };

export type ReceiptLayout = {
  title: string;
  tone: ReceiptTone;
  icon: ReceiptIconName;
  /** Monto con signo ("− $ 250.000"; entre cuentas propias, sin signo) */
  amountText: string;
  rows: ReceiptRow[];
  /** Texto del QR ("globalbank://comprobante/GB…") o null si el código no tiene la forma real */
  qrText: string | null;
  simulation: string;
};

type OwnAccount = Pick<Account, 'number' | 'alias' | 'type'>;

const LOAN_KINDS = ['desembolso_prestamo', 'pago_cuota_prestamo', 'pago_total_prestamo', 'abono_capital_prestamo', 'pago_parcial_prestamo'];
const LOAN_PAYMENTS = ['pago_cuota_prestamo', 'pago_total_prestamo', 'abono_capital_prestamo', 'pago_parcial_prestamo'];
const CARD_KINDS = ['compra_tarjeta', 'avance_tarjeta', 'pago_tarjeta', 'cargo_tarjeta'];

/** Signo del monto para el cliente: − si salió, + si entró (entre cuentas propias, sin signo). */
export function amountSign(direction: string): string {
  return direction === 'out' ? '−' : direction === 'in' ? '+' : '';
}

/** Número que se muestra o sale del celular: siempre "••••1234" (el ajeno ya viene así). */
export function shownNumber(n: string | null): string {
  if (!n) return '';
  return /^\d{10}$/.test(n) ? maskNumber(n) : n;
}

/** Tono (color) del comprobante: verde lo que entra, rojo coral lo que sale. */
export function receiptTone(direction: string): ReceiptTone {
  return direction === 'in' ? 'in' : direction === 'out' ? 'out' : 'neutral';
}

/** Ícono del comprobante según el tipo y el sentido. */
export function receiptIcon(kind: string, direction: string, description: string | null): ReceiptIconName {
  if (LOAN_KINDS.includes(kind)) return 'loan';
  if (CARD_KINDS.includes(kind)) return 'card';
  switch (kind) {
    case 'transferencia': return direction === 'both' ? 'swap' : direction === 'in' ? 'receive' : 'send';
    case 'retiro': return description && description.startsWith('Retiro sin tarjeta') ? 'atm' : 'cash';
    case 'consignacion': return 'cash';
    case 'abono_admin': case 'debito_admin': return 'bank';
    case 'reverso': case 'devolucion_retiro': return 'reverse';
    default: return direction === 'in' ? 'receive' : 'send';
  }
}

/**
 * Fecha del comprobante en la zona del celular, con la zona:
 * "09 de noviembre de 2026 a las 2:18 p. m. (GMT-5)" ·
 * "November 09, 2026 at 2:18 PM (GMT-5)". '' si la fecha no es válida.
 */
export function formatReceiptDate(iso: string, lang: Lang, t: Translate): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const locale = lang === 'en' ? 'en-US' : 'es-CO';
  try {
    const date = d.toLocaleDateString(locale, { day: '2-digit', month: 'long', year: 'numeric' });
    const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    let zone = '';
    try {
      zone = new Intl.DateTimeFormat(locale, { timeZoneName: 'short' })
        .formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch {
      zone = '';
    }
    if (!zone) zone = utcOffset(d);
    return t('receipt.dateAt', { date, time, zone });
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} (${utcOffset(d)})`;
  }
}

function utcOffset(d: Date): string {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
  const mm = String(Math.abs(off) % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

/** Cuotas pagadas: "3" · "3, 4 y 5" → "3–5" si son seguidas (solo formato). */
function installmentList(n: number[]): string {
  if (n.length <= 1) return n.map(String).join('');
  const seguidas = n.every((x, i) => i === 0 || x === n[i - 1] + 1);
  return seguidas ? `${n[0]}–${n[n.length - 1]}` : n.join(', ');
}

/** Cuenta propia con su alias: "Ahorros viaje ••••1234" (sin la lista, "Tu cuenta ••••1234"). */
function ownAccountText(number: string | null, own: OwnAccount[], t: Translate): string {
  if (!number) return '';
  const acc = own.find((a) => a.number === number);
  const masked = shownNumber(number);
  return acc ? `${accountName(acc, t)} · ${masked}` : t('receipt.yourAccount', { number: masked });
}

/**
 * Arma el comprobante en el orden de banco real. r = respuesta de get_receipt
 * (lado propio completo, el otro enmascarado por el servidor).
 */
export function receiptLayout(
  r: Receipt,
  t: Translate,
  lang: Lang,
  opts: { mode: ReceiptMode; ownAccounts?: OwnAccount[] },
): ReceiptLayout {
  const mode = opts.mode;
  const own = opts.ownAccounts ?? [];
  const dir = r.direction;
  const cur = r.currency;
  const amount = formatMoney(r.amountCents, cur, lang);
  const fx = r.fx;
  const sign = amountSign(dir);
  const loanCode = loanCodeFromDescription(r.description, r.kind);

  // Lado propio y lado de la otra parte. Entre cuentas propias ('both') la
  // "otra parte" es la cuenta destino (también propia).
  const counterIsTo = dir !== 'in';
  // En un cambio de moneda la otra parte es la persona (o la cuenta propia) que
  // recibió o envió, no la Posición de cambio del banco
  const counterName = fx ? (fx.leg === 'out' ? fx.recipientName : fx.senderName) : (counterIsTo ? r.toName : r.fromName);
  const counterNumber = fx ? (fx.leg === 'out' ? fx.recipientNumber : fx.senderNumber) : (counterIsTo ? r.toNumber : r.fromNumber);
  const counterSystem = !!counterName && !counterNumber;   // cuenta del sistema (sin número)
  const ownNumber = dir === 'in' ? r.toNumber : r.fromNumber;
  // Titular propio debajo de su cuenta (prueba de pago en la pantalla y el PDF;
  // enmascarado en el texto compartido, B-3)
  const ownHolderRaw = (dir === 'in' ? r.toName : r.fromName) ?? '';
  const ownHolder = mode === 'share' ? maskName(ownHolderRaw) : ownHolderRaw;
  const ownRow = (id: ReceiptRowId, label: string, number: string | null, holder: string): ReceiptRow | null => {
    const value = ownAccountText(number, own, t);
    return value ? { id, label, value, ...(holder ? { sub: holder } : {}) } : null;
  };

  // Nombre de la otra parte: el del sistema traducido; el de una persona tal
  // cual (enmascarado por el servidor si es de otro). En texto compartido (B-3)
  // también el propio se enmascara.
  let party = partyName(counterName, counterNumber, t);
  const counterIsOwn = dir === 'both';
  if (mode === 'share' && !counterSystem && party) party = maskName(party);
  if (!counterIsOwn && !counterSystem && party && /^\d{10}$/.test(counterNumber ?? '')) {
    // Nunca debería pasar (el servidor enmascara al tercero), pero si el
    // número llegara completo, el nombre se enmascara igual
    party = maskName(party);
  }

  const rows: ReceiptRow[] = [];
  // V2.25.0 (45): transferencia por llave Bre-B o a otro banco (salida externa
  // simulada): la otra parte es el destino (enmascarado por el servidor), no la
  // cuenta del sistema "Salidas externas"
  const tr = r.transfer && r.transfer.type !== 'interna' ? r.transfer : null;
  if (tr) {
    const holder = tr.holder ? (mode === 'share' ? maskName(tr.holder) : tr.holder) : '';
    party = holder || (tr.type === 'llave' ? t('transfers.brebKey') : tr.bankName ?? '');
  }
  // 2. Para / De
  if (party) rows.push({ id: 'party', label: dir === 'in' ? t('receipt.labelFrom') : t('receipt.labelTo'), value: party });
  // 3. ¿Cuánto?
  rows.push({ id: 'amount', label: t('receipt.labelHowMuch'), value: amount });
  // El tipo se muestra solo en las externas (la interna conserva el comprobante de siempre)
  if (tr && r.kind === 'transferencia') {
    rows.push({ id: 'transferType', label: t('transfers.typeRow'), value: transferTypeLabel(tr.type, t) });
    if (tr.type === 'llave') {
      rows.push({ id: 'transferKey', label: t('transfers.keyRow', { type: keyTypeLabel(tr.keyType, t) }), value: tr.key ?? '' });
    } else if (tr) {
      rows.push({ id: 'transferBank', label: t('transfers.bankRow'), value: tr.bankName ?? '' });
      rows.push({ id: 'transferAccount', label: t('transfers.accountRow'), value: tr.accountNumber ?? '' });
      // 47: tipo de cuenta y documento de quien recibe (enmascarado por el servidor)
      if (tr.accountType) {
        rows.push({ id: 'transferAccountType', label: t('transfers.accountTypeRow'),
          value: tr.accountType === 'corriente' ? t('transfers.accChecking') : t('transfers.accSavings') });
      }
      // 48: routing number (enmascarado) y moneda que recibió
      if (tr.routing) rows.push({ id: 'transferRouting', label: t('transfers.routingRow'), value: tr.routing });
      if (tr.destCurrency) rows.push({ id: 'transferDestCurrency', label: t('transfers.destCurrencyRow'), value: tr.destCurrency });
      if (tr.holderDoc) {
        rows.push({ id: 'transferHolderDoc', label: t('transfers.holderDocRow'), value: `${tr.holderDocType ?? ''} ${tr.holderDoc}`.trim() });
      }
    }
  }
  // 3b. Cambio de moneda (V2.10.0 · 30): tasa, comisión, total y lo que recibe
  if (fx) {
    const rate = formatRate(fx.effectiveRate ?? fx.rate, lang);
    if (rate) rows.push({ id: 'fxRate', label: t('receipt.fxRate'), value: rate });
    if (fx.leg === 'out') {
      rows.push({ id: 'fxFee', label: t('receipt.fxFee'), value: formatMoney(fx.feeCents ?? 0, fx.fromCurrency, lang) });
      rows.push({ id: 'fxTotal', label: t('receipt.fxTotal'), value: formatMoney(fx.totalDebitCents, fx.fromCurrency, lang) });
      rows.push({ id: 'fxReceived', label: t('receipt.fxReceived'), value: formatMoney(fx.amountToCents, fx.toCurrency, lang) });
    } else {
      rows.push({ id: 'fxSent', label: t('receipt.fxSent'), value: formatMoney(fx.amountFromCents, fx.fromCurrency, lang) });
    }
  }
  // 3c. Pago de un crédito (V2.20.0 · 40): desglose mora → interés → capital
  const lp = r.loanPayment;
  if (lp) {
    const m = (c: number | null) => formatMoney(c, lp.currency, lang);
    if (lp.kind === 'parcial') {
      // V2.23.0 (43): cuotas abonadas y las que quedaron pagadas del todo
      rows.push({
        id: 'loanInstallments', label: t('receipt.loanPartialInstallments'),
        value: lp.installments.length ? t('receipt.loanInstallmentValue', { list: installmentList(lp.installments), total: lp.installmentsTotal ?? '' }) : '',
      });
      const done = lp.items.filter((i) => i.completed).map((i) => i.number);
      rows.push({ id: 'loanCompleted', label: t('receipt.loanPartialCompleted'), value: done.length ? installmentList(done) : t('receipt.loanPartialNone') });
    } else if (lp.kind === 'total') {
      rows.push({ id: 'loanInstallments', label: t('receipt.loanPayoffKind'), value: lp.installments.length ? t('receipt.loanInstallmentValue', { list: installmentList(lp.installments), total: lp.installmentsTotal ?? '' }) : '' });
    } else if (lp.installments.length) {
      rows.push({
        id: 'loanInstallments',
        label: lp.installments.length > 1 ? t('receipt.loanInstallments') : t('receipt.loanInstallment'),
        value: t('receipt.loanInstallmentValue', { list: installmentList(lp.installments), total: lp.installmentsTotal ?? '' }),
      });
    }
    rows.push({ id: 'loanLateDays', label: t('receipt.loanLateDays'), value: t('receipt.loanLateDaysValue', { days: lp.lateDays }) });
    const usd = lp.currency === 'USD';
    if (!usd && lp.lateRate !== null) {
      rows.push({ id: 'loanLateRate', label: t('receipt.loanLateRate'), value: t('receipt.loanLateRateValue', { rate: formatPct(lp.lateRate), ea: formatPct(lp.lateRateEa) }) });
    }
    rows.push({ id: 'loanLate', label: usd ? t('receipt.loanLateFee') : t('receipt.loanLate'), value: m(lp.lateInterestCents) });
    rows.push({ id: 'loanInterest', label: t('receipt.loanInterest'), value: m(lp.interestCents) });
    rows.push({ id: 'loanPrincipal', label: t('receipt.loanPrincipal'), value: m(lp.principalCents) });
    rows.push({ id: 'loanTotal', label: t('receipt.loanTotal'), value: m(lp.totalCents) });
    rows.push({ id: 'loanOrder', label: t('receipt.loanOrder'), value: t('receipt.loanOrderValue') });
  }
  // 3d. Tarjeta de crédito (V2.22.0 · 42): identificador, comercio y lo aplicado
  const cd = r.card;
  if (cd) {
    const m = (c: number | null) => formatMoney(c, cd.currency, lang);
    rows.push({ id: 'cardCode', label: t('receipt.cardCode'), value: cd.code });
    if (cd.kind === 'compra' && cd.merchant) rows.push({ id: 'cardMerchant', label: t('receipt.cardMerchant'), value: cd.merchant });
    if (cd.kind === 'pago') {
      const pk = cd.payKind === 'minimo' ? t('receipt.cardPayMin') : cd.payKind === 'total' ? t('receipt.cardPayTotal') : t('receipt.cardPayOther');
      rows.push({ id: 'cardPayKind', label: t('receipt.cardPayKind'), value: pk });
      rows.push({ id: 'cardLate', label: t('receipt.cardLate'), value: m(cd.applied.lateInterestCents) });
      rows.push({ id: 'cardInterest', label: t('receipt.cardInterest'), value: m(cd.applied.interestCents) });
      rows.push({ id: 'cardFees', label: t('receipt.cardFees'), value: m(cd.applied.feesCents) });
      rows.push({ id: 'cardPrincipal', label: t('receipt.cardPrincipal'), value: m(cd.applied.principalCents) });
      rows.push({ id: 'cardOrder', label: t('receipt.loanOrder'), value: t('receipt.cardOrderValue') });
    }
    // 44: avance por canal con sus cobros (cada uno con su comprobante); un cobro con su tipo y el avance ligado
    if (cd.kind === 'avance' && cd.channel) rows.push({ id: 'cardChannel', label: t('receipt.cardChannel'), value: channelLabel(cd.channel, t) });
    if (cd.kind === 'cargo') {
      rows.push({ id: 'cardFeeKind', label: t('receipt.cardFeeKind'), value: feeItemText({ kind: cd.feeKind ?? '', detail: cd.feeDetail }, t) });
      if (cd.relatedReceipt) rows.push({ id: 'cardRelated', label: t('receipt.cardRelated'), value: cd.relatedReceipt });
    } else if (cd.fees.length) {
      for (const f of cd.fees) {
        rows.push({ id: 'cardFeeItem', label: feeItemText(f, t), value: m(f.amountCents), ...(f.receiptCode ? { sub: f.receiptCode } : {}) });
      }
      rows.push({ id: 'cardFeesTotal', label: t('receipt.cardFeesTotal'), value: m(cd.feesTotalCents) });
    }
  }
  // 4. Cuenta destino / de origen (las cuentas del sistema no tienen número)
  if (counterNumber) {
    rows.push({
      id: 'counterAccount',
      label: dir === 'in' ? t('receipt.labelSourceAccount') : t('receipt.labelTargetAccount'),
      value: shownNumber(counterNumber),
    });
  }
  // 5. ¿De qué banco? (solo lo recibido)
  if (dir === 'in') rows.push({ id: 'bank', label: t('receipt.labelBank'), value: t('common.appName') });
  // 6. Fecha
  const date = formatReceiptDate(r.createdAt, lang, t);
  if (date) rows.push({ id: 'date', label: t('receipt.labelDate'), value: date });
  // 7. Referencia
  rows.push({ id: 'reference', label: t('receipt.labelReference'), value: r.code });
  // 8. ¿De dónde salió la plata? / ¿A dónde llegó la plata?
  const loanSide = loanCode ? `${t('receipt.systemLoans')} · ${t('receipt.loanRef', { code: loanCode })}` : t('receipt.systemLoans');
  const cardSide = cd ? `${t('receipt.cardSide')} · ${cd.code}` : t('receipt.cardSide');
  if (dir === 'in') {
    if (LOAN_KINDS.includes(r.kind)) rows.push({ id: 'source', label: t('receipt.labelMoneyFrom'), value: loanSide });
    if (r.kind === 'avance_tarjeta') rows.push({ id: 'source', label: t('receipt.labelMoneyFrom'), value: cardSide });
    const target = ownRow('target', t('receipt.labelMoneyTo'), ownNumber, ownHolder);
    if (target) rows.push(target);
  } else {
    const source = r.kind === 'compra_tarjeta' || r.kind === 'cargo_tarjeta'
      ? { id: 'source' as const, label: t('receipt.labelMoneyFrom'), value: cardSide }
      : ownRow('source', t('receipt.labelMoneyFrom'), ownNumber, ownHolder);
    if (source) rows.push(source);
    if (r.kind === 'pago_tarjeta') {
      rows.push({ id: 'target', label: t('receipt.labelMoneyTo'), value: cardSide });
    } else if (LOAN_PAYMENTS.includes(r.kind)) {
      rows.push({ id: 'target', label: t('receipt.labelMoneyTo'), value: loanSide });
    } else if (dir === 'both') {
      const target = ownRow('target', t('receipt.labelMoneyTo'), r.toNumber, '');
      if (target) rows.push(target);
    }
  }
  // 9. Nota (en un cambio de moneda, el texto por defecto del servidor se traduce
  // SOLO si de verdad es parte de un cambio: r.fx lo dice el servidor)
  const note = fx ? fxDescriptionText(r.description, t) : descriptionText(r.description, r.kind, t);
  rows.push({ id: 'note', label: t('receipt.labelNote'), value: note || t('money.noDescription') });

  // Solo en pantalla: saldo después (M-1: nunca sale del celular)
  if (mode === 'screen') {
    if (dir === 'both') {
      if (typeof r.fromBalanceAfterCents === 'number') {
        rows.push({ id: 'balanceFrom', label: t('receipt.balanceAfterFrom'), value: formatMoney(r.fromBalanceAfterCents, cur, lang), sub: shownNumber(r.fromNumber) });
      }
      if (typeof r.toBalanceAfterCents === 'number') {
        rows.push({ id: 'balanceTo', label: t('receipt.balanceAfterTo'), value: formatMoney(r.toBalanceAfterCents, cur, lang), sub: shownNumber(r.toNumber) });
      }
    } else {
      const bal = dir === 'in' ? r.toBalanceAfterCents : r.fromBalanceAfterCents;
      if (typeof bal === 'number') rows.push({ id: 'balance', label: t('receipt.balanceAfter'), value: formatMoney(bal, cur, lang) });
    }
    // Tarjeta: lo que se debe y el cupo disponible después (del servidor; solo en pantalla)
    if (cd) {
      rows.push({ id: 'cardBalanceAfter', label: t('receipt.cardBalanceAfter'), value: formatMoney(cd.balanceAfter.totalCents, cd.currency, lang) });
      rows.push({ id: 'cardAvailableAfter', label: t('receipt.cardAvailableAfter'), value: formatMoney(cd.availableAfterCents, cd.currency, lang),
        sub: t('receipt.cardLimitSub', { limit: formatMoney(cd.creditLimitCents, cd.currency, lang) }) });
    }
  }
  // El otro comprobante del cambio (solo para quien lo hizo; lo da el servidor)
  if (fx?.otherReceipt) rows.push({ id: 'fxOther', label: t('receipt.fxOther'), value: fx.otherReceipt });
  if (r.reversalOf) rows.push({ id: 'reversalOf', label: t('receipt.reversalOf'), value: r.reversalOf });
  if (r.reversedBy) rows.push({ id: 'reversedBy', label: t('receipt.reversedBy'), value: r.reversedBy });

  return {
    title: fx ? (fx.kind === 'conversion' ? t('receipt.titleFxConversion') : fx.leg === 'out' ? t('receipt.titleFxTransferOut') : t('receipt.titleFxTransferIn'))
      : receiptTitle(r.kind, dir, t, r.description),
    tone: receiptTone(dir),
    icon: receiptIcon(r.kind, dir, r.description),
    amountText: sign ? `${sign} ${amount}` : amount,
    rows,
    qrText: receiptQrText(r.code),
    simulation: t('receipt.simulation'),
  };
}

/**
 * Descripción de un movimiento de cambio de moneda (V2.10.0 · 30): el servidor
 * pone "Cambio de moneda a USD", "Cambio de moneda desde COP", "Transferencia
 * con cambio a USD" o "… desde COP" si el cliente no escribió una. Solo se llama
 * cuando get_receipt dice que es parte de un cambio (r.fx); lo demás (lo que
 * escribió el cliente) queda tal cual.
 */
export function fxDescriptionText(text: string | null, t: Translate): string {
  if (!text) return '';
  const m = /^(Cambio de moneda|Transferencia con cambio) (a|desde) (COP|USD)$/.exec(text);
  if (!m) return text;
  if (m[1] === 'Cambio de moneda') return m[2] === 'a' ? t('receipt.fxDescTo', { currency: m[3] }) : t('receipt.fxDescFrom', { currency: m[3] });
  return m[2] === 'a' ? t('receipt.fxDescTransferTo', { currency: m[3] }) : t('receipt.fxDescTransferFrom', { currency: m[3] });
}

/** Texto para "Compartir como texto": todo enmascarado (B-3), sin saldos. */
export function receiptShareText(r: Receipt, t: Translate, lang: Lang, ownAccounts: OwnAccount[] = []): string {
  const l = receiptLayout(r, t, lang, { mode: 'share', ownAccounts });
  return [
    t('common.appName'),
    `${l.title}: ${l.amountText}`,
    ...l.rows.map((row) => `${row.label}: ${[row.value, row.sub].filter(Boolean).join(' · ')}`),
    l.simulation,
  ].join('\n');
}
