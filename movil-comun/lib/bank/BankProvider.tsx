// =============================================================
// Global Bank · lib/bank/BankProvider.tsx  (Paso 6)
// Datos del cliente con sesión para todas las pantallas internas:
// perfil, cuentas y reglas públicas (máximo de cuentas, banco abierto).
//
//  - Solo carga si hay sesión normal (no de recuperación).
//  - Verifica SIEMPRE primero el perfil: si el usuario no está activo o no
//    es cliente (p. ej. el administrador), cierra la sesión con un aviso y
//    NO lee cuentas (RLS le dejaría ver todas al admin).
//  - B5 (revisión del Paso 5): la verificación se repite al volver a primer
//    plano y cuando una RPC responde "Tu usuario está inactivo".
//  - Saldo en vivo con Supabase Realtime (api.subscribeMyAccounts); al
//    salir o cerrar sesión la suscripción se cancela. Respaldo: recarga al
//    volver a primer plano, al reconectar Realtime y "jalar para actualizar".
//  - Ninguna regla de dinero vive aquí: solo se leen datos del servidor.
// =============================================================

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import * as api from '../api';
import { AppError } from '../errors';
import { isExpired } from '../session/inactivity';
import { useSession } from '../session/SessionProvider';

// 52: 'blocked' = usuario BLOQUEADO por el banco: la app solo muestra su bloqueo y "Contactar a Global Bank"
type Status = 'idle' | 'loading' | 'ready' | 'error' | 'blocked';

type Data = {
  status: Status;
  /** Último error (con datos ya cargados se muestra como aviso, sin ocultarlos) */
  error: unknown;
  profile: api.MyProfile | null;
  accounts: api.Account[];
  rules: api.BankRules | null;
};

type BankValue = Data & {
  /** Recargando por "jalar para actualizar" */
  refreshing: boolean;
  /** Realtime conectado (saldo en vivo) */
  live: boolean;
  /** Reintentar después de un error (muestra "Cargando" si aún no hay datos) */
  reload: () => Promise<void>;
  /** "Jalar para actualizar" */
  refresh: () => Promise<void>;
  /** Recarga sin indicador (p. ej. después de abrir una cuenta o cambiar el alias) */
  refreshSilently: () => Promise<void>;
  /**
   * Revisa un error de una RPC o lectura: si la sesión venció o el usuario
   * quedó inactivo, cierra la sesión con el aviso correcto y devuelve true
   * (la pantalla no debe mostrar nada más). Si no, false.
   */
  handleError: (err: unknown) => Promise<boolean>;
};

const EMPTY: Data = { status: 'idle', error: null, profile: null, accounts: [], rules: null };

const BankContext = createContext<BankValue | null>(null);

// Varios cambios seguidos (p. ej. los dos asientos de una transferencia) se
// juntan en una sola recarga
const REALTIME_DEBOUNCE_MS = 400;

export function BankProvider({ children }: { children: ReactNode }) {
  const { session, recovery, signOut } = useSession();
  // Usuario con sesión normal (la de recuperación solo sirve para la contraseña nueva)
  const uid = session && !recovery ? session.user.id : null;

  const [data, setData] = useState<Data>(EMPTY);
  const [refreshing, setRefreshing] = useState(false);
  const [live, setLive] = useState(false);
  // Cambia con cada sesión: las respuestas de una sesión anterior se descartan
  const generation = useRef(0);
  // Evita cerrar la sesión dos veces (y que un segundo aviso tape al primero)
  const leaving = useRef(false);

  const quit = useCallback(async (noticeKey: string) => {
    if (leaving.current) return;
    leaving.current = true;
    await signOut(noticeKey);
  }, [signOut]);

  const handleError = useCallback(async (err: unknown) => {
    // Si venció la inactividad, SessionProvider cierra con su propio aviso
    if (leaving.current || isExpired()) return true;
    if (err instanceof AppError) {
      if (err.code === 'AUTH') { await quit('session.expired'); return true; }
      // 52: ya no se cierra la sesión: pasa a "modo bloqueado" (el servidor sigue cerrando todo lo demás)
      if (err.key === 'errors.userInactive') { setData((d) => ({ ...d, status: 'blocked', error: null, accounts: [], rules: null })); return true; }
    }
    return false;
  }, [quit]);

  const fetchAll = useCallback(async (showLoading: boolean) => {
    const gen = generation.current;
    if (showLoading) {
      setData((d) => (d.status === 'ready' ? { ...d, error: null } : { ...d, status: 'loading', error: null }));
    }
    try {
      // 1) Perfil primero: solo un cliente activo ve sus datos (B5)
      const profile = await api.getMyProfile();
      if (gen !== generation.current) return;
      if (!profile) { await quit('session.inactiveUser'); return; }
      if (profile.role !== 'client') { await quit('session.adminUser'); return; }
      // 52: usuario bloqueado → "modo bloqueado" (sin cuentas ni reglas; RLS tampoco se las muestra)
      if (!profile.active) { setData({ status: 'blocked', error: null, profile, accounts: [], rules: null }); return; }
      // 2) Códigos de retiro vencidos: su dinero vuelve antes de leer los saldos (migración 19; best effort)
      await api.expireMyWithdrawalCodes();
      if (gen !== generation.current) return;
      // 3) Cuentas y reglas (si las reglas fallan, la app sigue sin el máximo)
      const [accounts, rules] = await Promise.all([
        api.listMyAccounts(),
        api.getBankRules().catch(() => null),
      ]);
      if (gen !== generation.current) return;
      setData({ status: 'ready', error: null, profile, accounts, rules });
    } catch (err) {
      if (gen !== generation.current) return;
      if (await handleError(err)) return;
      setData((d) => (d.status === 'ready' ? { ...d, error: err } : { ...d, status: 'error', error: err }));
    }
  }, [handleError, quit]);

  // Referencia a la versión vigente (los efectos de abajo dependen solo del usuario)
  const fetchRef = useRef(fetchAll);
  fetchRef.current = fetchAll;

  // ---------- Al iniciar sesión: carga, Realtime y vuelta a primer plano ----------
  useEffect(() => {
    generation.current += 1;
    leaving.current = false;
    setData(EMPTY);
    setLive(false);
    setRefreshing(false);
    if (!uid) return undefined;

    fetchRef.current(true).catch(() => {});

    let timer: ReturnType<typeof setTimeout> | null = null;
    let wasLive = false;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { fetchRef.current(false).catch(() => {}); }, REALTIME_DEBOUNCE_MS);
    };
    const unsubscribe = api.subscribeMyAccounts(uid, schedule, (isLive) => {
      setLive(isLive);
      // Al reconectar se recarga por si llegó algo mientras estaba caído
      if (isLive && !wasLive) schedule();
      wasLive = isLive;
    });

    const appSub = AppState.addEventListener('change', (state) => {
      // B5: al volver a primer plano se verifica rol y estado y se recargan los saldos
      if (state === 'active' && !isExpired()) fetchRef.current(false).catch(() => {});
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
      appSub.remove();
    };
  }, [uid]);

  const reload = useCallback(() => fetchAll(true), [fetchAll]);
  const refreshSilently = useCallback(() => fetchAll(false), [fetchAll]);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchAll(false);
    } finally {
      setRefreshing(false);
    }
  }, [fetchAll]);

  const value = useMemo<BankValue>(
    () => ({ ...data, refreshing, live, reload, refresh, refreshSilently, handleError }),
    [data, refreshing, live, reload, refresh, refreshSilently, handleError],
  );
  return <BankContext.Provider value={value}>{children}</BankContext.Provider>;
}

/** Hook: const { status, accounts, profile, refresh, … } = useBank(); */
export function useBank(): BankValue {
  const ctx = useContext(BankContext);
  if (!ctx) throw new Error('useBank debe usarse dentro de BankProvider');
  return ctx;
}
