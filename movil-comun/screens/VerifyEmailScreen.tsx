// =============================================================
// GlobitiFib · screens/VerifyEmailScreen.tsx  (ruta "/verificar-correo?correo=…")
// Después del registro (o al intentar entrar con el correo sin verificar):
// la persona escribe el código de 6 dígitos que le llegó al correo en seis
// casillas y toca "Verificar". Verificado, pasa al inicio de sesión.
// "Reenviar código" se puede usar cada 60 s (el mismo límite de Supabase).
// =============================================================

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';

import Button from '../components/Button';
import Notice from '../components/Notice';
import Screen from '../components/Screen';
import * as api from '../lib/api';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../theme';

const LENGTH = api.SIGNUP_CODE_LENGTH;
const RESEND_SECONDS = 60;

/** "cliente@correo.com" → "cl•••@correo.com" (para mostrar a dónde llegó). */
function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!user || !domain) return email;
  return `${user.slice(0, 2)}•••@${domain}`;
}

export default function VerifyEmailScreen() {
  const { t } = useI18n();
  // reenviar=1: viene del inicio de sesión con el correo sin verificar (el
  // código del registro pudo vencer): se envía uno nuevo al abrir
  const params = useLocalSearchParams<{ correo?: string; reenviar?: string }>();
  const email = typeof params.correo === 'string' ? params.correo : '';
  const resendOnOpen = params.reenviar === '1';

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [verified, setVerified] = useState(false);
  const [resent, setResent] = useState(false);
  // Segundos que faltan para poder reenviar (al llegar ya se envió uno)
  const [wait, setWait] = useState(resendOnOpen ? 0 : RESEND_SECONDS);
  const sending = useRef(false);
  const input = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const verify = async (value = code) => {
    if (sending.current || value.length !== LENGTH || !email) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    setResent(false);
    try {
      await api.verifySignupCode(email, value);
      setVerified(true);
    } catch (e) {
      setError(e);
      setCode('');
      input.current?.focus();
    } finally {
      setBusy(false);
      sending.current = false;
    }
  };

  const resend = async () => {
    if (wait > 0 || sending.current || !email) return;
    sending.current = true;
    setError(null);
    setResent(false);
    try {
      await api.resendSignupCode(email);
      setResent(true);
      setCode('');
      setWait(RESEND_SECONDS);
    } catch (e) {
      setError(e);
    } finally {
      sending.current = false;
    }
  };

  // Una sola vez al abrir desde el inicio de sesión
  const openedResend = useRef(false);
  useEffect(() => {
    if (!resendOnOpen || openedResend.current || !email) return;
    openedResend.current = true;
    resend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, LENGTH);
    setCode(digits);
    if (error) setError(null);
    // Con el código completo (también al pegarlo) se verifica solo
    if (digits.length === LENGTH) verify(digits);
  };

  // ---------- Correo verificado ----------
  if (verified) {
    return (
      <Screen showLanguage>
        <Text style={styles.title} accessibilityRole="header">{t('verifyEmail.doneTitle')}</Text>
        <Notice kind="success" text={t('verifyEmail.doneBody')} />
        <Button label={t('verifyEmail.goLogin')} onPress={() => router.replace('/ingresar')} />
      </Screen>
    );
  }

  // Sin correo en la ruta no hay qué verificar
  if (!email) {
    return (
      <Screen onBack={() => router.replace('/ingresar')} showLanguage>
        <Text style={styles.title} accessibilityRole="header">{t('verifyEmail.title')}</Text>
        <Notice kind="error" text={t('verifyEmail.noEmail')} />
        <Button label={t('verifyEmail.goLogin')} onPress={() => router.replace('/ingresar')} />
      </Screen>
    );
  }

  return (
    <Screen onBack={() => router.replace('/ingresar')} showLanguage>
      <Text style={styles.title} accessibilityRole="header">{t('verifyEmail.title')}</Text>
      <Text style={styles.subtitle}>{t('verifyEmail.subtitle', { email: maskEmail(email) })}</Text>

      <Notice kind="error" text={error ? errorText(error, t) : ''} />
      {resent ? <Notice kind="success" text={t('verifyEmail.resent')} /> : null}

      {/* Seis casillas: un solo campo invisible encima recibe lo que se escribe
          o se pega (y el autocompletado del código en iPhone y Android). */}
      <Pressable
        onPress={() => input.current?.focus()}
        accessibilityLabel={t('verifyEmail.codeA11y')}
        style={styles.boxes}
      >
        {Array.from({ length: LENGTH }, (_, i) => {
          const active = i === Math.min(code.length, LENGTH - 1) && !busy;
          return (
            <View key={i} style={[styles.box, active && styles.boxActive, !!error && styles.boxError]}>
              <Text style={styles.digit}>{code[i] ?? ''}</Text>
            </View>
          );
        })}
        <TextInput
          ref={input}
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          maxLength={LENGTH}
          autoFocus
          editable={!busy}
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          caretHidden
          style={styles.hiddenInput}
          accessibilityLabel={t('verifyEmail.codeA11y')}
        />
      </Pressable>

      <Button
        label={t('verifyEmail.verify')}
        loadingLabel={t('verifyEmail.verifying')}
        loading={busy}
        disabled={code.length !== LENGTH}
        onPress={() => verify()}
      />

      <View style={styles.resendRow}>
        <Text style={styles.muted}>{t('verifyEmail.noCode')}</Text>
        <Button
          label={wait > 0 ? t('verifyEmail.resendIn', { seconds: String(wait) }) : t('verifyEmail.resend')}
          variant="link"
          disabled={wait > 0 || busy}
          onPress={resend}
        />
      </View>
      <Text style={styles.hint}>{t('verifyEmail.spamHint')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginBottom: spacing.sm },
  subtitle: { fontSize: font.body, color: colors.muted, marginBottom: spacing.xl, lineHeight: 23 },
  boxes: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.xl },
  box: {
    flex: 1,
    maxWidth: 56,
    aspectRatio: 0.85,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: '#D9D2C5',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: { borderColor: colors.gold, borderWidth: 2 },
  boxError: { borderColor: colors.out },
  digit: { fontSize: 26, fontFamily: fonts.heavy, color: colors.text },
  hiddenInput: { position: 'absolute', width: '100%', height: '100%', opacity: 0.011, color: 'transparent' },
  resendRow: { marginTop: spacing.lg, alignItems: 'center' },
  muted: { fontSize: font.small, color: colors.muted },
  hint: { marginTop: spacing.md, fontSize: font.tiny, color: colors.muted, textAlign: 'center', lineHeight: 19 },
});
