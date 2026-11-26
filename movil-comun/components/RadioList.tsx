// =============================================================
// Global Bank · components/RadioList.tsx
// Grupo de opciones de una sola elección para las pantallas oscuras
// (p. ej. tipo de cuenta). Cada opción es un "radio" accesible con su
// descripción; una opción deshabilitada se ve atenuada y se anuncia así.
// =============================================================

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { touchActivity } from '../lib/session/inactivity';
import { entry, entryType, font, fonts, registerType, spacing, TOUCH_MIN } from '../theme';

export type RadioOption = { value: string; label: string; description?: string; disabled?: boolean };

type Props = {
  label: string;
  value: string;
  options: readonly RadioOption[];
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
};

export default function RadioList({ label, value, options, onChange, error, hint }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.label} importantForAccessibility="no">{label}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.group}>
        {options.map((o) => {
          const checked = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={o.disabled ? undefined : () => { touchActivity(); onChange(o.value); }}
              accessibilityRole="radio"
              accessibilityLabel={o.description ? `${o.label}. ${o.description}` : o.label}
              accessibilityState={{ checked, disabled: !!o.disabled }}
              style={({ pressed }) => [
                styles.option, checked && styles.optionChecked, !!error && styles.optionError,
                o.disabled && styles.disabled, pressed && !o.disabled && styles.pressed,
              ]}
            >
              <View style={[styles.circle, checked && styles.circleChecked]}>
                {checked ? <View style={styles.dot} /> : null}
              </View>
              <View style={styles.texts}>
                <Text style={styles.optionLabel}>{o.label}</Text>
                {o.description ? <Text style={styles.description}>{o.description}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { fontFamily: fonts.regular, fontSize: entryType.guide, lineHeight: 22, color: entry.info, marginBottom: spacing.sm },
  group: { gap: spacing.sm },
  option: {
    minHeight: TOUCH_MIN + 8, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderWidth: 1, borderColor: entry.line, borderRadius: 14, backgroundColor: entry.panel,
  },
  optionChecked: { borderColor: entry.link, borderWidth: 2 },
  optionError: { borderColor: entry.error },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
  circle: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: entry.line,
    alignItems: 'center', justifyContent: 'center',
  },
  circleChecked: { borderColor: entry.link },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: entry.link },
  texts: { flex: 1 },
  optionLabel: { fontFamily: fonts.semibold, fontSize: entryType.option, color: entry.white, lineHeight: 24 },
  description: { fontFamily: fonts.regular, fontSize: registerType.bullet, color: entry.info, lineHeight: 20 },
  hint: { marginTop: spacing.sm, fontFamily: fonts.regular, fontSize: registerType.bullet, color: entry.info, lineHeight: 20 },
  error: { marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: font.tiny, color: entry.error },
});
