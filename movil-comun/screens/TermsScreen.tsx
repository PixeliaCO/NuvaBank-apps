// =============================================================
// Global Bank · screens/TermsScreen.tsx  (ruta "/terminos")
// Términos de uso y aviso de privacidad DENTRO de la app, con el texto
// completo de web/terminos.html (versión oficial en español). En inglés se
// muestra una traducción marcada "Translation for convenience; the Spanish
// version prevails" y un botón para ver la versión oficial.
// El texto vive en locales/es.json y en.json (terms.sections); **negrita**
// se marca con dobles asteriscos.
// =============================================================

import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import Button from '../components/Button';
import Logo from '../components/Logo';
import Notice from '../components/Notice';
import Screen from '../components/Screen';
import { useI18n, type Lang } from '../lib/i18n';
import en from '../locales/en.json';
import es from '../locales/es.json';
import { colors, font, spacing, fonts } from '../theme';

type Block = { p?: string; li?: string; h?: string };
type Section = { title: string; blocks: Block[] };

const CONTENT: Record<Lang, { heading: string; meta: string; sections: Section[] }> = {
  es: es.terms,
  en: en.terms,
};

/** Convierte "texto **negrita** texto" en piezas de Text. */
function Rich({ text, style }: { text: string; style: object }) {
  const parts = text.split('**');
  return (
    <Text style={style}>
      {parts.map((part, i) => (i % 2 === 1 ? <Text key={i} style={styles.bold}>{part}</Text> : part))}
    </Text>
  );
}

export default function TermsScreen() {
  const { t, lang } = useI18n();
  // Versión que se lee: la del idioma elegido; en inglés se puede ver la oficial
  const [version, setVersion] = useState<Lang>(lang);
  const doc = CONTENT[version];
  const isTranslation = version === 'en';

  return (
    <Screen onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} showLanguage>
      <Logo size={36} />
      <Text style={styles.h1} accessibilityRole="header">{doc.heading}</Text>
      <Text style={styles.meta}>{doc.meta}</Text>

      {isTranslation ? <Notice kind="warn" text={en.terms.translationNote} /> : (
        <Text style={styles.badge}>{t('terms.officialBadge')}</Text>
      )}
      <View style={styles.switch}>
        <Button
          variant="secondary"
          label={isTranslation ? t('terms.switchToEs') : t('terms.switchToEn')}
          onPress={() => setVersion(isTranslation ? 'es' : 'en')}
        />
      </View>

      {doc.sections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.h2} accessibilityRole="header">{section.title}</Text>
          {section.blocks.map((b, i) => {
            if (b.h) return <Text key={i} style={styles.h3} accessibilityRole="header">{b.h}</Text>;
            if (b.li) {
              return (
                <View key={i} style={styles.li}>
                  <Text style={styles.bullet} importantForAccessibility="no">{'•'}</Text>
                  <Rich text={b.li} style={styles.liText} />
                </View>
              );
            }
            return <Rich key={i} text={b.p ?? ''} style={styles.p} />;
          })}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  h1: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginTop: spacing.lg },
  meta: { fontSize: font.small, color: colors.muted, marginTop: spacing.xs, marginBottom: spacing.lg },
  badge: { fontSize: font.tiny, fontFamily: fonts.bold, color: colors.primary700, marginBottom: spacing.sm },
  switch: { marginBottom: spacing.xl },
  section: { marginBottom: spacing.xl },
  h2: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.sm },
  h3: { fontSize: font.body, fontFamily: fonts.bold, color: colors.primary700, marginTop: spacing.md, marginBottom: spacing.xs },
  p: { fontSize: font.small + 1, color: colors.text, lineHeight: 22, marginBottom: spacing.sm },
  li: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm, paddingRight: spacing.sm },
  bullet: { fontSize: font.body, color: colors.primary, lineHeight: 22 },
  liText: { flex: 1, fontSize: font.small + 1, color: colors.text, lineHeight: 22 },
  bold: { fontFamily: fonts.bold },
});
