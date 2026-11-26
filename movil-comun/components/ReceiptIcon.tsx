// =============================================================
// Global Bank · components/ReceiptIcon.tsx  (Paso 8.5)
// Ícono del título del comprobante, dibujado con react-native-svg (propio de
// Global Bank, sin librerías de íconos de terceros). Verde lo que entra, rojo
// coral lo que sale y azul de la marca lo neutro. Decorativo: el título dice
// el tipo en texto.
// =============================================================

import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import type { ReceiptIconName, ReceiptTone } from '../lib/receipts/receiptLayout';
import { colors } from '../theme';

const TONE = {
  in: { bg: colors.inBg, fg: colors.in },
  out: { bg: colors.outBg, fg: colors.out },
  neutral: { bg: colors.primary50, fg: colors.primary },
} as const;

export default function ReceiptIcon({ name, tone, size = 56 }: { name: ReceiptIconName; tone: ReceiptTone; size?: number }) {
  const c = TONE[tone] ?? TONE.neutral;
  const s = 2;
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none">
        {name === 'send' ? <Path d="M6 18 18 6M9 6h9v9" stroke={c.fg} strokeWidth={s} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {name === 'receive' ? <Path d="M18 6 6 18M15 18H6V9" stroke={c.fg} strokeWidth={s} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {name === 'swap' ? <Path d="M4 8h14l-3-3M20 16H6l3 3" stroke={c.fg} strokeWidth={s} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {name === 'loan' ? (
          <>
            <Rect x={3} y={6} width={18} height={12} rx={2} stroke={c.fg} strokeWidth={s} />
            <Path d="M12 9v6M10 10.5c0-.8.9-1.5 2-1.5s2 .7 2 1.5-1 1.2-2 1.5-2 .7-2 1.5.9 1.5 2 1.5 2-.7 2-1.5" stroke={c.fg} strokeWidth={1.6} strokeLinecap="round" />
          </>
        ) : null}
        {/* V2.22.0 (42): tarjeta de crédito (sin números: es un dibujo genérico) */}
        {name === 'card' ? (
          <>
            <Rect x={3} y={6} width={18} height={12} rx={2} stroke={c.fg} strokeWidth={s} />
            <Path d="M3 10h18M7 15h4" stroke={c.fg} strokeWidth={s} strokeLinecap="round" />
          </>
        ) : null}
        {name === 'cash' ? (
          <>
            <Rect x={3} y={7} width={18} height={10} rx={2} stroke={c.fg} strokeWidth={s} />
            <Path d="M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4z" stroke={c.fg} strokeWidth={s} />
          </>
        ) : null}
        {name === 'atm' ? (
          <>
            <Rect x={4} y={3} width={16} height={11} rx={2} stroke={c.fg} strokeWidth={s} />
            <Path d="M8 18h8M10 21h4M8 8h8" stroke={c.fg} strokeWidth={s} strokeLinecap="round" />
          </>
        ) : null}
        {name === 'bank' ? <Path d="M3 10 12 4l9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" stroke={c.fg} strokeWidth={s} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {name === 'reverse' ? <Path d="M9 7H5V3M5.5 7A8 8 0 1 1 4 12" stroke={c.fg} strokeWidth={s} strokeLinecap="round" strokeLinejoin="round" /> : null}
      </Svg>
    </View>
  );
}
