// =============================================================
// GlobitiFib · screens/NoEmailAccessScreen.tsx  (ruta "/sin-acceso-correo", sin sesión)
// "¿Ya no tienes acceso a tu correo?" (migración 74, 1 dic 2026): para quien
// escribió mal su correo al registrarse (o lo perdió) y no puede recuperar la
// contraseña. Pide los datos con los que el banco verifica que es la persona:
// país, tipo y número de documento, nombre, celular, el correo correcto
// (opcional) y qué pasó. El servidor responde SIEMPRE con un radicado SA-…,
// exista o no un cliente con ese documento (no revela quién está registrado).
// El banco la revisa en el panel ("Acceso sin correo"), verifica la identidad,
// corrige el correo y avisa por el celular.
// =============================================================

import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { cleanName, docTypesFor, validateDoc, validateEmail, validatePhone } from '../../shared/validation.js';
import Button from '../components/Button';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import Screen from '../components/Screen';
import SelectField from '../components/SelectField';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, spacing, fonts } from '../theme';

type Field = 'country' | 'docType' | 'docNumber' | 'fullName' | 'phone' | 'newEmail' | 'message';

export default function NoEmailAccessScreen() {
  const { t } = useI18n();
  const [country, setCountry] = useState('');
  const [docType, setDocType] = useState('');
  const [docNumber, setDocNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  // Se guarda el error (no el texto) para traducirlo si cambia el idioma
  const [formError, setFormError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [radicado, setRadicado] = useState('');
  const sending = useRef(false);

  /** Validación antes de enviar (la que manda es la del servidor). */
  const validate = (): Partial<Record<Field, string>> => {
    const e: Partial<Record<Field, string>> = {};
    if (!country) e.country = 'Elige tu país.';
    else {
      const d = validateDoc(country, docType, docNumber);
      if (d) e[docType ? 'docNumber' : 'docType'] = d;
      const p = validatePhone(country, phone);
      if (p) e.phone = p;
    }
    const n = cleanName(fullName).length;
    if (n < 3 || n > 80) e.fullName = 'Escribe tu nombre completo.';
    if (newEmail.trim()) {
      const m = validateEmail(newEmail);
      if (m) e.newEmail = m;
    }
    const len = message.trim().length;
    if (len < 10 || len > 1000) e.message = 'Cuéntanos qué pasó (de 10 a 1000 caracteres).';
    return e;
  };

  const submit = async () => {
    if (sending.current) return;
    const e = validate();
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length > 0) return;
    sending.current = true;
    setBusy(true);
    try {
      setRadicado(await api.requestAccessHelp({ country, docType, docNumber, fullName, phone, newEmail, message }));
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
      sending.current = false;
    }
  };

  const err = (f: Field) => (errors[f] ? translateMessage(errors[f] as string, t) : '');
  const onCountry = (v: string) => { if (!busy) { setCountry(v); setDocType(''); setErrors({}); } };

  if (radicado) {
    return (
      <Screen onBack={() => router.replace('/ingresar')} showLanguage>
        <Text style={styles.title} accessibilityRole="header">{t('noEmail.sentTitle')}</Text>
        <Notice kind="success" text={t('noEmail.sent', { radicado })} />
        <Text style={styles.subtitle}>{t('noEmail.next')}</Text>
        <Button label={t('forgot.backToLogin')} onPress={() => router.replace('/ingresar')} />
      </Screen>
    );
  }

  return (
    <Screen onBack={() => router.back()} showLanguage>
      <Text style={styles.title} accessibilityRole="header">{t('noEmail.title')}</Text>
      <Text style={styles.subtitle}>{t('noEmail.subtitle')}</Text>
      <Notice kind="error" text={formError ? errorText(formError, t) : ''} />

      <ChoiceGroup
        label={t('noEmail.country')}
        value={country}
        onChange={onCountry}
        error={err('country')}
        options={[{ value: 'CO', label: t('countries.CO') }, { value: 'US', label: t('countries.US') }]}
      />
      {country ? (
        <SelectField
          label={t('noEmail.docType')}
          value={docType}
          onChange={(v) => setDocType(v)}
          placeholder={t('register.selectPlaceholder')}
          error={err('docType')}
          options={docTypesFor(country).map((d: { value: string }) => ({ value: d.value, label: t(`docTypes.${d.value}`) }))}
        />
      ) : null}
      <TextField label={t('noEmail.docNumber')} value={docNumber} onChangeText={setDocNumber} error={err('docNumber')}
        autoCapitalize="characters" autoCorrect={false} maxLength={30} editable={!busy} />
      <TextField label={t('noEmail.fullName')} value={fullName} onChangeText={setFullName} error={err('fullName')}
        hint={t('noEmail.fullNameHint')} autoCapitalize="words" maxLength={80} editable={!busy} />
      <TextField label={t('noEmail.phone')} value={phone} onChangeText={setPhone} error={err('phone')}
        hint={t('noEmail.phoneHint')} keyboardType="phone-pad" textContentType="telephoneNumber" maxLength={30} editable={!busy} />
      <TextField label={t('noEmail.newEmail')} value={newEmail} onChangeText={setNewEmail} error={err('newEmail')} optional
        hint={t('noEmail.newEmailHint')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} editable={!busy} />
      <TextField label={t('noEmail.message')} value={message} onChangeText={setMessage} error={err('message')}
        hint={t('noEmail.messageHint')} multiline maxLength={1000} editable={!busy} />
      <View style={styles.actions}>
        <Button label={t('noEmail.submit')} loadingLabel={t('forgot.submitting')} loading={busy} onPress={submit} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginBottom: spacing.sm },
  subtitle: { fontSize: font.body, color: colors.muted, marginBottom: spacing.xl, lineHeight: 23 },
  actions: { marginTop: spacing.sm },
});
