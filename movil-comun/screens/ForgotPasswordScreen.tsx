// =============================================================
// GlobitiFib · screens/ForgotPasswordScreen.tsx  (ruta "/recuperar")
// Pide el correo y envía el enlace de recuperación (Supabase Auth). El
// enlace vuelve a la app (nueva-contrasena). El mensaje de "enviado" es
// neutro: no confirma si el correo está registrado.
// V2.13.0 (33): con "?modo=usuario" es "¿Olvidaste tu usuario?": el correo va a
// recordar_usuario (sin sesión), que responde SIEMPRE lo mismo y, si el correo
// es de un cliente activo, le envía su nombre de usuario (máximo 3 por hora).
// =============================================================

import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { validateEmail } from '../../shared/validation.js';
import Button from '../components/Button';
import Notice from '../components/Notice';
import Screen from '../components/Screen';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { AppError, errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, spacing, fonts } from '../theme';

export default function ForgotPasswordScreen() {
  const { t } = useI18n();
  const params = useLocalSearchParams<{ modo?: string }>();
  const [mode, setMode] = useState<'password' | 'username'>(params.modo === 'usuario' ? 'username' : 'password');
  const isUser = mode === 'username';
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  // Se guarda el error (no el texto) para traducirlo si cambia el idioma
  const [formError, setFormError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const sending = useRef(false);

  const submit = async () => {
    if (sending.current) return;
    const e = validateEmail(email);
    setError(e);
    setFormError(null);
    if (e) return;
    sending.current = true;
    setBusy(true);
    try {
      if (isUser) await api.remindUsername(email);
      else await api.requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      // Solo se muestran los errores que no revelan nada (red, demasiados intentos);
      // cualquier otro se trata como "enviado" para no confirmar si el correo existe.
      if (err instanceof AppError && (err.code === 'NETWORK' || err.key === 'errors.rateLimit')) {
        setFormError(err);
      } else {
        setSent(true);
      }
    } finally {
      setBusy(false);
      sending.current = false;
    }
  };

  return (
    <Screen onBack={() => router.back()} showLanguage>
      <Text style={styles.title} accessibilityRole="header">
        {sent ? t('forgot.sentTitle') : isUser ? t('forgot.usernameTitle') : t('forgot.title')}
      </Text>
      {sent ? (
        <>
          <Notice kind="success" text={isUser ? t('forgot.usernameSent') : t('forgot.sent')} />
          <Button label={t('forgot.backToLogin')} onPress={() => router.replace('/ingresar')} />
        </>
      ) : (
        <>
          <Text style={styles.subtitle}>{isUser ? t('forgot.usernameSubtitle') : t('forgot.subtitle')}</Text>
          <Notice kind="error" text={formError ? errorText(formError, t) : ''} />
          <TextField
            label={t('forgot.email')}
            value={email}
            onChangeText={setEmail}
            error={error ? translateMessage(error, t) : ''}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={submit}
            maxLength={254}
          />
          <View style={styles.actions}>
            <Button
              label={isUser ? t('forgot.usernameSubmit') : t('forgot.submit')}
              loadingLabel={t('forgot.submitting')}
              loading={busy}
              onPress={submit}
            />
            {/* Pasar de "contraseña" a "usuario" (y al revés) sin salir de la pantalla */}
            <Button
              label={isUser ? t('forgot.switchToPassword') : t('forgot.switchToUsername')}
              variant="link"
              disabled={busy}
              onPress={() => { setMode(isUser ? 'password' : 'username'); setError(''); setFormError(null); }}
            />
            {/* 74: si escribió mal su correo o ya no lo tiene, el enlace no le llega */}
            <Button
              label={t('forgot.noAccess')}
              variant="link"
              disabled={busy}
              onPress={() => router.push('/sin-acceso-correo')}
            />
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginBottom: spacing.sm },
  subtitle: { fontSize: font.body, color: colors.muted, marginBottom: spacing.xl, lineHeight: 23 },
  actions: { marginTop: spacing.sm },
});
