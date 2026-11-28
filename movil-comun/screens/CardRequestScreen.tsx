// =============================================================
// GlobitiFib · screens/CardRequestScreen.tsx  (ruta "/solicitar-tarjeta", V2.29.0 · 49)
// Solicitar la tarjeta de crédito GlobitiFib por pasos, como en un banco real:
//  1. Tipo: Básica, Gold o Premium, y las CONDICIONES del tipo elegido (rango de cupo
//     INFORMATIVO, tasas, mora, cuota de manejo, costo, cobros por retiro, corte y pago
//     mínimo), todo de condiciones_tarjeta() (aquí no se calcula ni se codifica nada).
//  2. Datos personales (del perfil: nombre, documento, fecha de nacimiento y país) y contacto.
//  3. Residencia: dirección, departamento/estado, ciudad, código postal, vivienda y meses.
//  4. Entrega: en la misma dirección o en otra.
//  5. Información laboral: situación, actividad, empresa y antigüedad.
//  6. Información financiera: ingresos, gastos y obligaciones financieras mensuales.
//  7. Resumen, aviso del estudio de crédito y AUTORIZACIONES → solicitar_tarjeta con
//     p_request_id (el mismo al reintentar la MISMA solicitud).
// El cliente NO elige el cupo: lo asigna el banco después del estudio (49).
// Cada paso se valida con shared/validation.js (mismos mensajes del servidor).
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import SimulatorNote from '../components/SimulatorNote';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import ProgressBar from '../components/ProgressBar';
import SelectField from '../components/SelectField';
import TextField from '../components/TextField';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import OperationError from '../components/OperationError';
import {
  EMPLOYMENT_STATUSES, OCCUPATIONS, REGIONS, validateAddress, validateCardAuthorizations, validateCardEmployer,
  validateCardEmployment, validateCardOccupation, validateCardTier, validateCity, validateDeliveryAddress, validateDeliveryCity,
  validateCardPostalCode, validateDeliveryRegion, validateDeliverySame, validateEmail, validateHousingType, validateJobMonths,
  validateMonthlyDebts, validateMonthlyExpenses, validateMonthlyIncome, validatePhone, validateNeighborhood, validateRegion,
  postalPrefixHint,
} from '../../shared/validation.js';
import { formatMoney } from '../lib/accounts/core.js';
import * as api from '../lib/api';
import { cardOperationKey, CARD_HOUSING_TYPES } from '../lib/api/cardPayload.js';
import { formatRate } from '../lib/api/loanPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { cardRateText, cardTierLabel, housingTypeLabel, placeText, tierRulesText } from '../lib/cards/labels';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, spacing } from '../theme';
import { useMoneyOperation } from './money/useMoneyOperation';
import { Box, digitsToCents, InfoRow, PesosField } from './loans/LoanParts';

type FormStep = 'tier' | 'personal' | 'residence' | 'delivery' | 'work' | 'money';
const STEPS: FormStep[] = ['tier', 'personal', 'residence', 'delivery', 'work', 'money'];
type Opt = { code: string; es: string; en: string };

type Fields = {
  tier: string; income: string; expenses: string; debts: string; phone: string; email: string;
  address: string; city: string; region: string; postalCode: string; housingType: string; neighborhood: string;
  deliverySame: boolean | null; deliveryAddress: string; deliveryCity: string; deliveryRegion: string; deliveryPostalCode: string;
  employmentStatus: string; occupation: string; employer: string; jobMonths: string;
  authorizeData: boolean; authorizeBureau: boolean;
};
type Errors = Partial<Record<keyof Fields | 'auth', string>>;

const EMPTY: Fields = {
  tier: '', income: '', expenses: '', debts: '', phone: '', email: '', address: '', city: '', region: '', postalCode: '',
  housingType: '', neighborhood: '', deliverySame: null, deliveryAddress: '', deliveryCity: '', deliveryRegion: '',
  deliveryPostalCode: '', employmentStatus: '', occupation: '', employer: '', jobMonths: '',
  authorizeData: false, authorizeBureau: false,
};

export default function CardRequestScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, profile, rules } = bank;
  const op = useMoneyOperation();
  const cur: 'COP' | 'USD' = profile?.currency ?? 'COP';
  const country: 'CO' | 'US' = profile?.country ?? 'CO';
  const money = (c: number | null | undefined) => formatMoney(c, cur);
  const [conditions, setConditions] = useState<api.CardConditions | null>(null);
  const [condError, setCondError] = useState<unknown>(null);
  const [personal, setPersonal] = useState<{ docType: string; docNumber: string; birthDate: string } | null>(null);
  // 21 nov 2026: el tipo elegido en el carrusel de Inicio llega ya marcado (?tipo=BASICA|GOLD|PREMIUM)
  const params = useLocalSearchParams<{ tipo?: string }>();
  const preTier = typeof params.tipo === 'string' && ['BASICA', 'GOLD', 'PREMIUM'].includes(params.tipo.toUpperCase()) ? params.tipo.toUpperCase() : '';
  const [f, setF] = useState<Fields>({ ...EMPTY, tier: preTier });
  const [errors, setErrors] = useState<Errors>({});
  const [index, setIndex] = useState(0);
  const prefilled = useRef(false);
  const editable = !op.submitting;
  const formStep = STEPS[index];
  const label = (o: Opt) => (lang === 'en' ? o.en : o.es);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined, auth: undefined }));
  };

  // Condiciones del banco (antes de solicitar) y los datos del perfil para precargar
  const load = useCallback(async () => {
    setCondError(null);
    try {
      const c = await api.getCardConditions();
      if (!op.mounted.current) return;
      setConditions(c);
      if (!prefilled.current) {
        prefilled.current = true;
        const p = await api.getCardApplicationPrefill().catch(() => null);
        if (p && op.mounted.current) {
          setPersonal({ docType: p.docType, docNumber: p.docNumber, birthDate: p.birthDate });
          setF((x) => ({
            ...x, phone: x.phone || p.phone, email: x.email || p.email, address: x.address || p.address,
            city: x.city || p.city, region: x.region || p.region, postalCode: x.postalCode || p.postalCode,
            employmentStatus: x.employmentStatus || p.employmentStatus, occupation: x.occupation || p.occupation,
          }));
        }
      }
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (op.mounted.current) setCondError(err);
    }
  }, [bank, op.mounted]);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => { if (status === 'ready' && profile && !profile.isMinor) loadRef.current().catch(() => {}); }, [status, profile]);

  const tr = (msg: string) => (msg ? translateMessage(msg, t) : undefined);

  /** Errores del paso (shared/validation.js: mismos mensajes que el servidor). */
  const validateStep = (s: FormStep): Errors => {
    const e: Errors = {};
    if (s === 'tier') e.tier = tr(validateCardTier(f.tier));
    if (s === 'personal') {
      e.phone = tr(validatePhone(country, f.phone));
      e.email = tr(validateEmail(f.email));
    }
    if (s === 'residence') {
      e.address = tr(validateAddress(f.address));
      e.region = tr(validateRegion(country, f.region));
      e.city = tr(validateCity(f.city));
      e.neighborhood = tr(validateNeighborhood(f.neighborhood));
      // 54: el código postal debe ser del departamento/estado elegido
      e.postalCode = tr(validateCardPostalCode(country, f.region, f.postalCode));
      e.housingType = tr(validateHousingType(f.housingType));
    }
    if (s === 'delivery') {
      e.deliverySame = tr(validateDeliverySame(f.deliverySame));
      if (f.deliverySame === false) {
        e.deliveryAddress = tr(validateDeliveryAddress(f.deliveryAddress));
        e.deliveryRegion = tr(validateDeliveryRegion(country, f.deliveryRegion));
        e.deliveryCity = tr(validateDeliveryCity(f.deliveryCity));
        e.deliveryPostalCode = tr(validateCardPostalCode(country, f.deliveryRegion, f.deliveryPostalCode, true));
      }
    }
    if (s === 'work') {
      e.employmentStatus = tr(validateCardEmployment(f.employmentStatus));
      e.occupation = tr(validateCardOccupation(f.occupation));
      e.employer = tr(validateCardEmployer(f.employmentStatus, f.employer));
      e.jobMonths = tr(validateJobMonths(f.jobMonths));
    }
    if (s === 'money') {
      e.income = tr(validateMonthlyIncome(f.income));
      e.expenses = tr(validateMonthlyExpenses(f.expenses, f.income));
      e.debts = tr(validateMonthlyDebts(f.debts, cur));
    }
    return e;
  };

  const next = () => {
    const e = validateStep(formStep);
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    if (index < STEPS.length - 1) setIndex(index + 1);
    else {
      // Antes de confirmar, todo de nuevo (por si algo cambió en otro paso)
      const all = STEPS.reduce<Errors>((acc, s) => ({ ...acc, ...validateStep(s) }), {});
      const bad = STEPS.findIndex((s) => Object.values(validateStep(s)).some(Boolean));
      if (bad >= 0) { setErrors(all); setIndex(bad); return; }
      op.setStep('confirm');
    }
  };

  const goBack = () => {
    if (op.submitting) return;
    if (op.step === 'confirm') { op.back(); return; }
    if (index > 0) { setErrors({}); setIndex(index - 1); } else op.leave();
  };

  const application = (): api.CardApplicationInput => ({
    tier: f.tier, phone: f.phone, email: f.email, address: f.address, city: f.city, region: f.region,
    postalCode: f.postalCode, housingType: f.housingType, neighborhood: f.neighborhood, deliverySame: f.deliverySame,
    deliveryAddress: f.deliveryAddress, deliveryCity: f.deliveryCity, deliveryRegion: f.deliveryRegion,
    deliveryPostalCode: f.deliveryPostalCode, employmentStatus: f.employmentStatus, occupation: f.occupation,
    employer: f.employer, jobMonths: f.jobMonths, authorizeData: f.authorizeData, authorizeBureau: f.authorizeBureau,
  });

  const submit = () => {
    const auth = tr(validateCardAuthorizations(f.authorizeData, f.authorizeBureau));
    if (auth) { setErrors((e) => ({ ...e, auth })); return; }
    const incomeCents = digitsToCents(f.income) as number;
    const expensesCents = digitsToCents(f.expenses) ?? 0;
    const debtsCents = digitsToCents(f.debts) ?? 0;
    const app = application();
    // Huella con TODOS los datos: otro dato → otra llave (el servidor rechaza el mismo id con otros datos)
    const key = cardOperationKey({ kind: 'solicitar', incomeCents, expensesCents, debtsCents, tier: f.tier, application: app });
    op.run(key, async (requestId) => {
      const c = await api.requestCard({ incomeCents, expensesCents, debtsCents, requestId, application: app });
      return { ...c, receiptCode: null };
    }, (c) => {
      router.replace({ pathname: '/tarjeta/[id]', params: { id: c.id, nueva: c.duplicate ? '2' : '1' } });
    }).catch(() => {});
  };

  const regions = (REGIONS[country] ?? []) as readonly string[];
  const regionLabel = country === 'US' ? t('register.contact.regionUS') : t('register.contact.regionCO');
  const deliveryRegionLabel = country === 'US' ? t('cards.deliveryRegionUS') : t('cards.deliveryRegionCO');
  const tierRules = conditions?.tiers.find((x) => x.tier === f.tier) ?? null;
  const stepTitles: Record<FormStep, string> = {
    tier: t('cards.stepTier'), personal: t('cards.stepPersonal'), residence: t('cards.stepResidence'),
    delivery: t('cards.stepDelivery'), work: t('cards.stepWork'), money: t('cards.stepFinance'),
  };
  const residenceText = placeText({ address: [f.address.trim(), f.neighborhood.trim()].filter(Boolean).join(', '), city: f.city, region: f.region, postalCode: f.postalCode });
  const deliveryText = f.deliverySame
    ? t('cards.deliverySameValue', { address: residenceText })
    : placeText({ address: f.deliveryAddress, city: f.deliveryCity, region: f.deliveryRegion, postalCode: f.deliveryPostalCode });
  const optLabel = (list: readonly Opt[], code: string) => { const o = list.find((x) => x.code === code); return o ? label(o) : code; };

  /** Condiciones del tipo elegido (del servidor); el rango de cupo es solo informativo. */
  const conditionsBox = (c: api.CardConditions, r: api.CardTierRules | null) => (
    <Box title={r ? t('cards.tierConditionsTitle', { tier: cardTierLabel(r.tier, t) }) : t('cards.bankConditionsTitle')}>
      <InfoRow label={t('cards.limitRangeInfo')}
        value={t('cards.limitRangeValue', { min: money(r?.minLimitCents ?? c.minLimitCents), max: money(r?.maxLimitCents ?? c.maxLimitCents) })}
        sub={t('cards.limitRangeNote')} />
      <InfoRow label={t('cards.rate')} value={cardRateText({ currency: cur, rate: r?.rate ?? c.rate, rateEa: r?.rateEa ?? c.rateEa, apr: r?.apr ?? c.apr }, t)} />
      <InfoRow label={t('cards.lateRate')} value={cardRateText({ currency: cur, rate: c.lateRate, rateEa: c.lateRateEa, apr: c.lateApr }, t)}
        sub={cur === 'USD' ? t('cards.lateNoteUsd') : t('cards.lateNoteCop')} />
      {r ? <InfoRow label={t('cards.monthlyFee')} value={r.monthlyFeeCents ? money(r.monthlyFeeCents) : t('cards.noFee')}
        sub={r.monthlyFeeOnlyWithUse ? t('cards.rulesOnlyWithUse') : undefined} /> : null}
      <InfoRow label={t('cards.issueFee')} value={c.issueFeeCents ? money(c.issueFeeCents) : t('cards.noFee')} sub={t('cards.issueFeeNote')} />
      {r ? <InfoRow label={t('cards.withdrawalCosts')} value={tierRulesText(r, money, t)} /> : null}
      <InfoRow label={t('cards.cutoffDay')} value={t('cards.cutoffDayValue', { day: c.cutoffDay ?? '' })} />
      <InfoRow label={t('cards.minPaymentRule')}
        value={t('cards.minPaymentRuleValue', { pct: formatRate(c.minPaymentPct), min: money(c.minPaymentAmountCents) })} />
      <InfoRow label={t('cards.advancePct')} value={c.advancePct ? t('cards.advancePctValue', { pct: formatRate(c.advancePct) }) : t('cards.advanceNone')} />
      <InfoRow label={t('cards.shippingLabel')} value={t('cards.shippingByBank')} />
    </Box>
  );

  const field = (k: keyof Fields, lbl: string, extra: Partial<ComponentProps<typeof TextField>> = {}) => (
    <TextField label={lbl} value={String(f[k] ?? '')} onChangeText={(v) => set(k, v as never)} error={errors[k] ?? ''} editable={editable} {...extra} />
  );

  let body;
  if (status !== 'ready' || !profile) body = <LoadingState />;
  else if (profile.isMinor) {
    body = <EmptyState title={t('cards.minorTitle')} body={t('cards.minorBody')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (condError && !conditions) {
    body = <ErrorState message={errorText(condError, t)} onRetry={() => { load().catch(() => {}); }} />;
  } else if (!conditions) body = <LoadingState label={t('cards.loadingConditions')} />;
  else if (!conditions.cardsEnabled) {
    body = <EmptyState title={t('cards.disabledTitle')} body={t('errors.cardsDisabled')} actionLabel={t('common.back')} onAction={op.leave} />;
  } else if (op.step === 'confirm') {
    body = (
      <>
        <Box title={t('cards.confirmRequestTitle')}>
          <InfoRow label={t('cards.tier')} value={cardTierLabel(f.tier, t)} strong sub={tierRulesText(tierRules, money, t)} />
          <InfoRow label={t('loans.currencyLabel')} value={cur} />
        </Box>
        <Box title={t('cards.stepPersonal')}>
          <InfoRow label={t('cards.fullName')} value={profile.fullName} />
          {personal ? <InfoRow label={t('cards.document')} value={`${personal.docType} ${personal.docNumber}`.trim()} /> : null}
          {personal?.birthDate ? <InfoRow label={t('cards.birthDate')} value={personal.birthDate} /> : null}
          <InfoRow label={t('cards.country')} value={country === 'US' ? t('cards.countryUS') : t('cards.countryCO')} />
          <InfoRow label={t('cards.phone')} value={f.phone.trim()} />
          <InfoRow label={t('cards.email')} value={f.email.trim().toLowerCase()} />
        </Box>
        <Box title={t('cards.stepFinance')}>
          <InfoRow label={t('loans.incomeLabelCurrency', { currency: cur })} value={money(digitsToCents(f.income))} />
          <InfoRow label={t('loans.expensesLabelCurrency', { currency: cur })} value={money(digitsToCents(f.expenses) ?? 0)} />
          <InfoRow label={t('cards.debtsLabel', { currency: cur })} value={money(digitsToCents(f.debts) ?? 0)} />
        </Box>
        <Box title={t('cards.stepWork')}>
          <InfoRow label={t('cards.employmentStatus')} value={optLabel(EMPLOYMENT_STATUSES, f.employmentStatus)} />
          <InfoRow label={t('cards.occupation')} value={optLabel(OCCUPATIONS, f.occupation)} />
          {f.employer.trim() ? <InfoRow label={t('cards.employer')} value={f.employer.trim()} /> : null}
          <InfoRow label={t('cards.jobMonths')} value={t('cards.monthsValue', { months: f.jobMonths.trim() })} />
        </Box>
        <Box title={t('cards.stepResidence')}>
          <InfoRow label={t('cards.residenceAddress')} value={f.address.trim()} />
          <InfoRow label={t('cards.neighborhood')} value={f.neighborhood.trim()} />
          <InfoRow label={t('cards.cityRegion')} value={[f.city.trim(), f.region].filter(Boolean).join(', ')} strong />
          <InfoRow label={t('country.postalCode')} value={f.postalCode.trim()} />
          <InfoRow label={t('cards.housingType')} value={housingTypeLabel(f.housingType, t)} />
        </Box>
        <Box title={t('cards.stepDelivery')}>
          <InfoRow label={t('cards.deliveryAddress')} value={deliveryText} strong />
        </Box>
        {conditionsBox(conditions, tierRules)}
        <Notice kind="info" text={t('cards.evaluationNote')} />
        <Checkbox label={t('cards.authorizeData')} checked={f.authorizeData} onChange={(v) => set('authorizeData', v)} disabled={!editable} />
        <Checkbox label={t('cards.authorizeBureau')} checked={f.authorizeBureau} onChange={(v) => set('authorizeBureau', v)} disabled={!editable}
          error={errors.auth} />
        {op.error ? <OperationError error={op.error} /> : null}
        {op.networkError ? <Notice kind="warn" text={t('money.inDoubtNote')} /> : null}
        <View style={styles.actions}>
          <Button
            label={op.networkError ? t('money.retry') : t('cards.sendRequest')}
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
  } else {
    let stepBody;
    if (formStep === 'tier') {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.tierIntro')}</Text>
          <ChoiceGroup
            label={t('cards.tierLabel')}
            value={f.tier}
            onChange={(v) => set('tier', v)}
            error={errors.tier}
            options={conditions.tiers.map((r) => ({ value: r.tier, label: cardTierLabel(r.tier, t), description: tierRulesText(r, money, t) }))}
          />
          {conditionsBox(conditions, tierRules)}
          <Text style={styles.smallNote}>{t('cards.termsSetByBank')}</Text>
        </>
      );
    } else if (formStep === 'personal') {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.personalIntro')}</Text>
          <Box title={t('cards.profileData')}>
            <InfoRow label={t('cards.fullName')} value={profile.fullName} />
            {personal ? <InfoRow label={t('cards.document')} value={`${personal.docType} ${personal.docNumber}`.trim()} /> : null}
            {personal?.birthDate ? <InfoRow label={t('cards.birthDate')} value={personal.birthDate} /> : null}
            <InfoRow label={t('cards.country')} value={country === 'US' ? t('cards.countryUS') : t('cards.countryCO')} />
          </Box>
          <Text style={styles.smallNote}>{t('cards.profileDataNote')}</Text>
          {field('phone', t('cards.phone'), { keyboardType: 'phone-pad', maxLength: 20, textContentType: 'telephoneNumber', autoComplete: 'tel' })}
          {field('email', t('cards.email'), { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, maxLength: 254, autoComplete: 'email' })}
        </>
      );
    } else if (formStep === 'residence') {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.residenceIntro')}</Text>
          {field('address', t('cards.residenceAddress'), { maxLength: 120, autoComplete: 'street-address' })}
          {field('neighborhood', t('cards.neighborhood'), { maxLength: 60, autoCapitalize: 'words' })}
          <SelectField label={regionLabel} placeholder={t('country.choose')} value={f.region} options={regions}
            onChange={(v) => set('region', v)} error={errors.region} />
          {field('city', t('country.city'), { maxLength: 60, autoCapitalize: 'words' })}
          {field('postalCode', t('country.postalCode'), { maxLength: 10, autoCapitalize: 'none', keyboardType: country === 'CO' ? 'number-pad' : 'numbers-and-punctuation',
            hint: postalPrefixHint(country, f.region) ? t('cards.postalStartsWith', { region: f.region, prefix: postalPrefixHint(country, f.region) }) : undefined })}
          <ChoiceGroup
            label={t('cards.housingType')}
            value={f.housingType}
            onChange={(v) => set('housingType', v)}
            error={errors.housingType}
            options={CARD_HOUSING_TYPES.map((h) => ({ value: h, label: housingTypeLabel(h, t) }))}
          />
        </>
      );
    } else if (formStep === 'delivery') {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.deliveryIntro')}</Text>
          <ChoiceGroup
            label={t('cards.deliveryWhere')}
            value={f.deliverySame === null ? '' : f.deliverySame ? 'same' : 'other'}
            onChange={(v) => set('deliverySame', v === 'same')}
            error={errors.deliverySame}
            options={[
              { value: 'same', label: t('cards.deliverySame'), description: residenceText },
              { value: 'other', label: t('cards.deliveryOther') },
            ]}
          />
          {f.deliverySame === false ? (
            <>
              {field('deliveryAddress', t('cards.deliveryAddress'), { maxLength: 120 })}
              <SelectField label={deliveryRegionLabel} placeholder={t('country.choose')} value={f.deliveryRegion} options={regions}
                onChange={(v) => set('deliveryRegion', v)} error={errors.deliveryRegion} />
              {field('deliveryCity', t('cards.deliveryCity'), { maxLength: 60, autoCapitalize: 'words' })}
              {field('deliveryPostalCode', t('cards.deliveryPostalCode'), { maxLength: 10, autoCapitalize: 'none',
                hint: postalPrefixHint(country, f.deliveryRegion) ? t('cards.postalStartsWith', { region: f.deliveryRegion, prefix: postalPrefixHint(country, f.deliveryRegion) }) : undefined })}
            </>
          ) : null}
          <Text style={styles.smallNote}>{t('cards.deliveryCountryNote')}</Text>
        </>
      );
    } else if (formStep === 'work') {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.workIntro')}</Text>
          <SelectField label={t('cards.employmentStatus')} placeholder={t('country.choose')} value={f.employmentStatus}
            options={EMPLOYMENT_STATUSES.map((o: Opt) => ({ value: o.code, label: label(o) }))}
            onChange={(v) => set('employmentStatus', v)} error={errors.employmentStatus} />
          <SelectField label={t('cards.occupation')} placeholder={t('country.choose')} value={f.occupation}
            options={OCCUPATIONS.map((o: Opt) => ({ value: o.code, label: label(o) }))}
            onChange={(v) => set('occupation', v)} error={errors.occupation} />
          {field('employer', f.employmentStatus === 'EMPLEADO' ? t('cards.employer') : t('cards.employerOptional'), { maxLength: 80, autoCapitalize: 'words' })}
          {field('jobMonths', t('cards.jobMonths'), { keyboardType: 'number-pad', maxLength: 3, hint: t('cards.jobMonthsHint') })}
        </>
      );
    } else {
      stepBody = (
        <>
          <Text style={styles.intro}>{t('cards.financeIntro')}</Text>
          <PesosField label={t('loans.incomeLabelCurrency', { currency: cur })} hint={t('loans.incomeHint')} value={f.income}
            onChange={(v) => set('income', v)} error={errors.income} editable={editable} />
          <PesosField label={t('loans.expensesLabelCurrency', { currency: cur })} hint={t('loans.expensesHint')} value={f.expenses}
            onChange={(v) => set('expenses', v)} error={errors.expenses} editable={editable} />
          <PesosField label={t('cards.debtsLabel', { currency: cur })} hint={t('cards.debtsHint')} value={f.debts}
            onChange={(v) => set('debts', v)} error={errors.debts} editable={editable} />
          <Text style={styles.smallNote}>{t('cards.noLimitRequested')}</Text>
        </>
      );
    }
    body = (
      <>
        {rules?.bankOpen === false ? <Notice kind="warn" text={t('money.bankClosed')} /> : null}
        <ProgressBar current={index + 1} total={STEPS.length} title={stepTitles[formStep]} />
        {stepBody}
        <View style={styles.actions}>
          <Button label={t('money.continue')} onPress={next} disabled={rules?.bankOpen === false} />
          <Button label={index > 0 ? t('common.back') : t('common.cancel')} variant="secondary" onPress={goBack} />
        </View>
      </>
    );
  }

  return (
    <AppScreen title={op.step === 'confirm' ? t('cards.confirmTitle') : t('cards.requestTitle')} onBack={op.submitting ? undefined : goBack}>
      <SimulatorNote detail="card" />
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  intro: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20, marginBottom: spacing.lg },
  smallNote: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18, marginBottom: spacing.sm },
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
