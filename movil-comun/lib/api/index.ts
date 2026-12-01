// =============================================================
// GlobitiFib · lib/api (apps de clientes Android e iPhone)
// ÚNICO módulo de las apps que habla con Supabase. Ningún otro archivo
// importa supabase-js: las pantallas solo usan las funciones de aquí.
//
// - El cliente de Supabase NO se exporta.
// - Todas las funciones lanzan AppError con una CLAVE de traducción
//   (lib/errors), nunca texto fijo en un idioma.
// - Nunca se escriben en consola la sesión, los tokens ni datos personales.
// - Ninguna regla de dinero vive aquí: el dinero se mueve (Paso 7) solo con
//   las funciones RPC de supabase/schema.sql (transfer, deposit, withdraw),
//   que validan dueño, saldo, estado, límites y banco abierto en el servidor.
// =============================================================

import 'react-native-url-polyfill/auto';
// crypto.getRandomValues y crypto.subtle.digest seguros para el PKCE de supabase-js
import './cryptoPolyfill';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as Linking from 'expo-linking';
import { AppState } from 'react-native';

import { looksLikeUsername, normEmail, normUsername, validateEmail } from '../../../shared/validation.js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';
import { currencyOf, currencyOfCountry, normalizeAlias, sortAccounts, toCents } from '../accounts/core.js';
import { NON_DEFINITIVE_KEYS } from '../accounts/pendingRequests.js';
import { AppError, appErrorFromMessage } from '../errors';
import { serverRejection } from '../errors/rejection';
import { encryptedStorage } from '../session/encryptedStorage';
import { estimateServerOffset, parseHttpDate } from '../session/inactivityCore.js';
import { classifyExchangeError, linkOutcome, parseAuthLink } from './authLink.js';
import { flipFirstLetter, isMissingFunction, loginLookupError, parseLoginLookup } from './loginLookup.js';
import { RPC_TIMEOUT_MS, RpcTimeoutError, callWithTimeout } from './rpcTimeout.js';
import {
  acceptArgs, clarifyArgs, installmentPayArgs, parseLiquidation, parseLoan, parseLoanDetail, parseLoanMoneyResult,
  parseLoanNotice, parseLoanStatusResult, parseLoanTerms, parsePartialResult, parsePazYSalvo, parsePrepaySim, parseQuote,
  parseRestructuring, parseSimulation, partialPayArgs, payArgs, prepayArgs, prepaySimArgs, quoteArgs, refinanceArgs,
  requestArgs, restructureAnswerArgs, simulateArgs,
} from './loanPayload.js';
import {
  acceptCardArgs, advanceArgs, cardMovementsArgs, parseAdvanceQuote, parseCard, parseCardConditions, parseCardMoneyResult,
  parseCardMovements, payCardArgs, purchaseArgs, quoteAdvanceArgs, rejectCardArgs, requestCardArgs,
} from './cardPayload.js';
import { claimArgs, parseClaim } from './claimPayload.js';
import { parseAccountState, parseBlock, parseNotices, pqrArgs, unblockArgs } from './blockPayload.js';
import { KYC_MAX_BYTES, isAlreadyUploaded, kycPhotoPath, parseKyc } from './kycPayload.js';
import { countryChangeArgs, parseCountryChange, parseCountryChanges } from './countryPayload.js';
import {
  BUSINESS_FIELDS, closeAccountArgs, editableFrom, MY_FIELDS, parseCloseResult, parseUpdateResult,
} from './profilePayload.js';
import {
  cashArgs, fxConvertArgs, fxSimulateArgs, fxTransferArgs, movementsArgs, parseBeneficiary, parseDepositReference,
  parseFxQuote, parseFxRate, parseFxResult, parseLookup, parseMovement, parseOperationResult,
  parseReceipt, parseWithdrawalCode, transferArgs, transferirArgs, parseBanks, parseFavorites,
} from './moneyPayload.js';
import { buildSignUpData, type ProfileType, type SignUpInput } from './signupData';

export type { Session };

// Clave con la que supabase-js guarda la sesión (cifrada, ver encryptedStorage)
const STORAGE_KEY = 'gb-auth-movil';
// Marca de "llegó un enlace de recuperación y falta crear la contraseña nueva"
// (se guarda CIFRADA en encryptedStorage, B4)
const RECOVERY_KEY = 'gb_recovery';
// Ruta de la app a la que vuelve el enlace del correo de recuperación
export const RECOVERY_PATH = 'nueva-contrasena';

// ---------- Cliente de Supabase (privado de este módulo) ----------
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: encryptedStorage,
    storageKey: STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    // En una app no hay URL del navegador: los enlaces se procesan a mano (handleAuthUrl)
    detectSessionInUrl: false,
    // PKCE: los enlaces del correo traen solo un ?code= de un solo uso, que se
    // canjea con el verificador guardado (cifrado) en ESTE celular (M1)
    flowType: 'pkce',
  },
});

// Renovación automática del token solo con la app en primer plano
// (recomendación de Supabase para React Native).
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

// =============================================================
// Traducción de errores de Supabase Auth (equivalente a web/js/api.js)
// =============================================================

type AuthLikeError = { code?: unknown; message?: unknown; status?: unknown; name?: unknown };

/**
 * Convierte un error de Supabase Auth en AppError.
 * @param context 'signup' durante el registro: el fallo genérico del trigger
 *   handle_new_user ("Database error saving new user") se muestra con un
 *   mensaje NEUTRO que no revela qué dato existe (riesgo D3 aceptado).
 */
function authError(err: unknown, context?: 'signup'): AppError {
  const e = (err ?? {}) as AuthLikeError;
  const code = String(e.code ?? '');
  const msg = String(e.message ?? '');
  const status = typeof e.status === 'number' ? e.status : undefined;

  if (code === 'unexpected_failure' || /database error saving new user/i.test(msg)) {
    return new AppError(context === 'signup' ? 'errors.signupNeutral' : 'errors.generic', 'SERVER');
  }

  const byCode: Record<string, [string, AppError['code']]> = {
    invalid_credentials: ['errors.invalidCredentials', 'VALIDATION'],
    // Correo ya registrado: mensaje neutro, no confirma que exista
    user_already_exists: ['errors.emailExistsNeutral', 'VALIDATION'],
    email_exists: ['errors.emailExistsNeutral', 'VALIDATION'],
    weak_password: ['errors.weakPassword', 'VALIDATION'],
    over_request_rate_limit: ['errors.rateLimit', 'SERVER'],
    over_email_send_rate_limit: ['errors.rateLimit', 'SERVER'],
    email_not_confirmed: ['errors.emailNotConfirmed', 'VALIDATION'],
    // Código de verificación del correo malo o vencido
    otp_expired: ['errors.codeInvalid', 'VALIDATION'],
    otp_disabled: ['errors.codeInvalid', 'VALIDATION'],
    same_password: ['errors.samePassword', 'VALIDATION'],
    email_address_invalid: ['errors.emailInvalid', 'VALIDATION'],
    validation_failed: ['errors.emailInvalid', 'VALIDATION'],
    signup_disabled: ['errors.signupDisabled', 'SERVER'],
    session_not_found: ['errors.sessionExpired', 'AUTH'],
    refresh_token_not_found: ['errors.sessionExpired', 'AUTH'],
  };
  const hit = byCode[code];
  if (hit) return new AppError(hit[0], hit[1]);

  if (/invalid login credentials/i.test(msg)) return new AppError('errors.invalidCredentials', 'VALIDATION');
  if (/already registered|already exists/i.test(msg)) return new AppError('errors.emailExistsNeutral', 'VALIDATION');
  if (status === 429 || /rate limit/i.test(msg)) return new AppError('errors.rateLimit', 'SERVER');
  // supabase-js convierte CUALQUIER respuesta 5xx en AuthRetryableFetchError (el mismo
  // error que un corte de red). Si hubo respuesta (status >= 500), el internet funciona:
  // falló el servidor (p. ej. el SMTP o la plantilla al enviar la recuperación).
  if (typeof status === 'number' && status >= 500) {
    if (/sending|email|smtp|mail/i.test(msg)) return new AppError('errors.emailSend', 'SERVER');
    return new AppError('errors.serverDown', 'SERVER');
  }
  if (e.name === 'AuthRetryableFetchError' || status === 0
      || /network request failed|failed to fetch|networkerror|load failed|timeout/i.test(msg)) {
    return new AppError('errors.network', 'NETWORK');
  }
  if (/email not confirmed/i.test(msg)) return new AppError('errors.emailNotConfirmed', 'VALIDATION');
  if (/should be different/i.test(msg)) return new AppError('errors.samePassword', 'VALIDATION');
  if (/password should be|weak password/i.test(msg)) return new AppError('errors.weakPassword', 'VALIDATION');
  if (/invalid.*email|email.*invalid/i.test(msg)) return new AppError('errors.emailInvalid', 'VALIDATION');
  if (/signups? not allowed|signup.*disabled/i.test(msg)) return new AppError('errors.signupDisabled', 'SERVER');
  if (/session.*missing|refresh token/i.test(msg)) return new AppError('errors.sessionExpired', 'AUTH');
  return new AppError(context === 'signup' ? 'errors.signupNeutral' : 'errors.generic', 'UNKNOWN');
}

/** Error al leer datos (PostgREST): genérico, sin detalles técnicos. */
function dataError(err: unknown): AppError {
  const e = (err ?? {}) as AuthLikeError;
  const msg = String(e.message ?? '');
  if (/network request failed|failed to fetch|networkerror|timeout/i.test(msg)) {
    return new AppError('errors.network', 'NETWORK');
  }
  if (/jwt/i.test(msg) || e.code === 'PGRST301' || e.code === '42501') {
    return new AppError('errors.sessionExpired', 'AUTH');
  }
  return new AppError('home.loadError', 'SERVER');
}

// =============================================================
// Registro
// =============================================================

// Tipos del registro y armado de los metadatos (función pura, probada contra el esquema)
export type { BusinessInput, Country, GuardianInput, ProfileType, SignUpInput } from './signupData';

/**
 * Registra un usuario nuevo. El servidor (trigger handle_new_user, V2.4.0)
 * valida de nuevo TODO, calcula si es menor con birth_date, arma full_name con
 * los nombres y crea el perfil, los datos de empresa (si aplica) y las cuentas
 * según el tipo de registro. Las claves de options.data son las que lee
 * handle_new_user. NO se envía full_name ni is_minor (los calcula el servidor)
 * ni las fechas de aceptación o autorización (las pone el servidor).
 * @returns needsConfirmation true si Supabase pide confirmar el correo
 */
export async function signUp(input: SignUpInput): Promise<{ needsConfirmation: boolean }> {
  const data = buildSignUpData(input);

  let result;
  try {
    result = await supabase.auth.signUp({
      email: normEmail(input.email),
      password: input.password,
      options: {
        // Si algún día se activa "Confirm email", el enlace vuelve a la app
        emailRedirectTo: confirmRedirectUrl(),
        data,
      },
    });
  } catch (err) {
    throw authError(err, 'signup');
  }
  if (result.error) throw authError(result.error, 'signup');

  // Con "Confirm email" activo, un correo ya registrado llega como usuario
  // sin identidades: mismo mensaje neutro.
  const user = result.data?.user;
  if (user && Array.isArray(user.identities) && user.identities.length === 0) {
    throw new AppError('errors.emailExistsNeutral', 'VALIDATION');
  }
  if (result.data?.session) {
    await clearRecoveryPending();
    return { needsConfirmation: false };
  }
  // Sin sesión: Supabase Auth cree que falta confirmar el correo. Desde la
  // migración 73 la base lo confirma al registrarse (1 dic 2026, sin código por
  // correo), así que se intenta entrar de una vez. Si el servidor aún no tiene la
  // 73 (o se vuelve a exigir la verificación), sigue la pantalla del código.
  try {
    await signInWithEmail(normEmail(input.email), input.password);
    return { needsConfirmation: false };
  } catch {
    return { needsConfirmation: true };
  }
}

/**
 * Verifica el correo con el código de 6 dígitos que llegó al registrarse.
 * Se usa un cliente de Supabase APARTE, sin guardar nada: la verificación abre
 * una sesión, pero la usuaria quiere que después se inicie sesión a mano, así
 * que esa sesión se cierra enseguida y la app nunca la ve.
 */
export async function verifySignupCode(email: string, code: string): Promise<void> {
  const token = String(code).replace(/\D/g, '');
  if (token.length !== SIGNUP_CODE_LENGTH) throw new AppError('errors.codeInvalid', 'VALIDATION');
  const temp = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  let result;
  try {
    result = await temp.auth.verifyOtp({ email: normEmail(email), token, type: 'signup' });
  } catch (err) {
    throw authError(err);
  }
  if (result.error) {
    const e = authError(result.error);
    // Un código malo puede llegar como 403 sin código conocido
    throw e.key === 'errors.generic' ? new AppError('errors.codeInvalid', 'VALIDATION') : e;
  }
  // Cierra la sesión que abrió la verificación (también en el servidor)
  await temp.auth.signOut().catch(() => {});
}

/** Vuelve a enviar el código de verificación del correo. */
export async function resendSignupCode(email: string): Promise<void> {
  let result;
  try {
    result = await supabase.auth.resend({ type: 'signup', email: normEmail(email) });
  } catch (err) {
    throw authError(err);
  }
  if (result.error) throw authError(result.error);
}

/** Dígitos del código de verificación del correo (GOTRUE_MAILER_OTP_LENGTH, 6 por defecto). */
export const SIGNUP_CODE_LENGTH = 6;

// =============================================================
// Inicio y cierre de sesión
// =============================================================

/** Datos del registro que ya están en uso (true = ya lo tiene otro cliente). */
export type TakenFields = { username: boolean; email: boolean; phone: boolean; doc: boolean };

/**
 * Migración 38: pregunta al servidor si el usuario, el correo, el celular o el
 * documento ya están en uso, para avisarlo en el mismo paso del registro
 * (pedido del cliente: aviso claro en vez del mensaje neutro). Solo se envía
 * lo que se quiere revisar. Si falla la red o el servidor no tiene la 38,
 * devuelve null y el registro sigue: handle_new_user vuelve a revisar todo.
 */
export async function checkSignupTaken(q: {
  username?: string; email?: string; country?: string; phone?: string; docType?: string; docNumber?: string;
}): Promise<TakenFields | null> {
  try {
    const { data, error } = await supabase.rpc('registro_disponible', {
      p_username: q.username ?? null,
      p_email: q.email ? normEmail(q.email) : null,
      p_country: q.country ?? null,
      p_phone: q.phone ?? null,
      p_doc_type: q.docType ?? null,
      p_doc_number: q.docNumber ?? null,
    });
    if (error || !data || typeof data !== 'object') return null;
    const d = data as Record<string, unknown>;
    return { username: d.username === true, email: d.email === true, phone: d.phone === true, doc: d.doc === true };
  } catch {
    return null;
  }
}

/**
 * Inicia sesión SOLO con nombre de usuario y contraseña (decisión del cliente,
 * V2.4.0).
 * Paso 1 (V2.5.0 · 25, A4): login_lookup(usuario, contraseña) responde
 *   ok → el correo; invalid → el MISMO mensaje genérico de siempre (no se sabe
 *   si el usuario existe); locked → "Demasiados intentos. Espera N minutos…"
 *   (cuenta por el TEXTO del usuario, exista o no: no revela nada);
 *   inactive → "Tu usuario está inactivo…" (solo con la contraseña correcta).
 *   Si el servidor todavía no tiene la 25 (función inexistente), se usa
 *   login_email_for_username como antes: correo o null (genérico).
 * Paso 2: signInWithPassword con ese correo, como siempre.
 */
export async function signIn(username: string, password: string): Promise<Session> {
  // Con "@" es un CORREO (30 nov 2026, decisión de la usuaria: se entra con correo o
  // con usuario): va directo a Supabase Auth, con los mismos mensajes neutros.
  if (username.includes('@')) {
    if (validateEmail(username) || !password) throw new AppError('errors.invalidCredentials', 'VALIDATION');
    return signInWithEmail(normEmail(username), password);
  }
  // Sin forma de usuario o sin contraseña: mismo mensaje, sin llamar al servidor
  if (!looksLikeUsername(username) || !password) throw new AppError('errors.invalidCredentials', 'VALIDATION');
  const args = { p_username: normUsername(username), p_password: password };
  let email: string | null = null;
  // 54: si el servidor dice que entró con la primera letra cambiada, se usa esa variante
  let finalPassword = password;
  try {
    const { data, error } = await supabase.rpc('login_lookup', args);
    if (error && isMissingFunction(error)) {
      // Respaldo: servidor sin la migración 25
      const old = await supabase.rpc('login_email_for_username', args);
      if (old.error) throw old.error;
      email = typeof old.data === 'string' && old.data ? old.data : null;
    } else {
      if (error) throw error;
      const lookup = parseLoginLookup(data);
      if ((lookup.status === 'ok' || lookup.status === 'inactive') && 'flipped' in lookup && lookup.flipped) {
        finalPassword = flipFirstLetter(password) ?? password;
      }
      // 52: usuario BLOQUEADO con su correo → entra en "modo bloqueado" (solo ve su bloqueo
      // y pide el desbloqueo; el servidor sigue cerrando todo lo demás). Sin la 52: el aviso de siempre.
      if (lookup.status === 'inactive' && lookup.email) {
        email = lookup.email;
      } else {
        const denied = loginLookupError(lookup);
        if (denied) throw new AppError(denied.key, 'VALIDATION', denied.params);
        email = lookup.status === 'ok' ? lookup.email : null;
      }
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    const e = (err ?? {}) as AuthLikeError;
    const msg = String(e.message ?? '');
    if (/network request failed|failed to fetch|networkerror|load failed|timeout/i.test(msg)) {
      throw new AppError('errors.network', 'NETWORK');
    }
    throw new AppError('errors.generic', 'SERVER');
  }
  if (!email) throw new AppError('errors.invalidCredentials', 'VALIDATION');
  return signInWithEmail(normEmail(email), finalPassword);
}

/** Último paso del ingreso (con usuario o con correo): Supabase Auth con el correo. */
async function signInWithEmail(email: string, password: string): Promise<Session> {
  let result;
  try {
    result = await supabase.auth.signInWithPassword({ email, password });
  } catch (err) {
    throw authError(err);
  }
  if (result.error || !result.data.session) {
    const e = authError(result.error);
    // Correo sin verificar: se lleva el correo para abrir la pantalla del código
    if (e.key === 'errors.emailNotConfirmed') throw new AppError(e.key, e.code, { email });
    throw e;
  }
  // Un inicio de sesión normal descarta cualquier recuperación pendiente
  await clearRecoveryPending();
  return result.data.session;
}

/** Cierra la sesión en este celular. Aunque falle la red, borra lo local. */
export async function signOut(): Promise<void> {
  await clearRecoveryPending();
  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
  } catch {
    // N4: si supabase-js no pudo cerrar, se borra a mano TODO lo de la sesión:
    // sesión cifrada, usuario, verificadores PKCE (gb-auth-movil-code-verifier,
    // gb-auth-movil-flow-…) y la marca de recuperación
    // R1: si no se pueden listar las claves, se borran al menos las conocidas
    await encryptedStorage
      .removeWhere(
        (name) => name === STORAGE_KEY || name.startsWith(STORAGE_KEY + '-') || name === RECOVERY_KEY,
        [STORAGE_KEY, STORAGE_KEY + '-user', STORAGE_KEY + '-code-verifier',
         STORAGE_KEY + '-flows-code-verifier', RECOVERY_KEY],
      )
      .catch(() => {});
  }
}

/** Sesión actual o null. */
export async function getSession(): Promise<Session | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session ?? null;
  } catch {
    return null;
  }
}

/**
 * Escucha los cambios de sesión. El callback va en un setTimeout para no
 * llamar a Supabase dentro del callback (recomendación oficial).
 */
export function onAuthChange(cb: (session: Session | null) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => cb(session), 0);
  });
  return () => data.subscription.unsubscribe();
}

// =============================================================
// Enlaces del correo: recuperación de contraseña y confirmación (PKCE)
// =============================================================
//
// Flujo PKCE (revisión de seguridad del Paso 5, M1): al pedir el correo,
// supabase-js genera un "verificador" secreto y lo guarda en el almacenamiento
// de la sesión, que es CIFRADO (encryptedStorage, claves
// "gb-auth-movil-code-verifier" y "gb-auth-movil-flow-…"). El enlace del
// correo solo trae un "code" de un solo uso, que se canjea junto con ese
// verificador. Por eso un enlace que no se pidió desde ESTE celular no sirve.
// Nunca se aceptan tokens en la URL (ver authLink.js).

let recoveryPendingMem = false;
let pendingLinkError: string | null = null;
// Último enlace procesado en esta ejecución (además del hash guardado, B1)
let lastHandledHash = '';
const LAST_LINK_KEY = 'gb_last_link_sha256';

/** Dirección de la app a la que vuelve el enlace de recuperación (Expo Go: exp://…/--/nueva-contrasena). */
export function recoveryRedirectUrl(): string {
  return Linking.createURL(RECOVERY_PATH);
}

/** Dirección raíz de la app (vuelta del correo de confirmación, si se activa "Confirm email"). */
export function confirmRedirectUrl(): string {
  return Linking.createURL('/');
}

/** Envía el correo para restablecer la contraseña (guarda el verificador PKCE cifrado). */
export async function requestPasswordReset(email: string): Promise<void> {
  let result;
  try {
    result = await supabase.auth.resetPasswordForEmail(normEmail(email), { redirectTo: recoveryRedirectUrl() });
  } catch (err) {
    throw authError(err);
  }
  if (result.error) throw authError(result.error);
}

/** Cambia la contraseña del usuario con sesión (flujo de recuperación). */
export async function updatePassword(newPassword: string): Promise<void> {
  let result;
  try {
    result = await supabase.auth.updateUser({ password: newPassword });
  } catch (err) {
    throw authError(err);
  }
  if (result.error) throw authError(result.error);
  await clearRecoveryPending();
}

/** Resultado de cambiar la contraseña con la sesión iniciada (migración 61). */
export type ChangePasswordResult =
  | { status: 'ok' }
  | { status: 'wrong_current'; attemptsLeft: number }
  | { status: 'locked'; retryAfterSeconds: number };

/**
 * Migración 61: cambia la contraseña con la sesión iniciada. El servidor
 * verifica la actual, limita a 5 fallos en 15 min, cierra las otras sesiones
 * y envía el correo de aviso. Los errores de la regla de la nueva llegan como
 * mensajes del servidor (traducidos con table.json).
 */
export async function changeMyPassword(current: string, next: string): Promise<ChangePasswordResult> {
  const r = (await callRpc('cambiar_mi_contrasena', { p_actual: current, p_nueva: next })) as Record<string, unknown> | null;
  if (r?.status === 'ok') return { status: 'ok' };
  if (r?.status === 'locked') return { status: 'locked', retryAfterSeconds: Math.max(1, Number(r.retry_after_seconds) || 900) };
  if (r?.status === 'wrong_current') return { status: 'wrong_current', attemptsLeft: Math.max(0, Number(r.attempts_left) || 0) };
  throw new AppError('errors.generic');
}

// ---------- Migración 69: eliminar la cuenta (lo aprueba el administrador) ----------
export type DeletionStatus = 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';
export type DeletionRequest = {
  id: string; status: DeletionStatus; reason: string | null; requestedAt: string; resolvedAt: string | null; note: string | null;
};

function parseDeletion(r: unknown): DeletionRequest | null {
  const o = r as Record<string, unknown> | null;
  if (!o || typeof o.id !== 'string') return null;
  const st = ['pendiente', 'aprobada', 'rechazada', 'cancelada'].includes(String(o.status)) ? (o.status as DeletionStatus) : 'pendiente';
  return {
    id: o.id, status: st, reason: typeof o.reason === 'string' ? o.reason : null,
    requestedAt: String(o.requested_at ?? ''), resolvedAt: typeof o.resolved_at === 'string' ? o.resolved_at : null,
    note: typeof o.note === 'string' ? o.note : null,
  };
}

/** La última solicitud de eliminación del cliente (o null si nunca pidió una). */
export async function getMyDeletionRequest(): Promise<DeletionRequest | null> {
  return parseDeletion(await callRpc('mi_solicitud_eliminacion', {}));
}

/** Pide eliminar la cuenta (si ya hay una pendiente, devuelve la misma). */
export async function requestAccountDeletion(reason: string): Promise<DeletionRequest> {
  const r = parseDeletion(await callRpc('solicitar_eliminacion_cuenta', { p_reason: reason.trim() || null }));
  if (!r) throw new AppError('errors.generic');
  return r;
}

/** Retira la solicitud pendiente. */
export async function cancelAccountDeletion(): Promise<DeletionRequest> {
  const r = parseDeletion(await callRpc('cancelar_solicitud_eliminacion', {}));
  if (!r) throw new AppError('errors.generic');
  return r;
}

/** SHA-256 (hex) de un texto: se guarda el hash del enlace, nunca el enlace. */
function sha256(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
}

/** ¿Este enlace ya se procesó? (memoria o hash guardado, B1) */
async function wasHandled(hash: string): Promise<boolean> {
  if (!hash) return false;
  if (hash === lastHandledHash) return true;
  try {
    return (await AsyncStorage.getItem(LAST_LINK_KEY)) === hash;
  } catch {
    return false;
  }
}

/**
 * Marca un enlace como ya procesado (N2: solo cuando el resultado es
 * definitivo; nunca tras un error de red, para poder reintentarlo).
 */
async function rememberHandled(hash: string): Promise<void> {
  if (!hash) return;
  lastHandledHash = hash;
  if (retryable?.hash === hash) retryable = null;
  await AsyncStorage.setItem(LAST_LINK_KEY, hash).catch(() => {});
}

// Enlace que falló por red y se puede reintentar (solo en memoria; nunca se guarda)
let retryable: { url: string; hash: string } | null = null;

export type LinkResult = 'recovery' | 'session' | 'error' | 'retry' | 'confirmSignOut' | 'none';

/**
 * Procesa un enlace profundo que abrió la app.
 *  - Solo acepta los enlaces propios validados por parseAuthLink (ruta
 *    nueva-contrasena o raíz, con ?code= de PKCE). Cualquier otro se ignora.
 *  - El mismo enlace no se procesa dos veces (hash SHA-256 en AsyncStorage,
 *    B1), pero el hash se guarda SOLO con un resultado definitivo (N2).
 *  - Si YA hay una sesión abierta, NO se toca nada y se devuelve
 *    'confirmSignOut' (N3): la interfaz pregunta al usuario y, si acepta,
 *    llama a discardSessionForLink.
 * @returns 'recovery' (hay que crear contraseña nueva), 'session' (correo
 *   confirmado), 'error' (ver consumeLinkError), 'retry' (falló la red; se
 *   puede reintentar con retryPendingLink), 'confirmSignOut' o 'none'
 */
export async function handleAuthUrl(url: string | null): Promise<LinkResult> {
  const link = parseAuthLink(url, { recovery: recoveryRedirectUrl(), confirm: confirmRedirectUrl() });
  if (!link || !url) return 'none';

  let hash = '';
  try {
    hash = await sha256(url);
  } catch { /* sin hash no se puede descartar un duplicado; el code de PKCE igual es de un solo uso */ }
  if (await wasHandled(hash)) return 'none';

  // R3: si el mismo enlace llega dos veces casi a la vez (getInitialURL y el
  // evento 'url'), solo lo procesa la primera entrega; la segunda se ignora
  if (hash) {
    if (linksInFlight.has(hash)) return 'none';
    linksInFlight.add(hash);
  }
  try {
    return await processLink(link, url, hash);
  } finally {
    if (hash) linksInFlight.delete(hash);
  }
}

// Hashes de enlaces que se están procesando en este momento (R3)
const linksInFlight = new Set<string>();

/** Procesa un enlace ya validado y no duplicado (lo llama handleAuthUrl). */
async function processLink(
  link: NonNullable<ReturnType<typeof parseAuthLink>>,
  url: string,
  hash: string,
): Promise<LinkResult> {
  if (link.kind === 'error') {
    await rememberHandled(hash);
    pendingLinkError = link.reason === 'expired' ? 'errors.linkExpired' : 'errors.linkInvalid';
    return 'error';
  }

  // N3: con una sesión abierta no se reemplaza ni se cierra sin preguntar
  if (await getSession()) return 'confirmSignOut';

  let result;
  try {
    result = await supabase.auth.exchangeCodeForSession(link.code, link.flowId ? { flowId: link.flowId } : undefined);
  } catch (err) {
    result = { data: { session: null }, error: err as { name?: unknown; status?: unknown; message?: unknown } };
  }

  if (result.error || !result.data.session) {
    const kind = classifyExchangeError(result.error ?? null);
    if (kind === 'retry') {
      // N2: no se marca como usado; se puede reintentar con el mismo enlace
      retryable = { url, hash };
      pendingLinkError = 'errors.linkNetwork';
      return 'retry';
    }
    await rememberHandled(hash);
    pendingLinkError = kind === 'otherDevice' ? 'errors.linkOtherDevice' : 'errors.linkExpired';
    return 'error';
  }
  await rememberHandled(hash);

  // supabase-js devuelve redirectType ('recovery' si el verificador era de
  // recuperación) aunque sus tipos no lo declaran
  const redirectType = (result.data as { redirectType?: unknown }).redirectType;
  const outcome = linkOutcome(link.kind, redirectType);

  // La ruta de recuperación exige un verificador de recuperación pedido en este celular
  if (outcome === 'invalid') {
    await signOut();
    pendingLinkError = 'errors.linkInvalid';
    return 'error';
  }

  // N6: si el verificador era de recuperación, se trata como recuperación aunque
  // el enlace haya llegado a la raíz (nunca queda una sesión abierta en "inicio")
  if (outcome === 'recovery') {
    // B4: la marca se guarda cifrada; si no se puede guardar, no se sigue
    try {
      await encryptedStorage.setItem(RECOVERY_KEY, '1');
    } catch {
      await signOut();
      pendingLinkError = 'errors.generic';
      return 'error';
    }
    recoveryPendingMem = true;
    return 'recovery';
  }
  return 'session';
}

/** ¿Hay un enlace que falló por red y se puede reintentar? */
export function hasRetryableLink(): boolean {
  return retryable !== null;
}

/** Reintenta el último enlace que falló por red (N2). */
export async function retryPendingLink(): Promise<LinkResult> {
  const pending = retryable;
  if (!pending) return 'none';
  retryable = null;
  return handleAuthUrl(pending.url);
}

/**
 * El usuario decidió NO usar el enlace (Cancelar en el diálogo de N3): la
 * sesión sigue abierta y el enlace no se vuelve a ofrecer.
 */
export async function ignoreLink(url: string): Promise<void> {
  try {
    await rememberHandled(await sha256(url));
  } catch { /* se ignora */ }
}

/**
 * El usuario aceptó cerrar su sesión para usar el enlace (Continuar en el
 * diálogo de N3). Decisión documentada: se cierra la sesión y se pide un
 * enlace NUEVO, sin intentar el canje. Al cerrar sesión supabase-js borra los
 * verificadores PKCE, y no hay forma segura de saber si el verificador era
 * del mismo usuario; pedir un enlace nuevo es lo más simple y seguro.
 */
export async function discardSessionForLink(url: string): Promise<void> {
  await ignoreLink(url);
  await signOut();
  pendingLinkError = 'session.linkWithSession';
}

/** ¿Hay una recuperación de contraseña pendiente? (memoria o almacenamiento cifrado) */
export async function isRecoveryPending(): Promise<boolean> {
  if (recoveryPendingMem) return true;
  try {
    return (await encryptedStorage.getItem(RECOVERY_KEY)) === '1';
  } catch {
    return false;
  }
}

/** Borra la marca de recuperación pendiente. */
export async function clearRecoveryPending(): Promise<void> {
  recoveryPendingMem = false;
  await encryptedStorage.removeItem(RECOVERY_KEY).catch(() => {});
}

/** Devuelve (una sola vez) la clave i18n del aviso que dejó el último enlace, o null. */
export function consumeLinkError(): string | null {
  const k = pendingLinkError;
  pendingLinkError = null;
  return k;
}

// =============================================================
// Hora del servidor (N5: referencia para el cierre por inactividad)
// =============================================================

/**
 * Diferencia (ms) entre la hora de Supabase y la del celular, o null sin red.
 * Usa la cabecera HTTP Date de una petición ligera al chequeo de salud de
 * Supabase Auth (GET /auth/v1/health, con la Publishable key). No envía ni
 * recibe datos personales ni la sesión. Espera como máximo 5 segundos.
 */
export async function fetchServerOffset(): Promise<number | null> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 5000);
  const sentAt = Date.now();
  try {
    const res = await fetch(SUPABASE_URL + '/auth/v1/health', {
      method: 'GET',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Cache-Control': 'no-cache' },
      signal: controller?.signal,
    });
    const receivedAt = Date.now();
    // La cabecera Date sirve aunque la respuesta no sea 200
    return estimateServerOffset({ serverDateMs: parseHttpDate(res.headers.get('date')), sentAt, receivedAt });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// =============================================================
// Datos del usuario (RLS solo deja leer el propio perfil)
// =============================================================

export type MyProfile = {
  /** id del usuario (auth.uid()); solo para filtrar sus propias filas */
  id: string;
  fullName: string;
  /** Primer nombre (V2.4.0); vacío en perfiles anteriores */
  firstName: string;
  /** Nombre de usuario (V2.4.0); vacío si el admin aún no se lo asignó */
  username: string;
  role: string;
  active: boolean;
  profileType: ProfileType;
  /** Menor de edad (lo calcula el servidor): no puede solicitar créditos (V2.6.0) */
  isMinor: boolean;
  /** País (V2.9.0 · 29): CO → cuentas y créditos en COP; US → en USD */
  country: 'CO' | 'US';
  /** Moneda de su país: la de las cuentas y créditos nuevos */
  currency: 'COP' | 'USD';
  /** V2.14.0 (34): cumplió 18 con tarjeta de identidad; solo un AVISO para actualizar el documento */
  docUpdateRequired: boolean;
};

/** Perfil del usuario con sesión (nombre, usuario, rol, si está activo y tipo de registro). */
export async function getMyProfile(): Promise<MyProfile | null> {
  const session = await getSession();
  const uid = session?.user?.id;
  if (!uid) throw new AppError('errors.sessionExpired', 'AUTH');
  let result;
  try {
    result = await supabase
      .from('profiles')
      .select('id, full_name, first_name, username, role, active, profile_type, is_minor, country, doc_update_required')
      .eq('id', uid)
      .maybeSingle();
  } catch (err) {
    throw dataError(err);
  }
  if (result.error) throw dataError(result.error);
  const row = result.data as Record<string, unknown> | null;
  if (!row) return null;
  const pt = String(row.profile_type ?? 'personal');
  return {
    id: uid,
    fullName: String(row.full_name ?? ''),
    firstName: String(row.first_name ?? ''),
    username: String(row.username ?? ''),
    role: String(row.role ?? ''),
    active: row.active === true,
    profileType: pt === 'business' || pt === 'both' ? pt : 'personal',
    isMinor: row.is_minor === true,
    country: row.country === 'US' ? 'US' : 'CO',
    currency: currencyOfCountry(row.country),
    docUpdateRequired: row.doc_update_required === true,
  };
}

// =============================================================
// Cuentas (Paso 6). Se leen por RLS (accounts_select: owner_id = auth.uid()
// o admin). Además se filtra SIEMPRE por owner_id: si quien tiene la sesión
// fuera el administrador, RLS le dejaría ver todas, y esta app no debe
// mostrarlas (la app ni siquiera llama esto si el rol no es client).
// Abrir cuenta y cambiar el alias: SOLO con las RPC open_account y
// set_account_alias (security definer); el saldo nunca se escribe aquí.
// =============================================================

export type Account = {
  id: string;
  /** Número completo de 10 dígitos (se muestra enmascarado salvo que el cliente pida verlo) */
  number: string;
  type: 'ahorros' | 'corriente';
  category: 'personal' | 'empresa';
  alias: string | null;
  /** Saldo en centavos enteros (null si el servidor devolvió algo inválido) */
  balanceCents: number | null;
  /** Moneda de la cuenta (V2.9.0 · 29): la del país del cliente al abrirla; no cambia */
  currency: 'COP' | 'USD';
  /** 'cerrada' desde la V2.13.0 (33): ya no opera; el saldo pasó a otra cuenta */
  status: 'activa' | 'bloqueada' | 'cerrada';
  isPrimary: boolean;
  /** Fecha de apertura (ISO, UTC) */
  createdAt: string;
};

/** Convierte una fila de accounts en Account (sin confiar en la forma). */
function toAccount(row: Record<string, unknown>): Account {
  return {
    id: String(row.id ?? ''),
    number: String(row.number ?? ''),
    type: row.type === 'corriente' ? 'corriente' : 'ahorros',
    category: row.category === 'empresa' ? 'empresa' : 'personal',
    alias: typeof row.alias === 'string' && row.alias ? row.alias : null,
    balanceCents: toCents(row.balance),
    currency: currencyOf(row.currency),
    status: row.status === 'bloqueada' || row.status === 'cerrada' ? row.status : 'activa',
    isPrimary: row.is_primary === true,
    createdAt: String(row.created_at ?? ''),
  };
}

/** Cuentas del cliente con sesión (principal primero, luego por fecha de apertura). */
export async function listMyAccounts(): Promise<Account[]> {
  const session = await getSession();
  const uid = session?.user?.id;
  if (!uid) throw new AppError('errors.sessionExpired', 'AUTH');
  let result;
  try {
    result = await supabase
      .from('accounts')
      .select('id, number, type, category, alias, balance, currency, status, is_primary, created_at')
      .eq('owner_id', uid)
      .eq('is_system', false)
      .order('created_at', { ascending: true });
  } catch (err) {
    throw dataError(err);
  }
  if (result.error) throw dataError(result.error);
  const rows = (result.data ?? []) as Record<string, unknown>[];
  return sortAccounts(rows.map(toAccount));
}

export type BankRules = {
  /** settings.max_accounts_per_user (null si no se pudo leer) */
  maxAccounts: number | null;
  /** settings.bank_open: con el banco cerrado las RPC de clientes responden error */
  bankOpen: boolean;
  /** settings.deposits_enabled / withdrawals_enabled (Paso 7) */
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  /**
   * Límites en centavos (null si no se pudieron leer). SOLO para informar en
   * la pantalla: quien los aplica es el servidor (transfer, deposit, withdraw).
   */
  maxTransferCents: number | null;
  maxDepositCents: number | null;
  maxWithdrawCents: number | null;
  dailyTransferCents: number | null;
  dailyDepositCents: number | null;
  dailyWithdrawCents: number | null;
  /**
   * Migración 18: a una cuenta ajena no inscrita, o inscrita hace menos de
   * newBeneficiaryHours, se envía máximo newBeneficiaryDailyCents al día.
   * null si la base aún no tiene la 18 (solo para informar).
   */
  newBeneficiaryHours: number | null;
  newBeneficiaryDailyCents: number | null;
  /** Migración 21: true = a otra persona solo se transfiere con su cuenta inscrita (null sin la 21) */
  requireBeneficiary: boolean | null;
  /**
   * Créditos (V2.6.0 · 26). SOLO para armar el formulario e informar: el
   * servidor vuelve a revisar todo. null si la base aún no tiene la 26.
   */
  loans: LoanRules | null;
  /**
   * V2.9.0 (29) · Límites POR MONEDA: COP de settings y USD de country_settings
   * (valores de demostración del banco en EE. UU.). Con limitsFor(rules,
   * moneda, menor) la pantalla toma los de la cuenta que se usa. Solo para
   * informar: el servidor aplica los suyos (_settings_for_user).
   */
  byCurrency: { COP: MoneyLimits; USD: MoneyLimits | null };
};

/** Límites de una moneda (centavos; null si no se pudo leer). */
export type MoneyLimits = {
  currency: 'COP' | 'USD';
  maxTransferCents: number | null;
  dailyTransferCents: number | null;
  newBeneficiaryDailyCents: number | null;
  maxWithdrawCents: number | null;
  dailyWithdrawCents: number | null;
  maxDepositCents: number | null;
  dailyDepositCents: number | null;
  /** Mínimos y múltiplo del efectivo (USD: country_settings; COP: null → los de siempre) */
  minWithdrawCents: number | null;
  withdrawStepCents: number | null;
  minDepositCents: number | null;
  /** V2.14.0 (34): límites de los menores de edad (se aplica el menor entre los dos) */
  minorMaxTransferCents: number | null;
  minorDailyTransferCents: number | null;
  minorMaxWithdrawCents: number | null;
  minorDailyWithdrawCents: number | null;
  /** Créditos en esa moneda (USD desde la 31) */
  loanMinCents: number | null;
  loanMaxCents: number | null;
  /** Valores de demostración (country_settings.is_demo) */
  isDemo: boolean;
};

export type LoanRules = {
  enabled: boolean;
  minCents: number | null;
  maxCents: number | null;
  /** Plazos en meses (settings.loan_terms) */
  terms: number[];
  /** Tasa mensual por defecto (%), para la simulación */
  defaultRate: number | null;
  lateRate: number | null;
  maxPerClient: number | null;
  offerDays: number | null;
  usuryRateEa: number | null;
  maxDebtRatio: number | null;
};

/** Límite positivo en centavos o null. */
function limitCents(v: unknown): number | null {
  const c = toCents(v);
  return c !== null && c > 0 ? c : null;
}

const RULES_COLUMNS = 'max_accounts_per_user, bank_open, deposits_enabled, withdrawals_enabled, max_transfer, max_deposit, '
  + 'max_withdraw, daily_transfer_limit, daily_deposit_limit, daily_withdraw_limit, '
  + 'new_beneficiary_hours, new_beneficiary_daily_limit, require_beneficiary';
const LOAN_RULES_COLUMNS = 'loans_enabled, loan_min_amount, loan_max_amount, loan_terms, loan_default_rate, loan_late_rate, '
  + 'loan_max_per_client, loan_offer_days, loan_usury_rate_ea, loan_max_debt_ratio';

/** Número finito o null. */
function finiteOrNull(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Reglas de créditos de la fila de settings (null si la fila no las tiene: base sin la 26). */
function toLoanRules(row: Record<string, unknown> | null): LoanRules | null {
  if (!row || !('loans_enabled' in row)) return null;
  const n = (v: unknown) => { const x = finiteOrNull(v); return x !== null && Number.isInteger(x) ? x : null; };
  return {
    enabled: row.loans_enabled !== false,
    minCents: limitCents(row.loan_min_amount),
    maxCents: limitCents(row.loan_max_amount),
    terms: parseLoanTerms(row.loan_terms),
    defaultRate: finiteOrNull(row.loan_default_rate),
    lateRate: finiteOrNull(row.loan_late_rate),
    maxPerClient: n(row.loan_max_per_client),
    offerDays: n(row.loan_offer_days),
    usuryRateEa: finiteOrNull(row.loan_usury_rate_ea),
    maxDebtRatio: finiteOrNull(row.loan_max_debt_ratio),
  };
}

/** Límites de una fila de settings (COP) o de country_settings (USD). */
function toMoneyLimits(row: Record<string, unknown> | null, currency: 'COP' | 'USD'): MoneyLimits {
  return {
    currency,
    maxTransferCents: limitCents(row?.max_transfer),
    dailyTransferCents: limitCents(row?.daily_transfer_limit),
    newBeneficiaryDailyCents: limitCents(row?.new_beneficiary_daily_limit),
    maxWithdrawCents: limitCents(row?.max_withdraw),
    dailyWithdrawCents: limitCents(row?.daily_withdraw_limit),
    maxDepositCents: limitCents(row?.max_deposit),
    dailyDepositCents: limitCents(row?.daily_deposit_limit),
    minWithdrawCents: limitCents(row?.min_withdraw),
    withdrawStepCents: limitCents(row?.withdraw_step),
    minDepositCents: limitCents(row?.min_deposit),
    minorMaxTransferCents: limitCents(row?.minor_max_transfer),
    minorDailyTransferCents: limitCents(row?.minor_daily_transfer_limit),
    minorMaxWithdrawCents: limitCents(row?.minor_max_withdraw),
    minorDailyWithdrawCents: limitCents(row?.minor_daily_withdraw_limit),
    loanMinCents: limitCents(row?.loan_min_amount),
    loanMaxCents: limitCents(row?.loan_max_amount),
    isDemo: currency === 'USD' && row?.is_demo !== false,
  };
}

/** El menor de dos límites (null = sin dato). */
function minLimit(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/**
 * Límites que aplican a una cuenta: los de su moneda y, para un menor de edad,
 * el menor entre el general y el de menores (como _settings_for_user, 34).
 * Sin datos de USD (base sin la 29) devuelve los de COP con currency USD y
 * montos en null: la pantalla no muestra un límite equivocado.
 */
export function limitsFor(rules: BankRules, currency: 'COP' | 'USD', isMinor: boolean): MoneyLimits {
  const base = currency === 'USD'
    ? (rules.byCurrency.USD ?? toMoneyLimits(null, 'USD'))
    : rules.byCurrency.COP;
  if (!isMinor) return base;
  return {
    ...base,
    maxTransferCents: minLimit(base.maxTransferCents, base.minorMaxTransferCents),
    dailyTransferCents: minLimit(base.dailyTransferCents, base.minorDailyTransferCents),
    maxWithdrawCents: minLimit(base.maxWithdrawCents, base.minorMaxWithdrawCents),
    dailyWithdrawCents: minLimit(base.dailyWithdrawCents, base.minorDailyWithdrawCents),
  };
}

/** Fila de country_settings de EE. UU. (null si la base no tiene la 29 o no se pudo leer). */
async function readUsSettings(): Promise<Record<string, unknown> | null> {
  try {
    const r = await supabase.from('country_settings').select('*').eq('country', 'US').maybeSingle();
    if (r.error) return null;
    return (r.data as Record<string, unknown> | null) ?? null;
  } catch {
    return null;
  }
}

/** Reglas públicas de settings que usa la app (RLS settings_select: cualquier usuario autenticado). */
export async function getBankRules(): Promise<BankRules> {
  const read = (cols: string) => supabase.from('settings').select(cols).eq('id', 1).maybeSingle();
  let result;
  let usRow: Record<string, unknown> | null = null;
  try {
    // '*' trae también los límites de menores (34) y del cambio de moneda (30);
    // settings no tiene datos secretos (RLS settings_select: cualquier usuario).
    [result, usRow] = await Promise.all([read('*'), readUsSettings()]);
    if (result.error && (result.error as { code?: string }).code === '42703') result = await read(`${RULES_COLUMNS}, ${LOAN_RULES_COLUMNS}`);
    // Base sin la migración 26 (columna inexistente, 42703): se leen las de siempre
    if (result.error && (result.error as { code?: string }).code === '42703') result = await read(RULES_COLUMNS);
  } catch (err) {
    throw dataError(err);
  }
  if (result.error) throw dataError(result.error);
  const row = result.data as unknown as Record<string, unknown> | null;
  const max = Number(row?.max_accounts_per_user);
  return {
    maxAccounts: Number.isInteger(max) && max > 0 ? max : null,
    // Sin fila (o sin leer) se asume abierto: si no, el servidor lo dirá con su mensaje
    bankOpen: row ? row.bank_open !== false : true,
    depositsEnabled: row ? row.deposits_enabled !== false : true,
    withdrawalsEnabled: row ? row.withdrawals_enabled !== false : true,
    maxTransferCents: limitCents(row?.max_transfer),
    maxDepositCents: limitCents(row?.max_deposit),
    maxWithdrawCents: limitCents(row?.max_withdraw),
    dailyTransferCents: limitCents(row?.daily_transfer_limit),
    dailyDepositCents: limitCents(row?.daily_deposit_limit),
    dailyWithdrawCents: limitCents(row?.daily_withdraw_limit),
    newBeneficiaryHours: row?.new_beneficiary_hours != null && Number.isInteger(Number(row.new_beneficiary_hours))
      ? Number(row.new_beneficiary_hours) : null,
    newBeneficiaryDailyCents: limitCents(row?.new_beneficiary_daily_limit),
    requireBeneficiary: typeof row?.require_beneficiary === 'boolean' ? row.require_beneficiary : null,
    loans: toLoanRules(row),
    byCurrency: { COP: toMoneyLimits(row, 'COP'), USD: usRow ? toMoneyLimits(usRow, 'USD') : null },
  };
}

/**
 * Error de una función RPC: los mensajes del servidor (raise exception, en
 * español) se traducen con lib/errors/table.json; nunca se muestra el texto
 * crudo ni detalles técnicos.
 */
function rpcError(err: unknown): AppError {
  const e = (err ?? {}) as AuthLikeError;
  const msg = String(e.message ?? '');
  if (/network request failed|failed to fetch|networkerror|load failed|timeout/i.test(msg)) {
    return new AppError('errors.network', 'NETWORK');
  }
  if (/jwt/i.test(msg) || e.code === 'PGRST301') return new AppError('errors.sessionExpired', 'AUTH');
  const appErr = appErrorFromMessage(msg, 'SERVER');
  if (appErr.key === 'errors.sessionExpired') return new AppError(appErr.key, 'AUTH');
  // T2: un mensaje del servidor reconocido en table.json es una respuesta
  // DEFINITIVA (la operación no se hizo con esa llave). Uno desconocido (p. ej.
  // un 502/504 del gateway → errors.generic) deja el resultado en duda.
  // B-1: "Tu usuario está inactivo…" tampoco es definitivo: el servidor lo
  // revisa ANTES de buscar el duplicado (al reactivar al cliente, la misma
  // llave debe devolver el comprobante original y no hacerla otra vez).
  const definitive = appErr.key !== 'errors.generic' && !NON_DEFINITIVE_KEYS.includes(appErr.key);
  if (appErr.key !== 'errors.generic') return new AppError(appErr.key, 'SERVER', appErr.params, { definitive });
  // 23 nov 2026: un mensaje que la app no conoce pero que trae código de PostgreSQL
  // (SQLSTATE de 5 caracteres, p. ej. P0001 = raise exception) es una respuesta de la
  // BASE DE DATOS: la operación se deshizo completa, así que es DEFINITIVA (no quedó
  // en duda, no se movió dinero). Si es un mensaje del banco (P0001), se muestra.
  // Un 502/504 o un corte de red no trae SQLSTATE y sigue en duda.
  const rejected = serverRejection(e.code, msg);
  if (rejected) return new AppError(rejected.key, 'SERVER', rejected.params, { definitive: true });
  return appErr;
}

/** Identificador de una solicitud (llave de idempotencia): uno por solicitud, reutilizado al reintentar. */
export function newRequestId(): string {
  return Crypto.randomUUID();
}

/**
 * Abre una cuenta nueva con open_account(p_type, p_alias, p_category,
 * p_request_id) (V2.4.2). El servidor valida el tipo, el banco abierto, el
 * usuario activo, el máximo de cuentas, el alias (máximo 40, se rechaza) y
 * la categoría según el tipo de registro: personal → personal, negocio →
 * empresa, personal y negocio → la que elija el cliente.
 * requestId: el MISMO al reintentar (p. ej. tras un corte de red): si la
 * cuenta ya se abrió, el servidor devuelve esa misma con duplicate = true.
 */
export async function openAccount(
  type: 'ahorros' | 'corriente',
  alias: string | null,
  category: 'personal' | 'empresa' | null,
  requestId: string,
): Promise<{ id: string; number: string; category: 'personal' | 'empresa'; duplicate: boolean }> {
  // Con tiempo máximo (T2): si vence, NETWORK y el reintento usa la misma llave
  const data = ((await callRpc('open_account', {
    p_type: type, p_alias: normalizeAlias(alias), p_category: category, p_request_id: requestId,
  })) ?? {}) as Record<string, unknown>;
  if (!data.id || !data.number) throw new AppError('errors.network', 'NETWORK');
  return {
    id: String(data.id ?? ''),
    number: String(data.number ?? ''),
    category: data.category === 'empresa' ? 'empresa' : 'personal',
    duplicate: data.duplicate === true,
  };
}

/** Cambia (o quita, con texto vacío) el alias de una cuenta propia con set_account_alias. */
export async function setAccountAlias(accountId: string, alias: string | null): Promise<void> {
  let result;
  try {
    result = await supabase.rpc('set_account_alias', { p_account: accountId, p_alias: normalizeAlias(alias) ?? '' });
  } catch (err) {
    throw rpcError(err);
  }
  if (result.error) throw rpcError(result.error);
}

// =============================================================
// Dinero (Paso 7): transferencias, consignaciones, retiros y comprobantes.
// SOLO con las RPC de supabase/schema.sql (security definer): el servidor
// valida dueño, saldo, estado de las cuentas y del usuario, banco abierto,
// consignaciones/retiros habilitados y límites por operación y diarios.
// Los argumentos se arman con moneyPayload.js (funciones puras probadas
// contra el esquema real en tests/check-money-rpc.mjs).
// =============================================================

/** Cuenta destino consultada con lookup_account (titular enmascarado si es de otra persona). */
export type LookupResult = {
  number: string;
  type: 'ahorros' | 'corriente';
  /** "Laura G. D." si es de otra persona; el nombre completo si es propia */
  holder: string;
  own: boolean;
  /** false: bloqueada o de un usuario inactivo (el servidor no deja transferirle) */
  canReceive: boolean;
  /** V2.9.0 (29): moneda de la cuenta destino (null si el servidor no la manda) */
  currency: 'COP' | 'USD' | null;
};

/** Resultado de una operación de dinero. */
export type OperationResult = {
  receiptCode: string;
  /** true: ese p_request_id ya se había procesado; es el MISMO comprobante (no se cobró dos veces) */
  duplicate: boolean;
};

export type ReceiptKind = 'transferencia' | 'consignacion' | 'retiro' | 'abono_admin' | 'debito_admin' | 'reverso'
  | 'devolucion_retiro' | 'desembolso_prestamo' | 'pago_cuota_prestamo' | 'pago_total_prestamo' | 'abono_capital_prestamo'
  // V2.22.0 (42) tarjeta de crédito y V2.23.0 (43) pago parcial de un crédito
  | 'compra_tarjeta' | 'avance_tarjeta' | 'pago_tarjeta' | 'pago_parcial_prestamo'
  // V2.24.0 (44): cobro de la tarjeta
  | 'cargo_tarjeta'
  | 'otro';

/** Comprobante (get_receipt): lado propio completo, el otro enmascarado; cuentas del sistema sin número. */
export type Receipt = {
  code: string;
  kind: ReceiptKind;
  amountCents: number | null;
  description: string | null;
  createdAt: string;
  direction: 'out' | 'in' | 'both' | 'admin';
  fromNumber: string | null;
  fromName: string | null;
  toNumber: string | null;
  toName: string | null;
  fromBalanceAfterCents: number | null;
  toBalanceAfterCents: number | null;
  reversalOf: string | null;
  reversedBy: string | null;
  /** V2.7.0 (27): reclamo abierto (o el último) del cliente sobre este comprobante */
  claim: { id: string; radicado: string; status: ClaimStatus } | null;
  /** V2.9.0 (29): moneda del movimiento */
  currency: 'COP' | 'USD';
  /** V2.10.0 (30): datos del cambio de moneda si el movimiento es parte de uno */
  fx: ReceiptFx | null;
  /** V2.20.0 (40): desglose de un pago de crédito (get_receipt.loan_payment) */
  loanPayment: LoanPaymentReceipt | null;
  /** V2.22.0 (42): compra, avance o pago de la tarjeta de crédito (get_receipt.card) */
  card: ReceiptCard | null;
  /** V2.25.0 (45): tipo de transferencia y destino enmascarado (get_receipt.transfer) */
  transfer: ReceiptTransfer | null;
};

/** Bloque "card" del comprobante (V2.22.0 · 42). Todo lo calcula el servidor. */
export type CardBalances = {
  principalCents: number; interestCents: number; lateInterestCents: number; feesCents: number; totalCents: number | null;
};
export type ReceiptCard = {
  code: string; currency: 'COP' | 'USD'; kind: CardMovementKind; merchant: string | null; payKind: string | null;
  amountCents: number | null; applied: CardBalances; balanceAfter: CardBalances;
  creditLimitCents: number | null; availableAfterCents: number | null;
  /** V2.24.0 (44): canal del avance, tipo del cobro, comprobante ligado y cobros (con su comprobante) */
  channel: CardChannel | null; feeKind: CardFeeKind | null; feeDetail: CardFeeDetail | null;
  relatedReceipt: string | null; fees: CardFeeItem[]; feesTotalCents: number;
};

/** Desglose del comprobante de un pago de crédito (V2.20.0 · 40). Todo lo calcula el servidor. */
export type LoanPaymentReceipt = {
  /** V2.23.0 (43): 'parcial' = pago de otro valor */
  loanId: string | null; loanCode: string; currency: 'COP' | 'USD'; kind: 'cuota' | 'total' | 'parcial';
  reversed: boolean;
  installments: number[]; installmentsTotal: number | null; lateDays: number;
  lateRate: number | null; lateRateEa: number | null;
  lateInterestCents: number; interestCents: number; principalCents: number; totalCents: number | null;
  paymentOrder: string[];
  items: {
    number: number; dueDate: string | null; lateDays: number; lateInterestCents: number;
    interestCents: number; principalCents: number; amountCents: number | null; completed: boolean;
  }[];
};

/** Cambio de moneda de un comprobante (get_receipt.fx, V2.10.0 · 30). */
export type ReceiptFx = {
  kind: 'conversion' | 'transferencia';
  /** Este comprobante es la salida (moneda de origen) o la entrada (moneda de destino) */
  leg: 'out' | 'in';
  fromCurrency: 'COP' | 'USD';
  toCurrency: 'COP' | 'USD';
  amountFromCents: number | null;
  feeCents: number | null;
  totalDebitCents: number | null;
  amountToCents: number | null;
  rate: number | null;
  spreadPct: number | null;
  feePct: number | null;
  /** Pesos por dólar usados (con el diferencial) */
  effectiveRate: number | null;
  senderNumber: string | null;
  senderName: string | null;
  recipientNumber: string | null;
  recipientName: string | null;
  /** Comprobante del otro movimiento del cambio (solo para quien lo hizo) */
  otherReceipt: string | null;
};

/** Llama una RPC (con tiempo máximo) y traduce sus errores (nunca muestra el texto crudo). */
async function callRpc(fn: string, args: Record<string, unknown>, timeoutMs: number = RPC_TIMEOUT_MS): Promise<unknown> {
  let result;
  try {
    // T2: tiempo máximo (el fetch de React Native no tiene): al vencer se
    // cancela la petición y se trata como corte de red (resultado en duda)
    result = await callWithTimeout((signal) => supabase.rpc(fn, args).abortSignal(signal), timeoutMs);
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw rpcError(err);
  }
  if (result.error) throw rpcError(result.error);
  return result.data;
}

/** Respuesta sin código de comprobante: no se sabe si se hizo; se trata como corte (reintentar con el mismo id). */
function operationResult(data: unknown): OperationResult {
  const parsed = parseOperationResult(data);
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed;
}

/**
 * Consulta la cuenta destino antes de transferir con lookup_account(p_number).
 * Errores del servidor: "El número de cuenta debe tener 10 dígitos.",
 * "La cuenta no existe." (también para las cuentas del sistema) y los de
 * usuario (sesión, inactivo).
 */
export async function lookupAccount(number: string): Promise<LookupResult> {
  const data = await callRpc('lookup_account', { p_number: number.replace(/\D/g, '') });
  const parsed = parseLookup(data);
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as LookupResult;
}

/**
 * Transfiere con transfer(p_from, p_to_number, p_amount, p_description, p_request_id).
 * requestId: el MISMO al reintentar la misma operación (p. ej. tras un corte
 * de red); si ya se hizo, el servidor devuelve el mismo comprobante con
 * duplicate = true y NO cobra otra vez. Uno NUEVO si cambia cualquier dato.
 */
export async function transfer(op: {
  fromId: string; toNumber: string; cents: number; description: string | null; requestId: string;
}): Promise<OperationResult> {
  return operationResult(await callRpc('transfer', transferArgs(op)));
}

// V2.25.0 (45): transferencias por tipo (simulación: llave Bre-B y otros bancos
// salen a la cuenta del sistema "Salidas externas"; no hay conexión real)
export type TransferType = 'llave' | 'otro_banco' | 'interna';
export type BrebKeyType = 'celular' | 'correo' | 'documento' | 'alfanumerica';   // 47: + alfanumérica
export type DestinationBank = {
  code: string; name: string; kind: 'banco' | 'billetera';
  country: 'CO' | 'US' | 'INTL'; currencies: ('COP' | 'USD')[];   // 48
};
export type ReceiptTransfer = {
  type: TransferType; keyType: BrebKeyType | null; key: string | null; bankCode: string | null; bankName: string | null;
  accountNumber: string | null; holder: string | null;
  // 47: tipo de cuenta y documento de quien recibe (enmascarado), null en los de antes
  accountType: 'ahorros' | 'corriente' | null; holderDocType: string | null; holderDoc: string | null;
  destCurrency: 'COP' | 'USD' | null; routing: string | null;   // 48
};
// 47: favoritos de transferencia (llave o cuenta de otro banco)
export type TransferFavorite = {
  id: string; type: 'llave' | 'otro_banco'; keyType: BrebKeyType | null; key: string | null;
  bankCode: string | null; bankName: string | null; bankKind: 'banco' | 'billetera';
  accountType: 'ahorros' | 'corriente' | null; accountNumber: string | null;
  holder: string | null; holderDocType: string | null; holderDoc: string | null;
  bankCountry: 'CO' | 'US' | 'INTL'; destCurrency: 'COP' | 'USD'; routing: string | null;   // 48
};

/** Favoritos del cliente (mis_favoritos_transferencia, 47). */
export async function listTransferFavorites(): Promise<TransferFavorite[]> {
  return parseFavorites(await callRpc('mis_favoritos_transferencia', {})) as TransferFavorite[];
}

/** Borra un favorito propio (eliminar_favorito_transferencia, 47). */
export async function deleteTransferFavorite(id: string): Promise<void> {
  await callRpc('eliminar_favorito_transferencia', { p_id: id });
}

/** Bancos y billeteras de destino (bancos_destino): solo el NOMBRE, sin logos ni colores. */
export async function listDestinationBanks(): Promise<DestinationBank[]> {
  return parseBanks(await callRpc('bancos_destino', {})) as DestinationBank[];
}

/**
 * Canales prendidos (canales_transferencia): { breb, otros_bancos } (true = prendido).
 * Solo para avisar antes; si el admin lo apagó, transferir responde el mensaje.
 */
export async function getTransferChannels(): Promise<{ breb: boolean; otrosBancos: boolean }> {
  const data = await callRpc('canales_transferencia', {});
  const list = Array.isArray(data) ? data as { code?: unknown; enabled?: unknown }[] : [];
  const on = (code: string) => list.some((c) => c && c.code === code && c.enabled === true);
  return { breb: on('breb'), otrosBancos: on('otros_bancos') };
}

/** transferir(...) por tipo con p_request_id (el mismo al reintentar los MISMOS datos). */
export async function transferByType(op: {
  fromId: string; type: TransferType; cents: number; toNumber?: string; keyType?: string; key?: string;
  bank?: string; accountNumber?: string; holder?: string; description: string | null; requestId: string;
  accountType?: string; holderDocType?: string; holderDoc?: string; saveFavorite?: boolean;   // 47
  destCurrency?: string; routing?: string; quote?: FxQuote | null;   // 48
}): Promise<OperationResult> {
  return operationResult(await callRpc('transferir', transferirArgs(op)));
}

/** Consignación simulada con deposit(p_account, p_amount, p_description, p_request_id). */
export async function deposit(op: {
  accountId: string; cents: number; description: string | null; requestId: string;
}): Promise<OperationResult> {
  return operationResult(await callRpc('deposit', cashArgs(op)));
}

/** Retiro simulado con withdraw(p_account, p_amount, p_description, p_request_id). */
export async function withdraw(op: {
  accountId: string; cents: number; description: string | null; requestId: string;
}): Promise<OperationResult> {
  return operationResult(await callRpc('withdraw', cashArgs(op)));
}

/** Código de retiro sin tarjeta (migración 19). code solo llega al crearlo (nunca se guarda). */
export type WithdrawalCode = {
  id: string;
  code: string | null;
  amountCents: number | null;
  status: 'pendiente' | 'cobrado' | 'vencido' | 'cancelado';
  expiresAt: string;
  createdAt: string;
  accountId: string | null;
  accountNumber: string | null;
  /** Comprobante de la reserva (el retiro) */
  receiptCode: string | null;
  /** Comprobante de la devolución (si se canceló o venció) */
  resolveReceipt: string | null;
  duplicate: boolean;
};

/**
 * Genera un código con create_withdrawal_code(p_account, p_amount, p_request_id).
 * Migración 23: generar el código NO descuenta dinero (sale al usarlo en el
 * cajero). requestId: el MISMO al reintentar (si ya se
 * generó, vuelve el mismo código pendiente con code = null).
 */
export async function createWithdrawalCode(op: { accountId: string; cents: number; requestId: string }): Promise<WithdrawalCode> {
  const args = cashArgs({ accountId: op.accountId, cents: op.cents, description: null, requestId: op.requestId });
  const data = await callRpc('create_withdrawal_code', { p_account: args.p_account, p_amount: args.p_amount, p_request_id: args.p_request_id });
  const parsed = parseWithdrawalCode(data);
  // Migración 23: generar el código no mueve dinero, así que no hay comprobante todavía
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as WithdrawalCode;
}

/** Códigos del cliente (my_withdrawal_codes; también vence los que pasaron su hora). */
export async function listWithdrawalCodes(): Promise<WithdrawalCode[]> {
  const data = await callRpc('my_withdrawal_codes', {});
  const rows = Array.isArray(data) ? data : [];
  return rows.map(parseWithdrawalCode).filter((w): w is WithdrawalCode => w !== null);
}

/**
 * Cancela un código vigente. Migración 23: un código nuevo no tenía dinero
 * apartado (receiptCode null); uno de antes devuelve su dinero con comprobante.
 */
export async function cancelWithdrawalCode(id: string): Promise<{ receiptCode: string | null }> {
  const data = await callRpc('cancel_withdrawal_code', { p_id: id });
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return { receiptCode: typeof d.receipt_code === 'string' && d.receipt_code ? d.receipt_code : null };
}

/** Cajero simulado: cobra un código vigente con redeem_withdrawal_code(p_code). */
export async function redeemWithdrawalCode(code: string): Promise<{ amountCents: number | null; receiptCode: string | null }> {
  const data = await callRpc('redeem_withdrawal_code', { p_code: code.replace(/\D/g, '') });
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return { amountCents: toCents(d.amount), receiptCode: typeof d.receipt_code === 'string' ? d.receipt_code : null };
}

/**
 * Vence los códigos del cliente que ya pasaron su hora (solo los de antes de la
 * migración 23 tenían dinero apartado, que vuelve).
 * Sin la migración 19 la función no existe: se ignora (best effort).
 */
export async function expireMyWithdrawalCodes(): Promise<number> {
  try {
    const r = await supabase.rpc('expire_my_withdrawal_codes');
    return typeof r.data === 'number' ? r.data : 0;
  } catch {
    return 0;
  }
}

/** Referencia de consignación (migración 20). */
export type DepositReference = {
  id: string;
  reference: string;
  amountCents: number | null;
  status: 'pendiente' | 'consignado' | 'vencido' | 'cancelado';
  expiresAt: string;
  accountId: string | null;
  accountNumber: string | null;
  /** Comprobante de la consignación (si ya se consignó) */
  receiptCode: string | null;
  duplicate: boolean;
};

/** Genera una referencia con create_deposit_reference (no mueve dinero). */
export async function createDepositReference(op: { accountId: string; cents: number; requestId: string }): Promise<DepositReference> {
  const args = cashArgs({ accountId: op.accountId, cents: op.cents, description: null, requestId: op.requestId });
  const data = await callRpc('create_deposit_reference', { p_account: args.p_account, p_amount: args.p_amount, p_request_id: args.p_request_id });
  const parsed = parseDepositReference(data);
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as DepositReference;
}

/** Referencias del cliente (my_deposit_references; vence las que pasaron su hora). */
export async function listDepositReferences(): Promise<DepositReference[]> {
  const data = await callRpc('my_deposit_references', {});
  const rows = Array.isArray(data) ? data : [];
  return rows.map(parseDepositReference).filter((d): d is DepositReference => d !== null);
}

/** Cancela una referencia vigente. */
export async function cancelDepositReference(id: string): Promise<void> {
  await callRpc('cancel_deposit_reference', { p_id: id });
}

/** Corresponsal simulado: consigna con redeem_deposit_reference(p_reference). */
export async function redeemDepositReference(reference: string): Promise<OperationResult> {
  return operationResult(await callRpc('redeem_deposit_reference', { p_reference: reference.replace(/\D/g, '') }));
}

/** Destinatario inscrito (migración 18): número completo (mostrarlo como ••••1234) y titular enmascarado. */
export type Beneficiary = {
  id: string;
  alias: string | null;
  number: string;
  holder: string;
  type: 'ahorros' | 'corriente';
  canReceive: boolean;
  createdAt: string;
  /** Desde esta hora ya no aplica el tope a cuentas nuevas */
  trustedAt: string;
  /** true: ya estaba inscrita (add_beneficiary la devuelve otra vez) */
  duplicate: boolean;
  /** V2.16.0 (36): moneda de la cuenta (null con un servidor sin la 36) */
  currency: 'COP' | 'USD' | null;
};

/**
 * Destinatarios inscritos del cliente con mis_destinatarios() (V2.16.0 · 36:
 * con la moneda de cada cuenta). Con un servidor sin la 36 (la función no
 * existe) se usa my_beneficiaries() (sin moneda: la pantalla lo resuelve al
 * confirmar).
 */
export async function listBeneficiaries(): Promise<Beneficiary[]> {
  let data: unknown;
  try {
    data = await callRpc('mis_destinatarios', {});
  } catch (err) {
    // Solo un error desconocido (función inexistente) usa el respaldo; los del
    // servidor (sesión, usuario inactivo) y la red se propagan igual
    if (!(err instanceof AppError) || err.key !== 'errors.generic') throw err;
    data = await callRpc('my_beneficiaries', {});
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map(parseBeneficiary).filter((b): b is Beneficiary => b !== null);
}

/**
 * Inscribe un destinatario con add_beneficiary(p_number, p_alias). Cuenta
 * como búsqueda de cuenta (mismo límite que lookup_account). Si ya estaba
 * inscrita la devuelve con duplicate = true.
 */
export async function addBeneficiary(number: string, alias: string | null): Promise<Beneficiary> {
  const data = await callRpc('add_beneficiary', { p_number: number.replace(/\D/g, ''), p_alias: alias });
  const parsed = parseBeneficiary(data);
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as Beneficiary;
}

/** Elimina un destinatario con remove_beneficiary(p_id). */
export async function removeBeneficiary(id: string): Promise<void> {
  await callRpc('remove_beneficiary', { p_id: id });
}

/**
 * Comprobante con get_receipt(p_code). El servidor solo lo devuelve si una de
 * las dos cuentas es del cliente (si no: "Comprobante no encontrado.").
 */
// =============================================================
// V2.10.0 (30) · Cambio de moneda CO ↔ US. El servidor calcula todo; la app
// muestra la cotización antes de confirmar y devuelve la tasa y lo que se
// recibe que se mostraron (si cambiaron, se rechaza sin mover dinero).
// =============================================================

/** Reglas del cambio de moneda (tasa_cambio_vigente). */
export type FxRate = {
  /** false: no hay tasa vigente o el admin apagó el cambio de moneda */
  available: boolean;
  enabled: boolean;
  rateId: string | null;
  rate: number | null;
  /** Pesos por dólar al comprar USD (tasa × (1 + diferencial)) y al venderlos */
  sellRate: number | null;
  buyRate: number | null;
  spreadPct: number | null;
  feePct: number | null;
  minCopCents: number | null;
  minUsdCents: number | null;
  maxPerDay: number | null;
  usedToday: number;
  validFrom: string | null;
  validUntil: string | null;
  source: string | null;
  isDemo: boolean;
};

/** Cotización de un cambio (simular_conversion): lo que se muestra antes de confirmar. */
export type FxQuote = {
  fromCurrency: 'COP' | 'USD';
  toCurrency: 'COP' | 'USD';
  /** Lo que sale de la cuenta, la comisión y el total (moneda de origen) */
  amountFromCents: number;
  feeCents: number;
  totalDebitCents: number;
  /** Lo que recibe la cuenta destino (moneda de destino) */
  amountToCents: number;
  rateId: string;
  rate: number | null;
  /** Pesos por dólar que se usan (con el diferencial) */
  effectiveRate: number | null;
  spreadPct: number | null;
  feePct: number | null;
  validUntil: string | null;
  isDemo: boolean;
  minFromCents: number | null;
  minToCents: number | null;
  balanceCents: number | null;
};

/** Resultado de un cambio: comprobante de la salida (y el de la entrada). */
export type FxResult = OperationResult & { receiptIn: string | null; amountFromCents: number | null; amountToCents: number | null };

/** Tasa vigente y reglas del cambio de moneda, para informar antes de cotizar. */
export async function getFxRate(): Promise<FxRate | null> {
  return parseFxRate(await callRpc('tasa_cambio_vigente', {})) as FxRate | null;
}

/**
 * Cotiza un cambio con simular_conversion (no mueve dinero). isTarget: cents es
 * lo que se quiere RECIBIR (en la moneda de destino); el servidor calcula lo
 * mínimo que hay que enviar.
 */
export async function simulateFx(q: { fromId: string; toCurrency: 'COP' | 'USD'; cents: number; isTarget?: boolean }): Promise<FxQuote> {
  const quote = parseFxQuote(await callRpc('simular_conversion', fxSimulateArgs(q))) as FxQuote | null;
  if (!quote) throw new AppError('errors.generic', 'SERVER');
  return quote;
}

/** Respuesta sin comprobante: resultado en duda (se reintenta con la misma llave). */
function fxResult(data: unknown): FxResult {
  const parsed = parseFxResult(data) as FxResult | null;
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed;
}

/** Cambio de moneda entre cuentas PROPIAS (convertir_moneda), con la cotización que se mostró. */
export async function convertCurrency(q: { fromId: string; toId: string; quote: FxQuote; requestId: string }): Promise<FxResult> {
  return fxResult(await callRpc('convertir_moneda', fxConvertArgs(q)));
}

/** Transferencia a una cuenta en OTRA moneda (transferir_con_cambio), con la cotización que se mostró. */
export async function transferWithFx(q: {
  fromId: string; toNumber: string; quote: FxQuote; description: string | null; requestId: string;
}): Promise<FxResult> {
  return fxResult(await callRpc('transferir_con_cambio', fxTransferArgs(q)));
}

export async function getReceipt(code: string): Promise<Receipt> {
  const data = await callRpc('get_receipt', { p_code: code.trim().toUpperCase() });
  const parsed = parseReceipt(data);
  if (!parsed) throw new AppError('errors.receiptNotFound', 'SERVER');
  return parsed as Receipt;
}

/** Movimiento del historial (my_movements, Paso 8): lo de terceros ya viene enmascarado del servidor. */
export type Movement = {
  txId: string;
  receiptCode: string;
  kind: ReceiptKind;
  /** in: entró a la cuenta propia · out: salió */
  direction: 'in' | 'out';
  amountCents: number | null;
  /** Número de la cuenta PROPIA (completo; la pantalla lo muestra como ••••1234) */
  accountNumber: string | null;
  /** "••••1234", o null si la otra parte es una cuenta del sistema */
  counterpartyNumber: string | null;
  /** "Laura G. D." o el nombre de la cuenta del sistema (en español: traducir con partyName) */
  counterpartyName: string | null;
  balanceAfterCents: number | null;
  description: string | null;
  reversed: boolean;
  createdAt: string;
  /** Moneda si el servidor la manda (V2.9.0 · 29 no la manda: se usa la de la cuenta propia) */
  currency: 'COP' | 'USD' | null;
};

/**
 * Movimientos del cliente con my_movements(p_account, p_limit, p_offset):
 * más recientes primero. accountId null = todas sus cuentas. Exige usuario
 * activo ("Tu usuario está inactivo…" → BankProvider.handleError).
 */
export async function listMovements(q: { accountId: string | null; limit: number; offset: number }): Promise<Movement[]> {
  const data = await callRpc('my_movements', movementsArgs(q));
  const rows = Array.isArray(data) ? data : [];
  return rows.map(parseMovement).filter((m): m is Movement => m !== null);
}

/**
 * Saldo en vivo: escucha con Supabase Realtime los cambios de las cuentas del
 * cliente (accounts está en la publicación supabase_realtime, schema.sql §7).
 * Realtime respeta RLS y además se filtra por owner_id. El contenido del
 * evento no se usa: se avisa con onChange y la app vuelve a leer las cuentas
 * (una sola fuente de verdad).
 * @param onStatus true cuando la suscripción quedó activa; false si se cayó
 * @returns función que cancela la suscripción (al salir o cerrar sesión)
 */
export function subscribeMyAccounts(
  ownerId: string,
  onChange: () => void,
  onStatus?: (live: boolean) => void,
): () => void {
  let stopped = false;
  let channel: ReturnType<typeof supabase.channel> | null = null;
  (async () => {
    // Realtime toma el token de la sesión vigente
    await supabase.realtime.setAuth().catch(() => {});
    if (stopped) return;
    // Nombre único por suscripción: si la anterior aún se está cerrando, no se reutiliza
    channel = supabase
      .channel(`gb-mis-cuentas-${Crypto.randomUUID()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'accounts', filter: `owner_id=eq.${ownerId}` },
        () => { if (!stopped) onChange(); },
      )
      .subscribe((status) => {
        if (!stopped) onStatus?.(status === 'SUBSCRIBED');
      });
  })().catch(() => { if (!stopped) onStatus?.(false); });
  return () => {
    stopped = true;
    if (channel) supabase.removeChannel(channel).catch(() => {});
    channel = null;
  };
}

// =============================================================
// Créditos (Paso 8.5 · V2.6.0, 26_prestamos.sql). TODO por RPC (security
// definer): el servidor calcula cuota, intereses, mora, capacidad de pago y lo
// que se paga hoy, y revisa dueño, estado, banco abierto, usura y saldo. Las
// que mueven dinero (aceptar la oferta = desembolso, pagar cuota, pagar todo y
// abonar a capital) llevan p_request_id (idempotencia) y las pantallas las
// envían con executeWithPending (T2). Los argumentos y respuestas se arman con
// loanPayload.js (probado contra el esquema real en tests/check-loans-rpc.mjs).
// =============================================================

export type LoanStatus = 'en_estudio' | 'aprobado' | 'rechazado' | 'cancelado' | 'vencido' | 'activo' | 'en_mora' | 'pagado';
export type ScheduleRow = {
  number: number; dueDate: string; amountCents: number | null; interestCents: number | null;
  principalCents: number | null; balanceAfterCents: number | null;
};
export type LoanCapacity = {
  monthlyIncomeCents: number | null; monthlyExpensesCents: number | null; installmentCents: number | null;
  debtRatio: number | null; freeIncomeCents: number | null; maxDebtRatio: number | null; overCapacity: boolean; estimated: boolean;
  /** V2.11.0 (31): moneda de los ingresos y la cuota (la del crédito) */
  currency: 'COP' | 'USD';
  /** V2.23.0 (43): obligaciones con GlobitiFib que el banco ya suma (otros créditos y tarjetas) */
  loanObligationsCents: number | null; cardObligationsCents: number | null; totalObligationsCents: number | null;
  availableIncomeCents: number | null;
};
/** Cotización guardada (cotizar_prestamo, V2.21.0 · 41): con fecha, hora y vigencia del servidor. */
export type LoanQuote = {
  id: string; currency: 'COP' | 'USD'; amountCents: number | null; months: number | null; installmentsCount: number | null;
  purpose: string | null; rate: number | null; apr: number | null; rateEa: number | null; lateRate: number | null;
  lateRateEa: number | null; lateFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
  installmentCents: number | null; totalToPayCents: number | null; totalInterestCents: number | null;
  firstDueDate: string | null; schedule: ScheduleRow[]; usuryRateEa: number | null; capacity: LoanCapacity | null;
  createdAt: string | null; expiresAt: string | null; expired: boolean; used: boolean; usedByCode: string | null;
  duplicate: boolean;
};
export type LoanProcessStage = 'recibida' | 'en_estudio' | 'pendiente_aclaracion' | 'oferta_pendiente'
  | 'oferta_aceptada_desembolsada' | 'oferta_rechazada' | 'rechazada_por_banco' | 'cancelada' | 'vencida'
  | 'desembolsada_activa' | 'en_mora' | 'pagada';
export type LoanClarification = { kind: 'solicitud' | 'respuesta'; message: string; createdAt: string | null };
export type RestructuringSide = {
  months: number | null; rate: number | null; apr: number | null; lateRate: number | null; installmentCents: number | null;
  principalCents: number | null; installmentsPending: number | null; totalToPayCents: number | null;
  totalInterestCents: number | null; firstDueDate: string | null;
};
/** Propuesta de reestructuración (V2.21.0 · 41). */
export type LoanRestructuring = {
  id: string; loanId: string | null; loanCode: string | null; version: number;
  status: 'propuesta' | 'aceptada' | 'rechazada' | 'cancelada' | 'vencida'; currency: 'COP' | 'USD';
  months: number | null; rate: number | null; apr: number | null; rateEa: number | null; lateRate: number | null;
  lateRateEa: number | null; installmentCents: number | null; principalCents: number | null; condoneLate: boolean;
  condonedInterestCents: number; condonedLateCents: number; condonedTotalCents: number;
  before: RestructuringSide; after: RestructuringSide; schedule: ScheduleRow[];
  proposedAt: string | null; expiresAt: string | null; respondedAt: string | null;
};
/** Tramo de mora con la usura del periodo (liquidación). */
export type LiquidationTramo = {
  from: string | null; to: string | null; days: number; contractRate: number | null; usuryRateEa: number | null;
  usuryMonthly: number | null; appliedRate: number | null; amountCents: number | null;
};
export type LiquidationItem = {
  number: number; dueDate: string | null; lateDays: number; principalBaseCents: number | null; lateCents: number | null;
  interestCents: number | null; principalCents: number | null; totalCents: number | null; tramos: LiquidationTramo[];
  usdFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
};
export type LiquidationEvent = {
  id: number; event: string; installments: number[]; receiptCode: string | null; totalCents: number | null;
  createdAt: string | null; reconstructed: boolean; actor: 'cliente' | 'banco' | 'sistema';
  rate: number | null; rateIsApr: boolean; rateEa: number | null; contractLateRate: number | null;
  lateCents: number | null; interestCents: number | null; principalCents: number | null;
  principalBeforeCents: number | null; principalAfterCents: number | null; amountCents: number | null; months: number | null;
  installmentCents: number | null; installmentBeforeCents: number | null; installmentAfterCents: number | null;
  monthsBefore: number | null; monthsAfter: number | null; reduces: 'cuota' | 'plazo' | null;
  interestSavedCents: number | null; condonedInterestCents: number | null; condonedLateCents: number | null;
  reversedReceipt: string | null; items: LiquidationItem[];
};
/** "¿Cómo se calculó?" (liquidacion_prestamo, V2.21.0 · 41). */
export type LoanLiquidation = { code: string; currency: 'COP' | 'USD'; events: LiquidationEvent[] };
/** Resultado de pagar_parcial_prestamo (43). */
export type PartialPayResult = {
  receiptCode: string; duplicate: boolean; loanStatus: string | null; amountCents: number | null;
  applied: LoanApplied | null; completed: number[]; dueTodayAfterCents: number | null;
};
export type LoanSimulation = {
  amountCents: number | null; months: number | null; rate: number | null; rateEa: number | null;
  lateRate: number | null; lateRateEa: number | null; maxRate: number | null; usuryRateEa: number | null;
  installmentCents: number | null; totalToPayCents: number | null; totalInterestCents: number | null;
  firstDueDate: string | null; capacity: LoanCapacity | null; schedule: ScheduleRow[];
  /** V2.11.0 (31): un cliente de EE. UU. simula en USD con la APR */
  currency: 'COP' | 'USD'; apr: number | null;
  /** V2.20.0 (40): cargo por mora del producto (USD), tipo de crédito y 'vigente' */
  lateFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
  usLoanType: string | null; rateSource: string | null;
};
/** Mora de HOY de un crédito desembolsado (bloque mora, V2.20.0 · 40). La calcula el servidor. */
export type LoanMora = {
  paymentState: 'al_dia' | 'en_mora'; overdueInstallments: number;
  overduePrincipalCents: number; overdueInterestCents: number; overdueAmountCents: number;
  lateInterestCents: number; lateRate: number | null; lateRateEa: number | null;
  lateMethod: 'interes_moratorio' | 'cargo_fijo'; maxLateDays: number; totalDueTodayCents: number | null;
  currency: 'COP' | 'USD'; asOf: string | null; paymentOrder: string[];
};
/** Condiciones cotizadas que devuelve solicitar_prestamo (V2.20.0 · 40). */
export type LoanRequestTerms = {
  currency: 'COP' | 'USD'; rate: number | null; rateEa: number | null; apr: number | null;
  lateRate: number | null; lateRateEa: number | null; installmentCents: number | null;
  totalToPayCents: number | null; totalInterestCents: number | null; firstDueDate: string | null;
};
/** Lo aplicado de un pago de crédito (mora → interés → capital, V2.20.0 · 40). */
export type LoanApplied = { lateInterestCents: number; interestCents: number; principalCents: number; order: string[] };
/** Divulgación tipo TILA de una oferta en USD (V2.11.0 · 31). */
export type LoanTila = {
  apr: number | null; financeChargeCents: number | null; amountFinancedCents: number | null; totalOfPaymentsCents: number | null;
  numberOfPayments: number | null; paymentAmountCents: number | null; firstDueDate: string | null;
  lateFeeFixedCents: number | null; lateFeePct: number | null; graceDays: number | null; prepaymentPenalty: boolean;
};
export type LoanOffer = {
  rate: number | null; rateEa: number | null; lateRate: number | null; lateRateEa: number | null;
  /** V2.8.0 (28): versión de la oferta (la exige aceptar_oferta_prestamo) */
  version: number | null;
  installmentCents: number | null; expiresAt: string | null; firstDueDate: string | null; schedule: ScheduleRow[];
  totalToPayCents: number | null; totalInterestCents: number | null;
  /** V2.11.0 (31): moneda, APR y divulgación TILA (solo en USD) */
  currency: 'COP' | 'USD'; apr: number | null; tila: LoanTila | null;
  /** V2.23.0 (43): oferta definitiva completa y su comparación con la cotización */
  amountCents: number | null; rateType: 'EA' | 'APR'; periodicRate: number | null; months: number | null;
  installmentsCount: number | null; financialChargesCents: number | null; paymentDates: string[];
  lateConditions: {
    method: 'interes_moratorio' | 'cargo_fijo'; lateRate: number | null; lateRateEa: number | null;
    feeFixedCents: number | null; feePct: number | null; graceDays: number | null; usuryCap: boolean;
  } | null;
  acceptanceExpiresAt: string | null;
  quoted: { source: 'cotizacion' | 'simulacion'; rate: number | null; installmentCents: number | null; totalToPayCents: number | null } | null;
  changedFromQuote: boolean | null;
  differences: {
    rate: { quoted: number | null; offered: number | null; difference: number | null } | null;
    rateUnit: 'APR' | 'mensual';
    installment: { quoted: number | null; offered: number | null; difference: number | null } | null;
    totalToPay: { quoted: number | null; offered: number | null; difference: number | null } | null;
  };
};
export type NextInstallment = {
  number: number | null; of: number | null; dueDate: string; amountCents: number | null; interestCents: number | null;
  principalCents: number | null; overdue: boolean; lateDays: number; lateInterestCents: number; payTodayCents: number | null;
  /** V2.23.0 (43): lo que falta de la cuota y lo ya abonado con pagos parciales */
  remainingInterestCents: number | null; remainingPrincipalCents: number | null; paidPartialCents: number;
};
export type LoanPayoff = {
  dueInstallments: number; dueAmountCents: number; lateInterestCents: number; principalNotDueCents: number;
  interestWaivedCents: number; totalCents: number | null;
};
export type Loan = {
  id: string; code: string; status: LoanStatus; accountId: string | null; accountNumber: string | null;
  amountCents: number | null; months: number | null; purpose: string | null;
  rate: number | null; rateEa: number | null; lateRate: number | null; lateRateEa: number | null;
  installmentCents: number | null; principalBalanceCents: number | null;
  requestedAt: string | null; decidedAt: string | null; offerExpiresAt: string | null; acceptedAt: string | null;
  closedAt: string | null; disbursedAt: string | null; paidAt: string | null; rejectReason: string | null;
  installmentsTotal: number; installmentsPaid: number; installmentsOverdue: number; disbursementReceipt: string | null;
  offer: LoanOffer | null; cost: { totalToPayCents: number | null; totalInterestCents: number | null } | null;
  capacity: LoanCapacity | null; next: NextInstallment | null; payoff: LoanPayoff | null; today: string | null;
  /** V2.11.0 (31): moneda del crédito y datos de EE. UU. */
  currency: 'COP' | 'USD'; apr: number | null; usLoanType: string | null; usState: string | null;
  legalMaxApr: number | null; internalMaxApr: number | null;
  lateFee: { fixedCents: number | null; pct: number | null; graceDays: number | null } | null;
  /** V2.12.0 (32): pagado por refinanciación y los créditos relacionados */
  refinancedByRefi: boolean; refinances: { id: string; code: string } | null; refinancedBy: { id: string; code: string } | null;
  /** V2.20.0 (40): cotización al solicitar y la mora de hoy (null si no se ha desembolsado) */
  quotedRate: number | null; quotedLateRate: number | null; quotedInstallmentCents: number | null;
  mora: LoanMora | null;
  /** V2.21.0 (41): cotización, reestructuración vigente, huella del contrato y liquidaciones */
  quote: LoanQuote | null; restructuringOffer: LoanRestructuring | null; restructurings: LoanRestructuring[];
  contractHash: string | null; liquidationsCount: number;
  /** V2.23.0 (43): etapa del proceso, aclaraciones del banco y el pago parcial de hoy */
  processStage: LoanProcessStage; clarifications: LoanClarification[];
  partial: { maxAmountCents: number | null; available: boolean } | null;
};
export type LoanInstallment = ScheduleRow & {
  status: 'pendiente' | 'en_mora' | 'pagada'; paidAt: string | null; paidAmountCents: number | null;
  lateDays: number | null; lateInterestCents: number; receiptCode: string | null;
  lateDaysToday: number | null; lateInterestTodayCents: number | null; payTodayCents: number | null;
  /** V2.23.0 (43): lo abonado a la cuota con pagos parciales */
  partialPaidCents: number | null;
};
export type PlanSide = { installmentCents: number | null; installments: number | null; principalCents: number | null };
export type LoanPrepayment = {
  amountCents: number | null; reduces: 'cuota' | 'plazo'; before: PlanSide; after: PlanSide;
  createdAt: string | null; receiptCode: string | null;
};
export type LoanDetail = Loan & {
  installments: LoanInstallment[];
  prepayments: LoanPrepayment[];
  remaining: { installments: number; principalCents: number; scheduledCents: number };
  /** V2.23.0 (43): pagos parciales */
  partialPayments: { receiptCode: string; amountCents: number | null; installments: number[]; createdAt: string | null; reversed: boolean }[];
};
export type LoanNotice = {
  type: 'oferta_disponible' | 'oferta_por_vencer' | 'cuota_por_vencer' | 'cuota_vencida';
  loanId: string; code: string; date: string; amountCents: number | null; number: number | null;
  lateDays: number | null; lateInterestCents: number | null; daysLeft: number | null;
  installmentCents: number | null; rate: number | null; rateEa: number | null;
  /** V2.8.0 (28): ofertas */
  lateRate: number | null; lateRateEa: number | null; offerVersion: number | null;
  /** V2.11.0 (31): moneda del crédito */
  currency: 'COP' | 'USD';
};
export type PrepaySimulation = {
  reduces: 'cuota' | 'plazo'; amountCents: number | null; before: PlanSide; after: PlanSide;
  interestSavedCents: number | null; schedule: ScheduleRow[];
};
export type PazYSalvo = {
  code: string; holderName: string; docType: string | null; docNumberMasked: string | null; amountCents: number | null;
  disbursedAt: string | null; paidAt: string | null; lastPaymentReceipt: string | null; totalPaidCents: number | null;
  interestPaidCents: number | null; verificationCode: string; issuedAt: string | null;
  /** V2.11.0 (31): moneda del crédito */
  currency: 'COP' | 'USD';
};
export type LoanStatusResult = {
  id: string; code: string; status: LoanStatus; duplicate: boolean;
  /** V2.20.0 (40): condiciones cotizadas (solo solicitar_prestamo) */
  terms?: LoanRequestTerms | null;
  /** V2.21.0 (41): la cotización que tomó la solicitud */
  quote?: LoanQuote | null;
};
export type LoanMoneyResult = {
  receiptCode: string; duplicate: boolean; loanStatus: string | null; amountCents: number | null;
  /** V2.20.0 (40): lo aplicado a mora, interés y capital */
  applied?: LoanApplied | null;
};

/**
 * Simula un crédito (no escribe nada) con la tasa VIGENTE del banco (40: la app
 * no envía tasa). Con ingresos y gastos, también la capacidad de pago; con el
 * destino (purpose), en USD la APR de ese tipo de crédito.
 */
export async function simulateLoan(q: {
  amountCents: number; months: number; incomeCents?: number | null; expensesCents?: number | null; purpose?: string | null;
}): Promise<LoanSimulation> {
  const parsed = parseSimulation(await callRpc('simular_prestamo', simulateArgs(q)));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as LoanSimulation;
}

/**
 * Solicita un crédito (no mueve dinero). requestId: el MISMO al reintentar
 * (la misma solicitud devuelve el mismo crédito con duplicate = true).
 * V2.20.0 (40): expectedRate = la tasa que se mostró (COP: % mensual; USD: APR).
 * Si cambió, el servidor responde "La tasa de interés cambió…"
 * (errors.loanRateChanged / loanRateChangedApr) y no crea nada.
 */
export async function requestLoan(q: {
  accountId: string; amountCents: number; months: number; purpose: string; incomeCents: number; expensesCents: number; requestId: string;
  expectedRate?: number | null; quoteId?: string | null;
}): Promise<LoanStatusResult> {
  const parsed = parseLoanStatusResult(await callRpc('solicitar_prestamo', requestArgs(q)));
  // Sin respuesta con forma: no se sabe si quedó; se trata como corte (mismo id al reintentar)
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as LoanStatusResult;
}

/**
 * Guarda la cotización (cotizar_prestamo, V2.21.0 · 41): las condiciones de la
 * simulación con fecha, hora y vigencia (settings.loan_quote_hours). No mueve
 * dinero ni crea solicitudes; máximo 30 al día.
 */
export async function quoteLoan(q: {
  amountCents: number; months: number; purpose: string; incomeCents: number; expensesCents: number;
  /** V2.24.0 (44): llave de idempotencia (mismos datos → la misma cotización) */
  requestId?: string;
}): Promise<LoanQuote> {
  const parsed = parseQuote(await callRpc('cotizar_prestamo', quoteArgs(q)));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as LoanQuote;
}

/** Responde la aclaración que pidió el banco (responder_aclaracion, 43; 10 a 500 caracteres). */
export async function answerClarification(loanId: string, message: string, requestId?: string): Promise<{ duplicate: boolean }> {
  const data = await callRpc('responder_aclaracion', clarifyArgs({ loanId, message, requestId })) as { duplicate?: unknown } | null;
  return { duplicate: data?.duplicate === true };
}

/** Propuestas de reestructuración de un crédito propio (la más nueva primero). */
export async function listRestructurings(loanId: string): Promise<LoanRestructuring[]> {
  const data = await callRpc('mis_reestructuraciones', { p_loan: loanId });
  return (Array.isArray(data) ? data : []).map(parseRestructuring).filter((r) => r !== null) as LoanRestructuring[];
}

/**
 * Acepta o rechaza la propuesta de reestructuración (no mueve dinero). version =
 * la versión que se mostró; si el banco la cambió, el servidor lo dice.
 */
export async function answerRestructuring(q: { id: string; accept: boolean; version: number; requestId: string }): Promise<{
  restructuring: LoanRestructuring | null; duplicate: boolean;
}> {
  const data = await callRpc('responder_reestructuracion', restructureAnswerArgs(q)) as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') throw new AppError('errors.network', 'NETWORK');
  return { restructuring: parseRestructuring(data.restructuring) as LoanRestructuring | null, duplicate: data.duplicate === true };
}

/** "¿Cómo se calculó?": la liquidación del crédito (liquidacion_prestamo, 41). */
export async function getLoanLiquidation(loanId: string): Promise<LoanLiquidation> {
  const parsed = parseLiquidation(await callRpc('liquidacion_prestamo', { p_loan: loanId }));
  if (!parsed) throw new AppError('errors.loanNotFound', 'SERVER');
  return parsed as LoanLiquidation;
}

/**
 * "Pagar otro valor" (pagar_parcial_prestamo, 43): MUEVE DINERO. Se aplica de la
 * cuota más vieja: mora → interés → capital. El servidor rechaza más de lo que
 * se debe hoy.
 */
export async function payLoanPartial(q: { loanId: string; accountId: string; amountCents: number; requestId: string }): Promise<PartialPayResult> {
  const parsed = parsePartialResult(await callRpc('pagar_parcial_prestamo', partialPayArgs(q)));
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as PartialPayResult;
}

// =============================================================
// V2.13.0 (33) y V2.15.0 (35) · Cerrar cuenta, recordar usuario y "Mis datos"
// =============================================================

/**
 * Cierra una cuenta propia con cerrar_cuenta(p_account, p_to_account, p_reason).
 * Si tiene saldo, pasa a toAccountId (otra cuenta propia activa de la misma
 * moneda). No se cierra la única cuenta abierta ni una con crédito vigente.
 */
export async function closeAccount(q: { accountId: string; toAccountId: string | null; reason: string | null }): Promise<{
  accountId: string; receiptCode: string | null; toNumber: string | null; duplicate: boolean;
}> {
  const r = parseCloseResult(await callRpc('cerrar_cuenta', closeAccountArgs(q)));
  if (!r) throw new AppError('errors.network', 'NETWORK');
  return r;
}

/**
 * "¿Olvidaste tu usuario?" (sin sesión): recordar_usuario(p_email). Responde
 * SIEMPRE lo mismo (no revela si el correo está registrado); si es de un
 * cliente activo, el banco le envía su usuario por correo.
 */
export async function remindUsername(email: string): Promise<void> {
  await callRpc('recordar_usuario', { p_email: email.trim().toLowerCase() });
}

/** Datos de "¿Ya no tienes acceso a tu correo?" (migración 74). */
export type AccessHelpInput = {
  country: string; docType: string; docNumber: string; fullName: string;
  phone: string; newEmail: string; message: string;
};

/**
 * "¿Ya no tienes acceso a tu correo?" (sin sesión, migración 74): radica una
 * solicitud para que el banco verifique la identidad y corrija el correo.
 * El servidor responde SIEMPRE igual (solo el radicado SA-…), exista o no un
 * cliente con ese documento.
 */
export async function requestAccessHelp(input: AccessHelpInput): Promise<string> {
  const r = await callRpc('solicitar_acceso_sin_correo', {
    p_country: input.country, p_doc_type: input.docType, p_doc_number: input.docNumber.trim(),
    p_full_name: input.fullName.trim(), p_phone: input.phone.trim(),
    p_new_email: input.newEmail.trim().toLowerCase() || null, p_message: input.message.trim(),
  }) as { radicado?: unknown } | null;
  if (!r || typeof r.radicado !== 'string') throw new AppError('errors.network', 'NETWORK');
  return r.radicado;
}

/** Datos editables del cliente con sesión (RLS: solo su perfil). */
export async function getMyDetails(): Promise<Record<string, string>> {
  const session = await getSession();
  const uid = session?.user?.id;
  if (!uid) throw new AppError('errors.sessionExpired', 'AUTH');
  let result;
  try {
    result = await supabase.from('profiles').select(MY_FIELDS.join(', ')).eq('id', uid).maybeSingle();
  } catch (err) {
    throw dataError(err);
  }
  if (result.error) throw dataError(result.error);
  return editableFrom(result.data as unknown as Record<string, unknown> | null, MY_FIELDS);
}

/** Datos editables de la empresa del cliente, o null si no tiene empresa. */
export async function getMyBusiness(): Promise<Record<string, string> | null> {
  const session = await getSession();
  const uid = session?.user?.id;
  if (!uid) throw new AppError('errors.sessionExpired', 'AUTH');
  let result;
  try {
    result = await supabase.from('business_details').select(BUSINESS_FIELDS.join(', ')).eq('profile_id', uid).maybeSingle();
  } catch (err) {
    throw dataError(err);
  }
  if (result.error) throw dataError(result.error);
  return result.data ? editableFrom(result.data as unknown as Record<string, unknown>, BUSINESS_FIELDS) : null;
}

/** Guarda lo que cambió de los datos propios (actualizar_mis_datos). */
export async function updateMyDetails(p: Record<string, string>): Promise<{ changed: string[]; duplicate: boolean }> {
  const r = parseUpdateResult(await callRpc('actualizar_mis_datos', { p }));
  if (!r) throw new AppError('errors.generic', 'SERVER');
  return r;
}

/** Guarda lo que cambió del contacto de la empresa (actualizar_datos_empresa). */
export async function updateBusinessDetails(p: Record<string, string>): Promise<{ changed: string[]; duplicate: boolean }> {
  const r = parseUpdateResult(await callRpc('actualizar_datos_empresa', { p }));
  if (!r) throw new AppError('errors.generic', 'SERVER');
  return r;
}

// =============================================================
// V2.12.0 (32) · Cambio de país con verificación (lo revisa el banco)
// =============================================================

export type CountryChange = {
  id: string; fromCountry: 'CO' | 'US'; toCountry: 'CO' | 'US';
  status: 'pendiente' | 'aprobado' | 'rechazado' | 'cancelado';
  reviewNote: string | null; createdAt: string | null; reviewedAt: string | null; duplicate: boolean;
};

/** Solicitudes de cambio de país del cliente (las 10 más recientes). */
export async function listCountryChanges(): Promise<CountryChange[]> {
  return parseCountryChanges(await callRpc('mis_cambios_pais', {})) as CountryChange[];
}

/** Envía la solicitud de cambio de país (el mismo requestId al reintentar devuelve la misma). */
export async function requestCountryChange(q: {
  toCountry: 'CO' | 'US'; region: string; city: string; address: string; postalCode: string; phone: string;
  taxResidence: 'CO' | 'US'; annualIncome: string; docType: string | null; docNumber: string | null; requestId: string;
}): Promise<CountryChange> {
  const r = parseCountryChange(await callRpc('solicitar_cambio_pais', countryChangeArgs(q)));
  if (!r) throw new AppError('errors.network', 'NETWORK');
  return r as CountryChange;
}

/** Retira una solicitud de cambio de país que sigue en revisión. */
export async function cancelCountryChange(id: string): Promise<CountryChange> {
  const r = parseCountryChange(await callRpc('cancelar_cambio_pais', { p_id: id }));
  if (!r) throw new AppError('errors.generic', 'SERVER');
  return r as CountryChange;
}

/**
 * Pide la refinanciación en USD de un crédito en COP (V2.12.0 · 32): queda una
 * solicitud NUEVA en USD "en estudio" por el saldo de cancelación de hoy pasado
 * a USD. El mismo requestId al reintentar devuelve la misma (duplicate).
 */
export async function requestRefinance(q: {
  oldLoanId: string; accountId: string; months: number; incomeCents: number; expensesCents: number; requestId: string;
}): Promise<LoanStatusResult> {
  const r = parseLoanStatusResult(await callRpc('solicitar_refinanciacion_usd', refinanceArgs(q)));
  if (!r) throw new AppError('errors.network', 'NETWORK');
  return r as LoanStatusResult;
}

export async function cancelLoanRequest(loanId: string): Promise<LoanStatusResult> {
  const parsed = parseLoanStatusResult(await callRpc('cancelar_solicitud_prestamo', { p_loan: loanId }));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as LoanStatusResult;
}

/** Rechaza la oferta (el crédito queda cancelado, sin mover dinero). */
export async function rejectLoanOffer(loanId: string): Promise<LoanStatusResult> {
  const parsed = parseLoanStatusResult(await callRpc('rechazar_oferta_prestamo', { p_loan: loanId }));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as LoanStatusResult;
}

/** Sin comprobante en la respuesta: no se sabe si se hizo → corte de red (reintentar con el mismo id). */
function loanMoney(data: unknown): LoanMoneyResult {
  const parsed = parseLoanMoneyResult(data);
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as LoanMoneyResult;
}

/**
 * Acepta la oferta: MUEVE DINERO (desembolso a la cuenta del crédito).
 * V2.8.0 (28, M-1): offer = la oferta que la pantalla mostró; se envían su tasa
 * E.A., su mora E.A., su cuota y su versión. Si el banco la cambió, el servidor
 * responde "Las condiciones de la oferta cambiaron…" (errors.loanOfferChanged)
 * sin mover dinero y la pantalla recarga la oferta.
 */
export async function acceptLoanOffer(q: { loanId: string; requestId: string; offer: LoanOffer }): Promise<LoanMoneyResult> {
  return loanMoney(await callRpc('aceptar_oferta_prestamo', acceptArgs(q)));
}

/**
 * Paga la cuota pendiente más antigua; expectedCents = next.payTodayCents que
 * mostró la app e installment = next.number (V2.8.0 · 28, B-2: si ya no es la
 * que toca, el servidor rechaza y la pantalla recarga el crédito).
 */
export async function payInstallment(q: {
  loanId: string; accountId: string; expectedCents: number; requestId: string; installment: number;
}): Promise<LoanMoneyResult> {
  return loanMoney(await callRpc('pagar_cuota', installmentPayArgs(q)));
}

/** Paga todo el crédito; expectedCents = payoff.totalCents que mostró la app. */
export async function payLoanTotal(q: { loanId: string; accountId: string; expectedCents: number; requestId: string }): Promise<LoanMoneyResult> {
  return loanMoney(await callRpc('pagar_prestamo_total', payArgs(q)));
}

/** Simula un abono a capital (no escribe). */
export async function simulatePrepayment(q: { loanId: string; amountCents: number; option: 'cuota' | 'plazo' }): Promise<PrepaySimulation> {
  const parsed = parsePrepaySim(await callRpc('simular_abono_capital', prepaySimArgs(q)));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as PrepaySimulation;
}

/** Abono a capital; expectedInstallmentCents = after.installmentCents de la simulación. */
export async function prepayCapital(q: {
  loanId: string; accountId: string; amountCents: number; option: 'cuota' | 'plazo'; expectedInstallmentCents: number; requestId: string;
}): Promise<LoanMoneyResult> {
  return loanMoney(await callRpc('abonar_capital', prepayArgs(q)));
}

/** Créditos del cliente (vence ofertas y marca la mora en el servidor). */
export async function listMyLoans(): Promise<Loan[]> {
  const data = await callRpc('mis_prestamos', {});
  return (Array.isArray(data) ? data : []).map(parseLoan).filter((l) => l !== null) as Loan[];
}

/** Detalle de un crédito propio, con la tabla de cuotas y los abonos. */
export async function getLoanDetail(loanId: string): Promise<LoanDetail> {
  const parsed = parseLoanDetail(await callRpc('detalle_prestamo', { p_loan: loanId }));
  if (!parsed) throw new AppError('errors.loanNotFound', 'SERVER');
  return parsed as LoanDetail;
}

/** Avisos de cobro dentro de la app (ofertas y cuotas). */
export async function listLoanNotices(): Promise<LoanNotice[]> {
  const data = await callRpc('mis_avisos_prestamos', {});
  return (Array.isArray(data) ? data : []).map(parseLoanNotice).filter((n) => n !== null) as LoanNotice[];
}

/** Paz y salvo de un crédito pagado. */
export async function getPazYSalvo(loanId: string): Promise<PazYSalvo> {
  const parsed = parsePazYSalvo(await callRpc('paz_y_salvo_prestamo', { p_loan: loanId }));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as PazYSalvo;
}

// =============================================================
// Reclamos (V2.7.0, 27_reclamos.sql). No mueven dinero: el cliente radica un
// reclamo sobre un comprobante en el que es parte y el banco responde desde el
// panel. crear_reclamo lleva p_request_id (el reintento reutiliza el id).
// =============================================================

export type ClaimStatus = 'radicado' | 'en_tramite' | 'resuelto_a_favor' | 'resuelto_en_contra' | 'cancelado';
export type Claim = {
  id: string; radicado: string; status: ClaimStatus; category: string; description: string; response: string | null;
  createdAt: string; takenAt: string | null; respondedAt: string | null; cancelledAt: string | null;
  dueDate: string | null; businessDaysLeft: number | null; overdue: boolean;
  receiptCode: string | null; kind: string | null; amountCents: number | null; currency: 'COP' | 'USD'; transactionAt: string | null;
  correctionReceipt: string | null; duplicate: boolean;
  /** 52: tipo de PQR, tema (TRANSACCION, DESBLOQUEO_USUARIO, DESBLOQUEO_CUENTA, GENERAL) y cuenta */
  pqrType: string; topic: string; accountNumber: string | null;
};

function claimOf(data: unknown, missing: AppError): Claim {
  const parsed = parseClaim(data);
  if (!parsed) throw missing;
  return parsed as Claim;
}

/** Radica un reclamo (si ya hay uno abierto sobre ese comprobante, lo devuelve con duplicate). */
export async function createClaim(q: { receiptCode: string; category: string; description: string; requestId: string }): Promise<Claim> {
  return claimOf(await callRpc('crear_reclamo', claimArgs(q)), new AppError('errors.network', 'NETWORK'));
}

/** Retira un reclamo radicado (nadie lo ha tomado todavía). */
export async function cancelClaim(id: string): Promise<Claim> {
  return claimOf(await callRpc('cancelar_reclamo', { p_id: id }), new AppError('errors.generic', 'SERVER'));
}

/** Reclamos del cliente, del más reciente al más viejo. */
export async function listMyClaims(): Promise<Claim[]> {
  const data = await callRpc('mis_reclamos', {});
  return (Array.isArray(data) ? data : []).map(parseClaim).filter((c) => c !== null) as Claim[];
}

/** Detalle de un reclamo propio. */
export async function getClaim(id: string): Promise<Claim> {
  return claimOf(await callRpc('detalle_reclamo', { p_id: id }), new AppError('errors.claimNotFound', 'SERVER'));
}

// =============================================================
// Tarjeta de crédito GlobitiFib (V2.22.0, 42_tarjeta_credito.sql)
// Producto SIN número de tarjeta real: identificador "TC-…". Una tarjeta vigente
// por cliente y moneda (la de su país). Las operaciones que mueven dinero
// (compra simulada, avance y pago) y aceptar la oferta llevan p_request_id
// (idempotencia) y las pantallas las envían con useMoneyOperation (T2). Los
// saldos de la tarjeta NO son una cuenta: no suman al saldo total.
// Argumentos y respuestas: cardPayload.js (probado en tests/check-cards-rpc.mjs).
// =============================================================

export type CardStatus = 'en_estudio' | 'aprobada' | 'activa' | 'bloqueada' | 'rechazada' | 'oferta_rechazada' | 'cancelada' | 'vencida';
export type CardMovementKind = 'compra' | 'avance' | 'pago' | 'interes' | 'mora' | 'cargo';
// V2.24.0 (44): tipos, cobros, canal, entrega y solicitud completa
export type CardTier = 'BASICA' | 'GOLD' | 'PREMIUM';
export type CardFeeKind = 'costo_tarjeta' | 'retiro' | 'otra_red' | 'cuota_manejo';
export type CardChannel = 'cajero_global_bank' | 'otra_red';
export type CardDeliveryStatus = 'pendiente_emision' | 'en_preparacion' | 'pendiente_despacho' | 'enviada' | 'en_transito' | 'entregada';
export type CardHousingType = 'PROPIA' | 'ARRIENDO' | 'FAMILIAR' | 'OTRA';
/** Reglas de un tipo (del servidor): freeWithdrawals null = ilimitados; legacy = tarjeta de antes de los tipos (sin cobros). */
export type CardTierRules = {
  tier: CardTier; currency: 'COP' | 'USD'; monthlyFeeCents: number; monthlyFeeOnlyWithUse: boolean; withdrawalFeeCents: number;
  freeWithdrawals: number | null; unlimitedFree: boolean; otherNetworkFeeCents: number; legacy: boolean;
  // 49 (condiciones_tarjeta): rango informativo y tasas del tipo
  minLimitCents: number | null; maxLimitCents: number | null; rate: number | null; rateEa: number | null; apr: number | null;
  lateRate: number | null; lateRateEa: number | null; lateApr: number | null;
};
export type CardFeeDetail = {
  tier: CardTier | null; withdrawalNumber: number | null; month: string | null; channel: CardChannel | null;
  freeWithdrawals: number | null; cutoff: string | null;
};
export type CardFeeItem = { kind: CardFeeKind; amountCents: number | null; receiptCode: string | null; detail: CardFeeDetail | null };
export type CardPlace = { address: string; city: string | null; region: string | null; postalCode: string | null; sameAsResidence: boolean };
export type CardNotice = {
  kind: 'aprobada' | 'rechazada' | 'pendiente'; message: string | null; issueFeeCents: number | null; deliveryBy: string | null;
  creditLimitCents: number | null; shippingFeeCents: number | null; infoRequest: string | null;
  tier: CardTier | null; createdAt: string | null;
};
export type CardDelivery = {
  status: CardDeliveryStatus; deliveryBy: string | null; address: CardPlace | null; updatedAt: string | null;
  carrier: string | null; tracking: string | null; dispatchedOn: string | null; deliveredOn: string | null;
  events: { status: CardDeliveryStatus; note: string | null; createdAt: string | null; carrier: string | null;
    tracking: string | null; eventDate: string | null }[];
};
export type CardShipping = { feeCents: number | null; note: string | null; paid: boolean; receipt: string | null };
export type CardInfo = {
  request: string | null; requestedAt: string | null; pending: boolean;
  events: { kind: 'solicitud' | 'respuesta'; message: string | null; createdAt: string | null }[];
};
export type CardApplication = {
  phone: string | null; email: string | null; address: string | null; city: string | null; region: string | null;
  postalCode: string | null; housingType: CardHousingType | null; residenceMonths: number | null; neighborhood: string | null; deliverySame: boolean;
  deliveryAddress: string | null; deliveryCity: string | null; deliveryRegion: string | null; deliveryPostalCode: string | null;
  createdAt: string | null;
  employmentStatus: string | null; occupation: string | null; employer: string | null; jobMonths: number | null;
  monthlyDebtsCents: number | null; monthlyIncomeCents: number | null; monthlyExpensesCents: number | null;
  authorizedDataAt: string | null; authorizedBureauAt: string | null;
};
export type CardWithdrawals = { month: string | null; used: number; free: number | null; freeLeft: number | null };
export type CardOffer = {
  version: number | null; creditLimitCents: number | null; rate: number | null; rateEa: number | null; apr: number | null;
  lateRate: number | null; lateRateEa: number | null; lateApr: number | null; expiresAt: string | null;
  cutoffDay: number | null; dueDays: number | null; minPaymentPct: number | null; minPaymentAmountCents: number | null;
  advancePct: number | null; currency: 'COP' | 'USD';
  tier: CardTier | null; tierRules: CardTierRules | null; monthlyFeeCents: number | null; issueFeeCents: number | null;
  deliveryDays: number | null; deliveryBy: string | null; deliveryAddress: CardPlace | null;
  fees: {
    issueFeeCents: number | null; monthlyFeeCents: number | null; withdrawalFeeCents: number | null;
    freeWithdrawals: number | null; otherNetworkFeeCents: number | null;
  } | null;
  shippingFeeCents: number | null; shippingNote: string | null; conditions: string | null;   // 49
};
/** condiciones_tarjeta() (44): antes de solicitar. */
export type CardConditions = {
  currency: 'COP' | 'USD'; cardsEnabled: boolean; minLimitCents: number | null; maxLimitCents: number | null;
  rate: number | null; rateEa: number | null; apr: number | null; lateRate: number | null; lateRateEa: number | null;
  lateApr: number | null; maxRate: number | null; cutoffDay: number | null; dueDays: number | null;
  minPaymentPct: number | null; minPaymentAmountCents: number | null; advancePct: number | null;
  issueFeeCents: number | null; deliveryDays: number | null; offerDays: number | null; tiers: CardTierRules[];
};
/** cotizar_avance_tarjeta (44): el cobro del avance HOY. */
export type CardAdvanceQuote = {
  currency: 'COP' | 'USD'; amountCents: number | null; channel: CardChannel; tier: CardTier | null; month: string | null;
  withdrawalNumber: number | null; freeWithdrawals: number | null; freeWithdrawalsUsed: number | null;
  freeWithdrawalsLeft: number | null; feeCents: number; fees: CardFeeItem[]; totalCents: number | null;
  availableCents: number | null; advanceAvailableCents: number | null;
};
/** Datos de la solicitud completa (44), tal como se escribieron (los limpia y valida el servidor). */
export type CardApplicationInput = {
  tier: string; phone: string; email: string; address: string; city: string; region: string; postalCode: string;
  housingType: string; neighborhood: string; deliverySame: boolean | null;
  deliveryAddress: string; deliveryCity: string; deliveryRegion: string; deliveryPostalCode: string;
  // 49
  employmentStatus: string; occupation: string; employer: string; jobMonths: string;
  authorizeData: boolean; authorizeBureau: boolean;
};
export type CardStatement = {
  id: string | null; cutoffDate: string; dueDate: string | null; periodStart: string | null;
  previousBalanceCents: number | null; purchasesCents: number | null; advancesCents: number | null; paymentsCents: number | null;
  interestCents: number | null; lateInterestCents: number | null; feesCents: number | null; principalBalanceCents: number | null;
  totalBalanceCents: number | null; minPaymentCents: number | null; pastDueCents: number | null; rate: number | null;
  lateRate: number | null; status: string | null; behavior: string | null; daysLate: number | null;
  handlingFeeCents: number | null; handlingFeeWaived: boolean | null;
};
export type CardMovement = {
  id: number; kind: CardMovementKind; amountCents: number | null; currency: 'COP' | 'USD'; valueDate: string | null;
  createdAt: string | null; merchant: string | null; payKind: string | null; receiptCode: string | null;
  accountNumber: string | null; applied: CardBalances; balanceAfter: CardBalances; statementCutoff: string | null;
  channel: CardChannel | null; feeKind: CardFeeKind | null; feeDetail: CardFeeDetail | null; relatedReceiptCode: string | null;
};
export type CardMovementsPage = { items: CardMovement[]; total: number; limit: number; offset: number };
export type CreditCard = {
  id: string; code: string; currency: 'COP' | 'USD'; status: CardStatus;
  requestedLimitCents: number | null; creditLimitCents: number | null; usedCents: number; availableCents: number;
  utilizationPct: number; balances: CardBalances;
  rate: number | null; rateEa: number | null; apr: number | null; lateRate: number | null; lateRateEa: number | null; lateApr: number | null;
  cutoffDay: number | null; dueDays: number | null; minPaymentPct: number | null; minPaymentAmountCents: number | null;
  advancePct: number | null; advanceAvailableCents: number | null; activatedOn: string | null; nextCutoff: string | null;
  createdAt: string | null; rejectReason: string | null; offer: CardOffer | null; currentStatement: CardStatement | null;
  minPaymentCents: number; pastDueCents: number; totalPaymentCents: number; dueDate: string | null;
  paymentStatus: 'al_dia' | 'en_mora'; daysPastDue: number; oldestDueDate: string | null;
  blocked: { at: string | null; automatic: boolean } | null; cancelledAt: string | null;
  statements: CardStatement[]; movements: CardMovementsPage | null; duplicate: boolean;
  requestedTier: CardTier | null; tier: CardTier | null; tierRules: CardTierRules | null;
  tierNext: { tier: CardTier; effectiveFrom: string | null; rules: CardTierRules | null } | null;
  issueFeeCents: number | null; deliveryDays: number | null; deliveryBy: string | null;
  notice: CardNotice | null; delivery: CardDelivery | null; application: CardApplication | null;
  withdrawals: CardWithdrawals | null; issueFeeReceipt: string | null;
  studyStage: string | null; shipping: CardShipping | null; info: CardInfo | null; conditions: string | null;   // 49
  shippingReceipt: string | null;
};
export type CardMoneyResult = {
  receiptCode: string; duplicate: boolean; amountCents: number | null; payKind: string | null;
  applied: { lateInterestCents: number; interestCents: number; feesCents: number; principalCents: number } | null;
  card: CreditCard | null;
  channel: CardChannel | null; feeCents: number | null; fees: CardFeeItem[]; totalCents: number | null;
  withdrawalNumber: number | null; freeWithdrawalsLeft: number | null;
};

function cardOf(data: unknown, missing: AppError): CreditCard {
  const parsed = parseCard(data);
  if (!parsed) throw missing;
  return parsed as CreditCard;
}

function cardMoney(data: unknown): CardMoneyResult {
  const parsed = parseCardMoneyResult(data);
  // Sin comprobante: no se sabe si se hizo → corte de red (reintentar con el mismo id)
  if (!parsed) throw new AppError('errors.network', 'NETWORK');
  return parsed as CardMoneyResult;
}

/** Tarjetas del cliente (pone al día los extractos en el servidor), de la más nueva a la más vieja. */
export async function listMyCards(): Promise<CreditCard[]> {
  const data = await callRpc('mis_tarjetas', {});
  return (Array.isArray(data) ? data : []).map(parseCard).filter((c) => c !== null) as CreditCard[];
}

/** Detalle de una tarjeta propia, con los extractos y los últimos movimientos. */
export async function getCardDetail(cardId: string): Promise<CreditCard> {
  return cardOf(await callRpc('detalle_tarjeta', { p_card: cardId }), new AppError('errors.cardNotFound', 'SERVER'));
}

/** Movimientos de la tarjeta, por páginas. */
export async function listCardMovements(cardId: string, offset: number): Promise<CardMovementsPage> {
  return parseCardMovements(await callRpc('movimientos_tarjeta', cardMovementsArgs(cardId, offset))) as CardMovementsPage;
}

/** Condiciones de la tarjeta ANTES de solicitar (condiciones_tarjeta, 44): cupo, tasas, tipos y cobros. */
export async function getCardConditions(): Promise<CardConditions> {
  const parsed = parseCardConditions(await callRpc('condiciones_tarjeta', {}));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as CardConditions;
}

/**
 * Datos para precargar la solicitud (44): contacto y residencia del perfil y el
 * correo de la sesión. El cliente los confirma o corrige; el servidor valida.
 */
export async function getCardApplicationPrefill(): Promise<{
  phone: string; email: string; address: string; city: string; region: string; postalCode: string;
  employmentStatus: string; occupation: string; docType: string; docNumber: string; birthDate: string;
}> {
  const [details, session] = await Promise.all([getMyDetails(), getSession()]);
  // 49: documento y fecha de nacimiento del perfil (solo se muestran; no se envían)
  let idData: Record<string, unknown> | null = null;
  const uid = session?.user?.id;
  if (uid) {
    const r = await supabase.from('profiles').select('doc_type, doc_number, birth_date').eq('id', uid).maybeSingle().then((x) => x, () => null);
    idData = (r && !r.error ? (r.data as Record<string, unknown> | null) : null);
  }
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    phone: details.phone ?? '', email: session?.user?.email ?? '', address: details.address ?? '', city: details.city ?? '',
    region: details.region ?? '', postalCode: details.postal_code ?? '',
    employmentStatus: details.employment_status ?? '', occupation: details.occupation ?? '',
    docType: s(idData?.doc_type), docNumber: s(idData?.doc_number), birthDate: s(idData?.birth_date),
  };
}

/**
 * Solicita la tarjeta (no mueve dinero) con la solicitud completa (44): tipo,
 * contacto, residencia y entrega. El mismo requestId al reintentar con los
 * MISMOS datos devuelve la misma.
 */
export async function requestCard(q: {
  incomeCents: number; expensesCents: number; debtsCents: number; requestId: string; application: CardApplicationInput;
}): Promise<CreditCard> {
  // 49: sin cupo (lo asigna el banco); con obligaciones financieras, datos laborales y autorizaciones
  const args = requestCardArgs({ incomeCents: q.incomeCents, expensesCents: q.expensesCents, debtsCents: q.debtsCents,
    requestId: q.requestId, ...q.application });
  return cardOf(await callRpc('solicitar_tarjeta', args), new AppError('errors.network', 'NETWORK'));
}

/**
 * Acepta la oferta (activa la tarjeta): se envían la versión, la tasa, el cupo,
 * el tipo y el costo de la tarjeta mostrados (44). Si el banco los cambió, el
 * servidor responde "Las condiciones de la oferta cambiaron…" y la pantalla la
 * recarga. Con costo, issueFeeReceipt es el comprobante del cargo.
 */
export async function acceptCardOffer(q: {
  cardId: string; requestId: string; offer: CardOffer; shippingAccountId?: string | null;
}): Promise<CreditCard & { receiptCode: null }> {
  const c = cardOf(await callRpc('aceptar_oferta_tarjeta', acceptCardArgs(q)), new AppError('errors.network', 'NETWORK'));
  return { ...c, receiptCode: null };
}

/** Responde lo que pidió el banco en una solicitud pendiente (responder_solicitud_tarjeta, 49). */
export async function respondCardInfo(cardId: string, message: string): Promise<CreditCard> {
  return cardOf(await callRpc('responder_solicitud_tarjeta', { p_card: cardId, p_message: message }), new AppError('errors.network', 'NETWORK'));
}

/** Cotiza el avance HOY (cotizar_avance_tarjeta, 44): cobro, retiros gratis y total, sin mover dinero. */
export async function quoteCardAdvance(q: { cardId: string; amountCents: number; channel: CardChannel }): Promise<CardAdvanceQuote> {
  const parsed = parseAdvanceQuote(await callRpc('cotizar_avance_tarjeta', quoteAdvanceArgs(q)));
  if (!parsed) throw new AppError('errors.generic', 'SERVER');
  return parsed as CardAdvanceQuote;
}

/** Rechaza la oferta de la tarjeta (no mueve dinero). */
export async function rejectCardOffer(cardId: string): Promise<CreditCard> {
  return cardOf(await callRpc('aceptar_oferta_tarjeta', rejectCardArgs(cardId)), new AppError('errors.generic', 'SERVER'));
}

/** Retira una solicitud en estudio o con una oferta sin responder. */
export async function cancelCardRequest(cardId: string): Promise<CreditCard> {
  return cardOf(await callRpc('cancelar_solicitud_tarjeta', { p_card: cardId }), new AppError('errors.generic', 'SERVER'));
}

/** Compra simulada en un comercio (sube lo usado de la tarjeta). */
export async function cardPurchase(q: { cardId: string; amountCents: number; merchant: string; requestId: string }): Promise<CardMoneyResult> {
  return cardMoney(await callRpc('compra_tarjeta', purchaseArgs(q)));
}

/** Avance a una cuenta propia de la misma moneda (el dinero llega a la cuenta). */
export async function cardAdvance(q: {
  cardId: string; toAccountId: string; amountCents: number; requestId: string; channel: CardChannel; expectedFeeCents: number;
}): Promise<CardMoneyResult> {
  return cardMoney(await callRpc('avance_tarjeta', advanceArgs(q)));
}

/**
 * Paga la tarjeta desde una cuenta propia: 'minimo' o 'total' con el valor que
 * mostró el servidor, u 'otro' con el valor escrito. Imputación del servidor:
 * mora → interés → cargos → capital.
 */
export async function payCard(q: { cardId: string; accountId: string; kind: 'minimo' | 'total' | 'otro'; amountCents: number; requestId: string }): Promise<CardMoneyResult> {
  return cardMoney(await callRpc('pagar_tarjeta', payCardArgs(q)));
}

/** Cancela la tarjeta (solo con saldo 0; lo revisa el servidor). */
export async function cancelCard(cardId: string): Promise<CreditCard> {
  return cardOf(await callRpc('cancelar_tarjeta', { p_card: cardId, p_reason: null }), new AppError('errors.generic', 'SERVER'));
}

// =============================================================
// Verificación de identidad (KYC, migración 51). Módulo APARTE de los créditos.
// Las fotos van al bucket PRIVADO "verificacion-identidad" (Supabase Storage), en
// <usuario>/<envío>/frente.jpg | respaldo.jpg | selfie.jpg: la política de Storage solo deja
// subir a la carpeta propia y con esos nombres, y solo deja verlas a su dueño y al banco.
// Nada es público (Ley 1581). Funciones puras en kycPayload.js.
// =============================================================

export type KycStatus = 'pendiente' | 'en_revision' | 'aprobada' | 'rechazada';
export type KycPhoto = 'frente' | 'respaldo' | 'selfie';
export type KycState = {
  status: KycStatus;
  canSubmit: boolean;
  bucket: string;
  folderPrefix: string;
  updatedAt: string | null;
  last: { id: string; status: string; submittedAt: string | null; reviewedAt: string | null; rejectReason: string | null } | null;
};

/**
 * Estado de la verificación del cliente (mi_verificacion). Si el servidor aún no tiene la
 * migración 51, devuelve null (la app no muestra el aviso ni la pantalla, sin romper Inicio).
 */
export async function getMyVerification(): Promise<KycState | null> {
  let result;
  try {
    result = await callWithTimeout((signal) => supabase.rpc('mi_verificacion', {}).abortSignal(signal), RPC_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw rpcError(err);
  }
  if (result.error) {
    if (isMissingFunction(result.error)) return null;
    throw rpcError(result.error);
  }
  return parseKyc(result.data) as KycState | null;
}

/** Identificador nuevo de un envío (la carpeta de sus 3 fotos). */
export function newVerificationFolder(): string {
  return Crypto.randomUUID();
}

/**
 * Sube UNA foto (JPG tomada con la cámara) a la carpeta del envío. Si ya estaba subida
 * (p. ej. tras un corte de red) se toma como hecha: el envío y la foto son los mismos.
 */
export async function uploadVerificationPhoto(q: { bucket: string; userId: string; folder: string; kind: KycPhoto; uri: string }): Promise<void> {
  const path = kycPhotoPath(q.userId, q.folder, q.kind);
  if (!path) throw new AppError('errors.generic', 'SERVER');
  let data: ArrayBuffer;
  try {
    const f = new File(q.uri);
    if (typeof f.size === 'number' && f.size > KYC_MAX_BYTES) throw new AppError('errors.kycTooBig', 'SERVER');
    data = await f.arrayBuffer();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('errors.kycPhotoRead', 'SERVER');
  }
  if (!data || data.byteLength === 0) throw new AppError('errors.kycEmpty', 'SERVER');
  if (data.byteLength > KYC_MAX_BYTES) throw new AppError('errors.kycTooBig', 'SERVER');
  let res;
  try {
    res = await callWithTimeout(
      // Storage no admite abortSignal aquí: el tiempo máximo corta la espera (60 s por foto)
      () => supabase.storage.from(q.bucket).upload(path, data, { contentType: 'image/jpeg', upsert: false }),
      60000,
    );
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw dataError(err);
  }
  if (res.error) {
    if (isAlreadyUploaded(res.error)) return;
    const msg = String((res.error as { message?: string }).message ?? '');
    if (/network|fetch|timeout/i.test(msg)) throw new AppError('errors.network', 'NETWORK');
    // La política de Storage la rechazó (otra carpeta, ya en revisión o aprobada, usuario inactivo)
    throw new AppError('errors.kycUploadDenied', 'SERVER');
  }
}

/** Envía la verificación cuando las 3 fotos están subidas (enviar_verificacion revisa todo). */
export async function submitVerification(folder: string): Promise<void> {
  await callRpc('enviar_verificacion', { p_folder: folder });
}

// =============================================================
// Bloqueo, novedades y PQR (migración 52). Con el usuario BLOQUEADO solo funcionan
// mi_bloqueo, mis_novedades, marcar_novedades_leidas, crear_solicitud_desbloqueo y
// mis_reclamos / detalle_reclamo (el servidor cierra todo lo demás).
// =============================================================

export type BlockState = {
  userBlocked: boolean;
  userReason: string | null;
  userBlockedAt: string | null;
  contact: { phone: string; email: string; country: 'CO' | 'US' };
  accounts: { id: string; number: string; alias: string | null; reason: string | null; blockedAt: string | null }[];
  requests: Claim[];
  unreadNotices: number;
};
export type ClientNotice = {
  id: string; kind: string; title: string; message: string; reason: string | null;
  accountNumber: string | null; radicado: string | null; createdAt: string; readAt: string | null;
};

/** Estado del bloqueo (usuario y cuentas). null si el servidor aún no tiene la 52. */
export async function getMyBlock(): Promise<BlockState | null> {
  let result;
  try {
    result = await callWithTimeout((signal) => supabase.rpc('mi_bloqueo', {}).abortSignal(signal), RPC_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw rpcError(err);
  }
  if (result.error) {
    if (isMissingFunction(result.error)) return null;
    throw rpcError(result.error);
  }
  return parseBlock(result.data) as BlockState | null;
}

/** Novedades del banco (las más recientes primero). */
export async function listNotices(): Promise<ClientNotice[]> {
  return parseNotices(await callRpc('mis_novedades', { p_limit: 100 })) as ClientNotice[];
}

/** Marca las novedades como leídas (todas). */
export async function markNoticesRead(): Promise<void> {
  await callRpc('marcar_novedades_leidas', { p_ids: null });
}

/** Solicitud de desbloqueo (accountId null = desbloqueo del usuario). */
export async function createUnblockRequest(q: { accountId: string | null; phone: string; email: string; description: string; requestId: string }): Promise<Claim> {
  return claimOf(await callRpc('crear_solicitud_desbloqueo', unblockArgs(q)), new AppError('errors.network', 'NETWORK'));
}

/** PQR general (solicitud, queja, sugerencia, ticket…): el servidor la clasifica. */
export async function createPqr(q: { description: string; requestId: string }): Promise<Claim> {
  return claimOf(await callRpc('crear_pqr', pqrArgs(q)), new AppError('errors.network', 'NETWORK'));
}


// ---------- 55 · Seguridad y bloqueos ----------
export type AccountState = {
  state: 'activa' | 'bloqueo_temporal' | 'bloqueada' | 'restringida' | 'en_revision';
  canOperate: boolean; canView: boolean; reasonCode: string | null; reasonEs: string | null; reasonEn: string | null;
  since: string | null; lockedUntil: string | null; message: string | null; openClaim: boolean;
  fullName: string | null; docType: string | null; docLast4: string | null; accountLast4: string | null;
};
/** Estado de la cuenta del cliente. null si el servidor aún no tiene la 55. */
export async function getMyAccountState(): Promise<AccountState | null> {
  let result;
  try {
    result = await callWithTimeout((signal) => supabase.rpc('mi_estado_cuenta', {}).abortSignal(signal), RPC_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw rpcError(err);
  }
  if (result.error) {
    if (isMissingFunction(result.error)) return null;
    throw rpcError(result.error);
  }
  return parseAccountState(result.data) as AccountState | null;
}

// ---------- 56 · Correos que el banco le envió al cliente ----------
export type MyEmail = { id: string; evento: string; asunto: string; texto: string; estado: 'pendiente' | 'enviado' | 'fallido';
  creadoEn: string; enviadoEn: string | null; destinatario: string };
/** Historial de correos (el más reciente primero). [] si el servidor aún no tiene la 56. */
export async function listMyEmails(): Promise<MyEmail[]> {
  let result;
  try {
    result = await callWithTimeout((signal) => supabase.rpc('mis_correos', { p_limit: 50 }).abortSignal(signal), RPC_TIMEOUT_MS);
  } catch (err) {
    if (err instanceof RpcTimeoutError) throw new AppError('errors.network', 'NETWORK');
    throw rpcError(err);
  }
  if (result.error) {
    if (isMissingFunction(result.error)) return [];
    throw rpcError(result.error);
  }
  const rows = Array.isArray(result.data) ? result.data : [];
  return rows.filter((r) => r && typeof r.id === 'string').map((r) => ({
    id: r.id, evento: String(r.evento ?? ''), asunto: String(r.asunto ?? ''), texto: String(r.texto ?? ''),
    estado: r.estado === 'enviado' || r.estado === 'fallido' ? r.estado : 'pendiente',
    creadoEn: String(r.creado_en ?? ''), enviadoEn: typeof r.enviado_en === 'string' ? r.enviado_en : null,
    destinatario: String(r.destinatario ?? ''),
  }));
}
/** Idioma de los correos del cliente (con sesión; sin sesión no hace nada). */
export async function setMyEmailLanguage(lang: 'es' | 'en'): Promise<void> {
  const session = await getSession().catch(() => null);
  if (!session?.user?.id) return;
  const { error } = await supabase.rpc('set_mi_idioma_correo', { p_idioma: lang });
  if (error && !isMissingFunction(error)) throw rpcError(error);
}
