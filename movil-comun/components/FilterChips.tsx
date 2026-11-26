// =============================================================
// Global Bank · components/FilterChips.tsx  (Paso 8)
// Fila de opciones de filtro ("chips") con desplazamiento horizontal.
// Se comporta como un grupo de opciones (radio): una sola elegida, que se
// anuncia al lector de pantalla como "Cuenta: Todas, seleccionado".
// Área táctil mínima de 48 (TOUCH_MIN) y contraste AA en los dos estados.
// =============================================================

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

export type ChipOption = { value: string; label: string };

type Props = {
  /** Nombre del grupo ("Cuenta", "Tipo de movimiento") */
  label: string;
  options: ChipOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export default function FilterChips({ label, options, value, onChange, disabled = false }: Props) {
  const { t } = useI18n();
  return (
    <View style={styles.wrap}>
      <Text style={styles.label} importantForAccessibility="no" accessibilityElementsHidden>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        keyboardShouldPersistTaps="handled"
      >
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => { if (!selected) onChange(o.value); }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={t('history.filterOptionA11y', { group: label, option: o.label })}
              accessibilityState={{ checked: selected, selected, disabled }}
              style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && styles.pressed, disabled && styles.disabled]}
            >
              <Text style={[styles.text, selected && styles.textOn]} numberOfLines={1}>{o.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.muted, marginBottom: spacing.xs },
  row: { gap: spacing.sm, paddingRight: spacing.lg },
  chip: {
    minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: spacing.lg,
    borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.borderStrong, backgroundColor: colors.surface,
  },
  // Blanco sobre #1A4FA0: 8,0:1 · #1A2433 sobre blanco: 15:1
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.5 },
  text: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  textOn: { color: colors.white },
});
