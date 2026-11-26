// =============================================================
// Global Bank · components/LanguageSwitch.tsx
// Selector visible de idioma (Español / English). La elección se recuerda
// (lib/i18n la guarda en AsyncStorage).
// =============================================================

import { Pressable, StyleSheet, Text, View } from 'react-native';

import * as api from '../lib/api';
import { LANGS, useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

export default function LanguageSwitch({ align = 'end', dark = false }: { align?: 'start' | 'end'; dark?: boolean }) {
  const { t, lang, setLang } = useI18n();
  return (
    <View style={[styles.row, dark && styles.rowDark, align === 'start' && styles.start]} accessibilityRole="radiogroup" accessibilityLabel={t('lang.label')}>
      {LANGS.map((l) => {
        const selected = l === lang;
        return (
          <Pressable
            key={l}
            onPress={() => { setLang(l); api.setMyEmailLanguage(l).catch(() => {}); }}
            accessibilityRole="radio"
            accessibilityLabel={t(`lang.${l}`)}
            accessibilityHint={t('lang.changeHint')}
            accessibilityState={{ checked: selected }}
            style={[styles.chip, selected && styles.chipSelected]}
          >
            <Text style={[styles.text, dark && styles.textDark, selected && styles.textSelected]}>{t(`lang.${l}`)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.xs, padding: 4, borderRadius: radius.pill, backgroundColor: '#F1EADF', alignSelf: 'flex-end' },
  rowDark: { backgroundColor: 'rgba(255,255,255,0.1)' },
  start: { alignSelf: 'flex-start' },
  chip: { minHeight: TOUCH_MIN - 4, minWidth: 64, paddingHorizontal: spacing.md, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  chipSelected: { backgroundColor: colors.primary },
  text: { fontSize: font.small, color: colors.text, fontFamily: fonts.semibold },
  textDark: { color: colors.onNavy },
  textSelected: { color: colors.goldLight, fontFamily: fonts.bold },
});
