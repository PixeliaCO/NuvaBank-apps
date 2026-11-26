// =============================================================
// Global Bank · screens/LoanDetailScreen.tsx  (ruta "/credito/[id]", Paso 8.5)
// Detalle de un crédito propio (detalle_prestamo): condiciones (tasa mensual
// y E.A., tasa de mora y E.A., cuota, plazo, destino, cuenta), tabla de
// cuotas con su estado y la mora de hoy, abonos hechos y cuánto falta.
// Según el estado:
//  - en_estudio: "Cancelar solicitud" (con confirmación);
//  - aprobado: la OFERTA completa (condiciones, tabla, costo total, vence el…)
//    con la casilla obligatoria "Acepto las condiciones…" y los botones
//    "Aceptar y recibir el dinero" (va a la confirmación, mueve dinero) o
//    "Rechazar oferta" (con confirmación);
//  - activo / en_mora: "Pagar cuota", "Pagar otro valor", "Pagar todo el
//    crédito" y "Abonar a capital" (cada uno con su confirmación en /operar-credito);
//  - pagado: "Paz y salvo".
// B-3 (28): pagar cuota / todo / abonar no dependen del banco abierto.
// V2.20.0 (40): con el crédito desembolsado, el bloque "mora" del servidor se
// muestra como aviso de alerta (cuotas vencidas, días, mora acumulada, tasa de
// mora, total de hoy y el orden mora → intereses → capital) o como "Al día".
// V2.21.0 – V2.23.0 (41, 43):
//  - ETAPA del proceso (process_stage) siempre arriba, en texto claro;
//  - ACLARACIÓN pendiente: el mensaje del banco y el formulario de respuesta
//    (responder_aclaracion, 10 a 500 caracteres); se ven también las anteriores;
//  - la cotización con la que se pidió (si la hubo);
//  - OFERTA DEFINITIVA con todos sus campos y, si cambió frente a lo cotizado,
//    aviso destacado con las diferencias y una casilla de aceptación EXPRESA;
//  - REESTRUCTURACIÓN propuesta por el banco: antes y después, aceptar o
//    rechazar con su versión (responder_reestructuracion, con p_request_id) y el
//    historial (mis_reestructuraciones);
//  - "¿Cómo se calculó?" (/liquidacion/[id]) y "Pagar otro valor" (pago parcial);
//  - sin soportes de ingresos (43: ya no se piden).
// El cliente NUNCA ve datos internos del banco (concepto del analista, notas,
// revisión de ingresos, historial interno): el servidor no se los da.
// El id de la URL solo sirve para PEDIR el crédito: el servidor responde solo
// si es del cliente ("Crédito no encontrado.").
// =============================================================

import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import Notice from '../components/Notice';
import ScheduleTable from '../components/ScheduleTable';
import StatusChip from '../components/StatusChip';
import TextField from '../components/TextField';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { formatMoney, maskNumber, requestIdFor } from '../lib/accounts/core.js';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { CLARIFICATION_MAX, CLARIFICATION_MIN, clarificationLength, formatRate } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { formatDay, loanStatusLabel, loanStatusTone, purposeLabel, restructuringStatusLabel } from '../lib/loans/labels';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import {
  Box, CapacityBox, InfoRow, lateFeeText, MoraBox, OfferBox, OfferChangesNotice, QuoteBox, RestructuringBox, StageBox, TilaBox,
} from './loans/LoanParts';

type State =
  | { status: 'loading' }
  | { status: 'ready'; loan: api.LoanDetail; restructurings: api.LoanRestructuring[] }
  | { status: 'notFound' }
  | { status: 'error'; error: unknown };

/** Respuestas de responder_reestructuracion que obligan a recargar la propuesta. */
const RESTR_RELOAD_KEYS = ['errors.restrChanged', 'errors.restrExpired', 'errors.restrNotCurrent', 'errors.restrBalanceChanged'];

export default function LoanDetailScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ id?: string; nueva?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';
  const [state, setState] = useState<State>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [accepted, setAccepted] = useState(false);
  // 43: aceptación EXPRESA de una oferta distinta de lo cotizado
  const [changeAccepted, setChangeAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  // 43: respuesta a la aclaración del banco
  const [answer, setAnswer] = useState('');
  const [answerError, setAnswerError] = useState('');
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const busyRef = useRef(false);
  // 41: un p_request_id por (propuesta, versión, respuesta); el mismo al reintentar
  const restrRequest = useRef<{ key: string; id: string } | null>(null);
  // 44: un p_request_id por respuesta a la aclaración (el mismo al reintentar la MISMA)
  const clarifyRequest = useRef<{ key: string; id: string } | null>(null);

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) { setState({ status: 'notFound' }); return; }
    const my = ++seq.current;
    if (mode === 'retry') setState({ status: 'loading' });
    if (mode === 'refresh') setRefreshing(true);
    try {
      const loan = await api.getLoanDetail(id);
      // 41: historial de propuestas de reestructuración (solo con el crédito desembolsado)
      const disbursed = loan.status === 'activo' || loan.status === 'en_mora' || loan.status === 'pagado';
      const restructurings = disbursed ? await api.listRestructurings(id).catch(() => loan.restructurings) : loan.restructurings;
      if (my === seq.current) setState({ status: 'ready', loan, restructurings });
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my !== seq.current) return;
      if (err instanceof AppError && err.key === 'errors.loanNotFound') setState({ status: 'notFound' });
      else setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err }));
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));

  const done = () => (router.canGoBack() ? router.back() : router.replace('/creditos'));

  /** Ejecuta una acción sin dinero con el candado de doble toque y recarga el crédito. */
  const runAction = (fn: () => Promise<unknown>, doneText: string, onError?: (err: unknown) => void) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    setNotice('');
    touchActivity();
    fn()
      .then(() => { setNotice(doneText); return load('focus'); })
      .catch(async (err) => {
        if (await bank.handleError(err)) return;
        setActionError(err);
        onError?.(err);
      })
      .finally(() => { busyRef.current = false; setBusy(false); });
  };

  /** Acción sin dinero (cancelar solicitud o rechazar oferta), con confirmación. */
  const confirmAction = (title: string, message: string, ok: string, fn: () => Promise<unknown>, doneText: string) => {
    if (busyRef.current) return;
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: ok, style: 'destructive', onPress: () => runAction(fn, doneText) },
    ]);
  };

  /** 43: envía la respuesta a la aclaración (10 a 500 caracteres; el servidor también lo revisa). */
  const sendAnswer = () => {
    const n = clarificationLength(answer);
    if (n < CLARIFICATION_MIN || n > CLARIFICATION_MAX) { setAnswerError(t('errors.clarificationLength')); return; }
    setAnswerError('');
    // 44: p_request_id por (crédito, respuesta): un doble toque o un reintento no la envía dos veces
    const key = JSON.stringify(['aclaracion', id, answer.trim().replace(/\s+/g, ' ')]);
    clarifyRequest.current = requestIdFor(clarifyRequest.current, key, api.newRequestId);
    const requestId = clarifyRequest.current.id;
    runAction(async () => {
      try {
        await api.answerClarification(id, answer, requestId);
      } catch (err) {
        if (err instanceof AppError && err.definitive) clarifyRequest.current = null;
        throw err;
      }
      clarifyRequest.current = null;
      setAnswer('');
    }, t('loans.clarificationSent'));
  };

  /** 41: acepta o rechaza la propuesta de reestructuración (no mueve dinero), con confirmación. */
  const answerRestructuring = (r: api.LoanRestructuring, accept: boolean) => {
    if (busyRef.current) return;
    Alert.alert(
      accept ? t('loans.restrAcceptTitle') : t('loans.restrRejectTitle'),
      accept ? t('loans.restrAcceptMessage', { months: r.after.months ?? r.months ?? '', installment: formatMoney(r.after.installmentCents ?? r.installmentCents, r.currency) })
        : t('loans.restrRejectMessage'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: accept ? t('loans.restrAccept') : t('loans.restrReject'),
          style: accept ? 'default' : 'destructive',
          onPress: () => {
            // Misma propuesta, versión y respuesta → mismo identificador al reintentar
            const key = `${r.id}|${r.version}|${accept ? 1 : 0}`;
            if (!restrRequest.current || restrRequest.current.key !== key) restrRequest.current = { key, id: api.newRequestId() };
            const requestId = restrRequest.current.id;
            runAction(async () => {
              await api.answerRestructuring({ id: r.id, accept, version: r.version, requestId });
              restrRequest.current = null;
            }, accept ? t('loans.restrAccepted') : t('loans.restrRejected'), (err) => {
              // Respuesta definitiva del servidor: la próxima es otra operación; si la
              // propuesta cambió o venció, se recarga para mostrar la vigente
              if (err instanceof AppError && err.definitive) restrRequest.current = null;
              if (err instanceof AppError && RESTR_RELOAD_KEYS.includes(err.key)) load('focus').catch(() => {});
            });
          },
        },
      ],
    );
  };

  const openOp = (op: 'aceptar' | 'cuota' | 'total' | 'abono' | 'parcial') => {
    touchActivity();
    router.push({ pathname: '/operar-credito', params: { id, op } });
  };

  let body;
  if (state.status === 'loading') body = <LoadingState label={t('loans.loadingDetail')} />;
  else if (state.status === 'notFound') body = <EmptyState title={t('errors.loanNotFound')} actionLabel={t('common.back')} onAction={done} />;
  else if (state.status === 'error') body = <ErrorState message={errorText(state.error, t)} onRetry={() => { load('retry').catch(() => {}); }} />;
  else {
    const l = state.loan;
    // V2.11.0 (31): todos los montos en la moneda del crédito
    const money = (c: number | null | undefined) => formatMoney(c, l.currency);
    const owes = l.status === 'activo' || l.status === 'en_mora';
    const offer = l.status === 'aprobado' ? l.offer : null;
    const offerChanged = offer?.changedFromQuote === true;
    const clarifying = l.status === 'en_estudio' && l.processStage === 'pendiente_aclaracion';
    const lastAsk = [...l.clarifications].reverse().find((c) => c.kind === 'solicitud') ?? null;
    const restrOffer = l.restructuringOffer ?? state.restructurings.find((r) => r.status === 'propuesta') ?? null;
    const pastRestr = state.restructurings.filter((r) => r.id !== restrOffer?.id);
    const disbursed = owes || l.status === 'pagado';
    body = (
      <>
        {params.nueva === '1' && l.status === 'en_estudio' ? <Notice kind="success" text={t('loans.requestSent', { code: l.code })} /> : null}
        {params.nueva === '2' ? <Notice kind="info" text={t('loans.requestDuplicate', { code: l.code })} /> : null}
        {notice ? <Notice kind="success" text={notice} /> : null}

        <View style={styles.head}>
          <View style={styles.headTexts}>
            <Text style={styles.amount} accessibilityRole="header">{money(l.amountCents)}</Text>
            <Text style={styles.meta}>{`${l.code} · ${purposeLabel(l.purpose, lang)}`}</Text>
          </View>
          <StatusChip label={l.refinancedByRefi ? t('loans.statusRefinanced') : loanStatusLabel(l.status, t)} tone={loanStatusTone(l.status)} />
        </View>

        {/* 43: etapa del proceso en texto claro */}
        <StageBox stage={l.processStage} />

        {l.status === 'rechazado' && l.rejectReason ? <Notice kind="error" title={t('loans.rejectedTitle')} text={l.rejectReason} /> : null}

        {/* 43: aclaración pendiente: mensaje del banco y respuesta del cliente */}
        {clarifying ? (
          <Box title={t('loans.clarificationTitle')}>
            {lastAsk ? (
              <View style={styles.bankMsg} accessible accessibilityLabel={`${t('loans.clarificationFromBank')}: ${lastAsk.message}`}>
                <Text style={styles.bankMsgLabel}>{t('loans.clarificationFromBank')}</Text>
                <Text style={styles.bankMsgText}>{lastAsk.message}</Text>
                {lastAsk.createdAt ? <Text style={styles.bankMsgDate}>{formatDateTime(lastAsk.createdAt, lang)}</Text> : null}
              </View>
            ) : null}
            <TextField
              label={t('loans.clarificationAnswer')}
              value={answer}
              onChangeText={(v) => { setAnswer(v); setAnswerError(''); }}
              hint={t('loans.clarificationHint', { count: clarificationLength(answer), max: CLARIFICATION_MAX })}
              error={answerError}
              multiline
              maxLength={CLARIFICATION_MAX * 2}
              editable={!busy}
            />
            <Button
              label={t('loans.clarificationSend')}
              loadingLabel={t('loans.sending')}
              loading={busy}
              onPress={sendAnswer}
            />
          </Box>
        ) : null}
        {l.clarifications.length && !clarifying ? (
          <Box title={t('loans.clarificationHistory')}>
            {l.clarifications.map((c, i) => (
              <InfoRow
                key={`${c.createdAt ?? ''}-${i}`}
                label={c.kind === 'solicitud' ? t('loans.clarificationFromBank') : t('loans.clarificationYours')}
                value={c.message}
                sub={formatDateTime(c.createdAt ?? '', lang)}
              />
            ))}
          </Box>
        ) : null}

        {/* V2.20.0 (40): mora de hoy calculada por el servidor (bloque mora) */}
        {owes && l.mora ? <MoraBox mora={l.mora} lateFee={l.lateFee} /> : null}
        {l.status === 'en_mora' && !l.mora ? <Notice kind="error" text={t('loans.overdueNote', { count: l.installmentsOverdue })} /> : null}

        {/* V2.12.0 (32): refinanciación COP → USD */}
        {l.refinancedByRefi && l.refinancedBy ? (
          <View>
            <Notice kind="success" text={t('loans.refinancedByNote', { code: l.refinancedBy.code })} />
            <Button
              label={t('loans.viewLoan', { code: l.refinancedBy.code })}
              variant="link"
              onPress={() => router.push({ pathname: '/credito/[id]', params: { id: l.refinancedBy?.id ?? '' } })}
            />
          </View>
        ) : null}
        {l.refinances ? (
          <View>
            <Notice kind="info" text={t('loans.refinancesNote', { code: l.refinances.code })} />
            <Button
              label={t('loans.viewLoan', { code: l.refinances.code })}
              variant="link"
              onPress={() => router.push({ pathname: '/credito/[id]', params: { id: l.refinances?.id ?? '' } })}
            />
          </View>
        ) : null}
        {owes && l.currency === 'COP' && bank.profile?.country === 'US' ? (
          <View>
            <Notice kind="info" title={t('loans.refiOfferTitle')} text={t('loans.refiOfferBody')} />
            <Button
              label={t('loans.refiAction')}
              variant="secondary"
              onPress={() => router.push({ pathname: '/solicitar-credito', params: { refinanciar: l.id } })}
            />
          </View>
        ) : null}

        {/* 41: propuesta de reestructuración del banco (antes y después) */}
        {restrOffer && owes ? (
          <>
            <Notice kind="info" title={t('loans.restrOfferTitle')} text={t('loans.restrOfferBody')} />
            <RestructuringBox r={restrOffer} />
            <View style={styles.actions}>
              <Button label={t('loans.restrAccept')} loading={busy} loadingLabel={t('loans.working')} onPress={() => answerRestructuring(restrOffer, true)} />
              <Button label={t('loans.restrReject')} variant="secondary" disabled={busy} onPress={() => answerRestructuring(restrOffer, false)} />
            </View>
          </>
        ) : null}

        {/* Lo de hoy: próxima cuota y pago total (activo / en mora) */}
        {owes && l.next ? (
          <Box title={t('loans.nextTitle')}>
            <InfoRow label={t('loans.nextInstallment', { number: l.next.number ?? '', of: l.next.of ?? '' })} value={money(l.next.amountCents)} />
            <InfoRow label={t('loans.dueDate')} value={formatDay(l.next.dueDate, lang)} />
            {l.next.paidPartialCents > 0 ? (
              <InfoRow label={t('loans.paidPartialSoFar')} value={money(l.next.paidPartialCents)} />
            ) : null}
            {l.next.lateInterestCents > 0 ? (
              <InfoRow label={t('loans.lateInterestToday', { days: l.next.lateDays })} value={money(l.next.lateInterestCents)} />
            ) : null}
            <InfoRow label={t('loans.payToday')} value={money(l.next.payTodayCents)} strong />
            {l.partial?.available ? <InfoRow label={t('loans.partialMaxToday')} value={money(l.partial.maxAmountCents)} /> : null}
            {l.payoff ? <InfoRow label={t('loans.payoffTotal')} value={money(l.payoff.totalCents)} /> : null}
            <InfoRow label={t('loans.principalBalance')} value={money(l.principalBalanceCents)} />
          </Box>
        ) : null}
        {owes ? (
          <View style={styles.actions}>
            <Button label={t('loans.payInstallment')} onPress={() => openOp('cuota')} disabled={!l.next} />
            {/* 43: pago parcial, solo si hoy se debe algo (lo dice el servidor) */}
            <Button
              label={t('loans.payOther')}
              variant="secondary"
              onPress={() => openOp('parcial')}
              disabled={!l.partial?.available}
              accessibilityHint={l.partial?.available ? undefined : t('loans.payOtherUnavailable')}
            />
            <Button label={t('loans.payAll')} variant="secondary" onPress={() => openOp('total')} disabled={!l.payoff} />
            <Button
              label={t('loans.prepay')}
              variant="secondary"
              onPress={() => openOp('abono')}
              accessibilityHint={l.status === 'en_mora' ? t('loans.prepayOverdueHint') : undefined}
            />
            {!l.partial?.available ? <Text style={styles.smallNote}>{t('loans.payOtherUnavailable')}</Text> : null}
          </View>
        ) : null}

        {/* Oferta vigente: condiciones completas y aceptación */}
        {offer ? (
          <>
            <Notice kind="info" title={t('loans.offerTitle')} text={t('loans.offerExpires', { date: formatDateTime(offer.expiresAt ?? '', lang) })} />
            <OfferChangesNotice offer={offer} />
            <OfferBox offer={offer} accountNumber={l.accountNumber} />
            {/* V2.11.0 (31): divulgación tipo TILA de una oferta en USD */}
            {l.currency === 'USD' ? <TilaBox tila={offer.tila} /> : null}
            <CapacityBox capacity={l.capacity} />
            <ScheduleTable title={t('loans.offerSchedule')} rows={offer.schedule} currency={l.currency} />
            {offerChanged ? (
              <Checkbox
                label={t('loans.offerChangedCheck')}
                checked={changeAccepted}
                onChange={setChangeAccepted}
                disabled={busy}
              />
            ) : null}
            <Checkbox
              label={t('loans.acceptCheck')}
              checked={accepted}
              onChange={setAccepted}
              disabled={busy}
              note={t('loans.acceptNote')}
            />
            <View style={styles.actions}>
              <Button label={t('loans.acceptOffer')} disabled={!accepted || (offerChanged && !changeAccepted) || busy} onPress={() => openOp('aceptar')} />
              <Button
                label={t('loans.rejectOffer')}
                loadingLabel={t('loans.working')}
                loading={busy}
                variant="secondary"
                onPress={() => confirmAction(t('loans.rejectOfferTitle'), t('loans.rejectOfferMessage'), t('loans.rejectOffer'),
                  () => api.rejectLoanOffer(id), t('loans.offerRejected'))}
              />
            </View>
          </>
        ) : null}

        {l.status === 'en_estudio' ? (
          <View style={styles.actions}>
            <Button
              label={t('loans.cancelRequest')}
              loadingLabel={t('loans.working')}
              loading={busy}
              variant="secondary"
              onPress={() => confirmAction(t('loans.cancelRequestTitle'), t('loans.cancelRequestMessage'), t('loans.cancelRequest'),
                () => api.cancelLoanRequest(id), t('loans.requestCancelled'))}
            />
          </View>
        ) : null}

        {l.status === 'pagado' ? (
          <View style={styles.actions}>
            <Notice kind="success" text={t('loans.paidNote', { date: formatDateTime(l.paidAt ?? '', lang) })} />
            <Button label={t('loans.pazYSalvo')} onPress={() => router.push({ pathname: '/paz-y-salvo/[id]', params: { id } })} />
          </View>
        ) : null}

        {actionError ? <Notice kind="error" text={errorText(actionError, t)} /> : null}

        {/* 41: ¿cómo se calculó? (liquidaciones del servidor) */}
        {disbursed ? (
          <Button
            label={t('loans.howCalculated')}
            variant="secondary"
            accessibilityHint={t('loans.howCalculatedHint')}
            onPress={() => { touchActivity(); router.push({ pathname: '/liquidacion/[id]', params: { id } }); }}
          />
        ) : null}

        {/* Condiciones del crédito (desde la oferta) */}
        {l.rate !== null && !offer ? (
          <Box title={t('loans.conditions')}>
            {l.currency === 'USD' ? (
              <>
                <InfoRow label={t('loans.apr')} value={formatRate(l.apr ?? l.rateEa)} sub={t('loans.aprSub')} />
                {l.lateFee ? <InfoRow label={t('loans.lateFee')} value={lateFeeText(l.lateFee, t)} /> : null}
              </>
            ) : (
              <>
                <InfoRow label={t('loans.rate')} value={t('loans.rateValue', { rate: formatRate(l.rate), ea: formatRate(l.rateEa) })} />
                <InfoRow label={t('loans.lateRate')} value={t('loans.rateValue', { rate: formatRate(l.lateRate), ea: formatRate(l.lateRateEa) })} />
              </>
            )}
            <InfoRow label={t('loans.installment')} value={money(l.installmentCents)} />
            <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: l.months ?? '' })} />
            <InfoRow label={t('loans.purpose')} value={purposeLabel(l.purpose, lang)} />
            <InfoRow label={t('loans.account')} value={maskNumber(l.accountNumber ?? '')} />
            {l.cost ? <InfoRow label={t('loans.totalToPay')} value={money(l.cost.totalToPayCents)} /> : null}
            {l.disbursedAt ? <InfoRow label={t('loans.disbursedAt')} value={formatDateTime(l.disbursedAt, lang)} /> : null}
            {l.contractHash ? <InfoRow label={t('loans.contractHash')} value={`${l.contractHash.slice(0, 16)}…`} sub={t('loans.contractHashSub')} /> : null}
          </Box>
        ) : null}
        {l.rate === null ? (
          <Box title={t('loans.request')}>
            <InfoRow label={t('loans.term')} value={t('loans.monthsValue', { months: l.months ?? '' })} />
            <InfoRow label={t('loans.purpose')} value={purposeLabel(l.purpose, lang)} />
            <InfoRow label={t('loans.account')} value={maskNumber(l.accountNumber ?? '')} />
            {l.requestedAt ? <InfoRow label={t('loans.requestedAt')} value={formatDateTime(l.requestedAt, lang)} /> : null}
          </Box>
        ) : null}
        {/* 41: la cotización con la que se pidió (mientras se estudia) */}
        {l.status === 'en_estudio' && l.quote ? <QuoteBox quote={l.quote} /> : null}
        {l.status === 'en_estudio' ? <CapacityBox capacity={l.capacity} /> : null}
        {l.disbursementReceipt ? (
          <Button
            label={t('loans.disbursementReceipt')}
            variant="link"
            onPress={() => router.push({ pathname: '/comprobante/[code]', params: { code: l.disbursementReceipt as string } })}
          />
        ) : null}

        {l.installments.length ? (
          <>
            {owes ? (
              <Box title={t('loans.remainingTitle')}>
                <InfoRow label={t('loans.remainingInstallments')} value={String(l.remaining.installments)} />
                <InfoRow label={t('loans.remainingPrincipal')} value={money(l.remaining.principalCents)} />
                <InfoRow label={t('loans.remainingScheduled')} value={money(l.remaining.scheduledCents)} />
              </Box>
            ) : null}
            <ScheduleTable title={t('loans.scheduleTitle')} rows={l.installments} currency={l.currency} />
          </>
        ) : null}

        {/* 43: pagos parciales hechos */}
        {l.partialPayments.length ? (
          <Box title={t('loans.partialPaymentsTitle')}>
            {l.partialPayments.map((p) => (
              <InfoRow
                key={p.receiptCode}
                label={formatDateTime(p.createdAt ?? '', lang)}
                value={money(p.amountCents)}
                sub={[t('loans.partialInstallments', { list: p.installments.join(', ') }), p.reversed ? t('loans.partialReversed') : '']
                  .filter(Boolean).join(' · ')}
              />
            ))}
          </Box>
        ) : null}

        {l.prepayments.length ? (
          <Box title={t('loans.prepaymentsTitle')}>
            {l.prepayments.map((p, i) => (
              <InfoRow
                key={`${p.receiptCode ?? i}`}
                label={formatDateTime(p.createdAt ?? '', lang)}
                value={money(p.amountCents)}
                sub={p.reduces === 'cuota'
                  ? t('loans.prepaymentReducedInstallment', { before: money(p.before.installmentCents), after: money(p.after.installmentCents) })
                  : t('loans.prepaymentReducedTerm', { before: p.before.installments ?? '', after: p.after.installments ?? '' })}
              />
            ))}
          </Box>
        ) : null}

        {/* 41: historial de reestructuraciones (mis_reestructuraciones) */}
        {pastRestr.length ? (
          <Box title={t('loans.restrHistory')}>
            {pastRestr.map((r) => (
              <InfoRow
                key={r.id}
                label={t('loans.restrVersion', { version: r.version })}
                value={restructuringStatusLabel(r.status, t)}
                sub={[
                  t('loans.restrHistoryTerms', { months: r.after.months ?? r.months ?? '', installment: formatMoney(r.after.installmentCents ?? r.installmentCents, r.currency) }),
                  formatDateTime(r.respondedAt ?? r.proposedAt ?? '', lang),
                ].filter(Boolean).join(' · ')}
              />
            ))}
          </Box>
        ) : null}
      </>
    );
  }

  return (
    <AppScreen
      title={t('loans.detailTitle')}
      onBack={busy ? undefined : done}
      refreshing={refreshing}
      onRefresh={() => { load('refresh').catch(() => {}); }}
    >
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginBottom: spacing.lg },
  headTexts: { flex: 1 },
  amount: { fontSize: 30, fontFamily: fonts.bold, color: colors.text },
  meta: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  actions: { gap: spacing.md, marginBottom: spacing.lg },
  smallNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18 },
  bankMsg: {
    backgroundColor: colors.primary50, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary,
    padding: spacing.md, marginBottom: spacing.md,
  },
  bankMsgLabel: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.primary700 },
  bankMsgText: { fontSize: font.body, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs, lineHeight: 22 },
  bankMsgDate: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
});
