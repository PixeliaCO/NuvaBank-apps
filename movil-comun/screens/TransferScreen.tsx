// =============================================================
// GlobitiFib · screens/TransferScreen.tsx  (ruta "/transferir", Pasos 7 y 18)
// Dos operaciones distintas, como en un banco real:
//  A. "Entre mis cuentas": cuenta de origen y cuenta destino propias
//     (activas). No se busca nada ni hay tope de cuentas nuevas. Desde la
//     V2.5.0 (25, A2) tampoco hay máximo por transferencia ni límite diario.
//  B. "A otra persona": un destinatario INSCRITO (my_beneficiaries) o un
//     número nuevo de 10 dígitos. Con el número nuevo se puede marcar
//     "Inscribir esta cuenta" (add_beneficiary, con alias opcional); si no,
//     se consulta con lookup_account. En los dos casos el servidor devuelve
//     el titular ENMASCARADO ("Laura G. D.") y si puede recibir, y el
//     cliente lo ve ANTES de pagar.
//     Migración 21: si settings.require_beneficiary (por defecto), el número
//     nuevo SIEMPRE se inscribe (la casilla desaparece; el alias sigue).
//     Tope (migración 18): a una cuenta no inscrita, o inscrita hace menos de
//     settings.new_beneficiary_hours, se envía máximo
//     settings.new_beneficiary_daily_limit al día. La pantalla solo lo
//     AVISA; quien lo aplica es transfer en el servidor.
// Después: confirmación con el resumen y transfer(p_from, p_to_number,
// p_amount, p_description, p_request_id) con llave de idempotencia (ver
// useMoneyOperation) y comprobante.
// V2.10.0 (30) · Cambio de moneda: si la cuenta destino es en OTRA moneda (una
// propia, un destinatario con su moneda de la 36 o un número nuevo después de
// buscarlo), al continuar se pide la cotización (simular_conversion) y la
// confirmación muestra lo que sale, la comisión, el total, la tasa y lo que
// recibe, cada uno en su moneda. Si la moneda destino se conoce antes, se puede
// escribir el monto que debe RECIBIR. Al confirmar se envían la tasa y lo que se
// recibe que se mostraron (convertir_moneda entre cuentas propias,
// transferir_con_cambio a otra persona); si cambiaron, el servidor lo rechaza
// sin mover dinero y se vuelve a cotizar.
// Ninguna regla de dinero vive aquí: saldo, límites, banco abierto y estado
// de las cuentas los decide el servidor.
// =============================================================

import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import SimulatorNote from '../components/SimulatorNote';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import OperationError from '../components/OperationError';
import {
  accountNumberError, amountError, descriptionError, formatMoney, formatRate, maskNumber, normalizeAccountNumber,
  normalizeDescription, operationKey, parseAmountInput,
} from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import { accountName } from '../lib/accounts/labels';
import * as api from '../lib/api';
import { isTrustedBeneficiary } from '../lib/api/moneyPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { spacing } from '../theme';
import NoActiveAccounts from '../components/NoActiveAccounts';
import {
  accountShort, activeAccounts, AmountInput, DescriptionInput, pickInitialSource, SourcePicker, Summary, SummaryRow,
} from './money/MoneyParts';
import { useMoneyOperation } from './money/useMoneyOperation';
import { ExternalTransferScreen, TransferTypePicker, type TransferType } from './money/ExternalTransfer';

type Mode = 'own' | 'other';
type FieldErrors = { from?: string; to?: string; amount?: string; description?: string; alias?: string };
/** Opción "otra cuenta" en la lista de destinatarios */
const NEW_TARGET = 'nuevo';
/** Máximo del alias (igual que el CHECK del servidor) */
const ALIAS_MAX = 40;

/** Destino ya verificado que se muestra en la confirmación. */
type Dest = {
  number: string;
  holder: string;
  own: boolean;
  /** true: destinatario inscrito y con la espera cumplida (sin tope de cuentas nuevas) */
  trusted: boolean;
  /** V2.9.0 (29): moneda de la cuenta destino (null = desconocida: servidor viejo) */
  currency: 'COP' | 'USD' | null;
  /** id de la cuenta propia destino (convertir_moneda la pide por id) */
  ownId?: string;
};
/** Qué monto escribe la persona en un envío con cambio de moneda */
type AmountMode = 'send' | 'receive';

/** A otra cuenta de GlobitiFib (y entre cuentas propias): el flujo de siempre. */
function InternalTransferScreen({ onChangeType }: { onChangeType: () => void }) {
  const { t, lang } = useI18n();
  const params = useLocalSearchParams<{ desde?: string }>();
  const bank = useBank();
  const { status, accounts, rules, profile } = bank;
  const op = useMoneyOperation();

  const [mode, setMode] = useState<Mode>('own');
  const [fromId, setFromId] = useState('');
  const [toOwnId, setToOwnId] = useState('');
  const [target, setTarget] = useState(NEW_TARGET);   // id de destinatario o NEW_TARGET
  const [toNumber, setToNumber] = useState('');
  const [saveIt, setSaveIt] = useState(false);
  const [alias, setAlias] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dest, setDest] = useState<Dest | null>(null);
  const [notice, setNotice] = useState('');
  // V2.10.0 (30): cotización del cambio de moneda (null = misma moneda) y reglas del cambio
  const [quote, setQuote] = useState<api.FxQuote | null>(null);
  const [fxRate, setFxRate] = useState<api.FxRate | null>(null);
  const [amountMode, setAmountMode] = useState<AmountMode>('send');
  useEffect(() => {
    api.getFxRate().then((r) => { if (op.mounted.current) setFxRate(r); }).catch(() => { /* solo informa */ });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Destinatarios inscritos
  const [beneficiaries, setBeneficiaries] = useState<api.Beneficiary[]>([]);
  const [benefState, setBenefState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [removing, setRemoving] = useState(false);

  const loadBeneficiaries = useCallback(async (selectId?: string) => {
    try {
      const list = await api.listBeneficiaries();
      if (!op.mounted.current) return;
      setBeneficiaries(list);
      setBenefState('ready');
      if (selectId) setTarget(selectId);
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!op.mounted.current) return;
      setBenefState('error');
    }
  }, [bank, op.mounted]);
  useEffect(() => { loadBeneficiaries().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Cuenta de origen inicial (cuando cargan las cuentas) y si la elegida deja de estar activa
  const active = activeAccounts(accounts);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!fromId || !activeAccounts(accounts).some((a) => a.id === fromId)) {
      setFromId(pickInitialSource(accounts, params.desde));
    }
  }, [status, accounts, fromId, params.desde]);

  const from = active.find((a) => a.id === fromId) ?? null;
  // V2.9.0 (29): el monto va en la moneda de la cuenta de origen, con sus
  // límites (y, para un menor de edad, los de menores de la 34)
  const cur = from?.currency ?? profile?.currency ?? 'COP';
  const lim = rules ? api.limitsFor(rules, cur, profile?.isMinor === true) : null;
  // Si cambia la moneda del origen, el monto escrito ya no aplica (no se convierte solo)
  const prevCur = useRef(cur);
  useEffect(() => {
    if (prevCur.current !== cur) { prevCur.current = cur; setAmount(''); }
  }, [cur]);
  const ownTargets = active.filter((a) => a.id !== fromId);
  // Destino propio elegido: si deja de estar en la lista (se bloqueó o es el origen), se borra
  useEffect(() => {
    if (toOwnId && !ownTargets.some((a) => a.id === toOwnId)) setToOwnId('');
  }, [toOwnId, ownTargets]);
  const chosenBenef = beneficiaries.find((b) => b.id === target) ?? null;
  // Moneda destino conocida ANTES de continuar: la cuenta propia elegida o el
  // destinatario inscrito (con la 36). Un número nuevo se sabe al buscarlo.
  const knownDestCur: 'COP' | 'USD' | null = mode === 'own'
    ? (ownTargets.find((a) => a.id === toOwnId)?.currency ?? null)
    : (target !== NEW_TARGET ? chosenBenef?.currency ?? null : null);
  const crossKnown = !!from && !!knownDestCur && knownDestCur !== from.currency;
  // El monto se escribe en la moneda de origen o, si eligió "lo que recibe", en la de destino
  const receiving = crossKnown && amountMode === 'receive';
  const amountCur: 'COP' | 'USD' = receiving && knownDestCur ? knownDestCur : cur;
  const prevAmountCur = useRef(amountCur);
  useEffect(() => {
    if (prevAmountCur.current !== amountCur) { prevAmountCur.current = amountCur; setAmount(''); }
  }, [amountCur]);
  // Sin cambio de moneda, la opción "lo que recibe" no aplica
  useEffect(() => { if (!crossKnown && amountMode !== 'send') setAmountMode('send'); }, [crossKnown, amountMode]);
  const fxUnavailable = crossKnown && fxRate !== null && !fxRate.available;
  useEffect(() => {
    if (target !== NEW_TARGET && benefState === 'ready' && !chosenBenef) setTarget(NEW_TARGET);
  }, [target, benefState, chosenBenef]);

  // Cuenta de origen que la persona vio al pasar a la confirmación. Si mientras
  // tanto se bloquea (Realtime) y el efecto de arriba elige otra, se vuelve al
  // formulario: nunca se envía desde una cuenta distinta a la confirmada.
  const confirmedFrom = useRef('');
  const sourceChanged = op.step === 'confirm' && (!from || from.id !== confirmedFrom.current);
  useEffect(() => {
    if (!sourceChanged || op.submitting) return;
    op.setStep('form');
    setErrors((e) => ({ ...e, from: t('money.sourceChanged') }));
  }, [sourceChanged, op.submitting, op.setStep, t]);
  const bankClosed = rules?.bankOpen === false;
  const editable = !op.submitting && !removing;
  // Migración 21: con destinatario obligatorio, el número nuevo siempre se inscribe
  const mustSave = rules?.requireBeneficiary === true;
  const willSave = mustSave || saveIt;

  /** Cualquier cambio en el formulario borra el destino verificado y los avisos. */
  const touched = (field?: keyof FieldErrors) => {
    setDest(null);
    setQuote(null);
    setNotice('');
    op.setError(null);
    if (field) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  // Aviso del tope a cuentas no inscritas (solo informa; lo aplica el servidor)
  const capText = lim?.newBeneficiaryDailyCents
    ? (rules?.newBeneficiaryHours
      ? t('money.capNotice', { hours: rules.newBeneficiaryHours, amount: formatMoney(lim.newBeneficiaryDailyCents, cur) })
      : t('money.capNoticeNoHours', { amount: formatMoney(lim.newBeneficiaryDailyCents, cur) }))
    : '';

  /** Revisa la forma de los datos comunes (origen, monto, descripción). */
  const commonErrors = (): FieldErrors => {
    const next: FieldErrors = {};
    if (!from) next.from = t('money.fromRequired');
    const amErr = amountError(amount, amountCur, lang);
    if (amErr) next.amount = t(amErr);
    const dErr = descriptionError(description);
    if (dErr) next.description = t(dErr, { max: 160 });
    return next;
  };

  /**
   * Pasa a la confirmación. Si la cuenta destino es en otra moneda, primero pide
   * la cotización (no mueve dinero); sus errores (mínimo, tasa, cambio apagado,
   * máximo de cambios del día) se muestran en el formulario.
   */
  const toConfirm = async (d: Dest) => {
    if (!from) return;
    if (d.currency && d.currency !== from.currency) {
      const isTarget = amountMode === 'receive' && knownDestCur === d.currency;
      const cents = parseAmountInput(amount, isTarget ? d.currency : from.currency, lang);
      if (cents === null) return;
      const q = await api.simulateFx({ fromId: from.id, toCurrency: d.currency, cents, isTarget });
      if (!op.mounted.current) return;
      setQuote(q);
    } else {
      setQuote(null);
    }
    setDest(d);
    confirmedFrom.current = from.id;
    op.setStep('confirm');
  };

  /** Continuar: revisa los datos y verifica el destino según el modo. */
  const goConfirm = () => op.guard(async () => {
    const next = commonErrors();
    op.setError(null);
    setNotice('');

    // A. Entre mis cuentas: sin búsquedas
    if (mode === 'own') {
      const toAcc = ownTargets.find((a) => a.id === toOwnId);
      if (!toAcc) next.to = t('money.toOwnRequired');
      setErrors(next);
      if (Object.keys(next).length > 0 || !toAcc) return;
      try {
        await toConfirm({ number: toAcc.number, holder: accountShort(toAcc, t), own: true, trusted: true, currency: toAcc.currency, ownId: toAcc.id });
      } catch (err) {
        if (await bank.handleError(err)) return;
        if (op.mounted.current) op.setError(err);
      }
      return;
    }

    // B. A otra persona: destinatario inscrito
    if (target !== NEW_TARGET) {
      if (!chosenBenef) next.to = t('money.beneficiaryRequired');
      else if (!chosenBenef.canReceive) next.to = t('errors.destCannotReceive');
      setErrors(next);
      if (Object.keys(next).length > 0 || !chosenBenef) return;
      try {
        // Servidor sin la 36: la moneda del destinatario se averigua con lookup_account
        const currency = chosenBenef.currency ?? (await api.lookupAccount(chosenBenef.number)).currency;
        if (!op.mounted.current) return;
        await toConfirm({
          number: chosenBenef.number,
          holder: chosenBenef.alias ? `${chosenBenef.alias} · ${chosenBenef.holder}` : chosenBenef.holder,
          own: false,
          trusted: isTrustedBeneficiary(chosenBenef),
          currency,
        });
      } catch (err) {
        if (await bank.handleError(err)) return;
        if (op.mounted.current) op.setError(err);
      }
      return;
    }

    // B. A otra persona: número nuevo (con o sin inscribirlo)
    const toErr = accountNumberError(toNumber);
    if (toErr) next.to = t(toErr);
    if (!next.to && from && normalizeAccountNumber(toNumber) === from.number) next.to = t('errors.sameAccount');
    const cleanAlias = alias.trim().replace(/\s+/g, ' ');
    if (willSave && [...cleanAlias].length > ALIAS_MAX) next.alias = t('errors.aliasTooLong');
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const number = normalizeAccountNumber(toNumber);
    // Una cuenta propia escrita a mano va por "Entre mis cuentas"
    const ownAcc = active.find((a) => a.number === number);
    if (ownAcc) {
      setMode('own');
      setToOwnId(ownAcc.id);
      setErrors({ to: undefined });
      return;
    }

    try {
      if (willSave) {
        const saved = await api.addBeneficiary(number, cleanAlias || null);
        if (!op.mounted.current) return;
        // Queda elegido en la lista; el próximo "Continuar" ya no lo busca otra vez
        await loadBeneficiaries(saved.id);
        if (!op.mounted.current) return;
        setSaveIt(false);
        setAlias('');
        setToNumber('');
        if (!saved.canReceive) { setErrors({ to: t('errors.destCannotReceive') }); return; }
        setNotice(t('money.saved'));
        await toConfirm({
          number: saved.number,
          holder: saved.alias ? `${saved.alias} · ${saved.holder}` : saved.holder,
          own: false,
          trusted: isTrustedBeneficiary(saved),
          currency: saved.currency,
        });
        return;
      }
      const found = await api.lookupAccount(number);
      if (!op.mounted.current) return;
      if (!found.canReceive) { setErrors({ to: t('errors.destCannotReceive') }); return; }
      // Si ya es un destinatario inscrito, se usa su estado (puede no tener tope)
      const known = beneficiaries.find((b) => b.number === found.number);
      await toConfirm({ number: found.number, holder: found.holder, own: found.own, trusted: found.own || isTrustedBeneficiary(known), currency: found.currency });
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!op.mounted.current) return;
      // "La cuenta no existe." y el formato van junto al campo; lo demás, arriba
      if (err instanceof AppError && ['errors.accountMissing', 'errors.accountNumberFormat', 'errors.beneficiaryOwn'].includes(err.key)) {
        setErrors({ to: errorText(err, t) });
      } else if (err instanceof AppError && err.key === 'errors.aliasTooLong') {
        setErrors({ alias: errorText(err, t) });
      } else {
        op.setError(err);
      }
    }
  });

  const confirm = () => {
    if (!from || !dest || from.id !== confirmedFrom.current) { op.setStep('form'); return; }
    const desc = normalizeDescription(description);
    if (quote) {
      // Cambio de moneda: la llave NO incluye la tasa (si el primer intento quedó en
      // duda y se hizo, el reintento con la misma llave devuelve sus comprobantes)
      const ownFx = dest.own && !!dest.ownId;
      const key = operationKey({
        kind: ownFx ? 'cambio_moneda' : 'transferencia_con_cambio', from: from.id, to: dest.number,
        cents: quote.amountFromCents, description: ownFx ? null : desc,
      });
      op.run(key, (requestId) => (ownFx
        ? api.convertCurrency({ fromId: from.id, toId: dest.ownId ?? '', quote, requestId })
        : api.transferWithFx({ fromId: from.id, toNumber: dest.number, quote, description: desc, requestId }))).catch(() => {});
      return;
    }
    const cents = parseAmountInput(amount, cur, lang);
    if (cents === null) { op.setStep('form'); return; }
    const key = operationKey({ kind: 'transferencia', from: from.id, to: dest.number, cents, description: desc });
    op.run(key, (requestId) => api.transfer({
      fromId: from.id, toNumber: dest.number, cents, description: desc, requestId,
    })).catch(() => {});
  };

  /** Eliminar el destinatario elegido (con confirmación). */
  const askRemove = () => {
    const b = chosenBenef;
    if (!b || removing) return;
    Alert.alert(t('money.removeTitle'), t('money.removeBody', { name: b.alias ?? b.holder, number: maskNumber(b.number) }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('money.removeConfirm'),
        style: 'destructive',
        onPress: () => {
          setRemoving(true);
          op.setError(null);
          api.removeBeneficiary(b.id)
            .then(() => loadBeneficiaries())
            .then(() => {
              if (!op.mounted.current) return;
              setTarget(NEW_TARGET);
              setNotice(t('money.removed'));
            })
            .catch(async (err) => {
              if (await bank.handleError(err)) return;
              if (op.mounted.current) op.setError(err);
            })
            .finally(() => { if (op.mounted.current) setRemoving(false); });
        },
      },
    ]);
  };

  // V2.5.0 (25, A2): entre cuentas propias no hay máximo por transferencia ni
  // límite diario (solo el saldo, que revisa el servidor); los límites se
  // muestran solo al enviar a otra persona
  const fxMin = fxRate ? (cur === 'USD' ? fxRate.minUsdCents : fxRate.minCopCents) : null;
  const limitsHint = mode === 'own'
    ? (crossKnown && fxMin ? t('money.fxOwnHint', { min: formatMoney(fxMin, cur) }) : t('money.ownNoLimits'))
    : lim?.maxTransferCents
    ? (lim.dailyTransferCents
      ? t('money.limitsHint', { perOp: formatMoney(lim.maxTransferCents, cur), daily: formatMoney(lim.dailyTransferCents, cur) })
      : t('money.limitHint', { perOp: formatMoney(lim.maxTransferCents, cur) }))
    : undefined;

  /** Opciones de la lista de destinatarios (titular enmascarado, número ••••1234). */
  const benefOptions = [
    ...beneficiaries.map((b) => {
      const recent = !isTrustedBeneficiary(b) && lim?.newBeneficiaryDailyCents
        ? t('money.beneficiaryRecent', { amount: formatMoney(lim.newBeneficiaryDailyCents, cur), date: formatDateTime(b.trustedAt, lang) })
        : '';
      const base = t('money.beneficiaryDesc', { holder: b.holder, number: maskNumber(b.number) });
      return {
        value: b.id,
        label: b.alias ?? b.holder,
        description: !b.canReceive ? `${base} · ${t('money.beneficiaryCannotReceive')}` : (recent ? `${base} · ${recent}` : base),
      };
    }),
    { value: NEW_TARGET, label: t('money.beneficiaryNew'), description: t('money.beneficiaryNewDesc') },
  ];

  let body;
  if (status === 'error' && accounts.length === 0) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready') {
    body = <LoadingState />;
  } else if (active.length === 0) {
    body = (
      <NoActiveAccounts
        title={t('money.noActiveTitle')}
        body={accounts.length ? t('money.noActiveBodyBlocked') : t('money.noActiveBody')}
        actionLabel={t('common.back')}
        onAction={op.leave}
      />
    );
  } else if (op.step === 'confirm' && from && dest && !sourceChanged && quote) {
    // V2.10.0 (30): confirmación de un envío con cambio de moneda
    const desc = normalizeDescription(description);
    const ownFx = dest.own && !!dest.ownId;
    const rateText = formatRate(quote.effectiveRate ?? quote.rate, lang);
    body = (
      <>
        {notice ? <Notice kind="success" text={notice} /> : null}
        <Summary
          title={ownFx ? t('money.confirmFxOwnTitle') : t('money.confirmFxTitle')}
          amount={formatMoney(quote.totalDebitCents, quote.fromCurrency)}
          amountLabel={t('money.fxTotalLabel')}
        >
          <SummaryRow label={t('money.from')} value={accountName(from, t)} sub={maskNumber(from.number)} />
          <SummaryRow
            label={t('money.to')}
            value={dest.own ? t('money.ownAccountHolder', { name: dest.holder }) : dest.holder}
            sub={maskNumber(dest.number)}
          />
          <SummaryRow label={t('money.fxAmountSent')} value={formatMoney(quote.amountFromCents, quote.fromCurrency)} sub={quote.fromCurrency} />
          <SummaryRow label={t('money.fxFee')} value={formatMoney(quote.feeCents, quote.fromCurrency)}
            sub={quote.feePct !== null ? t('money.fxFeePct', { pct: String(quote.feePct).replace('.', lang === 'en' ? '.' : ',') }) : undefined} />
          <SummaryRow label={t('money.fxTotal')} value={formatMoney(quote.totalDebitCents, quote.fromCurrency)} />
          <SummaryRow label={t('money.fxRate')} value={rateText} />
          <SummaryRow label={t('money.fxReceives')} value={formatMoney(quote.amountToCents, quote.toCurrency)} sub={quote.toCurrency}
            last={ownFx} />
          {!ownFx ? <SummaryRow label={t('money.descriptionShort')} value={desc ?? t('money.noDescription')} last /> : null}
        </Summary>
        {quote.isDemo ? <Notice kind="warn" text={t('money.fxDemoRate')} /> : null}
        {!dest.own && !dest.trusted && capText ? <Notice kind="info" text={capText} /> : null}
        <Notice kind="info" text={t('money.fxConfirmNote')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('money.confirmFx')}
            loadingLabel={t('money.transferring')}
            loading={op.submitting}
            onPress={confirm}
          />
          {op.networkError ? (
            <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
          ) : (
            <Button label={t('money.edit')} variant="secondary" disabled={op.submitting} onPress={op.back} />
          )}
        </View>
      </>
    );
  } else if (op.step === 'confirm' && from && dest && !sourceChanged) {
    const cents = parseAmountInput(amount, cur, lang);
    const desc = normalizeDescription(description);
    body = (
      <>
        {notice ? <Notice kind="success" text={notice} /> : null}
        <Summary title={t('money.confirmTransferTitle')} amount={formatMoney(cents, cur)}>
          <SummaryRow label={t('money.from')} value={accountName(from, t)} sub={maskNumber(from.number)} />
          <SummaryRow
            label={t('money.to')}
            value={dest.own ? t('money.ownAccountHolder', { name: dest.holder }) : dest.holder}
            sub={maskNumber(dest.number)}
          />
          <SummaryRow label={t('money.descriptionShort')} value={desc ?? t('money.noDescription')} last />
        </Summary>
        {!dest.own && !dest.trusted && capText ? <Notice kind="info" text={capText} /> : null}
        <Notice kind="info" text={t('money.confirmTransferNote')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('money.confirmTransfer')}
            loadingLabel={t('money.transferring')}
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
    body = (
      <>
        {bankClosed ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        {bank.error ? <Notice kind="warn" text={t('home.updateError')} /> : null}
        {notice ? <Notice kind="success" text={notice} /> : null}

        <ChoiceGroup
          label={t('money.modeLabel')}
          value={mode}
          onChange={(v) => { if (!editable) return; setMode(v === 'other' ? 'other' : 'own'); touched('to'); }}
          options={[
            { value: 'own', label: t('money.modeOwn'), description: t('money.modeOwnDesc'), disabled: !editable },
            { value: 'other', label: t('money.modeOther'), description: t('money.modeOtherDesc'), disabled: !editable },
          ]}
        />

        <SourcePicker
          label={t('money.fromLabel')}
          accounts={accounts}
          value={fromId}
          onChange={(id) => { setFromId(id); touched('from'); }}
          disabled={!editable}
          error={errors.from}
        />

        {mode === 'own' ? (
          ownTargets.length > 0 ? (
            <ChoiceGroup
              label={t('money.toOwnLabel')}
              value={toOwnId}
              onChange={(id) => { if (!editable) return; setToOwnId(id); touched('to'); }}
              error={errors.to}
              options={ownTargets.map((a) => ({
                value: a.id,
                label: accountShort(a, t),
                description: t('money.availableBalance', { amount: formatMoney(a.balanceCents, a.currency) }),
                disabled: !editable,
              }))}
            />
          ) : (
            <Notice kind="info" text={t('money.noOtherOwn')} />
          )
        ) : (
          <>
            {benefState === 'loading' ? <Notice kind="info" text={t('money.loadingBeneficiaries')} /> : null}
            {benefState === 'error' ? <Notice kind="warn" text={t('money.beneficiariesError')} /> : null}
            <ChoiceGroup
              label={t('money.beneficiaryLabel')}
              value={target}
              onChange={(id) => { if (!editable) return; setTarget(id); touched('to'); }}
              error={target !== NEW_TARGET ? errors.to : undefined}
              options={benefOptions.map((o) => ({ ...o, disabled: !editable }))}
            />
            {chosenBenef ? (
              <View style={styles.removeRow}>
                <Button
                  label={t('money.removeBeneficiary')}
                  loadingLabel={t('money.removing')}
                  loading={removing}
                  variant="link"
                  disabled={!editable && !removing}
                  onPress={askRemove}
                />
              </View>
            ) : null}
            {target === NEW_TARGET ? (
              <>
                <TextField
                  label={t('money.toLabel')}
                  hint={t('money.toHint')}
                  value={toNumber}
                  onChangeText={(v) => { setToNumber(v.replace(/[^\d\s-]/g, '').slice(0, 14)); touched('to'); }}
                  error={errors.to ?? ''}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  autoCorrect={false}
                  maxLength={14}
                  editable={editable}
                />
                {mustSave ? <Notice kind="info" text={t('money.mustSaveNote')} /> : (
                  <Checkbox
                    label={t('money.saveBeneficiary')}
                    checked={saveIt}
                    onChange={(v) => { setSaveIt(v); touched('alias'); }}
                    disabled={!editable}
                  />
                )}
                {willSave ? (
                  <TextField
                    label={t('money.beneficiaryAliasLabel')}
                    hint={t('money.beneficiaryAliasHint')}
                    value={alias}
                    onChangeText={(v) => { setAlias(v.slice(0, ALIAS_MAX + 20)); touched('alias'); }}
                    error={errors.alias ?? ''}
                    autoCorrect={false}
                    editable={editable}
                  />
                ) : null}
              </>
            ) : null}
            {capText && !(chosenBenef && isTrustedBeneficiary(chosenBenef)) ? <Notice kind="info" text={capText} /> : null}
          </>
        )}

        {/* V2.10.0 (30): la cuenta destino es en otra moneda */}
        {crossKnown && from && knownDestCur ? (
          <>
            {fxUnavailable ? (
              <Notice kind="warn" text={fxRate?.enabled === false ? t('errors.fxDisabled') : t('errors.fxNoRate')} />
            ) : (
              <Notice
                kind="info"
                text={t('money.fxNotice', {
                  currency: knownDestCur,
                  rate: formatRate(from.currency === 'COP' ? (fxRate?.sellRate ?? fxRate?.rate) : (fxRate?.buyRate ?? fxRate?.rate), lang)
                    || t('money.fxRateLater'),
                })}
              />
            )}
            <ChoiceGroup
              label={t('money.fxAmountModeLabel')}
              value={amountMode}
              onChange={(v) => { if (!editable) return; setAmountMode(v === 'receive' ? 'receive' : 'send'); touched('amount'); }}
              options={[
                { value: 'send', label: t('money.fxModeSend', { currency: from.currency }), disabled: !editable },
                { value: 'receive', label: t('money.fxModeReceive', { currency: knownDestCur }), disabled: !editable },
              ]}
            />
          </>
        ) : null}

        <AmountInput
          value={amount}
          onChange={(v) => { setAmount(v); touched('amount'); }}
          error={errors.amount ?? ''}
          hint={receiving ? t('money.fxReceiveHint', { currency: amountCur }) : limitsHint}
          editable={editable}
          currency={amountCur}
          label={receiving ? t('money.fxReceiveLabel', { currency: amountCur }) : undefined}
        />

        <DescriptionInput
          value={description}
          onChange={(v) => { setDescription(v); touched('description'); }}
          error={errors.description ?? ''}
          editable={editable}
        />

        {op.error ? <OperationError error={op.error} /> : null}

        <View style={styles.actions}>
          <Button
            label={t('money.continue')}
            loadingLabel={mode === 'other' && target === NEW_TARGET && willSave ? t('money.inscribing') : t('money.checkingAccount')}
            loading={op.submitting}
            disabled={bankClosed || removing || fxUnavailable || (mode === 'own' && ownTargets.length === 0)}
            onPress={() => { goConfirm().catch(() => {}); }}
          />
          <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
        </View>
      </>
    );
  }

  return (
    <AppScreen
      section={t('money.transferTitle')}
      title={op.step === 'confirm' ? t('money.confirmTitle') : t('transfers.whoInternal')}
      onBack={op.submitting ? undefined : op.step === 'form' ? onChangeType : op.back}
    >
      <SimulatorNote detail="transfer" />
      {body}
    </AppScreen>
  );
}

/**
 * V2.25.0 (45): "/transferir" empieza por el TIPO: por llave Bre-B, a otro banco o a
 * otra cuenta de GlobitiFib (esta última, la pantalla de siempre). Simulación: no hay
 * conexión real con Bre-B ni con otros bancos.
 */
export default function TransferScreen() {
  const [type, setType] = useState<TransferType | null>(null);
  if (type === 'interna') return <InternalTransferScreen onChangeType={() => setType(null)} />;
  if (type) return <ExternalTransferScreen type={type} onChangeType={() => setType(null)} />;
  return <TransferTypePicker onPick={setType} />;
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  removeRow: { marginTop: -spacing.sm, marginBottom: spacing.md, alignItems: 'flex-start' },
});
