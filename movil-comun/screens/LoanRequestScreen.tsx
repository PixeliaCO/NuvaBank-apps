// =============================================================
// GlobitiFib · screens/LoanRequestScreen.tsx  (ruta "/solicitar-credito", Paso 8.5)
// Solicitar un crédito, como en un banco real:
//  1. Formulario: cuenta propia activa (recibe el desembolso), monto en pesos
//     enteros (rango de settings), plazo (chips de settings.loan_terms),
//     destino (LOAN_PURPOSES de shared/), ingresos y gastos mensuales
//     (validados con shared/validation.js, mismos mensajes del servidor).
//  2. SIMULADOR con simular_prestamo (antes de enviar): cuota, total a pagar,
//     intereses, tasa mensual y EFECTIVA ANUAL, tasa de mora, capacidad de pago
//     (aviso si la supera, sin bloquear: decide el banco) y la tabla estimada.
//  3. Confirmación → solicitar_prestamo con p_request_id (mismo id al
//     reintentar la MISMA solicitud; T2 con executeWithPending, aunque
//     solicitar no mueve dinero). Luego abre el detalle del crédito.
//  - Menores de edad: aviso y sin formulario (el servidor también lo rechaza).
//  - Créditos deshabilitados o banco cerrado: aviso.
//  V2.11.0 (31): el crédito es en la moneda del país del cliente (US → USD, con
//  los montos de country_settings) y se desembolsa en una cuenta de esa moneda.
//  V2.12.0 (32) · Refinanciación ("?refinanciar=<id>"): un cliente de EE. UU. con
//  un crédito en COP pide uno NUEVO en USD por el saldo de cancelación de hoy
//  (lo calcula el servidor con la tasa vigente). Se elige la cuenta en USD, el
//  plazo, los ingresos y los gastos; el banco la evalúa y hace una oferta con
//  APR y divulgación TILA. Al aceptarla se paga el crédito viejo.
//  V2.20.0 (40) · La tasa la fija el banco: la simulación se pide sin tasa (en
//  USD con el destino, porque la APR depende del tipo de crédito). Antes de
//  enviar se ven destacados la tasa (COP: "X % mensual · Y % E.A."; USD:
//  "X % APR"), la mora, la cuota y el total, y el resumen junto al botón
//  repite tasa y cuota. Al enviar va p_expected_rate = la tasa mostrada; si el
//  servidor responde "La tasa de interés cambió…", se muestra el aviso
//  traducido y se vuelve a simular (nunca se reenvía sola): la tasa nueva
//  cambia la huella y por eso la llave de idempotencia.
//  V2.21.0 (41) · COTIZACIÓN: después de ver la simulación, "Guardar cotización"
//  llama cotizar_prestamo y se muestra la cotización GUARDADA con todo (capital,
//  tasa corriente y de mora, plazo, número de cuotas, cuota, total, fecha y hora,
//  VÁLIDA HASTA, destino y moneda). "Enviar solicitud" manda p_quote_id y
//  p_expected_rate = la tasa de esa cotización. Si el servidor dice que la
//  cotización venció, ya se usó, no se encontró o no corresponde, no se crea nada:
//  se muestra el aviso traducido y se pide cotizar de nuevo (nunca se reenvía sola).
//  V2.23.0 (43): los gastos mensuales NO incluyen cuotas ni tarjetas con Global
//  Bank (el banco ya las suma: se dice junto al campo). Sin soportes de ingresos.
//  21 nov 2026 (pedido de la usuaria) · SIMULADOR PRIMERO: el cliente escribe monto,
//  plazo, ingresos y gastos (en USD también el destino, porque la APR depende de él)
//  y toca "Simular crédito"; debajo, en la misma pantalla, ve la cuota, la tasa, los
//  intereses, el total a pagar y su capacidad de pago. "Pedir crédito" abre el resto
//  (cuenta del desembolso y destino) y "Continuar" guarda la cotización y lleva a
//  la confirmación de siempre. Las ayudas de ingresos y gastos van en un ícono "?".
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import SimulatorNote from '../components/SimulatorNote';
import Button from '../components/Button';
import ChoiceGroup from '../components/ChoiceGroup';
import FilterChips from '../components/FilterChips';
import Notice from '../components/Notice';
import ScheduleTable from '../components/ScheduleTable';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import OperationError from '../components/OperationError';
import { LOAN_PURPOSES, validateLoanPurpose, validateMonthlyExpenses, validateMonthlyIncome } from '../../shared/validation.js';
import { amountError, formatMoney, maskNumber, parseAmountInput, requestIdFor } from '../lib/accounts/core.js';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { expectedRateOf, LOAN_QUOTE_RETRY_KEYS, LOAN_RATE_CHANGED_KEYS, loanOperationKey } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay, purposeLabel, type Option } from '../lib/loans/labels';
import { colors, font, fonts, spacing } from '../theme';
import { activeAccounts, AmountInput, pickInitialSource, SourcePicker } from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';
import { Box, CapacityBox, CostBox, digitsToCents, InfoRow, PesosField, QuoteBox, RateHighlight, rateText } from './loans/LoanParts';

type Errors = { account?: string; amount?: string; months?: string; purpose?: string; income?: string; expenses?: string };

export default function LoanRequestScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, accounts, rules, profile } = bank;
  const op = useMoneyOperation();
  // 44: llave de idempotencia de cotizar_prestamo (la misma al reintentar los mismos datos)
  const quoteRequest = useRef<{ key: string; id: string } | null>(null);
  const loanRules = rules?.loans ?? null;
  // V2.12.0 (32): refinanciación de un crédito en COP (el id viene en la ruta; se
  // verifica cargándolo: solo un crédito propio, en COP y con saldo)
  const params = useLocalSearchParams<{ refinanciar?: string }>();
  const refiParam = typeof params.refinanciar === 'string' ? params.refinanciar : '';
  const [oldLoan, setOldLoan] = useState<api.LoanDetail | null>(null);
  const [oldState, setOldState] = useState<'none' | 'loading' | 'ready' | 'error'>(refiParam ? 'loading' : 'none');
  useEffect(() => {
    if (!refiParam) return;
    let alive = true;
    api.getLoanDetail(refiParam)
      .then((l) => { if (alive) { setOldLoan(l); setOldState('ready'); } })
      .catch(() => { if (alive) setOldState('error'); });
    return () => { alive = false; };
  }, [refiParam]);
  const refi = oldState === 'ready' && !!oldLoan && oldLoan.currency === 'COP' && (oldLoan.status === 'activo' || oldLoan.status === 'en_mora');
  // V2.11.0 (31): el crédito es en la moneda del país del cliente (US → USD), se
  // desembolsa en una cuenta de esa moneda y sus montos (de country_settings en
  // USD) son unidades enteras (el servidor no admite centavos en el monto,
  // los ingresos ni los gastos)
  const loanCur: 'COP' | 'USD' = refiParam ? 'USD' : (profile?.currency ?? 'COP');
  const money = (c: number | null | undefined) => formatMoney(c, loanCur);
  const curLimits = rules ? api.limitsFor(rules, loanCur, false) : null;
  const minCents = loanCur === 'USD' ? curLimits?.loanMinCents ?? null : loanRules?.minCents ?? null;
  const maxCents = loanCur === 'USD' ? curLimits?.loanMaxCents ?? null : loanRules?.maxCents ?? null;
  const loanAccounts = accounts.filter((a) => a.currency === loanCur);

  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState<number | null>(null);
  const [purpose, setPurpose] = useState('');
  const [income, setIncome] = useState('');
  const [expenses, setExpenses] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [sim, setSim] = useState<api.LoanSimulation | null>(null);
  const [simError, setSimError] = useState<unknown>(null);
  /** 40: "La tasa de interés cambió…" (error traducido) después de volver a simular */
  const [rateChanged, setRateChanged] = useState<unknown>(null);
  /** 41: la cotización guardada que se va a enviar (null: aún no se cotiza) */
  const [quote, setQuote] = useState<api.LoanQuote | null>(null);
  /** 41: error al cotizar, o "la cotización ya no sirve" al enviar (hay que cotizar de nuevo) */
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const [quoteRetry, setQuoteRetry] = useState<unknown>(null);
  /** Simulador ('sim') o datos para pedir el crédito ('details'); no aplica a la refinanciación */
  const [phase, setPhase] = useState<'sim' | 'details'>('sim');

  const active = activeAccounts(accounts);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!accountId || !loanAccounts.some((a) => a.id === accountId)) setAccountId(pickInitialSource(loanAccounts, null));
  }, [status, accounts, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un plazo de la lista (el primero por defecto)
  useEffect(() => {
    if (loanRules && loanRules.terms.length && (months === null || !loanRules.terms.includes(months))) {
      setMonths(loanRules.terms.includes(12) ? 12 : loanRules.terms[0]);
    }
  }, [loanRules, months]);

  const editable = !op.submitting;
  const touched = (k: keyof Errors) => {
    setErrors((e) => ({ ...e, [k]: undefined }));
    setSim(null);
    setSimError(null);
    setRateChanged(null);
    setQuote(null);
    setQuoteError(null);
    setQuoteRetry(null);
  };

  /** Cuenta o destino en "Pedir crédito": no cambian la simulación, solo la cotización. */
  const touchedDetail = (k: keyof Errors) => {
    setErrors((e) => ({ ...e, [k]: undefined }));
    setQuote(null);
    setQuoteError(null);
  };
  const usd = loanCur === 'USD';

  /** Valida el formulario (solo forma y rangos para avisar; el servidor manda). */
  const validate = (part: 'sim' | 'details' | 'all' = 'all'): Errors => {
    const e: Errors = {};
    if (part === 'details') {
      if (!loanAccounts.some((a) => a.id === accountId && a.status === 'activa')) e.account = t('money.fromRequired');
      const pErr = validateLoanPurpose(purpose);
      if (pErr) e.purpose = translateMessage(pErr, t);
      return e;
    }
    // La cuenta debe ser activa y de la moneda del crédito (en el simulador no se pide)
    if (part === 'all' && !loanAccounts.some((a) => a.id === accountId && a.status === 'activa')) e.account = t('money.fromRequired');
    if (!refi) {
      // En la refinanciación el monto lo calcula el servidor y el destino es pago de deudas
      const aErr = amountError(amount);
      const cents = parseAmountInput(amount);
      if (aErr) e.amount = t(aErr);
      else if (cents !== null && ((minCents !== null && cents < minCents) || (maxCents !== null && cents > maxCents))) {
        e.amount = t('loans.amountRange', { min: money(minCents), max: money(maxCents) });
      }
      // En USD el destino va en el simulador (la APR depende de él); en COP, al pedir
      if (part === 'all' || usd) {
        const pErr = validateLoanPurpose(purpose);
        if (pErr) e.purpose = translateMessage(pErr, t);
      }
    }
    if (months === null) e.months = t('loans.termRequired');
    const iErr = validateMonthlyIncome(income);
    if (iErr) e.income = translateMessage(iErr, t);
    const xErr = validateMonthlyExpenses(expenses, income);
    if (xErr) e.expenses = translateMessage(xErr, t);
    return e;
  };

  const goSimulate = async () => {
    const e = validate(refi ? 'all' : 'sim');
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    // Refinanciación: sin simulación (el monto en USD lo calcula el servidor al pedirla)
    if (refi) { op.setStep('confirm'); return; }
    setRateChanged(null);
    await simulate();
  };

  /**
   * Pide la simulación al servidor con la tasa VIGENTE (sin enviar tasa; con el
   * destino, que en USD elige la APR). Bien → confirmación; mal → formulario
   * con el error traducido.
   */
  const simulate = async () => {
    await op.guard(async () => {
      setSimError(null);
      try {
        const res = await api.simulateLoan({
          amountCents: parseAmountInput(amount) as number, months: months as number,
          incomeCents: digitsToCents(income), expensesCents: digitsToCents(expenses), purpose,
        });
        if (!op.mounted.current) return;
        setSim(res);
      } catch (err) {
        if (await bank.handleError(err)) return;
        if (!op.mounted.current) return;
        setSim(null);
        setSimError(err);
        op.setStep('form');
      }
    });
  };

  /**
   * 41: guarda la cotización con los datos de la simulación (cotizar_prestamo).
   * No mueve dinero ni crea la solicitud; el servidor la guarda con su vigencia.
   */
  const goDetails = () => {
    setErrors({});
    setPhase('details');
  };

  const goQuote = async () => {
    const e = validate('details');
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    await saveQuote();
  };

  const saveQuote = async () => {
    await op.guard(async () => {
      setQuoteError(null);
      const data = {
        amountCents: parseAmountInput(amount) as number, months: months as number, purpose,
        incomeCents: digitsToCents(income) as number, expensesCents: digitsToCents(expenses) ?? 0,
      };
      // 44: p_request_id: el mismo al reintentar los MISMOS datos (corte de red o doble
      // toque → la misma cotización); nuevo tras una respuesta definitiva
      const key = loanOperationKey({ kind: 'cotizar', cents: data.amountCents, months: data.months, purpose,
        incomeCents: data.incomeCents, expensesCents: data.expensesCents });
      quoteRequest.current = requestIdFor(quoteRequest.current, key, api.newRequestId);
      try {
        const q = await api.quoteLoan({ ...data, requestId: quoteRequest.current.id });
        quoteRequest.current = null;
        if (!op.mounted.current) return;
        setQuote(q);
        setQuoteRetry(null);
        op.setError(null);
        op.setStep('confirm');
      } catch (err) {
        if (err instanceof AppError && err.definitive) quoteRequest.current = null;
        if (await bank.handleError(err)) return;
        if (op.mounted.current) setQuoteError(err);
      }
    });
  };

  const submit = () => {
    const incomeCents = digitsToCents(income) as number;
    const expensesCents = digitsToCents(expenses) ?? 0;
    if (refi && oldLoan) {
      const key = loanOperationKey({ kind: 'refinanciar', loanId: oldLoan.id, accountId, months, incomeCents, expensesCents });
      op.run(key, async (requestId) => {
        const r = await api.requestRefinance({ oldLoanId: oldLoan.id, accountId, months: months as number, incomeCents, expensesCents, requestId });
        return { ...r, receiptCode: null };
      }, (r) => {
        router.replace({ pathname: '/credito/[id]', params: { id: r.id, nueva: r.duplicate ? '2' : '1' } });
      }).catch(() => {});
      return;
    }
    if (!quote) return;
    const cents = parseAmountInput(amount) as number;
    // 40 + 41: la tasa de la COTIZACIÓN que se mostró (COP: % mensual; USD: APR)
    // y su id. Entran en la huella: otra cotización → otra llave de idempotencia
    const expectedRate = expectedRateOf(quote);
    const quoteId = quote.id;
    const key = loanOperationKey({ kind: 'solicitar', accountId, cents, months, purpose, incomeCents, expensesCents, expectedRate, quoteId });
    let changed: unknown = null;
    let stale: unknown = null;
    op.run(key, async (requestId) => {
      try {
        const r = await api.requestLoan({
          accountId, amountCents: cents, months: months as number, purpose, incomeCents, expensesCents, requestId, expectedRate, quoteId,
        });
        return { ...r, receiptCode: null };
      } catch (err) {
        // "La tasa de interés cambió…": no se creó nada; se vuelve a simular abajo
        if (err instanceof AppError && LOAN_RATE_CHANGED_KEYS.includes(err.key)) changed = err;
        // 41: cotización vencida, usada, no encontrada o que no corresponde: no se creó nada
        if (err instanceof AppError && LOAN_QUOTE_RETRY_KEYS.includes(err.key)) stale = err;
        throw err;
      }
    }, (r) => {
      router.replace({ pathname: '/credito/[id]', params: { id: r.id, nueva: r.duplicate ? '2' : '1' } });
    }).then(() => {
      if (stale && op.mounted.current) {
        // Aviso traducido y de vuelta a la simulación: el cliente cotiza de nuevo
        op.setError(null);
        setQuote(null);
        setQuoteRetry(stale);
        op.setStep('form');
        return;
      }
      if (!changed || !op.mounted.current) return;
      // Aviso traducido + simulación nueva con la tasa vigente; el cliente revisa y envía otra vez
      op.setError(null);
      setRateChanged(changed);
      setSim(null);
      setQuote(null);
      op.setStep('form');
      setPhase('sim');
      simulate().catch(() => {});
    }).catch(() => {});
  };

  const account = loanAccounts.find((a) => a.id === accountId) ?? null;
  const bankClosed = rules?.bankOpen === false;

  let body;
  if (status === 'error' && accounts.length === 0) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready' || !profile || oldState === 'loading') {
    body = <LoadingState />;
  } else if (refiParam && !refi) {
    // El crédito no existe, no es tuyo, no es en COP o ya no tiene saldo
    body = <EmptyState title={t('loans.refiUnavailableTitle')} body={t('loans.refiUnavailableBody')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (refi && profile.country !== 'US') {
    body = <EmptyState title={t('loans.refiUnavailableTitle')} body={t('errors.refiUsOnly')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (profile.isMinor) {
    body = <EmptyState title={t('loans.minorTitle')} body={t('loans.minorBody')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (loanRules && !loanRules.enabled) {
    body = <EmptyState title={t('loans.disabledTitle')} body={t('loans.disabledBody')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (loanAccounts.filter((a) => a.status === 'activa').length === 0) {
    // Sin cuenta activa en la moneda del crédito (p. ej. USD para la refinanciación)
    body = (
      <EmptyState
        title={t('money.noActiveTitle')}
        body={active.length ? t('loans.noAccountInCurrency', { currency: loanCur }) : (accounts.length ? t('money.noActiveBodyBlocked') : t('money.noActiveBody'))}
        actionLabel={t('common.back')}
        onAction={op.leave}
      />
    );
  } else if (op.step === 'confirm' && refi && oldLoan && account) {
    // V2.12.0 (32): confirmación de la refinanciación
    body = (
      <>
        <Box title={t('loans.refiConfirmTitle')}>
          <InfoRow label={t('loans.refiOldLoan')} value={oldLoan.code} />
          <InfoRow label={t('loans.refiPayoffToday')} value={formatMoney(oldLoan.payoff?.totalCents ?? oldLoan.principalBalanceCents, 'COP')} strong />
          <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: months ?? '' })} />
          <InfoRow label={t('loans.disburseTo')} value={accountName(account, t)} sub={maskNumber(account.number)} />
          <InfoRow label={t('loans.incomeLabelCurrency', { currency: 'USD' })} value={money(digitsToCents(income))} />
          <InfoRow label={t('loans.expensesLabelCurrency', { currency: 'USD' })} value={money(digitsToCents(expenses) ?? 0)} />
        </Box>
        <Notice kind="info" text={t('loans.refiHowItWorks')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('loans.refiSubmit')}
            loadingLabel={t('loans.sending')}
            loading={op.submitting}
            onPress={submit}
          />
          {op.networkError ? (
            <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
          ) : (
            <Button label={t('money.edit')} variant="secondary" disabled={op.submitting} onPress={op.back} />
          )}
        </View>
      </>
    );
  } else if (op.step === 'confirm' && quote && account) {
    // 41: la COTIZACIÓN guardada (con fecha, hora y vigencia del servidor)
    body = (
      <>
        <Notice kind="success" title={t('loans.quoteSavedTitle')} text={t('loans.quoteSavedBody')} />
        <QuoteBox quote={quote} />
        <Box title={t('loans.confirmRequestTitle')}>
          <InfoRow label={t('loans.disburseTo')} value={accountName(account, t)} sub={maskNumber(account.number)} />
        </Box>
        <CapacityBox capacity={quote.capacity} />
        <ScheduleTable title={t('loans.scheduleQuoted')} rows={quote.schedule} currency={quote.currency} />
        <Notice kind="info" text={t('loans.requestNote')} />
        <Notice
          kind="info"
          text={t('loans.confirmSendSummary', {
            amount: money(quote.amountCents),
            months: quote.months ?? '',
            rate: rateText(quote, t),
            installment: money(quote.installmentCents),
            total: money(quote.totalToPayCents),
          })}
        />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('loans.sendRequest')}
            loadingLabel={t('loans.sending')}
            loading={op.submitting}
            onPress={submit}
          />
          {op.networkError ? (
            <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
          ) : (
            <Button label={t('money.edit')} variant="secondary" disabled={op.submitting} onPress={op.back} />
          )}
        </View>
      </>
    );
  } else if (!refi && phase === 'details' && sim) {
    // "Pedir crédito": lo que falta para la solicitud (la simulación se conserva)
    body = (
      <>
        {quoteRetry ? <Notice kind="warn" title={errorText(quoteRetry, t)} text={t('loans.quoteRetryNote')} /> : null}
        <Box title={t('loans.yourSimTitle')}>
          <InfoRow label={t('loans.amount')} value={money(sim.amountCents)} strong />
          <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: sim.months ?? '' })} />
          <InfoRow label={t('loans.installment')} value={money(sim.installmentCents)} strong />
          <InfoRow label={t('loans.totalToPay')} value={money(sim.totalToPayCents)} />
        </Box>
        <Text style={styles.intro}>{t('loans.detailsIntro')}</Text>
        <SourcePicker
          label={t('loans.accountLabel')}
          accounts={loanAccounts}
          value={accountId}
          onChange={(id) => { setAccountId(id); touchedDetail('account'); }}
          disabled={!editable}
          error={errors.account}
        />
        {!usd ? (
          <ChoiceGroup
            label={t('loans.purposeLabel')}
            value={purpose}
            onChange={(v) => { if (editable) { setPurpose(v); touchedDetail('purpose'); } }}
            error={errors.purpose}
            options={(LOAN_PURPOSES as Option[]).map((p) => ({ value: p.code, label: lang === 'en' ? p.en : p.es, disabled: !editable }))}
          />
        ) : <InfoRow label={t('loans.purpose')} value={purposeLabel(purpose, lang)} />}
        <Notice kind="info" text={t('loans.quoteNote')} />
        {quoteError ? <Notice kind="error" text={errorText(quoteError, t)} /> : null}
        <View style={styles.actions}>
          <Button
            label={t('money.continue')}
            loadingLabel={t('loans.quoteSaving')}
            loading={op.submitting}
            disabled={bankClosed}
            onPress={() => { goQuote().catch(() => {}); }}
          />
          <Button label={t('loans.changeSim')} variant="secondary" disabled={op.submitting} onPress={() => setPhase('sim')} />
        </View>
      </>
    );
  } else {
    const rangeHint = minCents && maxCents
      ? t('loans.amountHint', { min: money(minCents), max: money(maxCents) }) : undefined;
    body = (
      <>
        {bankClosed ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        {!loanRules ? <Notice kind="warn" text={t('loans.rulesUnavailable')} /> : null}
        {refi && oldLoan ? (
          <Notice
            kind="info"
            title={t('loans.refiTitle', { code: oldLoan.code })}
            text={t('loans.refiIntro', { amount: formatMoney(oldLoan.payoff?.totalCents ?? oldLoan.principalBalanceCents, 'COP') })}
          />
        ) : null}
        {refi ? (
          <SourcePicker
            label={t('loans.accountLabel')}
            accounts={loanAccounts}
            value={accountId}
            onChange={(id) => { setAccountId(id); touched('account'); }}
            disabled={!editable}
            error={errors.account}
          />
        ) : <Text style={styles.intro}>{t('loans.simIntro')}</Text>}
        {loanCur === 'USD' && !refi ? <Notice kind="info" text={t('loans.usdNotice')} /> : null}
        {!refi ? (
          <AmountInput
            value={amount}
            onChange={(v) => { setAmount(v); touched('amount'); }}
            error={errors.amount ?? ''}
            hint={rangeHint}
            editable={editable}
            label={t('money.amountLabelCurrency', { currency: loanCur })}
          />
        ) : null}
        {loanRules?.terms.length ? (
          <FilterChips
            label={t('loans.termLabel')}
            options={loanRules.terms.map((m) => ({ value: String(m), label: t('loans.monthsValue', { months: m }) }))}
            value={months === null ? '' : String(months)}
            onChange={(v) => { setMonths(Number(v)); touched('months'); }}
            disabled={!editable}
          />
        ) : null}
        {errors.months ? <Notice kind="error" text={errors.months} /> : null}
        {!refi && usd ? (
          <ChoiceGroup
            label={t('loans.purposeLabel')}
            value={purpose}
            onChange={(v) => { if (editable) { setPurpose(v); touched('purpose'); } }}
            error={errors.purpose}
            options={(LOAN_PURPOSES as Option[]).map((p) => ({ value: p.code, label: lang === 'en' ? p.en : p.es, disabled: !editable }))}
          />
        ) : null}
        <PesosField
          label={t('loans.incomeLabelCurrency', { currency: loanCur })}
          help={t('loans.incomeHint')}
          value={income}
          onChange={(v) => { setIncome(v); touched('income'); }}
          error={errors.income}
          editable={editable}
        />
        <PesosField
          label={t('loans.expensesLabelCurrency', { currency: loanCur })}
          help={t('loans.expensesHint')}
          value={expenses}
          onChange={(v) => { setExpenses(v); touched('expenses'); }}
          error={errors.expenses}
          editable={editable}
        />
        {rateChanged ? <Notice kind="warn" text={errorText(rateChanged, t)} /> : null}
        {simError ? <Notice kind="error" text={errorText(simError, t)} /> : null}
        {/* 40: la tasa no se elige; la oferta final llega después del estudio */}
        {!refi ? <Text style={styles.smallNote}>{t('loans.rateSetByBank')}</Text> : null}
        <View style={styles.actions}>
          <Button
            label={refi ? t('money.continue') : t('loans.simulateCredit')}
            loadingLabel={t('loans.simulating')}
            loading={op.submitting}
            disabled={bankClosed}
            onPress={() => { goSimulate().catch(() => {}); }}
          />
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
        {!refi && sim ? (
          <View style={styles.result}>
            <Text style={styles.resultTitle}>{t('loans.simResultTitle')}</Text>
            {/* Todo del servidor: cuota, tasa (y E.A. o APR), mora, intereses, total y capacidad */}
            <RateHighlight
              currency={sim.currency}
              rate={sim.rate}
              rateEa={sim.rateEa}
              apr={sim.apr}
              lateRate={sim.lateRate}
              lateRateEa={sim.lateRateEa}
              lateFee={sim.lateFee}
              installmentCents={sim.installmentCents}
              totalToPayCents={sim.totalToPayCents}
            />
            <CostBox
              title={t('loans.simTitle')}
              installmentCents={sim.installmentCents}
              totalToPayCents={sim.totalToPayCents}
              totalInterestCents={sim.totalInterestCents}
              rate={sim.rate}
              rateEa={sim.rateEa}
              lateRate={sim.lateRate}
              lateRateEa={sim.lateRateEa}
              months={sim.months}
              firstDue={formatDay(sim.firstDueDate, lang)}
              currency={sim.currency}
              apr={sim.apr}
            />
            <CapacityBox capacity={sim.capacity} />
            <ScheduleTable title={t('loans.scheduleEstimated')} rows={sim.schedule} currency={sim.currency} />
            <Notice kind="info" text={t('loans.simNote')} />
            <Button label={t('loans.askCredit')} disabled={op.submitting || bankClosed} onPress={goDetails} />
          </View>
        ) : null}
      </>
    );
  }

  return (
    <AppScreen
      title={op.step === 'confirm' ? t('loans.confirmTitle') : (refiParam ? t('loans.refiScreenTitle') : t('loans.requestTitle'))}
      onBack={op.submitting ? undefined : (op.step === 'form' && phase === 'details' && !refi ? () => setPhase('sim') : op.back)}
    >
      <SimulatorNote detail="loan" />
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  intro: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, lineHeight: 20, marginBottom: spacing.md },
  result: { marginTop: spacing.xl, gap: spacing.sm },
  resultTitle: { fontSize: font.body + 2, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.xs },
  smallNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginBottom: spacing.sm },
});
