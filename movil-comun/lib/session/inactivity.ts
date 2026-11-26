// =============================================================
// Global Bank · lib/session/inactivity.ts
// Cierre de sesión automático tras 15 minutos sin actividad (CLAUDE.md, V1).
//
// - Cada toque en la pantalla o cada letra escrita llama a touchActivity().
// - La hora de la última actividad se guarda también en AsyncStorage (no es
//   un dato sensible), para que el cierre aplique aunque la app se cierre
//   del todo o pase mucho tiempo en segundo plano.
// - Tres relojes (reglas puras en inactivityCore.js):
//     1. el del sistema (se guarda; se detecta si lo atrasan o la marca es "del futuro");
//     2. uno monotónico con la app abierta (no cambia si mueven la hora);
//     3. la hora del SERVIDOR (N5): SessionProvider la sincroniza al abrir la
//        app y al volver a primer plano (lib/api.fetchServerOffset). Sirve
//        aunque el celular haya estado en reposo profundo. Sin red, solo 1 y 2.
// - SessionProvider revisa isExpired() cada 30 segundos, al volver del
//   segundo plano y al abrir la app.
// =============================================================

import AsyncStorage from '@react-native-async-storage/async-storage';

import { INACTIVITY_MS, isExpiredAt, parseSavedActivity, parseSavedServerActivity } from './inactivityCore.js';

export { INACTIVITY_MS };

const LAST_KEY = 'gb_last_activity';
const LAST_SERVER_KEY = 'gb_last_activity_srv';
const PERSIST_EVERY_MS = 15 * 1000;            // no escribir en disco en cada toque

/** Reloj monotónico (ms) si el motor lo ofrece; null si no. */
function monoNow(): number | null {
  try {
    const p = (globalThis as { performance?: { now?: () => number } }).performance;
    return typeof p?.now === 'function' ? p.now() : null;
  } catch {
    return null;
  }
}

let lastActivity = Date.now();
let lastMono: number | null = monoNow();
// Última actividad en hora de servidor estimada (null = desconocida)
let lastServer: number | null = null;
// Diferencia servidor - celular de la última sincronización (null = sin sincronizar)
let serverOffset: number | null = null;
let lastPersisted = 0;

/** Hora de servidor estimada ahora (null si nunca se sincronizó en esta ejecución). */
function serverNow(): number | null {
  return serverOffset === null ? null : Date.now() + serverOffset;
}

function persist(now: number) {
  lastPersisted = now;
  AsyncStorage.setItem(LAST_KEY, String(now)).catch(() => { /* se ignora */ });
  if (lastServer !== null) {
    AsyncStorage.setItem(LAST_SERVER_KEY, String(Math.round(lastServer))).catch(() => { /* se ignora */ });
  } else {
    AsyncStorage.removeItem(LAST_SERVER_KEY).catch(() => { /* se ignora */ });
  }
}

/** Marca la actividad "ahora" en los tres relojes. */
function markNow(): number {
  const now = Date.now();
  lastActivity = now;
  lastMono = monoNow();
  lastServer = serverNow();
  return now;
}

/** Registra actividad del usuario (toque, escritura). */
export function touchActivity(): void {
  // Si ya venció, un toque NO la revive: el próximo chequeo cierra la sesión
  if (isExpired()) return;
  const now = markNow();
  if (now - lastPersisted >= PERSIST_EVERY_MS) persist(now);
}

/** Guarda ya la última actividad (al pasar a segundo plano). */
export function flushActivity(): void {
  if (lastActivity > 0) persist(lastActivity);
}

/**
 * Lee la última actividad guardada (al abrir la app).
 * @param hasSession hay una sesión guardada: sin marca confiable se considera vencida
 */
export async function loadActivity(hasSession: boolean): Promise<void> {
  let raw: string | null = null;
  let rawServer: string | null = null;
  try {
    [raw, rawServer] = await Promise.all([AsyncStorage.getItem(LAST_KEY), AsyncStorage.getItem(LAST_SERVER_KEY)]);
  } catch { /* sin dato: se trata como ausente */ }
  lastActivity = parseSavedActivity(raw, Date.now(), hasSession);
  lastServer = parseSavedServerActivity(rawServer);
  // El reloj monotónico arranca de nuevo con la app: cuenta desde ahora; el
  // tiempo que la app estuvo cerrada lo miden el reloj del sistema y el del servidor.
  lastMono = monoNow();
}

/**
 * Guarda la diferencia servidor - celular medida ahora (o null si no hubo red).
 * Con null se conserva la anterior de esta ejecución, si la hay.
 */
export function setServerOffset(offset: number | null): void {
  if (offset === null || !Number.isFinite(offset)) return;
  serverOffset = offset;
}

/** Marca actividad "ahora" (al iniciar sesión) y la guarda. */
export function resetActivity(): void {
  persist(markNow());
}

/** ¿Pasaron más de 15 minutos desde la última actividad (o la marca no es confiable)? */
export function isExpired(now = Date.now()): boolean {
  return isExpiredAt({
    now,
    lastWall: lastActivity,
    monoNow: monoNow(),
    lastMono,
    serverNow: serverOffset === null ? null : now + serverOffset,
    lastServer,
  });
}

/** Borra la marca (al cerrar sesión). */
export function clearActivity(): void {
  lastServer = null;
  AsyncStorage.multiRemove([LAST_KEY, LAST_SERVER_KEY]).catch(() => { /* se ignora */ });
}
