// =============================================================
// Global Bank · screens/WithdrawScreen.tsx  (ruta "/retirar", Paso 7 · migraciones 19, 22 y 23)
// Retiro SIN TARJETA, como en un banco real: en la app no se "saca" dinero,
// se genera un código de 6 dígitos para un cajero.
//  1. Formulario: cuenta, monto en la moneda de la cuenta (V2.9.0 · 29; COP en
//     múltiplos de $ 10.000 desde $ 20.000, USD los de country_settings, en
//     demostración múltiplos de USD 20; con montos rápidos) y, arriba, los
//     códigos vigentes (usar o cancelar).
//  2. Confirmación → create_withdrawal_code. Generar el código NO descuenta
//     dinero (migración 23): el dinero sale cuando se usa en el cajero.
//  3. Pantalla del código: se muestra UNA sola vez (el servidor no lo guarda),
//     con cuenta regresiva de 30 minutos y los pasos a seguir. Sin capturas.
//  4. "Cajero simulado": 60 segundos para escribir el código. Si coincide,
//     el servidor descuenta el dinero y se abre el comprobante; si no
//     coincide o se acaba el tiempo, se vuelve a la pantalla principal con
//     "Transacción rechazada".
// Las reglas (saldo, límites, banco abierto, retiros habilitados, máximo 3
// vigentes) las aplica el servidor; aquí solo se revisa la FORMA y se avisa.
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import OperationError from '../components/OperationError';
import { amountError, formatMoney, maskNumber, operationKey, parseAmountInput, spellDigits } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { cashAmountIssue } from '../lib/api/moneyPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';
import NoActiveAccounts from '../components/NoActiveAccounts';
import { activeAccounts, AmountInput, pickInitialSource, SourcePicker, Summary, SummaryRow } from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';

type ViewName = 'main' | 'code' | 'atm';
/** Montos rápidos en centavos por moneda: COP 20.000, 50.000, 100.000, 200.000 · USD 20, 40, 100, 200 */
const QUICK: Record<'COP' | 'USD', number[]> = {
  COP: [2000000, 5000000, 10000000, 20000000],
  USD: [2000, 4000, 10000, 20000],
};
/** Segundos que da el cajero simulado para escribir el código */
const ATM_SECONDS = 60;

/** Segundos que faltan hasta `iso` (0 si ya pasó o no es una fecha). */
function secondsLeft(iso: string, now: number): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((t - now) / 1000)) : 0;
}

/** 1805 → "30:05" */
function mmss(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function WithdrawScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, accounts, rules, profile } = bank;
  const op = useMoneyOperation();

  const [view, setView] = useState<ViewName>('main');
  const [fromId, setFromId] = useState('');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<{ from?: string; amount?: string }>({});
  const [created, setCreated] = useState<api.WithdrawalCode | null>(null);
  const [notice, setNotice] = useState('');
  const [rejected, setRejected] = useState('');
  // El cajero está enviando el código: no se puede salir (revisión 2, M-2)
  const [atmBusy, setAtmBusy] = useState(false);

  // Códigos vigentes y reloj (cuenta regresiva y esconder los que vencen)
  const [codes, setCodes] = useState<api.WithdrawalCode[]>([]);
  const [codesState, setCodesState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyId, setBusyId] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadCodes = useCallback(async () => {
    try {
      const list = await api.listWithdrawalCodes();
      if (!op.mounted.current) return;
      setCodes(list);
      setCodesState('ready');
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setCodesState('error');
    }
  }, [bank, op.mounted]);
  useFocusEffect(useCallback(() => { loadCodes().catch(() => {}); }, [loadCodes]));
  const pending = codes.filter((c) => c.status === 'pendiente' && Date.parse(c.expiresAt) > now);

  const active = activeAccounts(accounts);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!fromId || !active.some((a) => a.id === fromId)) setFromId(pickInitialSource(accounts, undefined));
  }, [status, accounts, fromId]); // eslint-disable-line react-hooks/exhaustive-deps
  const from = active.find((a) => a.id === fromId) ?? null;
  // V2.9.0 (29): monto, mínimo, múltiplo y límites en la moneda de la cuenta
  // (y, para un menor de edad, los límites de menores de la 34)
  const cur = from?.currency ?? profile?.currency ?? 'COP';
  const lim = rules ? api.limitsFor(rules, cur, profile?.isMinor === true) : null;
  const prevCur = useRef(cur);
  useEffect(() => {
    if (prevCur.current !== cur) { prevCur.current = cur; setAmount(''); }
  }, [cur]);
  /** Moneda de la cuenta de un código (la de sus cuentas; COP si no está en la lista). */
  const curOf = (accountId: string | null) => accounts.find((a) => a.id === accountId)?.currency ?? 'COP';
  // Montos rápidos que respetan el múltiplo de la moneda
  const step = cur === 'USD' ? (lim?.withdrawStepCents ?? 2000) : 1000000;
  const quick = QUICK[cur].filter((c) => c % step === 0);
  const disabledByAdmin = rules?.withdrawalsEnabled === false;
  const bankClosed = rules?.bankOpen === false;
  const editable = !op.submitting;

  const touched = () => { op.setError(null); setNotice(''); setRejected(''); };

  const goConfirm = () => {
    const next: { from?: string; amount?: string } = {};
    if (!from) next.from = t('money.fromRequired');
    const amErr = amountError(amount, cur, lang);
    if (amErr) next.amount = t(amErr);
    else {
      const issue = cashAmountIssue('retiro', parseAmountInput(amount, cur, lang), cur, lim, formatMoney);
      if (issue) next.amount = t(issue.key, issue.params);
    }
    setErrors(next);
    op.setError(null);
    if (Object.keys(next).length > 0) return;
    op.setStep('confirm');
  };

  const confirm = () => {
    const cents = parseAmountInput(amount, cur, lang);
    if (!from || cents === null) { op.setStep('form'); return; }
    const key = operationKey({ kind: 'retiro_sin_tarjeta', from: from.id, to: '', cents, description: null });
    op.run(key, (requestId) => api.createWithdrawalCode({ accountId: from.id, cents, requestId }), (res) => {
      op.setStep('form');
      loadCodes().catch(() => {});
      // Reintento de un código que ya no está vigente (revisión 2, B-5): hay que generar otro
      if (res.duplicate && res.status !== 'pendiente') {
        setRejected(t('money.codeNoLongerActive'));
        return;
      }
      setCreated(res);
      setAmount('');
      setView('code');
    }).catch(() => {});
  };

  /** Cancelar un código vigente (con confirmación). No mueve dinero (nunca se descontó). */
  const askCancel = (c: api.WithdrawalCode) => {
    if (busyId) return;
    Alert.alert(t('money.cancelCodeTitle'), t('money.cancelCodeBody', { amount: formatMoney(c.amountCents, curOf(c.accountId)) }), [
      { text: t('money.keepCode'), style: 'cancel' },
      {
        text: t('money.cancelCodeConfirm'),
        style: 'destructive',
        onPress: () => {
          setBusyId(c.id);
          touched();
          api.cancelWithdrawalCode(c.id)
            .then((r) => {
              if (!op.mounted.current) return;
              // Un código de antes de la migración 23 sí tenía dinero apartado y se devolvió (B-6)
              setNotice(r.receiptCode ? t('money.codeCancelledRefund') : t('money.codeCancelled'));
              if (created?.id === c.id) { setCreated(null); setView('main'); }
              bank.refreshSilently().catch(() => {});
              return loadCodes();
            })
            .catch(async (err) => {
              if (await bank.handleError(err)) return;
              if (op.mounted.current) { op.setError(err); loadCodes().catch(() => {}); }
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
  const openAtm = () => { touched(); setView('atm'); };
  const backToMain = () => { setCreated(null); setView('main'); };

  /**
   * El cajero rechazó la transacción (código equivocado, sin saldo o se acabó el
   * tiempo). Si el código que se acaba de mostrar sigue vigente, se vuelve a su
   * pantalla para no perderlo (revisión 2, B-4); si no, a Retirar.
   */
  const onAtmRejected = useCallback((reason: string) => {
    setRejected(reason);
    setCreated((c) => {
      const keep = c !== null && secondsLeft(c.expiresAt, Date.now()) > 0;
      setView(keep ? 'code' : 'main');
      return keep ? c : null;
    });
    loadCodes().catch(() => {});
  }, [loadCodes]);
  const onAtmApproved = useCallback((receiptCode: string) => {
    bank.refreshSilently().catch(() => {});
    router.replace({ pathname: '/comprobante/[code]', params: { code: receiptCode, nuevo: '1' } });
  }, [bank, router]);

  let body;
  if (status === 'error' && accounts.length === 0) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready') {
    body = <LoadingState />;
  } else if (view === 'code' && created) {
    const left = secondsLeft(created.expiresAt, now);
    const expired = left === 0;
    body = (
      <>
        {/* El código se puede capturar (pantallazo) para llevarlo al cajero: pedido del cliente, 17 nov 2026 */}
        {rejected ? <Notice kind="error" title={t('money.atmRejectedTitle')} text={rejected} /> : null}
        <View style={[styles.codeCard, expired && styles.codeCardExpired]}>
          <Text style={styles.codeLabel}>{t('money.codeTitle')}</Text>
          {created.code && !expired ? (
            <View
              style={styles.digits}
              accessible
              accessibilityLabel={t('money.codeA11y', { digits: spellDigits(created.code) })}
            >
              {created.code.split('').map((d, i) => (
                <View key={i} style={[styles.digitBox, i === 3 && styles.digitGap]}>
                  <Text style={styles.digit}>{d}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <Text style={styles.codeAmount}>{formatMoney(created.amountCents, curOf(created.accountId ?? fromId))}</Text>
          <Text style={styles.codeAccount}>{accountLabel(created.accountId ?? fromId, created.accountNumber)}</Text>
          {expired ? (
            <Text style={styles.expiredText}>{t('money.codeExpiredNow')}</Text>
          ) : (
            <View style={styles.timerRow} accessible accessibilityLabel={t('money.codeTimerA11y', { time: mmss(left) })}>
              <Text style={styles.timerLabel}>{t('money.codeTimeLeft')}</Text>
              <Text style={[styles.timer, left < 300 && styles.timerLow]}>{mmss(left)}</Text>
            </View>
          )}
        </View>

        {!expired && created.code ? (
          <View style={styles.steps}>
            <Text style={styles.stepsTitle}>{t('money.codeStepsTitle')}</Text>
            <Text style={styles.step}>{t('money.codeStep1')}</Text>
            <Text style={styles.step}>{t('money.codeStep2')}</Text>
            <Text style={styles.step}>{t('money.codeStep3')}</Text>
          </View>
        ) : null}
        {!created.code && !expired ? <Notice kind="warn" text={t('money.codeDuplicate')} /> : null}
        {/* Con un servidor sin la migración 23, el código SÍ apartó el dinero (revisión 2, M-3) */}
        {!expired ? <Notice kind="info" text={created.receiptCode ? t('money.codeReservedOld') : t('money.codeNotCharged')} /> : null}
        {!expired && created.code ? <Notice kind="warn" text={t('money.codeWarning')} /> : null}

        <View style={styles.actions}>
          {!expired && created.code ? <Button label={t('money.goAtm')} onPress={openAtm} /> : null}
          {!expired ? (
            <Button
              label={t('money.cancelCode')}
              loadingLabel={t('money.cancelling')}
              loading={busyId === created.id}
              variant="secondary"
              onPress={() => askCancel(created)}
            />
          ) : null}
          <Button label={t('money.backToWithdraw')} variant="secondary" onPress={backToMain} />
        </View>
      </>
    );
  } else if (view === 'atm') {
    body = (
      <AtmView
        onCancel={() => setView(created ? 'code' : 'main')}
        onRejected={onAtmRejected}
        onApproved={onAtmApproved}
        onBusyChange={setAtmBusy}
      />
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
  } else if (op.step === 'confirm' && from) {
    const cents = parseAmountInput(amount, cur, lang);
    body = (
      <>
        <Summary title={t('money.confirmCardlessTitle')} amount={formatMoney(cents, cur)}>
          <SummaryRow label={t('money.account')} value={accountName(from, t)} sub={maskNumber(from.number)} last />
        </Summary>
        <Notice kind="info" text={t('money.confirmCardlessNote')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('money.generateCode')}
            loadingLabel={t('money.generating')}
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
    const limits = lim?.maxWithdrawCents
      ? t('money.limitsHint', { perOp: formatMoney(lim.maxWithdrawCents, cur), daily: formatMoney(lim.dailyWithdrawCents ?? lim.maxWithdrawCents, cur) })
      : '';
    // Mínimo y múltiplo de la moneda de la cuenta (solo para informar)
    const amountHint = cur === 'USD'
      ? t('money.withdrawAmountHintCurrency', { min: formatMoney(lim?.minWithdrawCents ?? 2000, cur), step: formatMoney(step, cur) })
      : t('money.withdrawAmountHint');
    body = (
      <>
        {rejected ? <Notice kind="error" title={t('money.atmRejectedTitle')} text={rejected} /> : null}
        {bankClosed ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        {disabledByAdmin ? <Notice kind="warn" text={t('errors.withdrawDisabled')} /> : null}
        {notice ? <Notice kind="success" text={notice} /> : null}
        <Notice kind="info" text={t('money.withdrawIntro')} />

        {codesState === 'error' ? <Notice kind="warn" text={t('money.codesError')} /> : null}
        {pending.length > 0 ? (
          <View style={styles.codesBox}>
            <Text style={styles.codesTitle}>{t('money.activeCodes')}</Text>
            {pending.map((c) => (
              <View key={c.id} style={styles.codeRow}>
                <Text style={styles.codeRowText}>
                  {t('money.activeCodeRow', {
                    amount: formatMoney(c.amountCents, curOf(c.accountId)),
                    account: accountLabel(c.accountId, c.accountNumber),
                    time: mmss(secondsLeft(c.expiresAt, now)),
                  })}
                </Text>
                <View style={styles.codeRowActions}>
                  <Button label={t('money.goAtm')} variant="link" disabled={!!busyId} onPress={openAtm} />
                  <Button
                    label={t('money.cancelCode')}
                    loadingLabel={t('money.cancelling')}
                    loading={busyId === c.id}
                    variant="link"
                    disabled={!!busyId && busyId !== c.id}
                    onPress={() => askCancel(c)}
                  />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <SourcePicker
          label={t('money.withdrawAccountLabel')}
          accounts={accounts}
          value={fromId}
          onChange={(id) => { setFromId(id); setErrors((e) => ({ ...e, from: undefined })); touched(); }}
          disabled={!editable}
          error={errors.from}
        />

        <Text style={styles.quickTitle}>{t('money.quickAmounts')}</Text>
        <View style={styles.quickList}>
          {quick.map((c) => (
            <Pressable
              key={c}
              disabled={!editable}
              // Texto canónico del monto (sirve en COP y en USD: unidades enteras)
              onPress={() => { touchActivity(); setAmount(String(c / 100)); setErrors((e) => ({ ...e, amount: undefined })); touched(); }}
              accessibilityRole="button"
              accessibilityLabel={t('money.quickAmountA11y', { amount: formatMoney(c, cur) })}
              style={({ pressed }) => [styles.quickChip, pressed && styles.pressed]}
            >
              <Text style={styles.quickChipText}>{formatMoney(c, cur)}</Text>
            </Pressable>
          ))}
        </View>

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
          {pending.length > 0 ? <Button label={t('money.goAtm')} variant="secondary" onPress={openAtm} /> : null}
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
      </>
    );
  }

  const title = view === 'atm' ? t('money.atmTitle') : (view === 'code' ? t('money.codeTitle')
    : (op.step === 'confirm' ? t('money.confirmTitle') : t('money.withdrawTitle')));
  return (
    <AppScreen
      title={title}
      onBack={op.submitting || atmBusy ? undefined : (view === 'code' ? backToMain : (view === 'atm' ? () => setView(created ? 'code' : 'main') : op.back))}
    >
      {body}
    </AppScreen>
  );
}

/**
 * Cajero simulado: 60 segundos para escribir el código.
 *  - Coincide → el servidor descuenta el dinero → onApproved(comprobante).
 *  - No coincide, otro error del servidor o se acaba el tiempo → onRejected(motivo):
 *    se vuelve a la pantalla principal con "Transacción rechazada".
 */
function AtmView({ onCancel, onRejected, onApproved, onBusyChange }: {
  onCancel: () => void;
  onRejected: (reason: string) => void;
  onApproved: (receiptCode: string) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useI18n();
  const bank = useBank();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusyState] = useState(false);
  const [left, setLeft] = useState(ATM_SECONDS);
  // Candado inmediato: dos toques seguidos no mandan dos solicitudes
  const lock = useRef(false);
  const mounted = useRef(true);
  const finished = useRef(false);
  // Hubo un corte de red al enviar: el cobro pudo hacerse, así que NUNCA se dice
  // "no se descontó" por tiempo; se deja reintentar (el servidor no cobra dos veces)
  const uncertain = useRef(false);
  // El reloj se toma UNA vez al abrir el cajero (revisión 2, M-1: antes se reiniciaba
  // cada vez que la pantalla padre se redibujaba)
  const startedAt = useRef(Date.now());
  const onRejectedRef = useRef(onRejected);
  const tRef = useRef(t);
  onRejectedRef.current = onRejected;
  tRef.current = t;
  const setBusy = (b: boolean) => { setBusyState(b); onBusyChange(b); };
  useEffect(() => () => { mounted.current = false; onBusyChange(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mientras se envía, el botón Atrás de Android no saca del cajero (revisión 2, M-2)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => lock.current);
    return () => sub.remove();
  }, []);

  // Cuenta regresiva: al llegar a 0 (sin envío en curso ni corte de red) se rechaza
  useEffect(() => {
    const id = setInterval(() => {
      const remaining = Math.max(0, ATM_SECONDS - Math.floor((Date.now() - startedAt.current) / 1000));
      setLeft(remaining);
      if (remaining === 0 && !lock.current && !finished.current && !uncertain.current) {
        finished.current = true;
        clearInterval(id);
        onRejectedRef.current(tRef.current('money.atmRejectedTime'));
      }
    }, 250);
    return () => clearInterval(id);
  }, []);

  const submit = async () => {
    if (lock.current || finished.current) return;
    if (left === 0 && !uncertain.current) return;
    const digits = code.replace(/\D/g, '');
    if (!/^[0-9]{6}$/.test(digits)) { setError(t('money.atmCodeFormat')); return; }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await api.redeemWithdrawalCode(digits);
      if (!mounted.current) return;
      finished.current = true;
      if (r.receiptCode) onApproved(r.receiptCode);
      else onRejected(t('errors.generic'));
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      if (err instanceof AppError && err.code === 'NETWORK') {
        uncertain.current = true;
        setError(t('money.atmNetwork'));
        return;
      }
      finished.current = true;
      onRejected(err instanceof AppError ? errorText(err, t) : t('errors.generic'));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.atmScreen}>
        <Text style={styles.atmBrand}>{t('money.atmBrand')}</Text>
        <Text style={styles.atmPrompt}>{t('money.atmPrompt')}</Text>
        <View style={styles.timerRow} accessible accessibilityLabel={t('money.atmTimerA11y', { seconds: left })}>
          <Text style={styles.atmTimerLabel}>{t('money.atmTimeLeft')}</Text>
          <Text style={[styles.atmTimer, left <= 15 && styles.timerLow]}>{mmss(left)}</Text>
        </View>
      </View>
      <Notice kind="info" text={t('money.atmIntro')} />
      <TextField
        label={t('money.atmCodeLabel')}
        value={code}
        onChangeText={(v) => { setCode(v.replace(/\D/g, '').slice(0, 6)); setError(''); }}
        error={error}
        keyboardType="number-pad"
        inputMode="numeric"
        autoCorrect={false}
        maxLength={6}
        editable={!busy}
      />
      <View style={styles.actions}>
        <Button label={t('money.atmSubmit')} loadingLabel={t('money.atmWorking')} loading={busy} onPress={() => { submit().catch(() => {}); }} />
        <Button label={t('money.atmExit')} variant="secondary" disabled={busy} onPress={onCancel} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  codeCard: {
    alignItems: 'center', padding: spacing.lg, marginBottom: spacing.lg,
    borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.action,
  },
  codeCardExpired: { borderColor: colors.border, opacity: 0.8 },
  codeLabel: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.muted },
  digits: { flexDirection: 'row', marginVertical: spacing.md },
  digitBox: {
    width: 42, height: 56, marginHorizontal: 3, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primary50, borderWidth: 1, borderColor: colors.action,
  },
  digitGap: { marginLeft: spacing.md },
  digit: { fontSize: 30, fontFamily: fonts.bold, color: colors.text },
  codeAmount: { fontSize: font.title, fontFamily: fonts.bold, color: colors.text },
  codeAccount: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs, textAlign: 'center' },
  timerRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, marginTop: spacing.md },
  timerLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted },
  timer: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  timerLow: { color: colors.outText },
  expiredText: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.outText, marginTop: spacing.md, textAlign: 'center' },
  steps: { marginBottom: spacing.lg, gap: spacing.xs },
  stepsTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  step: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text },
  codesBox: { marginBottom: spacing.lg, gap: spacing.sm },
  codesTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  codeRow: { padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  codeRowText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text },
  codeRowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xs },
  quickTitle: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.xs },
  quickList: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  quickChip: {
    minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: spacing.md,
    borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.action, backgroundColor: colors.surface,
  },
  quickChipText: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.action700 },
  pressed: { opacity: 0.6 },
  atmScreen: {
    padding: spacing.lg, marginBottom: spacing.lg, borderRadius: radius.lg, alignItems: 'center',
    backgroundColor: '#0E2747',
  },
  atmBrand: { fontSize: font.small, fontFamily: fonts.bold, color: '#9FC2F5', letterSpacing: 2 },
  atmPrompt: { fontSize: font.subtitle, fontFamily: fonts.semibold, color: '#FFFFFF', marginTop: spacing.sm, textAlign: 'center' },
  atmTimerLabel: { fontSize: font.small, fontFamily: fonts.regular, color: '#C9D8EE' },
  atmTimer: { fontSize: font.title, fontFamily: fonts.bold, color: '#FFFFFF' },
});
