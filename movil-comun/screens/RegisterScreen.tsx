// =============================================================
// GlobitiFib · screens/RegisterScreen.tsx  (ruta "/registro")
// Registro por pasos V2.4.0 con el estilo oscuro de las pantallas de acceso
// (paleta "entry" del tema, elegida por el cliente):
//  - Encabezado con el título del paso y "Cancelar" (pide confirmación: se
//    borra lo escrito).
//  - Barra de progreso en segmentos (un segmento por paso).
//  - Subtítulo grande ("Empecemos", "Cuéntanos de ti"…), ayuda y campos
//    subrayados; listas cerradas en hojas con buscador; botón "Siguiente".
//  - "Atrás" (enlace y botón físico de Android) vuelve un paso SIN perder lo
//    escrito: todo el formulario vive en un solo estado.
// Pasos (form.ts): personal = básico → personal → contacto → laboral →
// (acudiente si es menor) → acceso → términos. Con empresa son 6 pasos, y tres
// de ellos juntan dos secciones (sectionsOf): titular, actividad + relación,
// acceso + términos. Arriba va el logo de la "G".
// Cada paso se valida con shared/validation.js antes de avanzar; el servidor
// (handle_new_user, V2.4.0) vuelve a validar todo al crear la cuenta.
// El nombre de usuario repetido, el documento o el NIT/EIN ya registrados se
// muestran con un mensaje NEUTRO (riesgos D3 / D3b): no se revela qué existe.
// =============================================================

import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BUSINESS_ROLES, COUNTRIES, docTypesFor, EMPLOYMENT_STATUSES, ENTITY_TYPES, FUNDS_SOURCES, GUARDIAN_DOC_TYPES,
  GUARDIAN_RELATIONSHIPS, INCOME_RANGES, INDUSTRIES, MINOR_BLOCKED_EMPLOYMENT, MINOR_BLOCKED_FUNDS, OCCUPATIONS,
  PROFILE_TYPES, REGIONS, REVENUE_RANGES, taxIdTypeFor,
} from '../../shared/validation.js';
import Button from '../components/Button';
import CityField from '../components/CityField';
import Checkbox from '../components/Checkbox';
import DateField from '../components/DateField';
import { yearsAgo } from '../components/dateUtils';
import EntryNotice from '../components/EntryNotice';
import ListSelectField, { type ListOption } from '../components/ListSelectField';
import Logo from '../components/Logo';
import RadioList from '../components/RadioList';
import StepSegments from '../components/StepSegments';
import UnderlineField from '../components/UnderlineField';
import * as api from '../lib/api';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { entry, fonts, registerType, spacing, TOUCH_MIN } from '../theme';
import {
  COUNTRY_DEPENDENT, EMPTY_FORM, isMinor, sectionsOf, stepsFor, stepTextKey, toSignUpInput, validateStep,
  type FieldErrors, type RegisterForm, type StepId,
} from './register/form';
import SimulatorNote from '../components/SimulatorNote';

// Ancho máximo del contenido en pantallas grandes (igual que la entrada)
const MAX_WIDTH = 480;

type Option = { code: string; es: string; en: string };

/** Enlace de texto sobre el fondo oscuro (área táctil de 44 o más). */
function TextLink({ label, onPress, a11y, disabled = false }: {
  label: string; onPress: () => void; a11y?: string; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={({ pressed }) => [styles.link, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

export default function RegisterScreen() {
  const { t, lang } = useI18n();
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState<RegisterForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [step, setStep] = useState<StepId>('basic');
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);   // revisando datos en uso (38)
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const sending = useRef(false);

  const steps = useMemo(() => stepsFor(form), [form]);
  const index = Math.max(0, steps.indexOf(step));
  const minor = isMinor(form);
  const country = form.country;
  // Secciones de campos del paso actual (con empresa, algunos pasos juntan dos)
  const sections = useMemo(() => sectionsOf(step, form), [step, form]);
  const shows = (s: StepId) => sections.includes(s);
  const textKey = stepTextKey(step, form);

  /** Cambia un campo y borra su error. */
  const set = <K extends keyof RegisterForm>(key: K, value: RegisterForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };

  /** Al cambiar el país de residencia se vacían las listas que dependen de él. */
  const setCountry = (c: string) => {
    setForm((f) => {
      if (f.country === c) return f;
      const next = { ...f, country: c as api.Country };
      for (const k of COUNTRY_DEPENDENT) (next as Record<string, unknown>)[k] = '';
      return next;
    });
    setErrors((e) => {
      const next = { ...e, country: undefined };
      for (const k of COUNTRY_DEPENDENT) next[k] = undefined;
      return next;
    });
  };

  /** Texto traducido del error de un campo ('' si no hay). */
  const err = (key: keyof RegisterForm): string => {
    const msg = errors[key];
    if (!msg) return '';
    return msg.startsWith('@') ? t(msg.slice(1)) : translateMessage(msg, t);
  };

  // ---------- Listas con etiquetas en el idioma actual ----------
  const toOptions = useCallback(
    (list: readonly Option[], exclude: readonly string[] = []): ListOption[] =>
      list.filter((o) => !exclude.includes(o.code)).map((o) => ({ value: o.code, label: lang === 'en' ? o.en : o.es })),
    [lang],
  );
  const regionOptions: ListOption[] = useMemo(
    () => (country ? (REGIONS[country] as readonly string[]).map((r) => ({ value: r, label: r })) : []),
    [country],
  );
  const countryOptions = useMemo(
    () => toOptions(COUNTRIES).sort((a, b) => a.label.localeCompare(b.label, lang)),
    [toOptions, lang],
  );

  // ---------- Navegación entre pasos ----------
  // (el ScrollView tiene key={step}: al cambiar de paso se monta de nuevo y empieza arriba)

  const goBack = useCallback(() => {
    if (busy) return;
    if (index > 0) {
      setErrors({});
      setSubmitError(null);
      setStep(steps[index - 1] ?? 'basic');
    }
  }, [busy, index, steps]);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back(); else router.replace('/ingresar');
  }, []);

  /** "Cancelar": confirma antes de borrar lo escrito. */
  const cancel = useCallback(() => {
    if (busy) return;
    Alert.alert(t('register.cancelTitle'), t('register.cancelBody'), [
      { text: t('register.cancelStay'), style: 'cancel' },
      { text: t('register.cancelLeave'), style: 'destructive', onPress: leave },
    ]);
  }, [busy, leave, t]);

  // Botón físico "Atrás" de Android: retrocede un paso; en el primero, pregunta si salir
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (index > 0) goBack(); else cancel();
        return true;
      });
      return () => sub.remove();
    }, [goBack, cancel, index]),
  );

  // Al cambiar de paso, el lector de pantalla anuncia el número y el título
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      `${t('register.stepOf', { current: index + 1, total: steps.length })}. ${t(`register.steps.${textKey}`)}`,
    );
  }, [step, textKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Errores por datos ya en uso en las secciones del paso actual ({} si todo está libre). */
  const takenErrors = async (): Promise<FieldErrors> => {
    const q: Parameters<typeof api.checkSignupTaken>[0] = {};
    if (sections.includes('basic')) q.username = form.username;
    if (sections.includes('personal')) Object.assign(q, { country: form.country, docType: form.docType, docNumber: form.docNumber });
    if (sections.includes('contact')) Object.assign(q, { country: form.country, email: form.email, phone: form.phone });
    if (Object.keys(q).length === 0) return {};
    setChecking(true);
    const r = await api.checkSignupTaken(q);
    setChecking(false);
    if (!r) return {};
    const e: FieldErrors = {};
    if (q.username !== undefined && r.username) e.username = '@errors.usernameTaken';
    if (q.docNumber !== undefined && r.doc) e.docNumber = '@errors.docTaken';
    if (q.email !== undefined && r.email) e.email = '@errors.emailTaken';
    if (q.phone !== undefined && r.phone) e.phone = '@errors.phoneTaken';
    return e;
  };

  const next = async () => {
    if (checking || busy) return;
    const e = validateStep(step, form);
    setErrors(e);
    setSubmitError(null);
    if (Object.keys(e).length > 0) {
      AccessibilityInfo.announceForAccessibility(t('common.errorTitle'));
      return;
    }
    // Migración 38: usuario, documento, correo y celular que ya estén en uso se
    // avisan en el mismo paso, sobre el campo (sin red, sigue y el servidor revisa al final)
    const taken = await takenErrors();
    if (Object.keys(taken).length > 0) {
      setErrors(taken);
      AccessibilityInfo.announceForAccessibility(t('common.errorTitle'));
      return;
    }
    if (index < steps.length - 1) {
      setStep(steps[index + 1] ?? 'terms');
      return;
    }
    // Último paso: se revalidan TODOS los pasos (por si algo cambió al volver atrás)
    for (const s of steps) {
      const se = validateStep(s, form);
      if (Object.keys(se).length > 0) { setErrors(se); setStep(s); return; }
    }
    await submit();
  };

  const submit = async () => {
    if (sending.current) return;   // sin doble envío
    sending.current = true;
    setBusy(true);
    setSubmitError(null);
    try {
      const { needsConfirmation: confirm } = await api.signUp(toSignUpInput(form));
      if (confirm) setNeedsConfirmation(true);
      // Si Supabase ya abrió la sesión, las rutas protegidas llevan a "inicio"
    } catch (e) {
      setSubmitError(e);
      setBusy(false);
      sending.current = false;
    }
  };

  // ---------- Correo de confirmación (si algún día se activa "Confirm email") ----------
  if (needsConfirmation) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + spacing.xl }]}>
        <StatusBar style="light" />
        <View style={styles.inner}>
          <Text style={styles.subtitle} accessibilityRole="header">{t('register.done.confirmTitle')}</Text>
          <EntryNotice text={t('register.done.confirmBody')} />
          <Button square label={t('register.done.goLogin')} onPress={() => router.replace('/ingresar')} />
        </View>
      </View>
    );
  }

  const isLast = index === steps.length - 1;
  const placeholder = t('register.selectPlaceholder');
  const ssnNote = t('register.personal.ssnNote');
  const phoneHint = country === 'US' ? t('register.contact.phoneHintUS') : t('register.contact.phoneHintCO');
  const postalHint = country === 'US' ? t('register.contact.postalHintUS') : t('register.contact.postalHintCO');
  const isUS = country === 'US';

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {/* ---------- Encabezado: título del paso y "Cancelar" ---------- */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <View style={[styles.inner, styles.headerRow]}>
          <Logo size={32} showName={false} />
          <Text style={styles.stepTitle} accessibilityRole="header" numberOfLines={2}>
            {t(`register.steps.${textKey}`)}
          </Text>
          <TextLink label={t('register.cancel')} a11y={t('register.cancelA11y')} onPress={cancel} disabled={busy} />
        </View>
        <View style={[styles.inner, styles.progress]}>
          <StepSegments current={index + 1} total={steps.length} />
          {index === 0 ? <SimulatorNote tone="dark" /> : null}
          <Text style={styles.stepOf} importantForAccessibility="no">
            {t('register.stepOf', { current: index + 1, total: steps.length })}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          key={step}
          style={styles.flex}
          contentContainerStyle={[styles.scroll, { paddingBottom: spacing.xxl + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View style={styles.inner}>
            <Text style={styles.subtitle}>{t(`register.subtitles.${textKey}`)}</Text>
            <Text style={styles.help}>{t(`register.helps.${textKey}`)}</Text>

            {/* ---------- 1. Información básica: tipo de cuenta y usuario ---------- */}
            {shows('basic') ? (
              <>
                <RadioList
                  label={t('register.basic.accountType')}
                  hint={t('register.basic.minorHint')}
                  value={form.profileType}
                  onChange={(v) => set('profileType', v as api.ProfileType)}
                  error={err('profileType')}
                  options={PROFILE_TYPES.map((p: { value: string }) => ({
                    value: p.value,
                    label: t(`profileTypes.${p.value}.label`),
                    description: t(`profileTypes.${p.value}.accounts`),
                  }))}
                />
                <UnderlineField
                  label={t('register.basic.username')}
                  value={form.username}
                  onChangeText={(v) => set('username', v)}
                  error={err('username')}
                  hints={[
                    t('register.basic.usernameRule1'), t('register.basic.usernameRule2'),
                    t('register.basic.usernameRule3'), t('register.basic.usernameRule4'),
                  ]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username-new"
                  textContentType="username"
                  maxLength={32}
                />
                <Text style={styles.note}>{t('register.basic.passwordLater')}</Text>
              </>
            ) : null}

            {/* ---------- 2. Datos personales ---------- */}
            {shows('personal') ? (
              <>
                {sections.length > 1 ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('register.steps.personal')}</Text> : null}
                <UnderlineField
                  label={t('register.personal.firstName')}
                  value={form.firstName}
                  onChangeText={(v) => set('firstName', v)}
                  error={err('firstName')}
                  autoCapitalize="words"
                  autoComplete="name-given"
                  textContentType="givenName"
                  maxLength={60}
                />
                <UnderlineField
                  label={t('register.personal.middleName')}
                  optional
                  value={form.middleName}
                  onChangeText={(v) => set('middleName', v)}
                  error={err('middleName')}
                  autoCapitalize="words"
                  autoComplete="name-middle"
                  textContentType="middleName"
                  maxLength={60}
                />
                <UnderlineField
                  label={t('register.personal.lastName')}
                  hints={[t('register.personal.namesHint')]}
                  value={form.lastName}
                  onChangeText={(v) => set('lastName', v)}
                  error={err('lastName')}
                  autoCapitalize="words"
                  autoComplete="name-family"
                  textContentType="familyName"
                  maxLength={60}
                />
                <DateField
                  tone="dark"
                  label={t('register.personal.birthDate')}
                  hint={t('register.personal.birthDateHint')}
                  value={form.birthDate}
                  onChange={(v) => set('birthDate', v)}
                  error={err('birthDate')}
                  defaultDate={yearsAgo(20)}
                  maximumDate={new Date()}
                  minimumDate={yearsAgo(120)}
                />
                {minor && !errors.birthDate ? <EntryNotice text={t('register.personal.minorNotice')} /> : null}
                <ListSelectField
                  label={t('register.personal.citizenship')}
                  hints={[t('register.personal.citizenshipHint')]}
                  placeholder={placeholder}
                  value={form.citizenship}
                  options={countryOptions}
                  onChange={(v) => set('citizenship', v)}
                  error={err('citizenship')}
                  searchable
                />
                <RadioList
                  label={t('register.personal.country')}
                  value={country}
                  onChange={setCountry}
                  error={err('country')}
                  options={[
                    { value: 'CO', label: t('countries.CO') },
                    { value: 'US', label: t('countries.US') },
                  ]}
                />
                {country ? (
                  <>
                    <ListSelectField
                      label={t('register.personal.docType')}
                      placeholder={placeholder}
                      value={form.docType}
                      options={docTypesFor(country).map((d: { value: string }) => ({ value: d.value, label: t(`docTypes.${d.value}`) }))}
                      onChange={(v) => set('docType', v)}
                      error={err('docType')}
                    />
                    <UnderlineField
                      label={t('register.personal.docNumber')}
                      hints={[ssnNote]}
                      value={form.docNumber}
                      onChangeText={(v) => set('docNumber', v)}
                      error={err('docNumber')}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      maxLength={30}
                    />
                  </>
                ) : null}
              </>
            ) : null}

            {/* ---------- 3. Contacto y dirección ---------- */}
            {shows('contact') ? (
              <>
                <UnderlineField
                  label={t('register.contact.phone')}
                  hints={[phoneHint]}
                  value={form.phone}
                  onChangeText={(v) => set('phone', v)}
                  error={err('phone')}
                  keyboardType="phone-pad"
                  autoComplete="tel"
                  textContentType="telephoneNumber"
                  maxLength={30}
                />
                <UnderlineField
                  label={t('register.contact.email')}
                  hints={[t('register.contact.emailHint')]}
                  value={form.email}
                  onChangeText={(v) => set('email', v)}
                  error={err('email')}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  maxLength={254}
                />
                <UnderlineField
                  label={t('register.contact.address')}
                  hints={[t('register.contact.addressHint')]}
                  value={form.address}
                  onChangeText={(v) => set('address', v)}
                  error={err('address')}
                  autoComplete="street-address"
                  textContentType="fullStreetAddress"
                  maxLength={140}
                />
                <ListSelectField
                  label={isUS ? t('register.contact.regionUS') : t('register.contact.regionCO')}
                  placeholder={placeholder}
                  value={form.region}
                  options={regionOptions}
                  onChange={(v) => { if (v !== form.region) { set('region', v); set('city', ''); } }}
                  error={err('region')}
                  searchable
                />
                {/* Primero el departamento/estado; la ciudad sale de su lista */}
                <CityField
                  label={t('register.contact.city')}
                  country={country}
                  region={form.region}
                  value={form.city}
                  onChange={(v) => set('city', v)}
                  error={err('city')}
                  regionFirst={isUS ? t('register.city.stateFirst') : t('register.city.departmentFirst')}
                />
                <UnderlineField
                  label={t('register.contact.postalCode')}
                  hints={[postalHint, ssnNote]}
                  value={form.postalCode}
                  onChangeText={(v) => set('postalCode', v)}
                  error={err('postalCode')}
                  keyboardType="numbers-and-punctuation"
                  autoComplete="postal-code"
                  textContentType="postalCode"
                  maxLength={10}
                />
              </>
            ) : null}

            {/* ---------- 4. Información laboral y financiera (listas cerradas) ---------- */}
            {shows('work') ? (
              <>
                <ListSelectField
                  label={t('register.work.occupation')}
                  placeholder={placeholder}
                  value={form.occupation}
                  options={toOptions(OCCUPATIONS)}
                  onChange={(v) => set('occupation', v)}
                  error={err('occupation')}
                  searchable
                />
                <ListSelectField
                  label={t('register.work.employment')}
                  placeholder={placeholder}
                  value={form.employmentStatus}
                  // Un menor no puede elegir Empresario ni Pensionado (regla del servidor)
                  options={toOptions(EMPLOYMENT_STATUSES, minor ? MINOR_BLOCKED_EMPLOYMENT : [])}
                  onChange={(v) => set('employmentStatus', v)}
                  error={err('employmentStatus')}
                />
                <ListSelectField
                  label={t('register.work.income')}
                  hints={[isUS ? t('register.work.incomeHintUS') : t('register.work.incomeHintCO')]}
                  placeholder={placeholder}
                  value={form.annualIncome}
                  options={country ? toOptions(INCOME_RANGES[country]) : []}
                  onChange={(v) => set('annualIncome', v)}
                  error={err('annualIncome')}
                />
                <ListSelectField
                  label={t('register.work.funds')}
                  placeholder={placeholder}
                  value={form.sourceOfFunds}
                  options={toOptions(FUNDS_SOURCES, minor ? MINOR_BLOCKED_FUNDS : [])}
                  onChange={(v) => set('sourceOfFunds', v)}
                  error={err('sourceOfFunds')}
                />
              </>
            ) : null}

            {/* ---------- 5a. Acudiente (solo menores de edad) ---------- */}
            {shows('guardian') ? (
              <>
                <UnderlineField
                  label={t('register.guardian.name')}
                  value={form.gName}
                  onChangeText={(v) => set('gName', v)}
                  error={err('gName')}
                  autoCapitalize="words"
                  maxLength={100}
                />
                <RadioList
                  label={t('register.guardian.relationship')}
                  value={form.gRelationship}
                  onChange={(v) => set('gRelationship', v)}
                  error={err('gRelationship')}
                  options={GUARDIAN_RELATIONSHIPS.map((r: { value: string }) => ({ value: r.value, label: t(`relationships.${r.value}`) }))}
                />
                <ListSelectField
                  label={t('register.guardian.docType')}
                  placeholder={placeholder}
                  value={form.gDocType}
                  options={(country ? GUARDIAN_DOC_TYPES[country] : []).map((d: { value: string }) => ({
                    value: d.value, label: t(`docTypes.${d.value}`),
                  }))}
                  onChange={(v) => set('gDocType', v)}
                  error={err('gDocType')}
                />
                <UnderlineField
                  label={t('register.guardian.docNumber')}
                  hints={[ssnNote]}
                  value={form.gDocNumber}
                  onChangeText={(v) => set('gDocNumber', v)}
                  error={err('gDocNumber')}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={30}
                />
                <DateField
                  tone="dark"
                  label={t('register.guardian.birthDate')}
                  value={form.gBirthDate}
                  onChange={(v) => set('gBirthDate', v)}
                  error={err('gBirthDate')}
                  defaultDate={yearsAgo(40)}
                  maximumDate={yearsAgo(18)}
                  minimumDate={yearsAgo(120)}
                />
                <UnderlineField
                  label={t('register.guardian.phone')}
                  hints={[phoneHint]}
                  value={form.gPhone}
                  onChangeText={(v) => set('gPhone', v)}
                  error={err('gPhone')}
                  keyboardType="phone-pad"
                  maxLength={30}
                />
                <UnderlineField
                  label={t('register.guardian.email')}
                  value={form.gEmail}
                  onChangeText={(v) => set('gEmail', v)}
                  error={err('gEmail')}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={254}
                />
                {/* Autoriza el registro del menor Y el tratamiento de los datos propios del acudiente (Ley 1581) */}
                <Checkbox
                  tone="dark"
                  label={t('register.guardian.authorize')}
                  checked={form.gAuthorized}
                  onChange={(v) => set('gAuthorized', v)}
                  error={err('gAuthorized')}
                />
              </>
            ) : null}

            {/* ---------- 5b. Datos de la empresa ---------- */}
            {shows('company') ? (
              <>
                <UnderlineField
                  label={t('register.company.legalName')}
                  value={form.legalName}
                  onChangeText={(v) => set('legalName', v)}
                  error={err('legalName')}
                  autoCapitalize="words"
                  maxLength={140}
                />
                <UnderlineField
                  label={t('register.company.dba')}
                  optional
                  value={form.dba}
                  onChangeText={(v) => set('dba', v)}
                  error={err('dba')}
                  autoCapitalize="words"
                  maxLength={140}
                />
                <UnderlineField
                  label={taxIdTypeFor(country) === 'EIN' ? t('register.company.taxIdEIN') : t('register.company.taxIdNIT')}
                  hints={[taxIdTypeFor(country) === 'EIN' ? t('register.company.taxIdHintEIN') : t('register.company.taxIdHintNIT')]}
                  value={form.taxId}
                  onChangeText={(v) => set('taxId', v)}
                  error={err('taxId')}
                  keyboardType="numbers-and-punctuation"
                  autoCorrect={false}
                  maxLength={25}
                />
                <ListSelectField
                  label={t('register.company.entityType')}
                  placeholder={placeholder}
                  value={form.entityType}
                  options={country ? toOptions(ENTITY_TYPES[country]) : []}
                  onChange={(v) => set('entityType', v)}
                  error={err('entityType')}
                />
                <DateField
                  tone="dark"
                  label={t('register.company.formationDate')}
                  value={form.formationDate}
                  onChange={(v) => set('formationDate', v)}
                  error={err('formationDate')}
                  defaultDate={yearsAgo(5)}
                  maximumDate={new Date()}
                  minimumDate={new Date(1800, 0, 1)}
                />
                <ListSelectField
                  label={isUS ? t('register.company.formationRegionUS') : t('register.company.formationRegionCO')}
                  placeholder={placeholder}
                  value={form.formationRegion}
                  options={regionOptions}
                  onChange={(v) => set('formationRegion', v)}
                  error={err('formationRegion')}
                  searchable
                />
                <ListSelectField
                  label={t('register.company.industry')}
                  placeholder={placeholder}
                  value={form.industry}
                  options={toOptions(INDUSTRIES)}
                  onChange={(v) => set('industry', v)}
                  error={err('industry')}
                  searchable
                />
                <UnderlineField
                  label={t('register.company.description')}
                  hints={[t('register.company.descriptionHint')]}
                  value={form.description}
                  onChangeText={(v) => set('description', v)}
                  error={err('description')}
                  multiline
                  maxLength={320}
                />
                <ListSelectField
                  label={t('register.company.revenue')}
                  hints={[isUS ? t('register.work.incomeHintUS') : t('register.work.incomeHintCO')]}
                  placeholder={placeholder}
                  value={form.annualRevenue}
                  options={country ? toOptions(REVENUE_RANGES[country]) : []}
                  onChange={(v) => set('annualRevenue', v)}
                  error={err('annualRevenue')}
                />
              </>
            ) : null}

            {/* ---------- 5c. Contacto de la empresa ---------- */}
            {shows('companyContact') ? (
              <>
                <UnderlineField
                  label={t('register.companyContact.phone')}
                  hints={[phoneHint]}
                  value={form.businessPhone}
                  onChangeText={(v) => set('businessPhone', v)}
                  error={err('businessPhone')}
                  keyboardType="phone-pad"
                  maxLength={30}
                />
                <UnderlineField
                  label={t('register.companyContact.email')}
                  value={form.businessEmail}
                  onChangeText={(v) => set('businessEmail', v)}
                  error={err('businessEmail')}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={254}
                />
                <UnderlineField
                  label={t('register.companyContact.address')}
                  value={form.businessAddress}
                  onChangeText={(v) => set('businessAddress', v)}
                  error={err('businessAddress')}
                  maxLength={140}
                />
                <ListSelectField
                  label={isUS ? t('register.companyContact.regionUS') : t('register.companyContact.regionCO')}
                  placeholder={placeholder}
                  value={form.businessRegion}
                  options={regionOptions}
                  onChange={(v) => { if (v !== form.businessRegion) { set('businessRegion', v); set('businessCity', ''); } }}
                  error={err('businessRegion')}
                  searchable
                />
                <CityField
                  label={t('register.companyContact.city')}
                  country={country}
                  region={form.businessRegion}
                  value={form.businessCity}
                  onChange={(v) => set('businessCity', v)}
                  error={err('businessCity')}
                  regionFirst={isUS ? t('register.city.stateFirst') : t('register.city.departmentFirst')}
                />
                <UnderlineField
                  label={t('register.companyContact.postalCode')}
                  hints={[postalHint]}
                  value={form.businessPostalCode}
                  onChangeText={(v) => set('businessPostalCode', v)}
                  error={err('businessPostalCode')}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                />
                <UnderlineField
                  label={t('register.companyContact.website')}
                  optional
                  hints={[t('register.companyContact.websiteHint')]}
                  value={form.website}
                  onChangeText={(v) => set('website', v)}
                  error={err('website')}
                  keyboardType="url"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="URL"
                  maxLength={200}
                />
              </>
            ) : null}

            {/* ---------- 5d. Relación con la empresa ---------- */}
            {shows('relation') ? (
              <>
                {sections.length > 1 ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('register.steps.relation')}</Text> : null}
                <RadioList
                  label={t('register.relation.role')}
                  value={form.role}
                  onChange={(v) => {
                    set('role', v);
                    // La regla del porcentaje depende del rol: se vuelve a revisar al avanzar
                    setErrors((e) => ({ ...e, ownership: undefined }));
                  }}
                  error={err('role')}
                  options={toOptions(BUSINESS_ROLES)}
                />
                <UnderlineField
                  label={t('register.relation.position')}
                  hints={[t('register.relation.positionHint')]}
                  value={form.position}
                  onChangeText={(v) => set('position', v)}
                  error={err('position')}
                  autoCapitalize="sentences"
                  textContentType="jobTitle"
                  maxLength={60}
                />
                <UnderlineField
                  label={t('register.relation.ownership')}
                  hints={[t('register.relation.ownershipRule1'), t('register.relation.ownershipRule2')]}
                  value={form.ownership}
                  onChangeText={(v) => set('ownership', v)}
                  error={err('ownership')}
                  keyboardType="decimal-pad"
                  maxLength={6}
                  trailing={<Text style={styles.suffix} importantForAccessibility="no">%</Text>}
                />
                <Checkbox
                  tone="dark"
                  label={t('register.relation.authorize')}
                  checked={form.businessAuthorized}
                  onChange={(v) => set('businessAuthorized', v)}
                  error={err('businessAuthorized')}
                />
              </>
            ) : null}

            {/* ---------- 6. Acceso: contraseña ---------- */}
            {shows('access') ? (
              <>
                <UnderlineField
                  label={t('register.access.password')}
                  hints={[t('register.access.passwordRule1'), t('register.access.passwordRule2')]}
                  value={form.password}
                  onChangeText={(v) => set('password', v)}
                  error={err('password')}
                  password
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  maxLength={72}
                />
                <UnderlineField
                  label={t('register.access.confirm')}
                  value={form.confirm}
                  onChangeText={(v) => set('confirm', v)}
                  error={err('confirm')}
                  password
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  maxLength={72}
                />
              </>
            ) : null}

            {/* ---------- 7. Términos ---------- */}
            {shows('terms') ? (
              <>
                {sections.length > 1 ? <Text style={styles.sectionTitle} accessibilityRole="header">{t('register.steps.terms')}</Text> : null}
                <Checkbox
                  tone="dark"
                  label={t('register.terms.accept')}
                  checked={form.terms}
                  onChange={(v) => set('terms', v)}
                  error={err('terms')}
                />
                <TextLink label={t('register.terms.readTerms')} onPress={() => router.push('/terminos')} />
              </>
            ) : null}

            {submitError ? <EntryNotice kind="error" text={errorText(submitError, t)} /> : null}

            <View style={styles.actions}>
              <Button
                square
                label={isLast ? t('register.submit') : t('register.next')}
                loadingLabel={checking ? t('register.checking') : t('register.submitting')}
                loading={busy || checking}
                onPress={() => { next().catch(() => {}); }}
              />
              {index > 0 ? (
                <TextLink label={t('register.back')} a11y={t('register.backA11y')} onPress={goBack} disabled={busy} />
              ) : null}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: entry.bottomBg },
  flex: { flex: 1 },
  inner: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 20 },
  // Encabezado: título del paso a la izquierda, "Cancelar" a la derecha
  header: { backgroundColor: entry.header, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: entry.panelBorder },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  stepTitle: { flex: 1, fontFamily: fonts.bold, fontSize: registerType.stepTitle, color: entry.white },
  progress: { gap: spacing.xs },
  stepOf: { fontFamily: fonts.regular, fontSize: registerType.bullet, color: entry.info },
  scroll: { flexGrow: 1, paddingTop: spacing.xl },
  // "Empecemos": título grande del paso
  subtitle: { fontFamily: fonts.bold, fontSize: registerType.subtitle, lineHeight: 32, color: entry.white, marginBottom: spacing.sm },
  help: { fontFamily: fonts.regular, fontSize: registerType.help, lineHeight: 22, color: entry.info, marginBottom: spacing.xl },
  sectionTitle: { fontFamily: fonts.bold, fontSize: registerType.help + 2, color: entry.white, marginTop: spacing.lg, marginBottom: spacing.md },
  note: { fontFamily: fonts.regular, fontSize: registerType.bullet, lineHeight: 20, color: entry.info, marginBottom: spacing.md },
  suffix: { fontFamily: fonts.semibold, fontSize: registerType.help, color: entry.info, paddingLeft: spacing.sm },
  actions: { gap: spacing.sm, marginTop: spacing.lg },
  link: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.sm },
  linkText: { fontFamily: fonts.regular, fontSize: registerType.cancel, color: entry.link, textDecorationLine: 'underline', textAlign: 'center' },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
});
