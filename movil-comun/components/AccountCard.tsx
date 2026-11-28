// =============================================================
// GlobitiFib · components/AccountCard.tsx  (Paso 6; rediseño GlobitiFib 21 nov 2026)
// Tarjeta de una cuenta: alias, tipo, categoría, saldo, estado y número
// enmascarado (••••1234) con botón para ver el número completo.
//
// Accesibilidad: la parte superior es un botón (abre el detalle) con una
// etiqueta que resume la cuenta; el botón "Ver número" es un elemento
// aparte (no queda escondido dentro del otro botón). El número se lee
// dígito por dígito.
// Variante 'gold' (pestaña Cuentas): tarjeta dorada con degradado.
// =============================================================

import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatMoney, groupNumber, maskNumber, spellDigits } from '../lib/accounts/core.js';
import { accountName, categoryLabel, typeLabel } from '../lib/accounts/labels';
import type { Account } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, fonts, radius, shadow, spacing, TOUCH_MIN } from '../theme';
import { GoldFill } from './Gold';

type Props = { account: Account; onPress: () => void; variant?: 'white' | 'gold' };

export default function AccountCard({ account, onPress, variant = 'white' }: Props) {
  const gold = variant === 'gold' && account.status === 'activa';
  const { t } = useI18n();
  const [showFull, setShowFull] = useState(false);
  const name = accountName(account, t);
  // Bloqueada o cerrada (V2.13.0 · 33): no opera; se marca en rojo
  const blocked = account.status !== 'activa';
  const closed = account.status === 'cerrada';
  // Saldo en la moneda de la cuenta (V2.9.0 · 29): "COP 1.250.000" / "USD 1.250,50"
  const amount = formatMoney(account.balanceCents, account.currency);
  const last4 = account.number.slice(-4);

  const a11y = [
    t('accounts.cardA11y', {
      name, type: typeLabel(account, t), category: categoryLabel(account, t), amount,
    }),
    account.isPrimary ? t('accounts.primary') : '',
    closed ? t('accounts.closedA11y') : blocked ? t('accounts.blockedA11y') : '',
  ].filter(Boolean).join(' ');

  return (
    <View style={[styles.card, gold && styles.cardGold, blocked && styles.cardBlocked]}>
      {gold ? <GoldFill /> : null}
      <Pressable
        onPress={() => { touchActivity(); onPress(); }}
        accessibilityRole="button"
        accessibilityLabel={a11y}
        accessibilityHint={t('accounts.cardHint')}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={styles.row}>
          <Text style={styles.name} numberOfLines={2}>{name}</Text>
          {account.isPrimary ? <Text style={styles.primary}>{t('accounts.primary')}</Text> : null}
        </View>
        <View style={styles.chips}>
          <Text style={[styles.chip, gold ? styles.chipOnGold : styles.chipType]}>{typeLabel(account, t)}</Text>
          <Text style={[styles.chip, gold ? styles.chipOnGold : styles.chipCurrency]}>{account.currency}</Text>
          <Text style={[styles.chip, gold ? styles.chipOnGold : styles.chipCategory]}>
            {categoryLabel(account, t)}
          </Text>
          {blocked ? (
            <Text style={[styles.chip, styles.chipBlocked]}>{closed ? t('accounts.statusClosed') : t('accounts.statusBlocked')}</Text>
          ) : null}
        </View>
        <Text style={[styles.balanceLabel, gold && styles.onGoldMuted]}>{t('accounts.balance')}</Text>
        <Text style={styles.balance} adjustsFontSizeToFit numberOfLines={1}>{amount}</Text>
      </Pressable>
      <View style={[styles.numberRow, gold && styles.numberRowGold]}>
        <Text
          style={styles.number}
          accessibilityLabel={showFull
            ? t('accounts.numberA11yFull', { digits: spellDigits(account.number) })
            : t('accounts.numberA11yMasked', { last: spellDigits(last4) })}
        >
          {showFull ? groupNumber(account.number) : maskNumber(account.number)}
        </Text>
        <Pressable
          onPress={() => { touchActivity(); setShowFull((v) => !v); }}
          accessibilityRole="button"
          accessibilityLabel={showFull ? t('accounts.hideNumberA11y', { name }) : t('accounts.showNumberA11y', { name })}
          accessibilityState={{ expanded: showFull }}
          hitSlop={4}
          style={({ pressed }) => [styles.toggle, gold && styles.toggleGold, pressed && styles.pressed]}
        >
          <Text style={[styles.toggleText, gold && styles.toggleTextGold]}>
            {showFull ? t('accounts.hideNumber') : t('accounts.showNumber')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: radius.xl, marginBottom: spacing.lg, overflow: 'hidden',
    padding: 22, ...shadow,
  },
  cardGold: { backgroundColor: colors.gold, shadowColor: '#C9A26A', shadowOpacity: 0.3 },
  cardBlocked: { borderWidth: 1.5, borderColor: colors.outBorder },
  main: {},
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flex: 1, fontSize: 19, fontFamily: fonts.bold, color: colors.text },
  primary: {
    fontSize: 13, fontFamily: fonts.bold, color: colors.goldLight, backgroundColor: colors.primary,
    paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, overflow: 'hidden',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.md },
  chip: {
    fontSize: 13, fontFamily: fonts.semibold, paddingHorizontal: 12, paddingVertical: 4,
    borderRadius: radius.pill, overflow: 'hidden',
  },
  chipType: { color: colors.goldText, backgroundColor: colors.goldBg },
  chipCurrency: { color: colors.inText, backgroundColor: colors.inBg },
  chipCategory: { color: colors.muted, backgroundColor: colors.primary50 },
  chipOnGold: { color: colors.text, backgroundColor: 'rgba(255,255,255,0.32)' },
  chipBlocked: { color: colors.outText, backgroundColor: colors.outBg },
  balanceLabel: { marginTop: spacing.lg, fontSize: 14, fontFamily: fonts.regular, color: colors.muted },
  onGoldMuted: { color: '#4A3A1E' },
  balance: { fontSize: 34, fontFamily: fonts.heavy, color: colors.text, marginTop: 2, letterSpacing: -0.6 },
  numberRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1.5, borderTopColor: colors.border, borderStyle: 'dashed', marginTop: spacing.lg, paddingTop: spacing.sm,
  },
  numberRowGold: { borderTopColor: 'rgba(11,26,44,0.18)', borderStyle: 'solid' },
  number: { fontSize: 17, fontFamily: fonts.semibold, color: colors.text, letterSpacing: 1.5 },
  toggle: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, justifyContent: 'center', paddingLeft: spacing.md },
  toggleGold: { backgroundColor: colors.primary, borderRadius: 16, paddingHorizontal: spacing.lg, marginTop: spacing.xs },
  toggleText: { fontSize: 15, fontFamily: fonts.bold, color: colors.goldText },
  toggleTextGold: { color: colors.goldLight },
});
