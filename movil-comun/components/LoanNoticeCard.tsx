// =============================================================
// Global Bank · components/LoanNoticeCard.tsx  (Paso 8.5)
// Aviso de cobro de un crédito (mis_avisos_prestamos): oferta disponible o por
// vencer, cuota por vencer o vencida. Se muestra arriba de la pestaña
// Créditos y como tarjeta en Inicio; tocarlo abre el detalle del crédito.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LoanNotice } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { loanNoticeText } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

const TONE = {
  error: { bg: colors.outBg, border: colors.outBorder, fg: colors.outText },
  warn: { bg: colors.warnBg, border: colors.warnBorder, fg: colors.warnText },
  info: { bg: colors.primary50, border: colors.primary50, fg: colors.primary700 },
  success: { bg: colors.inBg, border: colors.inBorder, fg: colors.inText },
  neutral: { bg: colors.surface, border: colors.border, fg: colors.text },
} as const;

export default function LoanNoticeCard({ notice }: { notice: LoanNotice }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const text = loanNoticeText(notice, t, lang);
  const c = TONE[text.tone] ?? TONE.neutral;
  return (
    <Pressable
      onPress={() => { touchActivity(); router.push({ pathname: '/credito/[id]', params: { id: notice.loanId } }); }}
      accessibilityRole="button"
      accessibilityLabel={`${text.title}. ${text.body}`}
      accessibilityHint={t('loans.noticeA11yHint')}
      style={({ pressed }) => [styles.card, { backgroundColor: c.bg, borderColor: c.border }, pressed && styles.pressed]}
    >
      <View style={styles.texts}>
        <Text style={[styles.title, { color: c.fg }]}>{text.title}</Text>
        <Text style={styles.body}>{text.body}</Text>
      </View>
      <Text style={[styles.chevron, { color: c.fg }]} importantForAccessibility="no">›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderRadius: radius.md,
    padding: spacing.md, marginBottom: spacing.md, minHeight: TOUCH_MIN,
  },
  pressed: { opacity: 0.7 },
  texts: { flex: 1 },
  title: { fontSize: font.small, fontFamily: fonts.bold },
  body: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: 2, lineHeight: 20 },
  chevron: { fontSize: 24, fontFamily: fonts.bold },
});
