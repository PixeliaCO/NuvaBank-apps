// =============================================================
// Global Bank · screens/OpenAccountScreen.tsx  (ruta "/abrir-cuenta", Paso 6)
// Abre una cuenta nueva con la RPC open_account(p_type, p_alias, p_category,
// p_request_id) (servidor V2.4.2, migración 13):
//  - tipo ahorros o corriente y alias opcional (máximo 40 caracteres; el
//    servidor rechaza uno más largo);
//  - CATEGORÍA según el tipo de registro del cliente: personal → personal,
//    negocio → empresa (se informa), personal y negocio → el cliente elige;
//  - muestra cuántas cuentas tiene y el máximo (settings, por RLS) y
//    deshabilita el botón al llegar al límite o con el banco cerrado;
//  - sin doble envío (botón ocupado + bloqueo con useRef) e IDEMPOTENTE: un
//    identificador por solicitud que se reutiliza al reintentar (p. ej. tras
//    un corte de red): si la cuenta ya se abrió, el servidor devuelve esa
//    misma y no abre otra;
//  - T2: la solicitud se anota en duda ANTES de enviarla, cifrada y por
//    usuario (lib/accounts/pendingStore): si se corta la red, el servidor no
//    responde a tiempo (20 s) o la app se cierra a la fuerza, al volver a
//    abrir la MISMA cuenta (tipo, alias y categoría) se reutiliza su
//    identificador; se olvida solo con una respuesta definitiva;
//  - mientras se envía, el botón Atrás de Android no sale de la pantalla.
// =============================================================

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import { ErrorState, LoadingState } from '../components/StateViews';
import TextField from '../components/TextField';
import { ALIAS_MAX, aliasError, canOpenMore, charCount, normalizeAlias, requestIdFor } from '../lib/accounts/core.js';
import { executeWithPending } from '../lib/accounts/pendingRequests.js';
import { pendingRequests } from '../lib/accounts/pendingStore';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session/SessionProvider';
import { colors, font, fonts, radius, spacing } from '../theme';

type AccountType = 'ahorros' | 'corriente';
type Category = 'personal' | 'empresa';

export default function OpenAccountScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, accounts, rules, profile } = bank;
  const { session } = useSession();
  const userId = session?.user?.id ?? '';

  const [type, setType] = useState<AccountType>('ahorros');
  const [alias, setAlias] = useState('');
  const [category, setCategory] = useState<Category>('personal');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  // Llave de idempotencia y la huella de la solicitud a la que pertenece: la
  // misma mientras no se abra la cuenta ni cambien los datos (se reutiliza al reintentar)
  const request = useRef<{ id: string; key: string } | null>(null);

  useEffect(() => () => { mounted.current = false; }, []);

  // Botón físico Atrás: no sale mientras se abre la cuenta
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => busy.current);
      return () => sub.remove();
    }, []),
  );

  // Categoría según el tipo de registro (la regla manda en el servidor)
  const profileType = profile?.profileType ?? 'personal';
  const chooseCategory = profileType === 'both';
  const fixedCategory: Category = profileType === 'business' ? 'empresa' : 'personal';
  const sentCategory: Category = chooseCategory ? category : fixedCategory;

  const max = rules?.maxAccounts ?? null;
  // V2.13.0 (33): las bloqueadas y las cerradas no cuentan para el máximo
  const openCount = accounts.filter((a) => a.status === 'activa').length;
  const atLimit = !canOpenMore(openCount, max);
  // V2.14.0 (34): un menor de edad solo abre cuentas de ahorros
  const minor = profile?.isMinor === true;
  const bankClosed = rules?.bankOpen === false;
  const aliasErrKey = aliasError(alias);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/cuentas'));

  const submit = async () => {
    if (busy.current || atLimit || bankClosed || aliasErrKey) return;
    busy.current = true;
    setSubmitting(true);
    setError(null);
    const cleanAlias = normalizeAlias(alias);
    const key = JSON.stringify(['open_account', type, cleanAlias ?? '', sentCategory]);
    try {
      // Solicitud en duda con estos datos (también de antes de cerrar la app) → su identificador
      const pendingId = await pendingRequests.get(userId, key).catch(() => null);
      request.current = pendingId ? { id: pendingId, key } : requestIdFor(request.current, key, api.newRequestId);
      const created = await executeWithPending(pendingRequests, {
        user: userId, key, requestId: request.current.id,
        exec: (id: string) => api.openAccount(type, cleanAlias, sentCategory, id),
      });
      request.current = null;   // la próxima solicitud es otra
      await bank.refreshSilently().catch(() => {});
      if (!mounted.current) return;
      // Al detalle de la cuenta nueva (sin dejar este formulario en el historial).
      // "ultimos": para mostrarla aunque la recarga haya fallado (M-1)
      router.replace({
        pathname: '/cuenta/[id]',
        params: { id: created.id, nueva: created.duplicate ? '2' : '1', ultimos: created.number.slice(-4) },
      });
    } catch (err) {
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      setError(err);
      // Si se cortó la red la cuenta pudo abrirse: se recargan y, al reintentar,
      // el mismo identificador evita abrir otra
      if (err instanceof AppError && err.code === 'NETWORK') bank.refreshSilently().catch(() => {});
    } finally {
      busy.current = false;
      if (mounted.current) setSubmitting(false);
    }
  };

  let body;
  if (status === 'error') {
    body = <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />;
  } else if (status !== 'ready') {
    body = <LoadingState />;
  } else {
    const networkError = error instanceof AppError && error.code === 'NETWORK';
    body = (
      <>
        <Text style={styles.intro}>{t('accounts.openSubtitle')}</Text>

        <View style={styles.counterBox} accessible>
          <Text style={styles.counter}>
            {max !== null
              ? t('accounts.counter', { count: openCount, max })
              : t('accounts.counterNoMax', { count: openCount })}
          </Text>
        </View>

        {atLimit && max !== null ? <Notice kind="info" text={t('accounts.limitReached', { max })} /> : null}
        {bankClosed ? <Notice kind="warn" text={t('accounts.bankClosed')} /> : null}

        <ChoiceGroup
          label={t('accounts.openType')}
          value={type}
          onChange={(v) => setType(v === 'corriente' ? 'corriente' : 'ahorros')}
          options={[
            { value: 'ahorros', label: t('accounts.typeAhorros'), description: t('accounts.openTypeAhorrosDesc'), disabled: submitting },
            ...(minor ? [] : [
              { value: 'corriente', label: t('accounts.typeCorriente'), description: t('accounts.openTypeCorrienteDesc'), disabled: submitting },
            ]),
          ]}
        />
        {minor ? <Notice kind="info" text={t('errors.minorSavingsOnly')} /> : null}

        {chooseCategory ? (
          <ChoiceGroup
            label={t('accounts.openCategory')}
            value={category}
            onChange={(v) => setCategory(v === 'empresa' ? 'empresa' : 'personal')}
            options={[
              { value: 'personal', label: t('accounts.categoryPersonal'), description: t('accounts.openCategoryPersonalDesc'), disabled: submitting },
              { value: 'empresa', label: t('accounts.categoryEmpresa'), description: t('accounts.openCategoryEmpresaDesc'), disabled: submitting },
            ]}
          />
        ) : (
          <Notice
            kind="info"
            text={fixedCategory === 'empresa' ? t('accounts.openCategoryFixedEmpresa') : t('accounts.openCategoryFixedPersonal')}
          />
        )}

        <TextField
          label={t('accounts.aliasLabel')}
          optional
          hint={t('accounts.aliasHint', { max: ALIAS_MAX, count: charCount(alias.trim()) })}
          value={alias}
          onChangeText={(v) => { setAlias(v); setError(null); }}
          error={aliasErrKey ? t(aliasErrKey, { max: ALIAS_MAX }) : ''}
          maxLength={ALIAS_MAX * 2}
          autoCapitalize="sentences"
          autoCorrect={false}
          editable={!submitting}
        />

        {error ? <Notice kind="error" text={errorText(error, t)} /> : null}
        {networkError ? <Notice kind="warn" text={t('accounts.openNetworkNote')} /> : null}

        <View style={styles.actions}>
          <Button
            label={t('accounts.openSubmit')}
            loadingLabel={t('accounts.openSubmitting')}
            loading={submitting}
            disabled={atLimit || bankClosed || !!aliasErrKey}
            onPress={() => { submit().catch(() => {}); }}
          />
          <Button label={t('common.cancel')} variant="secondary" disabled={submitting} onPress={goBack} />
        </View>
      </>
    );
  }

  return (
    <AppScreen title={t('accounts.openTitle')} onBack={submitting ? undefined : goBack}>
      {body}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  intro: { fontSize: font.body, fontFamily: fonts.regular, color: colors.text, marginBottom: spacing.lg, lineHeight: 22 },
  counterBox: {
    backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    padding: spacing.md, marginBottom: spacing.lg,
  },
  counter: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
