// =============================================================
// GlobitiFib · screens/HomeScreen.tsx  (pestaña Inicio, ruta "/" = (tabs)/index, Paso 6)
// Inicio del cliente (rediseño GlobitiFib, 21 nov 2026): encabezado azul noche
// con logo, novedades y "Salir"; saludo; tarjeta dorada con el saldo TOTAL
// (con ojo para ocultarlo en pantalla y "En vivo"); accesos rápidos
// Transferir · Consignar · Retirar · Escanear QR; "Ver movimientos"; tus
// cuentas; tarjeta de crédito; aviso de simulación.
//  - El saldo se actualiza en vivo con Supabase Realtime (lib/bank).
//  - "Jalar para actualizar" siempre disponible (respaldo de Realtime).
//  - Estados de carga, error (con reintentar) y vacío.
// El total es solo una SUMA PARA MOSTRAR de los saldos que da el servidor:
// un total POR MONEDA (nunca se suman pesos con dólares); las cuentas
// cerradas no cuentan. Los saldos de la tarjeta de crédito no suman.
// =============================================================

import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import AccountCard from '../components/AccountCard';
import AppScreen from '../components/AppScreen';
import BlockedAccountBanner from '../components/BlockedAccountBanner';
import Button from '../components/Button';
import CreditCardVisual from '../components/CreditCardVisual';
import { GoldFill } from '../components/Gold';
import Icon from '../components/Icon';
import AccountStateBanner from '../components/AccountStateBanner';
import KycBanner from '../components/KycBanner';
import LoanNoticeCard from '../components/LoanNoticeCard';
import Logo from '../components/Logo';
import LogoutButton from '../components/LogoutButton';
import { ACTION_LABEL, TONE } from '../components/MoneyActions';
import Notice from '../components/Notice';
import SimulatorNote from '../components/SimulatorNote';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { canOpenMore, formatMoney, greetingName, sumBalancesByCurrency } from '../lib/accounts/core.js';
import { accountName } from '../lib/accounts/labels';
import { useBank } from '../lib/bank/BankProvider';
import { useBlock } from '../lib/block/useBlock';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { useKyc } from '../lib/kyc/useKyc';
import { useLoanNotices } from '../lib/loans/useLoans';
import { useSession } from '../lib/session/SessionProvider';
import { colors, fonts, radius, shadow, spacing, TOUCH_MIN } from '../theme';

export default function HomeScreen() {
  const { t, lang } = useI18n();
  // Saludo según la hora (de Colombia/EE. UU. según el celular) y la fecha de hoy, como en un banco
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Morning' : hour < 19 ? 'Afternoon' : 'Evening';
  const today = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
  const router = useRouter();
  const { notice, setNotice } = useSession();
  const bank = useBank();
  const { status, profile, accounts, rules, error, live } = bank;

  const name = profile ? greetingName(profile.firstName, profile.fullName) : '';
  // Las cerradas siguen en la lista (con su estado) pero no suman ni cuentan para el máximo
  const openAccounts = accounts.filter((a) => a.status !== 'cerrada');
  const totals = sumBalancesByCurrency(openAccounts);
  const max = rules?.maxAccounts ?? null;
  const canOpen = canOpenMore(accounts.filter((a) => a.status === 'activa').length, max) && rules?.bankOpen !== false;
  // Avisos de créditos (ofertas y cuotas) como tarjeta en Inicio
  const loanNotices = useLoanNotices(status === 'ready');
  // Migración 51: estado de la verificación de identidad
  const { kyc } = useKyc(status === 'ready');
  // Migración 52: cuentas bloqueadas (con su motivo) y novedades sin leer
  const { block } = useBlock(status === 'ready');
  // Ojo del saldo: lo oculta solo en pantalla (no se guarda)
  const [hidden, setHidden] = useState(false);
  const primary = openAccounts.find((a) => a.isPrimary) ?? openAccounts[0];

  const actions = [
    { key: 'transfer', route: '/transferir', label: t('money.actionTransfer'), a11y: t('money.actionTransferA11y') },
    { key: 'down', route: '/consignar', label: t('money.actionDeposit'), a11y: t('money.actionDepositA11y') },
    { key: 'up', route: '/retirar', label: t('money.actionWithdraw'), a11y: t('money.actionWithdrawA11y') },
    { key: 'qr', route: '/escanear', label: t('home.scanShort'), a11y: t('scan.openA11y') },
  ] as const;

  const ready = status === 'ready' && !!profile;

  return (
    <AppScreen
      inTabs
      overlap={ready}
      refreshing={bank.refreshing}
      onRefresh={() => { bank.refresh().catch(() => {}); }}
      hero={(
        <>
          {/* Arriba: logo, novedades y "Salir" (siempre visibles, también cargando o con error) */}
          <View style={styles.top}>
            <Logo size={36} inverted />
            <View style={styles.topRight}>
              {block ? (
                <Pressable
                  onPress={() => router.push('/novedades')}
                  accessibilityRole="button"
                  accessibilityLabel={block.unreadNotices > 0 ? t('notices.openUnread', { n: block.unreadNotices }) : t('notices.open')}
                  style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
                >
                  <Icon name="bell" color={colors.onNavy} size={22} />
                  {block.unreadNotices > 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{block.unreadNotices > 9 ? '9+' : block.unreadNotices}</Text>
                    </View>
                  ) : null}
                </Pressable>
              ) : null}
              <LogoutButton compact />
            </View>
          </View>
          {ready ? (
            <>
              <Text style={styles.welcome}>{t('home.todayIs', { date: today })}</Text>
              <Text style={styles.greeting} accessibilityRole="header">
                {name ? t(`home.greet${part}`, { name }) : t(`home.greet${part}NoName`)}
              </Text>
            </>
          ) : null}
        </>
      )}
    >
      {ready && profile ? (
        <>
          {/* Saldo total dorado: uno por moneda (COP y, si tiene, USD) */}
          <View style={styles.totalCard}>
            <GoldFill />
            <View style={styles.totalHead}>
              <Text style={styles.totalLabel}>{t('home.totalLabel')}</Text>
              <Pressable
                onPress={() => setHidden((h) => !h)}
                accessibilityRole="button"
                accessibilityLabel={hidden ? t('home.showBalance') : t('home.hideBalance')}
                hitSlop={12}
              >
                <Icon name={hidden ? 'eyeOff' : 'eye'} color={colors.text} size={20} />
              </Pressable>
              <View style={styles.flex} />
              <View style={styles.livePill} accessible accessibilityLabel={live ? t('home.live') : t('home.pullToRefresh')}>
                <View style={[styles.dot, live ? styles.dotLive : styles.dotOff]} />
                <Text style={styles.liveText}>{live ? t('home.liveShort') : t('home.offShort')}</Text>
              </View>
            </View>
            {(totals.length ? totals : [{ currency: profile.currency, cents: 0, count: 0 }]).map((x, i) => {
              const text = formatMoney(x.cents, x.currency);
              const cut = text.indexOf(' ');
              const code = cut > 0 ? text.slice(0, cut) : '';
              const value = cut > 0 ? text.slice(cut + 1) : text;
              return (
                <View
                  key={x.currency}
                  accessible
                  accessibilityLabel={hidden ? t('home.balanceHidden') : x.cents === null
                    ? t('home.totalUnavailable')
                    : t('home.totalA11y', { amount: text, count: x.count })}
                  style={styles.amountRow}
                >
                  {code ? <Text style={[styles.totalCode, i > 0 && styles.totalCodeSecond]}>{code}</Text> : null}
                  <Text style={[styles.totalAmount, i > 0 && styles.totalAmountSecond]} adjustsFontSizeToFit numberOfLines={1}>
                    {hidden ? '••••••' : value}
                  </Text>
                </View>
              );
            })}
            <Text style={styles.totalMeta} numberOfLines={1}>
              {t('home.accountsCount', { count: openAccounts.length })}
              {primary ? ` · ${accountName(primary, t)} ••••${primary.number.slice(-4)}` : ''}
            </Text>
          </View>
          <SimulatorNote />

          {/* Aviso pendiente (p. ej. "Tu contraseña se cambió") */}
          {notice ? (
            <View>
              <Notice kind="success" text={t(notice)} />
              <Button label={t('common.close')} variant="link" onPress={() => setNotice(null)} />
            </View>
          ) : null}

          {/* Migración 51: aviso AMARILLO para verificar la identidad (no bloquea el uso de la app) */}
          <AccountStateBanner refreshKey={accounts.length} />
          <KycBanner kyc={kyc} />
          {/* Migración 52: cuenta bloqueada por el banco, con el motivo y "Contactar a GlobitiFib" */}
          <BlockedAccountBanner block={block} />

          {/* Cumplió 18 con tarjeta de identidad: solo un aviso (sigue operando normal) */}
          {profile.docUpdateRequired ? <Notice kind="warn" title={t('home.docUpdateTitle')} text={t('home.docUpdateBody')} /> : null}

          {/* Accesos rápidos (cada pantalla revisa que haya cuentas activas) */}
          {accounts.length > 0 ? (
            <View style={styles.actions}>
              {actions.map((a) => (
                <Pressable
                  key={a.key}
                  onPress={() => router.push(a.route)}
                  accessibilityRole="button"
                  accessibilityLabel={a.a11y}
                  style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                >
                  <View style={[styles.actionIcon, TONE[a.key].box]} importantForAccessibility="no-hide-descendants">
                    <Icon name={a.key} color={TONE[a.key].fg} size={24} strokeWidth={2.1} />
                  </View>
                  <Text style={styles.actionLabel} numberOfLines={2} maxFontSizeMultiplier={1.2}>{a.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Historial de movimientos de todas las cuentas */}
          {accounts.length > 0 ? (
            <Pressable
              onPress={() => router.push('/movimientos')}
              accessibilityRole="button"
              accessibilityLabel={t('history.open')}
              accessibilityHint={t('history.openA11y')}
              style={({ pressed }) => [styles.rowCard, pressed && styles.pressed]}
            >
              <View style={styles.rowIcon}><Icon name="list" color={colors.text} size={22} /></View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{t('history.open')}</Text>
                <Text style={styles.rowSub}>{t('home.historySub')}</Text>
              </View>
              <Icon name="chevron" color={colors.muted} size={22} />
            </Pressable>
          ) : null}

          {/* Avisos de cobro de los créditos (máximo 2; el resto en la pestaña Créditos) */}
          {loanNotices.slice(0, 2).map((n) => <LoanNoticeCard key={`${n.type}-${n.loanId}-${n.number ?? ''}`} notice={n} />)}

          {/* Con datos ya cargados, un fallo al actualizar no los oculta */}
          {error ? <Notice kind="warn" text={t('home.updateError')} /> : null}

          <View style={styles.sectionRow}>
            <Text style={styles.section} accessibilityRole="header">{t('home.yourAccounts')}</Text>
            {accounts.length > 0 ? (
              <Pressable onPress={() => router.push('/cuentas')} accessibilityRole="link" hitSlop={12}>
                <Text style={styles.seeAll}>{t('home.seeAll')}</Text>
              </Pressable>
            ) : null}
          </View>
          {accounts.length === 0 ? (
            <EmptyState
              title={t('home.emptyTitle')}
              body={t('home.emptyBody')}
              actionLabel={t('accounts.openAction')}
              actionDisabled={!canOpen}
              onAction={() => router.push('/abrir-cuenta')}
            />
          ) : (
            accounts.map((a) => (
              <AccountCard
                key={a.id}
                account={a}
                onPress={() => router.push({ pathname: '/cuenta/[id]', params: { id: a.id } })}
              />
            ))
          )}

          {/* Tarjeta de crédito (sus saldos NO suman al total de arriba) */}
          {accounts.length > 0 ? <CreditCardVisual /> : null}
          {/* Sin aviso de simulación en Inicio (pedido de la usuaria, 22 nov 2026) */}
        </>
      ) : status === 'error' ? (
        <ErrorState message={errorText(error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />
      ) : (
        <LoadingState />
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.75 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xl },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bell: {
    width: TOUCH_MIN, height: TOUCH_MIN, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  badge: {
    position: 'absolute', top: 6, right: 6, backgroundColor: colors.gold, borderRadius: 9, minWidth: 16, height: 16,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3,
  },
  badgeText: { color: colors.primary, fontSize: 10, fontFamily: fonts.heavy },
  welcome: { fontSize: 16, fontFamily: fonts.regular, color: colors.onNavyMuted },
  greeting: { fontSize: 34, fontFamily: fonts.heavy, color: colors.onNavy, letterSpacing: -0.8, marginTop: 2, marginBottom: spacing.md },
  totalCard: {
    backgroundColor: colors.gold, borderRadius: radius.xl, padding: 24, marginBottom: spacing.lg, overflow: 'hidden',
    shadowColor: '#C9A26A', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  totalHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  totalLabel: { fontSize: 16, fontFamily: fonts.semibold, color: colors.text },
  livePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary,
    paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotLive: { backgroundColor: '#5FD6A0' },
  dotOff: { backgroundColor: colors.onNavyMuted },
  liveText: { fontSize: 13, fontFamily: fonts.bold, color: colors.goldLight },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: spacing.md },
  totalCode: { fontSize: 22, fontFamily: fonts.bold, color: colors.text },
  totalCodeSecond: { fontSize: 16 },
  totalAmount: { flexShrink: 1, fontSize: 48, fontFamily: fonts.heavy, color: colors.text, letterSpacing: -1.2 },
  totalAmountSecond: { fontSize: 30 },
  totalMeta: { fontSize: 14, fontFamily: fonts.medium, color: '#3B2F1A', marginTop: spacing.md },
  actions: {
    flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.xl, paddingVertical: 18,
    paddingHorizontal: spacing.sm, marginBottom: spacing.lg, ...shadow,
  },
  action: { flex: 1, alignItems: 'center', gap: spacing.sm, minHeight: TOUCH_MIN },
  actionIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actionLabel: ACTION_LABEL,
  rowCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface,
    borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.xl, ...shadow,
  },
  rowIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: colors.primary50, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 17, fontFamily: fonts.bold, color: colors.text },
  rowSub: { fontSize: 14, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  section: { fontSize: 22, fontFamily: fonts.heavy, color: colors.text, letterSpacing: -0.4 },
  seeAll: { fontSize: 15, fontFamily: fonts.bold, color: colors.goldText },
});
