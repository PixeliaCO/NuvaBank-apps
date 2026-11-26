// =============================================================
// Global Bank · screens/DepositScreen.tsx  (ruta "/consignar", Paso 7 · migración 20)
// Consignación con REFERENCIA, como en un banco real: el efectivo no se
// consigna desde la app; se genera una referencia de 8 dígitos para entregar
// el dinero en un corresponsal.
//  1. Formulario: cuenta y monto en la moneda de la cuenta (V2.9.0 · 29; COP
//     desde $ 10.000 en múltiplos de $ 1.000, USD los de country_settings) y,
//     arriba, las referencias vigentes (cancelar) y las ya confirmadas.
//  2. Confirmación → create_deposit_reference (NO mueve dinero; vence en 24 h).
//  3. Se muestra la referencia para dictarla en el corresponsal.
//  4. V2.14.0 (34): la consignación la CONFIRMA EL BANCO cuando recibe el
//     efectivo (admin_confirmar_consignacion, panel "Consignaciones
//     pendientes"); el cliente ya no la completa desde la app. Al confirmarse,
//     la referencia queda "consignada" con su comprobante.
// Las reglas (banco abierto, consignaciones habilitadas, límites, cuenta
// activa, máximo 3 vigentes) las aplica el servidor; aquí solo se avisa.
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import OperationError from '../components/OperationError';
import { amountError, formatMoney, maskNumber, operationKey, parseAmountInput, spellDigits } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { cashAmountIssue, groupReference } from '../lib/api/moneyPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../theme';
import NoActiveAccounts from '../components/NoActiveAccounts';
import { activeAccounts, AmountInput, pickInitialSource, SourcePicker, Summary, SummaryRow } from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';

type ViewName = 'main' | 'ref';

export default function DepositScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, accounts, rules, profile } = bank;
  const op = useMoneyOperation();

  const [view, setView] = useState<ViewName>('main');
  const [toId, setToId] = useState('');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<{ to?: string; amount?: string }>({});
  const [created, setCreated] = useState<api.DepositReference | null>(null);
  const [notice, setNotice] = useState('');

  const [refs, setRefs] = useState<api.DepositReference[]>([]);
  const [refsState, setRefsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyId, setBusyId] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const loadRefs = useCallback(async () => {
    try {
      const list = await api.listDepositReferences();
      if (!op.mounted.current) return;
      setRefs(list);
      setRefsState('ready');
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setRefsState('error');
    }
  }, [bank, op.mounted]);
  useFocusEffect(useCallback(() => { loadRefs().catch(() => {}); }, [loadRefs]));
  const pending = refs.filter((r) => r.status === 'pendiente' && Date.parse(r.expiresAt) > now);
  // V2.14.0 (34): las que el banco ya confirmó (creadas en las últimas 48 horas, con su comprobante)
  const confirmed = refs
    .filter((r) => r.status === 'consignado' && r.receiptCode && now - Date.parse(r.expiresAt) < 24 * 3600 * 1000)
    .slice(0, 3);

  const active = activeAccounts(accounts);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!toId || !active.some((a) => a.id === toId)) setToId(pickInitialSource(accounts, undefined));
  }, [status, accounts, toId]); // eslint-disable-line react-hooks/exhaustive-deps
  const to = active.find((a) => a.id === toId) ?? null;
  // V2.9.0 (29): monto y límites en la moneda de la cuenta que recibe
  const cur = to?.currency ?? profile?.currency ?? 'COP';
  const lim = rules ? api.limitsFor(rules, cur, profile?.isMinor === true) : null;
  const prevCur = useRef(cur);
  useEffect(() => {
    if (prevCur.current !== cur) { prevCur.current = cur; setAmount(''); }
  }, [cur]);
  /** Moneda de la cuenta de una referencia (la de sus cuentas; COP si no está en la lista). */
  const curOf = (accountId: string | null) => accounts.find((a) => a.id === accountId)?.currency ?? 'COP';
  const disabledByAdmin = rules?.depositsEnabled === false;
  const bankClosed = rules?.bankOpen === false;
  const editable = !op.submitting;
  const touched = () => { op.setError(null); setNotice(''); };

  const goConfirm = () => {
    const next: { to?: string; amount?: string } = {};
    if (!to) next.to = t('money.fromRequired');
    const amErr = amountError(amount, cur, lang);
    if (amErr) next.amount = t(amErr);
    else {
      const issue = cashAmountIssue('consignacion', parseAmountInput(amount, cur, lang), cur, lim, formatMoney);
      if (issue) next.amount = t(issue.key, issue.params);
    }
    setErrors(next);
    op.setError(null);
    if (Object.keys(next).length > 0) return;
    op.setStep('confirm');
  };

  const confirm = () => {
    const cents = parseAmountInput(amount, cur, lang);
    if (!to || cents === null) { op.setStep('form'); return; }
    const key = operationKey({ kind: 'referencia_consignacion', from: '', to: to.id, cents, description: null });
    op.run(key, async (requestId) => {
      const r = await api.createDepositReference({ accountId: to.id, cents, requestId });
      return { ...r, receiptCode: null };
    }, (res) => {
      setCreated(res);
      setAmount('');
      op.setStep('form');
      setView('ref');
      loadRefs().catch(() => {});
    }).catch(() => {});
  };

  const askCancel = (r: api.DepositReference) => {
    if (busyId) return;
    Alert.alert(t('money.cancelRefTitle'), t('money.cancelRefBody', { amount: formatMoney(r.amountCents, curOf(r.accountId)), reference: groupReference(r.reference) }), [
      { text: t('money.keepRef'), style: 'cancel' },
      {
        text: t('money.cancelRefConfirm'),
        style: 'destructive',
        onPress: () => {
          setBusyId(r.id);
          touched();
          api.cancelDepositReference(r.id)
            .then(() => {
              if (!op.mounted.current) return;
              setNotice(t('money.refCancelled'));
              if (created?.id === r.id) { setCreated(null); setView('main'); }
              return loadRefs();
            })
            .catch(async (err) => {
              if (await bank.handleError(err)) return;
              if (op.mounted.current) { op.setError(err); loadRefs().catch(() => {}); }
            })
            .finally(() => { if (op.mounted.current) setBusyId(''); });
        },
      },
    ]);
  };

  const accountLabel = (id: string | null, number: string | null) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${accountName(a, t)} ${maskNumber(a.number)}` : (number ? maskNumber(number) : '');
  };

  let body;
  if (status === 'error' && accounts.length === 0) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready') {
    body = <LoadingState />;
  } else if (view === 'ref' && created) {
    body = (
      <>
        <View style={styles.refBox}>
          <Text style={styles.refTitle}>{t('money.refTitle')}</Text>
          <Text style={styles.ref} selectable accessibilityLabel={t('money.refA11y', { digits: spellDigits(created.reference) })}>
            {groupReference(created.reference)}
          </Text>
          <Text style={styles.refAmount}>{formatMoney(created.amountCents, curOf(created.accountId ?? toId))}</Text>
          <Text style={styles.refSub}>{accountLabel(created.accountId ?? toId, created.accountNumber)}</Text>
          <Text style={styles.refSub}>{t('money.refExpires', { time: formatDateTime(created.expiresAt, lang) })}</Text>
        </View>
        <Notice kind="info" text={t('money.refHowTo')} />
        {/* V2.14.0 (34): el banco confirma la consignación cuando recibe el efectivo */}
        <Notice kind="info" text={t('errors.depositBankConfirms')} />
        <View style={styles.actions}>
          <Button label={t('receipt.done')} onPress={() => { setCreated(null); setView('main'); }} />
        </View>
      </>
    );
  } else if (active.length === 0) {
    body = (
      <NoActiveAccounts
        title={t('money.noActiveTitle')}
        body={accounts.length ? t('money.noActiveBodyBlocked') : t('money.noActiveBody')}
        actionLabel={t('common.back')}
        onAction={op.leave}
      />
    );
  } else if (op.step === 'confirm' && to) {
    body = (
      <>
        <Summary title={t('money.confirmRefTitle')} amount={formatMoney(parseAmountInput(amount, cur, lang), cur)}>
          <SummaryRow label={t('money.account')} value={accountName(to, t)} sub={maskNumber(to.number)} last />
        </Summary>
        <Notice kind="info" text={t('money.confirmRefNote')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('money.generateRef')}
            loadingLabel={t('money.generatingRef')}
            loading={op.submitting}
            onPress={confirm}
          />
          {op.networkError ? (
            // T2: resultado en duda → se puede salir; al volver con los mismos datos se usa la misma llave
            <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
          ) : (
            <Button label={t('money.edit')} variant="secondary" disabled={op.submitting} onPress={op.back} />
          )}
        </View>
      </>
    );
  } else {
    const limits = lim?.maxDepositCents
      ? t('money.limitsHint', { perOp: formatMoney(lim.maxDepositCents, cur), daily: formatMoney(lim.dailyDepositCents ?? lim.maxDepositCents, cur) })
      : '';
    // Mínimo y múltiplo de la moneda de la cuenta (solo para informar)
    const amountHint = cur === 'USD'
      ? t('money.depositAmountHintCurrency', { min: formatMoney(lim?.minDepositCents ?? 1000, cur), step: formatMoney(100, cur) })
      : t('money.depositAmountHint');
    body = (
      <>
        {bankClosed ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        {disabledByAdmin ? <Notice kind="warn" text={t('errors.depositDisabled')} /> : null}
        {notice ? <Notice kind="success" text={notice} /> : null}
        <Notice kind="info" text={t('money.depositIntro')} />

        {refsState === 'error' ? <Notice kind="warn" text={t('money.refsError')} /> : null}
        {pending.length > 0 ? (
          <View style={styles.listBox}>
            <Text style={styles.listTitle}>{t('money.activeRefs')}</Text>
            {pending.map((r) => (
              <View key={r.id} style={styles.row}>
                <Text style={styles.rowRef}>{groupReference(r.reference)}</Text>
                <Text style={styles.rowText}>
                  {t('money.activeRefRow', {
                    amount: formatMoney(r.amountCents, curOf(r.accountId)),
                    account: accountLabel(r.accountId, r.accountNumber),
                    time: formatDateTime(r.expiresAt, lang),
                  })}
                </Text>
                <Text style={styles.rowSub}>{t('money.refWaitingBank')}</Text>
                <View style={styles.rowActions}>
                  <Button
                    label={t('money.cancelRef')}
                    loadingLabel={t('money.cancelling')}
                    loading={busyId === r.id}
                    variant="link"
                    disabled={!!busyId && busyId !== r.id}
                    onPress={() => askCancel(r)}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {/* V2.14.0 (34): consignaciones que el banco ya confirmó */}
        {confirmed.length > 0 ? (
          <View style={styles.listBox}>
            <Text style={styles.listTitle}>{t('money.confirmedRefs')}</Text>
            {confirmed.map((r) => (
              <View key={r.id} style={styles.row}>
                <Text style={styles.rowText}>
                  {t('money.confirmedRefRow', {
                    amount: formatMoney(r.amountCents, curOf(r.accountId)),
                    account: accountLabel(r.accountId, r.accountNumber),
                    reference: groupReference(r.reference),
                  })}
                </Text>
                <View style={styles.rowActions}>
                  <Button
                    label={t('money.viewReceipt')}
                    variant="link"
                    onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: r.receiptCode ?? '' } })}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <SourcePicker
          label={t('money.depositAccountLabel')}
          accounts={accounts}
          value={toId}
          onChange={(id) => { setToId(id); setErrors((e) => ({ ...e, to: undefined })); touched(); }}
          disabled={!editable}
          error={errors.to}
        />
        <AmountInput
          value={amount}
          onChange={(v) => { setAmount(v); setErrors((e) => ({ ...e, amount: undefined })); touched(); }}
          error={errors.amount ?? ''}
          hint={[amountHint, limits].filter(Boolean).join(' ')}
          editable={editable}
          currency={cur}
        />
        {op.error ? <OperationError error={op.error} /> : null}
        <View style={styles.actions}>
          <Button label={t('money.continue')} disabled={bankClosed || disabledByAdmin} onPress={goConfirm} />
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
      </>
    );
  }

  const title = view === 'ref' ? t('money.refTitle')
    : (op.step === 'confirm' ? t('money.confirmTitle') : t('money.depositTitle'));
  return (
    <AppScreen
      title={title}
      onBack={op.submitting ? undefined : (view !== 'main' ? () => { setCreated(null); setView('main'); } : op.back)}
    >
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  refBox: {
    alignItems: 'center', padding: spacing.lg, marginBottom: spacing.lg,
    borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  refTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.muted },
  ref: { fontSize: 38, fontFamily: fonts.bold, color: colors.text, letterSpacing: 4, marginVertical: spacing.sm },
  refAmount: { fontSize: font.title, fontFamily: fonts.bold, color: colors.text },
  refSub: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs, textAlign: 'center' },
  listBox: { marginBottom: spacing.lg, gap: spacing.sm },
  listTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  row: { padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  rowRef: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, letterSpacing: 2 },
  rowText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: 2 },
  rowSub: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xs },
});
