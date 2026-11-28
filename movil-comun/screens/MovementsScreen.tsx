// =============================================================
// GlobitiFib · screens/MovementsScreen.tsx  (ruta "/movimientos", Paso 8)
// Historial de movimientos del cliente, leído del servidor con
// my_movements(p_account, p_limit, p_offset): más recientes primero, en
// páginas de 30 con "Cargar más".
//
//  - Filtro por CUENTA (las propias; "Todas" = p_account null): lo aplica el
//    servidor. Se puede abrir con una cuenta elegida (?cuenta=<id>, desde el
//    detalle de la cuenta); el parámetro solo preselecciona si es una cuenta
//    propia de la lista.
//  - Filtro por TIPO: my_movements no filtra por tipo, así que se aplica en el
//    celular sobre las filas ya traídas. Para que la lista no quede vacía,
//    se siguen pidiendo páginas hasta llenar una (máximo 5 por ronda); la
//    pantalla avisa que el filtro se aplica sobre lo cargado y ofrece
//    "Cargar más" para buscar en los anteriores.
//  - Cambiar la cuenta reinicia la lista. Cada ronda lleva un número de
//    secuencia: la respuesta de una ronda vieja nunca pisa la nueva.
//  - Cada fila muestra tipo, entrada (+, verde) o salida (−, coral), monto,
//    contraparte TAL COMO LA DA EL SERVIDOR (enmascarada; el nombre de una
//    cuenta del sistema se traduce solo si ese lado es del sistema, sin número),
//    descripción (los textos por defecto del servidor se traducen solo con su
//    tipo: lo que escribe un cliente se ve tal cual, B-2), fecha local con
//    zona, saldo después y la marca "Reversada". Tocarla abre el comprobante.
//  - B-4 (informativo): la lista se pide por páginas con p_offset. Si entra
//    una operación mientras el cliente pagina (p. ej. una transferencia que le
//    llega), las filas se corren: la repetida se descarta (mergeMovements) y
//    ninguna se pierde, pero esa operación nueva no aparece arriba hasta que
//    se actualice (jalar hacia abajo o el aviso "Tu saldo cambió…").
//  - Estados: cargando, vacío, error con reintentar, sin conexión y "jalar
//    para actualizar". Usuario inactivo / sesión vencida → BankProvider.handleError.
//  - Aquí no hay reglas de dinero: solo se muestran datos del servidor.
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import FilterChips from '../components/FilterChips';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney, maskNumber } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { accountName, counterpartyText, descriptionText, receiptKindLabel } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { matchesKindFilter, mergeMovements, movementKey, shouldAutoLoadMore } from '../lib/api/moneyPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { errorText, type Translate } from '../lib/errors';
import { useI18n, type Lang } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

/** Filas por página (my_movements acepta hasta 500). */
const PAGE = 30;
/** Páginas que se piden solas por ronda cuando el filtro por tipo deja pocas filas. */
const MAX_AUTO_PAGES = 5;

type KindFilter = 'all' | 'transferencia' | 'consignacion' | 'retiro' | 'admin' | 'reverso' | 'credito';

type List = {
  /** Filas traídas del servidor (todas, sin el filtro por tipo) */
  items: api.Movement[];
  /** Filas pedidas al servidor hasta ahora (para p_offset) */
  offset: number;
  /** El servidor ya no tiene más filas */
  exhausted: boolean;
};

const EMPTY_LIST: List = { items: [], offset: 0, exhausted: false };

type Phase =
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'error'; error: unknown };

/** Huella de los saldos: si cambia (Realtime), puede haber movimientos nuevos. */
function balancesSignature(accounts: api.Account[]): string {
  return accounts.map((a) => `${a.id}:${a.balanceCents ?? ''}`).join('|');
}

export default function MovementsScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ cuenta?: string }>();
  const wanted = typeof params.cuenta === 'string' ? params.cuenta : '';

  // undefined = todavía no se decidió (se espera a tener la lista de cuentas)
  const [accountId, setAccountId] = useState<string | null | undefined>(undefined);
  const [kind, setKind] = useState<KindFilter>('all');
  const [list, setList] = useState<List>(EMPTY_LIST);
  const [phase, setPhase] = useState<Phase>({ status: 'loading' });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<unknown>(null);
  const [loadedSig, setLoadedSig] = useState<string | null>(null);

  // Referencias con el valor vigente (las rondas son asíncronas)
  const seq = useRef(0);
  const busy = useRef(0);
  const listRef = useRef<List>(EMPTY_LIST);
  const kindRef = useRef<KindFilter>('all');
  const accountRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const pendingRefilter = useRef(false);
  // Cuentas vigentes (para la huella de saldos al terminar una ronda)
  const accountsRef = useRef(bank.accounts);
  accountsRef.current = bank.accounts;
  useEffect(() => () => { mounted.current = false; }, []);

  const commit = useCallback((next: List) => {
    listRef.current = next;
    setList(next);
  }, []);

  /** Filas visibles con el filtro por tipo vigente. */
  const visibleCount = (l: List, k: KindFilter) => l.items.reduce((n, m) => n + (matchesKindFilter(m, k) ? 1 : 0), 0);

  /**
   * Una ronda de carga. mode:
   *  - 'reset': lista nueva (cambio de cuenta, primera carga o "jalar para
   *    actualizar"); la anterior se sigue viendo hasta que llegue la nueva.
   *  - 'more': "Cargar más" (y el relleno cuando el filtro por tipo deja pocas filas).
   */
  const runRound = useCallback(async (mode: 'reset' | 'more', opts: { pull?: boolean } = {}) => {
    if (mode === 'reset') seq.current += 1;
    else if (busy.current) return;   // ya hay una ronda en curso
    const mySeq = seq.current;
    busy.current = mySeq;
    const account = accountRef.current;
    let base: List = mode === 'reset' ? EMPTY_LIST : listRef.current;
    const target = (mode === 'reset' ? 0 : visibleCount(base, kindRef.current)) + PAGE;
    if (mode === 'more') { setLoadingMore(true); setMoreError(null); }
    if (mode === 'reset') {
      // Una ronda anterior que quedó a medias ya no apaga su indicador: se apaga aquí
      setLoadingMore(false);
      setMoreError(null);
      setRefreshError(null);
      if (opts.pull) setRefreshing(true);
    }
    let pages = 0;
    try {
      do {
        // Desde la segunda página de la ronda se muestra "Cargando más…" en el botón
        if (pages > 0) setLoadingMore(true);
        const page = await api.listMovements({ accountId: account, limit: PAGE, offset: base.offset });
        // Una ronda más nueva empezó (otra cuenta, otro "actualizar"): esta se descarta
        if (!mounted.current || mySeq !== seq.current) return;
        pages += 1;
        base = {
          items: mergeMovements(base.items, page),
          offset: base.offset + page.length,
          exhausted: page.length < PAGE,
        };
        // Se muestra cada página apenas llega (el cliente no espera las 5)
        commit(base);
        if (mode === 'reset') setPhase({ status: 'ready' });
      } while (shouldAutoLoadMore({
        visible: visibleCount(base, kindRef.current), target, exhausted: base.exhausted, pagesThisRound: pages, maxPages: MAX_AUTO_PAGES,
      }));
      // Lista al día: la huella de saldos de este momento apaga el aviso "puede haber movimientos nuevos"
      if (mode === 'reset') setLoadedSig(balancesSignature(accountsRef.current));
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current || mySeq !== seq.current) return;
      if (mode === 'more') setMoreError(err);
      else if (listRef.current.items.length > 0 && pages === 0 && opts.pull) setRefreshError(err);
      else if (pages === 0) setPhase({ status: 'error', error: err });
      else setMoreError(err);
    } finally {
      if (busy.current === mySeq) busy.current = 0;
      if (mounted.current && mySeq === seq.current) {
        setLoadingMore(false);
        setRefreshing(false);
        // Si el filtro por tipo cambió durante la ronda, se revisa si hace falta rellenar
        if (pendingRefilter.current) {
          pendingRefilter.current = false;
          const l = listRef.current;
          if (!l.exhausted && visibleCount(l, kindRef.current) < PAGE) runRound('more').catch(() => {});
        }
      }
    }
  }, [bank, commit]);

  const runRef = useRef(runRound);
  runRef.current = runRound;

  // ---------- Cuenta inicial: la del parámetro solo si es propia ----------
  useEffect(() => {
    if (accountId !== undefined || bank.status !== 'ready') return;
    setAccountId(wanted && bank.accounts.some((a) => a.id === wanted) ? wanted : null);
  }, [accountId, bank.status, bank.accounts, wanted]);

  // ---------- Cambio de cuenta: lista nueva ----------
  useEffect(() => {
    if (accountId === undefined) return;
    accountRef.current = accountId;
    commit(EMPTY_LIST);
    setPhase({ status: 'loading' });
    runRef.current('reset').catch(() => {});
  }, [accountId, commit]);

  // ---------- Cambio de tipo: se filtra lo cargado y, si quedan pocas, se pide más ----------
  const changeKind = (k: string) => {
    touchActivity();
    const next = k as KindFilter;
    kindRef.current = next;
    setKind(next);
    setMoreError(null);
    if (busy.current) { pendingRefilter.current = true; return; }
    const l = listRef.current;
    if (phase.status === 'ready' && !l.exhausted && visibleCount(l, next) < PAGE) runRound('more').catch(() => {});
  };

  const changeAccount = (v: string) => {
    touchActivity();
    setAccountId(v === 'all' ? null : v);
  };

  const refresh = () => {
    touchActivity();
    // También se recargan los saldos (y BankProvider vuelve a verificar al cliente)
    bank.refreshSilently().catch(() => {});
    runRound('reset', { pull: true }).catch(() => {});
  };

  const loadMore = () => {
    touchActivity();
    runRound('more').catch(() => {});
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // ---------- Datos para mostrar ----------
  const visible = useMemo(() => list.items.filter((m) => matchesKindFilter(m, kind)), [list.items, kind]);
  const showAccount = accountId === null && bank.accounts.length > 1;
  const newMovements = loadedSig !== null && phase.status === 'ready' && balancesSignature(bank.accounts) !== loadedSig;

  // Anuncia al lector de pantalla cuántas filas hay al terminar de cargar
  const announced = useRef('');
  useEffect(() => {
    if (phase.status !== 'ready' || loadingMore) return;
    const key = `${accountId}|${kind}|${visible.length}`;
    if (announced.current === key) return;
    announced.current = key;
    if (visible.length > 0) AccessibilityInfo.announceForAccessibility(`${t('history.title')}: ${visible.length}`);
  }, [phase.status, loadingMore, accountId, kind, visible.length, t]);

  const accountOptions = useMemo(() => [
    { value: 'all', label: t('history.allAccounts') },
    ...bank.accounts.map((a) => ({ value: a.id, label: `${accountName(a, t)} ${maskNumber(a.number)}` })),
  ], [bank.accounts, t]);

  const kindOptions = useMemo(() => [
    { value: 'all', label: t('history.kindAll') },
    { value: 'transferencia', label: t('history.kindTransfer') },
    { value: 'consignacion', label: t('history.kindDeposit') },
    { value: 'retiro', label: t('history.kindWithdraw') },
    { value: 'admin', label: t('history.kindAdmin') },
    { value: 'reverso', label: t('history.kindReversal') },
    { value: 'credito', label: t('history.kindLoans') },
  ], [t]);

  let body;
  if (bank.status === 'error' && bank.accounts.length === 0) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (bank.status !== 'ready' || accountId === undefined) {
    body = <LoadingState label={t('history.loading')} />;
  } else {
    let content;
    if (phase.status === 'loading') {
      content = <LoadingState label={t('history.loading')} />;
    } else if (phase.status === 'error') {
      content = <ErrorState message={errorText(phase.error, t)} onRetry={() => { setPhase({ status: 'loading' }); runRound('reset').catch(() => {}); }} />;
    } else if (list.items.length === 0) {
      content = (
        <EmptyState
          title={t('history.emptyTitle')}
          body={accountId ? t('history.emptyAccountBody') : t('history.emptyBody')}
        />
      );
    } else {
      content = (
        <>
          {kind !== 'all' && !list.exhausted ? <Text style={styles.note}>{t('history.filterNote', { count: list.items.length })}</Text> : null}
          {visible.length === 0 && !loadingMore ? (
            <EmptyState
              title={t('history.emptyFilteredTitle')}
              body={list.exhausted ? t('history.emptyFilteredDone') : t('history.emptyFilteredMore', { count: list.items.length })}
            />
          ) : (
            <View style={styles.list}>
              {visible.map((m, i) => (
                <View key={movementKey(m)}>
                {/* Agrupados por día, como en un banco: "Hoy", "Ayer" o la fecha */}
                {i === 0 || dayKey(visible[i - 1].createdAt) !== dayKey(m.createdAt) ? (
                  <Text style={styles.dayHeader} accessibilityRole="header">{dayLabel(m.createdAt, lang, t)}</Text>
                ) : null}
                <MovementRow
                  m={m}
                  // V2.9.0 (29): la moneda del movimiento es la de la cuenta propia
                  currency={m.currency ?? bank.accounts.find((a) => a.number === m.accountNumber)?.currency ?? 'COP'}
                  t={t}
                  lang={lang}
                  showAccount={showAccount}
                  last={i === visible.length - 1}
                  onPress={() => {
                    touchActivity();
                    router.push({ pathname: '/comprobante/[code]', params: { code: m.receiptCode } });
                  }}
                />
                </View>
              ))}
            </View>
          )}

          {moreError ? <Notice kind="error" text={`${t('history.loadMoreError')} ${errorText(moreError, t)}`} /> : null}
          {list.exhausted ? (
            <Text style={styles.end}>{t('history.end')}</Text>
          ) : (
            <Button
              label={moreError ? t('common.retry') : t('history.loadMore')}
              loadingLabel={t('history.loadingMore')}
              loading={loadingMore}
              variant="secondary"
              onPress={loadMore}
            />
          )}
        </>
      );
    }

    body = (
      <>
        {bank.accounts.length > 1 ? (
          <FilterChips
            label={t('history.accountFilter')}
            options={accountOptions}
            value={accountId ?? 'all'}
            onChange={changeAccount}
          />
        ) : null}
        <FilterChips label={t('history.kindFilter')} options={kindOptions} value={kind} onChange={changeKind} />

        {newMovements ? (
          <View style={styles.newBox}>
            <Notice kind="info" text={t('history.newMovements')} />
            <Button label={t('history.refresh')} variant="link" onPress={refresh} />
          </View>
        ) : null}
        {refreshError ? <Notice kind="warn" text={`${t('history.updateError')} ${errorText(refreshError, t)}`} /> : null}

        {content}
      </>
    );
  }

  return (
    <AppScreen title={t('history.title')} onBack={goBack} refreshing={refreshing} onRefresh={refresh}>
      {body}
    </AppScreen>
  );
}

// ---------- Una fila del historial ----------

function MovementRow({
  m, currency, t, lang, showAccount, last, onPress,
}: {
  m: api.Movement; currency: 'COP' | 'USD'; t: Translate; lang: Lang; showAccount: boolean; last: boolean; onPress: () => void;
}) {
  const isIn = m.direction === 'in';
  const amount = formatMoney(m.amountCents, currency);
  const kindText = receiptKindLabel(m.kind, t);
  // Contraparte tal como la da el servidor: enmascarada ("Laura G. D." · ••••1234)
  // o el nombre de una cuenta del sistema, traducido
  // (45: salida externa "Nequi · Laura G. D." / "Llave Bre-B · …" con la cuenta o llave enmascarada)
  const who = [counterpartyText(m.counterpartyName, m.counterpartyNumber, m.kind, t), m.counterpartyNumber ?? ''].filter(Boolean).join(' · ');
  const description = descriptionText(m.description, m.kind, t);
  const date = formatDateTime(m.createdAt, lang);
  const ownLast = m.accountNumber ? m.accountNumber.slice(-4) : '';
  const balance = m.balanceAfterCents === null ? '' : formatMoney(m.balanceAfterCents, currency);

  // Todo el contenido de la fila en una sola etiqueta para el lector de pantalla
  const a11y = [
    kindText,
    isIn ? t('history.inA11y', { amount }) : t('history.outA11y', { amount }),
    who ? (isIn ? t('history.fromA11y', { who }) : t('history.toA11y', { who })) : '',
    description && description !== who ? description : '',
    showAccount && ownLast ? t('history.accountA11y', { last: ownLast.split('').join(' ') }) : '',
    date,
    balance ? t('history.balanceAfterA11y', { amount: balance }) : '',
    m.reversed ? t('history.reversed') : '',
  ].filter(Boolean).join('. ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint={t('history.rowHint')}
      style={({ pressed }) => [styles.row, last && styles.rowLast, pressed && styles.pressed]}
    >
      <View style={[styles.icon, isIn ? styles.iconIn : styles.iconOut]} importantForAccessibility="no-hide-descendants">
        <Text style={[styles.iconText, isIn ? styles.inText : styles.outText]}>{isIn ? '↓' : '↑'}</Text>
      </View>
      <View style={styles.main}>
        <Text style={styles.kind} numberOfLines={1}>{kindText}</Text>
        <Text style={styles.who} numberOfLines={1}>{who || t('history.noCounterparty')}</Text>
        {description && description !== who ? <Text style={styles.desc} numberOfLines={1}>{description}</Text> : null}
        <Text style={styles.date}>
          {date}{showAccount && m.accountNumber ? ` · ${maskNumber(m.accountNumber)}` : ''}
        </Text>
        {m.reversed ? (
          <View style={styles.badge}><Text style={styles.badgeText}>{t('history.reversed')}</Text></View>
        ) : null}
      </View>
      <View style={styles.side}>
        <Text style={[styles.amount, isIn ? styles.inText : styles.outText]} numberOfLines={1} adjustsFontSizeToFit>
          {isIn ? '+' : '−'} {amount}
        </Text>
        <Text style={styles.dirLabel}>{isIn ? t('history.in') : t('history.out')}</Text>
        {balance ? <Text style={styles.balance} numberOfLines={1}>{t('history.balanceAfter', { amount: balance })}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Día local (AAAA-MM-DD) de un movimiento, para agruparlos. */
function dayKey(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Título del grupo: "Hoy", "Ayer" o la fecha ("viernes 28 de noviembre"). */
function dayLabel(iso: string, lang: string, t: (k: string) => string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return t("history.today");
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return t("history.yesterday");
  return d.toLocaleDateString(lang === "en" ? "en-US" : "es-CO", {
    weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
}

const styles = StyleSheet.create({
  note: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.md, lineHeight: 18 },
  newBox: { marginBottom: spacing.sm },
  dayHeader: {
    fontSize: 13, fontFamily: fonts.semibold, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6,
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.xs, backgroundColor: colors.surface2,
  },
  list: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    marginBottom: spacing.lg, overflow: 'hidden',
  },
  row: {
    flexDirection: 'row', gap: spacing.md, padding: spacing.lg, minHeight: TOUCH_MIN,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  pressed: { backgroundColor: colors.surface2 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  iconIn: { backgroundColor: colors.inBg, borderColor: colors.inBorder },
  iconOut: { backgroundColor: colors.outBg, borderColor: colors.outBorder },
  iconText: { fontSize: 18, fontFamily: fonts.bold },
  // Verde #136B3A (6,6:1) y coral #A62E2E (6,9:1) sobre blanco: texto AA
  inText: { color: colors.inText },
  outText: { color: colors.outText },
  main: { flex: 1, minWidth: 0 },
  kind: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.text },
  who: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: 2 },
  desc: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  date: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  badge: {
    alignSelf: 'flex-start', marginTop: spacing.xs, backgroundColor: colors.warnBg, borderColor: colors.warnBorder,
    borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 1,
  },
  // #8A5300 sobre #FFF4E0: 5,9:1
  badgeText: { fontSize: 12, fontFamily: fonts.semibold, color: colors.warnText },
  side: { alignItems: 'flex-end', maxWidth: '42%' },
  amount: { fontSize: font.body, fontFamily: fonts.bold },
  dirLabel: { fontSize: 12, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  balance: { fontSize: 12, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  end: { textAlign: 'center', fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginVertical: spacing.md },
});
