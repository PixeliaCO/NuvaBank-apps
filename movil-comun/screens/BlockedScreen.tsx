// =============================================================
// GlobitiFib · screens/BlockedScreen.tsx  (usuario bloqueado, migración 52)
// "Modo bloqueado": reemplaza las pestañas cuando el banco bloqueó al usuario
// (BankProvider status 'blocked'). Muestra:
//  - que el usuario está bloqueado, el MOTIVO y la fecha;
//  - sus solicitudes de desbloqueo (estado y respuesta del banco);
//  - "Contactar a GlobitiFib" → formulario de la solicitud de desbloqueo (PQR);
//  - las novedades del banco y "Salir".
// Nada más: el servidor cierra todo lo demás para un usuario bloqueado.
// =============================================================

import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Logo from '../components/Logo';
import LogoutButton from '../components/LogoutButton';
import Notice from '../components/Notice';
import StatusChip from '../components/StatusChip';
import { LoadingState } from '../components/StateViews';
import { formatDateTime } from '../lib/accounts/dates';
import { isClaimOpen } from '../lib/api/claimPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { useBlock } from '../lib/block/useBlock';
import { useI18n } from '../lib/i18n';
import { claimStatusLabel, claimStatusTone } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon from '../components/Icon';

export default function BlockedScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { block, loaded, reload } = useBlock(true);
  const open = block?.requests.find((r) => isClaimOpen(r.status)) ?? null;

  const refresh = () => { reload().catch(() => {}); bank.refresh().catch(() => {}); };

  return (
    <AppScreen
      inTabs
      refreshing={false}
      onRefresh={refresh}
      hero={(
        <View style={styles.top}>
          <Logo size={34} inverted />
          <LogoutButton compact />
        </View>
      )}
    >

      <View style={styles.card} accessible accessibilityRole="text">
        <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name="lock" color={colors.outText} size={32} /></View>
        <Text style={styles.title} accessibilityRole="header">{t('block.userTitle')}</Text>
        {!loaded ? <LoadingState /> : (
          <>
            <Text style={styles.label}>{t('block.reasonLabel')}</Text>
            <Text style={styles.reason}>{block?.userReason || t('block.noReason')}</Text>
            {block?.userBlockedAt ? <Text style={styles.meta}>{t('block.since', { date: formatDateTime(block.userBlockedAt, lang) })}</Text> : null}
          </>
        )}
      </View>

      {!block && loaded ? <Notice kind="info" text={t('block.oldServer')} /> : null}

      {/* Solicitudes de desbloqueo */}
      {block?.requests.length ? (
        <View style={styles.box}>
          <Text style={styles.h2} accessibilityRole="header">{t('block.requestsTitle')}</Text>
          {block.requests.map((r) => (
            <View key={r.id} style={styles.req}>
              <View style={styles.reqTop}>
                <Text style={styles.radicado}>{r.radicado}</Text>
                <StatusChip label={claimStatusLabel(r.status, t)} tone={claimStatusTone(r.status)} />
              </View>
              <Text style={styles.meta}>{formatDateTime(r.createdAt, lang)}</Text>
              {r.response ? <Text style={styles.response}>{t('block.bankAnswer')}: {r.response}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actions}>
      {block ? (
        open ? (
          <Notice kind="info" title={t('block.pendingTitle')} text={t('block.pendingBody', { radicado: open.radicado })} />
        ) : (
          <Button label={t('block.contact')} accessibilityHint={t('block.contactA11y')}
            onPress={() => { touchActivity(); router.push({ pathname: '/contactar', params: { tipo: 'usuario' } }); }} />
        )
      ) : null}

      {block ? (
        <Button label={block.unreadNotices > 0 ? t('notices.openUnread', { n: block.unreadNotices }) : t('notices.open')} variant="secondary"
          onPress={() => { touchActivity(); router.push('/novedades'); }} />
      ) : null}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  card: {
    backgroundColor: colors.outBg, borderColor: colors.outBorder, borderWidth: 1.5, borderLeftWidth: 6,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
  },
  icon: { fontSize: 32, marginBottom: spacing.xs },
  title: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.outText, marginBottom: spacing.sm },
  label: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.outText, textTransform: 'uppercase', letterSpacing: 1 },
  reason: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.text, marginTop: 2, lineHeight: 22 },
  meta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  box: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  h2: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.sm },
  req: { paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  reqTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  radicado: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  response: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs, lineHeight: 20 },
  actions: { gap: spacing.md },
});
