// =============================================================
// Global Bank · screens/NoticesScreen.tsx  (ruta "/novedades", migración 52)
// Novedades del banco para el cliente: bloqueos y desbloqueos (de usuario o de
// cuenta, con su motivo) y PQR radicadas o respondidas. Al abrir la pantalla se
// marcan como leídas. Funciona también en "modo bloqueado".
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon, { type IconName } from '../components/Icon';

const ICON: Record<string, IconName> = {
  usuario_bloqueado: 'lock', cuenta_bloqueada: 'lock', usuario_desbloqueado: 'unlock', cuenta_desbloqueada: 'unlock', pqr_radicada: 'mail', pqr_respondida: 'chat', verificacion_aprobada: 'check', verificacion_rechazada: 'id',
  bloqueo_temporal: 'clock', usuario_restringido: 'alert', usuario_en_revision: 'id',
};

export default function NoticesScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; list: api.ClientNotice[]; error: unknown }>({ status: 'loading', list: [], error: null });
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  // 56: correos que el banco le envió (historial de la bandeja de salida)
  const [emails, setEmails] = useState<api.MyEmail[]>([]);

  const load = useCallback(async (refresh = false) => {
    const n = ++seq.current;
    if (refresh) setRefreshing(true);
    try {
      const list = await api.listNotices();
      api.listMyEmails().then((e) => { if (n === seq.current) setEmails(e); }).catch(() => {});
      if (n !== seq.current) return;
      setState({ status: 'ready', list, error: null });
      if (list.some((x) => !x.readAt)) api.markNoticesRead().catch(() => {});
    } catch (err) {
      if (n === seq.current) setState((s) => ({ ...s, status: s.list.length ? 'ready' : 'error', error: err }));
    } finally {
      if (refresh) setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));
  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load().catch(() => {}); }} />;
  else if (!state.list.length) body = <EmptyState title={t('notices.emptyTitle')} body={t('notices.emptyBody')} />;
  else {
    body = state.list.map((n) => (
      <View key={n.id} style={[styles.card, !n.readAt && styles.unread]} accessible accessibilityRole="text"
        accessibilityLabel={`${n.title}. ${n.message}. ${formatDateTime(n.createdAt, lang)}`}>
        <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name={ICON[n.kind] ?? 'bell'} color={colors.primary} size={24} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{n.title}{!n.readAt ? '  •' : ''}</Text>
          <Text style={styles.msg}>{n.message}</Text>
          <Text style={styles.meta}>{formatDateTime(n.createdAt, lang)}</Text>
        </View>
      </View>
    ));
  }
  return (
    <AppScreen title={t('notices.title')} onBack={done} refreshing={refreshing} onRefresh={() => { load(true).catch(() => {}); }}>
      <Text style={styles.note}>{t('notices.note')}</Text>
      {body}
      <Text style={styles.h2} accessibilityRole="header">{t('notices.emailsTitle')}</Text>
      {emails.length ? emails.map((m) => (
        <View key={m.id} style={styles.card} accessible accessibilityRole="text">
          <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name="mail" color={colors.primary} size={24} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{m.asunto}</Text>
            <Text style={styles.meta}>{t(`notices.emailState.${m.estado}`)} · {formatDateTime(m.enviadoEn ?? m.creadoEn, lang)} · {m.destinatario}</Text>
          </View>
        </View>
      )) : <Text style={styles.note}>{t('notices.emailsEmpty')}</Text>}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  h2: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginTop: spacing.lg, marginBottom: spacing.sm },
  note: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.md, lineHeight: 20 },
  card: { flexDirection: 'row', gap: spacing.md, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1,
    borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
  unread: { borderColor: colors.primary, borderLeftWidth: 4 },
  icon: { width: 28, alignItems: 'center', paddingTop: 2 },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  msg: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: 2, lineHeight: 20 },
  meta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
});
