// =============================================================
// Global Bank · lib/api/randomValues.js
// crypto.getRandomValues con el contrato de la web (Web Crypto), en
// JavaScript puro para poder probarlo con Node (tests/check-deeplink-inactivity.mjs).
// La fuente de bytes aleatorios la pone cryptoPolyfill.ts (expo-crypto, nativo).
//
// Contrato (revisión de seguridad del Paso 5, N1):
//  - Solo TypedArrays de ENTEROS: Int8, Uint8, Uint8Clamped, Int16, Uint16,
//    Int32, Uint32, BigInt64 y BigUint64. Cualquier otro (Float32Array,
//    Float64Array, DataView, arreglos normales…) → TypeError.
//  - Más de 65.536 bytes → error QuotaExceededError (DOMException si existe).
//  - Llena exactamente la vista (respeta byteOffset y byteLength) y devuelve
//    el MISMO arreglo.
// =============================================================

/** Máximo de bytes por llamada (igual que en los navegadores). */
export const MAX_RANDOM_BYTES = 65536;

const INTEGER_TYPES = new Set([
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
  'Int32Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array',
]);

/** Nombre del tipo de un arreglo ("[object Uint8Array]" → "Uint8Array"). */
function typeTag(value) {
  return Object.prototype.toString.call(value).slice(8, -1);
}

/** Error de cuota con el nombre estándar. */
function quotaError(bytes) {
  const msg = `getRandomValues: se pidieron ${bytes} bytes; el máximo es ${MAX_RANDOM_BYTES}.`;
  if (typeof DOMException === 'function') {
    try {
      return new DOMException(msg, 'QuotaExceededError');
    } catch { /* se usa Error */ }
  }
  const e = new Error(msg);
  e.name = 'QuotaExceededError';
  return e;
}

/**
 * Crea una función getRandomValues que cumple el contrato web.
 * @param {(byteCount: number) => Uint8Array} randomBytes fuente segura de bytes aleatorios
 * @returns {<T>(array: T) => T}
 */
export function makeGetRandomValues(randomBytes) {
  return function getRandomValues(array) {
    if (!ArrayBuffer.isView(array) || !INTEGER_TYPES.has(typeTag(array))) {
      throw new TypeError('getRandomValues: se necesita un TypedArray de enteros.');
    }
    const view = /** @type {ArrayBufferView} */ (array);
    if (view.byteLength > MAX_RANDOM_BYTES) throw quotaError(view.byteLength);
    if (view.byteLength === 0) return array;
    const bytes = randomBytes(view.byteLength);
    if (!(bytes instanceof Uint8Array) || bytes.length !== view.byteLength) {
      throw new Error('getRandomValues: la fuente de bytes aleatorios falló.');
    }
    // Se escribe solo dentro de la vista (byteOffset .. byteOffset + byteLength)
    new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(bytes);
    return array;
  };
}
