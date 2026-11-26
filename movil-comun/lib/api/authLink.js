// =============================================================
// Global Bank · lib/api/authLink.js
// Validación PURA (JavaScript estándar, sin React Native ni red) de los
// enlaces profundos que abren la app desde un correo de Supabase Auth.
// La usan lib/api/index.ts y la prueba tests/check-deeplink-inactivity.mjs.
//
// Reglas (revisión de seguridad del Paso 5, M1):
//  - Solo se aceptan enlaces cuya dirección (sin ?consulta ni #fragmento) sea
//    EXACTAMENTE la ruta de recuperación de la app (…/nueva-contrasena) o la
//    raíz de la app (confirmación de correo). Cualquier otro esquema, host o
//    ruta se ignora.
//  - Flujo PKCE: el enlace debe traer un "code" en la consulta (?code=…).
//    NUNCA se aceptan tokens en la URL (access_token, refresh_token…), ni en
//    la consulta ni en el fragmento: un enlace así se rechaza.
//  - Si el enlace trae error / error_code / error_description, se informa
//    como vencido o inválido.
// =============================================================

// Parámetros que delatan tokens en la URL (flujo implícito): siempre se rechazan
const TOKEN_PARAMS = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'token', 'token_hash', 'id_token'];
// Código PKCE de Supabase (un UUID; se deja margen para otros formatos seguros)
const CODE_RX = /^[A-Za-z0-9_-]{8,512}$/;
// Identificador de flujo PKCE opcional de supabase-js (sb_flow_id)
const FLOW_ID_RX = /^[A-Za-z0-9_-]{8,64}$/;
// Largo máximo razonable de un enlace
const MAX_URL = 4096;

/** Quita las barras finales para comparar direcciones ("exp://h/--/" ≡ "exp://h/--"). */
function normalizeBase(s) {
  return String(s ?? '').replace(/\/+$/, '');
}

/**
 * Lee los parámetros de un trozo "a=1&b=2". Devuelve null si alguno está mal
 * codificado (un enlace así se trata como inválido).
 * @returns {Record<string, string> | null}
 */
function parseParams(part) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!part) return out;
  for (const pair of part.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const k = eq >= 0 ? pair.slice(0, eq) : pair;
    const v = eq >= 0 ? pair.slice(eq + 1) : '';
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      return null;
    }
  }
  return out;
}

/**
 * @typedef {{ kind: 'recovery' | 'confirm', code: string, flowId: string | null }} AuthLinkOk
 * @typedef {{ kind: 'error', reason: 'expired' | 'invalid' }} AuthLinkError
 */

/**
 * Valida un enlace profundo de Auth.
 * @param {string | null | undefined} url enlace recibido
 * @param {{ recovery: string, confirm: string }} allowed direcciones propias de la app
 *   (Linking.createURL('nueva-contrasena') y Linking.createURL('/'))
 * @returns {AuthLinkOk | AuthLinkError | null} null = no es un enlace de Auth de esta app (se ignora)
 */
export function parseAuthLink(url, allowed) {
  if (typeof url !== 'string' || !url || url.length > MAX_URL) return null;
  const recoveryBase = normalizeBase(allowed?.recovery);
  const confirmBase = normalizeBase(allowed?.confirm);
  if (!recoveryBase || !confirmBase) return null;

  const hashAt = url.indexOf('#');
  const beforeHash = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const fragment = hashAt >= 0 ? url.slice(hashAt + 1) : '';
  const queryAt = beforeHash.indexOf('?');
  const base = normalizeBase(queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash);
  const query = queryAt >= 0 ? beforeHash.slice(queryAt + 1) : '';

  // 1) Solo la ruta de recuperación o la raíz propia de la app (comparación exacta)
  /** @type {'recovery' | 'confirm'} */
  let kind;
  if (base === recoveryBase) kind = 'recovery';
  else if (base === confirmBase) kind = 'confirm';
  else return null;

  const q = parseParams(query);
  const f = parseParams(fragment);
  if (!q || !f) return { kind: 'error', reason: 'invalid' };

  // 2) Nunca tokens en la URL (ni en la consulta ni en el fragmento)
  if (TOKEN_PARAMS.some((k) => k in q || k in f)) return { kind: 'error', reason: 'invalid' };

  // 3) Errores que manda Supabase (enlace vencido o ya usado)
  const errCode = q.error_code || f.error_code || q.error || f.error;
  const errDesc = q.error_description || f.error_description;
  if (errCode || errDesc) {
    const expired = errCode === 'otp_expired' || /expired/i.test(String(errDesc ?? ''));
    return { kind: 'error', reason: expired ? 'expired' : 'invalid' };
  }

  // 4) Código PKCE, solo en la consulta
  const code = q.code;
  if (!code) {
    // Abrir la raíz de la app sin parámetros no es un enlace de Auth
    if (kind === 'confirm' && !('code' in f)) return null;
    return { kind: 'error', reason: 'invalid' };
  }
  if (!CODE_RX.test(code)) return { kind: 'error', reason: 'invalid' };

  const flowRaw = q.sb_flow_id;
  if (flowRaw !== undefined && !FLOW_ID_RX.test(flowRaw)) return { kind: 'error', reason: 'invalid' };

  return { kind, code, flowId: flowRaw ?? null };
}

/**
 * Clasifica el error del canje del código (exchangeCodeForSession), N2:
 *  - 'retry': fallo de red o del servidor (sin respuesta, tiempo de espera, 5xx).
 *    El enlace NO se marca como usado: se puede reintentar.
 *  - 'otherDevice': no hay verificador PKCE en este celular (el enlace se pidió
 *    desde otro dispositivo o se cerró la sesión después de pedirlo).
 *  - 'expired': el servidor respondió que el código no sirve (vencido, usado o inválido).
 * @param {{ name?: unknown, status?: unknown, message?: unknown } | null | undefined} err
 * @returns {'retry' | 'otherDevice' | 'expired'}
 */
export function classifyExchangeError(err) {
  const name = String(err?.name ?? '');
  const message = String(err?.message ?? '');
  const status = typeof err?.status === 'number' ? err.status : undefined;
  if (name === 'AuthPKCECodeVerifierMissingError' || /code verifier/i.test(message)) return 'otherDevice';
  // R2: 429 (demasiados intentos) es temporal: el código sigue sirviendo, se puede reintentar
  if (name === 'AuthRetryableFetchError' || status === 0 || status === 429 || (status !== undefined && status >= 500)
      || /network request failed|failed to fetch|networkerror|timeout|timed out|abort/i.test(message)) {
    return 'retry';
  }
  return 'expired';
}

/**
 * Qué hacer después de un canje exitoso (N6), según la ruta del enlace y el
 * tipo de verificador que devolvió supabase-js (redirectType):
 *  - verificador de recuperación → 'recovery', llegue por nueva-contrasena o
 *    por la raíz (nunca se deja la sesión abierta en "inicio");
 *  - ruta nueva-contrasena con un verificador que NO es de recuperación → 'invalid';
 *  - raíz con verificador normal (confirmación de correo) → 'session'.
 * @param {'recovery' | 'confirm'} kind
 * @param {unknown} redirectType
 * @returns {'recovery' | 'session' | 'invalid'}
 */
export function linkOutcome(kind, redirectType) {
  if (redirectType === 'recovery') return 'recovery';
  return kind === 'recovery' ? 'invalid' : 'session';
}
