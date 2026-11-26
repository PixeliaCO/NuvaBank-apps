// =============================================================
// Global Bank · lib/errors
// Traducción de errores al idioma elegido.
//
// - Las funciones de lib/api lanzan AppError con una CLAVE de traducción
//   (nunca texto fijo en un idioma).
// - Los mensajes de shared/validation.js y los del servidor (raise exception
//   de supabase/schema.sql) llegan en ESPAÑOL: se buscan en table.json
//   (texto exacto o patrón con variables) y se muestran traducidos.
// - Si un mensaje no está en la tabla se muestra un texto genérico
//   traducido: nunca el texto crudo en el idioma equivocado.
// =============================================================

import table from './table.json';
import { resolveMessage } from './resolve.js';

/** Función de traducción (la de lib/i18n). */
export type Translate = (key: string, params?: Record<string, unknown>) => string;

/** Error de la app: lleva la clave de traducción y sus parámetros. */
export class AppError extends Error {
  readonly key: string;
  readonly params: Record<string, string>;
  /** Categoría para que la interfaz decida qué hacer (p. ej. cerrar sesión con AUTH). */
  readonly code: 'AUTH' | 'NETWORK' | 'VALIDATION' | 'SERVER' | 'UNKNOWN';
  /**
   * T2: true solo si es una respuesta DEFINITIVA del servidor (un mensaje
   * reconocido en table.json que llegó de una RPC). Con ella la operación
   * seguro no se hizo con esa llave y se puede olvidar su p_request_id
   * (lib/accounts/pendingRequests.js). Un error desconocido, de red o por
   * tiempo agotado nunca es definitivo: el resultado queda en duda.
   */
  readonly definitive: boolean;

  constructor(
    key: string,
    code: AppError['code'] = 'UNKNOWN',
    params: Record<string, string> = {},
    opts: { definitive?: boolean } = {},
  ) {
    // El mensaje interno es la clave (no contiene datos personales)
    super(key);
    this.name = 'AppError';
    this.key = key;
    this.params = params;
    this.code = code;
    this.definitive = opts.definitive === true;
  }
}

/**
 * Traduce un mensaje en español (de validation.js o del servidor).
 * Devuelve '' si el mensaje está vacío (campo válido).
 */
export function translateMessage(message: string, t: Translate): string {
  if (!message) return '';
  const found = resolveMessage(table, message);
  return found ? t(found.key, found.params) : t('errors.generic');
}

/** Convierte un mensaje en español en AppError (para lanzarlo desde lib/api). */
export function appErrorFromMessage(message: string, code: AppError['code'] = 'SERVER'): AppError {
  const found = resolveMessage(table, message);
  return found ? new AppError(found.key, code, found.params) : new AppError('errors.generic', code);
}

/** Texto traducido de cualquier error atrapado en un try/catch. */
export function errorText(err: unknown, t: Translate): string {
  if (err instanceof AppError) return t(err.key, err.params);
  return t('errors.generic');
}
