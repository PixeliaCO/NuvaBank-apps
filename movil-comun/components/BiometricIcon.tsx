// =============================================================
// Global Bank · components/BiometricIcon.tsx
// Ícono propio de biometría (dibujado con react-native-svg): un marco de
// cuatro esquinas con una carita simple. Va a la derecha de la línea del
// correo en la pantalla de entrada, en azul claro.
// La biometría TODAVÍA NO está implementada (requiere un diseño de seguridad
// aprobado): el botón está deshabilitado y, al tocarlo, solo avisa
// "Próximamente".
// =============================================================

import { Alert, Pressable, StyleSheet } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { TOUCH_MIN } from '../theme';

type Props = {
  color: string;
  /** Etiqueta accesible, p. ej. "Face ID, próximamente" */
  label: string;
  /** Título y texto del aviso al tocarlo */
  title: string;
  message: string;
};

export default function BiometricIcon({ color, label, title, message }: Props) {
  return (
    <Pressable
      onPress={() => Alert.alert(title, message)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: true }}
      style={({ pressed }) => [styles.touch, pressed && styles.pressed]}
    >
      <Svg width={28} height={28} viewBox="0 0 28 28">
        {/* Esquinas del marco */}
        <Path d="M2 9V5a3 3 0 0 1 3-3h4M19 2h4a3 3 0 0 1 3 3v4M26 19v4a3 3 0 0 1-3 3h-4M9 26H5a3 3 0 0 1-3-3v-4"
          fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
        {/* Ojos, nariz y sonrisa */}
        <Circle cx={10} cy={11} r={1.4} fill={color} />
        <Circle cx={18} cy={11} r={1.4} fill={color} />
        <Path d="M14 11v4h-1.5" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M10 19c2.2 2 5.8 2 8 0" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: { minWidth: TOUCH_MIN, minHeight: TOUCH_MIN, alignItems: 'flex-end', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
