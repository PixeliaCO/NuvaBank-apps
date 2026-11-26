// =============================================================
// Global Bank · screens/NewPasswordScreen.tsx  (ruta "/nueva-contrasena")
// Solo existe con una sesión de recuperación (enlace del correo). Guarda
// la contraseña nueva con supabase.auth.updateUser (vía lib/api).
// =============================================================

import { useRef, useState } from 'react';
import { StyleSheet, Text, View, type TextInputInstance } from 'react-native';

import { validateNewPassword, validatePasswordMatch } from '../../shared/validation.js';
import Button from '../components/Button';
import Notice from '../components/Notice';
import Screen from '../components/Screen';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { AppError, errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session/SessionProvider';
import { colors, font, spacing, fonts } from '../theme';

export default function NewPasswordScreen() {
  const { t } = useI18n();
  const { finishRecovery, signOut } = useSession();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  // Se guarda el error (no el texto) para traducirlo si cambia el idioma
  const [formError, setFormError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const confirmRef = useRef<TextInputInstance>(null);

  const submit = async () => {
    if (sending.current) return;
    const ePass = validateNewPassword(password);
    const eConf = validatePasswordMatch(password, confirm);
    setErrors({ password: ePass, confirm: eConf });
    setFormError(null);
    if (ePass || eConf) return;
    sending.current = true;
    setBusy(true);
    try {
      await api.updatePassword(password);
      finishRecovery();   // las rutas protegidas llevan a "inicio"
    } catch (err) {
      if (err instanceof AppError && err.code === 'AUTH') {
        // El enlace ya no tiene sesión válida: se cierra y se pide uno nuevo
        await signOut('errors.linkExpired');
        return;
      }
      setFormError(err);
      setBusy(false);
      sending.current = false;
    }
  };

  return (
    <Screen showLanguage>
      <Text style={styles.title} accessibilityRole="header">{t('newPassword.title')}</Text>
      <Text style={styles.subtitle}>{t('newPassword.subtitle')}</Text>
      <Notice kind="error" text={formError ? errorText(formError, t) : ''} />
      <TextField
        label={t('newPassword.password')}
        value={password}
        onChangeText={setPassword}
        error={errors.password ? translateMessage(errors.password, t) : ''}
        password
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="next"
        onSubmitEditing={() => confirmRef.current?.focus()}
        maxLength={72}
      />
      <TextField
        ref={confirmRef}
        label={t('newPassword.confirm')}
        value={confirm}
        onChangeText={setConfirm}
        error={errors.confirm ? translateMessage(errors.confirm, t) : ''}
        password
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="done"
        onSubmitEditing={submit}
        maxLength={72}
      />
      <View style={styles.actions}>
        <Button label={t('newPassword.submit')} loadingLabel={t('newPassword.submitting')} loading={busy} onPress={submit} />
        <Button label={t('newPassword.cancel')} variant="link" disabled={busy} onPress={() => { signOut().catch(() => {}); }} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontFamily: fonts.heavy, color: colors.text, marginBottom: spacing.sm },
  subtitle: { fontSize: font.body, color: colors.muted, marginBottom: spacing.xl, lineHeight: 23 },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
