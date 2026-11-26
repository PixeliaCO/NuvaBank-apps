// =============================================================
// Global Bank · components/StepSegments.tsx
// Barra de progreso del registro en segmentos: un segmento por paso; el
// paso actual en el azul de acción (entry.action) y los demás en gris
// lavanda (entry.line). Para el lector de pantalla es una barra de progreso
// que anuncia "Paso X de N".
// =============================================================

import { StyleSheet, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { entry, spacing } from '../theme';

type Props = { current: number; total: number };

export default function StepSegments({ current, total }: Props) {
  const { t } = useI18n();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('register.progressLabel', { current, total })}
      accessibilityValue={{ min: 1, max: total, now: current }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[styles.segment, i + 1 === current && styles.current]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  segment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: entry.line },
  current: { backgroundColor: entry.action, height: 6 },
});
