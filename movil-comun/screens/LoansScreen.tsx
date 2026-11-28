// =============================================================
// GlobitiFib · screens/LoansScreen.tsx  (pestaña "Créditos", Paso 8.5)
// Decisión: PESTAÑA propia entre Cuentas y Perfil (no una pantalla apilada).
// Un crédito es una obligación con fechas de pago y mora: como en la banca
// real, el cliente debe llegar a él en un toque desde cualquier pantalla, y
// los avisos de cobro tienen un lugar fijo. Además Inicio muestra los avisos
// como tarjeta.
//
// Lista con estado (chip), cuánto debe, próxima cuota y su fecha; arriba los
// avisos de mis_avisos_prestamos; "Solicitar crédito"; estados de carga,
// vacío y error; "jalar para actualizar". Todo lo dice el servidor.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import LoanNoticeCard from '../components/LoanNoticeCard';
import Notice from '../components/Notice';
import StatusChip from '../components/StatusChip';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import type { Loan } from '../lib/api';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay, loanStatusLabel, loanStatusTone, purposeLabel } from '../lib/loans/labels';
import { useLoans } from '../lib/loans/useLoans';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, shadow, spacing } from '../theme';

export default function LoansScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const loans = useLoans();

  let body;
  if (loans.status === 'loading') body = <LoadingState label={t('loans.loading')} />;
  else if (loans.status === 'error') body = <ErrorState message={errorText(loans.error, t)} onRetry={() => { loans.retry().catch(() => {}); }} />;
  else {
    const { loans: list, notices } = loans.data;
    body = (
      <>
        {notices.map((n) => <LoanNoticeCard key={`${n.type}-${n.loanId}-${n.number ?? ''}`} notice={n} />)}
        {loans.error ? <Notice kind="warn" text={t('home.updateError')} /> : null}
        {list.length > 0 ? <Text style={styles.section} accessibilityRole="header">{t('loans.yourRequests')}</Text> : null}
        {list.length === 0 ? (
          <EmptyState title={t('loans.emptyTitle')} body={t('loans.emptyBody')} />
        ) : (
          list.map((l) => <LoanCard key={l.id} loan={l} />)
        )}
      </>
    );
  }

  return (
    <AppScreen
      inTabs
      title={t('loans.title')}
      subtitle={t('loans.heroSubtitle')}
      heroExtra={(
        <View style={styles.request}>
          <Button
            label={t('loans.requestAction')}
            accessibilityHint={t('loans.requestA11y')}
            onPress={() => { touchActivity(); router.push('/solicitar-credito'); }}
          />
        </View>
      )}
      refreshing={loans.refreshing}
      onRefresh={() => { loans.refresh().catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

function LoanCard({ loan }: { loan: Loan }) {
  const { t, lang } = useI18n();
  // V2.11.0 (31): en la moneda del crédito
  const money = (c: number | null | undefined) => formatMoney(c, loan.currency);
  const router = useRouter();
  const status = loan.refinancedByRefi ? t('loans.statusRefinanced') : loanStatusLabel(loan.status, t);
  const owes = loan.status === 'activo' || loan.status === 'en_mora';
  const lines: string[] = [];
  if (owes) {
    lines.push(t('loans.cardOwes', { amount: money(loan.payoff?.totalCents ?? loan.principalBalanceCents) }));
    if (loan.next) {
      lines.push(t('loans.cardNext', {
        amount: money(loan.next.payTodayCents), date: formatDay(loan.next.dueDate, lang),
        number: loan.next.number ?? '', of: loan.next.of ?? '',
      }));
    }
  } else if (loan.status === 'aprobado' && loan.offer) {
    lines.push(t('loans.cardOffer', { amount: money(loan.offer.installmentCents), date: formatDateTime(loan.offer.expiresAt ?? '', lang) }));
  } else if (loan.status === 'en_estudio') {
    lines.push(t('loans.cardStudy'));
  } else if (loan.status === 'pagado') {
    lines.push(t('loans.cardPaid'));
  }
  const title = t('loans.cardTitle', { amount: money(loan.amountCents), months: loan.months ?? '' });
  // Paso de la solicitud (0 = no aplica): en estudio 2; con respuesta (oferta o rechazo) 3
  const step = loan.status === 'en_estudio' ? 2
    : (loan.status === 'aprobado' || loan.status === 'rechazado') ? 3 : 0;
  return (
    <Pressable
      onPress={() => { touchActivity(); router.push({ pathname: '/credito/[id]', params: { id: loan.id } }); }}
      accessibilityRole="button"
      accessibilityLabel={[title, status, loan.code, purposeLabel(loan.purpose, lang), ...lines].join('. ')}
      style={({ pressed }) => [styles.card, loan.status === 'en_mora' && styles.cardOverdue, pressed && styles.pressed]}
    >
      <View style={styles.cardTop}>
        <Text style={styles.cardAmount} adjustsFontSizeToFit numberOfLines={1}>{money(loan.amountCents)}</Text>
        <StatusChip label={status} tone={loanStatusTone(loan.status)} />
      </View>
      <Text style={styles.cardMeta}>
        {[loan.months ? t('loans.monthsShort', { n: loan.months }) : '', purposeLabel(loan.purpose, lang)].filter(Boolean).join(' · ')}
      </Text>
      {/* Avance de la solicitud: Recibida → En estudio → Respuesta */}
      {step > 0 ? (
        <View style={styles.steps} importantForAccessibility="no-hide-descendants">
          {[t('loans.stepReceived'), t('loans.stepStudy'), t('loans.stepAnswer')].map((label, i) => (
            <View key={label} style={styles.step}>
              <View style={[styles.stepBar, i < step && styles.stepDone, i === step - 1 && step < 3 && styles.stepNow]} />
              <Text style={[styles.stepLabel, i < step && styles.stepLabelDone, i === step - 1 && step < 3 && styles.stepLabelNow]}>{label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {lines.map((x) => <Text key={x} style={styles.cardLine}>{x}</Text>)}
      <View style={styles.cardFoot}>
        <Text style={styles.cardCode}>{t('loans.filed')} <Text style={styles.cardCodeStrong}>{loan.code}</Text></Text>
        <Text style={styles.cardLink}>{t('loans.seeDetail')}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  request: { alignSelf: 'flex-start', minWidth: 240 },
  section: { fontSize: 24, fontFamily: fonts.heavy, color: colors.text, letterSpacing: -0.4, marginBottom: spacing.md, marginTop: spacing.sm },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.xl, padding: 22, marginBottom: spacing.lg, ...shadow,
  },
  cardOverdue: { borderWidth: 1.5, borderColor: colors.outBorder },
  cardAmount: { flex: 1, fontSize: 28, fontFamily: fonts.heavy, color: colors.text, letterSpacing: -0.6 },
  steps: { flexDirection: 'row', gap: 8, marginTop: spacing.lg, marginBottom: spacing.sm },
  step: { flex: 1, gap: 6 },
  stepBar: { height: 6, borderRadius: 3, backgroundColor: colors.border },
  stepDone: { backgroundColor: colors.primary },
  stepNow: { backgroundColor: colors.gold },
  stepLabel: { fontSize: 13, fontFamily: fonts.semibold, color: colors.muted },
  stepLabelDone: { color: colors.text },
  stepLabelNow: { color: colors.goldText },
  cardFoot: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.lg,
    paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, borderStyle: 'dashed',
  },
  cardCode: { fontSize: 14, fontFamily: fonts.regular, color: colors.muted },
  cardCodeStrong: { fontFamily: fonts.heavy, color: colors.text },
  cardLink: { fontSize: 15, fontFamily: fonts.bold, color: colors.goldText },
  pressed: { opacity: 0.7 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  cardTitle: { flex: 1, fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  cardMeta: { fontSize: 15, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  cardLine: { fontSize: 15, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.sm },
});
