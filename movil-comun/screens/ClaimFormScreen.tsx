// =============================================================
// Global Bank · screens/ClaimFormScreen.tsx  (ruta "/reclamar/[code]", V2.7.0 · 27)
// "¿Algún problema con este movimiento?": radicar un reclamo sobre un
// comprobante en el que el cliente es parte (crear_reclamo). Un reclamo NO
// mueve dinero: lo estudia y responde el banco (plazo de 15 días hábiles).
//  - Tipo de problema (CLAIM_CATEGORIES de shared/, etiquetas es/en) y
//    descripción de 10 a 1000 caracteres en una sola línea
//    (validateClaimDescription, el mismo mensaje del servidor).
//  - Aviso "No escribas contraseñas ni datos de tarjetas".
//  - p_request_id: uno por reclamo; se REUTILIZA al reintentar el mismo
//    (p. ej. tras un corte de red) y se cambia si cambia el tipo o el texto.
//    No usa executeWithPending (no mueve dinero); el servidor además devuelve
//    el reclamo abierto que ya exista sobre ese comprobante (duplicate).
//  - Sin doble envío (useRef + botón ocupado).
// =============================================================

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import ChoiceGroup from '../components/ChoiceGroup';
import Notice from '../components/Notice';
import { EmptyState } from '../components/StateViews';
import TextField from '../components/TextField';
import {
  CLAIM_CATEGORIES, CLAIM_DESCRIPTION_MAX, charLength, cleanName, validateClaimCategory, validateClaimDescription,
} from '../../shared/validation.js';
import { isReceiptCode, requestIdFor } from '../lib/accounts/core.js';
import * as api from '../lib/api';
import { claimKey } from '../lib/api/claimPayload.js';
import { useBank } from '../lib/bank/BankProvider';
import { AppError, errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import type { Option } from '../lib/loans/labels';
import { colors, font, fonts, spacing } from '../theme';

export default function ClaimFormScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const params = useLocalSearchParams<{ code?: string }>();
  const code = typeof params.code === 'string' ? params.code.trim().toUpperCase() : '';
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<{ category?: string; description?: string }>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const request = useRef<{ id: string; key: string } | null>(null);
  useEffect(() => () => { mounted.current = false; }, []);

  const leave = () => { if (busy.current) return; if (router.canGoBack()) router.back(); else router.replace('/'); };

  const submit = async () => {
    if (busy.current) return;
    const e = {
      category: validateClaimCategory(category) ? translateMessage(validateClaimCategory(category), t) : undefined,
      description: validateClaimDescription(description) ? translateMessage(validateClaimDescription(description), t) : undefined,
    };
    setErrors(e);
    if (e.category || e.description) return;
    busy.current = true;
    setSending(true);
    setError(null);
    const key = claimKey({ receiptCode: code, category, description });
    request.current = requestIdFor(request.current, key, api.newRequestId);
    try {
      const claim = await api.createClaim({ receiptCode: code, category, description, requestId: request.current.id });
      request.current = null;
      if (!mounted.current) return;
      router.replace({ pathname: '/reclamo/[id]', params: { id: claim.id, nuevo: claim.duplicate ? '2' : '1' } });
    } catch (err) {
      // Respuesta definitiva del servidor: el próximo intento es otra solicitud
      if (err instanceof AppError && err.definitive) request.current = null;
      if (await bank.handleError(err)) return;
      if (mounted.current) setError(err);
    } finally {
      busy.current = false;
      if (mounted.current) setSending(false);
    }
  };

  const count = charLength(cleanName(description));
  const body = !isReceiptCode(code) ? (
    <EmptyState title={t('errors.receiptNotFound')} actionLabel={t('common.back')} onAction={leave} />
  ) : (
    <>
      <Text style={styles.intro}>{t('claims.formIntro', { code })}</Text>
      <ChoiceGroup
        label={t('claims.categoryLabel')}
        value={category}
        onChange={(v) => { if (!sending) { setCategory(v); setErrors((x) => ({ ...x, category: undefined })); } }}
        error={errors.category}
        options={(CLAIM_CATEGORIES as Option[]).map((c) => ({ value: c.code, label: lang === 'en' ? c.en : c.es, disabled: sending }))}
      />
      <TextField
        label={t('claims.descriptionLabel')}
        hint={t('claims.descriptionHint', { count, max: CLAIM_DESCRIPTION_MAX })}
        value={description}
        onChangeText={(v) => { setDescription(v); setErrors((x) => ({ ...x, description: undefined })); }}
        error={errors.description}
        multiline
        maxLength={CLAIM_DESCRIPTION_MAX + 100}
        autoCapitalize="sentences"
        editable={!sending}
      />
      <Notice kind="warn" text={t('claims.noSecrets')} />
      <Notice kind="info" text={t('claims.formNote')} />
      {error ? <Notice kind="error" text={errorText(error, t)} /> : null}
      <View style={styles.actions}>
        <Button label={t('claims.send')} loadingLabel={t('claims.sending')} loading={sending} onPress={() => { submit().catch(() => {}); }} />
        <Button label={t('common.cancel')} variant="secondary" disabled={sending} onPress={leave} />
      </View>
    </>
  );

  return <AppScreen title={t('claims.formTitle')} onBack={sending ? undefined : leave}>{body}</AppScreen>;
}

const styles = StyleSheet.create({
  intro: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginBottom: spacing.lg, lineHeight: 20 },
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
