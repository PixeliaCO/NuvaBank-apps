// =============================================================
// GlobitiFib · screens/ChangePasswordScreen.tsx  (ruta "/cambiar-contrasena")
// Migración 61: el cliente cambia su contraseña con la sesión iniciada.
// Pide la actual, la nueva y su confirmación; el servidor
// (cambiar_mi_contrasena) verifica la actual, limita los intentos (5 en
// 15 min), cierra las otras sesiones y envía el correo de aviso.
// =============================================================

import { useRouter } from 'expo-router';
import { useRef, useState, type Ref } from 'react';
import { StyleSheet, Text, View, type TextInputInstance } from 'react-native';

import { validateNewPassword, validatePasswordMatch } from '../../shared/validation.js';
import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import TextField from '../components/TextField';
import * as api from '../lib/api';
import { errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

type Errors = { current?: string; next?: string; confirm?: string };

export default function ChangePasswordScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  // Error del servidor (se guarda el error, no el texto, para traducirlo si cambia el idioma)
  const [formError, setFormError] = useState<unknown>(null);
  // Aviso de intentos o de espera (clave + parámetros)
  const [notice, setNotice] = useState<{ key: string; params?: Record<string, number> } | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const nextRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/mi-perfil'));

  const submit = async () => {
    if (sending.current) return;
    touchActivity();
    const e: Errors = {
      current: current ? '' : 'Escribe tu contraseña actual.',
      next: validateNewPassword(next) || (next && next === current ? 'La contraseña nueva debe ser distinta de la actual.' : ''),
      confirm: validatePasswordMatch(next, confirm),
    };
    setErrors(e);
    setFormError(null);
    setNotice(null);
    if (e.current || e.next || e.confirm) return;
    sending.current = true;
    setBusy(true);
    try {
      const r = await api.changeMyPassword(current, next);
      if (r.status === 'ok') {
        setDone(true);
        setCurrent(''); setNext(''); setConfirm('');
      } else if (r.status === 'wrong_current') {
        setCurrent('');
        setNotice(r.attemptsLeft === 0 ? { key: 'changePassword.wrongCurrentLast' }
          : r.attemptsLeft === 1 ? { key: 'changePassword.wrongCurrentOne' }
          : { key: 'changePassword.wrongCurrent', params: { count: r.attemptsLeft } });
      } else {
        const minutes = Math.ceil(r.retryAfterSeconds / 60);
        setNotice(minutes <= 1 ? { key: 'changePassword.lockedOne' } : { key: 'changePassword.locked', params: { minutes } });
      }
    } catch (err) {
      setFormError(err);
    } finally {
      setBusy(false);
      sending.current = false;
    }
  };

  const field = (
    label: string, value: string, onChange: (v: string) => void, error: string | undefined,
    opts: { ref?: Ref<TextInputInstance>; complete: 'current-password' | 'new-password'; onSubmit: () => void; last?: boolean },
  ) => (
    <TextField
      ref={opts.ref}
      label={label}
      value={value}
      onChangeText={(v) => { onChange(v); touchActivity(); }}
      error={error ? translateMessage(error, t) : ''}
      password
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete={opts.complete}
      textContentType={opts.complete === 'current-password' ? 'password' : 'newPassword'}
      returnKeyType={opts.last ? 'done' : 'next'}
      onSubmitEditing={opts.onSubmit}
      maxLength={72}
      editable={!busy}
    />
  );

  return (
    <AppScreen section={t('tabs.profile')} title={t('changePassword.title')} onBack={goBack}>
      <View style={styles.box}>
        {done ? (
          <>
            <Notice kind="success" title={t('changePassword.successTitle')} text={t('changePassword.success')} />
            <Button label={t('changePassword.back')} onPress={goBack} />
          </>
        ) : (
          <>
            <Text style={styles.help}>{t('changePassword.subtitle')}</Text>
            <Notice kind="error" text={formError ? errorText(formError, t) : notice ? t(notice.key, notice.params) : ''} />
            {field(t('changePassword.current'), current, setCurrent, errors.current,
              { complete: 'current-password', onSubmit: () => nextRef.current?.focus() })}
            {field(t('changePassword.new'), next, setNext, errors.next,
              { ref: nextRef, complete: 'new-password', onSubmit: () => confirmRef.current?.focus() })}
            <Text style={styles.rule}>{t('changePassword.rule')}</Text>
            {field(t('changePassword.confirm'), confirm, setConfirm, errors.confirm,
              { ref: confirmRef, complete: 'new-password', onSubmit: () => { submit().catch(() => {}); }, last: true })}
            <Button label={t('changePassword.submit')} loadingLabel={t('changePassword.submitting')} loading={busy}
              onPress={() => { submit().catch(() => {}); }} />
          </>
        )}
      </View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg, gap: spacing.sm,
  },
  help: { fontSize: font.body, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.sm, lineHeight: 22 },
  rule: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginTop: -spacing.xs, marginBottom: spacing.sm },
});
