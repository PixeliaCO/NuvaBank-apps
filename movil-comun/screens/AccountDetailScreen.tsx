// =============================================================
// Global Bank · screens/AccountDetailScreen.tsx  (ruta "/cuenta/[id]", Paso 6)
// Detalle de una cuenta propia: saldo, número (enmascarado, con opción de
// verlo completo y de copiarlo), tipo, categoría, estado y fecha de apertura.
// Permite cambiar el alias con la RPC set_account_alias (máximo 40
// caracteres, igual que el servidor), sin doble envío.
// Paso 7: accesos Transferir · Consignar · Retirar con esta cuenta elegida
// (se ocultan si la cuenta está bloqueada; el servidor igual lo rechazaría).
// Paso 8: "Ver movimientos" abre el historial con esta cuenta elegida.
// =============================================================

import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import MoneyActions from '../components/MoneyActions';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import {
  ALIAS_MAX, aliasError, charCount, formatMoney, groupNumber, maskNumber, normalizeAlias, spellDigits,
} from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { accountName, categoryLabel, statusLabel, typeLabel } from '../lib/accounts/labels';
import * as api from '../lib/api';
import CloseAccountBox from './accounts/CloseAccountBox';
import BlockedAccountBanner from '../components/BlockedAccountBanner';
import { useBlock } from '../lib/block/useBlock';
import { useBank } from '../lib/bank/BankProvider';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';

// Cuánto se ve el aviso "Número copiado"
const COPIED_MS = 3000;

export default function AccountDetailScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; nueva?: string; ultimos?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const bank = useBank();
  // 52: motivo del bloqueo de la cuenta y solicitud de desbloqueo
  const { block } = useBlock(true);
  const account = bank.accounts.find((a) => a.id === id) ?? null;
  // Cuenta recién abierta (M-1 de la revisión): si la recarga falló y aún no
  // está en la lista, NO se dice "no encontrada" (el cliente creería que falló
  // y la abriría otra vez): se muestra que se abrió y se reintenta la recarga.
  // nueva = '1': se acaba de abrir; '2': el servidor devolvió la que ya se había abierto (reintento)
  const justOpened = params.nueva === '1' || params.nueva === '2';
  const lastDigits = typeof params.ultimos === 'string' && /^\d{4}$/.test(params.ultimos) ? params.ultimos : '';
  const retried = useRef(false);
  useEffect(() => {
    if (justOpened && !account && bank.status === 'ready' && !retried.current) {
      retried.current = true;
      bank.refreshSilently().catch(() => {});
    }
  }, [justOpened, account, bank]);

  const [showFull, setShowFull] = useState(false);
  const [copied, setCopied] = useState<'ok' | 'error' | null>(null);
  const [alias, setAlias] = useState('');
  const [aliasTouched, setAliasTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  // Evita el doble envío aunque se toque dos veces antes de que cambie el estado
  const busy = useRef(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // El campo arranca con el alias actual (y lo sigue mientras el cliente no lo edite)
  useEffect(() => {
    if (account && !aliasTouched) setAlias(account.alias ?? '');
  }, [account, aliasTouched]);

  useEffect(() => () => { if (copiedTimer.current) clearTimeout(copiedTimer.current); }, []);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/cuentas'));

  const copyNumber = async () => {
    if (!account) return;
    touchActivity();
    try {
      await Clipboard.setStringAsync(account.number);
      setCopied('ok');
      AccessibilityInfo.announceForAccessibility(t('accounts.copied'));
    } catch {
      setCopied('error');
    }
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  const aliasErrKey = aliasError(alias);
  const unchanged = account ? normalizeAlias(alias) === (account.alias ?? null) : true;

  const saveAlias = async () => {
    if (!account || busy.current) return;
    setSaved(false);
    setSaveError(null);
    if (aliasErrKey || unchanged) return;
    busy.current = true;
    setSaving(true);
    try {
      await api.setAccountAlias(account.id, normalizeAlias(alias));
      setAliasTouched(false);
      setSaved(true);
      AccessibilityInfo.announceForAccessibility(t('accounts.aliasSaved'));
      await bank.refreshSilently();
    } catch (err) {
      if (!(await bank.handleError(err))) setSaveError(err);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  // ---------- Estados de la pantalla ----------
  let body;
  if (bank.status === 'error' && !account) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (bank.status !== 'ready') {
    body = <LoadingState />;
  } else if (!account && justOpened) {
    body = (
      <>
        <Notice kind="success" text={t('accounts.openedPending', { number: lastDigits ? '••••' + lastDigits : '' })} />
        <Button
          label={t('accounts.refreshList')}
          variant="secondary"
          loading={bank.refreshing}
          onPress={() => { bank.refreshSilently().catch(() => {}); }}
        />
      </>
    );
  } else if (!account) {
    body = (
      <EmptyState
        title={t('accounts.notFound')}
        actionLabel={t('accounts.backToAccounts')}
        onAction={() => router.replace('/cuentas')}
      />
    );
  } else {
    const name = accountName(account, t);
    // Bloqueada o cerrada (V2.13.0 · 33): no opera ni cambia el alias
    const blocked = account.status !== 'activa';
    const closed = account.status === 'cerrada';
    const opened = formatDateTime(account.createdAt, lang);
    // Saldo en la moneda de la cuenta (V2.9.0 · 29)
    const balance = formatMoney(account.balanceCents, account.currency);
    body = (
      <>
        {params.nueva === '1' ? (
          <Notice kind="success" text={t('accounts.opened', { number: maskNumber(account.number) })} />
        ) : null}
        {params.nueva === '2' ? <Notice kind="info" text={t('accounts.openDuplicate')} /> : null}
        {bank.error ? <Notice kind="warn" text={t('home.updateError')} /> : null}

        {/* Saldo */}
        <View
          style={[styles.hero, blocked && styles.heroBlocked]}
          accessible
          accessibilityLabel={t('accounts.heroA11y', { name, amount: balance })}
        >
          <Text style={styles.heroName} numberOfLines={2}>{name}</Text>
          <Text style={styles.heroLabel}>{t('accounts.balance')}</Text>
          <Text style={styles.heroAmount} adjustsFontSizeToFit numberOfLines={1}>{balance}</Text>
          <View style={styles.liveRow}>
            <View style={[styles.dot, bank.live ? styles.dotLive : styles.dotOff]} />
            <Text style={styles.heroMeta}>{bank.live ? t('home.live') : t('home.pullToRefresh')}</Text>
          </View>
        </View>

        {closed ? <Notice kind="info" text={t('accounts.closedNote')} />
          : blocked ? (block?.accounts.some((a) => a.id === account.id)
            ? <BlockedAccountBanner block={block} accountId={account.id} />
            : <Notice kind="error" text={t('accounts.blockedNote')} />) : <MoneyActions fromId={account.id} />}

        {/* Paso 8: historial de esta cuenta (también si está bloqueada: solo se consulta) */}
        <View style={styles.historyBtn}>
          <Button
            label={t('history.open')}
            variant="secondary"
            accessibilityHint={t('history.openAccountA11y', { name })}
            onPress={() => { touchActivity(); router.push({ pathname: '/movimientos', params: { cuenta: account.id } }); }}
          />
        </View>

        {/* Número de cuenta */}
        <View style={styles.box}>
          <Text style={styles.label}>{t('accounts.number')}</Text>
          <Text
            style={styles.number}
            accessibilityLabel={showFull
              ? t('accounts.numberA11yFull', { digits: spellDigits(account.number) })
              : t('accounts.numberA11yMasked', { last: spellDigits(account.number.slice(-4)) })}
          >
            {showFull ? groupNumber(account.number) : maskNumber(account.number)}
          </Text>
          <View style={styles.numberActions}>
            <Pressable
              onPress={() => { touchActivity(); setShowFull((v) => !v); }}
              accessibilityRole="button"
              accessibilityLabel={showFull ? t('accounts.hideNumberA11y', { name }) : t('accounts.showNumberA11y', { name })}
              accessibilityState={{ expanded: showFull }}
              style={({ pressed }) => [styles.smallBtn, pressed && styles.pressed]}
            >
              <Text style={styles.smallBtnText}>{showFull ? t('accounts.hideNumber') : t('accounts.showNumber')}</Text>
            </Pressable>
            <Pressable
              onPress={() => { copyNumber().catch(() => {}); }}
              accessibilityRole="button"
              accessibilityLabel={t('accounts.copyA11y', { name })}
              style={({ pressed }) => [styles.smallBtn, pressed && styles.pressed]}
            >
              <Text style={styles.smallBtnText}>{t('accounts.copy')}</Text>
            </Pressable>
          </View>
          {copied === 'ok' ? <Notice kind="success" text={t('accounts.copied')} /> : null}
          {copied === 'error' ? <Notice kind="error" text={t('accounts.copyError')} /> : null}
        </View>

        {/* Datos */}
        <View style={styles.box}>
          <InfoRow label={t('accounts.type')} value={typeLabel(account, t)} />
          <InfoRow label={t('accounts.category')} value={categoryLabel(account, t)} />
          <InfoRow label={t('accounts.currency')} value={t('accounts.currencyValue', { currency: account.currency })} />
          <InfoRow label={t('accounts.status')} value={statusLabel(account, t)} danger={blocked} />
          {account.isPrimary ? <InfoRow label={t('accounts.primaryLabel')} value={t('accounts.primaryYes')} /> : null}
          {opened ? <InfoRow label={t('accounts.openedAt')} value={opened} last /> : null}
        </View>

        {/* Alias (una cuenta bloqueada no lo cambia: el servidor lo rechaza desde V2.4.2) */}
        {blocked ? (
          <View style={styles.box}>
            <Text style={styles.boxTitle} accessibilityRole="header">{t('accounts.aliasTitle')}</Text>
            <Text style={styles.label}>{closed ? t('accounts.aliasClosed') : t('accounts.aliasBlocked')}</Text>
          </View>
        ) : (
        <View style={styles.box}>
          <Text style={styles.boxTitle} accessibilityRole="header">{t('accounts.aliasTitle')}</Text>
          <TextField
            label={t('accounts.aliasLabel')}
            hint={t('accounts.aliasHint', { max: ALIAS_MAX, count: charCount(alias.trim()) })}
            value={alias}
            onChangeText={(v) => { setAlias(v); setAliasTouched(true); setSaved(false); setSaveError(null); }}
            error={aliasErrKey ? t(aliasErrKey, { max: ALIAS_MAX }) : ''}
            maxLength={ALIAS_MAX * 2}
            autoCapitalize="sentences"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => { saveAlias().catch(() => {}); }}
            editable={!saving}
          />
          {saveError ? <Notice kind="error" text={errorText(saveError, t)} /> : null}
          {saved ? <Notice kind="success" text={t('accounts.aliasSaved')} /> : null}
          <Button
            label={t('accounts.aliasSave')}
            loadingLabel={t('accounts.aliasSaving')}
            loading={saving}
            disabled={!!aliasErrKey || unchanged}
            onPress={() => { saveAlias().catch(() => {}); }}
          />
        </View>
        )}

        {/* V2.13.0 (33): cerrar la cuenta (solo una activa; el saldo pasa a otra propia) */}
        {!blocked ? <CloseAccountBox account={account} /> : null}
      </>
    );
  }

  return (
    <AppScreen
      title={t('accounts.detailTitle')}
      onBack={goBack}
      refreshing={bank.refreshing}
      onRefresh={() => { bank.refresh().catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

function InfoRow({ label, value, danger = false, last = false }: { label: string; value: string; danger?: boolean; last?: boolean }) {
  return (
    <View style={[styles.infoRow, last && styles.infoRowLast]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, danger && styles.infoDanger]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: spacing.xl, marginBottom: spacing.lg },
  heroBlocked: { backgroundColor: colors.primary700 },
  heroName: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.white },
  heroLabel: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.primary50, marginTop: spacing.md },
  heroAmount: { fontSize: 34, fontFamily: fonts.bold, color: colors.white, marginTop: 2 },
  heroMeta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.primary50 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotLive: { backgroundColor: '#7FE0A6' },
  dotOff: { backgroundColor: colors.logoAccent },
  historyBtn: { marginBottom: spacing.lg },
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  boxTitle: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.md },
  label: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted },
  number: { fontSize: 22, fontFamily: fonts.bold, color: colors.text, letterSpacing: 1.5, marginTop: spacing.xs },
  numberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm },
  smallBtn: {
    minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: spacing.lg,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.action,
  },
  smallBtnText: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.action700 },
  pressed: { opacity: 0.6 },
  infoRow: {
    flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted },
  infoValue: { flex: 1, textAlign: 'right', fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  infoDanger: { color: colors.outText },
});
