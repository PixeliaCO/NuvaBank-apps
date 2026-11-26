// =============================================================
// Global Bank · screens/CardDetailScreen.tsx  (ruta "/tarjeta/[id]", V2.22.0 · 42)
// Detalle de una tarjeta de crédito propia (detalle_tarjeta). Según el estado:
//  - en_estudio: aviso y "Retirar solicitud" (con confirmación);
//  - aprobada: la OFERTA con su versión (cupo, tasa mensual + E.A. o APR, mora,
//    día de corte, días para pagar, pago mínimo, avances y vigencia), la casilla
//    "Acepto…" y "Aceptar" (→ /operar-tarjeta?op=aceptar) o "Rechazar";
//  - activa / bloqueada: cupo, usado, disponible, UTILIZACIÓN (barra), estado
//    al día / en mora con los días, pago mínimo, pago total, fecha límite,
//    extracto vigente, "Comprar", "Avance", "Pagar" y "Cancelar tarjeta" (solo
//    con saldo 0, lo revisa el servidor); movimientos por páginas
//    (movimientos_tarjeta, "Cargar más");
//  - rechazada / cancelada / vencida / oferta rechazada: aviso.
// Identificador "TC-…" (nunca un número tipo PAN). Todo lo calcula el servidor;
// la barra de utilización usa el porcentaje que él da.
// =============================================================

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import Notice from '../components/Notice';
import StatusChip from '../components/StatusChip';
import TextField from '../components/TextField';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { cardOfferIsComplete } from '../lib/api/cardPayload.js';
import { formatRate } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import {
  cardMovementLabel, cardMovementReduces, cardRateText, cardStatusText, cardTierLabel, channelLabel, deliveryStatusLabel,
  feeItemText, noticeText, placeText, statementStatusLabel, tierRulesText, withdrawalsText,
} from '../lib/cards/labels';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay, formatDayShort } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import { Box, InfoRow } from './loans/LoanParts';

type State =
  | { status: 'loading' }
  | { status: 'ready'; card: api.CreditCard }
  | { status: 'notFound' }
  | { status: 'error'; error: unknown };

export default function CardDetailScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ id?: string; nueva?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  // Movimientos: la primera página llega con el detalle; "Cargar más" pide las siguientes
  const [moreItems, setMoreItems] = useState<api.CardMovement[]>([]);
  const [moreTotal, setMoreTotal] = useState<number | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const busyRef = useRef(false);

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) { setState({ status: 'notFound' }); return; }
    const my = ++seq.current;
    if (mode === 'retry') setState({ status: 'loading' });
    if (mode === 'refresh') setRefreshing(true);
    try {
      const card = await api.getCardDetail(id);
      if (my !== seq.current) return;
      setState({ status: 'ready', card });
      setMoreItems([]);
      setMoreTotal(null);
      setMoreError(null);
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my !== seq.current) return;
      if (err instanceof AppError && err.key === 'errors.cardNotFound') setState({ status: 'notFound' });
      else setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err }));
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));
  const done = () => (router.canGoBack() ? router.back() : router.replace('/tarjetas'));

  /** Acción sin dinero (retirar, rechazar, cancelar), con confirmación nativa. */
  const confirmAction = (title: string, message: string, ok: string, fn: () => Promise<unknown>, doneText: string) => {
    if (busyRef.current) return;
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: ok,
        style: 'destructive',
        onPress: () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setActionError(null);
          setNotice('');
          touchActivity();
          fn()
            .then(() => { setNotice(doneText); return load('focus'); })
            .catch(async (err) => { if (!(await bank.handleError(err))) setActionError(err); })
            .finally(() => { busyRef.current = false; setBusy(false); });
        },
      },
    ]);
  };

  const openOp = (op: 'aceptar' | 'compra' | 'avance' | 'pago') => {
    touchActivity();
    router.push({ pathname: '/operar-tarjeta', params: { id, op } });
  };

  /** Siguiente página de movimientos (movimientos_tarjeta). */
  const loadMore = async (offset: number) => {
    if (moreBusy) return;
    setMoreBusy(true);
    setMoreError(null);
    try {
      const page = await api.listCardMovements(id, offset);
      setMoreItems((prev) => [...prev, ...page.items.filter((m) => !prev.some((p) => p.id === m.id))]);
      setMoreTotal(page.total);
    } catch (err) {
      if (!(await bank.handleError(err))) setMoreError(err);
    } finally {
      setMoreBusy(false);
    }
  };

  let body;
  if (state.status === 'loading') body = <LoadingState label={t('cards.loading')} />;
  else if (state.status === 'notFound') body = <EmptyState title={t('errors.cardNotFound')} actionLabel={t('common.back')} onAction={done} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load('retry').catch(() => {}); }} />;
  else {
    const c = state.card;
    const money = (x: number | null | undefined) => formatMoney(x, c.currency);
    const st = cardStatusText(c.status, t);
    const live = c.status === 'activa' || c.status === 'bloqueada';
    const usd = c.currency === 'USD';
    const offer = c.status === 'aprobada' ? c.offer : null;
    const firstPage = c.movements?.items ?? [];
    const movements = [...firstPage, ...moreItems.filter((m) => !firstPage.some((p) => p.id === m.id))];
    const total = moreTotal ?? c.movements?.total ?? 0;
    const pct = Math.max(0, Math.min(100, c.utilizationPct));
    const stmt = c.currentStatement;
    body = (
      <>
        {params.nueva === '1' ? <Notice kind="success" text={t('cards.requestSent', { code: c.code })} /> : null}
        {params.nueva === '2' ? <Notice kind="info" text={t('cards.requestDuplicate', { code: c.code })} /> : null}
        {notice ? <Notice kind="success" text={notice} /> : null}

        <View style={styles.head}>
          <View style={styles.headTexts}>
            <Text style={styles.code} accessibilityRole="header">{c.code}</Text>
            <Text style={styles.meta}>{t('cards.productName', { currency: c.currency })}</Text>
          </View>
          <StatusChip label={st.label} tone={st.tone} />
        </View>

        {/* 44: aviso del banco (aprobada: tipo, costo, fecha máxima de entrega y dirección; rechazada: el motivo) */}
        {c.notice && (c.status === 'aprobada' || c.status === 'rechazada' || c.notice.kind === 'pendiente'
          || (c.notice.kind === 'aprobada' && c.delivery?.status !== 'entregada' && live)) ? (
          <View style={[styles.bankNotice, c.notice.kind === 'rechazada' && styles.bankNoticeBad, c.notice.kind === 'pendiente' && styles.bankNoticeWarn]} accessible accessibilityRole="alert"
            accessibilityLabel={`${t('cards.noticeTitle')}. ${noticeText(c.notice, {
              reason: c.rejectReason, address: placeText(c.offer?.deliveryAddress ?? c.delivery?.address ?? null), date: (d) => formatDay(d, lang),
            }, money, t)}`}>
            <Text style={styles.bankNoticeTitle}>{t('cards.noticeTitle')}</Text>
            <Text style={styles.bankNoticeText}>
              {noticeText(c.notice, {
                reason: c.rejectReason, address: placeText(c.offer?.deliveryAddress ?? c.delivery?.address ?? null), date: (d) => formatDay(d, lang),
              }, money, t)}
            </Text>
            {c.notice.createdAt ? <Text style={styles.bankNoticeMeta}>{formatDateTime(c.notice.createdAt, lang)}</Text> : null}
          </View>
        ) : null}

        {c.status === 'en_estudio' ? (
          <>
            <Notice kind="info" text={t('cards.evaluationNote')} />
            {/* 49: el banco pidió información: el cliente responde aquí */}
            {c.info?.pending ? <InfoReplyBox cardId={id} request={c.info.request} onSent={() => { setNotice(t('cards.infoSent')); load('focus').catch(() => {}); }} /> : null}
            {c.info && !c.info.pending ? <Notice kind="info" text={t('cards.infoAnswered')} /> : null}
            <Box>
              {c.requestedTier ? <InfoRow label={t('cards.requestedTier')} value={cardTierLabel(c.requestedTier, t)} /> : null}
              {c.requestedLimitCents ? <InfoRow label={t('cards.requestedLimit')} value={money(c.requestedLimitCents)} /> : null}
              {c.application ? (
                <InfoRow label={t('cards.deliveryAddress')} value={placeText(c.application.deliverySame
                  ? { address: c.application.address, city: c.application.city, region: c.application.region, postalCode: c.application.postalCode }
                  : { address: c.application.deliveryAddress, city: c.application.deliveryCity, region: c.application.deliveryRegion, postalCode: c.application.deliveryPostalCode })} />
              ) : null}
              {c.createdAt ? <InfoRow label={t('loans.requestedAt')} value={formatDateTime(c.createdAt, lang)} /> : null}
            </Box>
            <View style={styles.actions}>
              <Button label={t('cards.cancelRequest')} variant="secondary" loading={busy} loadingLabel={t('loans.working')}
                onPress={() => confirmAction(t('cards.cancelRequestTitle'), t('cards.cancelRequestMessage'), t('cards.cancelRequest'),
                  () => api.cancelCardRequest(id), t('cards.requestCancelled'))} />
            </View>
          </>
        ) : null}

        {offer ? (
          <>
            <Notice kind="info" title={t('cards.offerTitle')} text={t('cards.offerExpires', { date: formatDateTime(offer.expiresAt ?? '', lang) })} />
            <Box title={t('cards.offerConditions', { version: offer.version ?? '' })}>
              <InfoRow label={t('cards.creditLimit')} value={money(offer.creditLimitCents)} strong />
              <InfoRow label={t('cards.rate')} value={cardRateText({ currency: c.currency, rate: offer.rate, rateEa: offer.rateEa, apr: offer.apr }, t)} strong />
              <InfoRow label={t('cards.lateRate')} value={cardRateText({ currency: c.currency, rate: offer.lateRate, rateEa: offer.lateRateEa, apr: offer.lateApr }, t)}
                sub={usd ? t('cards.lateNoteUsd') : t('cards.lateNoteCop')} />
              <InfoRow label={t('cards.cutoffDay')} value={t('cards.cutoffDayValue', { day: offer.cutoffDay ?? '' })} />
              <InfoRow label={t('cards.dueDays')} value={t('cards.dueDaysValue', { days: offer.dueDays ?? '' })} />
              <InfoRow label={t('cards.minPaymentRule')}
                value={t('cards.minPaymentRuleValue', { pct: formatRate(offer.minPaymentPct), min: money(offer.minPaymentAmountCents) })} />
              <InfoRow label={t('cards.advancePct')} value={offer.advancePct ? t('cards.advancePctValue', { pct: formatRate(offer.advancePct) }) : t('cards.advanceNone')} />
              <InfoRow label={t('loans.offerValidUntil')} value={formatDateTime(offer.expiresAt ?? '', lang)} />
            </Box>
            {/* 44: tipo con sus cobros, costo de la tarjeta y entrega (del servidor) */}
            <OfferFeesBox offer={offer} money={money} lang={lang} />
            {/* 49: valor del envío (independiente del cupo) y condiciones particulares, antes de aceptar */}
            <Box title={t('cards.shippingTitle')}>
              <InfoRow label={t('cards.shippingLabel')} value={offer.shippingFeeCents ? money(offer.shippingFeeCents) : t('cards.noFee')} strong
                sub={offer.shippingFeeCents ? t('cards.shippingPaidFromAccount') : undefined} />
              {offer.shippingNote ? <InfoRow label={t('cards.shippingNoteLabel')} value={offer.shippingNote} /> : null}
              {offer.conditions ? <InfoRow label={t('cards.conditionsLabel')} value={offer.conditions} /> : null}
            </Box>
            {c.requestedTier && offer.tier && c.requestedTier !== offer.tier ? (
              <Notice kind="warn" text={t('cards.tierChangedByBank', { requested: cardTierLabel(c.requestedTier, t), offered: cardTierLabel(offer.tier, t) })} />
            ) : null}
            <Checkbox label={t('cards.acceptCheck')} checked={accepted} onChange={setAccepted} disabled={busy} note={t('cards.acceptNote')} />
            {!cardOfferIsComplete(offer) ? <Notice kind="error" text={t('cards.offerIncomplete')} /> : null}
            <View style={styles.actions}>
              <Button label={t('cards.acceptOffer')} disabled={!accepted || busy || !cardOfferIsComplete(offer)} onPress={() => openOp('aceptar')} />
              <Button label={t('cards.rejectOffer')} variant="secondary" loading={busy} loadingLabel={t('loans.working')}
                onPress={() => confirmAction(t('cards.rejectOfferTitle'), t('cards.rejectOfferMessage'), t('cards.rejectOffer'),
                  () => api.rejectCardOffer(id), t('cards.offerRejected'))} />
            </View>
          </>
        ) : null}

        {c.status === 'rechazada' && !c.notice ? <Notice kind="error" title={t('cards.rejectedTitle')} text={c.rejectReason ?? t('cards.rejectedBody')} /> : null}
        {c.status === 'oferta_rechazada' ? <Notice kind="info" text={t('cards.offerRejectedNote')} /> : null}
        {c.status === 'vencida' ? <Notice kind="warn" text={t('cards.expiredNote')} /> : null}
        {c.status === 'cancelada' ? <Notice kind="info" text={t('cards.cancelledNote', { date: formatDateTime(c.cancelledAt ?? '', lang) })} /> : null}

        {live ? (
          <>
            {c.status === 'bloqueada' ? (
              <Notice kind="error" title={t('cards.blockedTitle')} text={c.blocked?.automatic ? t('cards.blockedAuto') : t('cards.blockedBank')} />
            ) : null}
            {/* Estado de pago (del servidor) */}
            {c.paymentStatus === 'en_mora' ? (
              <Notice kind="error" title={t('cards.overdueTitle')} text={t('cards.overdueBody', { days: c.daysPastDue, date: formatDay(c.oldestDueDate, lang) })} />
            ) : (
              <Notice kind="success" text={t('cards.upToDate')} />
            )}

            {/* Cupo, usado, disponible y utilización (porcentaje del servidor) */}
            <View style={styles.limitCard}>
              <Text style={styles.limitLabel}>{t('cards.available')}</Text>
              <Text style={styles.limitAmount} adjustsFontSizeToFit numberOfLines={1}>{money(c.availableCents)}</Text>
              <View
                style={styles.track}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={t('cards.utilizationA11y', { pct: formatRate(c.utilizationPct) })}
                accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
              >
                <View style={[styles.fill, { width: `${pct}%` }, pct >= 80 && styles.fillHigh]} />
              </View>
              <Text style={styles.limitMeta}>{t('cards.utilization', { pct: formatRate(c.utilizationPct) })}</Text>
              <View style={styles.limitRow}>
                <Text style={styles.limitMeta}>{t('cards.used', { amount: money(c.usedCents) })}</Text>
                <Text style={styles.limitMeta}>{t('cards.limitOf', { amount: money(c.creditLimitCents) })}</Text>
              </View>
            </View>

            <Box title={t('cards.paymentTitle')}>
              <InfoRow label={t('cards.minPayment')} value={money(c.minPaymentCents)} strong />
              {c.pastDueCents > 0 ? <InfoRow label={t('cards.pastDue')} value={money(c.pastDueCents)} /> : null}
              <InfoRow label={t('cards.totalPayment')} value={money(c.totalPaymentCents)} />
              {c.dueDate ? <InfoRow label={t('cards.dueDate')} value={formatDay(c.dueDate, lang)} strong /> : null}
              {c.nextCutoff ? <InfoRow label={t('cards.nextCutoff')} value={formatDay(c.nextCutoff, lang)} /> : null}
              <InfoRow label={t('cards.balanceBreakdown')}
                value={t('cards.balanceBreakdownValue', {
                  principal: money(c.balances.principalCents), interest: money(c.balances.interestCents),
                  late: money(c.balances.lateInterestCents), fees: money(c.balances.feesCents),
                })} />
            </Box>

            {/* 44: tipo de la tarjeta, sus reglas, cambio programado y retiros del mes */}
            <Box title={t('cards.tierTitle', { tier: cardTierLabel(c.tier, t) })}>
              <Text style={styles.rules}>{tierRulesText(c.tierRules, money, t)}</Text>
              {c.withdrawals ? (
                <InfoRow label={t('cards.withdrawalsMonth', { month: c.withdrawals.month ?? '' })} value={withdrawalsText(c.withdrawals, t)} strong />
              ) : null}
              {c.tierNext ? (
                <InfoRow label={t('cards.tierNextLabel')}
                  value={t('cards.tierNextValue', { tier: cardTierLabel(c.tierNext.tier, t), date: formatDay(c.tierNext.effectiveFrom, lang) })}
                  sub={tierRulesText(c.tierNext.rules, money, t)} />
              ) : null}
            </Box>

            {/* 44: seguimiento de la entrega (en preparación → enviada → entregada) */}
            {c.delivery ? <DeliveryBox d={c.delivery} lang={lang} /> : null}
            {c.shipping?.paid ? (
              <InfoRow label={t('cards.shippingLabel')} value={money(c.shipping.feeCents)} sub={c.shipping.receipt ?? undefined} />
            ) : null}

            <View style={styles.actions}>
              <Button label={t('cards.pay')} onPress={() => openOp('pago')} disabled={c.totalPaymentCents <= 0} />
              <Button label={t('cards.purchase')} variant="secondary" onPress={() => openOp('compra')} disabled={c.status !== 'activa'} />
              <Button label={t('cards.advance')} variant="secondary" onPress={() => openOp('avance')}
                disabled={c.status !== 'activa' || !c.advancePct} />
              {c.advanceAvailableCents !== null ? (
                <Text style={styles.smallNote}>{t('cards.advanceAvailable', { amount: money(c.advanceAvailableCents) })}</Text>
              ) : null}
            </View>

            {stmt ? (
              <Box title={t('cards.statementTitle', { date: formatDay(stmt.cutoffDate, lang) })}>
                <InfoRow label={t('cards.stmtStatus')} value={statementStatusLabel(stmt.status, t)} />
                <InfoRow label={t('cards.stmtPeriod')} value={`${formatDayShort(stmt.periodStart, lang)} – ${formatDayShort(stmt.cutoffDate, lang)}`} />
                <InfoRow label={t('cards.stmtPrevious')} value={money(stmt.previousBalanceCents)} />
                <InfoRow label={t('cards.stmtPurchases')} value={money(stmt.purchasesCents)} />
                <InfoRow label={t('cards.stmtAdvances')} value={money(stmt.advancesCents)} />
                <InfoRow label={t('cards.stmtPayments')} value={money(stmt.paymentsCents)} />
                <InfoRow label={t('cards.stmtInterest')} value={money(stmt.interestCents)} />
                <InfoRow label={t('cards.stmtLate')} value={money(stmt.lateInterestCents)} />
                <InfoRow label={t('cards.fees')} value={money(stmt.feesCents)} />
                {/* 46: cuota de manejo del corte (solo con compras o avances en el periodo) */}
                {stmt.handlingFeeWaived === true ? (
                  <Text style={styles.rules}>{t('cards.stmtHandlingWaived')}</Text>
                ) : stmt.handlingFeeCents ? (
                  <InfoRow label={t('cards.stmtHandlingFee')} value={money(stmt.handlingFeeCents)} />
                ) : null}
                <InfoRow label={t('cards.stmtTotal')} value={money(stmt.totalBalanceCents)} strong />
                <InfoRow label={t('cards.stmtMin')} value={money(stmt.minPaymentCents)} strong />
                {stmt.dueDate ? <InfoRow label={t('cards.dueDate')} value={formatDay(stmt.dueDate, lang)} /> : null}
              </Box>
            ) : (
              <Notice kind="info" text={t('cards.noStatement')} />
            )}

            <Box title={t('cards.conditionsTitle')}>
              <InfoRow label={t('cards.rate')} value={cardRateText({ currency: c.currency, rate: c.rate, rateEa: c.rateEa, apr: c.apr }, t)} />
              <InfoRow label={t('cards.lateRate')} value={cardRateText({ currency: c.currency, rate: c.lateRate, rateEa: c.lateRateEa, apr: c.lateApr }, t)} />
              <InfoRow label={t('cards.cutoffDay')} value={t('cards.cutoffDayValue', { day: c.cutoffDay ?? '' })} />
              <InfoRow label={t('cards.dueDays')} value={t('cards.dueDaysValue', { days: c.dueDays ?? '' })} />
              <InfoRow label={t('cards.minPaymentRule')}
                value={t('cards.minPaymentRuleValue', { pct: formatRate(c.minPaymentPct), min: money(c.minPaymentAmountCents) })} />
              {c.activatedOn ? <InfoRow label={t('cards.activatedOn')} value={formatDay(c.activatedOn, lang)} /> : null}
            </Box>
          </>
        ) : null}

        {actionError ? <Notice kind="error" text={errorText(actionError, t)} /> : null}

        {/* Movimientos de la tarjeta (paginados) */}
        {movements.length ? (
          <Box title={t('cards.movementsTitle')}>
            {movements.map((m) => {
              const reduces = cardMovementReduces(m.kind);
              const what = m.kind === 'compra' && m.merchant ? `${cardMovementLabel(m.kind, t)} · ${m.merchant}`
                : m.kind === 'cargo' ? feeItemText({ kind: m.feeKind ?? '', detail: m.feeDetail }, t)
                : m.kind === 'avance' && m.channel ? `${cardMovementLabel(m.kind, t)} · ${channelLabel(m.channel, t)}`
                : cardMovementLabel(m.kind, t);
              return (
                <View key={m.id} style={styles.mov} accessible
                  accessibilityLabel={`${what}. ${reduces ? '−' : '+'} ${money(m.amountCents)}. ${formatDay(m.valueDate, lang)}`}>
                  <View style={styles.movTexts}>
                    <Text style={styles.movTitle}>{what}</Text>
                    <Text style={styles.movMeta}>{[formatDay(m.valueDate, lang), m.accountNumber ?? ''].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={[styles.movAmount, reduces ? styles.movIn : styles.movOut]}>{`${reduces ? '−' : '+'} ${money(m.amountCents)}`}</Text>
                  {m.receiptCode ? (
                    <Button label={t('cards.viewReceipt')} variant="link"
                      onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: m.receiptCode as string } })} />
                  ) : null}
                </View>
              );
            })}
            {moreError ? <Notice kind="error" text={errorText(moreError, t)} /> : null}
            {movements.length < total ? (
              <Button label={t('cards.loadMore')} variant="secondary" loading={moreBusy} loadingLabel={t('loans.working')}
                onPress={() => { loadMore(movements.length).catch(() => {}); }} />
            ) : null}
            <Text style={styles.smallNote}>{t('cards.movementsNote')}</Text>
          </Box>
        ) : live ? <Notice kind="info" text={t('cards.noMovements')} /> : null}

        {live ? (
          <View style={styles.actions}>
            <Button label={t('cards.cancelCard')} variant="secondary" loading={busy} loadingLabel={t('loans.working')}
              accessibilityHint={t('cards.cancelCardHint')}
              onPress={() => confirmAction(t('cards.cancelCardTitle'), t('cards.cancelCardMessage'), t('cards.cancelCard'),
                () => api.cancelCard(id), t('cards.cardCancelled'))} />
            <Text style={styles.smallNote}>{t('cards.cancelCardHint')}</Text>
          </View>
        ) : null}
      </>
    );
  }

  return (
    <AppScreen
      title={t('cards.detailTitle')}
      onBack={busy ? undefined : done}
      refreshing={refreshing}
      onRefresh={() => { load('refresh').catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

/** 44: tipo, reglas y cobros de la oferta, costo de la tarjeta y entrega (todo del servidor). */
function OfferFeesBox({ offer, money, lang }: { offer: api.CardOffer; money: (c: number | null | undefined) => string; lang: 'es' | 'en' }) {
  const { t } = useI18n();
  const fees = offer.fees;
  const free = fees?.freeWithdrawals ?? offer.tierRules?.freeWithdrawals ?? null;
  return (
    <Box title={t('cards.offerTierTitle', { tier: cardTierLabel(offer.tier, t) })}>
      <Text style={styles.rules}>{tierRulesText(offer.tierRules, money, t)}</Text>
      <InfoRow label={t('cards.issueFee')} value={offer.issueFeeCents ? money(offer.issueFeeCents) : t('cards.noFee')} strong
        sub={offer.issueFeeCents ? t('cards.issueFeeCharged') : undefined} />
      <InfoRow label={t('cards.monthlyFee')} value={fees?.monthlyFeeCents ? money(fees.monthlyFeeCents) : t('cards.noFee')} />
      <InfoRow label={t('cards.withdrawalFee')} value={fees?.withdrawalFeeCents ? money(fees.withdrawalFeeCents) : t('cards.noFee')} />
      <InfoRow label={t('cards.freeWithdrawals')} value={free === null ? t('cards.unlimited') : String(free)} />
      <InfoRow label={t('cards.otherNetworkFee')} value={fees?.otherNetworkFeeCents ? money(fees.otherNetworkFeeCents) : t('cards.noFee')} />
      {offer.deliveryBy ? <InfoRow label={t('cards.deliveryBy')} value={formatDay(offer.deliveryBy, lang)} strong /> : null}
      {offer.deliveryAddress ? <InfoRow label={t('cards.deliveryAddress')} value={placeText(offer.deliveryAddress)} /> : null}
    </Box>
  );
}

/** 49: respuesta del cliente a lo que pidió el banco (responder_solicitud_tarjeta). */
function InfoReplyBox({ cardId, request, onSent }: { cardId: string; request: string | null; onSent: () => void }) {
  const { t } = useI18n();
  const bank = useBank();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const send = () => {
    if (sending) return;
    const v = text.trim();
    if (v.length < 5 || v.length > 1000) { setErr(new AppError('errors.cardInfoReplyLength', 'SERVER')); return; }
    setSending(true);
    setErr(null);
    touchActivity();
    api.respondCardInfo(cardId, v)
      .then(() => { setText(''); onSent(); })
      .catch(async (e) => { if (!(await bank.handleError(e))) setErr(e); })
      .finally(() => setSending(false));
  };
  return (
    <Box title={t('cards.infoTitle')}>
      <Text style={styles.rules}>{request ?? ''}</Text>
      <TextField label={t('cards.infoReplyLabel')} value={text} onChangeText={setText} multiline maxLength={1000} editable={!sending}
        hint={t('cards.infoReplyHint')} error={err ? errorText(err, t) : ''} />
      <Button label={t('cards.infoSend')} loading={sending} loadingLabel={t('loans.sending')} onPress={send} />
    </Box>
  );
}

/** 44: seguimiento de la entrega con sus eventos (de la bitácora del banco). */
function DeliveryBox({ d, lang }: { d: api.CardDelivery; lang: 'es' | 'en' }) {
  const { t } = useI18n();
  const order = ['pendiente_emision', 'en_preparacion', 'pendiente_despacho', 'enviada', 'en_transito', 'entregada'];
  const at = order.indexOf(d.status);
  return (
    <Box title={t('cards.deliveryTitle')}>
      <View style={styles.steps} accessible accessibilityLabel={t('cards.deliveryA11y', { status: deliveryStatusLabel(d.status, t) })}>
        {order.map((s, i) => (
          <View key={s} style={styles.stepItem}>
            <View style={[styles.stepDot, i <= at && styles.stepDotOn]} />
            <Text style={[styles.stepText, i === at && styles.stepTextOn]}>{deliveryStatusLabel(s, t)}</Text>
          </View>
        ))}
      </View>
      {d.deliveryBy && d.status !== 'entregada' ? <InfoRow label={t('cards.deliveryBy')} value={formatDay(d.deliveryBy, lang)} strong /> : null}
      {d.address ? <InfoRow label={t('cards.deliveryAddress')} value={placeText(d.address)} /> : null}
      {/* 49: transportadora, guía y fechas */}
      {d.carrier ? <InfoRow label={t('cards.carrier')} value={d.carrier} /> : null}
      {d.tracking ? <InfoRow label={t('cards.tracking')} value={d.tracking} /> : null}
      {d.dispatchedOn ? <InfoRow label={t('cards.dispatchedOn')} value={formatDay(d.dispatchedOn, lang)} /> : null}
      {d.deliveredOn ? <InfoRow label={t('cards.deliveredOn')} value={formatDay(d.deliveredOn, lang)} /> : null}
      {d.events.map((e, i) => (
        <InfoRow key={`${e.status}-${i}`} label={deliveryStatusLabel(e.status, t)}
          value={e.eventDate ? formatDay(e.eventDate, lang) : e.createdAt ? formatDateTime(e.createdAt, lang) : ''}
          sub={[e.carrier, e.tracking, e.note && i > 0 ? e.note : null].filter(Boolean).join(' · ') || undefined} />
      ))}
    </Box>
  );
}

const styles = StyleSheet.create({
  rules: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20, marginBottom: spacing.sm },
  bankNotice: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  bankNoticeBad: { backgroundColor: colors.outText },
  bankNoticeWarn: { backgroundColor: colors.warnText },
  bankNoticeTitle: { fontSize: font.small, fontFamily: fonts.bold, color: colors.white, marginBottom: spacing.xs },
  bankNoticeText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.white, lineHeight: 20 },
  bankNoticeMeta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.primary50, marginTop: spacing.xs },
  steps: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  stepItem: { flex: 1, alignItems: 'center', gap: spacing.xs },
  stepDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.border },
  stepDotOn: { backgroundColor: colors.primary },
  stepText: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, textAlign: 'center' },
  stepTextOn: { fontFamily: fonts.bold, color: colors.text },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginBottom: spacing.lg },
  headTexts: { flex: 1 },
  code: { fontSize: 26, fontFamily: fonts.bold, color: colors.text },
  meta: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  actions: { gap: spacing.md, marginBottom: spacing.lg },
  smallNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18 },
  limitCard: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: spacing.xl, marginBottom: spacing.lg },
  limitLabel: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.primary50 },
  limitAmount: { fontSize: 32, fontFamily: fonts.bold, color: colors.white, marginTop: spacing.xs },
  limitMeta: { fontSize: font.small, fontFamily: fonts.regular, color: colors.primary50, marginTop: spacing.xs },
  limitRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: colors.primary700, overflow: 'hidden', marginTop: spacing.md },
  fill: { height: 10, borderRadius: radius.pill, backgroundColor: colors.logoAccent },
  fillHigh: { backgroundColor: colors.outBg },
  mov: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.sm },
  movTexts: { flex: 1 },
  movTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  movMeta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  movAmount: { fontSize: font.small, fontFamily: fonts.bold, marginTop: spacing.xs },
  movIn: { color: colors.inText },
  movOut: { color: colors.outText },
});
