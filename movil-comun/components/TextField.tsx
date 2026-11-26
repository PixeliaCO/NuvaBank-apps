// =============================================================
// Global Bank · components/TextField.tsx
// Campo de texto nativo con etiqueta visible, ayuda y error. El error se
// anuncia al lector de pantalla (accessibilityLiveRegion / role alert).
// Cada letra escrita cuenta como actividad (cierre por inactividad).
// =============================================================

import { forwardRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

type Props = Omit<TextInputProps, 'style' | 'onChangeText' | 'value'> & {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Mensaje de error ya traducido ('' si no hay error) */
  error?: string;
  hint?: string;
  optional?: boolean;
  /** Campo de contraseña con botón "Mostrar / Ocultar" */
  password?: boolean;
  /** Ayuda larga: se ve solo al tocar el ícono "?" junto a la etiqueta */
  help?: string;
};

const TextField = forwardRef<TextInputInstance, Props>(function TextField(
  { label, value, onChangeText, error, hint, optional, password, help, ...rest },
  ref,
) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const hasError = !!error;
  // La etiqueta accesible junta etiqueta, ayuda y error para que se lean juntos
  const a11yLabel = [label, optional ? t('common.optional') : '', hint ?? ''].filter(Boolean).join('. ');

  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, help ? styles.labelFlex : null]}>
          {label}
          {optional ? <Text style={styles.optional}> {t('common.optional')}</Text> : null}
        </Text>
        {help ? (
          <Pressable
            onPress={() => setHelpOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={t('common.help')}
            accessibilityState={{ expanded: helpOpen }}
            hitSlop={10}
            style={[styles.helpBtn, helpOpen && styles.helpBtnOn]}
          >
            <Text style={[styles.helpMark, helpOpen && styles.helpMarkOn]}>?</Text>
          </Pressable>
        ) : null}
      </View>
      {help && helpOpen ? <Text style={styles.helpText}>{help}</Text> : null}
      <View style={[styles.inputRow, focused && styles.focused, hasError && styles.errorBorder]}>
        <TextInput
          {...rest}
          ref={ref}
          value={value}
          onChangeText={(text) => {
            touchActivity();
            onChangeText(text);
          }}
          onFocus={(e) => { setFocused(true); rest.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); rest.onBlur?.(e); }}
          secureTextEntry={password ? hidden : rest.secureTextEntry}
          placeholderTextColor={colors.muted}
          accessibilityLabel={a11yLabel}
          accessibilityHint={hasError ? error : undefined}
          style={styles.input}
        />
        {password ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? t('common.showPassword') : t('common.hidePassword')}
            style={styles.toggle}
            hitSlop={6}
          >
            <Text style={styles.toggleText}>{hidden ? t('common.show') : t('common.hide')}</Text>
          </Pressable>
        ) : null}
      </View>
      {hint && !hasError ? <Text style={styles.hint}>{hint}</Text> : null}
      {hasError ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
});

export default TextField;

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  label: { fontSize: font.body - 1, fontFamily: fonts.bold, color: colors.text },
  labelFlex: { flexShrink: 1 },
  helpBtn: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.goldDark,
    alignItems: 'center', justifyContent: 'center',
  },
  helpBtnOn: { backgroundColor: colors.goldDark },
  helpMark: { fontSize: 13, lineHeight: 16, fontFamily: fonts.bold, color: colors.goldDark },
  helpMarkOn: { color: colors.surface },
  helpText: {
    fontSize: font.tiny, fontFamily: fonts.regular, color: colors.text, lineHeight: 18,
    backgroundColor: colors.surface2, borderRadius: 12, padding: spacing.md, marginBottom: spacing.sm,
  },
  optional: { fontFamily: fonts.regular, color: colors.muted },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 18,
    backgroundColor: colors.surface2,
  },
  focused: { borderColor: colors.goldDark, backgroundColor: colors.surface },
  errorBorder: { borderColor: colors.out },
  input: {
    flex: 1,
    minHeight: 54,
    paddingHorizontal: spacing.lg,
    fontSize: font.body + 1,
    fontFamily: fonts.medium,
    color: colors.text,
  },
  toggle: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, paddingHorizontal: spacing.md, justifyContent: 'center' },
  toggleText: { color: colors.action700, fontFamily: fonts.semibold, fontSize: font.small },
  hint: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.muted },
  error: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
});
