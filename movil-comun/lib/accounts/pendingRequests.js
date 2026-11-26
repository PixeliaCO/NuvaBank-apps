// =============================================================
// Global Bank · lib/accounts/pendingRequests.js  (Paso 7 · T2)
// Operaciones con RESULTADO EN DUDA (se cortó la red, el servidor no
// respondió a tiempo o respondió con un error desconocido, y no se sabe si
// alcanzó a hacerlas). Regla de banco: una operación en duda nunca se vuelve
// a enviar con un identificador nuevo; si la persona vuelve a intentar la
// MISMA operación (misma huella: tipo, cuentas, monto y descripción), se
// reutiliza su p_request_id y el servidor responde con el comprobante
// original (duplicate) o la hace una sola vez.
//
// T2 (auditoría técnica): antes vivía solo en memoria y un cierre forzado de
// la app perdía el identificador (el reintento hacía la operación otra vez).
// Ahora:
//  - Se anota ANTES de enviar (registro previo, "write-ahead"): aunque la app
//    se cierre con la petición colgada, al volver el identificador sigue ahí.
//  - Se guarda CIFRADO (el almacenamiento lo inyecta pendingStore.ts con
//    lib/session/encryptedStorage: AES-256-GCM, llave en expo-secure-store).
//    Nunca en texto plano.
//  - Solo se guardan la HUELLA (sha256 de la huella de la operación, así ni
//    el monto ni las cuentas quedan escritos) y el identificador.
//  - Se separan por usuario: otro cliente en el mismo celular nunca hereda
//    un identificador ajeno (y cada usuario tiene su propio valor cifrado).
//  - Se olvida SOLO con una respuesta definitiva del servidor: éxito o un
//    mensaje reconocido (lib/errors/table.json, AppError.definitive). Un
//    error desconocido (502/504 del gateway), un corte de red, el tiempo
//    máximo agotado, la sesión vencida o "Tu usuario está inactivo…" (el
//    servidor lo revisa ANTES de buscar el duplicado, B-1) la dejan en duda.
//  - Caducan a las 24 horas y se guardan como máximo 20 por usuario.
//  - M-1 (revisión seguridad-qa): NO se borran al cerrar sesión (ni manual,
//    ni por los 15 min de inactividad, ni al abrir la app sin sesión): si se
//    borraran, una transferencia sin respuesta + cierre de sesión haría que
//    el reintento la duplicara. Al cerrar sesión solo se vacía la MEMORIA
//    del proceso (closeSession) y se podan las vencidas; el disco (cifrado,
//    por usuario, solo huella + id) se queda y se vuelve a cargar cuando ese
//    mismo usuario inicia sesión. Otro usuario del mismo celular nunca las
//    lee ni las usa: su valor guardado es otro y la huella incluye el usuario.
// JavaScript puro (sin React Native): lo prueba tests/check-accounts-core.mjs.
// =============================================================

export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
export const PENDING_MAX = 20;
const FORMAT_VERSION = 1;

/**
 * Almacenamiento del almacén (lo inyecta pendingStore.ts; las pruebas usan uno en memoria).
 * @typedef {{
 *   read: (user: string) => Promise<string | null>,
 *   write: (user: string, text: string) => Promise<void>,
 *   remove: (user: string) => Promise<void>,
 * }} PendingStorage
 */

/**
 * @param {{
 *   ttlMs?: number, max?: number, now?: () => number,
 *   storage?: PendingStorage | null,
 *   hash?: (text: string) => Promise<string>,
 * }} [opts]
 */
export function createPendingStore(opts = {}) {
  const ttlMs = opts.ttlMs ?? PENDING_TTL_MS;
  const max = opts.max ?? PENDING_MAX;
  const now = opts.now ?? (() => Date.now());
  const storage = opts.storage ?? null;
  // Sin función de huella (solo pruebas) se usa la huella tal cual
  const hash = opts.hash ?? (async (text) => text);

  /** @type {Map<string, Map<string, { id: string, at: number }>>} usuario → huella → operación */
  const users = new Map();
  /** @type {Map<string, Promise<void>>} carga en curso o terminada por usuario */
  const loads = new Map();
  // Escrituras en fila: nunca se pisa una más nueva con una más vieja
  let writes = Promise.resolve();
  // Cada cierre de sesión invalida las cargas en curso (no las escrituras:
  // lo anotado antes de cerrar sesión debe llegar al disco)
  let generation = 0;

  const fp = (user, key) => hash(JSON.stringify(['gb.pending', String(user), String(key)]));

  const itemsOf = (user) => {
    let m = users.get(user);
    if (!m) { m = new Map(); users.set(user, m); }
    return m;
  };

  /** Quita las vencidas y deja como máximo `max` (se olvidan las más viejas). */
  const prune = (m) => {
    const t = now();
    for (const [k, v] of m) if (!(t - v.at <= ttlMs) || v.at > t + ttlMs) m.delete(k);
    while (m.size > max) {
      let oldest = null;
      for (const [k, v] of m) if (oldest === null || v.at < /** @type {any} */ (m.get(oldest)).at) oldest = k;
      if (oldest === null) break;
      m.delete(oldest);
    }
  };

  /**
   * Guarda el estado del usuario (cifrado por el almacenamiento). Se toma una
   * FOTO de la memoria al llamar: si después se cierra sesión (y se vacía la
   * memoria), lo anotado igual llega al disco y nunca se borra por error.
   */
  const persist = (user) => {
    if (!storage) return Promise.resolve();
    const m = users.get(user);
    const items = m ? [...m].map(([h, v]) => ({ h, id: v.id, at: v.at })) : [];
    const job = writes.then(async () => {
      if (items.length === 0) { await storage.remove(user); return; }
      await storage.write(user, JSON.stringify({ v: FORMAT_VERSION, items }));
    });
    // Un fallo del almacenamiento no rompe la fila (la memoria sigue sirviendo)
    writes = job.catch(() => {});
    return job;
  };

  /** Lee lo guardado del usuario (una vez) y lo mezcla con lo de memoria. */
  const load = (user) => {
    if (!user) return Promise.resolve();
    const existing = loads.get(user);
    if (existing) return existing;
    const gen = generation;
    const p = (async () => {
      if (!storage) return;
      let text = null;
      try { text = await storage.read(user); } catch { text = null; }
      if (gen !== generation) return;
      const parsed = parseSaved(text);
      const m = itemsOf(user);
      for (const it of parsed) {
        // Lo que ya está en memoria es más reciente
        if (!m.has(it.h)) m.set(it.h, { id: it.id, at: it.at });
      }
      const before = m.size;
      prune(m);
      // Se podaron vencidas (o sobrantes) de lo guardado: el disco también
      if (m.size < before && parsed.length > 0) persist(user).catch(() => {});
    })();
    loads.set(user, p);
    // Si falló, se reintenta la próxima vez
    p.catch(() => { if (loads.get(user) === p) loads.delete(user); });
    return p;
  };

  /**
   * Espera a que lo guardado del usuario esté en memoria en la sesión ACTUAL.
   * Si entre medio se cerró la sesión (closeSession vació la memoria), se
   * vuelve a cargar: así una anotación nunca reemplaza en el disco a las
   * anteriores con una memoria vacía. Al volver, el que llama sigue sin otra
   * espera (sin carreras con closeSession).
   */
  const ensureLoaded = async (user) => {
    for (let i = 0; i < 5; i++) {
      const p = load(user);
      await p.catch(() => {});
      if (loads.get(user) === p) return;
    }
  };

  return {
    /** Carga lo guardado del usuario (al iniciar sesión; también lo hace get). */
    load,

    /** Identificador de la operación en duda con esa huella, o null. */
    async get(user, key) {
      if (!user || !key) return null;
      const h = await fp(user, key);
      await ensureLoaded(user);
      const m = itemsOf(user);
      prune(m);
      return m.get(h)?.id ?? null;
    },

    /**
     * Marca la operación como en duda. Se llama ANTES de enviarla: si la app
     * se cierra con la petición en el aire, el identificador queda guardado.
     */
    async remember(user, key, id) {
      if (!user || !key || !id) return;
      const h = await fp(user, key);
      await ensureLoaded(user);
      const m = itemsOf(user);
      m.delete(h);
      m.set(h, { id: String(id), at: now() });
      prune(m);
      await persist(user);
    },

    /** El servidor respondió de forma definitiva: deja de estar en duda. */
    async forget(user, key) {
      if (!user || !key) return;
      const h = await fp(user, key);
      await ensureLoaded(user);
      const m = itemsOf(user);
      if (m.delete(h)) await persist(user);
    },

    /**
     * Cierre de sesión (manual, por inactividad o arranque sin sesión), M-1:
     * NO borra el disco. Poda las vencidas de lo que hay en memoria (y lo
     * guarda así), vacía la memoria del proceso y espera las escrituras.
     */
    async closeSession() {
      for (const [user, m] of users) {
        const before = m.size;
        prune(m);
        if (m.size < before) persist(user).catch(() => {});
      }
      generation += 1;
      users.clear();
      loads.clear();
      await writes;
    },

    /** Cantidad de operaciones en duda del usuario (o de todos). */
    size(user) {
      if (user !== undefined) {
        const m = users.get(user);
        if (!m) return 0;
        prune(m);
        return m.size;
      }
      let n = 0;
      for (const m of users.values()) { prune(m); n += m.size; }
      return n;
    },

    /** Espera a que terminen las escrituras pendientes (pruebas). */
    flush() { return writes; },
  };
}

/** Lee el formato guardado; cualquier cosa rara se descarta (nunca lanza). */
function parseSaved(text) {
  if (typeof text !== 'string' || !text) return [];
  try {
    const data = JSON.parse(text);
    if (!data || data.v !== FORMAT_VERSION || !Array.isArray(data.items)) return [];
    return data.items.filter((it) => it && typeof it.h === 'string' && it.h
      && typeof it.id === 'string' && it.id && typeof it.at === 'number' && Number.isFinite(it.at));
  } catch {
    return [];
  }
}

/**
 * Errores que NUNCA son definitivos aunque el servidor los explique (B-1):
 * el servidor revisa la sesión y el usuario activo ANTES de buscar el
 * duplicado, así que con ellos no se sabe si la operación ya se hizo con esa
 * llave. Olvidarla haría que, al reactivar al cliente, el reintento la
 * duplicara. lib/api usa la misma lista para no marcarlos como definitivos.
 */
export const NON_DEFINITIVE_KEYS = Object.freeze(['errors.userInactive', 'errors.sessionExpired']);

/**
 * ¿El error es una respuesta DEFINITIVA del servidor? Solo los mensajes
 * reconocidos en lib/errors/table.json (lib/api los marca con
 * AppError.definitive = true): con ellos la operación seguro NO se hizo con
 * esa llave (si se hubiera hecho, el servidor habría devuelto el comprobante
 * como duplicado). Cualquier otro (NETWORK, tiempo agotado, SERVER
 * desconocido como un 502/504, AUTH, usuario inactivo) deja la operación en duda.
 * @param {unknown} err
 */
export function isDefinitiveError(err) {
  if (!err || typeof err !== 'object') return false;
  const e = /** @type {any} */ (err);
  if (e.code === 'AUTH' || NON_DEFINITIVE_KEYS.includes(e.key)) return false;
  return e.definitive === true;
}

/**
 * Ejecuta una operación de dinero con su llave de idempotencia:
 *  1. la anota en duda ANTES de enviarla (sobrevive a un cierre forzado);
 *  2. éxito → la olvida;
 *  3. error definitivo del servidor → la olvida;
 *  4. cualquier otro error → la deja en duda (el próximo intento con los
 *     mismos datos reutiliza el identificador).
 * Si el almacenamiento falla, la operación sigue (la memoria sirve igual).
 * @template T
 * @param {ReturnType<typeof createPendingStore>} store
 * @param {{ user: string, key: string, requestId: string, exec: (requestId: string) => Promise<T> }} op
 * @returns {Promise<T>}
 */
export async function executeWithPending(store, { user, key, requestId, exec }) {
  await store.remember(user, key, requestId).catch(() => {});
  let res;
  try {
    res = await exec(requestId);
  } catch (err) {
    if (isDefinitiveError(err)) await store.forget(user, key).catch(() => {});
    throw err;
  }
  await store.forget(user, key).catch(() => {});
  return res;
}
