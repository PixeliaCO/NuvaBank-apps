// =============================================================
// Global Bank · lib/cards/labels.ts  (V2.22.0 · 42, tarjeta de crédito)
// Textos traducidos de la tarjeta de crédito (estado, extracto, movimientos y
// tasas). Las claves se escriben completas para que tests/check-i18n.mjs
// verifique que existen en es.json y en.json. Solo da formato a lo que dice
// el servidor: ningún cálculo de dinero.
// Sin React Native: se prueba con tests/check-cards-rpc.mjs.
// =============================================================

import { formatRate } from '../api/loanPayload.js';
import type { Translate } from '../errors';
import type { Tone } from '../loans/labels';

/** Nombre del estado de la tarjeta y el color del chip. */
export function cardStatusText(status: string, t: Translate): { label: string; tone: Tone } {
  switch (status) {
    case 'en_estudio': return { label: t('cards.statusStudy'), tone: 'warn' };
    case 'aprobada': return { label: t('cards.statusOffer'), tone: 'info' };
    case 'activa': return { label: t('cards.statusActive'), tone: 'success' };
    case 'bloqueada': return { label: t('cards.statusBlocked'), tone: 'error' };
    case 'rechazada': return { label: t('cards.statusRejected'), tone: 'error' };
    case 'oferta_rechazada': return { label: t('cards.statusOfferRejected'), tone: 'neutral' };
    case 'cancelada': return { label: t('cards.statusCancelled'), tone: 'neutral' };
    case 'vencida': return { label: t('cards.statusExpired'), tone: 'neutral' };
    default: return { label: t('cards.statusStudy'), tone: 'warn' };
  }
}

/**
 * Tasa de la tarjeta como la ve el cliente: COP "1,50 % mensual · 19,56 % E.A.";
 * USD "2,00 % mensual · 24,00 % APR". Los números vienen del servidor.
 */
export function cardRateText(
  r: { currency: 'COP' | 'USD'; rate: number | null; rateEa: number | null; apr: number | null },
  t: Translate,
): string {
  return r.currency === 'USD'
    ? t('cards.rateValueApr', { rate: formatRate(r.rate), apr: formatRate(r.apr) })
    : t('cards.rateValueEa', { rate: formatRate(r.rate), ea: formatRate(r.rateEa) });
}

/** Estado del extracto (pendiente / pagado_minimo / pagado_total / vencido). */
export function statementStatusLabel(status: string | null, t: Translate): string {
  switch (status) {
    case 'pagado_minimo': return t('cards.stmtPaidMin');
    case 'pagado_total': return t('cards.stmtPaidTotal');
    case 'vencido': return t('cards.stmtOverdue');
    default: return t('cards.stmtPending');
  }
}

/** Tipo de movimiento de la tarjeta. */
export function cardMovementLabel(kind: string, t: Translate): string {
  switch (kind) {
    case 'avance': return t('cards.movAdvance');
    case 'pago': return t('cards.movPayment');
    case 'interes': return t('cards.movInterest');
    case 'mora': return t('cards.movLate');
    case 'cargo': return t('cards.movFee');
    default: return t('cards.movPurchase');
  }
}

/** ¿El movimiento baja la deuda de la tarjeta? (solo el pago; para el signo y el color). */
export function cardMovementReduces(kind: string): boolean {
  return kind === 'pago';
}

// ---------- V2.24.0 (44): tipos, cobros, canal, entrega y aviso ----------
// Los textos en español que arma el servidor (reglas del tipo, aviso, nombre
// del cobro) NO se muestran: la app arma los suyos con los NÚMEROS del servidor
// para que se lean igual en español y en inglés. Solo el motivo del rechazo
// (lo escribe el banco) se muestra tal cual.

type Money = (cents: number | null | undefined) => string;

/** Nombre del tipo de tarjeta: Básica / Normal / Premium. */
export function cardTierLabel(tier: string | null | undefined, t: Translate): string {
  switch (tier) {
    case 'BASICA': return t('cards.tierBasic');
    case 'PREMIUM': return t('cards.tierPremium');
    // GOLD (y NORMAL, el nombre de antes de la 46 en lo histórico)
    default: return t('cards.tierGold');
  }
}

type Rules = {
  tier: string; monthlyFeeCents: number; monthlyFeeOnlyWithUse?: boolean; withdrawalFeeCents: number; freeWithdrawals: number | null;
  unlimitedFree: boolean; otherNetworkFeeCents: number; legacy: boolean;
};

/** Reglas del tipo en una o dos frases (retiros, cuota de manejo y otra red), con los valores del servidor. */
export function tierRulesText(r: Rules | null | undefined, money: Money, t: Translate): string {
  if (!r) return '';
  if (r.legacy) return t('cards.rulesLegacy');
  const parts: string[] = [];
  if (r.unlimitedFree || r.freeWithdrawals === null) parts.push(t('cards.rulesUnlimited'));
  else if (r.freeWithdrawals > 0) parts.push(t('cards.rulesFreeThenFee', { free: r.freeWithdrawals, fee: money(r.withdrawalFeeCents) }));
  else if (r.withdrawalFeeCents > 0) parts.push(t('cards.rulesEachFee', { fee: money(r.withdrawalFeeCents) }));
  else parts.push(t('cards.rulesNoWithdrawalFee'));
  parts.push(r.monthlyFeeCents > 0 ? t('cards.rulesMonthlyFee', { fee: money(r.monthlyFeeCents) }) : t('cards.rulesNoMonthlyFee'));
  // 46: la cuota de manejo solo se cobra los meses en que se usa la tarjeta
  if (r.monthlyFeeCents > 0 && r.monthlyFeeOnlyWithUse) parts.push(t('cards.rulesOnlyWithUse'));
  parts.push(r.otherNetworkFeeCents > 0 ? t('cards.rulesOtherNetwork', { fee: money(r.otherNetworkFeeCents) }) : t('cards.rulesOtherNetworkFree'));
  return parts.join(' ');
}

/** Tipo de cobro de un movimiento 'cargo' (o de un cobro del avance). */
export function feeKindLabel(kind: string | null | undefined, t: Translate): string {
  switch (kind) {
    case 'costo_tarjeta': return t('cards.feeIssue');
    case 'retiro': return t('cards.feeWithdrawal');
    case 'otra_red': return t('cards.feeOtherNetwork');
    case 'cuota_manejo': return t('cards.feeMonthly');
    default: return t('cards.movFee');
  }
}

/** Cobro con su detalle: "Cobro por retiro · retiro n.º 9 del mes". */
export function feeItemText(
  f: { kind: string; detail?: { withdrawalNumber: number | null; cutoff: string | null } | null },
  t: Translate,
): string {
  const base = feeKindLabel(f.kind, t);
  if (f.kind === 'retiro' && f.detail?.withdrawalNumber) return `${base} · ${t('cards.withdrawalNumber', { n: f.detail.withdrawalNumber })}`;
  if (f.kind === 'cuota_manejo' && f.detail?.cutoff) return `${base} · ${t('cards.cutoffOf', { date: f.detail.cutoff })}`;
  return base;
}

/** Canal del avance. */
export function channelLabel(channel: string | null | undefined, t: Translate): string {
  return channel === 'otra_red' ? t('cards.channelOther') : t('cards.channelGb');
}

/** Estado de la entrega de la tarjeta. */
export function deliveryStatusLabel(status: string | null | undefined, t: Translate): string {
  switch (status) {
    case 'pendiente_emision': return t('cards.deliveryPendingIssue');   // 49
    case 'pendiente_despacho': return t('cards.deliveryPendingDispatch');
    case 'en_transito': return t('cards.deliveryInTransit');
    case 'enviada': return t('cards.deliverySent');
    case 'entregada': return t('cards.deliveryDelivered');
    default: return t('cards.deliveryPreparing');
  }
}

/** Tipo de vivienda. */
export function housingTypeLabel(v: string | null | undefined, t: Translate): string {
  switch (v) {
    case 'PROPIA': return t('cards.housingOwn');
    case 'ARRIENDO': return t('cards.housingRent');
    case 'FAMILIAR': return t('cards.housingFamily');
    default: return t('cards.housingOther');
  }
}

/** Retiros del mes: "Usaste 3 de 8 gratis · te quedan 5" / Premium: ilimitados. */
export function withdrawalsText(w: { used: number; free: number | null; freeLeft: number | null } | null, t: Translate): string {
  if (!w) return '';
  if (w.free === null) return t('cards.withdrawalsUnlimited', { used: w.used });
  if (w.free === 0) return t('cards.withdrawalsNoFree', { used: w.used });
  return t('cards.withdrawalsFree', { used: w.used, free: w.free, left: w.freeLeft ?? 0 });
}

/**
 * Aviso del banco: aprobada → tipo, costo (o "sin costo"), fecha máxima de
 * entrega y dirección; rechazada → tipo y el motivo que escribió el banco.
 */
export function noticeText(
  n: { kind: 'aprobada' | 'rechazada' | 'pendiente'; issueFeeCents: number | null; deliveryBy: string | null; tier: string | null;
    creditLimitCents?: number | null; shippingFeeCents?: number | null; infoRequest?: string | null },
  extra: { reason?: string | null; address?: string; date: (iso: string | null) => string },
  money: Money,
  t: Translate,
): string {
  const tier = cardTierLabel(n.tier, t);
  if (n.kind === 'rechazada') {
    const reason = String(extra.reason ?? '').trim().replace(/\.$/, '');
    return reason ? t('cards.noticeRejected', { tier, reason }) : t('cards.noticeRejectedNoReason', { tier });
  }
  // 49: pendiente → lo que pide el banco
  if (n.kind === 'pendiente') return t('cards.noticePending', { tier, request: String(n.infoRequest ?? '').trim().replace(/\.$/, '') });
  const fee = n.issueFeeCents && n.issueFeeCents > 0 ? money(n.issueFeeCents) : t('cards.noFee');
  // 49: con cupo asignado y valor del envío
  if (typeof n.creditLimitCents === 'number') {
    const ship = n.shippingFeeCents && n.shippingFeeCents > 0 ? money(n.shippingFeeCents) : t('cards.noFee');
    return t('cards.noticeApprovedFull', { tier, limit: money(n.creditLimitCents), fee, shipping: ship,
      date: extra.date(n.deliveryBy), address: extra.address ?? '' });
  }
  return t('cards.noticeApproved', { tier, fee, date: extra.date(n.deliveryBy), address: extra.address ?? '' });
}

/** Dirección en una línea: "Calle 10 # 20-30, Bogotá, Bogotá D.C. 110111". */
export function placeText(p: { address: string | null; city: string | null; region: string | null; postalCode: string | null } | null): string {
  if (!p || !p.address) return '';
  return [p.address, p.city, [p.region, p.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

// ---------- Tarjeta visual de Inicio (pedido de diseño, 20 nov 2026) ----------

export type CardVisual = {
  /** none: sin tarjeta vigente (gris, "Activar"); el resto abre el detalle */
  mode: 'none' | 'study' | 'offer' | 'transit' | 'active' | 'blocked';
  tier: string | null;
  /** Etiqueta del estado ya traducida ('' en "activa") */
  status: string;
  /** "•••• 9C1B" (últimos 4 del código TC-…; nunca un número de tarjeta real) */
  last4: string;
  cardId: string | null;
};

/**
 * Qué muestra la tarjeta visual según la tarjeta vigente de la moneda del
 * cliente (o null). Solo da formato a lo que dice el servidor.
 */
export function cardVisualState(
  c: { id: string; code: string; status: string; tier: string | null; requestedTier: string | null;
    delivery: { status: string; deliveryBy: string | null } | null } | null,
  date: (iso: string | null) => string,
  t: Translate,
): CardVisual {
  if (!c || !['en_estudio', 'aprobada', 'activa', 'bloqueada'].includes(c.status)) {
    return { mode: 'none', tier: null, status: t('cards.visualNone'), last4: '', cardId: null };
  }
  const last4 = `•••• ${c.code.slice(-4)}`;
  const tier = c.tier ?? c.requestedTier;
  if (c.status === 'en_estudio') return { mode: 'study', tier, status: t('cards.statusStudy'), last4, cardId: c.id };
  if (c.status === 'aprobada') return { mode: 'offer', tier, status: t('cards.visualOffer'), last4, cardId: c.id };
  if (c.status === 'bloqueada') return { mode: 'blocked', tier, status: t('cards.statusBlocked'), last4, cardId: c.id };
  if (c.delivery && c.delivery.status !== 'entregada') {
    return {
      mode: 'transit', tier, last4, cardId: c.id,
      status: c.delivery.deliveryBy ? t('cards.visualTransit', { date: date(c.delivery.deliveryBy) }) : t('cards.deliveryPreparing'),
    };
  }
  return { mode: 'active', tier, status: '', last4, cardId: c.id };
}
