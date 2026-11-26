// =============================================================
// Global Bank · components/CardTierShowcase.tsx  (pedido de diseño, 21 nov 2026)
// Debajo de las cuentas de Inicio, cuando el cliente NO tiene tarjeta: "Elige tu tarjeta"
// con las TRES tarjetas (Básica, Gold y Premium) en un carrusel horizontal. Cada una con su
// color, su nombre, sus beneficios principales (cuota de manejo, retiros y cupo máximo, de
// condiciones_tarjeta(): nada se codifica aquí) y "Pedir tarjeta" → la solicitud por pasos
// con ese tipo ya elegido (/solicitar-tarjeta?tipo=GOLD).
// Identidad propia de Global Bank (la "G"), sin logos de marcas reales de tarjetas.
// =============================================================

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { formatMoney } from '../lib/accounts/core.js';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { cardTierLabel } from '../lib/cards/labels';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Logo from './Logo';

/** Fondo por tipo (texto blanco con contraste AA sobre todos). */
export const TIER_BG: Record<string, string> = { BASICA: '#2F4A6B', GOLD: '#7A5A12', PREMIUM: '#0E1C36' };
const TIERS: api.CardTier[] = ['BASICA', 'GOLD', 'PREMIUM'];

export default function CardTierShowcase() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { width } = useWindowDimensions();
  const [cond, setCond] = useState<api.CardConditions | null>(null);
  const currency = bank.profile?.currency ?? 'COP';
  const money = (c: number | null | undefined) => formatMoney(c, currency);
  // Cada tarjeta ocupa casi todo el ancho y se asoma la siguiente (invita a deslizar)
  const cardW = Math.min(340, Math.max(240, width - 72));

  useEffect(() => {
    let alive = true;
    api.getCardConditions().then((c) => { if (alive) setCond(c); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const highlights = (tier: api.CardTier): string[] => {
    const r = cond?.tiers.find((x) => x.tier === tier);
    if (!r) return [];
    return [
      r.monthlyFeeCents > 0 ? t('cards.hlFee', { amount: money(r.monthlyFeeCents) }) : t('cards.hlNoFee'),
      r.unlimitedFree ? t('cards.hlUnlimited') : (r.freeWithdrawals ?? 0) > 0 ? t('cards.hlFree', { n: r.freeWithdrawals }) : t('cards.hlPerWithdrawal'),
      r.maxLimitCents ? t('cards.hlLimit', { amount: money(r.maxLimitCents) }) : '',
    ].filter(Boolean);
  };

  const ask = (tier: api.CardTier) => {
    touchActivity();
    router.push({ pathname: '/solicitar-tarjeta', params: { tipo: tier } });
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title} accessibilityRole="header">{t('cards.showcaseTitle')}</Text>
      <Text style={styles.hint}>{t('cards.showcaseHint')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={cardW + spacing.md} decelerationRate="fast"
        contentContainerStyle={styles.row}>
        {TIERS.map((tier) => {
          const name = cardTierLabel(tier, t);
          const hl = highlights(tier);
          return (
            <Pressable key={tier} onPress={() => ask(tier)} accessibilityRole="button"
              accessibilityLabel={`${t('cards.visualTitle')} ${name}. ${hl.join('. ')}`} accessibilityHint={t('cards.visualActivateHint')}
              style={({ pressed }) => [styles.card, { width: cardW, backgroundColor: TIER_BG[tier] }, pressed && styles.pressed]}>
              <View style={styles.cardTop} importantForAccessibility="no-hide-descendants">
                <Logo size={28} showName={false} inverted />
                <Text style={styles.tier}>{name}</Text>
              </View>
              <View importantForAccessibility="no-hide-descendants">
                <Text style={styles.cardTitle} numberOfLines={1} adjustsFontSizeToFit>{t('cards.visualTitle')}</Text>
                {hl.map((h) => <Text key={h} style={styles.hl} numberOfLines={1} adjustsFontSizeToFit>✓ {h}</Text>)}
              </View>
              <View style={styles.cta} importantForAccessibility="no-hide-descendants">
                <Text style={styles.ctaText}>{t('cards.visualActivate')}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  title: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  hint: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: 2, marginBottom: spacing.md },
  row: { gap: spacing.md, paddingRight: spacing.lg },
  card: {
    aspectRatio: 1.586, borderRadius: radius.lg, padding: spacing.lg, justifyContent: 'space-between',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  pressed: { opacity: 0.9 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tier: { fontSize: font.small, fontFamily: fonts.bold, letterSpacing: 1.5, textTransform: 'uppercase', color: colors.white },
  cardTitle: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.white, marginBottom: spacing.xs },
  hl: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.white, opacity: 0.95 },
  cta: { alignSelf: 'flex-end', backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: spacing.lg, minHeight: 40, justifyContent: 'center' },
  ctaText: { color: colors.primary700, fontSize: font.small, fontFamily: fonts.bold },
});
