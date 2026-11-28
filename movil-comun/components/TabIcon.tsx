// =============================================================
// GlobitiFib · components/TabIcon.tsx
// Ícono de la barra de pestañas. La pestaña activa va dentro de una
// "píldora" azul noche con el ícono dorado (estilo GlobitiFib). Decorativo:
// el nombre de la pestaña lo lee el lector de pantalla.
// =============================================================

import type { ColorValue } from 'react-native';
import { StyleSheet, View } from 'react-native';

import { colors } from '../theme';
import Icon from './Icon';

type Props = { name: 'home' | 'accounts' | 'loans' | 'profile'; color: ColorValue; size?: number; focused?: boolean };

const MAP = { home: 'home', accounts: 'card', loans: 'loans', profile: 'user' } as const;

export default function TabIcon({ name, color, size = 24, focused = false }: Props) {
  return (
    <View style={[styles.pill, focused && styles.pillOn]}>
      <Icon name={MAP[name]} color={focused ? colors.goldLight : color} size={size} strokeWidth={focused ? 2.1 : 1.8} />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { width: 64, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.primary },
});
