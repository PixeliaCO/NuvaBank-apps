// =============================================================
// Global Bank · screens/LoanLiquidationScreen.tsx
// (ruta "/liquidacion/[id]", V2.21.0 · 41) "¿Cómo se calculó?"
// La liquidación del crédito (liquidacion_prestamo) en lenguaje claro: un
// bloque por evento (desembolso, pago de cuota, pago total, pago parcial, abono
// a capital, reestructuración, condonación, reverso), con lo que el servidor
// guardó: tasa corriente, capital antes y después, lo aplicado a mora →
// interés → capital y, por cuota, los TRAMOS DE MORA con la tasa del contrato,
// la usura vigente de ese periodo y la tasa que se aplicó (la menor).
// La app NO recalcula nada: solo muestra los números del servidor y explica
// cada fórmula con un texto propio traducido (es/en). No se muestran nombres
// de funcionarios ni motivos internos del banco.
// =============================================================

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { formatRate } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDayShort, liquidationEventFormula, liquidationEventLabel } from '../lib/loans/labels';
import { colors, font, fonts, radius, spacing } from '../theme';
import { InfoRow } from './loans/LoanParts';

type State =
  | { status: 'loading' }
  | { status: 'ready'; liq: api.LoanLiquidation }
  | { status: 'notFound' }
  | { status: 'error'; error: unknown };

export default function LoanLiquidationScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const seq = useRef(0);

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) { setState({ status: 'notFound' }); return; }
    const my = ++seq.current;
    if (mode === 'retry') setState({ status: 'loading' });
    if (mode === 'refresh') setRefreshing(true);
    try {
      const liq = await api.getLoanLiquidation(id);
      if (my === seq.current) setState({ status: 'ready', liq });
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my !== seq.current) return;
      if (err instanceof AppError && err.key === 'errors.loanNotFound') setState({ status: 'notFound' });
      else setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err }));
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));
  const done = () => (router.canGoBack() ? router.back() : router.replace('/creditos'));

  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'notFound') body = <EmptyState title={t('errors.loanNotFound')} actionLabel={t('common.back')} onAction={done} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load('retry').catch(() => {}); }} />;
  else {
    const { liq } = state;
    body = (
      <>
        <Text style={styles.intro}>{t('loans.liqIntro', { code: liq.code })}</Text>
        {liq.events.length === 0 ? <EmptyState title={t('loans.liqEmpty')} /> : null}
        {/* Del más reciente al más viejo */}
        {[...liq.events].reverse().map((e) => <EventCard key={e.id} e={e} currency={liq.currency} />)}
        <Text style={styles.footer}>{t('loans.liqFooter')}</Text>
      </>
    );
  }

  return (
    <AppScreen
      title={t('loans.liqTitle')}
      onBack={done}
      refreshing={refreshing}
      onRefresh={() => { load('refresh').catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

/** Un evento de la liquidación con sus números (del servidor) y la explicación. */
function EventCard({ e, currency }: { e: api.LiquidationEvent; currency: 'COP' | 'USD' }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const money = (c: number | null | undefined) => formatMoney(c, currency);
  const rate = e.rate === null ? null : e.rateIsApr
    ? t('loans.aprValue', { apr: formatRate(e.rate) })
    : t('loans.rateValue', { rate: formatRate(e.rate), ea: formatRate(e.rateEa) });
  const formula = liquidationEventFormula(e.event, currency, t, e.reduces);
  const actor = e.actor === 'cliente' ? t('loans.liqActorClient') : e.actor === 'banco' ? t('loans.liqActorBank') : t('loans.liqActorSystem');
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">{liquidationEventLabel(e.event, t)}</Text>
      <Text style={styles.cardMeta}>{[formatDateTime(e.createdAt ?? '', lang), actor].filter(Boolean).join(' · ')}</Text>
      {e.reconstructed ? <Text style={styles.small}>{t('loans.liqReconstructed')}</Text> : null}
      {e.installments.length ? <InfoRow label={t('loans.liqInstallments')} value={e.installments.join(', ')} /> : null}
      {e.amountCents !== null && e.event !== 'reverso_pago' ? <InfoRow label={t('loans.amount')} value={money(e.amountCents)} /> : null}
      {e.event === 'desembolso' && e.months !== null ? <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: e.months })} /> : null}
      {e.event === 'desembolso' && e.installmentCents !== null ? <InfoRow label={t('loans.installment')} value={money(e.installmentCents)} /> : null}
      {rate ? <InfoRow label={t('loans.liqRate')} value={rate} /> : null}
      {e.contractLateRate !== null && currency === 'COP' ? (
        <InfoRow label={t('loans.liqContractLateRate')} value={t('loans.periodicRateValue', { rate: formatRate(e.contractLateRate) })} />
      ) : null}
      {e.lateCents !== null ? <InfoRow label={currency === 'USD' ? t('loans.moraLateFee') : t('loans.liqLate')} value={money(e.lateCents)} /> : null}
      {e.interestCents !== null ? <InfoRow label={t('loans.liqInterest')} value={money(e.interestCents)} /> : null}
      {e.principalCents !== null ? <InfoRow label={t('loans.liqPrincipal')} value={money(e.principalCents)} /> : null}
      {e.condonedInterestCents !== null ? <InfoRow label={t('loans.liqCondonedInterest')} value={money(e.condonedInterestCents)} /> : null}
      {e.condonedLateCents !== null ? <InfoRow label={t('loans.liqCondonedLate')} value={money(e.condonedLateCents)} /> : null}
      {e.installmentBeforeCents !== null && e.installmentAfterCents !== null ? (
        <InfoRow label={t('loans.installment')} value={money(e.installmentAfterCents)} sub={t('loans.before', { value: money(e.installmentBeforeCents) })} />
      ) : null}
      {e.monthsBefore !== null && e.monthsAfter !== null ? (
        <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: e.monthsAfter })} sub={t('loans.before', { value: t('loans.monthsValue', { months: e.monthsBefore }) })} />
      ) : null}
      {e.interestSavedCents !== null ? <InfoRow label={t('loans.interestSaved')} value={money(e.interestSavedCents)} /> : null}
      {e.principalBeforeCents !== null && e.principalAfterCents !== null ? (
        <InfoRow label={t('loans.liqPrincipalBalance')} value={money(e.principalAfterCents)} sub={t('loans.before', { value: money(e.principalBeforeCents) })} />
      ) : null}
      {e.totalCents !== null && e.totalCents > 0 ? <InfoRow label={t('loans.liqTotal')} value={money(e.totalCents)} /> : null}
      {e.reversedReceipt ? <InfoRow label={t('loans.liqReversedReceipt')} value={e.reversedReceipt} /> : null}

      {/* Por cuota: los tramos de mora con la usura de cada periodo */}
      {e.items.map((i) => (
        <View key={`${e.id}-${i.number}`} style={styles.item}>
          <Text style={styles.itemTitle}>
            {t('loans.liqItemTitle', { number: i.number, date: formatDayShort(i.dueDate, lang), days: i.lateDays })}
          </Text>
          {i.principalBaseCents !== null ? <InfoRow label={t('loans.liqBase')} value={money(i.principalBaseCents)} /> : null}
          {i.tramos.map((tr, k) => (
            <View key={k} style={styles.tramo} accessible>
              <Text style={styles.tramoText}>
                {t('loans.liqTramo', {
                  from: formatDayShort(tr.from, lang), to: formatDayShort(tr.to, lang), days: tr.days,
                  contract: formatRate(tr.contractRate), usury: formatRate(tr.usuryMonthly), usuryEa: formatRate(tr.usuryRateEa),
                  applied: formatRate(tr.appliedRate), amount: money(tr.amountCents),
                })}
              </Text>
            </View>
          ))}
          {i.usdFee ? (
            <Text style={styles.tramoText}>
              {t('loans.liqUsdFee', { fee: formatMoney(i.usdFee.fixedCents, 'USD'), pct: formatRate(i.usdFee.pct), days: i.usdFee.graceDays ?? '' })}
            </Text>
          ) : null}
          <Text style={styles.itemLine}>
            {t('loans.liqItemSplit', { late: money(i.lateCents), interest: money(i.interestCents), principal: money(i.principalCents), total: money(i.totalCents) })}
          </Text>
        </View>
      ))}
      {formula ? <Text style={styles.formula}>{formula}</Text> : null}
      {e.receiptCode ? (
        <Button
          label={t('loans.liqViewReceipt', { code: e.receiptCode })}
          variant="link"
          onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: e.receiptCode as string } })}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20, marginBottom: spacing.lg },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  cardTitle: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  cardMeta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2, marginBottom: spacing.sm },
  small: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginBottom: spacing.sm },
  item: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, marginTop: spacing.sm },
  itemTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  itemLine: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs, lineHeight: 20 },
  tramo: { backgroundColor: colors.primary50, borderRadius: radius.md, padding: spacing.sm, marginTop: spacing.xs },
  tramoText: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.text, lineHeight: 18 },
  formula: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginTop: spacing.md },
  footer: { fontSize: 12, fontFamily: fonts.regular, color: colors.muted, textAlign: 'center', marginTop: spacing.xl, lineHeight: 18 },
});
