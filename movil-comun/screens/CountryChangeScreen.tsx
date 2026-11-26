// =============================================================
// Global Bank · screens/CountryChangeScreen.tsx  (ruta "/cambiar-pais", V2.12.0 · 32)
// Cambio de país CON cuentas, como en un banco real: el cliente pide el
// cambio con su dirección, celular y código postal del país de destino, su
// residencia fiscal, su rango de ingresos en la moneda de allá y, si su
// documento no sirve allá, uno que sí. El BANCO lo revisa (identidad,
// dirección, residencia fiscal y listas de sanciones) y lo aprueba o lo
// rechaza (panel "Cambios de país").
//  - Arriba: las solicitudes ya enviadas con su estado (y retirar la que siga
//    en revisión, cancelar_cambio_pais).
//  - Al aprobarse, las cuentas y los créditos CONSERVAN su moneda; lo nuevo va
//    en la moneda del país nuevo. A quien pasa a EE. UU. con créditos en COP se
//    le ofrece la refinanciación en USD (detalle del crédito).
//  - Una empresa o un menor de edad lo hacen en el banco (el servidor también
//    lo rechaza).
// Las validaciones son las de shared/validation.js (las mismas del registro);
// quien decide es el servidor.
// =============================================================

import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import {
  docTypesFor, INCOME_RANGES, REGIONS, validateAddress, validateAnnualIncome, validateCity, validateDoc, validatePhone,
  validatePostalCode, validateRegion,
} from '../../shared/validation.js';
import { citiesFor } from '../../shared/cities.js';
import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import SelectField from '../components/SelectField';
import StatusChip from '../components/StatusChip';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import OperationError from '../components/OperationError';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../theme';
import { useMoneyOperation } from './money/useMoneyOperation';

type Field = 'region' | 'city' | 'address' | 'postalCode' | 'phone' | 'taxResidence' | 'annualIncome' | 'docNumber';
type Errors = Partial<Record<Field, string>>;
type Option = { code: string; es: string; en: string };

/** Texto y tono del estado de una solicitud. */
function statusOf(s: api.CountryChange['status'], t: (k: string) => string): { label: string; tone: 'info' | 'success' | 'error' | 'neutral' } {
  switch (s) {
    case 'aprobado': return { label: t('country.statusApproved'), tone: 'success' };
    case 'rechazado': return { label: t('country.statusRejected'), tone: 'error' };
    case 'cancelado': return { label: t('country.statusCancelled'), tone: 'neutral' };
    default: return { label: t('country.statusPending'), tone: 'info' };
  }
}

export default function CountryChangeScreen() {
  const { t, lang } = useI18n();
  const bank = useBank();
  const { status, profile } = bank;
  const op = useMoneyOperation();

  const from = profile?.country ?? 'CO';
  const to: 'CO' | 'US' = from === 'US' ? 'CO' : 'US';
  const countryName = (c: 'CO' | 'US') => t(`countries.${c}`);

  const [list, setList] = useState<api.CountryChange[]>([]);
  const [listState, setListState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');

  const [region, setRegion] = useState('');
  const [city, setCity] = useState('');
  const [cityOther, setCityOther] = useState(false);
  const [address, setAddress] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [phone, setPhone] = useState('');
  const [taxResidence, setTaxResidence] = useState<'CO' | 'US'>(to);
  const [annualIncome, setAnnualIncome] = useState('');
  const [docType, setDocType] = useState('PASAPORTE');
  const [docNumber, setDocNumber] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  const load = useCallback(async () => {
    try {
      const l = await api.listCountryChanges();
      if (!op.mounted.current) return;
      setList(l);
      setListState('ready');
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setListState('error');
    }
  }, [bank, op.mounted]);
  useEffect(() => { load().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = list.find((c) => c.status === 'pendiente') ?? null;
  const editable = !op.submitting;
  const touched = (k: Field) => { setErrors((e) => ({ ...e, [k]: undefined })); op.setError(null); setNotice(''); };

  /** Revisa la forma con las reglas del país de destino (las mismas del registro). */
  const validate = (): Errors => {
    const e: Errors = {};
    const put = (k: Field, msg: string) => { if (msg) e[k] = translateMessage(msg, t); };
    put('region', validateRegion(to, region));
    put('city', validateCity(city));
    put('address', validateAddress(address));
    put('postalCode', validatePostalCode(to, postalCode));
    put('phone', validatePhone(to, phone));
    put('annualIncome', validateAnnualIncome(to, annualIncome));
    if (docNumber.trim()) put('docNumber', validateDoc(to, docType, docNumber));
    return e;
  };

  const submit = () => {
    const e = validate();
    setErrors(e);
    op.setError(null);
    if (Object.values(e).some(Boolean)) return;
    const req = { toCountry: to, region, city, address, postalCode, phone, taxResidence, annualIncome,
      docType: docNumber.trim() ? docType : null, docNumber: docNumber.trim() || null };
    const key = JSON.stringify(['cambio_pais', req]);
    op.run(key, async (requestId) => {
      const r = await api.requestCountryChange({ ...req, requestId });
      return { ...r, receiptCode: null };
    }, () => {
      setNotice(t('country.sent'));
      load().catch(() => {});
    }).catch(() => {});
  };

  const askCancel = (c: api.CountryChange) => {
    if (busyId) return;
    Alert.alert(t('country.cancelTitle'), t('country.cancelBody'), [
      { text: t('country.keep'), style: 'cancel' },
      {
        text: t('country.cancelConfirm'),
        style: 'destructive',
        onPress: () => {
          setBusyId(c.id);
          api.cancelCountryChange(c.id)
            .then(() => { if (op.mounted.current) { setNotice(t('country.cancelled')); return load(); } })
            .catch(async (err) => {
              if (await bank.handleError(err)) return;
              if (op.mounted.current) op.setError(err);
            })
            .finally(() => { if (op.mounted.current) setBusyId(''); });
        },
      },
    ]);
  };

  let body;
  if (status === 'error' && !profile) {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready' || !profile || listState === 'loading') {
    body = <LoadingState />;
  } else if (profile.isMinor) {
    body = <EmptyState title={t('country.notAvailableTitle')} body={t('errors.countryChangeMinor')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (profile.profileType !== 'personal') {
    body = <EmptyState title={t('country.notAvailableTitle')} body={t('errors.countryChangeBusiness')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else {
    const income = (INCOME_RANGES[to] as readonly Option[]).map((o) => ({ value: o.code, label: lang === 'en' ? o.en : o.es, disabled: !editable }));
    const docs = (docTypesFor(to) as { value: string }[]).map((d) => ({ value: d.value, label: t(`docTypes.${d.value}`), disabled: !editable }));
    body = (
      <>
        {notice ? <Notice kind="success" text={notice} /> : null}
        {listState === 'error' ? <Notice kind="warn" text={t('country.listError')} /> : null}

        {/* Solicitudes enviadas */}
        {list.length > 0 ? (
          <View style={styles.listBox}>
            <Text style={styles.listTitle} accessibilityRole="header">{t('country.myRequests')}</Text>
            {list.map((c) => {
              const st = statusOf(c.status, t);
              return (
                <View key={c.id} style={styles.row}>
                  <View style={styles.rowHead}>
                    <Text style={styles.rowText}>{t('country.requestRow', { from: countryName(c.fromCountry), to: countryName(c.toCountry) })}</Text>
                    <StatusChip label={st.label} tone={st.tone} />
                  </View>
                  <Text style={styles.rowSub}>{formatDateTime(c.createdAt ?? '', lang)}</Text>
                  {c.reviewNote ? <Text style={styles.rowSub}>{t('country.bankNote', { note: c.reviewNote })}</Text> : null}
                  {c.status === 'pendiente' ? (
                    <Button
                      label={t('country.cancel')}
                      loadingLabel={t('money.cancelling')}
                      loading={busyId === c.id}
                      variant="link"
                      disabled={!!busyId && busyId !== c.id}
                      onPress={() => askCancel(c)}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {pending ? (
          <Notice kind="info" text={t('country.pendingNote')} />
        ) : (
          <>
            <Notice
              kind="info"
              title={t('country.introTitle', { to: countryName(to) })}
              text={t('country.intro', { from: countryName(from), to: countryName(to), currency: to === 'US' ? 'USD' : 'COP' })}
            />
            <SelectField
              label={to === 'US' ? t('register.contact.regionUS') : t('register.contact.regionCO')}
              placeholder={t('country.choose')}
              value={region}
              options={REGIONS[to] as readonly string[]}
              onChange={(v) => { if (v !== region) { setRegion(v); setCity(''); setCityOther(false); touched('region'); } }}
              error={errors.region}
            />
            {/* Primero el departamento/estado; la ciudad sale de su lista ("Otra ciudad" para escribirla) */}
            <SelectField
              label={t('country.city')}
              placeholder={region ? t('country.choose') : (to === 'US' ? t('register.city.stateFirst') : t('register.city.departmentFirst'))}
              value={cityOther ? t('register.city.other') : city}
              options={region ? [...citiesFor(to, region), t('register.city.other')] : []}
              onChange={(v) => {
                if (v === t('register.city.other')) { setCityOther(true); setCity(''); } else { setCityOther(false); setCity(v); }
                touched('city');
              }}
              error={cityOther ? undefined : errors.city}
            />
            {cityOther ? (
              <TextField label={t('register.city.otherLabel')} value={city} onChangeText={(v) => { setCity(v); touched('city'); }}
                error={errors.city ?? ''} maxLength={60} autoCapitalize="words" editable={editable} />
            ) : null}
            <TextField label={t('country.address')} value={address} onChangeText={(v) => { setAddress(v); touched('address'); }}
              error={errors.address ?? ''} maxLength={120} editable={editable} />
            <TextField label={t('country.postalCode')} value={postalCode} onChangeText={(v) => { setPostalCode(v); touched('postalCode'); }}
              error={errors.postalCode ?? ''} maxLength={10} autoCapitalize="none" editable={editable} />
            <TextField label={t('country.phone', { country: countryName(to) })} value={phone} onChangeText={(v) => { setPhone(v); touched('phone'); }}
              error={errors.phone ?? ''} keyboardType="phone-pad" maxLength={20} editable={editable} />
            <ChoiceGroup
              label={t('country.taxResidence')}
              value={taxResidence}
              onChange={(v) => { if (editable) { setTaxResidence(v === 'US' ? 'US' : 'CO'); touched('taxResidence'); } }}
              options={[
                { value: 'CO', label: countryName('CO'), disabled: !editable },
                { value: 'US', label: countryName('US'), disabled: !editable },
              ]}
            />
            <ChoiceGroup
              label={t('country.annualIncome', { currency: to === 'US' ? 'USD' : 'COP' })}
              value={annualIncome}
              onChange={(v) => { if (editable) { setAnnualIncome(v); touched('annualIncome'); } }}
              error={errors.annualIncome}
              options={income}
            />
            <Text style={styles.section} accessibilityRole="header">{t('country.docTitle')}</Text>
            <Text style={styles.help}>{t('country.docHelp', { to: countryName(to) })}</Text>
            <ChoiceGroup label={t('country.docType')} value={docType} onChange={(v) => { if (editable) setDocType(v); }} options={docs} />
            <TextField label={t('country.docNumber')} optional value={docNumber} onChangeText={(v) => { setDocNumber(v); touched('docNumber'); }}
              error={errors.docNumber ?? ''} maxLength={20} autoCapitalize="characters" autoCorrect={false} editable={editable} />
            <Notice kind="info" text={t('country.reviewNote')} />
            {op.error ? <OperationError error={op.error} /> : null}
            {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
            <View style={styles.actions}>
              <Button
                label={op.networkError ? t('money.retry') : t('country.submit')}
                loadingLabel={t('loans.sending')}
                loading={op.submitting}
                onPress={submit}
              />
              <Button label={t('common.cancel')} variant="secondary" disabled={op.submitting} onPress={op.leave} />
            </View>
          </>
        )}
      </>
    );
  }

  return (
    <AppScreen title={t('country.title')} onBack={op.submitting ? undefined : op.leave}>
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.md, marginTop: spacing.sm },
  listBox: { marginBottom: spacing.lg, gap: spacing.sm },
  listTitle: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  row: { padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  rowText: { flex: 1, fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  rowSub: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
  section: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginTop: spacing.md },
  help: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.sm, lineHeight: 20 },
});
