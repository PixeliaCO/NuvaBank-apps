// =============================================================
// Global Bank · screens/MyDetailsScreen.tsx  (ruta "/mis-datos", V2.15.0 · 35)
// "Mis datos": el cliente actualiza, como en un banco real,
//  - su contacto: dirección, ciudad, departamento o estado, código postal y
//    celular (de su país);
//  - su perfil financiero: ocupación, situación laboral y origen de los
//    fondos (un menor no elige empresario/pensionado ni negocio/pensión);
//  - y, si tiene empresa, el contacto y la actividad de la empresa.
// NO se cambian aquí (los cambia el banco): el nombre (A1), el documento, el
// país (eso es "Cambiar de país"), la ciudadanía, la razón social, el NIT/EIN,
// el tipo de sociedad y quién la representa.
// Solo se envía lo que cambió (actualizar_mis_datos / actualizar_datos_empresa);
// las validaciones son las de shared/validation.js y el servidor manda.
// (Los rangos de ingresos anuales no se piden aquí: el crédito pide los
// ingresos actuales; decisión del cliente del 14 nov 2026.)
// =============================================================

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  EMPLOYMENT_STATUSES, FUNDS_SOURCES, INDUSTRIES, MINOR_BLOCKED_EMPLOYMENT, MINOR_BLOCKED_FUNDS, OCCUPATIONS, REGIONS,
  validateAddress, validateBusinessAddress, validateBusinessCity, validateBusinessDescription, validateBusinessEmail,
  validateBusinessPhone, validateBusinessPostalCode, validateBusinessRegion, validateCity, validateDba,
  validateEmploymentStatus, validateIndustry, validateOccupation, validatePhone, validatePostalCode, validateRegion,
  validateSourceOfFunds, validateWebsite,
} from '../../shared/validation.js';
import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import SelectField from '../components/SelectField';
import { ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { BUSINESS_FIELDS, changedFields, MY_FIELDS } from '../lib/api/profilePayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

type Option = { code: string; es: string; en: string };
type Values = Record<string, string>;

export default function MyDetailsScreen() {
  const router = useRouter();
  const { t, lang } = useI18n();
  const bank = useBank();
  const { profile } = bank;
  const country = profile?.country ?? 'CO';
  const minor = profile?.isMinor === true;

  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [mine, setMine] = useState<Values>({});
  const [mineOrig, setMineOrig] = useState<Values>({});
  const [biz, setBiz] = useState<Values | null>(null);
  const [bizOrig, setBizOrig] = useState<Values | null>(null);
  const [errors, setErrors] = useState<Values>({});
  const [busy, setBusy] = useState<'' | 'mine' | 'biz' | 'all'>('');
  const [saveError, setSaveError] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const [m, b] = await Promise.all([api.getMyDetails(), api.getMyBusiness()]);
      if (!mounted.current) return;
      setMine(m); setMineOrig(m); setBiz(b); setBizOrig(b);
      setState('ready');
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (mounted.current) { setLoadError(err); setState('error'); }
    }
  }, [bank]);
  useEffect(() => { load().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const opts = (list: readonly Option[], exclude: readonly string[] = []) =>
    list.filter((o) => !exclude.includes(o.code)).map((o) => ({ value: o.code, label: lang === 'en' ? o.en : o.es }));
  const setM = (k: string, v: string) => { touchActivity(); setMine((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); setNotice(''); setSaveError(null); };
  const setB = (k: string, v: string) => { touchActivity(); setBiz((x) => (x ? { ...x, [k]: v } : x)); setErrors((e) => ({ ...e, [k]: '' })); setNotice(''); setSaveError(null); };

  /**
   * Lo que cambió en un bloque (propio o de la empresa) y sus errores de forma,
   * con las validaciones de shared/ (mismos mensajes del servidor).
   */
  const prepare = (which: 'mine' | 'biz') => {
    const before = which === 'mine' ? mineOrig : bizOrig ?? {};
    const after = which === 'mine' ? mine : biz ?? {};
    const fields = which === 'mine' ? MY_FIELDS : BUSINESS_FIELDS;
    const p = changedFields(before, after, fields);
    const check: Record<string, () => string> = which === 'mine' ? {
      address: () => validateAddress(p.address), city: () => validateCity(p.city), region: () => validateRegion(country, p.region),
      postal_code: () => validatePostalCode(country, p.postal_code), phone: () => validatePhone(country, p.phone),
      occupation: () => validateOccupation(p.occupation), employment_status: () => validateEmploymentStatus(p.employment_status, minor),
      source_of_funds: () => validateSourceOfFunds(p.source_of_funds, minor),
    } : {
      dba: () => validateDba(p.dba), industry: () => validateIndustry(p.industry), description: () => validateBusinessDescription(p.description),
      business_phone: () => validateBusinessPhone(country, p.business_phone), business_email: () => validateBusinessEmail(p.business_email),
      business_address: () => validateBusinessAddress(p.business_address), business_city: () => validateBusinessCity(p.business_city),
      business_region: () => validateBusinessRegion(country, p.business_region),
      business_postal_code: () => validateBusinessPostalCode(country, p.business_postal_code), website: () => validateWebsite(p.website),
    };
    const e: Values = {};
    for (const k of Object.keys(p)) { const msg = check[k]?.() ?? ''; if (msg) e[k] = translateMessage(msg, t); }
    return { p, e, changed: Object.keys(p).length > 0, invalid: Object.values(e).some(Boolean) };
  };

  const send = (which: 'mine' | 'biz', p: Record<string, string>) =>
    (which === 'mine' ? api.updateMyDetails(p) : api.updateBusinessDetails(p));

  /** Guarda lo que cambió en un bloque y se queda en la pantalla. */
  const save = async (which: 'mine' | 'biz') => {
    if (busy) return;
    const { p, e, changed, invalid } = prepare(which);
    if (!changed) { setNotice(t('details.noChanges')); return; }
    setErrors(e);
    if (invalid) return;
    setBusy(which);
    setSaveError(null);
    try {
      const r = await send(which, p);
      if (!mounted.current) return;
      setNotice(r.duplicate ? t('details.noChanges') : t('details.saved'));
      await load();
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (mounted.current) setSaveError(err);
    } finally {
      if (mounted.current) setBusy('');
    }
  };

  /**
   * "Guardar todo y volver al inicio": valida los dos bloques; si algo está mal
   * no guarda nada y se queda. Guarda lo que cambió (personal y empresa) y,
   * si todo salió bien, vuelve a Inicio. Sin cambios, vuelve directamente.
   */
  const saveAll = async () => {
    if (busy) return;
    touchActivity();
    const parts = [prepare('mine'), ...(biz ? [prepare('biz')] : [])];
    const e = Object.assign({}, ...parts.map((x) => x.e)) as Values;
    setErrors(e);
    setNotice('');
    setSaveError(null);
    if (parts.some((x) => x.invalid)) return;
    setBusy('all');
    let savedSome = false;
    try {
      for (const [i, part] of parts.entries()) {
        if (!part.changed) continue;
        await send(i === 0 ? 'mine' : 'biz', part.p);
        savedSome = true;
      }
      if (!mounted.current) return;
      router.replace('/');
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      setSaveError(err);
      // Si el primer bloque sí quedó guardado, se recarga para no volver a enviarlo
      if (savedSome) await load().catch(() => {});
    } finally {
      if (mounted.current) setBusy('');
    }
  };

  const field = (k: string, label: string, extra: Partial<React.ComponentProps<typeof TextField>> = {}, b = false) => (
    <TextField
      label={label}
      value={(b ? biz?.[k] : mine[k]) ?? ''}
      onChangeText={(v) => (b ? setB(k, v) : setM(k, v))}
      error={errors[k] ?? ''}
      editable={!busy}
      {...extra}
    />
  );

  let body;
  if (state === 'error') {
    body = <ErrorState message={errorText(loadError, t)} onRetry={() => { load().catch(() => {}); }} />;
  } else if (state !== 'ready' || !profile) {
    body = <LoadingState />;
  } else {
    const regions = REGIONS[country] as readonly string[];
    body = (
      <>
        <Notice kind="info" text={t('details.intro')} />
        {notice ? <Notice kind="success" text={notice} /> : null}
        {saveError ? <Notice kind="error" text={errorText(saveError, t)} /> : null}

        <View style={styles.box}>
          <Text style={styles.title} accessibilityRole="header">{t('details.contactTitle')}</Text>
          {field('address', t('country.address'), { maxLength: 120 })}
          {field('city', t('country.city'), { maxLength: 60, autoCapitalize: 'words' })}
          <SelectField
            label={country === 'US' ? t('register.contact.regionUS') : t('register.contact.regionCO')}
            placeholder={t('country.choose')}
            value={mine.region ?? ''}
            options={regions}
            onChange={(v) => setM('region', v)}
            error={errors.region}
          />
          {field('postal_code', t('country.postalCode'), { maxLength: 10, autoCapitalize: 'none' })}
          {field('phone', t('details.phone'), { keyboardType: 'phone-pad', maxLength: 20 })}

          <Text style={styles.title} accessibilityRole="header">{t('details.financialTitle')}</Text>
          <SelectField label={t('details.occupation')} placeholder={t('country.choose')} value={mine.occupation ?? ''}
            options={opts(OCCUPATIONS as Option[])} onChange={(v) => setM('occupation', v)} error={errors.occupation} />
          <SelectField label={t('details.employment')} placeholder={t('country.choose')} value={mine.employment_status ?? ''}
            options={opts(EMPLOYMENT_STATUSES as Option[], minor ? MINOR_BLOCKED_EMPLOYMENT as string[] : [])}
            onChange={(v) => setM('employment_status', v)} error={errors.employment_status} />
          <SelectField label={t('details.funds')} placeholder={t('country.choose')} value={mine.source_of_funds ?? ''}
            options={opts(FUNDS_SOURCES as Option[], minor ? MINOR_BLOCKED_FUNDS as string[] : [])}
            onChange={(v) => setM('source_of_funds', v)} error={errors.source_of_funds} />
          <Button label={t('details.save')} loadingLabel={t('details.saving')} loading={busy === 'mine'} disabled={!!busy}
            onPress={() => { save('mine').catch(() => {}); }} />
        </View>

        {biz ? (
          <View style={styles.box}>
            <Text style={styles.title} accessibilityRole="header">{t('details.businessTitle')}</Text>
            <Text style={styles.help}>{t('details.businessNote')}</Text>
            {field('dba', t('details.dba'), { maxLength: 120, optional: true }, true)}
            <SelectField label={t('details.industry')} placeholder={t('country.choose')} value={biz.industry ?? ''}
              options={opts(INDUSTRIES as Option[])} onChange={(v) => setB('industry', v)} error={errors.industry} />
            {field('description', t('details.description'), { maxLength: 300, multiline: true }, true)}
            {field('business_phone', t('details.businessPhone'), { keyboardType: 'phone-pad', maxLength: 20 }, true)}
            {field('business_email', t('details.businessEmail'), { keyboardType: 'email-address', autoCapitalize: 'none', maxLength: 254 }, true)}
            {field('business_address', t('country.address'), { maxLength: 120 }, true)}
            {field('business_city', t('country.city'), { maxLength: 60, autoCapitalize: 'words' }, true)}
            <SelectField
              label={country === 'US' ? t('register.contact.regionUS') : t('register.contact.regionCO')}
              placeholder={t('country.choose')}
              value={biz.business_region ?? ''}
              options={regions}
              onChange={(v) => setB('business_region', v)}
              error={errors.business_region}
            />
            {field('business_postal_code', t('country.postalCode'), { maxLength: 10, autoCapitalize: 'none' }, true)}
            {field('website', t('details.website'), { keyboardType: 'url', autoCapitalize: 'none', maxLength: 200, optional: true }, true)}
            <Button label={t('details.saveBusiness')} loadingLabel={t('details.saving')} loading={busy === 'biz'} disabled={!!busy}
              onPress={() => { save('biz').catch(() => {}); }} />
          </View>
        ) : null}

        {/* Guarda los dos bloques de una vez y vuelve a Inicio */}
        <View style={styles.saveAll}>
          <Button label={t('details.saveAll')} loadingLabel={t('details.saving')} loading={busy === 'all'} disabled={!!busy}
            onPress={() => { saveAll().catch(() => {}); }} />
        </View>
      </>
    );
  }

  return (
    <AppScreen
      section={t('tabs.profile')}
      title={t('details.title')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/mi-perfil'))}
    >
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.md, marginTop: spacing.sm },
  saveAll: { marginBottom: spacing.lg },
  help: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.md, lineHeight: 20 },
});
