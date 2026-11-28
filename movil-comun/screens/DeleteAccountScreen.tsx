// =============================================================
// GlobitiFib · screens/DeleteAccountScreen.tsx  (ruta "/eliminar-cuenta")
// Migración 69: el cliente pide eliminar su cuenta. El banco la revisa
// (saldo en cero, sin créditos ni tarjetas vigentes) y la elimina desde
// el panel. Requisito de Google Play y del App Store.
// =============================================================

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { formatDateTime } from '../lib/accounts/dates';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

export default function DeleteAccountScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [req, setReq] = useState<api.DeletionRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sending = useRef(false);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/mi-perfil'));

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setReq(await api.getMyDeletionRequest()); } catch (e) { setError(e); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const run = async (fn: () => Promise<api.DeletionRequest>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    touchActivity();
    try { setReq(await fn()); setReason(''); } catch (e) { setError(e); } finally { setBusy(false); sending.current = false; }
  };

  const confirmRequest = () => {
    Alert.alert(t('deleteAccount.confirmTitle'), t('deleteAccount.confirmText'), [
      { text: t('deleteAccount.confirmNo'), style: 'cancel' },
      { text: t('deleteAccount.confirmYes'), style: 'destructive', onPress: () => { run(() => api.requestAccountDeletion(reason)).catch(() => {}); } },
    ]);
  };

  const pending = req?.status === 'pendiente';

  return (
    <AppScreen section={t('tabs.profile')} title={t('deleteAccount.title')} onBack={goBack}>
      {loading ? <LoadingState /> : (
        <View style={styles.box}>
          <Notice kind="error" text={error ? errorText(error, t) : ''} />
          {pending && req ? (
            <>
              <Notice kind="info" title={t('deleteAccount.pendingTitle')}
                text={t('deleteAccount.pendingText', { date: formatDateTime(req.requestedAt, lang) })} />
              <Button label={t('deleteAccount.cancel')} loadingLabel={t('deleteAccount.sending')} loading={busy} variant="secondary"
                onPress={() => { run(api.cancelAccountDeletion).catch(() => {}); }} />
            </>
          ) : (
            <>
              {req?.status === 'rechazada' ? (
                <Notice kind="warn" title={t('deleteAccount.rejectedTitle')} text={req.note || ''} />
              ) : null}
              <Text style={styles.help}>{t('deleteAccount.intro')}</Text>
              <Text style={styles.item}>• {t('deleteAccount.rule1')}</Text>
              <Text style={styles.item}>• {t('deleteAccount.rule2')}</Text>
              <Text style={styles.item}>• {t('deleteAccount.rule3')}</Text>
              <Text style={styles.item}>• {t('deleteAccount.rule4')}</Text>
              <TextField label={t('deleteAccount.reason')} value={reason} maxLength={300} multiline
                onChangeText={(v) => { setReason(v); touchActivity(); }} editable={!busy} />
              <Button label={t('deleteAccount.submit')} loadingLabel={t('deleteAccount.sending')} loading={busy} variant="danger"
                onPress={confirmRequest} />
            </>
          )}
        </View>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg, gap: spacing.sm,
  },
  help: { fontSize: font.body, fontFamily: fonts.regular, color: colors.text, lineHeight: 22, marginBottom: spacing.xs },
  item: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, lineHeight: 20 },
});
