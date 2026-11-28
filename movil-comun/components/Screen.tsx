// =============================================================
// GlobitiFib · components/Screen.tsx
// Contenedor de las pantallas de acceso claras (recuperar, contraseña nueva,
// términos, accesibilidad): franja azul noche arriba con "Atrás", el logo y
// el selector de idioma; contenido sobre fondo crema. Respeta las zonas
// seguras y evita que el teclado tape los campos.
// =============================================================

import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../lib/i18n';
import { colors, spacing, TOUCH_MIN } from '../theme';
import { NavyArc } from './Gold';
import Icon from './Icon';
import LanguageSwitch from './LanguageSwitch';
import Logo from './Logo';

type Props = {
  children: ReactNode;
  /** Muestra el botón "Atrás" en la barra superior */
  onBack?: () => void;
  /** Muestra el selector de idioma arriba a la derecha */
  showLanguage?: boolean;
  /** Contenido centrado verticalmente (bienvenida, avisos) */
  centered?: boolean;
};

export default function Screen({ children, onBack, showLanguage = false, centered = false }: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView style={styles.safe} edges={['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View style={[styles.hero, { paddingTop: insets.top + spacing.md }]}>
            <NavyArc />
            <View style={styles.bar}>
              {onBack ? (
                <Pressable
                  onPress={onBack}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.back')}
                  hitSlop={6}
                  style={({ pressed }) => [styles.back, pressed && { opacity: 0.6 }]}
                >
                  <Icon name="back" color={colors.onNavy} size={22} strokeWidth={2.2} />
                </Pressable>
              ) : null}
              <View style={styles.flex}><Logo size={30} inverted /></View>
              {showLanguage ? <LanguageSwitch dark /> : null}
            </View>
          </View>
          <View style={[styles.content, centered && styles.centered]}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: spacing.xxl * 2 },
  hero: {
    backgroundColor: colors.primary, paddingHorizontal: 20, paddingBottom: 22,
    borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden',
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH_MIN },
  back: {
    width: TOUCH_MIN, height: TOUCH_MIN, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  content: { padding: spacing.xl, flexGrow: 1 },
  centered: { justifyContent: 'center' },
});
