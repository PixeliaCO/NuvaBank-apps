// =============================================================
// Global Bank · components/Notice.tsx
// Aviso en caja de color (error, información, éxito). Los errores se
// anuncian al lector de pantalla en cuanto aparecen.
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import { colors, font, radius, spacing, fonts } from '../theme';

type Props = { kind?: 'error' | 'info' | 'success' | 'warn'; text: string; title?: string };

export default function Notice({ kind = 'info', text, title }: Props) {
  if (!text) return null;
  const palette = {
    error: { bg: colors.outBg, bd: colors.outBorder, fg: colors.outText },
    info: { bg: colors.primary50, bd: colors.primary50, fg: colors.text },
    success: { bg: colors.inBg, bd: colors.inBorder, fg: colors.inText },
    warn: { bg: colors.warnBg, bd: colors.warnBorder, fg: colors.warnText },
  }[kind];
  return (
    <View
      style={[styles.box, { backgroundColor: palette.bg, borderColor: palette.bd }]}
      accessible
      accessibilityRole={kind === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion={kind === 'error' ? 'assertive' : 'polite'}
    >
      {title ? <Text style={[styles.title, { color: palette.fg }]}>{title}</Text> : null}
      <Text style={[styles.text, { color: palette.fg }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  title: { fontSize: font.small, fontFamily: fonts.bold, marginBottom: 2 },
  text: { fontSize: font.small, lineHeight: 20 },
});
