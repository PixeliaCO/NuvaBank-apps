// =============================================================
// Global Bank · screens/ClaimDetailScreen.tsx  (ruta "/reclamo/[id]", V2.7.0 · 27)
// Detalle de un reclamo propio (detalle_reclamo): radicado, estado, plazo de
// respuesta, comprobante ligado (enlace), descripción, respuesta del banco,
// comprobante de la corrección (enlace, si lo hay) y "Retirar reclamo"
// mientras está radicado (con confirmación; cancelar_reclamo).
// El id de la URL solo sirve para PEDIR el reclamo: el servidor responde solo
// si es del cliente ("Reclamo no encontrado.").
// =============================================================

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import StatusChip from '../components/StatusChip';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { receiptKindLabel } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { claimCategoryLabel, claimStatusLabel, claimStatusTone } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, spacing } from '../theme';
import { claimDueText } from './ClaimsScreen';
import { Box, InfoRow } from './loans/LoanParts';

type State = { status: 'loading' } | { status: 'ready'; claim: api.Claim } | { status: 'notFound' } | { status: 'error'; error: unknown };

export default function ClaimDetailScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ id?: string; nuevo?: string }>();
  const id = typeof params.id === 'string' && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [cancelled, setCancelled] = useState(false);
  const busyRef = useRef(false);
  const bankRef = useRef(bank);
  bankRef.current = bank;

  const load = useCallback(async () => {
    if (!id) { setState({ status: 'notFound' }); return; }
    try {
      const claim = await api.getClaim(id);
      setState({ status: 'ready', claim });
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (err instanceof AppError && err.key === 'errors.claimNotFound') setState({ status: 'notFound' });
      else setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err }));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { load().catch(() => {}); }, [load]));

  const done = () => (router.canGoBack() ? router.back() : router.replace('/reclamos'));

  const askCancel = () => {
    if (busyRef.current) return;
    Alert.alert(t('claims.cancelTitle'), t('claims.cancelMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('claims.cancelAction'),
        style: 'destructive',
        onPress: () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setActionError(null);
          touchActivity();
          api.cancelClaim(id)
            .then((c) => { setState({ status: 'ready', claim: c }); setCancelled(true); })
            .catch(async (err) => { if (!(await bank.handleError(err))) setActionError(err); })
            .finally(() => { busyRef.current = false; setBusy(false); });
        },
      },
    ]);
  };

  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'notFound') body = <EmptyState title={t('errors.claimNotFound')} actionLabel={t('common.back')} onAction={done} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { setState({ status: 'loading' }); load().catch(() => {}); }} />;
  else {
    const c = state.claim;
    const due = claimDueText(c, t, lang);
    body = (
      <>
        {params.nuevo === '1' ? <Notice kind="success" text={t('claims.created', { radicado: c.radicado })} /> : null}
        {params.nuevo === '2' ? <Notice kind="info" text={t('claims.duplicate', { radicado: c.radicado })} /> : null}
        {cancelled ? <Notice kind="success" text={t('claims.cancelled')} /> : null}
        <View style={styles.head}>
          <Text style={styles.radicado} accessibilityRole="header">{c.radicado}</Text>
          <StatusChip label={claimStatusLabel(c.status, t)} tone={claimStatusTone(c.status)} />
        </View>
        {due ? <Notice kind={c.overdue ? 'warn' : 'info'} text={due} /> : null}
        <Box title={t('claims.detailTitle')}>
          {/* 52: tipo de PQR (lo clasificó el banco) y tema */}
          <InfoRow label={t('pqr.typeLabel')} value={t(`pqr.type.${c.pqrType}`)} />
          <InfoRow label={t('claims.categoryLabel')} value={c.topic === 'TRANSACCION' ? claimCategoryLabel(c.category, lang) : t(`pqr.topic.${c.topic}`, { number: c.accountNumber ?? '' })} />
          <InfoRow label={t('claims.createdAt')} value={formatDateTime(c.createdAt, lang)} />
          {c.takenAt ? <InfoRow label={t('claims.takenAt')} value={formatDateTime(c.takenAt, lang)} /> : null}
          {c.respondedAt ? <InfoRow label={t('claims.respondedAt')} value={formatDateTime(c.respondedAt, lang)} /> : null}
          {c.cancelledAt ? <InfoRow label={t('claims.cancelledAt')} value={formatDateTime(c.cancelledAt, lang)} /> : null}
        </Box>
        <Box title={t('claims.descriptionLabel')}>
          <Text style={styles.text} selectable>{c.description}</Text>
        </Box>
        {c.response ? (
          <Box title={t('claims.response')}>
            <Text style={styles.text} selectable>{c.response}</Text>
          </Box>
        ) : null}
        {c.receiptCode ? (
          <Box title={t('claims.receipt')}>
            <InfoRow label={receiptKindLabel(c.kind ?? '', t)} value={formatMoney(c.amountCents, c.currency)} sub={c.receiptCode} />
            <Button label={t('claims.viewReceipt')} variant="link"
              onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: c.receiptCode as string } })} />
          </Box>
        ) : null}
        {c.correctionReceipt ? (
          <Button label={t('claims.viewCorrection', { code: c.correctionReceipt })} variant="secondary"
            onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: c.correctionReceipt as string } })} />
        ) : null}
        {actionError ? <Notice kind="error" text={errorText(actionError, t)} /> : null}
        {c.status === 'radicado' ? (
          <View style={styles.actions}>
            <Button label={t('claims.cancelAction')} loadingLabel={t('loans.working')} loading={busy} variant="secondary" onPress={askCancel} />
          </View>
        ) : null}
      </>
    );
  }

  return <AppScreen title={t('claims.detailScreenTitle')} onBack={busy ? undefined : done}>{body}</AppScreen>;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  radicado: { flex: 1, fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  text: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
  actions: { gap: spacing.md, marginTop: spacing.md },
});
