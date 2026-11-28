// =============================================================
// GlobitiFib · components/SimulatorNote.tsx  (28 nov 2026)
// Aviso corto de que GlobitiFib es un SIMULADOR bancario (el dinero no es
// real). Va en las pantallas principales: bienvenida, registro, Inicio,
// transferencias, créditos y tarjetas. Lo piden Google Play y el App Store
// para una app con aspecto de banco que no es una entidad financiera.
//   tone="dark"  → sobre fondo azul noche (bienvenida y registro)
//   tone="light" → sobre fondo claro (pantallas internas)
//   detail       → agrega la segunda frase según la pantalla
// =============================================================

import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { colors, fonts, radius, spacing } from '../theme';
import Icon from './Icon';

type Props = { tone?: 'dark' | 'light'; detail?: 'transfer' | 'loan' | 'card' };

export default function SimulatorNote({ tone = 'light', detail }: Props) {
  const { t } = useI18n();
  const dark = tone === 'dark';
  const text = t('simulator.short') + (detail ? ' ' + t(`simulator.${detail}`) : '');
  return (
    <View style={[styles.box, dark ? styles.boxDark : styles.boxLight]} accessible accessibilityRole="text" accessibilityLabel={text}>
      <Icon name="alert" size={16} color={dark ? colors.goldLight : colors.warnText} />
      <Text style={[styles.text, dark ? styles.textDark : styles.textLight]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.md,
    paddingVertical: 8, paddingHorizontal: spacing.md, marginBottom: spacing.md,
  },
  boxLight: { backgroundColor: colors.warnBg, borderWidth: 1, borderColor: colors.warnBorder },
  boxDark: { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(232,203,147,0.35)' },
  text: { flex: 1, fontSize: 12.5, lineHeight: 17, fontFamily: fonts.medium },
  textLight: { color: colors.warnText },
  textDark: { color: 'rgba(255,255,255,0.88)' },
});
