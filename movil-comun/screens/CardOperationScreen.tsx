// =============================================================
// Global Bank · screens/CardOperationScreen.tsx
// (ruta "/operar-tarjeta?id=<tarjeta>&op=aceptar|compra|avance|pago", V2.22.0 · 42)
// Las operaciones de la tarjeta de crédito, cada una con su confirmación:
//  - aceptar: activa la tarjeta con la oferta que se muestra (versión, tasa y
//    cupo exactos; casilla obligatoria). Si el banco la cambió, el servidor
//    responde "Las condiciones de la oferta cambiaron…": se recarga y hay que
//    volver a marcar la casilla (nunca se reenvía sola);
//  - compra: compra SIMULADA en un comercio (nombre de 2 a 60 caracteres);
//  - avance: a una cuenta propia activa de la MISMA moneda de la tarjeta, por
//    el canal elegido (cajero Global Bank u otra red). V2.24.0 (44): antes de
//    confirmar se cotiza (cotizar_avance_tarjeta) y se muestran el cobro, los
//    retiros gratis que quedan y el total; confirmar envía ese cobro
//    (p_expected_fee): si cambió, no se mueve dinero, se avisa y se re-cotiza;
//  - pago: mínimo, total u otro valor desde una cuenta propia de la misma
//    moneda; mínimo y total con el valor que dio el servidor
//    (p_expected_amount): si cambió, se recarga y se muestra el valor nuevo.
// Reglas iguales a Transferir (useMoneyOperation): sin doble envío, Atrás
// bloqueado mientras se envía, p_request_id con executeWithPending (T2: en duda
// y cifrado ANTES de enviar; el mismo id al reintentar la MISMA operación) y al
// terminar el comprobante (con el bloque de la tarjeta).
// Ningún cálculo de dinero aquí: cupo, mínimo, total y lo aplicado los da el servidor.
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import TextField from '../components/TextField';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import OperationError from '../components/OperationError';
import { amountError, formatMoney, maskNumber, parseAmountInput } from '../lib/accounts/core.js';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { cardOfferIsComplete, cardOperationKey, MERCHANT_MAX, MERCHANT_MIN, merchantLength } from '../lib/api/cardPayload.js';
import { formatRate } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { cardRateText, cardTierLabel, channelLabel, feeItemText, placeText, tierRulesText, withdrawalsText } from '../lib/cards/labels';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay } from '../lib/loans/labels';
import { colors, font, fonts, spacing } from '../theme';
import { activeAccounts, AmountInput, pickInitialSource, SourcePicker } from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';
import { Box, InfoRow } from './loans/LoanParts';

type Op = 'aceptar' | 'compra' | 'avance' | 'pago';
type PayKind = 'minimo' | 'total' | 'otro';
// Respuestas que obligan a recargar y mostrar los valores nuevos (no movieron dinero)
const CHANGED_NOTES: Record<string, string> = {
  'errors.cardOfferChanged': 'cards.offerChangedNote',
  'errors.cardOfferChangedApr': 'cards.offerChangedNote',
  'errors.cardMinChanged': 'cards.amountChangedNote',
  'errors.cardTotalChanged': 'cards.amountChangedNote',
  // 44: el tipo o el costo de la oferta cambiaron; el cobro del avance cambió (se re-cotiza)
  'errors.cardOfferChangedTier': 'cards.offerChangedNote',
  'errors.cardOfferChangedShipping': 'cards.offerChangedNote',   // 49
  'errors.cardOfferChangedTierApr': 'cards.offerChangedNote',
  'errors.cardAdvanceFeeChanged': 'cards.advanceFeeChangedNote',
  'errors.cardAdvanceFeeUnconfirmed': 'cards.advanceFeeChangedNote',
};

export default function CardOperationScreen() {
  const { t, lang } = useI18n();
  const params = useLocalSearchParams<{ id?: string; op?: string }>();
  const router = useRouter();
  const id = typeof params.id === 'string' && /^[0-9a-f-]{36}$/i.test(params.id) ? params.id : '';
  const kind: Op = params.op === 'aceptar' || params.op === 'compra' || params.op === 'avance' ? params.op : 'pago';
  const bank = useBank();
  const { accounts, status } = bank;
  const op = useMoneyOperation();
  const mounted = op.mounted;

  const [card, setCard] = useState<api.CreditCard | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'notFound' | 'error'>('loading');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [payKind, setPayKind] = useState<PayKind>('minimo');
  const [accepted, setAccepted] = useState(false);
  const [formError, setFormError] = useState('');
  const [changedNote, setChangedNote] = useState('');
  // 44: canal del avance y la cotización de su cobro (del servidor)
  const [channel, setChannel] = useState<api.CardChannel>('cajero_global_bank');
  const [quote, setQuote] = useState<api.CardAdvanceQuote | null>(null);
  const cur: 'COP' | 'USD' = card?.currency ?? 'COP';
  const money = (c: number | null | undefined) => formatMoney(c, cur);

  const load = useCallback(async () => {
    if (!id) { setLoadState('notFound'); return null; }
    try {
      const c = await api.getCardDetail(id);
      if (!mounted.current) return null;
      setCard(c);
      setLoadState('ready');
      return c;
    } catch (err) {
      if (await bank.handleError(err)) return null;
      if (!mounted.current) return null;
      if (err instanceof AppError && err.key === 'errors.cardNotFound') setLoadState('notFound');
      else { setLoadError(err); setLoadState((s) => (s === 'ready' ? s : 'error')); }
      return null;
    }
  }, [id, bank, mounted]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { loadRef.current().catch(() => {}); }, [id]);

  // Cuentas de la MISMA moneda de la tarjeta (avance y pago); el servidor lo exige igual
  const sameCur = accounts.filter((a) => a.currency === cur);
  const active = activeAccounts(sameCur);
  useEffect(() => {
    if (status !== 'ready' || !card) return;
    if (!accountId || !active.some((a) => a.id === accountId)) setAccountId(pickInitialSource(sameCur, null));
  }, [status, accounts, accountId, card]); // eslint-disable-line react-hooks/exhaustive-deps
  const account = active.find((a) => a.id === accountId) ?? null;
  // 49: al aceptar, la cuenta de donde se paga el envío (solo si cuesta)
  const shippingCents = kind === 'aceptar' ? (card?.offer?.shippingFeeCents ?? 0) : 0;
  const needsAccount = kind === 'avance' || kind === 'pago' || (kind === 'aceptar' && shippingCents > 0);

  // Si la cuenta elegida deja de estar activa en la confirmación, se vuelve al formulario
  const confirmedAccount = useRef('');
  const sourceChanged = (kind === 'avance' || kind === 'pago') && op.step === 'confirm' && (!account || account.id !== confirmedAccount.current);
  useEffect(() => {
    if (!sourceChanged || op.submitting) return;
    op.setStep('form');
    setFormError(t('money.sourceChanged'));
  }, [sourceChanged, op.submitting, op.setStep, t]);

  /** Valor que se envía: mínimo y total los da el servidor; "otro", compra y avance los escribe el cliente. */
  const valueCents = (c: api.CreditCard | null): number | null => {
    if (!c) return null;
    if (kind === 'pago' && payKind === 'minimo') return c.minPaymentCents > 0 ? c.minPaymentCents : null;
    if (kind === 'pago' && payKind === 'total') return c.totalPaymentCents > 0 ? c.totalPaymentCents : null;
    return parseAmountInput(amount, cur, lang);
  };

  const goConfirm = async () => {
    setFormError('');
    setChangedNote('');
    if (needsAccount && !account) { setFormError(t('money.fromRequired')); return; }
    if (kind === 'compra') {
      const n = merchantLength(merchant);
      if (n < MERCHANT_MIN || n > MERCHANT_MAX) { setFormError(t('errors.cardMerchantLength')); return; }
    }
    if (kind !== 'aceptar' && !(kind === 'pago' && payKind !== 'otro')) {
      const err = amountError(amount, cur, lang);
      if (err) { setFormError(t(err)); return; }
    }
    // Valores frescos del servidor antes de la confirmación
    await op.guard(async () => {
      const c = await load();
      if (!c || !mounted.current) return;
      if (kind === 'pago' && payKind === 'minimo' && c.minPaymentCents <= 0) { setFormError(t('errors.cardNoMin')); return; }
      if (kind === 'avance') {
        // 44: cobro del avance HOY (sin mover dinero) para mostrarlo antes de confirmar
        const cents = parseAmountInput(amount, cur, lang);
        if (cents === null) return;
        try {
          const q = await api.quoteCardAdvance({ cardId: id, amountCents: cents, channel });
          if (!mounted.current) return;
          setQuote(q);
        } catch (err) {
          if (await bank.handleError(err)) return;
          if (mounted.current) setFormError(errorText(err, t));
          return;
        }
      }
      confirmedAccount.current = accountId;
      op.setStep('confirm');
    });
  };

  /** "Cambió…": recarga para mostrar los valores nuevos (sin reenviar). */
  const refreshAfterChange = async (note: string) => {
    if (kind === 'aceptar') setAccepted(false);
    await load();
    if (kind === 'avance') {
      // 44: el cobro cambió: se vuelve a cotizar y se muestra el nuevo (nunca se reenvía solo)
      const cents = parseAmountInput(amount, cur, lang);
      if (cents !== null) {
        const q = await api.quoteCardAdvance({ cardId: id, amountCents: cents, channel }).catch(() => null);
        if (mounted.current) setQuote(q);
      }
    }
    if (mounted.current) setChangedNote(note);
  };

  const confirm = () => {
    if (!card) return;
    const withChange = async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (err) {
        const note = err instanceof AppError && Object.prototype.hasOwnProperty.call(CHANGED_NOTES, err.key) ? CHANGED_NOTES[err.key] : undefined;
        if (note) refreshAfterChange(note).catch(() => {});
        throw err;
      }
    };
    if (kind === 'aceptar') {
      const offer = card.offer;
      if (!accepted || !offer || !cardOfferIsComplete(offer)) return;
      if (shippingCents > 0 && !account) { setFormError(t('cards.shippingAccountRequired')); return; }
      const shippingAccountId = shippingCents > 0 ? account?.id ?? null : null;
      const key = cardOperationKey({ kind, cardId: id, version: offer.version, rate: offer.rate, limitCents: offer.creditLimitCents,
        tier: offer.tier, issueFeeCents: offer.issueFeeCents, shippingFeeCents: offer.shippingFeeCents ?? 0, shippingAccountId });
      op.run(key, (requestId) => withChange(() => api.acceptCardOffer({ cardId: id, requestId, offer, shippingAccountId })), (c) => {
        // 49: con envío se abre su comprobante; si no, el del costo de la tarjeta; sin ninguno, vuelve al detalle
        const code = c.shippingReceipt ?? c.issueFeeReceipt;
        if (code) {
          router.replace({ pathname: '/comprobante/[code]', params: { code, nuevo: c.duplicate ? '2' : '1' } });
        } else op.leave();
      }).catch(() => {});
      return;
    }
    const cents = valueCents(card);
    if (cents === null) return;
    if (kind === 'compra') {
      const key = cardOperationKey({ kind, cardId: id, cents, merchant });
      op.run(key, (requestId) => api.cardPurchase({ cardId: id, amountCents: cents, merchant, requestId })).catch(() => {});
      return;
    }
    if (!account) return;
    if (kind === 'avance') {
      if (!quote || quote.amountCents !== cents || quote.channel !== channel) return;
      const feeCents = quote.feeCents;
      // El canal y el cobro mostrado entran en la huella: otro cobro → otra llave
      const key = cardOperationKey({ kind, cardId: id, accountId: account.id, cents, channel, feeCents });
      op.run(key, (requestId) => withChange(() => api.cardAdvance({
        cardId: id, toAccountId: account.id, amountCents: cents, requestId, channel, expectedFeeCents: feeCents,
      }))).catch(() => {});
      return;
    }
    const key = cardOperationKey({ kind, cardId: id, accountId: account.id, cents, payKind });
    op.run(key, (requestId) => withChange(() => api.payCard({ cardId: id, accountId: account.id, kind: payKind, amountCents: cents, requestId }))).catch(() => {});
  };

  const titles: Record<Op, string> = {
    aceptar: t('cards.opAcceptTitle'), compra: t('cards.opPurchaseTitle'), avance: t('cards.opAdvanceTitle'), pago: t('cards.opPayTitle'),
  };

  const header = (c: api.CreditCard) => (
    <Box>
      <InfoRow label={t('cards.card')} value={c.code} />
      {c.status === 'activa' || c.status === 'bloqueada' ? (
        <>
          <InfoRow label={t('cards.available')} value={money(c.availableCents)} />
          {kind === 'avance' && c.advanceAvailableCents !== null ? <InfoRow label={t('cards.advanceAvailableLabel')} value={money(c.advanceAvailableCents)} /> : null}
          {kind === 'pago' ? (
            <>
              <InfoRow label={t('cards.minPayment')} value={money(c.minPaymentCents)} />
              <InfoRow label={t('cards.totalPayment')} value={money(c.totalPaymentCents)} />
              {c.dueDate ? <InfoRow label={t('cards.dueDate')} value={formatDay(c.dueDate, lang)} /> : null}
            </>
          ) : null}
        </>
      ) : null}
    </Box>
  );

  let body;
  if (loadState === 'loading' || status !== 'ready') body = <LoadingState />;
  else if (loadState === 'error' && !card) body = <ErrorState message={errorText(loadError, t)} onRetry={() => { setLoadState('loading'); load().catch(() => {}); }} />;
  else if (loadState === 'notFound' || !card) body = <EmptyState title={t('errors.cardNotFound')} actionLabel={t('common.back')} onAction={op.leave} />;
  else if ((kind === 'aceptar' && card.status !== 'aprobada')
    || ((kind === 'compra' || kind === 'avance') && card.status !== 'activa')
    || (kind === 'pago' && card.status !== 'activa' && card.status !== 'bloqueada')) {
    body = <EmptyState title={t('cards.opNotAvailable')} body={t('cards.opNotAvailableBody')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (needsAccount && active.length === 0) {
    body = <EmptyState title={t('money.noActiveTitle')} body={t('loans.noAccountInCurrency', { currency: cur })} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (op.step === 'confirm') {
    const cents = valueCents(card);
    const offer = card.offer;
    body = (
      <>
        {changedNote ? <Notice kind="warn" text={t(changedNote)} /> : null}
        {kind === 'aceptar' && offer ? (
          <>
          <Box title={t('cards.offerConditions', { version: offer.version ?? '' })}>
            <InfoRow label={t('cards.creditLimit')} value={money(offer.creditLimitCents)} strong />
            <InfoRow label={t('cards.rate')} value={cardRateText({ currency: cur, rate: offer.rate, rateEa: offer.rateEa, apr: offer.apr }, t)} strong />
            <InfoRow label={t('cards.lateRate')} value={cardRateText({ currency: cur, rate: offer.lateRate, rateEa: offer.lateRateEa, apr: offer.lateApr }, t)} />
            <InfoRow label={t('cards.cutoffDay')} value={t('cards.cutoffDayValue', { day: offer.cutoffDay ?? '' })} />
            <InfoRow label={t('cards.dueDays')} value={t('cards.dueDaysValue', { days: offer.dueDays ?? '' })} />
            <InfoRow label={t('cards.minPaymentRule')}
              value={t('cards.minPaymentRuleValue', { pct: formatRate(offer.minPaymentPct), min: money(offer.minPaymentAmountCents) })} />
            {/* 44: tipo con sus reglas, costo de la tarjeta (se carga al aceptar) y entrega */}
            <InfoRow label={t('cards.tier')} value={cardTierLabel(offer.tier, t)} strong sub={tierRulesText(offer.tierRules, money, t)} />
            <InfoRow label={t('cards.issueFee')} value={offer.issueFeeCents ? money(offer.issueFeeCents) : t('cards.noFee')} strong
              sub={offer.issueFeeCents ? t('cards.issueFeeCharged') : undefined} />
            <InfoRow label={t('cards.monthlyFee')} value={offer.monthlyFeeCents ? money(offer.monthlyFeeCents) : t('cards.noFee')} />
            {offer.deliveryBy ? <InfoRow label={t('cards.deliveryBy')} value={formatDay(offer.deliveryBy, lang)} /> : null}
            {offer.deliveryAddress ? <InfoRow label={t('cards.deliveryAddress')} value={placeText(offer.deliveryAddress)} /> : null}
            {/* 49: valor del envío (independiente del cupo) y condiciones particulares */}
            <InfoRow label={t('cards.shippingLabel')} value={offer.shippingFeeCents ? money(offer.shippingFeeCents) : t('cards.noFee')} strong
              sub={offer.shippingFeeCents ? t('cards.shippingPaidFromAccount') : offer.shippingNote ?? undefined} />
            {offer.shippingNote && offer.shippingFeeCents ? <InfoRow label={t('cards.shippingNoteLabel')} value={offer.shippingNote} /> : null}
            {offer.conditions ? <InfoRow label={t('cards.conditionsLabel')} value={offer.conditions} /> : null}
          </Box>
          {shippingCents > 0 ? (
            <SourcePicker label={t('cards.shippingAccountLabel')} accounts={sameCur} value={accountId}
              onChange={(v) => { setAccountId(v); confirmedAccount.current = v; }} disabled={op.submitting} />
          ) : null}
          </>
        ) : (
          <>
            {header(card)}
            <Box title={t('cards.confirmTitleOp')}>
              {kind === 'compra' ? <InfoRow label={t('cards.merchant')} value={merchant.trim()} /> : null}
              {kind === 'pago' ? (
                <InfoRow label={t('cards.payKind')} value={payKind === 'minimo' ? t('cards.payMin') : payKind === 'total' ? t('cards.payTotal') : t('cards.payOther')} />
              ) : null}
              {needsAccount && account ? (
                <InfoRow label={kind === 'avance' ? t('cards.advanceTo') : t('loans.payFrom')} value={accountName(account, t)} sub={maskNumber(account.number)} />
              ) : null}
              <InfoRow label={t('cards.value')} value={money(cents)} strong />
              {kind === 'avance' && quote ? (
                <>
                  <InfoRow label={t('cards.channel')} value={channelLabel(quote.channel, t)} />
                  {quote.fees.length ? quote.fees.map((fi, i) => (
                    <InfoRow key={fi.kind + '-' + i} label={feeItemText({ kind: fi.kind, detail: { withdrawalNumber: quote.withdrawalNumber, cutoff: null } }, t)}
                      value={money(fi.amountCents)} />
                  )) : <InfoRow label={t('cards.advanceFee')} value={t('cards.noFee')} />}
                  <InfoRow label={t('cards.freeWithdrawalsLeft')}
                    value={quote.freeWithdrawals === null ? t('cards.unlimited') : t('cards.freeLeftValue', { left: quote.freeWithdrawalsLeft ?? 0, free: quote.freeWithdrawals })}
                    sub={quote.withdrawalNumber ? t('cards.withdrawalNumber', { n: quote.withdrawalNumber }) : undefined} />
                  <InfoRow label={t('cards.advanceTotal')} value={money(quote.totalCents)} strong sub={t('cards.advanceTotalNote')} />
                </>
              ) : null}
            </Box>
            {kind === 'pago' ? <Notice kind="info" text={t('cards.payOrderNote')} /> : null}
            {kind === 'avance' ? <Notice kind="info" text={t('cards.advanceNote')} /> : null}
            {kind === 'compra' ? <Notice kind="info" text={t('cards.purchaseNote')} /> : null}
          </>
        )}
        {kind === 'aceptar' && formError ? <Notice kind="error" text={formError} /> : null}
        {kind === 'aceptar' ? (
          <Checkbox label={t('cards.acceptCheck')} checked={accepted} onChange={setAccepted} disabled={op.submitting} note={t('cards.acceptNote')} />
        ) : null}
        {op.error && !(changedNote && op.error instanceof AppError && CHANGED_NOTES[op.error.key]) ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : kind === 'aceptar' ? t('cards.acceptOffer') : t('cards.confirmOp')}
            loadingLabel={t('loans.sending')}
            loading={op.submitting}
            disabled={kind === 'aceptar' ? (!accepted || !offer || !cardOfferIsComplete(offer)) : cents === null || (kind === 'avance' && !quote)}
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
        {kind !== 'aceptar' ? header(card) : null}
        {kind === 'compra' ? (
          <>
            <Text style={styles.note}>{t('cards.purchaseSimNote')}</Text>
            <TextField
              label={t('cards.merchant')}
              value={merchant}
              onChangeText={(v) => { setMerchant(v); setFormError(''); }}
              hint={t('cards.merchantHint', { min: MERCHANT_MIN, max: MERCHANT_MAX })}
              maxLength={MERCHANT_MAX * 2}
              editable={!op.submitting}
            />
          </>
        ) : null}
        {needsAccount ? (
          <SourcePicker
            label={kind === 'avance' ? t('cards.advanceToLabel') : t('loans.payFromLabel')}
            accounts={sameCur}
            value={accountId}
            onChange={(v) => { setAccountId(v); setFormError(''); }}
            disabled={op.submitting}
          />
        ) : null}
        {kind === 'avance' ? (
          <ChoiceGroup
            label={t('cards.channelLabel')}
            value={channel}
            onChange={(v) => { if (!op.submitting) { setChannel(v === 'otra_red' ? 'otra_red' : 'cajero_global_bank'); setQuote(null); setFormError(''); } }}
            options={[
              { value: 'cajero_global_bank', label: t('cards.channelGb'), description: t('cards.channelGbDesc'), disabled: op.submitting },
              {
                value: 'otra_red', label: t('cards.channelOther'),
                description: card.tierRules && card.tierRules.otherNetworkFeeCents > 0
                  ? t('cards.channelOtherDesc', { fee: money(card.tierRules.otherNetworkFeeCents) }) : t('cards.channelOtherFree'),
                disabled: op.submitting,
              },
            ]}
          />
        ) : null}
        {kind === 'avance' && card.withdrawals ? (
          <Text style={styles.note}>{t('cards.withdrawalsMonth', { month: card.withdrawals.month ?? '' }) + ': ' + withdrawalsText(card.withdrawals, t)}</Text>
        ) : null}
        {kind === 'pago' ? (
          <ChoiceGroup
            label={t('cards.payKindLabel')}
            value={payKind}
            onChange={(v) => { if (!op.submitting) { setPayKind(v === 'total' ? 'total' : v === 'otro' ? 'otro' : 'minimo'); setFormError(''); } }}
            options={[
              { value: 'minimo', label: t('cards.payMin'), description: money(card.minPaymentCents), disabled: op.submitting || card.minPaymentCents <= 0 },
              { value: 'total', label: t('cards.payTotal'), description: money(card.totalPaymentCents), disabled: op.submitting },
              { value: 'otro', label: t('cards.payOther'), description: t('cards.payOtherDesc'), disabled: op.submitting },
            ]}
          />
        ) : null}
        {kind === 'compra' || kind === 'avance' || (kind === 'pago' && payKind === 'otro') ? (
          <AmountInput value={amount} onChange={(v) => { setAmount(v); setQuote(null); setFormError(''); }} error="" editable={!op.submitting} currency={cur} />
        ) : null}
        {formError ? <Notice kind="error" text={formError} /> : null}
        {op.error ? <OperationError error={op.error} /> : null}
        <View style={styles.actions}>
          <Button label={t('money.continue')} loadingLabel={t('loans.working')} loading={op.submitting} onPress={() => { goConfirm().catch(() => {}); }} />
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
      </>
    );
  }

  // Aceptar entra directo a la confirmación (la oferta ya se revisó en el detalle)
  useEffect(() => {
    if (kind === 'aceptar' && loadState === 'ready' && op.step === 'form') op.setStep('confirm');
  }, [kind, loadState, op.step, op.setStep]);

  return (
    <AppScreen title={titles[kind]} onBack={op.submitting ? undefined : kind === 'aceptar' ? op.leave : op.back}>
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, lineHeight: 20, marginBottom: spacing.md },
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
