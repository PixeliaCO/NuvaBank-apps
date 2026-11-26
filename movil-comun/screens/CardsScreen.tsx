// =============================================================
// Global Bank · screens/CardsScreen.tsx  (ruta "/tarjetas", V2.22.0 · 42)
// Tarjeta de crédito Global Bank: lista de las tarjetas del cliente
// (mis_tarjetas) con su estado, cupo, disponible y lo que debe; "Solicitar
// tarjeta" si no tiene una vigente en la moneda de su país (una por moneda: lo
// revisa el servidor). Se llega desde Inicio y desde Cuentas.
// Identificador "TC-…" (nunca un número tipo PAN). Los saldos de la tarjeta NO
// son una cuenta y NO suman al saldo total de las cuentas.
// Estados de carga, vacío y error; "jalar para actualizar".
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
import * as api from '../lib/api';
import { openCardOf } from '../lib/api/cardPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { cardStatusText } from '../lib/cards/labels';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

type State = { status: 'loading' } | { status: 'ready'; cards: api.CreditCard[] } | { status: 'error'; error: unknown };

export default function CardsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const seq = useRef(0);

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    const my = ++seq.current;
    if (mode === 'retry') setState({ status: 'loading' });
    if (mode === 'refresh') setRefreshing(true);
    try {
      const cards = await api.listMyCards();
      if (my !== seq.current) return;
      setState({ status: 'ready', cards });
      setRefreshError(false);
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my !== seq.current) return;
      setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err }));
      setRefreshError(true);
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));

  const currency = bank.profile?.currency ?? 'COP';
  let body;
  if (state.status === 'loading') body = <LoadingState label={t('cards.loading')} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load('retry').catch(() => {}); }} />;
  else {
    const open = openCardOf(state.cards, currency);
    const minor = bank.profile?.isMinor === true;
    body = (
      <>
        {refreshError ? <Notice kind="warn" text={t('home.updateError')} /> : null}
        <Notice kind="info" text={t('cards.notInTotal')} />
        {!open ? (
          <View style={styles.request}>
            {minor ? <Notice kind="info" text={t('cards.minorBody')} /> : (
              <Button
                label={t('cards.requestAction')}
                accessibilityHint={t('cards.requestA11y')}
                onPress={() => { touchActivity(); router.push('/solicitar-tarjeta'); }}
              />
            )}
          </View>
        ) : null}
        {state.cards.length === 0 ? (
          <EmptyState title={t('cards.emptyTitle')} body={t('cards.emptyBody')} />
        ) : (
          state.cards.map((c) => <CardRow key={c.id} card={c} />)
        )}
      </>
    );
  }

  return (
    <AppScreen
      title={t('cards.title')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      refreshing={refreshing}
      onRefresh={() => { load('refresh').catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

function CardRow({ card }: { card: api.CreditCard }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const money = (c: number | null | undefined) => formatMoney(c, card.currency);
  const st = cardStatusText(card.status, t);
  const live = card.status === 'activa' || card.status === 'bloqueada';
  const lines: string[] = [];
  if (live) {
    lines.push(t('cards.rowAvailable', { available: money(card.availableCents), limit: money(card.creditLimitCents) }));
    if (card.totalPaymentCents > 0) lines.push(t('cards.rowOwes', { amount: money(card.totalPaymentCents) }));
    if (card.minPaymentCents > 0 && card.dueDate) lines.push(t('cards.rowMin', { amount: money(card.minPaymentCents), date: formatDay(card.dueDate, lang) }));
    if (card.paymentStatus === 'en_mora') lines.push(t('cards.rowOverdue', { days: card.daysPastDue }));
  } else if (card.status === 'aprobada' && card.offer) {
    lines.push(t('cards.rowOffer', { limit: money(card.offer.creditLimitCents) }));
  } else if (card.status === 'en_estudio') {
    lines.push(t('cards.rowStudy', { limit: money(card.requestedLimitCents) }));
  }
  const title = t('cards.rowTitle', { code: card.code });
  return (
    <Pressable
      onPress={() => { touchActivity(); router.push({ pathname: '/tarjeta/[id]', params: { id: card.id } }); }}
      accessibilityRole="button"
      accessibilityLabel={[title, st.label, ...lines].join('. ')}
      style={({ pressed }) => [styles.card, card.paymentStatus === 'en_mora' && live && styles.cardOverdue, pressed && styles.pressed]}
    >
      <View style={styles.cardTop}>
        <Text style={styles.cardTitle}>{title}</Text>
        <StatusChip label={st.label} tone={st.tone} />
      </View>
      <Text style={styles.cardMeta}>{card.currency}</Text>
      {lines.map((x) => <Text key={x} style={styles.cardLine}>{x}</Text>)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  request: { marginBottom: spacing.lg },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.md,
  },
  cardOverdue: { borderColor: colors.outBorder, borderLeftWidth: 4, borderLeftColor: colors.out },
  pressed: { opacity: 0.7 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  cardTitle: { flex: 1, fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  cardMeta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  cardLine: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs },
});
