// =============================================================
// Global Bank · lib/api/rpcTimeout.js  (Paso 7 · T2)
// Tiempo máximo de las llamadas RPC. El fetch de React Native no tiene
// tiempo máximo: una petición colgada dejaba la pantalla de dinero bloqueada
// (Atrás deshabilitado mientras se envía) y la persona terminaba cerrando la
// app a la fuerza. Ahora, a los RPC_TIMEOUT_MS:
//  - se cancela la petición (AbortController → .abortSignal() de supabase-js);
//  - la promesa se rechaza con RpcTimeoutError aunque la librería no
//    respondiera a la cancelación (temporizador propio);
//  - lib/api lo convierte en AppError NETWORK: resultado EN DUDA (el servidor
//    pudo haberla hecho), la pantalla deja salir y el reintento usa la misma
//    llave (lib/accounts/pendingRequests.js).
// JavaScript puro: lo prueba tests/check-accounts-core.mjs.
// =============================================================

export const RPC_TIMEOUT_MS = 20_000;

export class RpcTimeoutError extends Error {
  constructor() {
    super('rpc-timeout');
    this.name = 'RpcTimeoutError';
  }
}

/**
 * Ejecuta `start(signal)` con un tiempo máximo.
 * @template T
 * @param {(signal: AbortSignal) => PromiseLike<T>} start
 * @param {number} [ms]
 * @param {{ setTimeout: typeof setTimeout, clearTimeout: typeof clearTimeout }} [timers]
 * @returns {Promise<T>}
 */
export function callWithTimeout(start, ms = RPC_TIMEOUT_MS, timers = { setTimeout, clearTimeout }) {
  const ctrl = new AbortController();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = timers.setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ctrl.abort(); } catch { /* sin efecto */ }
      reject(new RpcTimeoutError());
    }, ms);
    const finish = (fn) => (value) => {
      if (settled) return;            // ya venció: la respuesta tardía se ignora
      settled = true;
      timers.clearTimeout(timer);
      fn(value);
    };
    Promise.resolve()
      .then(() => start(ctrl.signal))
      .then(finish(resolve), finish(reject));
  });
}
