// =============================================================
// Global Bank · movil-comun/tests/check-deeplink-inactivity.mjs
// Prueba (Node, sin red ni React Native) de dos reglas de seguridad del Paso 5:
//   node movil-comun/tests/check-deeplink-inactivity.mjs   (o "npm run test:security" en android/ o ios/)
//
//  1. Enlaces profundos (lib/api/authLink.js, M1): solo el prefijo propio de
//     la app + ruta nueva-contrasena (o la raíz) + ?code= de PKCE. Se
//     rechazan otros esquemas, hosts y rutas, tokens en la URL y la falta de code.
//  2. Inactividad (lib/session/inactivityCore.js, M2 y N5): marca futura, reloj
//     atrasado, marca ausente con sesión y hora del servidor > 15 min → vencida;
//     actividad normal → no; sin servidor se aplican las reglas anteriores.
//  3. getRandomValues con el contrato web (lib/api/randomValues.js, N1).
//  4. Clasificación de errores del canje del código (N2) y ruta raíz con
//     verificador de recuperación (N6).
// Sale con código 1 si algo falla.
// =============================================================

import { classifyExchangeError, linkOutcome, parseAuthLink } from '../lib/api/authLink.js';
import { makeGetRandomValues } from '../lib/api/randomValues.js';
import {
  CLOCK_SKEW_MS, estimateServerOffset, INACTIVITY_MS, isExpiredAt, parseHttpDate, parseSavedActivity,
  parseSavedServerActivity,
} from '../lib/session/inactivityCore.js';

let passed = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else failures.push(`${name}\n     esperado: ${e}\n     obtenido: ${a}`);
}

// ---------- 1. Enlaces profundos ----------
// Direcciones propias como las arma Linking.createURL en Expo Go y en la app compilada
const EXPO = { recovery: 'exp://192.168.1.50:8081/--/nueva-contrasena', confirm: 'exp://192.168.1.50:8081/--/' };
const APP = { recovery: 'globalbank://nueva-contrasena', confirm: 'globalbank://' };
const CODE = '3f1c2a9e-1b2c-4d5e-8f90-123456789abc';
const OK_REC = { kind: 'recovery', code: CODE, flowId: null };
const OK_CONF = { kind: 'confirm', code: CODE, flowId: null };
const INVALID = { kind: 'error', reason: 'invalid' };
const EXPIRED = { kind: 'error', reason: 'expired' };

// Aceptados
check('Expo Go: recuperación con code', parseAuthLink(`${EXPO.recovery}?code=${CODE}`, EXPO), OK_REC);
check('App: recuperación con code', parseAuthLink(`globalbank://nueva-contrasena?code=${CODE}`, APP), OK_REC);
check('App: barra final tolerada', parseAuthLink(`globalbank://nueva-contrasena/?code=${CODE}`, APP), OK_REC);
check('App: confirmación en la raíz', parseAuthLink(`globalbank://?code=${CODE}`, APP), OK_CONF);
check('Expo Go: confirmación en la raíz', parseAuthLink(`exp://192.168.1.50:8081/--/?code=${CODE}`, EXPO), OK_CONF);
check('Con sb_flow_id válido', parseAuthLink(`${APP.recovery}?code=${CODE}&sb_flow_id=abcdef0123456789`, APP),
  { kind: 'recovery', code: CODE, flowId: 'abcdef0123456789' });

// Ignorados (no son enlaces de Auth de esta app)
check('Otro esquema', parseAuthLink(`https://evil.example/nueva-contrasena?code=${CODE}`, APP), null);
check('Otro esquema con la misma ruta', parseAuthLink(`otraapp://nueva-contrasena?code=${CODE}`, APP), null);
check('Otro host en Expo Go', parseAuthLink(`exp://10.0.0.9:8081/--/nueva-contrasena?code=${CODE}`, EXPO), null);
check('Otra ruta', parseAuthLink(`globalbank://inicio?code=${CODE}`, APP), null);
check('Ruta parecida', parseAuthLink(`globalbank://nueva-contrasena-x?code=${CODE}`, APP), null);
check('Subruta', parseAuthLink(`globalbank://nueva-contrasena/otra?code=${CODE}`, APP), null);
check('Mayúsculas en la ruta', parseAuthLink(`globalbank://NUEVA-CONTRASENA?code=${CODE}`, APP), null);
check('Abrir la raíz sin parámetros', parseAuthLink('globalbank://', APP), null);
check('URL inicial de Expo Go', parseAuthLink('exp://192.168.1.50:8081', EXPO), null);
check('Vacío / nulo', [parseAuthLink('', APP), parseAuthLink(null, APP), parseAuthLink(undefined, APP)], [null, null, null]);

// Rechazados (enlace propio pero inválido)
check('Tokens en el fragmento', parseAuthLink(`${APP.recovery}#access_token=a&refresh_token=b&type=recovery`, APP), INVALID);
check('Tokens en la consulta', parseAuthLink(`${APP.recovery}?access_token=a&refresh_token=b`, APP), INVALID);
check('Code + token', parseAuthLink(`${APP.recovery}?code=${CODE}#refresh_token=b`, APP), INVALID);
check('token_hash en la consulta', parseAuthLink(`${APP.recovery}?token_hash=abc&type=recovery`, APP), INVALID);
check('Recuperación sin code', parseAuthLink(APP.recovery, APP), INVALID);
check('Code solo en el fragmento', parseAuthLink(`${APP.recovery}#code=${CODE}`, APP), INVALID);
check('Code con caracteres raros', parseAuthLink(`${APP.recovery}?code=abc%3Cscript%3E123`, APP), INVALID);
check('Code muy corto', parseAuthLink(`${APP.recovery}?code=abc`, APP), INVALID);
check('sb_flow_id inválido', parseAuthLink(`${APP.recovery}?code=${CODE}&sb_flow_id=x`, APP), INVALID);
check('Codificación rota', parseAuthLink(`${APP.recovery}?code=%E0%A4%A`, APP), INVALID);
check('Error: enlace vencido', parseAuthLink(`${APP.recovery}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`, APP), EXPIRED);
check('Error genérico', parseAuthLink(`${APP.recovery}?error=server_error&error_description=Algo`, APP), INVALID);
check('URL enorme', parseAuthLink(`${APP.recovery}?code=${'a'.repeat(5000)}`, APP), null);

// ---------- 2. Inactividad ----------
const NOW = 1_800_000_000_000;
const MIN = 60 * 1000;

check('Marca ausente con sesión → vencida', parseSavedActivity(null, NOW, true), 0);
check('Marca ausente sin sesión → ahora', parseSavedActivity(null, NOW, false), NOW);
check('Marca no numérica con sesión → vencida', parseSavedActivity('abc', NOW, true), 0);
check('Marca vacía con sesión → vencida', parseSavedActivity('', NOW, true), 0);
check('Marca negativa / decimal con sesión → vencida', [parseSavedActivity('-5', NOW, true), parseSavedActivity('1.5e12', NOW, true)], [0, 0]);
check('Marca futura (+2 min) con sesión → vencida', parseSavedActivity(String(NOW + 2 * MIN), NOW, true), 0);
check('Marca dentro de la tolerancia (+30 s) → se acepta', parseSavedActivity(String(NOW + 30 * 1000), NOW, true), NOW + 30 * 1000);
check('Marca normal (hace 5 min) → se acepta', parseSavedActivity(String(NOW - 5 * MIN), NOW, true), NOW - 5 * MIN);

check('Actividad normal (hace 5 min) → no vencida', isExpiredAt({ now: NOW, lastWall: NOW - 5 * MIN }), false);
check('Justo en 15 min → no vencida', isExpiredAt({ now: NOW, lastWall: NOW - INACTIVITY_MS }), false);
check('16 min sin actividad → vencida', isExpiredAt({ now: NOW, lastWall: NOW - 16 * MIN }), true);
check('Marca vencida (0) → vencida', isExpiredAt({ now: NOW, lastWall: 0 }), true);
check('Reloj atrasado 10 min → vencida', isExpiredAt({ now: NOW - 10 * MIN, lastWall: NOW }), true);
check('Reloj atrasado dentro de la tolerancia → no vencida', isExpiredAt({ now: NOW - CLOCK_SKEW_MS / 2, lastWall: NOW }), false);
check('Reloj del sistema congelado pero monotónico +16 min → vencida',
  isExpiredAt({ now: NOW, lastWall: NOW - MIN, monoNow: 5_000 + 16 * MIN, lastMono: 5_000 }), true);
check('Monotónico +5 min → no vencida',
  isExpiredAt({ now: NOW, lastWall: NOW - 5 * MIN, monoNow: 5_000 + 5 * MIN, lastMono: 5_000 }), false);

// ---------- 3. getRandomValues con el contrato web (N1) ----------
// Fuente falsa y determinista (en la app es expo-crypto, nativa)
let calls = 0;
const fakeBytes = (n) => { calls++; return Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff); };
const grv = makeGetRandomValues(fakeBytes);
const throwsName = (fn) => { try { fn(); return 'sin error'; } catch (e) { return e?.name ?? 'Error'; } };

const u8 = new Uint8Array(16);
check('Devuelve el MISMO arreglo', grv(u8) === u8, true);
check('Llena los bytes', Array.from(u8.slice(0, 3)), [11, 48, 85]);
for (const T of [Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, BigInt64Array, BigUint64Array]) {
  check(`Acepta ${T.name}`, throwsName(() => grv(new T(4))), 'sin error');
}
for (const [name, value] of [
  ['Float32Array', new Float32Array(4)], ['Float64Array', new Float64Array(4)],
  ['DataView', new DataView(new ArrayBuffer(8))], ['ArrayBuffer', new ArrayBuffer(8)],
  ['arreglo normal', [1, 2, 3]], ['null', null], ['texto', 'abc'],
]) {
  check(`Rechaza ${name} con TypeError`, throwsName(() => grv(value)), 'TypeError');
}
check('65.536 bytes se aceptan', throwsName(() => grv(new Uint8Array(65536))), 'sin error');
check('65.537 bytes → QuotaExceededError', throwsName(() => grv(new Uint8Array(65537))), 'QuotaExceededError');
check('Uint32Array de 16.385 (65.540 bytes) → QuotaExceededError', throwsName(() => grv(new Uint32Array(16385))), 'QuotaExceededError');
// Respeta byteOffset/byteLength: no toca los bytes fuera de la vista
const buf = new Uint8Array(12).fill(0xaa);
const view = new Uint16Array(buf.buffer, 4, 2);          // bytes 4..7
grv(view);
check('Respeta byteOffset/byteLength (fuera de la vista sigue igual)',
  [Array.from(buf.slice(0, 4)), Array.from(buf.slice(8))], [[0xaa, 0xaa, 0xaa, 0xaa], [0xaa, 0xaa, 0xaa, 0xaa]]);
check('Respeta byteOffset/byteLength (la vista se llenó)', Array.from(buf.slice(4, 8)), [11, 48, 85, 122]);
calls = 0; grv(new Uint8Array(0));
check('Arreglo vacío: no pide bytes', calls, 0);

// ---------- 4. Errores del canje del código (N2) ----------
check('Sin red (AuthRetryableFetchError) → reintentar', classifyExchangeError({ name: 'AuthRetryableFetchError', status: 0, message: 'Network request failed' }), 'retry');
check('Excepción de red → reintentar', classifyExchangeError({ name: 'TypeError', message: 'Network request failed' }), 'retry');
check('Tiempo de espera → reintentar', classifyExchangeError({ name: 'AbortError', message: 'Aborted' }), 'retry');
check('Servidor 503 → reintentar', classifyExchangeError({ name: 'AuthApiError', status: 503, message: 'Service Unavailable' }), 'retry');
check('R2: demasiados intentos (429) → reintentar, el código sigue sirviendo', classifyExchangeError({ name: 'AuthApiError', status: 429, message: 'Too many requests' }), 'retry');
check('Sin verificador → otro dispositivo', classifyExchangeError({ name: 'AuthPKCECodeVerifierMissingError', status: 400, message: 'PKCE code verifier not found in storage.' }), 'otherDevice');
check('Código vencido/usado (400) → definitivo', classifyExchangeError({ name: 'AuthApiError', status: 400, message: 'invalid flow state, no valid flow state found' }), 'expired');
check('Código inválido (403) → definitivo', classifyExchangeError({ name: 'AuthApiError', status: 403, message: 'code challenge does not match previously saved code verifier' }), 'otherDevice');
check('Error sin datos → definitivo', classifyExchangeError(null), 'expired');

// ---------- 5. Ruta raíz con verificador de recuperación (N6) ----------
check('nueva-contrasena + recuperación → recovery', linkOutcome('recovery', 'recovery'), 'recovery');
check('raíz + recuperación → recovery (no queda en inicio)', linkOutcome('confirm', 'recovery'), 'recovery');
check('raíz + verificador normal → session', linkOutcome('confirm', null), 'session');
check('nueva-contrasena + verificador normal → invalid', linkOutcome('recovery', null), 'invalid');

// ---------- 6. Hora del servidor (N5) ----------
check('Cabecera Date válida', parseHttpDate('Tue, 10 Nov 2026 21:05:09 GMT'), Date.UTC(2026, 10, 10, 21, 5, 9));
check('Cabecera Date inválida', [parseHttpDate('ayer'), parseHttpDate(null), parseHttpDate('Tue, 10 Foo 2026 21:05:09 GMT')], [null, null, null]);
check('Diferencia servidor-celular (ida y vuelta de 200 ms)',
  estimateServerOffset({ serverDateMs: 1_000_000, sentAt: 400_000, receivedAt: 400_200 }), 1_000_000 + 100 - 400_200);
check('Sin hora del servidor → null', estimateServerOffset({ serverDateMs: null, sentAt: 1, receivedAt: 2 }), null);
check('Marca de servidor guardada', [parseSavedServerActivity('1800000000000'), parseSavedServerActivity('x'), parseSavedServerActivity(null)], [1_800_000_000_000, null, null]);

// Celular en reposo profundo: el reloj del sistema lo atrasaron (pero no más de
// la tolerancia), el monotónico no avanzó; el SERVIDOR dice que pasaron 20 min → vencida
check('Reloj atrasado + monotónico detenido + servidor 20 min → vencida', isExpiredAt({
  now: NOW + 1 * MIN, lastWall: NOW, monoNow: 5_000, lastMono: 5_000,
  serverNow: NOW + 20 * MIN, lastServer: NOW,
}), true);
check('Mismo caso sin servidor (sin red) → reglas actuales: no vencida', isExpiredAt({
  now: NOW + 1 * MIN, lastWall: NOW, monoNow: 5_000, lastMono: 5_000, serverNow: null, lastServer: NOW,
}), false);
check('Servidor sin marca previa (null) → reglas actuales', isExpiredAt({
  now: NOW + 1 * MIN, lastWall: NOW, serverNow: NOW + 20 * MIN, lastServer: null,
}), false);
check('Servidor 5 min → no vencida', isExpiredAt({ now: NOW + 5 * MIN, lastWall: NOW, serverNow: NOW + 5 * MIN, lastServer: NOW }), false);
check('Marca de servidor "del futuro" → vencida', isExpiredAt({ now: NOW, lastWall: NOW, serverNow: NOW, lastServer: NOW + 10 * MIN }), true);

// ---------- Resultado ----------
if (failures.length) {
  console.error(`FALLÓ: ${failures.length} de ${passed + failures.length}`);
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log(`OK: ${passed} casos (enlaces profundos e inactividad).`);
