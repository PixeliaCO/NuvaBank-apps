// =============================================================
// Global Bank · lib/session/encryptedStorage.ts
// Almacenamiento CIFRADO de la sesión de Supabase.
//
// Por qué así: expo-secure-store (Keychain en iPhone, Keystore en Android)
// solo admite valores pequeños (~2 KB) y la sesión de Supabase puede ser más
// grande. Se usa el patrón recomendado por Supabase:
//   1. Una llave AES-256 aleatoria, generada en el propio celular, guardada
//      en expo-secure-store (solo en este dispositivo, con el equipo
//      desbloqueado).
//   2. La sesión se cifra con AES-256-GCM (expo-crypto, nativo; GCM además
//      detecta si alguien alteró los datos) y el texto cifrado se guarda en
//      AsyncStorage.
// La sesión NUNCA queda en texto plano. Si el texto cifrado no se puede
// descifrar (llave borrada, datos alterados), se borra y se pide iniciar
// sesión de nuevo.
// =============================================================

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESKeySize, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

// Nombre de la llave en el almacenamiento seguro (solo letras, números, ".", "-" y "_")
const KEY_NAME = 'gb_session_key_v1';
// Prefijo de los valores cifrados en AsyncStorage
const PREFIX = 'gb_enc_';
// Versión del formato guardado (por si en el futuro cambia el cifrado)
const FORMAT = 'v1:';

const SECURE_OPTS: SecureStore.SecureStoreOptions = {
  // Solo en este dispositivo y con el equipo desbloqueado (no viaja en copias de iCloud)
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

// ---------- UTF-8 (sin depender de TextEncoder/TextDecoder) ----------

function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.from(out);
}

function utf8Decode(bytes: Uint8Array): string {
  let s = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++] ?? 0;
    let cp: number;
    if (b < 0x80) cp = b;
    else if (b < 0xe0) cp = ((b & 0x1f) << 6) | ((bytes[i++] ?? 0) & 0x3f);
    else if (b < 0xf0) cp = ((b & 0x0f) << 12) | (((bytes[i++] ?? 0) & 0x3f) << 6) | ((bytes[i++] ?? 0) & 0x3f);
    else {
      cp = ((b & 0x07) << 18) | (((bytes[i++] ?? 0) & 0x3f) << 12)
        | (((bytes[i++] ?? 0) & 0x3f) << 6) | ((bytes[i++] ?? 0) & 0x3f);
    }
    s += String.fromCodePoint(cp);
  }
  return s;
}

// ---------- Llave AES (una por instalación) ----------

let keyPromise: Promise<AESEncryptionKey> | null = null;

/** Devuelve la llave guardada en secure-store; si no existe, la crea. */
function getKey(): Promise<AESEncryptionKey> {
  if (!keyPromise) {
    keyPromise = (async () => {
      const saved = await SecureStore.getItemAsync(KEY_NAME, SECURE_OPTS);
      if (saved) return AESEncryptionKey.import(saved, 'hex');
      const key = await AESEncryptionKey.generate(AESKeySize.AES256);
      await SecureStore.setItemAsync(KEY_NAME, await key.encoded('hex'), SECURE_OPTS);
      return key;
    })();
    // Si falla (p. ej. el llavero no está disponible), se reintenta la próxima vez
    keyPromise.catch(() => { keyPromise = null; });
  }
  return keyPromise;
}

// ---------- Adaptador para supabase-js (getItem / setItem / removeItem) ----------

export const encryptedStorage = {
  async getItem(name: string): Promise<string | null> {
    const stored = await AsyncStorage.getItem(PREFIX + name);
    if (!stored) return null;
    try {
      if (!stored.startsWith(FORMAT)) throw new Error('formato');
      const key = await getKey();
      const sealed = AESSealedData.fromCombined(stored.slice(FORMAT.length));
      // El nombre del valor va como "dato adicional autenticado": un texto
      // cifrado no se puede mover de un nombre a otro sin que falle.
      const bytes = await aesDecryptAsync(sealed, key, { additionalData: utf8Encode(name) });
      return utf8Decode(bytes);
    } catch {
      // No se pudo descifrar: se borra y la app pide iniciar sesión de nuevo
      await AsyncStorage.removeItem(PREFIX + name).catch(() => {});
      return null;
    }
  },

  async setItem(name: string, value: string): Promise<void> {
    const key = await getKey();
    // expo-crypto genera un nonce aleatorio de 12 bytes en cada cifrado
    const sealed = await aesEncryptAsync(utf8Encode(value), key, { additionalData: utf8Encode(name) });
    const combined = await sealed.combined('base64');
    await AsyncStorage.setItem(PREFIX + name, FORMAT + combined);
  },

  async removeItem(name: string): Promise<void> {
    await AsyncStorage.removeItem(PREFIX + name);
  },

  /**
   * Borra todos los valores cifrados cuyo nombre cumpla la condición (N4:
   * limpieza al cerrar sesión). R1: no se rinde si algo falla:
   *  - si no se pueden listar las claves, borra al menos los nombres de
   *    `fallbackNames` (los conocidos de la sesión);
   *  - si el borrado en bloque falla, borra clave por clave (allSettled: una
   *    que falle no impide borrar las demás).
   */
  async removeWhere(match: (name: string) => boolean, fallbackNames: string[] = []): Promise<void> {
    let doomed: string[];
    try {
      const keys = await AsyncStorage.getAllKeys();
      doomed = keys.filter((k) => k.startsWith(PREFIX) && match(k.slice(PREFIX.length)));
    } catch {
      doomed = fallbackNames.map((n) => PREFIX + n);
    }
    if (doomed.length === 0) return;
    try {
      await AsyncStorage.multiRemove(doomed);
    } catch {
      await Promise.allSettled(doomed.map((k) => AsyncStorage.removeItem(k)));
    }
  },
};
