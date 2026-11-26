// =============================================================
// Global Bank · screens/AccessibilityScreen.tsx  (ruta "/accesibilidad")
// Compromiso de accesibilidad de la app (texto propio, en locales/).
// Disponible con o sin sesión. Al principio, la sección "Idioma / Language"
// con el selector de idioma (se movió aquí desde la pantalla de entrada).
// =============================================================

import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import LanguageSwitch from '../components/LanguageSwitch';
import Logo from '../components/Logo';
import Screen from '../components/Screen';
import { useI18n } from '../lib/i18n';
import { colors, font, spacing, fonts } from '../theme';

const ITEMS = ['a11y.touch', 'a11y.readers', 'a11y.contrast', 'a11y.language'] as const;

export default function AccessibilityScreen() {
  const { t } = useI18n();
  return (
    <Screen onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <Logo size={36} />
      <Text style={styles.title} accessibilityRole="header">{t('a11y.title')}</Text>
      {/* Idioma: por defecto el del celular; la elección se recuerda (lib/i18n) */}
      <View style={styles.langBox}>
        <Text style={styles.h2} accessibilityRole="header">{t('a11y.languageTitle')}</Text>
        <Text style={styles.small}>{t('a11y.languageHint')}</Text>
        <LanguageSwitch align="start" />
      </View>
      <Text style={styles.p}>{t('a11y.intro')}</Text>
      {ITEMS.map((key) => (
        <View key={key} style={styles.li}>
          <Text style={styles.bullet} importantForAccessibility="no">{'•'}</Text>
          <Text style={styles.liText}>{t(key)}</Text>
        </View>
      ))}
      <Text style={[styles.p, styles.contact]}>{t('a11y.contact')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.md },
  langBox: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: spacing.lg, marginBottom: spacing.xl, gap: spacing.sm },
  h2: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  small: { fontSize: font.small, color: colors.muted, lineHeight: 20 },
  p: { fontSize: font.body, color: colors.text, lineHeight: 23, marginBottom: spacing.md },
  li: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm, paddingRight: spacing.sm },
  bullet: { fontSize: font.body, color: colors.primary, lineHeight: 23 },
  liText: { flex: 1, fontSize: font.body, color: colors.text, lineHeight: 23 },
  contact: { marginTop: spacing.md },
});
