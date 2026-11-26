// =============================================================
// Global Bank · components/StatusChip.tsx  (Paso 8.5)
// Chip de estado (créditos y reclamos). El color solo acompaña: el estado
// también se dice en texto. Contraste AA con las variantes oscuras del tema.
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import type { Tone } from '../lib/loans/labels';
import { colors, fonts, radius, spacing } from '../theme';

const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  info: { bg: colors.primary50, fg: colors.primary700, border: colors.primary50 },
  success: { bg: colors.inBg, fg: colors.inText, border: colors.inBorder },
  warn: { bg: colors.warnBg, fg: colors.warnText, border: colors.warnBorder },
  error: { bg: colors.outBg, fg: colors.outText, border: colors.outBorder },
  neutral: { bg: colors.surface2, fg: colors.muted, border: colors.border },
};

export default function StatusChip({ label, tone }: { label: string; tone: Tone }) {
  const c = TONES[tone] ?? TONES.neutral;
  return (
    <View style={[styles.chip, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.text, { color: c.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  text: { fontSize: 12, fontFamily: fonts.semibold },
});
