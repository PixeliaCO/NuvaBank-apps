// =============================================================
// GlobitiFib · screens/money/ExternalTransfer.tsx  (V2.28.0 · 48)
// "/transferir" empieza por el TIPO (TransferTypePicker, tarjetas con emoji):
//  - Bre-B: UNA sola casilla para la llave; la app detecta si es celular, correo,
//    documento o alfanumérica (@usuario) con detectBrebKeyType (shared) y la muestra;
//    luego ¿Cuánto?, Mensaje y ¿De dónde saldrá la plata?;
//  - Envía a bancos: nombre de quien recibe, tipo y número de documento, banco,
//    tipo de cuenta (no en billeteras), número de cuenta y ¿Cuánto?;
//  - en los dos: "Recordar en favoritos" y la lista de favoritos para llenar el formulario;
//  - A otra cuenta de GlobitiFib: la pantalla de siempre (TransferScreen).
// 48: bancos de Colombia (COP), de EE. UU. (USD, con routing number y sin documento) e
// internacionales (COP o USD). Desde cualquier cuenta: si su moneda y la que recibe el destino
// son distintas, al continuar se cotiza (simular_conversion) con la tasa vigente y se confirma con
// esa tasa y lo que recibe (el servidor rechaza si cambiaron, sin mover dinero).
// SIMULACIÓN: el dinero sale de la cuenta del cliente a "Salidas externas"; no hay conexión
// real con Bre-B ni con otros bancos. Las reglas son las de
// shared/validation.js (mismos mensajes del servidor); el servidor decide límites, saldo,
// canal, banco abierto y el tope de 30 favoritos. Confirmación con todo completo (para
// revisarlo) y transferir(...) con p_request_id (useMoneyOperation: sin doble envío, en duda
// y reintento con la misma llave) → comprobante (enmascarado por el servidor).
// =============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import AppScreen from '../../components/AppScreen';
import SimulatorNote from '../../components/SimulatorNote';
import Button from '../../components/Button';
import Notice from '../../components/Notice';
import SelectField from '../../components/SelectField';
import TextField from '../../components/TextField';
import { EmptyState, ErrorState, LoadingState } from '../../components/StateViews';
import {
  DEST_DOC_TYPES, detectBrebKeyType, normBrebKey, normDestAccount, normDestDoc, normRoutingNumber, validateBrebKey, validateDestAccount,
  validateDestAccountType, validateDestBank, validateDestDoc, validateDestHolder, validateRoutingNumber, validateUsAccount,
} from '../../../shared/validation.js';
import { amountError, descriptionError, formatMoney, formatRate, maskNumber, parseAmountInput } from '../../lib/accounts/core.js';
import * as api from '../../lib/api';
import { transferirKey } from '../../lib/api/moneyPayload.js';
import { useBank } from '../../lib/bank/BankProvider';
import { errorText, translateMessage } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { keyTypeLabel } from '../../lib/receipts/receiptLayout';
import { colors, font, fonts, radius, spacing, shadow } from '../../theme';
import NoActiveAccounts from '../../components/NoActiveAccounts';
import { GoldFill } from '../../components/Gold';
import Icon from '../../components/Icon';
import OperationError from '../../components/OperationError';
import { accountShort, activeAccounts, AmountInput, pickInitialSource, SourcePicker, Summary, SummaryRow } from './MoneyParts';
import { useMoneyOperation } from './useMoneyOperation';

export type TransferType = api.TransferType;
type Channels = { breb: boolean; otrosBancos: boolean } | null;
type DocOpt = { code: string; es: string; en: string };
const FAVORITES_MAX = 30;   // el mismo tope del servidor (47)

/** Emoji de cada tipo de llave. */
/** Bandera del país del banco (48). */
type Cur = 'COP' | 'USD';

/** Paso 0: el tipo de transferencia, en tarjetas (con aviso si el banco apagó un canal). */
export function TransferTypePicker({ onPick }: { onPick: (t: TransferType) => void }) {
  const { t } = useI18n();
  const op = useMoneyOperation();
  const [channels, setChannels] = useState<Channels>(null);
  useEffect(() => {
    let alive = true;
    api.getTransferChannels().then((c) => { if (alive) setChannels(c); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const off = (code: 'breb' | 'otrosBancos') => channels !== null && !channels[code];
  const cards: { type: TransferType; title: string; desc: string; disabled: boolean }[] = [
    { type: 'llave', title: t('transfers.typeKey'), desc: off('breb') ? t('errors.brebDisabled') : t('transfers.typeKeyDesc'), disabled: off('breb') },
    { type: 'otro_banco', title: t('transfers.typeBank'), desc: off('otrosBancos') ? t('errors.otherBanksDisabled') : t('transfers.typeBankDesc'), disabled: off('otrosBancos') },
    { type: 'interna', title: t('transfers.typeInternal'), desc: t('transfers.typeInternalDesc'), disabled: false },
  ];
  // Disponible de la cuenta principal (solo para mostrar en el encabezado)
  const { accounts } = useBank();
  const main = accounts.find((a) => a.isPrimary && a.status === 'activa') ?? accounts.find((a) => a.status === 'activa');
  return (
    <AppScreen
      section={t('money.transferTitle')}
      title={t('transfers.pickIntro')}
      onBack={op.leave}
      heroExtra={main ? (
        <Text style={styles.heroAvail}>
          {t('transfers.available')}{' '}
          <Text style={styles.heroAvailStrong}>{formatMoney(main.balanceCents, main.currency)}</Text>
          {` · ${t('transfers.acctWord')} ••••${main.number.slice(-4)}`}
        </Text>
      ) : undefined}
    >
      {cards.map((c) => {
        const gold = c.type === 'llave' && !c.disabled;
        return (
          <Pressable
            key={c.type}
            onPress={() => { if (!c.disabled) onPick(c.type); }}
            disabled={c.disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled: c.disabled }}
            accessibilityLabel={`${c.title}. ${c.desc}`}
            style={({ pressed }) => [styles.typeCard, gold && styles.typeCardGold, pressed && styles.pressed, c.disabled && styles.disabled]}
          >
            {gold ? <GoldFill /> : null}
            <View style={[styles.typeIcon, c.type === 'otro_banco' ? styles.typeIconGreen : styles.typeIconNavy]}>
              {c.type === 'interna'
                ? <Text style={styles.typeIconN}>N</Text>
                : <Icon name={c.type === 'llave' ? 'bolt' : 'bank'} color={c.type === 'llave' ? colors.goldLight : colors.inText} size={28} />}
            </View>
            <View style={styles.flex}>
              <View style={styles.typeTitleRow}>
                <Text style={styles.typeCardTitle}>{c.title}</Text>
                {c.type === 'llave' && !c.disabled ? <Text style={styles.instant}>{t('transfers.instant')}</Text> : null}
              </View>
              <Text style={[styles.typeCardDesc, gold && styles.typeCardDescGold]}>{c.desc}</Text>
            </View>
            <Icon name="chevron" color={colors.text} size={22} />
          </Pressable>
        );
      })}
      <View style={styles.actions}>
        <Button label={t('money.exit')} variant="link" onPress={op.leave} />
      </View>
    </AppScreen>
  );
}

type Errors = {
  from?: string; key?: string; bank?: string; account?: string; accountType?: string; docType?: string; doc?: string;
  holder?: string; amount?: string; description?: string; destCurrency?: string; routing?: string;   // 48
};

/** Por llave Bre-B o a otro banco: formulario → confirmación → transferir → comprobante. */
export function ExternalTransferScreen({ type, onChangeType }: { type: 'llave' | 'otro_banco'; onChangeType: () => void }) {
  const { t, lang } = useI18n();
  const bank = useBank();
  const { status, accounts, rules } = bank;
  const op = useMoneyOperation();
  // 48: desde cualquier cuenta (COP o USD); si la moneda no es la que recibe el destino, se convierte
  const copAccounts = useMemo(() => accounts, [accounts]);
  const active = activeAccounts(copAccounts);
  const [fromId, setFromId] = useState('');
  const [key, setKey] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [accountType, setAccountType] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [holder, setHolder] = useState('');
  const [docType, setDocType] = useState('');
  const [doc, setDoc] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [saveFavorite, setSaveFavorite] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [banks, setBanks] = useState<api.DestinationBank[] | null>(null);
  const [banksError, setBanksError] = useState<unknown>(null);
  const [favorites, setFavorites] = useState<api.TransferFavorite[] | null>(null);
  const [favOpen, setFavOpen] = useState(false);
  // 48: moneda en que recibe (bancos internacionales), routing (EE. UU.) y cotización del cambio
  const [destChoice, setDestChoice] = useState<Cur | ''>('');
  const [routing, setRouting] = useState('');
  const [quote, setQuote] = useState<api.FxQuote | null>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const editable = !op.submitting;
  const from = active.find((a) => a.id === fromId) ?? null;
  const chosenBank = banks?.find((b) => b.code === bankCode) ?? null;
  const wallet = chosenBank?.kind === 'billetera' ? chosenBank.name : '';
  const fromCur: Cur = from?.currency === 'USD' ? 'USD' : 'COP';
  const bankCurs: Cur[] = chosenBank?.currencies ?? ['COP'];
  // Moneda que recibe: Bre-B COP; banco de un solo país, la suya; internacional, la elegida
  const dest: Cur | '' = type === 'llave' ? 'COP' : bankCurs.length === 1 ? bankCurs[0] : destChoice;
  const usSide = type === 'otro_banco' && dest === 'USD';
  const needsFx = !!dest && dest !== fromCur;
  const keyType = detectBrebKeyType(key) as api.BrebKeyType | '';
  const myFavorites = (favorites ?? []).filter((f) => f.type === type);
  const favFull = (favorites?.length ?? 0) >= FAVORITES_MAX;

  useEffect(() => {
    if (status === 'ready' && (!fromId || !active.some((a) => a.id === fromId))) setFromId(pickInitialSource(copAccounts, null));
  }, [status, accounts]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadBanks = useCallback(async () => {
    setBanksError(null);
    try {
      const list = await api.listDestinationBanks();
      if (op.mounted.current) setBanks(list);
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setBanksError(err);
    }
  }, [bank, op.mounted]);
  // Favoritos: si fallan (o el servidor no tiene la 47) la pantalla sigue sin ellos
  const loadFavorites = useCallback(async () => {
    try {
      const list = await api.listTransferFavorites();
      if (op.mounted.current) setFavorites(list);
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setFavorites(null);
    }
  }, [bank, op.mounted]);
  const loadRef = useRef({ loadBanks, loadFavorites });
  loadRef.current = { loadBanks, loadFavorites };
  useEffect(() => {
    if (type === 'otro_banco') loadRef.current.loadBanks().catch(() => {});
    loadRef.current.loadFavorites().catch(() => {});
  }, [type]);

  const tr = (m: string) => (m ? translateMessage(m, t) : undefined);
  const clear = (k: keyof Errors) => setErrors((e) => ({ ...e, [k]: undefined }));

  const validate = (): Errors => {
    const e: Errors = {};
    if (!from) e.from = t('money.fromRequired');
    if (type === 'llave') {
      e.key = keyType ? tr(validateBrebKey(keyType, key)) : t('transfers.keyRequired');
    } else {
      e.holder = tr(validateDestHolder(holder, true));
      e.bank = tr(validateDestBank(bankCode, (banks ?? []).map((b) => b.code)));
      if (!e.bank && !dest) e.destCurrency = tr('Elige la moneda en que recibe: COP o USD.');
      if (!e.bank && dest) {
        e.accountType = tr(validateDestAccountType(accountType, !!wallet));
        if (usSide) {
          // 48: EE. UU.: routing y cuenta de 4 a 17 dígitos, sin documento
          e.routing = tr(validateRoutingNumber(routing));
          e.account = tr(validateUsAccount(accountNumber));
        } else {
          e.docType = docType ? undefined : tr('Elige el tipo de documento de quien recibe.');
          if (!e.docType) e.doc = tr(validateDestDoc(docType, doc));
          e.account = tr(validateDestAccount(accountNumber, wallet));
        }
      }
    }
    const am = amountError(amount, fromCur, lang);
    if (am) e.amount = t(am);
    const d = descriptionError(description);
    if (d) e.description = t(d, { max: 160 });
    return e;
  };

  const goConfirm = () => {
    const e = validate();
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setQuote(null);
    setQuoteError(null);
    if (!needsFx || !dest) { op.setStep('confirm'); return; }
    // 48: con cambio de moneda, cotiza con la tasa vigente antes de confirmar
    op.guard(async () => {
      try {
        const q = await api.simulateFx({ fromId, toCurrency: dest, cents: parseAmountInput(amount, fromCur, lang) as number });
        if (!op.mounted.current) return;
        setQuote(q);
        op.setStep('confirm');
      } catch (err) {
        if (await bank.handleError(err)) return;
        if (op.mounted.current) setQuoteError(err);
      }
    }).catch(() => {});
  };

  const data = () => ({
    fromId, type, cents: parseAmountInput(amount, fromCur, lang) as number,
    keyType: type === 'llave' ? keyType : undefined, key: type === 'llave' ? key : undefined,
    bank: type === 'otro_banco' ? bankCode : undefined, accountNumber: type === 'otro_banco' ? accountNumber : undefined,
    accountType: type === 'otro_banco' && !wallet ? accountType : undefined,
    holderDocType: type === 'otro_banco' && !usSide ? docType : undefined, holderDoc: type === 'otro_banco' && !usSide ? doc : undefined,
    holder: type === 'otro_banco' ? holder : '', description: description.trim() || null,
    destCurrency: dest || undefined, routing: usSide ? routing : undefined, quote: needsFx ? quote : null,   // 48
  });

  const submit = () => {
    const d = data();
    if (!from || d.cents === null || (needsFx && !quote)) return;
    // Huella con TODOS los datos de la operación: otro dato → otra llave (favoritos no cambia la operación)
    const fav = saveFavorite && !favFull;
    op.run(transferirKey(d), (requestId) => api.transferByType({ ...d, requestId, saveFavorite: fav })).catch(() => {});
  };

  /** Llena el formulario con un favorito. */
  const applyFavorite = (f: api.TransferFavorite) => {
    setFavOpen(false);
    if (f.type === 'llave') { setKey(f.key ?? ''); clear('key'); return; }
    setHolder(f.holder ?? ''); setDocType(f.holderDocType ?? ''); setDoc(f.holderDoc ?? '');
    setBankCode(f.bankCode ?? ''); setAccountType(f.accountType ?? ''); setAccountNumber(f.accountNumber ?? '');
    setDestChoice(f.destCurrency); setRouting(f.routing ?? '');   // 48
    setErrors((e) => ({ ...e, holder: undefined, docType: undefined, doc: undefined, bank: undefined, accountType: undefined, account: undefined }));
  };
  const removeFavorite = (f: api.TransferFavorite) => {
    Alert.alert(t('transfers.favDeleteTitle'), t('transfers.favDeleteBody', { name: favTitle(f) }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('transfers.favDelete'), style: 'destructive',
        onPress: () => {
          api.deleteTransferFavorite(f.id)
            .then(() => loadFavorites())
            .catch((err) => { Alert.alert(t('transfers.favDeleteTitle'), errorText(err, t)); });
        },
      },
    ]);
  };
  const favTitle = (f: api.TransferFavorite) => (f.type === 'llave'
    ? f.key ?? ''
    : `${f.holder ?? ''}`);
  const favSub = (f: api.TransferFavorite) => (f.type === 'llave'
    ? keyTypeLabel(f.keyType, t)
    : `${f.bankName ?? ''} · ${f.destCurrency} · ${f.accountType ? accountTypeText(f.accountType) + ' ' : ''}${maskNumber(f.accountNumber ?? '')}`);
  const accountTypeText = (v: string) => (v === 'corriente' ? t('transfers.accChecking') : t('transfers.accSavings'));
  const docTypeText = (v: string) => DEST_DOC_TYPES.find((d: DocOpt) => d.code === v)?.[lang === 'en' ? 'en' : 'es'] ?? v;

  const money = (c: number | null | undefined, cur: Cur = fromCur) => formatMoney(c, cur);

  // Estrella de favoritos en la cabecera del formulario
  const favButton = favorites !== null ? (
    <Pressable onPress={() => setFavOpen(true)} accessibilityRole="button" accessibilityLabel={t('transfers.favOpen')}
      style={({ pressed }) => [styles.favButton, pressed && styles.pressed]} hitSlop={8}>
      <Text style={styles.favButtonText}>{t('transfers.favShort')}{myFavorites.length ? ` (${myFavorites.length})` : ''}</Text>
    </Pressable>
  ) : null;

  let body;
  if (status === 'error' && bank.error) body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  else if (status !== 'ready') body = <LoadingState />;
  else if (active.length === 0) {
    body = <NoActiveAccounts title={t('money.noActiveTitle')} body={t('transfers.copOnly')} actionLabel={t('transfers.changeType')} onAction={onChangeType} />;
  } else if (type === 'otro_banco' && !banks) {
    body = banksError
      ? <ErrorState message={errorText(banksError, t)} onRetry={() => { loadBanks().catch(() => {}); }} />
      : <LoadingState label={t('transfers.loadingBanks')} />;
  } else if (op.step === 'confirm' && from) {
    body = (
      <>
        <Text style={styles.bigTitle} accessibilityRole="header">{t('transfers.confirmHeading')}</Text>
        <Summary title={type === 'llave' ? t('transfers.brebTitleShort') : t('transfers.bankTitle')} amount={money(parseAmountInput(amount, fromCur, lang))}>
          <SummaryRow label={t('money.from')} value={accountShort(from, t)} />
          {type === 'llave' ? (
            <SummaryRow label={t('transfers.keyRow', { type: keyTypeLabel(keyType, t) })}
              value={normBrebKey(keyType, key) || key.trim()} sub={t('transfers.checkFull')} />
          ) : (
            <>
              <SummaryRow label={t('transfers.holderRow')} value={holder.trim()} />
              {usSide
                ? (normRoutingNumber(routing)
                    ? <SummaryRow label={t('transfers.routingLabel')} value={normRoutingNumber(routing)} sub={t('transfers.checkFull')} />
                    : null)
                : <SummaryRow label={`${docTypeText(docType)}`} value={normDestDoc(docType, doc)} sub={t('transfers.checkFull')} />}
              <SummaryRow label={t('transfers.bankRow')} value={chosenBank?.name ?? ''} />
              {!wallet ? <SummaryRow label={t('transfers.accountTypeLabel')} value={accountTypeText(accountType)} /> : null}
              <SummaryRow label={wallet ? t('transfers.walletPhone') : t('transfers.accountRow')} value={normDestAccount(accountNumber, !!wallet)} sub={t('transfers.checkFull')} />
            </>
          )}
          {quote ? (
            <>
              <SummaryRow label={t('transfers.fxRate')} value={formatRate(quote.effectiveRate ?? quote.rate, lang) ?? ''} />
              <SummaryRow label={t('transfers.fxFee')} value={money(quote.feeCents)} />
              <SummaryRow label={t('transfers.fxTotal')} value={money(quote.totalDebitCents)} />
              <SummaryRow label={t('transfers.fxReceives')} value={money(quote.amountToCents, quote.toCurrency)} />
            </>
          ) : (
            <SummaryRow label={t('transfers.fxReceives')} value={`${money(parseAmountInput(amount, fromCur, lang))}`} />
          )}
          <SummaryRow label={t('transfers.messageLabel')} value={description.trim() || t('money.noDescription')} last={!saveFavorite} />
          {saveFavorite ? <SummaryRow label={t('transfers.favShort')} value={favFull ? t('transfers.favFull') : t('transfers.favWillSave')} last /> : null}
        </Summary>
        {quote ? <Notice kind="info" text={t('transfers.fxNote')} /> : null}
        <Notice kind="info" text={t('transfers.confirmNote')} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button label={op.networkError ? t('money.retry') : `${t('transfers.sendNow')}`} loadingLabel={t('money.transferring')} loading={op.submitting} onPress={submit} />
          {op.networkError
            ? <Button label={t('money.exit')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
            : <Button label={t('money.edit')} variant="secondary" disabled={op.submitting} onPress={op.back} />}
        </View>
      </>
    );
  } else {
    body = (
      <>
        {rules?.bankOpen === false ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        {/* El título va en el encabezado azul; aquí solo "Favoritos" */}
        <View style={[styles.headRow, styles.headRowEnd]}>{favButton}</View>
        {type === 'llave' ? (
          <>
            <View style={styles.banner}>
              <Text style={styles.bannerText}>{t('transfers.brebBanner')}</Text>
            </View>
            <TextField
              label={t('transfers.keyInputLabel')}
              value={key}
              onChangeText={(v) => { setKey(v); clear('key'); }}
              error={errors.key ?? ''}
              hint={t('transfers.keyAnyHint')}
              placeholder={t('transfers.keyPlaceholder')}
              keyboardType={keyType === 'celular' ? 'phone-pad' : keyType === 'correo' ? 'email-address' : 'default'}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={254}
              editable={editable}
            />
            {keyType ? (
              <View style={styles.detected} accessibilityLiveRegion="polite">
                <Text style={styles.detectedText}>{t('transfers.keyDetected', { type: keyTypeLabel(keyType, t) })}</Text>
              </View>
            ) : null}
          </>
        ) : (
          <>
            <TextField
              label={t('transfers.holderWho')}
              value={holder}
              onChangeText={(v) => { setHolder(v); clear('holder'); }}
              error={errors.holder ?? ''}
              hint={t('transfers.holderHint')}
              autoCapitalize="words"
              maxLength={100}
              editable={editable}
            />
            <SelectField
              label={t('transfers.bankShort')}
              placeholder={t('transfers.bankPlaceholder')}
              value={bankCode}
              options={(banks ?? []).map((b) => ({
                value: b.code,
                label: `${b.kind === 'billetera' ? t('transfers.walletOption', { name: b.name }) : b.name}`
                  + (b.country === 'INTL' ? ` · ${t('transfers.bankIntl')}` : ''),
              }))}
              onChange={(v) => {
                setBankCode(v); clear('bank'); clear('account'); clear('accountType'); clear('destCurrency');
                // Internacional: por defecto recibe en la moneda de la cuenta de origen
                const nb = (banks ?? []).find((b) => b.code === v);
                setDestChoice(nb && nb.currencies.length > 1 ? fromCur : '');
              }}
              error={errors.bank}
            />
            {chosenBank ? (
              <View style={styles.curBox}>
                <Text style={styles.curTitle}>{t('transfers.receivesIn')}</Text>
                <View style={styles.curRow}>
                  {bankCurs.map((c) => {
                    const on = dest === c;
                    return (
                      <Pressable key={c} disabled={bankCurs.length === 1 || !editable}
                        onPress={() => { setDestChoice(c); clear('destCurrency'); clear('account'); }}
                        accessibilityRole="radio" accessibilityState={{ selected: on, disabled: bankCurs.length === 1 }}
                        style={[styles.curPill, on && styles.curPillOn]}>
                        <Text style={[styles.curPillText, on && styles.curPillTextOn]}>
                          {c === 'COP' ? `${t('transfers.curCop')}` : `${t('transfers.curUsd')}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {errors.destCurrency ? <Text style={styles.errText}>{errors.destCurrency}</Text> : null}
                {needsFx ? <Text style={styles.small}>{t('transfers.fxHint', { from: fromCur, to: dest })}</Text> : null}
              </View>
            ) : null}
            {usSide ? (
              <TextField
                label={`${t('transfers.routingLabel')} ${t('common.optional')}`}
                value={routing}
                onChangeText={(v) => { setRouting(v); clear('routing'); }}
                error={errors.routing ?? ''}
                hint={t('transfers.routingHint')}
                keyboardType="number-pad"
                maxLength={11}
                editable={editable}
              />
            ) : (
              <>
                <SelectField
                  label={t('transfers.docTypeLabel')}
                  placeholder={t('transfers.docTypePlaceholder')}
                  value={docType}
                  options={DEST_DOC_TYPES.map((d: DocOpt) => ({ value: d.code, label: lang === 'en' ? d.en : d.es }))}
                  onChange={(v) => { setDocType(v); clear('docType'); clear('doc'); }}
                  error={errors.docType}
                />
                <TextField
                  label={t('transfers.docLabel')}
                  value={doc}
                  onChangeText={(v) => { setDoc(v); clear('doc'); }}
                  error={errors.doc ?? ''}
                  hint={docType === 'NIT' ? t('transfers.docNitHint') : t('transfers.docHint')}
                  keyboardType={docType === 'CE' || docType === 'PASAPORTE' ? 'default' : 'number-pad'}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={20}
                  editable={editable}
                />
              </>
            )}
            {!wallet ? (
              <SelectField
                label={t('transfers.accountTypeLabel')}
                placeholder={t('transfers.accountTypePlaceholder')}
                value={accountType}
                options={[{ value: 'ahorros', label: t('transfers.accSavings') }, { value: 'corriente', label: t('transfers.accChecking') }]}
                onChange={(v) => { setAccountType(v); clear('accountType'); }}
                error={errors.accountType}
              />
            ) : null}
            <TextField
              label={wallet ? t('transfers.walletPhoneLabel', { name: wallet }) : t('transfers.accountShort')}
              value={accountNumber}
              onChangeText={(v) => { setAccountNumber(v); clear('account'); }}
              error={errors.account ?? ''}
              hint={wallet ? t('transfers.walletHint') : usSide ? t('transfers.usAccountHint') : t('transfers.accountHint')}
              keyboardType="number-pad"
              maxLength={30}
              editable={editable}
            />
          </>
        )}
        <AmountInput label={t('transfers.howMuch')} value={amount} onChange={(v) => { setAmount(v); clear('amount'); }}
          error={errors.amount ?? ''} hint={t('transfers.limitsHint')} editable={editable} currency={fromCur} />
        {type === 'llave' && needsFx ? <Text style={styles.fxChip}>{t('transfers.fxHint', { from: fromCur, to: 'COP' })}</Text> : null}
        <TextField
          label={t('transfers.messageLabel')}
          optional
          value={description}
          onChangeText={(v) => { setDescription(v); clear('description'); }}
          error={errors.description ?? ''}
          maxLength={200}
          editable={editable}
        />
        {favorites !== null ? (
          <View style={styles.favRow}>
            <Icon name="star" color={colors.gold} size={24} />
            <View style={styles.flex}>
              <Text style={styles.favLabel}>{t('transfers.favRemember')}</Text>
              {favFull ? <Text style={styles.small}>{t('transfers.favFull')}</Text> : null}
            </View>
            <Switch
              value={saveFavorite && !favFull}
              onValueChange={setSaveFavorite}
              disabled={!editable || favFull}
              trackColor={{ true: colors.action, false: colors.border }}
              accessibilityLabel={t('transfers.favRemember')}
            />
          </View>
        ) : null}
        <Text style={styles.sectionTitle}>{t('transfers.fromHeading')}</Text>
        <SourcePicker label={t('money.fromLabel')} accounts={copAccounts} value={fromId}
          onChange={(v) => { setFromId(v); clear('from'); }} disabled={!editable} error={errors.from} />
        {quoteError ? <Notice kind="error" text={errorText(quoteError, t)} /> : null}
        <View style={styles.actions}>
          <Button label={t('money.continue')} loadingLabel={t('transfers.quoting')} loading={op.submitting} onPress={goConfirm} disabled={rules?.bankOpen === false} />
          <Button label={t('money.exit')} variant="secondary" onPress={op.leave} disabled={op.submitting} />
        </View>
      </>
    );
  }

  return (
    <AppScreen
      section={type === 'llave' ? 'Bre-B' : t('transfers.typeBank')}
      title={op.step === 'confirm' ? t('money.confirmTitle') : type === 'llave' ? t('transfers.brebTitle') : t('transfers.bankTitle')}
      onBack={op.submitting ? undefined : op.step === 'form' ? onChangeType : op.back}
    >
      <SimulatorNote detail="transfer" />
      {body}
      <Modal visible={favOpen} animationType="slide" onRequestClose={() => setFavOpen(false)} presentationStyle="pageSheet">
        <View style={styles.modal}>
          <View style={styles.modalHead}>
            <Text style={[styles.bigTitle, styles.flex]} accessibilityRole="header">{t('transfers.favTitle')}</Text>
            <Pressable onPress={() => setFavOpen(false)} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10}>
              <Text style={styles.close}>✕</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalBody}>
            {myFavorites.length === 0 ? (
              <View style={styles.emptyFav}>
                <Icon name="star" color={colors.gold} size={28} />
                <Text style={styles.typeCardDesc}>{t('transfers.favEmpty')}</Text>
              </View>
            ) : myFavorites.map((f) => (
              <View key={f.id} style={styles.favItem}>
                <Pressable style={({ pressed }) => [styles.flex, pressed && styles.pressed]} onPress={() => applyFavorite(f)}
                  accessibilityRole="button" accessibilityLabel={`${favTitle(f)}. ${favSub(f)}`}>
                  <Text style={styles.typeCardTitle}>{favTitle(f)}</Text>
                  <Text style={styles.typeCardDesc}>{favSub(f)}</Text>
                </Pressable>
                <Pressable onPress={() => removeFavorite(f)} accessibilityRole="button" hitSlop={8}
                  accessibilityLabel={t('transfers.favDeleteA11y', { name: favTitle(f) })}>
                  <Icon name="trash" color={colors.out} size={22} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bigTitle: { fontSize: font.title ?? 24, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.md, lineHeight: 30 },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  headRowEnd: { justifyContent: 'flex-end', marginBottom: spacing.sm },
  banner: {
    backgroundColor: colors.goldBg, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
  },
  bannerText: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.goldText, lineHeight: 22 },
  detected: {
    alignSelf: 'flex-start', backgroundColor: colors.inBg, borderColor: colors.inBorder, borderWidth: 1,
    borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginTop: -spacing.sm, marginBottom: spacing.lg,
  },
  detectedText: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.inText },
  typeCard: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.xl,
    padding: 20, marginBottom: spacing.md, overflow: 'hidden', ...shadow,
  },
  typeCardGold: { backgroundColor: colors.gold, shadowColor: '#C9A26A', shadowOpacity: 0.3 },
  typeIcon: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  typeIconNavy: { backgroundColor: colors.primary },
  typeIconGreen: { backgroundColor: colors.inBg },
  typeIconN: { fontSize: 28, fontFamily: fonts.heavy, color: colors.goldLight },
  typeTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  instant: {
    fontSize: 11, fontFamily: fonts.heavy, color: '#5FD6A0', backgroundColor: colors.primary, letterSpacing: 0.4,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, overflow: 'hidden',
  },
  typeCardDescGold: { color: '#3B2F1A' },
  heroAvail: { fontSize: 15, fontFamily: fonts.regular, color: colors.onNavyMuted, marginTop: -spacing.sm },
  heroAvailStrong: { fontFamily: fonts.heavy, color: colors.goldLight },
  emojiBubble: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary50, alignItems: 'center', justifyContent: 'center' },
  emojiBig: { fontSize: 26 },
  typeCardTitle: { fontSize: 19, fontFamily: fonts.heavy, color: colors.text, letterSpacing: -0.3 },
  typeCardDesc: { fontSize: 15, fontFamily: fonts.regular, color: colors.muted, lineHeight: 21, marginTop: 4 },
  chevron: { fontSize: 28, color: colors.muted },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  favButton: {
    backgroundColor: colors.warnBg, borderColor: colors.warnBorder, borderWidth: 1, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginTop: spacing.xs,
  },
  favButtonText: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.warnText },
  favRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.lg,
  },
  favStar: { fontSize: 24 },
  favLabel: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.text },
  sectionTitle: { fontSize: 17, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.sm },
  small: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginTop: spacing.sm },
  actions: { gap: spacing.md, marginTop: spacing.md },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHead: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, paddingBottom: 0 },
  modalBody: { padding: spacing.lg, gap: spacing.md },
  close: { fontSize: 22, color: colors.muted, padding: spacing.sm },
  emptyFav: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
  favItem: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, padding: spacing.md,
  },
  trash: { fontSize: 22 },
  // 48: moneda que recibe
  curBox: { marginTop: -spacing.sm, marginBottom: spacing.lg },
  curTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, marginBottom: spacing.xs },
  curRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  curPill: {
    borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.pill, paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm, backgroundColor: colors.surface, minHeight: 44, justifyContent: 'center',
  },
  curPillOn: { backgroundColor: colors.action, borderColor: colors.action },
  curPillText: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  curPillTextOn: { color: colors.goldLight },
  errText: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
  fxChip: {
    alignSelf: 'flex-start', backgroundColor: colors.warnBg, borderColor: colors.warnBorder, borderWidth: 1, borderRadius: radius.pill,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginTop: -spacing.sm, marginBottom: spacing.lg,
    fontSize: font.small, fontFamily: fonts.semibold, color: colors.warnText,
  },
});
