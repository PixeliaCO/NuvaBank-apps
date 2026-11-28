// =============================================================
// GlobitiFib · components/Gold.tsx
// Fondos de la identidad GlobitiFib, dibujados con react-native-svg:
//  - GoldFill: degradado dorado (#EFD6A6 → #C9A26A), con arco decorativo opcional.
//  - NavyArc: el arco tenue que adorna los encabezados azul noche.
// Se ponen como primer hijo de una vista con overflow 'hidden'.
// =============================================================

import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export function GoldFill({ arc = true, dark = false }: { arc?: boolean; dark?: boolean }) {
  const id = `gfGold${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={dark ? '#1A2E48' : '#EFD6A6'} />
            <Stop offset="1" stopColor={dark ? '#0B1A2C' : '#C9A26A'} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {arc ? (
        <View style={styles.arcBox}>
          <Svg width={260} height={260}>
            <Circle cx={130} cy={130} r={100} stroke="#FFFFFF" strokeOpacity={dark ? 0.06 : 0.22}
              strokeWidth={40} fill="none" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

export function NavyArc() {
  return (
    <View style={styles.navyArc} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width={340} height={340}>
        <Circle cx={170} cy={170} r={130} stroke="#FFFFFF" strokeOpacity={0.07} strokeWidth={46} fill="none" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  arcBox: { position: 'absolute', right: -70, bottom: -110 },
  navyArc: { position: 'absolute', right: -120, top: -150 },
});
