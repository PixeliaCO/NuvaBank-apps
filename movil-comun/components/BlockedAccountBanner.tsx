// =============================================================
// Global Bank · components/BlockedAccountBanner.tsx  (migración 52)
// Aviso ROJO de una cuenta bloqueada por el banco: el MOTIVO, la fecha y
// "Contactar a Global Bank" (solicitud de desbloqueo de esa cuenta). Si ya hay
// una solicitud abierta, lo dice en vez del botón.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatDateTime } from '../lib/accounts/dates';
import type { BlockState } from '../lib/api';
import { isClaimOpen } from '../lib/api/claimPayload.js';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

type Props = { block: BlockState | null; accountId?: string };

export default function BlockedAccountBanner({ block, accountId }: Props) {
  const { t, lang } = useI18n();
  const router = useRouter();
  if (!block) return null;
  const list = block.accounts.filter((a) => !accountId || a.id === accountId);
  if (!list.length) return null;
  return (
    <>
      {list.map((a) => {
        const open = block.requests.find((r) => isClaimOpen(r.status) && r.topic === 'DESBLOQUEO_CUENTA' && r.accountNumber === a.number);
        const title = t('block.accountTitle', { number: a.number });
        return (
          <View key={a.id} style={styles.box} accessible={false}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            <Text style={styles.text}>{t('block.reasonLabel')}: {a.reason || t('block.noReason')}</Text>
            {a.blockedAt ? <Text style={styles.meta}>{t('block.since', { date: formatDateTime(a.blockedAt, lang) })}</Text> : null}
            {open ? (
              <Text style={styles.pending}>{t('block.pendingBody', { radicado: open.radicado })}</Text>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={`${t('block.contact')}. ${title}`}
                onPress={() => { touchActivity(); router.push({ pathname: '/contactar', params: { cuenta: a.id } }); }}
                style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
                <Text style={styles.ctaText}>{t('block.contact')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.outBg, borderColor: colors.outBorder, borderWidth: 1.5, borderLeftWidth: 6,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.outText, marginBottom: spacing.xs },
  text: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
  meta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  pending: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.outText, marginTop: spacing.sm, lineHeight: 20 },
  cta: { alignSelf: 'flex-start', marginTop: spacing.md, backgroundColor: colors.outText, borderRadius: radius.pill,
    paddingHorizontal: spacing.lg, minHeight: 40, justifyContent: 'center' },
  ctaText: { color: colors.white, fontSize: font.small, fontFamily: fonts.bold },
});
