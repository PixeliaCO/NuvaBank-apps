// =============================================================
// Global Bank · screens/ClaimsScreen.tsx  (ruta "/reclamos", V2.7.0 · 27)
// Mis reclamos (mis_reclamos): estado, radicado, fecha y plazo de respuesta
// ("Te respondemos a más tardar el …", "Quedan N días hábiles"). Se llega
// desde Perfil y desde el comprobante. Cargando, vacío, error y "jalar para
// actualizar".
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import StatusChip from '../components/StatusChip';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { isClaimOpen } from '../lib/api/claimPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { errorText, type Translate } from '../lib/errors';
import { useI18n, type Lang } from '../lib/i18n';
import { claimCategoryLabel, claimStatusLabel, claimStatusTone, formatDay } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

/** Plazo de respuesta de un reclamo abierto. */
export function claimDueText(c: api.Claim, t: Translate, lang: Lang): string {
  if (!isClaimOpen(c.status) || !c.dueDate) return '';
  const date = formatDay(c.dueDate, lang);
  if (c.overdue) return t('claims.dueOverdue', { date });
  const days = c.businessDaysLeft ?? 0;
  return days === 1 ? t('claims.dueOne', { date }) : t('claims.dueMany', { date, days });
}

export default function ClaimsScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; list: api.Claim[]; error: unknown }>({
    status: 'loading', list: [], error: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    const my = ++seq.current;
    if (mode === 'retry') setState((s) => ({ ...s, status: 'loading' }));
    if (mode === 'refresh') setRefreshing(true);
    try {
      const list = await api.listMyClaims();
      if (my === seq.current) setState({ status: 'ready', list, error: null });
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my === seq.current) setState((s) => (s.status === 'ready' ? { ...s, error: err } : { ...s, status: 'error', error: err }));
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));

  const done = () => (router.canGoBack() ? router.back() : router.replace('/mi-perfil'));

  let body;
  if (state.status === 'loading') body = <LoadingState />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load('retry').catch(() => {}); }} />;
  else if (state.list.length === 0) body = <EmptyState title={t('claims.emptyTitle')} body={t('claims.emptyBody')} />;
  else {
    body = (
      <>
        {state.error ? <Notice kind="warn" text={t('home.updateError')} /> : null}
        {state.list.map((c) => {
          const due = claimDueText(c, t, lang);
          const status = claimStatusLabel(c.status, t);
          // 52: PQR sin comprobante (desbloqueo o general): el tema; si no, el tipo de problema
          const cat = `${t(`pqr.type.${c.pqrType}`)} · ${c.topic === 'TRANSACCION' ? claimCategoryLabel(c.category, lang) : t(`pqr.topic.${c.topic}`, { number: c.accountNumber ?? '' })}`;
          return (
            <Pressable
              key={c.id}
              onPress={() => { touchActivity(); router.push({ pathname: '/reclamo/[id]', params: { id: c.id } }); }}
              accessibilityRole="button"
              accessibilityLabel={[c.radicado, status, cat, formatDateTime(c.createdAt, lang), due].filter(Boolean).join('. ')}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <View style={styles.top}>
                <Text style={styles.radicado}>{c.radicado}</Text>
                <StatusChip label={status} tone={claimStatusTone(c.status)} />
              </View>
              <Text style={styles.line}>{cat}</Text>
              <Text style={styles.meta}>
                {[formatDateTime(c.createdAt, lang), c.receiptCode ? `${c.receiptCode} · ${formatMoney(c.amountCents, c.currency)}` : ''].filter(Boolean).join(' · ')}
              </Text>
              {due ? <Text style={[styles.due, c.overdue && styles.overdue]}>{due}</Text> : null}
            </Pressable>
          );
        })}
      </>
    );
  }

  // 52: PQR general (el banco la clasifica sola)
  const newPqr = state.status !== 'loading' ? (
    <Button label={t('pqr.new')} variant="secondary" onPress={() => { touchActivity(); router.push({ pathname: '/contactar', params: { tipo: 'pqr' } }); }} />
  ) : null;
  return (
    <AppScreen title={t('claims.myClaims')} onBack={done} refreshing={refreshing} onRefresh={() => { load('refresh').catch(() => {}); }}>
      {newPqr}
      <View style={{ height: spacing.md }} />
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.md,
  },
  pressed: { opacity: 0.7 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  radicado: { flex: 1, fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  line: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, marginTop: spacing.xs },
  meta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  due: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs },
  overdue: { color: colors.outText },
});
