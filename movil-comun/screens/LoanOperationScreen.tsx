// =============================================================
// Global Bank · screens/LoanOperationScreen.tsx
// (ruta "/operar-credito?id=<crédito>&op=aceptar|cuota|parcial|total|abono", Paso 8.5)
// Las operaciones de crédito que MUEVEN DINERO, cada una con su confirmación:
//  - aceptar: acepta la oferta y recibe el desembolso en la cuenta del crédito
//    (casilla obligatoria "Acepto las condiciones…");
//  - cuota: paga la cuota pendiente más antigua (valor de hoy con la mora
//    desglosada) desde cualquier cuenta propia activa;
//  - total: paga todo el crédito (lo vencido + su mora + el capital que no ha
//    vencido, y los intereses que se ahorra);
//  - abono: abono extraordinario a capital (monto y si reduce la cuota o el
//    plazo); antes se simula con simular_abono_capital;
//  - parcial (V2.23.0 · 43): "Pagar otro valor" de lo que se debe HOY (hasta
//    partial.max_amount que da el servidor), con la confirmación del orden mora
//    → interés → capital; el comprobante sale con el desglose (kind 'parcial').
// Reglas (iguales a Transferir, useMoneyOperation):
//  - sin doble envío (useRef + botón ocupado; toques en los primeros 600 ms
//    de la confirmación se ignoran) y Atrás bloqueado mientras se envía;
//  - p_request_id con executeWithPending (T2): anotado en duda y CIFRADO antes
//    de enviar; el mismo id al reintentar la MISMA operación (la huella
//    incluye el valor a pagar: si cambia, el id es otro);
//  - "El valor a pagar cambió…" / "La nueva cuota cambió…": se recarga el
//    crédito (y se vuelve a simular el abono) y se muestra el valor nuevo;
//  - V2.8.0 (28): aceptar envía EXACTAMENTE la tasa E.A., la mora E.A., la
//    cuota y la versión de la oferta que se muestran en la confirmación (M-1);
//    si el banco la cambió ("Las condiciones de la oferta cambiaron…"), se
//    recarga, se muestra la nueva con un aviso y hay que volver a marcar la
//    casilla (nunca se reenvía sola). Pagar cuota envía el número de la cuota
//    que se muestra (B-2); si ya no es la que toca, se recarga el crédito;
//  - B-3 (28): pagar cuota, pagar todo y abonar a capital funcionan con el
//    banco cerrado (esta pantalla nunca los deshabilitó por eso);
//  - al terminar: router.replace al comprobante y se refrescan los saldos;
//  - V2.20.0 (40): pagar la cuota muestra el desglose mora / cuota (y el aviso
//    de mora si el crédito está vencido) y, con pagar todo, la nota "se cubre
//    primero la mora, luego los intereses y después el capital".
// V2.23.0 (43): aceptar una oferta distinta de lo cotizado exige además la
// casilla "Entiendo que la oferta cambió…" (aceptación expresa).
// Los valores a pagar SIEMPRE los da el servidor (detalle_prestamo); la app
// solo los devuelve como p_expected_amount para que el servidor los compare.
// =============================================================

import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import ScheduleTable from '../components/ScheduleTable';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import OperationError from '../components/OperationError';
import { amountError, formatMoney, maskNumber, parseAmountInput } from '../lib/accounts/core.js';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { formatRate, loanOperationKey, offerIsComplete } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay } from '../lib/loans/labels';
import { spacing } from '../theme';
import { activeAccounts, AmountInput, pickInitialSource, SourcePicker } from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';
import { Box, InfoRow, MoraBox, OfferChangesNotice, PaymentOrderNote } from './loans/LoanParts';

type Op = 'aceptar' | 'cuota' | 'parcial' | 'total' | 'abono';
// Respuestas del servidor que obligan a recargar y mostrar los valores nuevos
// (con el aviso que corresponde); ninguna movió dinero.
const CHANGED_NOTES: Record<string, string> = {
  'errors.loanAmountChanged': 'loans.amountChangedNote',
  'errors.prepayInstallmentChanged': 'loans.amountChangedNote',
  'errors.loanInstallmentAlreadyPaid': 'loans.installmentChangedNote',
  'errors.loanInstallmentNotNext': 'loans.installmentChangedNote',
  'errors.loanOfferChanged': 'loans.offerChangedNote',
  // 43: lo que se debe hoy cambió (otro pago entró o venció una cuota)
  'errors.partialOverDue': 'loans.amountChangedNote',
  'errors.partialNothingDue': 'loans.amountChangedNote',
};

export default function LoanOperationScreen() {
  const { t, lang } = useI18n();
  const params = useLocalSearchParams<{ id?: string; op?: string }>();
  const id = typeof params.id === 'string' && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : '';
  const kind: Op = params.op === 'aceptar' || params.op === 'total' || params.op === 'abono' || params.op === 'parcial' ? params.op : 'cuota';
  const bank = useBank();
  const { accounts, status } = bank;
  const op = useMoneyOperation();

  const [loan, setLoan] = useState<api.LoanDetail | null>(null);
  // V2.11.0 (31): montos y abono en la moneda del crédito (USD con centavos)
  const loanCur: 'COP' | 'USD' = loan?.currency ?? 'COP';
  const money = (c: number | null | undefined) => formatMoney(c, loanCur);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'notFound' | 'error'>('loading');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [option, setOption] = useState<'cuota' | 'plazo'>('cuota');
  const [sim, setSim] = useState<api.PrepaySimulation | null>(null);
  const [formError, setFormError] = useState('');
  const [simError, setSimError] = useState<unknown>(null);
  const [accepted, setAccepted] = useState(false);
  // 43: aceptación expresa de una oferta distinta de lo cotizado
  const [changeAccepted, setChangeAccepted] = useState(false);
  /** Aviso después de recargar por un cambio en el servidor (clave de traducción) o '' */
  const [changedNote, setChangedNote] = useState('');
  const mounted = op.mounted;

  const load = useCallback(async () => {
    if (!id) { setLoadState('notFound'); return null; }
    try {
      const l = await api.getLoanDetail(id);
      if (!mounted.current) return null;
      setLoan(l);
      setLoadState('ready');
      return l;
    } catch (err) {
      if (await bank.handleError(err)) return null;
      if (!mounted.current) return null;
      if (err instanceof AppError && err.key === 'errors.loanNotFound') setLoadState('notFound');
      else { setLoadError(err); setLoadState((s) => (s === 'ready' ? s : 'error')); }
      return null;
    }
  }, [id, bank, mounted]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { loadRef.current().catch(() => {}); }, [id]);

  // Cuenta que paga: cualquier propia activa (la principal por defecto)
  const active = activeAccounts(accounts);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!accountId || !active.some((a) => a.id === accountId)) setAccountId(pickInitialSource(accounts, null));
  }, [status, accounts, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  const account = active.find((a) => a.id === accountId) ?? null;

  // M-1 (Paso 7): si la cuenta elegida deja de estar activa durante la
  // confirmación, se vuelve al formulario (nunca se paga desde otra en silencio)
  const confirmedAccount = useRef('');
  const sourceChanged = kind !== 'aceptar' && op.step === 'confirm' && (!account || account.id !== confirmedAccount.current);
  useEffect(() => {
    if (!sourceChanged || op.submitting) return;
    op.setStep('form');
    setFormError(t('money.sourceChanged'));
  }, [sourceChanged, op.submitting, op.setStep, t]);

  /** Valor que se paga hoy según el servidor (lo que se envía como p_expected_amount). */
  const expectedCents = (l: api.LoanDetail | null): number | null => {
    if (!l) return null;
    if (kind === 'cuota') return l.next?.payTodayCents ?? null;
    if (kind === 'total') return l.payoff?.totalCents ?? null;
    return null;
  };

  const goConfirm = async () => {
    setFormError('');
    setChangedNote('');
    if (kind !== 'aceptar' && !account) { setFormError(t('money.fromRequired')); return; }
    if (kind === 'parcial') {
      // Forma del monto (el tope de hoy lo revisa el servidor con la respuesta de
      // detalle_prestamo: partial.max_amount; aquí solo se avisa antes de enviar)
      const err = amountError(amount, loanCur, lang);
      if (err) { setFormError(t(err)); return; }
      await op.guard(async () => {
        const l = await load();
        if (!l || !mounted.current) return;
        const cents = parseAmountInput(amount, loanCur, lang) as number;
        const max = l.partial?.maxAmountCents ?? null;
        if (!l.partial?.available || max === null) { setFormError(t('loans.payOtherUnavailable')); return; }
        if (cents > max) { setFormError(t('loans.partialOverMax', { max: formatMoney(max, l.currency) })); return; }
        confirmedAccount.current = accountId;
        op.setStep('confirm');
      });
      return;
    }
    if (kind === 'abono') {
      const err = amountError(amount, loanCur, lang);
      if (err) { setFormError(t(err)); return; }
      await op.guard(async () => {
        setSimError(null);
        try {
          const s = await api.simulatePrepayment({ loanId: id, amountCents: parseAmountInput(amount, loanCur, lang) as number, option });
          if (!mounted.current) return;
          setSim(s);
          confirmedAccount.current = accountId;
          op.setStep('confirm');
        } catch (e) {
          if (await bank.handleError(e)) return;
          if (mounted.current) setSimError(e);
        }
      });
      return;
    }
    // Valores frescos del servidor antes de la confirmación
    await op.guard(async () => {
      const l = await load();
      if (!l || !mounted.current) return;
      confirmedAccount.current = accountId;
      op.setStep('confirm');
    });
  };

  /** "El valor a pagar cambió…": recarga (y vuelve a simular el abono) para mostrar el valor nuevo. */
  const refreshAfterChange = async (note: string) => {
    // Oferta nueva: hay que volver a leerla y aceptarla (las casillas se desmarcan)
    if (kind === 'aceptar') { setAccepted(false); setChangeAccepted(false); }
    // Pago parcial: lo de hoy cambió; vuelve al formulario con el tope nuevo
    if (kind === 'parcial') op.setStep('form');
    await load();
    if (kind === 'abono') {
      try {
        const s = await api.simulatePrepayment({ loanId: id, amountCents: parseAmountInput(amount, loanCur, lang) as number, option });
        if (mounted.current) setSim(s);
      } catch {
        if (mounted.current) { setSim(null); op.setStep('form'); }
      }
    }
    if (mounted.current) setChangedNote(note);
  };

  const confirm = () => {
    if (!loan) return;
    const withChange = async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (err) {
        const note = isChangeError(err) ? CHANGED_NOTES[(err as AppError).key] : undefined;
        if (note) refreshAfterChange(note).catch(() => {});
        throw err;
      }
    };
    if (kind === 'aceptar') {
      // Se envía la oferta que está en pantalla (la misma de las filas de arriba)
      const offer = loan.offer;
      if (!accepted || !offer || !offerIsComplete(offer)) return;
      if (offer.changedFromQuote === true && !changeAccepted) return;
      const key = loanOperationKey({
        kind: 'aceptar', loanId: id, rateEa: offer.rateEa, lateRateEa: offer.lateRateEa,
        expectedCents: offer.installmentCents, version: offer.version,
      });
      op.run(key, (requestId) => withChange(() => api.acceptLoanOffer({ loanId: id, requestId, offer }))).catch(() => {});
      return;
    }
    if (!account) return;
    if (kind === 'parcial') {
      // 43: el monto que escribió el cliente; la huella lo incluye (otro monto → otro id)
      const cents = parseAmountInput(amount, loanCur, lang) as number;
      const key = loanOperationKey({ kind: 'parcial', loanId: id, accountId: account.id, cents });
      op.run(key, (requestId) => withChange(() => api.payLoanPartial({ loanId: id, accountId: account.id, amountCents: cents, requestId }))).catch(() => {});
      return;
    }
    if (kind === 'abono') {
      if (!sim || sim.after.installmentCents === null) return;
      const cents = parseAmountInput(amount, loanCur, lang) as number;
      const expected = sim.after.installmentCents;
      const key = loanOperationKey({ kind: 'abono', loanId: id, accountId: account.id, cents, option, expectedCents: expected });
      op.run(key, (requestId) => withChange(() => api.prepayCapital({
        loanId: id, accountId: account.id, amountCents: cents, option, expectedInstallmentCents: expected, requestId,
      }))).catch(() => {});
      return;
    }
    const expected = expectedCents(loan);
    if (expected === null) return;
    if (kind === 'cuota') {
      // B-2 (28): el número de la cuota que se muestra como la siguiente
      const installment = loan.next?.number ?? null;
      if (installment === null) return;
      const key = loanOperationKey({ kind, loanId: id, accountId: account.id, expectedCents: expected, installment });
      op.run(key, (requestId) => withChange(() => api.payInstallment({
        loanId: id, accountId: account.id, expectedCents: expected, requestId, installment,
      }))).catch(() => {});
      return;
    }
    const key = loanOperationKey({ kind, loanId: id, accountId: account.id, expectedCents: expected });
    op.run(key, (requestId) => withChange(() => api.payLoanTotal({ loanId: id, accountId: account.id, expectedCents: expected, requestId }))).catch(() => {});
  };

  const titles: Record<Op, string> = {
    aceptar: t('loans.opAcceptTitle'), cuota: t('loans.opInstallmentTitle'), parcial: t('loans.opPartialTitle'),
    total: t('loans.opPayoffTitle'), abono: t('loans.opPrepayTitle'),
  };

  // ---------- Desgloses (todo del servidor) ----------
  const breakdown = (l: api.LoanDetail) => {
    if (kind === 'aceptar') {
      const o = l.offer;
      return (
        <>
        {o ? <OfferChangesNotice offer={o} /> : null}
        <Box title={t('loans.opAcceptSummary')}>
          <InfoRow label={t('loans.amount')} value={money(l.amountCents)} strong />
          <InfoRow label={t('loans.disburseTo')} value={maskNumber(l.accountNumber ?? '')} />
          <InfoRow label={t('loans.installment')} value={money(o?.installmentCents ?? null)} strong />
          <InfoRow label={t('loans.rateMonthly')} value={formatRate(o?.rate ?? null)} />
          <InfoRow label={t('loans.rateEa')} value={formatRate(o?.rateEa ?? null)} strong />
          <InfoRow label={t('loans.lateRateEa')} value={formatRate(o?.lateRateEa ?? null)}
            sub={t('loans.lateRateMonthly') + ': ' + formatRate(o?.lateRate ?? null)} />
          <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: l.months ?? '' })} />
          <InfoRow label={t('loans.totalToPay')} value={money(o?.totalToPayCents ?? null)} />
          {o?.firstDueDate ? <InfoRow label={t('loans.firstDue')} value={formatDay(o.firstDueDate, lang)} /> : null}
          {o ? <InfoRow label={t('loans.financialCharges')} value={money(o.financialChargesCents)} /> : null}
        </Box>
        </>
      );
    }
    if (kind === 'parcial') {
      // 43: lo que se debe hoy y el tope del pago parcial (del servidor)
      return (
        <>
          <Box title={t('loans.partialTitle')}>
            {l.next ? <InfoRow label={t('loans.nextInstallment', { number: l.next.number ?? '', of: l.next.of ?? '' })} value={money(l.next.payTodayCents)} /> : null}
            {l.mora && l.mora.lateInterestCents > 0 ? <InfoRow label={t('loans.moraLateInterest')} value={money(l.mora.lateInterestCents)} /> : null}
            <InfoRow label={t('loans.partialMaxToday')} value={money(l.partial?.maxAmountCents ?? null)} strong />
          </Box>
          {l.mora?.paymentState === 'en_mora' ? <MoraBox mora={l.mora} lateFee={l.lateFee} /> : null}
          <Notice kind="info" text={t('loans.partialOrderNote')} />
        </>
      );
    }
    if (kind === 'cuota' && l.next) {
      const n = l.next;
      return (
        <>
          {/* V2.20.0 (40): desglose mora / cuota en el orden en que se aplica el pago */}
          <Box title={t('loans.nextInstallment', { number: n.number ?? '', of: n.of ?? '' })}>
            <InfoRow label={t('loans.dueDate')} value={formatDay(n.dueDate, lang)} />
            <InfoRow label={t('loans.payBreakdownLate', { days: n.lateDays })} value={money(n.lateInterestCents)} />
            <InfoRow
              label={t('loans.payBreakdownInstallment')}
              value={money(n.amountCents)}
              sub={t('loans.instSplitShort', { interest: money(n.interestCents), principal: money(n.principalCents) })}
            />
            <InfoRow label={t('loans.payToday')} value={money(n.payTodayCents)} strong />
          </Box>
          {l.mora?.paymentState === 'en_mora' ? <MoraBox mora={l.mora} lateFee={l.lateFee} /> : null}
          <PaymentOrderNote />
        </>
      );
    }
    if (kind === 'total' && l.payoff) {
      const p = l.payoff;
      return (
        <>
          <Box title={t('loans.payoffBreakdown')}>
            <InfoRow label={t('loans.payoffDue', { count: p.dueInstallments })} value={money(p.dueAmountCents)} />
            <InfoRow label={t('loans.payoffLate')} value={money(p.lateInterestCents)} />
            <InfoRow label={t('loans.payoffPrincipal')} value={money(p.principalNotDueCents)} />
            <InfoRow label={t('loans.payoffSaved')} value={money(p.interestWaivedCents)} />
            <InfoRow label={t('loans.payoffTotal')} value={money(p.totalCents)} strong />
          </Box>
          <PaymentOrderNote />
        </>
      );
    }
    return null;
  };

  let body;
  if (loadState === 'loading' || status !== 'ready') body = <LoadingState />;
  else if (loadState === 'notFound' || !loan) {
    body = loadState === 'error'
      ? <ErrorState message={errorText(loadError, t)} onRetry={() => { setLoadState('loading'); load().catch(() => {}); }} />
      : <EmptyState title={t('errors.loanNotFound')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (loadState === 'error') {
    body = <ErrorState message={errorText(loadError, t)} onRetry={() => { load().catch(() => {}); }} />;
  } else if ((kind === 'aceptar' && loan.status !== 'aprobado')
    || (kind !== 'aceptar' && loan.status !== 'activo' && loan.status !== 'en_mora')) {
    body = <EmptyState title={t('loans.opNotAvailable')} body={loanStatusText(loan.status, t)} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (kind !== 'aceptar' && active.length === 0) {
    body = <EmptyState title={t('money.noActiveTitle')} body={t('money.noActiveBodyBlocked')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (op.step === 'confirm' && (kind === 'aceptar' || account)) {
    const expected = kind === 'abono' ? (sim ? parseAmountInput(amount, loanCur, lang) : null)
      : kind === 'parcial' ? parseAmountInput(amount, loanCur, lang)
        : kind === 'aceptar' ? loan.amountCents : expectedCents(loan);
    body = (
      <>
        {changedNote ? <Notice kind="warn" text={t(changedNote)} /> : null}
        {kind === 'aceptar' && !offerIsComplete(loan.offer) ? <Notice kind="error" text={t('loans.offerIncomplete')} /> : null}
        {breakdown(loan)}
        {kind === 'abono' && sim ? (
          <>
            <Box title={t('loans.prepaySimTitle')}>
              <InfoRow label={t('loans.prepayAmount')} value={money(sim.amountCents)} strong />
              <InfoRow label={t('loans.prepayReduces')} value={sim.reduces === 'cuota' ? t('loans.optionInstallment') : t('loans.optionTerm')} />
              <InfoRow label={t('loans.installment')} value={money(sim.after.installmentCents)} sub={t('loans.before', { value: money(sim.before.installmentCents) })} />
              <InfoRow label={t('loans.remainingInstallments')} value={String(sim.after.installments ?? '')} sub={t('loans.before', { value: String(sim.before.installments ?? '') })} />
              <InfoRow label={t('loans.remainingPrincipal')} value={money(sim.after.principalCents)} sub={t('loans.before', { value: money(sim.before.principalCents) })} />
              <InfoRow label={t('loans.interestSaved')} value={money(sim.interestSavedCents)} strong />
            </Box>
            <ScheduleTable title={t('loans.newSchedule')} rows={sim.schedule} currency={loanCur} />
          </>
        ) : null}
        {kind !== 'aceptar' && account ? (
          <Box>
            <InfoRow label={t('loans.payFrom')} value={accountName(account, t)} sub={maskNumber(account.number)} />
            <InfoRow label={t('loans.youPay')} value={money(expected)} strong />
          </Box>
        ) : null}
        {kind === 'aceptar' && loan.offer?.changedFromQuote === true ? (
          <Checkbox label={t('loans.offerChangedCheck')} checked={changeAccepted} onChange={setChangeAccepted} disabled={op.submitting} />
        ) : null}
        {kind === 'aceptar' ? (
          <Checkbox label={t('loans.acceptCheck')} checked={accepted} onChange={setAccepted} disabled={op.submitting} note={t('loans.acceptNote')} />
        ) : null}
        {kind === 'parcial' ? <PaymentOrderNote /> : null}
        <Notice kind="info" text={kind === 'aceptar' ? t('loans.opAcceptNote') : t('loans.opPayNote')} />
        {op.error && !(changedNote && isChangeError(op.error)) ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : kind === 'aceptar' ? t('loans.acceptOffer') : t('loans.confirmPay')}
            loadingLabel={t('loans.sending')}
            loading={op.submitting}
            disabled={kind === 'aceptar' && (!accepted || !offerIsComplete(loan.offer) || (loan.offer?.changedFromQuote === true && !changeAccepted))}
            onPress={confirm}
          />
          {op.networkError ? (
            <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
          ) : (
            <Button label={kind === 'aceptar' ? t('common.cancel') : t('money.edit')} variant="secondary" disabled={op.submitting}
              onPress={kind === 'aceptar' ? op.leave : op.back} />
          )}
        </View>
      </>
    );
  } else {
    body = (
      <>
        {kind === 'aceptar' ? null : (
          <SourcePicker
            label={t('loans.payFromLabel')}
            accounts={accounts}
            value={accountId}
            onChange={(v) => { setAccountId(v); setFormError(''); }}
            disabled={op.submitting}
          />
        )}
        {kind !== 'abono' ? breakdown(loan) : null}
        {kind === 'parcial' ? (
          <AmountInput
            value={amount}
            onChange={(v) => { setAmount(v); setFormError(''); }}
            error=""
            hint={t('loans.partialHint', { max: money(loan.partial?.maxAmountCents ?? null) })}
            editable={!op.submitting}
            currency={loanCur}
          />
        ) : null}
        {kind === 'abono' ? (
          <>
            {loan.status === 'en_mora' ? <Notice kind="warn" text={t('loans.prepayOverdueHint')} /> : null}
            <Notice kind="info" text={t('loans.prepayInfo', { principal: money(loan.principalBalanceCents) })} />
            <AmountInput value={amount} onChange={(v) => { setAmount(v); setFormError(''); setSim(null); }} error="" editable={!op.submitting} currency={loanCur} />
            <ChoiceGroup
              label={t('loans.prepayReducesLabel')}
              value={option}
              onChange={(v) => { if (!op.submitting) { setOption(v === 'plazo' ? 'plazo' : 'cuota'); setSim(null); } }}
              options={[
                { value: 'cuota', label: t('loans.optionInstallment'), description: t('loans.optionInstallmentDesc'), disabled: op.submitting },
                { value: 'plazo', label: t('loans.optionTerm'), description: t('loans.optionTermDesc'), disabled: op.submitting },
              ]}
            />
          </>
        ) : null}
        {formError ? <Notice kind="error" text={formError} /> : null}
        {simError ? <Notice kind="error" text={errorText(simError, t)} /> : null}
        {op.error ? <OperationError error={op.error} /> : null}
        <View style={styles.actions}>
          <Button
            label={kind === 'abono' ? t('loans.simulatePrepay') : t('money.continue')}
            loadingLabel={t('loans.working')}
            loading={op.submitting}
            onPress={() => { goConfirm().catch(() => {}); }}
          />
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
      </>
    );
  }

  return (
    <AppScreen title={titles[kind]} onBack={op.submitting ? undefined : op.back}>
      {body}
    </AppScreen>
  );
}

/** ¿Es una de las respuestas "cambió, recarga" (ya se muestra su aviso)? */
function isChangeError(err: unknown): boolean {
  return err instanceof AppError && Object.prototype.hasOwnProperty.call(CHANGED_NOTES, err.key);
}

function loanStatusText(status: string, t: (k: string, p?: Record<string, unknown>) => string): string {
  if (status === 'pagado') return t('loans.opPaid');
  if (status === 'aprobado' || status === 'en_estudio') return t('loans.opNotDisbursed');
  return t('loans.opClosed');
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
