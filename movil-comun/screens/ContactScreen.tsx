// =============================================================
// Global Bank · screens/ContactScreen.tsx  (ruta "/contactar", migración 52)
// "Contactar a Global Bank": formulario de una PQR que queda en Reclamos.
//  - ?tipo=usuario  → solicitud de DESBLOQUEO del usuario (también en "modo bloqueado");
//  - ?cuenta=<id>   → solicitud de DESBLOQUEO de esa cuenta;
//  - ?tipo=pqr      → PQR general (solicitud, queja, sugerencia, ticket…): el banco la
//                     clasifica sola según el texto (si no puede, reclamo).
// El desbloqueo pide celular y correo de contacto (precargados del perfil) y la
// descripción. Idempotente (p_request_id reutilizado al reintentar los mismos datos).
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import TextField from '../components/TextField';
import { charLength, cleanName } from '../../shared/validation.js';
import { requestIdFor } from '../lib/accounts/core.js';
import * as api from '../lib/api';
import { pqrDescriptionIssue, unblockKey } from '../lib/api/blockPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon from '../components/Icon';

const MAX = 1000;

export default function ContactScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ tipo?: string; cuenta?: string }>();
  const accountId = typeof params.cuenta === 'string' && params.cuenta ? params.cuenta : null;
  const mode: 'usuario' | 'cuenta' | 'pqr' = accountId ? 'cuenta' : params.tipo === 'pqr' ? 'pqr' : 'usuario';
  const unblock = mode !== 'pqr';

  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [description, setDescription] = useState('');
  const [account, setAccount] = useState<{ number: string; reason: string | null } | null>(null);
  const [errors, setErrors] = useState<{ phone?: string; email?: string; description?: string }>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<api.Claim | null>(null);
  // 55: nombre, documento y cuenta del cliente (solo lectura) en el reclamo de desbloqueo
  const [who, setWho] = useState<api.AccountState | null>(null);
  useEffect(() => { if (unblock) api.getMyAccountState().then((s) => { if (mounted.current) setWho(s); }).catch(() => {}); }, [unblock]);
  const busy = useRef(false);
  const mounted = useRef(true);
  const request = useRef<{ id: string; key: string } | null>(null);
  useEffect(() => () => { mounted.current = false; }, []);

  // Precarga el contacto del perfil (y los datos de la cuenta bloqueada)
  useEffect(() => {
    if (!unblock) return;
    api.getMyBlock().then((b) => {
      if (!b || !mounted.current) return;
      setPhone((p) => p || b.contact.phone);
      setEmail((e) => e || b.contact.email);
      if (accountId) {
        const a = b.accounts.find((x) => x.id === accountId);
        setAccount(a ? { number: a.number, reason: a.reason } : null);
      }
    }).catch(() => {});
  }, [unblock, accountId]);

  const leave = () => { if (busy.current) return; if (router.canGoBack()) router.back(); else router.replace('/'); };

  const submit = async () => {
    if (busy.current) return;
    touchActivity();
    const e = {
      phone: unblock && !phone.trim() ? t('errors.pqrPhone') : undefined,
      email: unblock && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? t('errors.pqrEmail') : undefined,
      description: pqrDescriptionIssue(description) ? t('errors.pqrDescription') : undefined,
    };
    setErrors(e);
    if (e.phone || e.email || e.description) return;
    busy.current = true;
    setSending(true);
    setError(null);
    const key = unblock ? unblockKey({ accountId, description }) : JSON.stringify(['pqr', cleanName(description)]);
    request.current = requestIdFor(request.current, key, api.newRequestId);
    try {
      const c = unblock
        ? await api.createUnblockRequest({ accountId, phone, email, description, requestId: request.current.id })
        : await api.createPqr({ description, requestId: request.current.id });
      request.current = null;
      if (mounted.current) setDone(c);
    } catch (err) {
      if (err instanceof AppError && err.definitive) request.current = null;
      // En "modo bloqueado" un error de usuario inactivo no aplica (el servidor deja radicar)
      if (!(err instanceof AppError && err.key === 'errors.userInactive') && await bank.handleError(err)) return;
      if (mounted.current) setError(err);
    } finally {
      busy.current = false;
      if (mounted.current) setSending(false);
    }
  };

  const title = mode === 'pqr' ? t('pqr.formTitle') : t('block.contact');
  let body;
  if (done) {
    body = (
      <>
        <View style={styles.ok} accessible accessibilityRole="text">
          <View style={styles.okIcon} importantForAccessibility="no-hide-descendants"><Icon name="check" color={colors.primary} size={28} /></View>
          <Text style={styles.okTitle}>{done.duplicate ? t('pqr.duplicateTitle') : t('pqr.sentTitle')}</Text>
          <Text style={styles.okText}>{t('pqr.sentBody', { radicado: done.radicado, type: t(`pqr.type.${done.pqrType}`) })}</Text>
        </View>
        <Button label={t('claims.myClaims')} variant="secondary" onPress={() => router.replace('/reclamos')} />
        <Button label={t('common.close')} onPress={leave} />
      </>
    );
  } else {
    const count = charLength(cleanName(description));
    body = (
      <>
        <Text style={styles.intro}>
          {mode === 'usuario' ? t('pqr.introUser') : mode === 'cuenta' ? t('pqr.introAccount', { number: account?.number ?? '' }) : t('pqr.introGeneral')}
        </Text>
        {unblock && who?.fullName ? (
          <View style={styles.who} accessible accessibilityRole="text">
            <Text style={styles.whoRow}>{t('pqr.whoName')}: <Text style={styles.whoVal}>{who.fullName}</Text></Text>
            {who.docLast4 ? <Text style={styles.whoRow}>{t('pqr.whoDoc')}: <Text style={styles.whoVal}>{`${who.docType ?? ''} ••••${who.docLast4}`}</Text></Text> : null}
            <Text style={styles.whoRow}>{t('pqr.whoAccount')}: <Text style={styles.whoVal}>{mode === 'cuenta' && account ? `••••${account.number.slice(-4)}` : who.accountLast4 ? `••••${who.accountLast4}` : '—'}</Text></Text>
            <Text style={styles.whoRow}>{t('pqr.whoDate')}: <Text style={styles.whoVal}>{new Date().toLocaleDateString()}</Text></Text>
          </View>
        ) : null}
        {mode === 'cuenta' && account?.reason ? <Notice kind="warn" title={t('block.reasonLabel')} text={account.reason} /> : null}
        {unblock ? (
          <>
            <TextField label={t('pqr.phone')} value={phone} onChangeText={(v) => { setPhone(v); setErrors((x) => ({ ...x, phone: undefined })); }}
              error={errors.phone} keyboardType="phone-pad" editable={!sending} maxLength={20} autoComplete="tel" />
            <TextField label={t('pqr.email')} value={email} onChangeText={(v) => { setEmail(v); setErrors((x) => ({ ...x, email: undefined })); }}
              error={errors.email} keyboardType="email-address" autoCapitalize="none" editable={!sending} maxLength={254} autoComplete="email" />
          </>
        ) : null}
        <TextField
          label={unblock ? t('pqr.descriptionUnblock') : t('pqr.description')}
          hint={t('claims.descriptionHint', { count, max: MAX })}
          value={description}
          onChangeText={(v) => { setDescription(v); setErrors((x) => ({ ...x, description: undefined })); }}
          error={errors.description}
          multiline
          maxLength={MAX + 100}
          autoCapitalize="sentences"
          editable={!sending}
        />
        <Notice kind="warn" text={t('claims.noSecrets')} />
        {mode === 'pqr' ? <Notice kind="info" text={t('pqr.classifyNote')} /> : <Notice kind="info" text={t('pqr.unblockNote')} />}
        {error ? <Notice kind="error" text={errorText(error, t)} /> : null}
        <View style={styles.actions}>
          <Button label={t('claims.send')} loadingLabel={t('claims.sending')} loading={sending} onPress={() => { submit().catch(() => {}); }} />
          <Button label={t('common.cancel')} variant="secondary" disabled={sending} onPress={leave} />
        </View>
      </>
    );
  }

  return <AppScreen title={title} onBack={sending ? undefined : leave}>{body}</AppScreen>;
}

const styles = StyleSheet.create({
  who: { backgroundColor: colors.surface2, borderRadius: 14, padding: spacing.md, marginBottom: spacing.lg, gap: 4 },
  whoRow: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted },
  whoVal: { fontFamily: fonts.semibold, color: colors.text },
  intro: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginBottom: spacing.lg, lineHeight: 20 },
  actions: { gap: spacing.md, marginTop: spacing.sm },
  ok: { backgroundColor: colors.inBg, borderColor: colors.inBorder, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg },
  okIcon: { paddingTop: 2 },
  okTitle: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.inText, marginTop: spacing.xs },
  okText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginTop: spacing.xs, lineHeight: 20 },
});
