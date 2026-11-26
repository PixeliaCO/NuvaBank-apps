// =============================================================
// Global Bank · screens/loans/LoanParts.tsx  (Paso 8.5)
// Piezas comunes de las pantallas de créditos:
//  - PesosField: campo en pesos enteros con separador de miles (ingresos,
//    gastos, abono); un valor pegado con centavos se rechaza (no se adivina);
//  - CostBox: cuota, total a pagar, intereses, tasa mensual y EFECTIVA ANUAL
//    y tasa de mora (todo lo calcula el servidor);
//  - CapacityBox: capacidad de pago (aviso si supera el máximo, sin bloquear);
//  - InfoRow: fila etiqueta / valor;
//  - V2.20.0 (40): RateHighlight (tasa de interés destacada antes de enviar la
//    solicitud, con la mora, la cuota y el total), MoraBox (aviso de crédito en
//    mora con el color de alerta del tema) y PaymentOrderNote (mora → interés →
//    capital). Todos los valores vienen del servidor; aquí solo se muestran.
//  - V2.21.0 – V2.23.0 (41 y 43): QuoteBox (la COTIZACIÓN guardada, con fecha,
//    hora y vigencia), OfferBox (la oferta definitiva con todos sus campos),
//    OfferChangesNotice (cambios frente a lo cotizado), StageBox (etapa del
//    proceso) y RestructuringBox (antes y después de una reestructuración).
// =============================================================

import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import Notice from '../../components/Notice';
import StatusChip from '../../components/StatusChip';
import TextField from '../../components/TextField';
import { amountInputChange, formatAmountInput, formatMoney, maskNumber } from '../../lib/accounts/core.js';
import { formatDateTime } from '../../lib/accounts/dates';
import type { LoanCapacity, LoanMora, LoanOffer, LoanQuote, LoanRestructuring, LoanTila } from '../../lib/api';
import { formatRate } from '../../lib/api/loanPayload.js';
import { useI18n } from '../../lib/i18n';
import { formatDay, formatDayShort, processStageText, purposeLabel } from '../../lib/loans/labels';
import { colors, font, fonts, radius, spacing } from '../../theme';

/**
 * Monto en unidades ENTERAS de la moneda del crédito (COP o, desde la 31, USD en
 * dólares enteros: así lo exige el servidor para el monto, los ingresos y los
 * gastos). currency solo cambia el texto del campo.
 */
export function PesosField({
  label, value, onChange, error, hint, help, editable,
}: { label: string; value: string; onChange: (digits: string) => void; error?: string; hint?: string; help?: string; editable: boolean; currency?: 'COP' | 'USD' }) {
  const { t, lang } = useI18n();
  const [pasteError, setPasteError] = useState('');
  return (
    <TextField
      label={label}
      value={formatAmountInput(value, 'COP', lang)}
      onChangeText={(v) => {
        const r = amountInputChange(value, v, 'COP', lang);
        setPasteError(r.error);
        if (r.digits !== value) onChange(r.digits);
      }}
      hint={hint}
      help={help}
      error={pasteError ? t(pasteError) : error ?? ''}
      placeholder="0"
      keyboardType="number-pad"
      inputMode="numeric"
      maxLength={17}
      autoCorrect={false}
      editable={editable}
    />
  );
}

/** Pesos escritos (solo dígitos) → centavos, o null si está vacío. */
export function digitsToCents(digits: string): number | null {
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n * 100) ? n * 100 : null;
}

export function InfoRow({ label, value, sub, strong = false }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={[label, value, sub].filter(Boolean).join(': ')}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValues}>
        <Text style={[styles.rowValue, strong && styles.rowStrong]}>{value}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
    </View>
  );
}

export function Box({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.box}>
      {title ? <Text style={styles.title} accessibilityRole="header">{title}</Text> : null}
      {children}
    </View>
  );
}

/**
 * Condiciones y costo del crédito (simulación u oferta). En COP: tasa mensual y
 * E.A. e interés de mora. En USD (V2.11.0 · 31): APR y cargo por mora (fijo o %
 * de la cuota, el menor, después de los días de gracia; sin interés moratorio).
 */
export function CostBox({
  title, installmentCents, totalToPayCents, totalInterestCents, rate, rateEa, lateRate, lateRateEa, months, firstDue,
  currency = 'COP', apr = null, lateFee = null,
}: {
  title: string; installmentCents: number | null; totalToPayCents: number | null; totalInterestCents: number | null;
  rate: number | null; rateEa: number | null; lateRate: number | null; lateRateEa: number | null; months: number | null;
  firstDue?: string; currency?: 'COP' | 'USD'; apr?: number | null;
  lateFee?: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
}) {
  const { t } = useI18n();
  const money = (c: number | null | undefined) => formatMoney(c, currency);
  return (
    <Box title={title}>
      <InfoRow label={t('loans.installment')} value={money(installmentCents)} strong />
      {months ? <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months })} /> : null}
      {currency === 'USD' ? (
        <>
          <InfoRow label={t('loans.apr')} value={formatRate(apr ?? rateEa)} sub={t('loans.aprSub')} />
          {/* La simulación no trae el cargo por mora (lo fija la oferta del banco) */}
          {lateFee ? <InfoRow label={t('loans.lateFee')} value={lateFeeText(lateFee, t)} /> : null}
        </>
      ) : (
        <>
          <InfoRow label={t('loans.rate')} value={t('loans.rateValue', { rate: formatRate(rate), ea: formatRate(rateEa) })} />
          <InfoRow label={t('loans.lateRate')} value={t('loans.rateValue', { rate: formatRate(lateRate), ea: formatRate(lateRateEa) })} />
        </>
      )}
      <InfoRow label={t('loans.totalInterest')} value={money(totalInterestCents)} />
      <InfoRow label={t('loans.totalToPay')} value={money(totalToPayCents)} strong />
      {firstDue ? <InfoRow label={t('loans.firstDue')} value={firstDue} /> : null}
    </Box>
  );
}

/** Cargo por mora de un crédito en USD: "USD 15,00 o 5 % de la cuota (el menor), después de 15 días". */
export function lateFeeText(
  f: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null | undefined,
  t: (k: string, p?: Record<string, unknown>) => string,
): string {
  if (!f || (f.fixedCents === null && f.pct === null)) return t('loans.lateFeeNone');
  const fixed = f.fixedCents !== null ? formatMoney(f.fixedCents, 'USD') : '';
  const pct = f.pct !== null ? formatRate(f.pct) : '';
  const what = fixed && pct ? t('loans.lateFeeBoth', { fixed, pct }) : fixed || t('loans.lateFeePct', { pct });
  return f.graceDays ? t('loans.lateFeeGrace', { what, days: f.graceDays }) : what;
}

/**
 * Divulgación tipo TILA de una oferta en USD (V2.11.0 · 31), con los cuadros de
 * siempre: APR, cargo financiero, monto financiado y total de pagos; debajo, las
 * cuotas, el cargo por mora y que no hay penalidad por prepago.
 */
export function TilaBox({ tila }: { tila: LoanTila | null }) {
  const { t } = useI18n();
  if (!tila) return null;
  const money = (c: number | null | undefined) => formatMoney(c, 'USD');
  return (
    <Box title={t('loans.tilaTitle')}>
      <InfoRow label={t('loans.tilaApr')} value={formatRate(tila.apr)} sub={t('loans.tilaAprSub')} strong />
      <InfoRow label={t('loans.tilaFinanceCharge')} value={money(tila.financeChargeCents)} sub={t('loans.tilaFinanceChargeSub')} />
      <InfoRow label={t('loans.tilaAmountFinanced')} value={money(tila.amountFinancedCents)} sub={t('loans.tilaAmountFinancedSub')} />
      <InfoRow label={t('loans.tilaTotalPayments')} value={money(tila.totalOfPaymentsCents)} sub={t('loans.tilaTotalPaymentsSub')} strong />
      <InfoRow
        label={t('loans.tilaPayments')}
        value={t('loans.tilaPaymentsValue', { count: tila.numberOfPayments ?? '', amount: money(tila.paymentAmountCents) })}
      />
      <InfoRow
        label={t('loans.lateFee')}
        value={lateFeeText({ fixedCents: tila.lateFeeFixedCents, pct: tila.lateFeePct, graceDays: tila.graceDays }, t)}
      />
      <InfoRow label={t('loans.tilaPrepayment')} value={tila.prepaymentPenalty ? t('loans.tilaPrepaymentYes') : t('loans.tilaPrepaymentNo')} />
    </Box>
  );
}

/** Capacidad de pago declarada (no bloquea: decide el banco). */
export function CapacityBox({ capacity }: { capacity: LoanCapacity | null }) {
  const { t } = useI18n();
  if (!capacity) return null;
  const money = (c: number | null | undefined) => formatMoney(c, capacity.currency);
  return (
    <Box title={capacity.estimated ? t('loans.capacityEstimated') : t('loans.capacity')}>
      <InfoRow label={t('loans.income')} value={money(capacity.monthlyIncomeCents)} />
      <InfoRow label={t('loans.expenses')} value={money(capacity.monthlyExpensesCents)} />
      {/* V2.23.0 (43): las obligaciones con Global Bank las suma el banco (no van en los gastos) */}
      {capacity.loanObligationsCents !== null ? (
        <InfoRow label={t('loans.capLoanObligations')} value={money(capacity.loanObligationsCents)} />
      ) : null}
      {capacity.cardObligationsCents !== null ? (
        <InfoRow label={t('loans.capCardObligations')} value={money(capacity.cardObligationsCents)} sub={t('loans.capCardObligationsSub')} />
      ) : null}
      {capacity.totalObligationsCents !== null ? (
        <InfoRow label={t('loans.capTotalObligations')} value={money(capacity.totalObligationsCents)} sub={t('loans.capTotalObligationsSub')} />
      ) : null}
      <InfoRow label={t('loans.debtRatio')} value={formatRate(capacity.debtRatio)} sub={t('loans.debtRatioMax', { max: formatRate(capacity.maxDebtRatio) })} />
      <InfoRow label={t('loans.freeIncome')} value={money(capacity.availableIncomeCents ?? capacity.freeIncomeCents)} />
      {capacity.overCapacity ? (
        <View style={styles.notice}>
          <Notice kind="warn" text={t('loans.overCapacity', { ratio: formatRate(capacity.debtRatio), max: formatRate(capacity.maxDebtRatio) })} />
        </View>
      ) : null}
    </Box>
  );
}

type T = (k: string, p?: Record<string, unknown>) => string;

/**
 * Tasa de interés como la ve el cliente (V2.20.0 · 40): COP "1,00 % mensual ·
 * 12,68 % E.A."; USD "18,00 % APR". Solo da formato a lo que dio el servidor.
 */
export function rateText(
  r: { currency: 'COP' | 'USD'; rate: number | null; rateEa: number | null; apr: number | null },
  t: T,
): string {
  if (r.currency === 'USD') return t('loans.rateHeadlineApr', { apr: formatRate(r.apr ?? r.rateEa) });
  return t('loans.rateHeadlineValue', { rate: formatRate(r.rate), ea: formatRate(r.rateEa) });
}

/**
 * Tasa de interés DESTACADA antes de enviar la solicitud (V2.20.0 · 40), con la
 * mora (COP: tasa de mora mensual y E.A.; USD: el cargo por mora del producto),
 * la cuota mensual y el total a pagar, y la nota de que la tasa la fija el banco.
 */
export function RateHighlight({
  currency, rate, rateEa, apr, lateRate, lateRateEa, lateFee, installmentCents, totalToPayCents,
}: {
  currency: 'COP' | 'USD'; rate: number | null; rateEa: number | null; apr: number | null;
  lateRate: number | null; lateRateEa: number | null;
  lateFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
  installmentCents: number | null; totalToPayCents: number | null;
}) {
  const { t } = useI18n();
  const money = (c: number | null | undefined) => formatMoney(c, currency);
  const headline = rateText({ currency, rate, rateEa, apr }, t);
  const late = currency === 'USD'
    ? (lateFee ? t('loans.lateFeeLine', { fee: lateFeeText(lateFee, t) }) : '')
    : t('loans.lateRateLine', { rate: formatRate(lateRate), ea: formatRate(lateRateEa) });
  return (
    <View style={styles.highlight}>
      <View accessible accessibilityLabel={`${t('loans.rateHeadline')}: ${headline}`}>
        <Text style={styles.hlLabel}>{t('loans.rateHeadline')}</Text>
        <Text style={styles.hlRate} accessibilityRole="header">{headline}</Text>
      </View>
      {late ? <Text style={styles.hlLate}>{late}</Text> : null}
      <View style={styles.hlRow}>
        <View style={styles.hlCell} accessible accessibilityLabel={`${t('loans.installment')}: ${money(installmentCents)}`}>
          <Text style={styles.hlLabel}>{t('loans.installment')}</Text>
          <Text style={styles.hlValue}>{money(installmentCents)}</Text>
        </View>
        <View style={styles.hlCell} accessible accessibilityLabel={`${t('loans.totalToPay')}: ${money(totalToPayCents)}`}>
          <Text style={styles.hlLabel}>{t('loans.totalToPay')}</Text>
          <Text style={styles.hlValue}>{money(totalToPayCents)}</Text>
        </View>
      </View>
      <Text style={styles.hlNote}>{t('loans.rateSetByBank')}</Text>
    </View>
  );
}

/** Mora como la ve el cliente: COP tasa mensual y E.A.; USD el cargo por mora. */
function lateText(
  currency: 'COP' | 'USD', lateRate: number | null, lateRateEa: number | null,
  lateFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null, t: T,
): string {
  if (currency === 'USD') return lateFee ? lateFeeText(lateFee, t) : t('loans.lateFeeNone');
  return t('loans.rateValue', { rate: formatRate(lateRate), ea: formatRate(lateRateEa) });
}

/**
 * COTIZACIÓN guardada (V2.21.0 · 41): capital, tasa corriente y de mora, plazo,
 * número de cuotas, cuota, total, intereses, fecha y hora, VÁLIDA HASTA,
 * destino y moneda. Todo tal como lo guardó el servidor.
 */
export function QuoteBox({ quote }: { quote: LoanQuote }) {
  const { t, lang } = useI18n();
  const money = (c: number | null | undefined) => formatMoney(c, quote.currency);
  return (
    <Box title={t('loans.quoteTitle')}>
      <InfoRow label={t('loans.quoteAmount')} value={money(quote.amountCents)} strong />
      <InfoRow label={t('loans.currencyLabel')} value={quote.currency} />
      <InfoRow label={t('loans.purpose')} value={purposeLabel(quote.purpose, lang)} />
      <InfoRow label={t('loans.quoteRate')} value={rateText({ currency: quote.currency, rate: quote.rate, rateEa: quote.rateEa, apr: quote.apr }, t)} />
      <InfoRow
        label={quote.currency === 'USD' ? t('loans.lateFee') : t('loans.lateRate')}
        value={lateText(quote.currency, quote.lateRate, quote.lateRateEa, quote.lateFee, t)}
      />
      <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: quote.months ?? '' })} />
      <InfoRow label={t('loans.installmentsCount')} value={String(quote.installmentsCount ?? '')} />
      <InfoRow label={t('loans.installment')} value={money(quote.installmentCents)} strong />
      <InfoRow label={t('loans.totalInterest')} value={money(quote.totalInterestCents)} />
      <InfoRow label={t('loans.totalToPay')} value={money(quote.totalToPayCents)} strong />
      {quote.firstDueDate ? <InfoRow label={t('loans.firstDue')} value={formatDay(quote.firstDueDate, lang)} /> : null}
      <InfoRow label={t('loans.quoteCreatedAt')} value={formatDateTime(quote.createdAt ?? '', lang)} />
      <InfoRow label={t('loans.quoteValidUntil')} value={formatDateTime(quote.expiresAt ?? '', lang)} strong />
      {quote.expired ? (
        <View style={styles.notice}><Notice kind="warn" text={t('errors.loanQuoteExpired')} /></View>
      ) : null}
    </Box>
  );
}

/**
 * OFERTA DEFINITIVA (V2.23.0 · 43) con todos los campos del servidor: monto,
 * moneda, E.A. o APR, tasa periódica, plazo, número de cuotas, cuota,
 * intereses, cargos financieros (0 explícito), total, fechas de pago,
 * condiciones de mora y de aceptación.
 */
export function OfferBox({ offer, accountNumber }: { offer: LoanOffer; accountNumber: string | null }) {
  const { t, lang } = useI18n();
  const cur = offer.currency;
  const money = (c: number | null | undefined) => formatMoney(c, cur);
  const usd = offer.rateType === 'APR' || cur === 'USD';
  const lc = offer.lateConditions;
  const dates = offer.paymentDates.map((d) => formatDayShort(d, lang)).filter(Boolean);
  const lateLine = !lc ? '' : lc.method === 'cargo_fijo'
    ? t('loans.offerLateFee', {
      days: lc.graceDays ?? '', fee: lc.feeFixedCents !== null ? formatMoney(lc.feeFixedCents, 'USD') : '—', pct: formatRate(lc.feePct),
    })
    : t('loans.offerLateInterest', { rate: formatRate(lc.lateRate), ea: formatRate(lc.lateRateEa) });
  const expires = formatDateTime(offer.acceptanceExpiresAt ?? offer.expiresAt ?? '', lang);
  const count = offer.installmentsCount ?? offer.schedule.length;
  return (
    <Box title={t('loans.offerDefinitive')}>
      <InfoRow label={t('loans.amount')} value={money(offer.amountCents)} strong />
      <InfoRow label={t('loans.currencyLabel')} value={cur} />
      {usd ? (
        <InfoRow label={t('loans.apr')} value={formatRate(offer.apr ?? offer.rateEa)} sub={t('loans.aprSub')} strong />
      ) : (
        <InfoRow label={t('loans.rateEa')} value={formatRate(offer.rateEa)} strong />
      )}
      <InfoRow label={t('loans.periodicRate')} value={t('loans.periodicRateValue', { rate: formatRate(offer.periodicRate ?? offer.rate) })} />
      <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: offer.months ?? '' })} />
      <InfoRow label={t('loans.installmentsCount')} value={String(count)} />
      <InfoRow label={t('loans.installment')} value={money(offer.installmentCents)} strong />
      <InfoRow label={t('loans.totalInterest')} value={money(offer.totalInterestCents)} />
      <InfoRow label={t('loans.financialCharges')} value={money(offer.financialChargesCents)} sub={t('loans.financialChargesSub')} />
      <InfoRow label={t('loans.totalToPay')} value={money(offer.totalToPayCents)} strong />
      {dates.length ? <InfoRow label={t('loans.paymentDates')} value={dates.join(' · ')} /> : null}
      {lateLine ? <InfoRow label={t('loans.lateConditions')} value={lateLine} /> : null}
      {lc && lc.method !== 'cargo_fijo' && lc.usuryCap ? <Text style={styles.small}>{t('loans.offerUsuryCap')}</Text> : null}
      <InfoRow label={t('loans.offerValidUntil')} value={expires} strong />
      <Text style={styles.small}>
        {t('loans.offerAcceptanceText', {
          amount: money(offer.amountCents), account: maskNumber(accountNumber ?? ''), count,
          installment: money(offer.installmentCents), total: money(offer.totalToPayCents), interest: money(offer.totalInterestCents),
          charges: money(offer.financialChargesCents), date: expires,
        })}
      </Text>
    </Box>
  );
}

/**
 * La oferta cambió frente a la cotización (o la simulación) que vio el
 * cliente: aviso destacado con cada diferencia (tasa, cuota y total).
 */
export function OfferChangesNotice({ offer }: { offer: LoanOffer }) {
  const { t } = useI18n();
  if (offer.changedFromQuote !== true) return null;
  const money = (c: number | null | undefined) => formatMoney(c, offer.currency);
  const d = offer.differences;
  const lines: string[] = [];
  if (d.rate) {
    lines.push(t(d.rateUnit === 'APR' ? 'loans.diffRateApr' : 'loans.diffRate', { quoted: formatRate(d.rate.quoted), offered: formatRate(d.rate.offered) }));
  }
  if (d.installment) lines.push(t('loans.diffInstallment', { quoted: money(d.installment.quoted), offered: money(d.installment.offered) }));
  if (d.totalToPay) lines.push(t('loans.diffTotal', { quoted: money(d.totalToPay.quoted), offered: money(d.totalToPay.offered) }));
  return (
    <View style={styles.mora} accessibilityRole="alert">
      <Text style={styles.moraTitle} accessibilityRole="header">
        {offer.quoted?.source === 'cotizacion' ? t('loans.offerChangedTitle') : t('loans.offerChangedTitleSim')}
      </Text>
      {lines.map((x) => <Text key={x} style={styles.moraNote}>{'• ' + x}</Text>)}
      <Text style={styles.moraNote}>{t('loans.offerChangedBody')}</Text>
    </View>
  );
}

/** Etapa del proceso del crédito (process_stage, 43) en texto claro. */
export function StageBox({ stage }: { stage: string }) {
  const { t } = useI18n();
  const st = processStageText(stage, t);
  return (
    <View style={styles.box} accessible accessibilityLabel={t('loans.stageTitle') + ': ' + st.label + '. ' + st.body}>
      <View style={styles.stageTop}>
        <Text style={styles.title}>{t('loans.stageTitle')}</Text>
        <StatusChip label={st.label} tone={st.tone} />
      </View>
      <Text style={styles.stageBody}>{st.body}</Text>
    </View>
  );
}

/**
 * Propuesta de reestructuración (41): ANTES y DESPUÉS (plazo, tasa, cuota y
 * capital) y lo que se condona. Todo del servidor.
 */
export function RestructuringBox({ r }: { r: LoanRestructuring }) {
  const { t, lang } = useI18n();
  const money = (c: number | null | undefined) => formatMoney(c, r.currency);
  const usd = r.currency === 'USD';
  const rateNow = usd ? t('loans.aprValue', { apr: formatRate(r.apr) }) : t('loans.periodicRateValue', { rate: formatRate(r.rate) });
  // Antes: en USD la APR del crédito; en COP su tasa mensual
  const rateBefore = usd ? t('loans.aprValue', { apr: formatRate(r.before.apr) }) : t('loans.periodicRateValue', { rate: formatRate(r.before.rate) });
  const termBefore = r.before.installmentsPending !== null
    ? t('loans.restrPendingInstallments', { count: r.before.installmentsPending })
    : t('loans.monthsValue', { months: r.before.months ?? '' });
  return (
    <Box title={t('loans.restrTitle', { version: r.version })}>
      <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: r.after.months ?? r.months ?? '' })}
        sub={t('loans.before', { value: termBefore })} />
      <InfoRow label={usd ? t('loans.apr') : t('loans.rate')} value={rateNow} sub={t('loans.before', { value: rateBefore })} />
      {!usd && r.rateEa !== null ? <InfoRow label={t('loans.rateEa')} value={formatRate(r.rateEa)} /> : null}
      <InfoRow label={t('loans.installment')} value={money(r.after.installmentCents ?? r.installmentCents)} strong
        sub={t('loans.before', { value: money(r.before.installmentCents) })} />
      <InfoRow label={t('loans.restrPrincipal')} value={money(r.principalCents)} sub={t('loans.restrPrincipalSub')} />
      {r.after.totalToPayCents !== null ? <InfoRow label={t('loans.totalToPay')} value={money(r.after.totalToPayCents)} /> : null}
      {r.after.firstDueDate ? <InfoRow label={t('loans.firstDue')} value={formatDay(r.after.firstDueDate, lang)} /> : null}
      <InfoRow
        label={t('loans.restrCondonation')}
        value={r.condoneLate ? money(r.condonedTotalCents) : t('loans.restrNoCondonation')}
        sub={r.condoneLate ? t('loans.restrCondonationSub', { interest: money(r.condonedInterestCents), late: money(r.condonedLateCents) }) : undefined}
      />
      {r.expiresAt ? <InfoRow label={t('loans.offerValidUntil')} value={formatDateTime(r.expiresAt, lang)} /> : null}
      <Text style={styles.small}>{t('loans.restrNoCapitalization')}</Text>
    </Box>
  );
}

/** "Al pagar, se cubre primero la mora, luego los intereses y después el capital." */
export function PaymentOrderNote() {
  const { t } = useI18n();
  return <Text style={styles.orderNote}>{t('loans.paymentOrderNote')}</Text>;
}

/**
 * Aviso de crédito EN MORA (bloque mora del servidor, V2.20.0 · 40), con el color
 * de alerta del tema: cuotas vencidas, días de mora, mora acumulada, tasa de mora
 * (COP) o cargo por mora (USD), total a pagar hoy y el orden en que se aplica el
 * pago. Si está al día, el indicador "Al día".
 */
export function MoraBox({
  mora, lateFee = null,
}: { mora: LoanMora; lateFee?: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null }) {
  const { t } = useI18n();
  const money = (c: number | null | undefined) => formatMoney(c, mora.currency);
  if (mora.paymentState !== 'en_mora') {
    return (
      <View style={styles.upToDate} accessible accessibilityLabel={`${t('loans.upToDate')}. ${t('loans.upToDateNote')}`}>
        <Text style={styles.upToDateTitle}>{t('loans.upToDate')}</Text>
        <Text style={styles.upToDateText}>{t('loans.upToDateNote')}</Text>
      </View>
    );
  }
  const fee = mora.lateMethod === 'cargo_fijo';
  const row = (label: string, value: string, strong = false) => (
    <View style={styles.moraRow} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.moraLabel}>{label}</Text>
      <Text style={[styles.moraValue, strong && styles.moraStrong]}>{value}</Text>
    </View>
  );
  return (
    <View style={styles.mora} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.moraTitle} accessibilityRole="header">{t('loans.moraTitle')}</Text>
      {row(t('loans.moraOverdueInstallments'), String(mora.overdueInstallments))}
      {row(t('loans.moraDays'), t('loans.moraDaysValue', { days: mora.maxLateDays }))}
      {row(t('loans.moraOverdueAmount'), money(mora.overdueAmountCents))}
      {row(fee ? t('loans.moraLateFee') : t('loans.moraLateInterest'), money(mora.lateInterestCents))}
      {fee
        ? (lateFee ? row(t('loans.lateFee'), lateFeeText(lateFee, t)) : null)
        : row(t('loans.lateRate'), t('loans.rateValue', { rate: formatRate(mora.lateRate), ea: formatRate(mora.lateRateEa) }))}
      {row(t('loans.moraTotalToday'), money(mora.totalDueTodayCents), true)}
      <Text style={styles.moraNote}>{t('loans.paymentOrderNote')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  highlight: {
    backgroundColor: colors.primary50, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary,
    padding: spacing.lg, marginBottom: spacing.lg, gap: spacing.sm,
  },
  hlLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.primary700 },
  hlRate: { fontSize: 24, fontFamily: fonts.bold, color: colors.primary700, marginTop: 2 },
  hlLate: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  hlRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
  hlCell: { flex: 1 },
  hlValue: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginTop: 2 },
  hlNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginTop: spacing.xs },
  orderNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginBottom: spacing.lg },
  mora: {
    backgroundColor: colors.outBg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.outBorder,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  moraTitle: { fontSize: font.body, fontFamily: fonts.bold, color: colors.outText, marginBottom: spacing.sm },
  moraRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.xs },
  moraLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.outText, maxWidth: '55%' },
  moraValue: { flex: 1, textAlign: 'right', fontSize: font.small, fontFamily: fonts.semibold, color: colors.outText },
  moraStrong: { fontFamily: fonts.bold, fontSize: font.body },
  moraNote: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.outText, marginTop: spacing.sm, lineHeight: 20 },
  upToDate: {
    backgroundColor: colors.inBg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.inBorder,
    padding: spacing.md, marginBottom: spacing.lg,
  },
  upToDateTitle: { fontSize: font.small, fontFamily: fonts.bold, color: colors.inText },
  upToDateText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.inText, marginTop: 2 },
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  rowLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, maxWidth: '45%' },
  rowValues: { flex: 1, alignItems: 'flex-end' },
  rowValue: { textAlign: 'right', fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  rowStrong: { fontFamily: fonts.bold, fontSize: font.body },
  rowSub: { textAlign: 'right', fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  notice: { marginTop: spacing.md, marginBottom: -spacing.lg },
  small: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginTop: spacing.sm },
  stageTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  stageBody: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
});
