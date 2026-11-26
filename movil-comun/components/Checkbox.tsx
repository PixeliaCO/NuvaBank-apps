// =============================================================
// Global Bank · components/Checkbox.tsx
// Casilla nativa accesible (rol "checkbox"). Toda la fila es táctil.
// disabled: se ve atenuada, no responde y el lector la anuncia como deshabilitada.
// tone="dark": para fondos oscuros (texto blanco grande, nota gris claro,
// casilla cuadrada con borde gris lavanda).
// note: texto corto debajo (p. ej. "Próximamente"), leído junto a la etiqueta.
// =============================================================

import { Pressable, StyleSheet, Text, View } from 'react-native';

import { touchActivity } from '../lib/session/inactivity';
import { colors, entry, entryType, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

type Props = {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  disabled?: boolean;
  note?: string;
  tone?: 'light' | 'dark';
};

export default function Checkbox({ label, checked, onChange, error, disabled = false, note, tone = 'light' }: Props) {
  const dark = tone === 'dark';
  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={disabled ? undefined : () => { touchActivity(); onChange(!checked); }}
        accessibilityRole="checkbox"
        accessibilityLabel={note ? label + '. ' + note : label}
        accessibilityState={{ checked, disabled }}
        style={({ pressed }) => [styles.row, pressed && !disabled && styles.pressed, disabled && styles.disabled]}
      >
        <View style={[styles.box, dark && styles.boxDark, checked && (dark ? styles.boxDarkChecked : styles.boxChecked), !!error && styles.boxError]}>
          {checked ? <Text style={styles.check}>{'✓'}</Text> : null}
        </View>
        <View style={styles.texts}>
          <Text style={[styles.label, dark && styles.labelDark]}>{label}</Text>
          {note ? <Text style={[styles.note, dark && styles.noteDark]}>{note}</Text> : null}
        </View>
      </Pressable>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, minHeight: TOUCH_MIN, paddingVertical: spacing.xs },
  pressed: { opacity: 0.75 },
  box: {
    width: 26, height: 26, marginTop: 1, borderRadius: radius.sm - 2, borderWidth: 2,
    borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  boxChecked: { backgroundColor: colors.action, borderColor: colors.action },
  // Marcada sobre fondo oscuro: azul de acción de las pantallas de acceso
  boxDarkChecked: { backgroundColor: entry.action, borderColor: entry.action },
  boxError: { borderColor: colors.out },
  check: { color: colors.white, fontSize: 16, fontFamily: fonts.heavy, lineHeight: 18 },
  texts: { flex: 1 },
  note: { fontSize: font.tiny, color: colors.muted, marginTop: 2 },
  disabled: { opacity: 0.55 },
  // Variante oscura (paleta "entry"; sobre #101222: #EDEEF6 16,9:1, #B9BEDC 10,7:1)
  // Borde #626A9B sobre #101222: 3,6:1 (mínimo 3:1 para controles)
  boxDark: { borderColor: entry.line, backgroundColor: 'transparent', borderRadius: 7, width: 24, height: 24 },
  // "Recuérdame" / "Usar Face ID / huella": Open Sans Regular 23
  labelDark: { color: entry.option, fontFamily: fonts.regular, fontSize: entryType.option, lineHeight: 24 },
  noteDark: { color: entry.info, fontFamily: fonts.regular, fontSize: entryType.note, lineHeight: 18 },
  label: { fontSize: font.small, color: colors.text, lineHeight: 20 },
  error: { marginTop: spacing.xs, marginLeft: 38, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
});
