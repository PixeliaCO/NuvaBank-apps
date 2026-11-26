// =============================================================
// Global Bank · lib/session/SessionProvider.tsx
// Estado de la sesión para toda la app:
//  - session: sesión de Supabase (o null). Se guarda CIFRADA (encryptedStorage).
//  - recovery: llegó un enlace de recuperación y falta la contraseña nueva.
//  - notice: aviso para mostrar en la pantalla de entrada (clave i18n),
//    p. ej. "cerramos tu sesión por inactividad".
//  - canRetryLink / retryLink: un enlace del correo falló por la red y se
//    puede reintentar (N2).
// También:
//  - procesa los enlaces profundos del correo (Linking) con api.handleAuthUrl;
//    si hay una sesión abierta pregunta antes de cerrarla (N3, diálogo nativo);
//  - cierra la sesión tras 15 minutos sin actividad, incluso al volver del
//    segundo plano o al abrir la app de nuevo, usando también la hora del
//    servidor cuando hay red (lib/session/inactivity, N5);
//  - Paso 8 (B-1): sin sesión (cierre, vencimiento o arranque sin sesión) borra
//    los PDF de comprobantes guardados en el caché (lib/receipts/pdfFiles);
//  - T2: carga (con sesión) las operaciones de dinero en duda guardadas
//    cifradas (lib/accounts/pendingStore); al cerrar sesión NO las borra del
//    disco (M-1: el reintento debe reutilizar la llave), solo de la memoria.
// =============================================================

import * as Linking from 'expo-linking';
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { Alert, AppState, StyleSheet, View } from 'react-native';

import * as api from '../api';
import { useI18n } from '../i18n';
import { pendingRequests } from '../accounts/pendingStore';
import { clearReceiptPdfs } from '../receipts/pdfFiles';
import {
  clearActivity, flushActivity, isExpired, loadActivity, resetActivity, setServerOffset, touchActivity,
} from './inactivity';

type SessionValue = {
  /** false mientras se lee la sesión guardada al abrir la app */
  ready: boolean;
  session: api.Session | null;
  recovery: boolean;
  /** Clave i18n de un aviso pendiente (o null) */
  notice: string | null;
  setNotice: (key: string | null) => void;
  /** Cierra la sesión; noticeKey se muestra luego en la pantalla de entrada */
  signOut: (noticeKey?: string) => Promise<void>;
  /** Se llama al guardar la contraseña nueva */
  finishRecovery: () => void;
  /** Hay un enlace del correo que falló por la red */
  canRetryLink: boolean;
  /** Reintenta ese enlace */
  retryLink: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

// Cada cuánto se revisa la inactividad con la app abierta
const CHECK_EVERY_MS = 30 * 1000;

/** Sincroniza la hora del servidor (N5). Sin red no cambia nada. */
async function syncServerTime(): Promise<void> {
  setServerOffset(await api.fetchServerOffset());
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<api.Session | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [canRetryLink, setCanRetryLink] = useState(false);
  const hadSession = useRef(false);
  // Hasta terminar el arranque se ignoran los eventos de Auth (el arranque
  // decide primero si la sesión guardada venció por inactividad)
  const booted = useRef(false);
  // Mientras se procesa un enlace del correo también se ignoran (el resultado
  // se aplica completo al final: sesión + recuperación, sin pasar por "inicio")
  const linkBusy = useRef(false);
  // Traducción vigente para el diálogo (sin volver a crear los efectos)
  const tRef = useRef(t);
  tRef.current = t;

  const signOut = useCallback(async (noticeKey?: string) => {
    await api.signOut();
    clearActivity();
    // B-1: comprobantes en PDF del caché (nunca lanza: el cierre sigue aunque falle)
    clearReceiptPdfs();
    // T2 / M-1: las operaciones en duda se quedan en el disco (cifradas, por
    // usuario, 24 h); solo se vacía la memoria y se podan las vencidas
    await pendingRequests.closeSession().catch(() => {});
    hadSession.current = false;
    setRecovery(false);
    setSession(null);
    if (noticeKey) setNotice(noticeKey);
  }, []);

  // B-1: también cuando la sesión se pierde por otro camino (token vencido,
  // arranque sin sesión) se borran los PDF que hubieran quedado
  useEffect(() => {
    if (!session) clearReceiptPdfs();
  }, [session]);

  // T2: operaciones de dinero en duda. Con sesión se cargan (descifradas) las
  // del usuario; sin sesión, una vez terminado el arranque (no antes: al abrir
  // la app la sesión empieza en null mientras se lee la guardada), solo se
  // vacía la memoria (M-1: el disco se queda para cuando ese usuario vuelva).
  const userId = session?.user?.id ?? null;
  useEffect(() => {
    if (userId) pendingRequests.load(userId).catch(() => {});
    else if (ready) pendingRequests.closeSession().catch(() => {});
  }, [userId, ready]);

  const finishRecovery = useCallback(() => {
    setRecovery(false);
    setNotice('session.passwordUpdated');
  }, []);

  /** Lee el estado ya actualizado del almacenamiento y lo aplica a la interfaz. */
  const applyFromStorage = useCallback(async (result: api.LinkResult) => {
    const next = await api.getSession();
    if (result === 'recovery' || result === 'session') {
      resetActivity();
      setNotice(null);
    } else if (result === 'error' || result === 'retry') {
      setNotice(api.consumeLinkError());
    }
    if (!next) clearActivity();
    hadSession.current = !!next;
    setSession(next);
    setRecovery(!!next && (result === 'recovery' || (await api.isRecoveryPending())));
    setCanRetryLink(api.hasRetryableLink());
  }, []);

  /**
   * N3: llegó un enlace con una sesión abierta. Se pregunta con un diálogo
   * nativo traducido. Cancelar: no pasa nada (la sesión sigue). Continuar:
   * se cierra la sesión y se pide un enlace nuevo (ver api.discardSessionForLink).
   */
  const askToDiscardSession = useCallback((url: string) => {
    const tr = tRef.current;
    Alert.alert(
      tr('session.linkDialogTitle'),
      tr('session.linkDialogBody'),
      [
        { text: tr('common.cancel'), style: 'cancel', onPress: () => { api.ignoreLink(url).catch(() => {}); } },
        {
          text: tr('session.linkDialogContinue'),
          style: 'destructive',
          onPress: () => {
            (async () => {
              linkBusy.current = true;
              try {
                await api.discardSessionForLink(url);
                await applyFromStorage('error');
              } finally {
                linkBusy.current = false;
              }
            })().catch(() => {});
          },
        },
      ],
      { cancelable: true, onDismiss: () => { api.ignoreLink(url).catch(() => {}); } },
    );
  }, [applyFromStorage]);

  /** Procesa un enlace (al abrir la app o con la app abierta). */
  const processLink = useCallback(async (url: string | null, retry = false) => {
    linkBusy.current = true;
    try {
      const result = retry ? await api.retryPendingLink() : await api.handleAuthUrl(url);
      if (result === 'none') return;
      if (result === 'confirmSignOut') {
        if (url) askToDiscardSession(url);
        return;
      }
      await applyFromStorage(result);
    } finally {
      linkBusy.current = false;
    }
  }, [applyFromStorage, askToDiscardSession]);

  const retryLink = useCallback(async () => {
    setCanRetryLink(false);
    await processLink(null, true);
  }, [processLink]);

  // ---------- Al abrir la app: sesión guardada, inactividad y enlace inicial ----------
  useEffect(() => {
    let alive = true;
    (async () => {
      // 1) Sesión guardada (cifrada) e inactividad: marca guardada + hora del servidor
      let saved = await api.getSession();
      await loadActivity(!!saved);
      if (saved) await syncServerTime();
      if (saved && isExpired()) {
        // Pasaron más de 15 minutos sin actividad (o la marca no es confiable)
        await api.signOut();
        clearActivity();
        saved = null;
        if (alive) setNotice('session.expiredInactivity');
      }
      if (!saved) await api.clearRecoveryPending();
      const rec = saved ? await api.isRecoveryPending() : false;
      if (alive) {
        hadSession.current = !!saved;
        setSession(saved);
        setRecovery(rec);
      }
      booted.current = true;
      if (alive) setReady(true);
      // 2) Si la app se abrió desde un enlace del correo, se procesa ahora
      //    (con sesión abierta, primero se pregunta: N3)
      const initial = await Linking.getInitialURL().catch(() => null);
      if (alive) await processLink(initial);
    })().catch(() => { booted.current = true; setReady(true); });
    return () => { alive = false; };
  }, [processLink]);

  // ---------- Cambios de sesión (inicio, cierre, renovación del token) ----------
  useEffect(() => {
    return api.onAuthChange((next) => {
      if (!booted.current || linkBusy.current) return;
      // Al pasar de "sin sesión" a "con sesión" la inactividad cuenta desde ahora
      if (next && !hadSession.current) resetActivity();
      hadSession.current = !!next;
      setSession(next);
      if (!next) setRecovery(false);
    });
  }, []);

  // ---------- Enlaces que llegan con la app ya abierta ----------
  useEffect(() => {
    const sub = Linking.addEventListener('url', (e) => { processLink(e.url).catch(() => {}); });
    return () => sub.remove();
  }, [processLink]);

  // ---------- Cierre por inactividad (15 minutos) ----------
  useEffect(() => {
    if (!session) return undefined;
    // Con sesión, se mide la hora del servidor para registrar la actividad también en ella (N5)
    syncServerTime().catch(() => {});
    const check = () => {
      if (isExpired()) signOut('session.expiredInactivity').catch(() => {});
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // Revisión inmediata con lo que se sabe y otra con la hora del servidor (N5)
        check();
        syncServerTime().then(check).catch(() => {});
      } else {
        flushActivity();
      }
    });
    return () => { clearInterval(timer); sub.remove(); };
  }, [session, signOut]);

  const value = useMemo<SessionValue>(
    () => ({ ready, session, recovery, notice, setNotice, signOut, finishRecovery, canRetryLink, retryLink }),
    [ready, session, recovery, notice, signOut, finishRecovery, canRetryLink, retryLink],
  );

  return (
    <SessionContext.Provider value={value}>
      {/* Cualquier toque en la app cuenta como actividad (no roba el toque) */}
      <View
        style={styles.fill}
        onStartShouldSetResponderCapture={() => { touchActivity(); return false; }}
      >
        {children}
      </View>
    </SessionContext.Provider>
  );
}

/** Hook: const { session, signOut, … } = useSession(); */
export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession debe usarse dentro de SessionProvider');
  return ctx;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
