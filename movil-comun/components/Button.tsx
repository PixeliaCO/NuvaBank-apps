// =============================================================
// GlobitiFib · components/Button.tsx
// Botón nativo accesible: rol "button", área táctil de 48 o más, estado
// deshabilitado/ocupado anunciado al lector de pantalla. Mientras `loading`
// es true el botón no responde (evita el doble envío).
// Estilo GlobitiFib: principal dorado con degradado y texto azul noche;
// "dark" azul noche con texto dorado; secundario blanco con borde crema.
// =============================================================

import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, entryType, font, fonts, spacing, TOUCH_MIN } from '../theme';
import { GoldFill } from './Gold';
import Icon from './Icon';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'link' | 'dark' | 'danger';
  loading?: boolean;
  /** Texto mientras carga (p. ej. "Ingresando…") */
  loadingLabel?: string;
  disabled?: boolean;
  accessibilityHint?: string;
  /** Botón grande de las pantallas de acceso */
  square?: boolean;
  /** Flecha ↗ al lado del texto (desde el 24 nov 2026 no sale por defecto: banco serio) */
  arrow?: boolean;
};

export default function Button({
  label, onPress, variant = 'primary', loading = false, loadingLabel, disabled = false, accessibilityHint, square = false, arrow,
}: Props) {
  const inactive = disabled || loading;
  const text = loading && loadingLabel ? loadingLabel : label;
  const isPrimary = variant === 'primary';
  const showArrow = (arrow ?? false) && !loading;
  const fg = isPrimary ? colors.primary
    : variant === 'dark' ? colors.goldLight
      : variant === 'danger' ? colors.outText
        : variant === 'secondary' ? colors.text : colors.action700;
  return (
    <Pressable
      onPress={inactive ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      hitSlop={variant === 'link' ? 8 : 0}
      style={({ pressed }) => [
        styles.base,
        isPrimary && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'dark' && styles.dark,
        variant === 'danger' && styles.danger,
        variant === 'link' && styles.link,
        square && styles.square,
        pressed && !inactive && styles.pressed,
        inactive && variant !== 'link' && styles.inactive,
      ]}
    >
      {isPrimary ? <GoldFill arc={false} /> : null}
      <View style={styles.content}>
        {loading ? <ActivityIndicator color={fg} /> : null}
        <Text style={[styles.label, { color: fg }, square && styles.labelLarge]}>{text}</Text>
        {showArrow ? <Icon name="arrow" color={fg} size={18} strokeWidth={2.2} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: 18,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  primary: { backgroundColor: colors.gold },
  secondary: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  dark: { backgroundColor: colors.primary },
  danger: { backgroundColor: colors.outBg, borderWidth: 1, borderColor: colors.outBorder },
  link: { backgroundColor: 'transparent', paddingHorizontal: spacing.sm, minHeight: TOUCH_MIN },
  pressed: { opacity: 0.82 },
  inactive: { opacity: 0.5 },
  square: { minHeight: 56 },
  labelLarge: { fontSize: entryType.button },
  content: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { fontSize: font.body + 1, fontFamily: fonts.bold, textAlign: 'center' },
});
