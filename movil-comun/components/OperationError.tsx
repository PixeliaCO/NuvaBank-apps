// =============================================================
// GlobitiFib · components/OperationError.tsx  (23 nov 2026)
// Error de una operación (transferir, retirar, consignar, tarjetas, créditos…).
// Si el motivo es que la cuenta está EN REVISIÓN por la verificación de identidad,
// además del aviso muestra el botón "Verificar mi identidad" (→ /verificar-identidad).
// =============================================================

import { useRouter } from 'expo-router';

import { AppError, errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import Button from './Button';
import Notice from './Notice';

/** Errores que se resuelven verificando la identidad. */
export const KYC_ERROR_KEYS = ['errors.stateReview'];

export function needsKyc(err: unknown): boolean {
  return err instanceof AppError && KYC_ERROR_KEYS.includes(err.key);
}

export default function OperationError({ error }: { error: unknown }) {
  const { t } = useI18n();
  const router = useRouter();
  if (!error) return null;
  return (
    <>
      <Notice kind="error" text={errorText(error, t)} />
      {needsKyc(error) ? (
        <Button label={t('kyc.goVerify')} variant="secondary"
          onPress={() => { touchActivity(); router.push('/verificar-identidad'); }} />
      ) : null}
    </>
  );
}
