// =============================================================
// Global Bank · components/CreditCardVisual.tsx  (pedido de diseño, 20 nov 2026)
// Tarjeta de crédito VISUAL de Inicio (y versión compacta en Cuentas), con forma
// de tarjeta física (proporción ~1,586:1) e identidad propia de Global Bank (la
// "G" y los colores del tema; SIN logos de marcas reales de tarjetas).
//  - Sin tarjeta vigente: gris "apagado", "Tarjeta de crédito Global Bank" y
//    "Activar" → el formulario por pasos de la solicitud (/solicitar-tarjeta).
//  - En estudio / con oferta / en camino / bloqueada: el tipo (color por tipo) y
//    la etiqueta del estado → el detalle o la oferta (/tarjeta/[id]).
//  - Activa: tipo, "•••• 9C1B" (del código TC-…, nunca un número real) y el cupo
//    disponible (del servidor) → el detalle.
// Carga mis_tarjetas al enfocar la pantalla. Botón accesible con su etiqueta.
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatMoney } from '../lib/accounts/core.js';
import * as api from '../lib/api';
import { openCardOf } from '../lib/api/cardPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { cardTierLabel, cardVisualState } from '../lib/cards/labels';
import { useI18n } from '../lib/i18n';
import { formatDay } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import CardTierShowcase from './CardTierShowcase';
import Logo from './Logo';

/** Fondo por tipo (texto blanco con contraste AA sobre todos). */
const TIER_BG: Record<string, string> = { BASICA: '#2F4A6B', GOLD: '#7A5A12', PREMIUM: '#0E1C36' };
const OFF_BG = '#D5DBE4';

export default function CreditCardVisual({ compact = false }: { compact?: boolean }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const [card, setCard] = useState<api.CreditCard | null | undefined>(undefined);
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const currency = bank.profile?.currency ?? 'COP';

  useFocusEffect(useCallback(() => {
    const my = ++seq.current;
    api.listMyCards()
      .then((list) => { if (my === seq.current) setCard(openCardOf(list, currency) as api.CreditCard | null); })
      .catch(async (err) => { if (!(await bankRef.current.handleError(err)) && my === seq.current) setCard((c) => (c === undefined ? null : c)); });
  }, [currency]));

  if (card === undefined) return <View style={[styles.card, styles.off, compact && styles.compact]} accessibilityLabel={t('cards.loading')} />;

  const v = cardVisualState(card, (d) => formatDay(d, lang), t);
  const off = v.mode === 'none';
  // 21 nov 2026: sin tarjeta, en Inicio se muestran las TRES (Básica, Gold y Premium) para pedir una
  if (off && !compact) return <CardTierShowcase />;
  const tierName = v.tier ? cardTierLabel(v.tier, t) : '';
  const available = v.mode === 'active' && card ? formatMoney(card.availableCents, card.currency) : '';
  const open = () => {
    touchActivity();
    if (off) router.push('/solicitar-tarjeta');
    else if (v.cardId) router.push({ pathname: '/tarjeta/[id]', params: { id: v.cardId } });
  };
  const a11y = off
    ? `${t('cards.visualTitle')}. ${t('cards.visualNone')}. ${t('cards.visualActivate')}`
    : [t('cards.visualTitle'), tierName, v.status, available ? t('cards.visualAvailable', { amount: available }) : '', v.last4].filter(Boolean).join('. ');
  const textColor = off ? colors.text : colors.white;

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint={off ? t('cards.visualActivateHint') : t('cards.visualOpenHint')}
      style={({ pressed }) => [styles.card, compact && styles.compact, { backgroundColor: off ? OFF_BG : TIER_BG[v.tier ?? 'GOLD'] ?? TIER_BG.GOLD }, pressed && styles.pressed]}
    >
      <View style={styles.row} importantForAccessibility="no-hide-descendants">
        <Logo size={compact ? 24 : 30} showName={false} inverted={!off} />
        <Text style={[styles.tier, { color: textColor }]} numberOfLines={1}>{off ? '' : tierName}</Text>
      </View>
      <View importantForAccessibility="no-hide-descendants">
        <Text style={[styles.title, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit>{t('cards.visualTitle')}</Text>
        {available ? (
          <>
            <Text style={[styles.small, { color: textColor }]}>{t('cards.available')}</Text>
            <Text style={[styles.amount, { color: textColor }]} numberOfLines={1} adjustsFontSizeToFit>{available}</Text>
          </>
        ) : v.status ? (
          <Text style={[styles.status, { color: textColor }, !off && styles.statusPill]} numberOfLines={2}>{v.status}</Text>
        ) : null}
      </View>
      <View style={styles.row} importantForAccessibility="no-hide-descendants">
        <Text style={[styles.last4, { color: textColor }]}>{v.last4}</Text>
        {off ? (
          <View style={styles.activate}><Text style={styles.activateText}>{t('cards.visualActivate')}</Text></View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%', maxWidth: 420, alignSelf: 'center', aspectRatio: 1.586, borderRadius: radius.lg,
    padding: spacing.lg, justifyContent: 'space-between', marginBottom: spacing.lg,
  },
  compact: { maxWidth: 320 },
  off: { backgroundColor: OFF_BG },
  pressed: { opacity: 0.9 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  tier: { fontSize: font.small, fontFamily: fonts.bold, letterSpacing: 1, textTransform: 'uppercase', flexShrink: 1 },
  title: { fontSize: font.body, fontFamily: fonts.semibold },
  small: { fontSize: font.tiny, fontFamily: fonts.regular, marginTop: spacing.xs },
  amount: { fontSize: font.subtitle, fontFamily: fonts.bold },
  status: { fontSize: font.small, fontFamily: fonts.semibold, marginTop: spacing.xs },
  statusPill: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2, overflow: 'hidden' },
  last4: { fontSize: font.small, fontFamily: fonts.semibold, letterSpacing: 2 },
  activate: { backgroundColor: colors.action, borderRadius: radius.pill, paddingHorizontal: spacing.xl, minHeight: 44, justifyContent: 'center' },
  activateText: { color: colors.white, fontSize: font.body, fontFamily: fonts.bold },
});
