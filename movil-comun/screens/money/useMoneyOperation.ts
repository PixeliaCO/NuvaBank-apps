// =============================================================
// Global Bank · screens/money/useMoneyOperation.ts  (Paso 7)
// Lógica común de Transferir, Consignar y Retirar (sin reglas de dinero):
//  - pasos "form" (datos) → "confirm" (resumen) dentro de la misma pantalla;
//  - SIN doble envío: bloqueo con useRef (aunque se toque dos veces antes de
//    que cambie el estado) + estado "submitting" que deshabilita los botones;
//    además, un doble toque en "Continuar" no confirma la operación (los
//    toques en "Confirmar" en los primeros 600 ms se ignoran);
//  - IDEMPOTENCIA: un p_request_id por operación (api.newRequestId). Se
//    REUTILIZA al reintentar la misma operación (p. ej. tras un corte de red:
//    si ya se hizo, el servidor devuelve el mismo comprobante y no cobra dos
//    veces) y se cambia por uno nuevo si cambia cualquier dato o después de
//    un éxito (requestIdFor + operationKey de lib/accounts/core.js);
//    las operaciones con resultado EN DUDA se recuerdan en
//    lib/accounts/pendingRequests.js: volver a esos mismos datos reutiliza su
//    identificador aunque entre medio se haya editado o fallado otra (B-5);
//  - T2: la operación se anota en duda ANTES de enviarla, CIFRADA y por
//    usuario (sobrevive a un cierre forzado de la app), y se olvida solo con
//    una respuesta definitiva (éxito o mensaje reconocido del servidor). Las
//    RPC tienen tiempo máximo (lib/api/rpcTimeout.js, 20 s): al vencer, el
//    resultado queda en duda y la pantalla deja salir (Atrás, gesto o
//    "Salir") con el aviso money.inDoubtNote;
//  - el botón físico Atrás de Android no sale mientras se envía; en el paso
//    de confirmación vuelve al formulario (con un resultado en duda, sale);
//  - errores: BankProvider.handleError cierra la sesión si venció o si el
//    usuario quedó inactivo; los demás se muestran traducidos (lib/errors);
//  - al terminar: refresca los saldos y va al comprobante con router.replace
//    (el formulario no queda en el historial).
// =============================================================

import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import { requestIdFor } from '../../lib/accounts/core.js';
import { executeWithPending } from '../../lib/accounts/pendingRequests.js';
import { pendingRequests } from '../../lib/accounts/pendingStore';
import * as api from '../../lib/api';
import { useBank } from '../../lib/bank/BankProvider';
import { AppError } from '../../lib/errors';
import { useSession } from '../../lib/session/SessionProvider';

export type Step = 'form' | 'confirm';

// Tiempo mínimo entre que aparece la confirmación y el toque en "Confirmar"
const CONFIRM_GUARD_MS = 600;

export function useMoneyOperation() {
  const router = useRouter();
  const navigation = useNavigation();
  const bank = useBank();
  const { session } = useSession();
  const userId = session?.user?.id ?? '';
  const [step, setStepState] = useState<Step>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const stepRef = useRef<Step>('form');
  // Resultado en duda (red, tiempo agotado o error desconocido): se puede salir
  const inDoubtRef = useRef(false);
  // Llave de idempotencia vigente y la huella de la operación a la que pertenece
  const request = useRef<{ id: string; key: string } | null>(null);
  // Momento en que apareció la confirmación: un doble toque en "Continuar" no
  // debe caer en "Confirmar" (que aparece en la pantalla siguiente)
  const confirmShownAt = useRef(0);

  useEffect(() => () => { mounted.current = false; }, []);

  const setStep = useCallback((s: Step) => {
    if (s === 'confirm' && stepRef.current !== 'confirm') confirmShownAt.current = Date.now();
    stepRef.current = s;
    setStepState(s);
  }, []);

  /** Salir de la pantalla (Atrás o Cancelar). */
  const leave = useCallback(() => {
    if (busy.current) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  /** "Atrás" de la barra: en la confirmación vuelve al formulario (con resultado en duda, sale). */
  const back = useCallback(() => {
    if (busy.current) return;
    if (stepRef.current === 'confirm' && !inDoubtRef.current) { setError(null); setStep('form'); } else leave();
  }, [leave, setStep]);

  // Botón físico Atrás de Android
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (busy.current) return true;                    // mientras se envía, no sale (máx. 20 s)
        if (inDoubtRef.current) return false;             // resultado en duda: sale (T2)
        if (stepRef.current === 'confirm') { setError(null); setStep('form'); return true; }
        return false;                                     // en el formulario, sale como siempre
      });
      return () => sub.remove();
    }, [setStep]),
  );

  /**
   * Ejecuta la operación (transfer, deposit o withdraw).
   * @param key  huella de la operación (operationKey): misma huella → mismo p_request_id
   * @param exec llamada a lib/api con el p_request_id que recibe
   */
  const run = useCallback(async <T extends { receiptCode: string | null; duplicate: boolean }>(
    key: string,
    exec: (requestId: string) => Promise<T>,
    /** Si se pasa, se llama con el resultado en lugar de ir al comprobante (retiro sin tarjeta) */
    onDone?: (res: T) => void,
  ) => {
    if (busy.current) return;
    // Toque que llegó casi junto con el que abrió la confirmación: se ignora
    if (Date.now() - confirmShownAt.current < CONFIRM_GUARD_MS) return;
    busy.current = true;
    inDoubtRef.current = false;
    setSubmitting(true);
    setError(null);
    // Operación en duda con estos mismos datos (también de antes de cerrar la
    // app) → su identificador; si no, el de la pantalla (mismo al reintentar) o uno nuevo
    const pendingId = await pendingRequests.get(userId, key).catch(() => null);
    request.current = pendingId ? { id: pendingId, key } : requestIdFor(request.current, key, api.newRequestId);
    const requestId = request.current.id;
    try {
      // Se anota en duda antes de enviar y se olvida solo con respuesta definitiva
      const res = await executeWithPending(pendingRequests, { user: userId, key, requestId, exec });
      inDoubtRef.current = false;
      // Respuesta definitiva: la próxima operación es otra
      request.current = null;
      // Saldos actualizados (además llega por Realtime); no se espera para mostrar el comprobante
      bank.refreshSilently().catch(() => {});
      if (!mounted.current) return;
      if (onDone) { onDone(res); return; }
      if (!res.receiptCode) return;
      router.replace({
        pathname: '/comprobante/[code]',
        params: { code: res.receiptCode, nuevo: res.duplicate ? '2' : '1' },
      });
    } catch (err) {
      const doubt = isInDoubt(err);
      inDoubtRef.current = doubt;
      // El servidor dice que esa llave ya se usó con otros datos: la próxima es nueva
      if (err instanceof AppError && err.key === 'errors.requestIdReused') request.current = null;
      if (await bank.handleError(err)) return;
      if (!mounted.current) return;
      setError(err);
      // Resultado en duda: la operación pudo hacerse. Se recargan los saldos y,
      // al reintentar, la misma llave evita hacerla dos veces
      if (doubt) bank.refreshSilently().catch(() => {});
    } finally {
      busy.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }, [bank, router, userId]);

  /** Bloqueo de doble toque para acciones previas (p. ej. verificar la cuenta destino). */
  const guard = useCallback(async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    try {
      await fn();
    } finally {
      busy.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }, []);

  // Resultado en duda (corte, tiempo agotado o error desconocido): la pantalla
  // muestra "Reintentar" (misma llave), el aviso money.inDoubtNote y "Salir"
  const networkError = isInDoubt(error);

  // T2: con el resultado en duda se puede salir también con el gesto de iPhone
  // (estas pantallas lo tienen apagado para no salir a mitad de la operación)
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: networkError && !submitting });
  }, [navigation, networkError, submitting]);

  return { step, setStep, submitting, error, setError, networkError, run, guard, back, leave, mounted };
}

/**
 * ¿El resultado de la operación quedó en duda? Sí ante un corte de red, el
 * tiempo máximo agotado o un error que el servidor no explicó (p. ej. un
 * 502/504 → errors.generic). No ante un mensaje reconocido del servidor
 * (definitivo), un error de validación local ni la sesión vencida (AUTH:
 * BankProvider cierra la sesión).
 */
function isInDoubt(err: unknown): boolean {
  if (!(err instanceof AppError)) return !!err;
  if (err.definitive) return false;
  return err.code === 'NETWORK' || err.code === 'SERVER' || err.code === 'UNKNOWN';
}
