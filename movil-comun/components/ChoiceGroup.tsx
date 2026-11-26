// =============================================================
// Global Bank · components/ChoiceGroup.tsx
// Grupo de opciones (botones de radio) para listas cortas: país, tipo de
// documento, tipo de registro, parentesco. Cada opción es una fila táctil
// de 48 o más con rol "radio" y su estado marcado/deshabilitado.
// =============================================================

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { touchActivity } from '../lib/session/inactivity';
import { colors, font, radius, spacing, TOUCH_MIN, fonts } from '../theme';

export type Choice = { value: string; label: string; description?: string; disabled?: boolean };

type Props = {
  label: string;
  options: Choice[];
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
};

export default function ChoiceGroup({ label, options, value, onChange, error, hint }: Props) {
  return (
    <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={styles.list}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={o.disabled ? undefined : () => { touchActivity(); onChange(o.value); }}
              accessibilityRole="radio"
              accessibilityLabel={o.description ? `${o.label}. ${o.description}` : o.label}
              accessibilityState={{ checked: selected, disabled: !!o.disabled }}
              style={({ pressed }) => [
                styles.option,
                selected && styles.optionSelected,
                o.disabled && styles.optionDisabled,
                pressed && !o.disabled && styles.pressed,
              ]}
            >
              <View style={[styles.radio, selected && styles.radioSelected]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
              <View style={styles.texts}>
                <Text style={[styles.optionLabel, o.disabled && styles.textDisabled]}>{o.label}</Text>
                {o.description ? (
                  <Text style={[styles.description, o.disabled && styles.textDisabled]}>{o.description}</Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, marginBottom: spacing.xs },
  hint: { fontSize: font.tiny, color: colors.muted, marginBottom: spacing.sm },
  list: { gap: spacing.sm },
  option: {
    minHeight: TOUCH_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  optionSelected: { borderColor: colors.action, backgroundColor: colors.primary50 },
  optionDisabled: { backgroundColor: colors.surface2 },
  pressed: { opacity: 0.75 },
  radio: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.borderStrong,
    alignItems: 'center', justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.action },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.action },
  texts: { flex: 1 },
  optionLabel: { fontSize: font.body, color: colors.text, fontFamily: fonts.semibold },
  description: { fontSize: font.tiny, color: colors.muted, marginTop: 2 },
  textDisabled: { color: colors.muted },
  error: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
});
