// =============================================================
// Global Bank · components/UnderlineField.tsx
// Campo "subrayado" para fondos oscuros (recuadro de la pantalla de entrada):
// arriba el texto guía en gris claro (y, en contraseñas, el enlace
// "Mostrar / Ocultar" a la derecha); debajo una línea fina donde se escribe
// (sin caja), con un elemento opcional a la derecha de la línea (trailing,
// p. ej. el ícono de biometría). Al enfocar, la línea se resalta en azul
// claro. Error debajo en rojo claro.
// hints: ayudas en viñetas debajo de la línea (p. ej. reglas del nombre de
// usuario); el lector de pantalla las lee como ayuda del campo.
// optional: agrega "(opcional)" a la etiqueta.
// Contraste sobre #161C29: guía #C9D2DF (11:1), texto blanco (17:1),
// enlace #8FB8F2 (8,4:1), error #FF9B9B (8,5:1), línea #5F6986 (3,1:1).
// =============================================================

import { forwardRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { entry, entryType, font, fonts, registerType, spacing, TOUCH_MIN } from '../theme';

// Colores del campo sobre el recuadro oscuro (paleta "entry" del tema)
export const DARK = {
  guide: entry.info,
  text: entry.white,
  line: entry.line,
  focus: entry.link,
  link: entry.link,
  error: entry.error,
} as const;

type Props = Omit<TextInputProps, 'style' | 'onChangeText' | 'value'> & {
  /** Texto guía (también es la etiqueta accesible) */
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Mensaje de error ya traducido ('' si no hay error) */
  error?: string;
  /** Campo de contraseña con enlace "Mostrar / Ocultar" */
  password?: boolean;
  /** Elemento a la derecha de la línea (p. ej. ícono de biometría) */
  trailing?: ReactNode;
  /** Ayudas en viñetas debajo del campo (ya traducidas) */
  hints?: string[];
  /** Campo opcional: agrega "(opcional)" a la etiqueta */
  optional?: boolean;
};

const UnderlineField = forwardRef<TextInputInstance, Props>(function UnderlineField(
  { label: baseLabel, value, onChangeText, error, password, trailing, hints, optional, ...rest },
  ref,
) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(true);
  const [focused, setFocused] = useState(false);
  const hasError = !!error;
  const label = optional ? `${baseLabel} ${t('common.optional')}` : baseLabel;
  const help = hints && hints.length > 0 ? hints.join(' ') : undefined;

  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <Text style={styles.guide} importantForAccessibility="no">{label}</Text>
        {password ? (
          <Pressable
            onPress={() => setHidden((h) => !h)}
            accessibilityRole="button"
            accessibilityLabel={hidden ? t('common.showPassword') : t('common.hidePassword')}
            style={styles.toggle}
          >
            <Text style={styles.toggleText}>{hidden ? t('common.show') : t('common.hide')}</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={[styles.lineRow, focused && styles.lineFocused, hasError && styles.lineError]}>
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
          accessibilityLabel={label}
          accessibilityHint={hasError ? error : help}
          selectionColor={DARK.focus}
          cursorColor={DARK.focus}
          style={styles.input}
        />
        {trailing ?? null}
      </View>
      {hints && hints.length > 0 ? (
        // Ya se leen como ayuda del campo: se ocultan al lector para no repetirlas
        <View style={styles.hints} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {hints.map((h) => (
            <View key={h} style={styles.hintRow}>
              <Text style={styles.hintBullet}>{'•'}</Text>
              <Text style={styles.hintText}>{h}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {hasError ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}
    </View>
  );
});

export default UnderlineField;

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  top: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md, minHeight: 24 },
  // "Escribe tu correo / contraseña": Open Sans Regular 20
  guide: { flex: 1, fontFamily: fonts.regular, fontSize: entryType.guide, lineHeight: 22, color: DARK.guide, paddingBottom: spacing.xs },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: DARK.line,
  },
  lineFocused: { borderBottomWidth: 2, borderBottomColor: DARK.focus },
  lineError: { borderBottomColor: DARK.error },
  input: {
    flex: 1,
    minHeight: TOUCH_MIN,
    paddingVertical: spacing.sm,
    paddingHorizontal: 0,
    fontFamily: fonts.regular,
    fontSize: entryType.input,
    color: DARK.text,
  },
  error: { marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: font.tiny, color: DARK.error },
  hints: { marginTop: spacing.xs, gap: 2 },
  hintRow: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.sm },
  hintBullet: { color: DARK.guide, fontFamily: fonts.regular, fontSize: registerType.bullet, lineHeight: 20 },
  hintText: { flex: 1, color: DARK.guide, fontFamily: fonts.regular, fontSize: registerType.bullet, lineHeight: 20 },
  toggle: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, justifyContent: 'flex-end', alignItems: 'flex-end', paddingBottom: spacing.xs },
  // "Mostrar / Ocultar": Open Sans Semibold 20
  toggleText: { color: DARK.link, fontFamily: fonts.semibold, fontSize: entryType.show, textDecorationLine: 'underline' },
});
