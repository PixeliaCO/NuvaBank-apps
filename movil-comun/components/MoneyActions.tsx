// =============================================================
// GlobitiFib · components/MoneyActions.tsx  (Paso 7)
// Accesos rápidos "Transferir · Consignar · Retirar" (Inicio y detalle de
// cuenta). Con `fromId` la pantalla abre con esa cuenta elegida (el
// parámetro solo preselecciona: la pantalla revisa que sea propia y activa).
// Los accesos no deciden nada de dinero: solo abren la pantalla.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, fonts, radius, spacing, TOUCH_MIN, shadow } from '../theme';
import Icon from './Icon';

type Route = '/transferir' | '/consignar' | '/retirar';

export default function MoneyActions({ fromId, disabled = false }: { fromId?: string; disabled?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const items: { route: Route; label: string; icon: 'transfer' | 'down' | 'up'; a11y: string }[] = [
    { route: '/transferir', label: t('money.actionTransfer'), icon: 'transfer', a11y: t('money.actionTransferA11y') },
    { route: '/consignar', label: t('money.actionDeposit'), icon: 'down', a11y: t('money.actionDepositA11y') },
    { route: '/retirar', label: t('money.actionWithdraw'), icon: 'up', a11y: t('money.actionWithdrawA11y') },
  ];
  return (
    <View style={styles.row}>
      {items.map((it) => (
        <Pressable
          key={it.route}
          disabled={disabled}
          onPress={() => {
            touchActivity();
            router.push(fromId ? { pathname: it.route, params: { desde: fromId } } : it.route);
          }}
          accessibilityRole="button"
          accessibilityLabel={it.a11y}
          accessibilityState={{ disabled }}
          style={({ pressed }) => [styles.item, pressed && styles.pressed, disabled && styles.disabled]}
        >
          <View style={[styles.icon, TONE[it.icon].box]} importantForAccessibility="no-hide-descendants">
            <Icon name={it.icon} color={TONE[it.icon].fg} size={24} strokeWidth={2.1} />
          </View>
          <Text style={styles.label} numberOfLines={2} maxFontSizeMultiplier={1.2}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Mismo texto en TODOS los accesos rápidos (Inicio y detalle de cuenta): misma fuente
// y tamaño fijo, sin achicarse solo; si no cabe, pasa a una segunda línea.
export const ACTION_LABEL = {
  fontSize: 13, lineHeight: 17, fontFamily: fonts.semibold, color: colors.text, textAlign: 'center',
} as const;

// Colores de cada acción (como en el diseño GlobitiFib)
export const TONE = {
  transfer: { box: { backgroundColor: colors.primary }, fg: colors.goldLight },
  down: { box: { backgroundColor: colors.inBg }, fg: colors.inText },
  up: { box: { backgroundColor: colors.outBg }, fg: colors.outText },
  qr: { box: { backgroundColor: colors.goldBg }, fg: colors.goldText },
} as const;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  item: {
    flex: 1, minHeight: TOUCH_MIN + spacing.xl, alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: radius.lg,
    paddingVertical: spacing.lg, paddingHorizontal: spacing.xs, ...shadow,
  },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.5 },
  icon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  // #1A2433 sobre blanco: 15:1
  label: ACTION_LABEL,
});
