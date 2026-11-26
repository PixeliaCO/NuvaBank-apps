// =============================================================
// Global Bank · components/DateFieldButton.tsx
// Parte visible (común a Android e iPhone) del campo de fecha: etiqueta,
// botón con la fecha elegida, ayuda y error. El selector nativo lo abre
// cada plataforma (DateField.android.tsx / DateField.ios.tsx).
// tone="dark": campo subrayado de las pantallas oscuras (paleta "entry").
// =============================================================

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, entry, entryType, font, fonts, radius, registerType, spacing, TOUCH_MIN } from '../theme';
import { formatIso } from './dateUtils';

type Props = {
  label: string; value: string; error?: string; hint?: string; onOpen: () => void; tone?: 'light' | 'dark';
};

export default function DateFieldButton({ label, value, error, hint, onOpen, tone = 'light' }: Props) {
  const { t, lang } = useI18n();
  const dark = tone === 'dark';
  const shown = value ? formatIso(value, lang) : t('date.placeholder');
  return (
    <View style={[styles.wrap, dark && styles.wrapDark]}>
      <Text style={[styles.label, dark && styles.labelDark]} importantForAccessibility="no">{label}</Text>
      <Pressable
        onPress={() => { touchActivity(); onOpen(); }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityHint={error || hint || t('date.a11yHint')}
        style={({ pressed }) => [
          dark ? styles.fieldDark : styles.field,
          !!error && (dark ? styles.errorLine : styles.errorBorder),
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.value, !value && styles.placeholder, dark && styles.valueDark, dark && !value && styles.placeholderDark]}>
          {shown}
        </Text>
        <View style={[styles.icon, dark && styles.iconDark]} importantForAccessibility="no-hide-descendants">
          <View style={[styles.iconTop, dark && styles.iconTopDark]} />
        </View>
      </Pressable>
      {hint && !error ? <Text style={[styles.hint, dark && styles.hintDark]}>{hint}</Text> : null}
      {error ? (
        <Text style={[styles.error, dark && styles.errorDark]} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, marginBottom: spacing.xs },
  field: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md,
    borderWidth: 1.5, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface,
  },
  errorBorder: { borderColor: colors.out },
  value: { flex: 1, fontSize: font.body, color: colors.text },
  placeholder: { color: colors.muted },
  // Ícono de calendario dibujado con vistas (sin fuentes de íconos)
  icon: { width: 20, height: 18, borderWidth: 2, borderColor: colors.action, borderRadius: 3 },
  iconTop: { height: 4, backgroundColor: colors.action },
  hint: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.muted },
  error: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
  pressed: { opacity: 0.75 },
  // Variante oscura (paleta "entry", igual que UnderlineField)
  wrapDark: { marginBottom: spacing.md },
  labelDark: { fontFamily: fonts.regular, fontWeight: undefined, fontSize: entryType.guide, lineHeight: 22, color: entry.info },
  fieldDark: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: entry.line, paddingVertical: spacing.sm,
  },
  errorLine: { borderBottomColor: entry.error },
  valueDark: { fontFamily: fonts.regular, fontSize: entryType.input, color: entry.white },
  placeholderDark: { color: entry.info },
  iconDark: { borderColor: entry.link },
  iconTopDark: { backgroundColor: entry.link },
  hintDark: { fontFamily: fonts.regular, fontSize: registerType.bullet, color: entry.info, lineHeight: 20 },
  errorDark: { fontFamily: fonts.semibold, fontWeight: undefined, color: entry.error },
});
