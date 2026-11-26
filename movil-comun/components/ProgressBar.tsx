// =============================================================
// Global Bank · components/ProgressBar.tsx
// Barra de progreso del registro por pasos ("Paso 2 de 5").
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { colors, font, radius, spacing, fonts } from '../theme';

type Props = { current: number; total: number; title: string };

export default function ProgressBar({ current, total, title }: Props) {
  const { t } = useI18n();
  const pct = Math.max(0, Math.min(1, current / total));
  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('register.progressLabel', { current, total })}
      accessibilityValue={{ min: 0, max: total, now: current }}
    >
      <Text style={styles.step}>{t('register.stepOf', { current, total })}</Text>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.xl },
  step: { fontSize: font.tiny, color: colors.muted, fontFamily: fonts.semibold, textTransform: 'uppercase', letterSpacing: 0.5 },
  title: { fontSize: font.subtitle + 2, fontFamily: fonts.bold, color: colors.text, marginTop: 2, marginBottom: spacing.md },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill, backgroundColor: colors.action },
});
