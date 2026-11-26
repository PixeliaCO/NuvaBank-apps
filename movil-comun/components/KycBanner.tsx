// =============================================================
// Global Bank · components/KycBanner.tsx  (verificación de identidad, migración 51)
// Aviso AMARILLO de Inicio, justo debajo del saludo, mientras el cliente no haya
// verificado su identidad (pedido del 21 nov 2026):
//  - pendiente o rechazada: "Verifica tu identidad" + botón para subir las fotos
//    (si fue rechazada, el motivo del banco);
//  - en revisión: aviso suave de que el banco la está revisando;
//  - aprobada (o servidor sin la 51): nada.
// No bloquea el uso básico de la app: es solo un aviso.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { KycState } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon from './Icon';

export default function KycBanner({ kyc }: { kyc: KycState | null }) {
  const { t } = useI18n();
  const router = useRouter();
  if (!kyc || kyc.status === 'aprobada') return null;

  const open = () => { touchActivity(); router.push('/verificar-identidad'); };

  if (kyc.status === 'en_revision') {
    return (
      <View style={[styles.box, styles.review]} accessible accessibilityRole="text"
        accessibilityLabel={`${t('kyc.bannerReviewTitle')}. ${t('kyc.bannerReviewBody')}`}>
        <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name="clock" color={colors.primary} size={28} /></View>
        <View style={styles.body}>
          <Text style={[styles.title, styles.reviewText]}>{t('kyc.bannerReviewTitle')}</Text>
          <Text style={[styles.text, styles.reviewText]}>{t('kyc.bannerReviewBody')}</Text>
        </View>
      </View>
    );
  }

  const rejected = kyc.status === 'rechazada';
  const title = rejected ? t('kyc.bannerRejectedTitle') : t('kyc.bannerTitle');
  const text = rejected ? t('kyc.bannerRejectedBody') : t('kyc.bannerBody');
  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={`${title}. ${text}`}
      accessibilityHint={t('kyc.bannerA11y')} style={({ pressed }) => [styles.box, pressed && styles.pressed]}>
      <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name="id" color={colors.primary} size={28} /></View>
      <View style={styles.body} importantForAccessibility="no-hide-descendants">
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
        {rejected && kyc.last?.rejectReason ? (
          <Text style={styles.reason}>{t('kyc.reasonLabel')}: {kyc.last.rejectReason}</Text>
        ) : null}
        <View style={styles.cta}>
          <Text style={styles.ctaText}>{rejected ? t('kyc.bannerRetry') : t('kyc.bannerAction')}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Amarillo: fondo #FFF4E0 con borde fuerte y texto #8A5300 (contraste AA)
  box: {
    flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start',
    backgroundColor: colors.warnBg, borderColor: '#E8B04A', borderWidth: 1.5, borderLeftWidth: 6,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
  },
  pressed: { opacity: 0.85 },
  review: { borderColor: colors.warnBorder, borderLeftWidth: 1.5 },
  icon: { paddingTop: 3 },
  body: { flex: 1 },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.warnText, marginBottom: 2 },
  text: { fontSize: font.small, fontFamily: fonts.regular, color: colors.warnText, lineHeight: 20 },
  reviewText: { color: colors.warnText },
  reason: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.warnText, marginTop: spacing.xs, lineHeight: 20 },
  cta: {
    alignSelf: 'flex-start', marginTop: spacing.md, backgroundColor: colors.warnText, borderRadius: radius.pill,
    paddingHorizontal: spacing.lg, minHeight: 40, justifyContent: 'center',
  },
  ctaText: { color: colors.white, fontSize: font.small, fontFamily: fonts.bold },
});
