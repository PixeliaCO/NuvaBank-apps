// =============================================================
// Global Bank · components/ScheduleTable.tsx  (Paso 8.5)
// Tabla de cuotas (simulación, oferta, abono a capital o el plan del
// crédito). Cada fila se lee completa en el lector de pantalla. Todos los
// valores vienen del servidor (la app no calcula cuotas ni intereses).
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import { formatMoney } from '../lib/accounts/core.js';
import { useI18n } from '../lib/i18n';
import { formatDayShort } from '../lib/loans/labels';
import { colors, font, fonts, radius, spacing } from '../theme';

export type ScheduleItem = {
  number: number;
  dueDate: string;
  amountCents: number | null;
  interestCents: number | null;
  principalCents: number | null;
  balanceAfterCents: number | null;
  /** Solo en el plan del crédito: estado y lo de hoy */
  status?: 'pendiente' | 'en_mora' | 'pagada';
  lateInterestTodayCents?: number | null;
  lateDaysToday?: number | null;
};

export default function ScheduleTable({ rows, title, currency = 'COP' }: { rows: ScheduleItem[]; title?: string; currency?: 'COP' | 'USD' }) {
  const { t, lang } = useI18n();
  // V2.11.0 (31): los montos van en la moneda del crédito
  const formatCOP = (c: number | null | undefined) => formatMoney(c, currency);
  if (!rows.length) return null;
  return (
    <View style={styles.box}>
      {title ? <Text style={styles.title} accessibilityRole="header">{title}</Text> : null}
      {rows.map((r) => {
        const status = r.status === 'pagada' ? t('loans.instPaid') : r.status === 'en_mora' ? t('loans.instOverdue')
          : r.status === 'pendiente' ? t('loans.instPending') : '';
        const late = r.status === 'en_mora' && (r.lateInterestTodayCents ?? 0) > 0
          ? t('loans.instLateToday', { days: r.lateDaysToday ?? 0, amount: formatCOP(r.lateInterestTodayCents ?? 0) }) : '';
        const date = formatDayShort(r.dueDate, lang);
        const split = t('loans.instSplit', {
          interest: formatCOP(r.interestCents), principal: formatCOP(r.principalCents), balance: formatCOP(r.balanceAfterCents),
        });
        const a11y = [t('loans.instNumber', { number: r.number }), date, formatCOP(r.amountCents), split, status, late]
          .filter(Boolean).join('. ');
        return (
          <View key={r.number} style={styles.row} accessible accessibilityLabel={a11y}>
            <View style={styles.top}>
              <Text style={styles.num}>{t('loans.instNumber', { number: r.number })}</Text>
              <Text style={styles.date}>{date}</Text>
              <Text style={[styles.amount, r.status === 'pagada' && styles.paid]}>{formatCOP(r.amountCents)}</Text>
            </View>
            <Text style={styles.sub}>{split}</Text>
            {status ? (
              <Text style={[styles.status, r.status === 'en_mora' && styles.overdue, r.status === 'pagada' && styles.paid]}>
                {late ? `${status} · ${late}` : status}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.md, marginBottom: spacing.lg,
  },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.sm },
  row: { paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  num: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, minWidth: 72 },
  date: { flex: 1, fontSize: font.small, fontFamily: fonts.regular, color: colors.muted },
  amount: { fontSize: font.small, fontFamily: fonts.bold, color: colors.text },
  paid: { color: colors.inText },
  sub: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  status: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.muted, marginTop: 2 },
  overdue: { color: colors.outText },
});
