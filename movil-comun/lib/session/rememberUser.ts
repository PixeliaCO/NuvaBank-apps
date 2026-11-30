// =============================================================
// GlobitiFib · lib/session/rememberUser.ts
// Casilla "Recuérdame" de la pantalla de entrada: guarda SOLO el nombre de
// usuario (nunca la contraseña) en expo-secure-store (Keychain / Keystore,
// solo en este dispositivo). Si se entra con la casilla desmarcada, se borra.
// Desde la V2.4.0 la app inicia sesión solo con usuario; el correo que
// recordaban las versiones anteriores se borra la primera vez.
// =============================================================

import * as SecureStore from 'expo-secure-store';

import { looksLikeUsername, normEmail, normUsername, validateEmail } from '../../../shared/validation.js';

const KEY = 'gb_remember_username';
// Clave de versiones anteriores (guardaba el correo): ya no se usa
const LEGACY_EMAIL_KEY = 'gb_remember_email';
const OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Usuario recordado, o null si no hay (o no se pudo leer). */
export async function loadRememberedUser(): Promise<string | null> {
  // El correo de versiones anteriores no se reutiliza: se borra
  SecureStore.deleteItemAsync(LEGACY_EMAIL_KEY, OPTS).catch(() => {});
  try {
    const v = await SecureStore.getItemAsync(KEY, OPTS);
    // Desde el 30 nov 2026 también se entra con correo: se recuerda lo que se escribió
    return v && (looksLikeUsername(v) || !validateEmail(v)) ? v : null;
  } catch {
    return null;
  }
}

/** Recuerda el usuario. Si falla, no impide el ingreso. */
export async function rememberUser(username: string): Promise<void> {
  try {
    const value = username.includes('@') ? normEmail(username) : normUsername(username);
    await SecureStore.setItemAsync(KEY, value, OPTS);
  } catch { /* se ignora: solo es una comodidad */ }
}

/** Olvida el usuario recordado. */
export async function forgetUser(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEY, OPTS);
  } catch { /* se ignora */ }
}
