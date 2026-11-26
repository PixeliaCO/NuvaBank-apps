// =============================================================
// Global Bank · lib/api/cryptoPolyfill.ts
// React Native (Hermes) no trae el objeto global "crypto" de la web. Sin él,
// supabase-js generaría el verificador PKCE con Math.random (NO seguro) y
// mandaría el desafío en modo "plain". Aquí se completa con expo-crypto
// (nativo, incluido en Expo Go):
//  - crypto.getRandomValues → bytes aleatorios criptográficamente seguros, con
//    el contrato de la web (ver randomValues.js: solo TypedArrays de enteros,
//    máximo 65.536 bytes, respeta byteOffset/byteLength, devuelve el mismo arreglo).
//  - crypto.subtle.digest('SHA-256') → desafío PKCE "S256".
// Solo se agrega lo que falte; no se reemplaza nada que ya exista.
// Debe importarse ANTES de crear el cliente de Supabase (lo hace lib/api).
// =============================================================

import * as Crypto from 'expo-crypto';

import { makeGetRandomValues } from './randomValues.js';

type CryptoLike = {
  getRandomValues?: <T>(array: T) => T;
  subtle?: { digest?: (algorithm: unknown, data: BufferSource) => Promise<ArrayBuffer> };
};

const g = globalThis as { crypto?: CryptoLike };
const current: CryptoLike = g.crypto ?? {};

if (typeof current.getRandomValues !== 'function') {
  // Fuente nativa: expo-crypto llena un Uint8Array nuevo del tamaño pedido
  current.getRandomValues = makeGetRandomValues((byteCount: number) => Crypto.getRandomValues(new Uint8Array(byteCount)));
}

if (!current.subtle || typeof current.subtle.digest !== 'function') {
  current.subtle = {
    ...(current.subtle ?? {}),
    async digest(algorithm: unknown, data: BufferSource): Promise<ArrayBuffer> {
      const name = typeof algorithm === 'string' ? algorithm : (algorithm as { name?: unknown })?.name;
      // supabase-js solo pide SHA-256; cualquier otro algoritmo se rechaza
      if (String(name).toUpperCase() !== 'SHA-256') throw new Error('Algoritmo no soportado');
      return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
    },
  };
}

if (!g.crypto) {
  try {
    Object.defineProperty(globalThis, 'crypto', { value: current, configurable: true, writable: true });
  } catch {
    g.crypto = current;
  }
}

export {};
