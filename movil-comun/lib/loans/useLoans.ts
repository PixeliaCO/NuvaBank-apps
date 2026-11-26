// =============================================================
// Global Bank · lib/loans/useLoans.ts  (Paso 8.5)
// Carga de los créditos y de sus avisos para las pantallas (pestaña
// Créditos e Inicio). Se recarga cada vez que la pantalla vuelve a verse
// (useFocusEffect) y con "jalar para actualizar". Una secuencia descarta
// respuestas viejas. Si la sesión venció o el usuario quedó inactivo,
// BankProvider.handleError cierra la sesión.
// Sin reglas de dinero: solo lee lo que dice el servidor.
// =============================================================

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import * as api from '../api';
import { sortLoanNotices } from '../api/loanPayload.js';
import { useBank } from '../bank/BankProvider';

type State<T> = { status: 'loading' | 'ready' | 'error'; data: T; error: unknown };

/** Lista de créditos + avisos (pestaña Créditos). */
export function useLoans() {
  const bank = useBank();
  const [state, setState] = useState<State<{ loans: api.Loan[]; notices: api.LoanNotice[] }>>({
    status: 'loading', data: { loans: [], notices: [] }, error: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;

  const load = useCallback(async (mode: 'focus' | 'refresh' | 'retry') => {
    const my = ++seq.current;
    if (mode === 'retry') setState((s) => ({ ...s, status: 'loading', error: null }));
    if (mode === 'refresh') setRefreshing(true);
    try {
      const [loans, notices] = await Promise.all([
        api.listMyLoans(),
        api.listLoanNotices().catch(() => [] as api.LoanNotice[]),
      ]);
      if (my !== seq.current) return;
      setState({ status: 'ready', data: { loans, notices: sortLoanNotices(notices) as api.LoanNotice[] }, error: null });
    } catch (err) {
      if (await bankRef.current.handleError(err)) return;
      if (my !== seq.current) return;
      // Con datos ya cargados, un fallo al actualizar no los oculta
      setState((s) => (s.status === 'ready' ? { ...s, error: err } : { ...s, status: 'error', error: err }));
    } finally {
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load('focus').catch(() => {}); }, [load]));

  return {
    ...state,
    refreshing,
    refresh: () => load('refresh'),
    retry: () => load('retry'),
  };
}

/** Solo los avisos (tarjeta de Inicio). Best effort: si fallan, no se muestra nada. */
export function useLoanNotices(enabled: boolean) {
  const bank = useBank();
  const [notices, setNotices] = useState<api.LoanNotice[]>([]);
  const seq = useRef(0);
  const bankRef = useRef(bank);
  bankRef.current = bank;
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const my = ++seq.current;
    api.listLoanNotices()
      .then((n) => { if (my === seq.current) setNotices(sortLoanNotices(n) as api.LoanNotice[]); })
      .catch(async (err) => { await bankRef.current.handleError(err); });
  }, [enabled]));
  return notices;
}
