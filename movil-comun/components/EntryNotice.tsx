// =============================================================
// Global Bank · components/EntryNotice.tsx
// Aviso para las pantallas oscuras (registro): franja de color a la
// izquierda y texto claro. Los errores se anuncian al lector de pantalla.
// Contraste sobre #101222: texto #EDEEF6 16,9:1.
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import { entry, fonts, registerType, spacing } from '../theme';

type Props = { kind?: 'info' | 'error'; text: string };

export default function EntryNotice({ kind = 'info', text }: Props) {
  if (!text) return null;
  const error = kind === 'error';
  return (
    <View
      style={[styles.box, error && styles.boxError]}
      accessible
      accessibilityRole={error ? 'alert' : 'text'}
      accessibilityLiveRegion={error ? 'assertive' : 'polite'}
    >
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: entry.panel, borderWidth: 1, borderColor: entry.panelBorder, borderLeftWidth: 4,
    borderLeftColor: entry.link, borderRadius: 14, padding: spacing.md, marginBottom: spacing.lg,
  },
  boxError: { borderLeftColor: entry.error },
  text: { color: entry.option, fontFamily: fonts.regular, fontSize: registerType.help, lineHeight: 22 },
});
