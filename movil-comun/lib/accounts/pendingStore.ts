// =============================================================
// Global Bank · lib/accounts/pendingStore.ts  (Paso 7 · T2)
// Almacén ÚNICO de la app para las operaciones de dinero en duda
// (lib/accounts/pendingRequests.js), guardado CIFRADO:
//  - cada usuario tiene su propio valor en lib/session/encryptedStorage
//    (AES-256-GCM con la llave en expo-secure-store; nunca texto plano);
//  - solo se guardan la huella sha256 de la operación y su p_request_id
//    (ni montos ni cuentas en claro);
//  - SessionProvider lo carga al iniciar sesión; al cerrarla (manual o por
//    inactividad) solo vacía la memoria y poda las vencidas: lo guardado se
//    queda (M-1) y caduca solo a las 24 h.
// =============================================================

import * as Crypto from 'expo-crypto';

import { encryptedStorage } from '../session/encryptedStorage';
import { createPendingStore } from './pendingRequests.js';

/** Prefijo de los valores cifrados (uno por usuario). */
export const PENDING_STORAGE_PREFIX = 'gb-pending-v1-';

export const pendingRequests = createPendingStore({
  storage: {
    read: (user) => encryptedStorage.getItem(PENDING_STORAGE_PREFIX + user),
    write: (user, text) => encryptedStorage.setItem(PENDING_STORAGE_PREFIX + user, text),
    remove: (user) => encryptedStorage.removeItem(PENDING_STORAGE_PREFIX + user),
  },
  hash: (text) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
});
