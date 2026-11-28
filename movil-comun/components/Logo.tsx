// =============================================================
// GlobitiFib · components/Logo.tsx
// Logo de GlobitiFib: la "G" azul noche sobre un cuadro dorado con degradado
// y, al lado, el nombre "Globiti" + "Fib" (Fib en dorado).
// =============================================================

import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { useI18n } from '../lib/i18n';
import { colors, fonts } from '../theme';

type Props = {
  /** Lado del cuadro del logo, en puntos */
  size?: number;
  /** Mostrar el nombre "GlobitiFib" al lado */
  showName?: boolean;
  /** Sobre fondo azul noche: nombre en claro */
  inverted?: boolean;
};

export function LogoMark({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Defs>
        <LinearGradient id="gfLogo" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#F0D9AC" />
          <Stop offset="1" stopColor="#C49B60" />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={40} height={40} rx={11} fill="url(#gfLogo)" />
      <Path d="M27.1 14.4A9 9 0 1 0 29 20.5H20.8" fill="none" stroke={colors.primary} strokeWidth={4}
        strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export default function Logo({ size = 44, showName = true, inverted = false }: Props) {
  const { t } = useI18n();
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel={t('common.logoLabel')}>
      <LogoMark size={size} />
      {showName ? (
        <Text style={[styles.name, { fontSize: Math.max(18, size * 0.62) }, inverted && styles.nameInverted]}>
          Globiti<Text style={[styles.bank, inverted && styles.bankInverted]}>Fib</Text>
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontFamily: fonts.heavy, color: colors.text, letterSpacing: -0.4 },
  bank: { color: colors.goldText },
  nameInverted: { color: colors.onNavy },
  bankInverted: { color: colors.goldLight },
});
