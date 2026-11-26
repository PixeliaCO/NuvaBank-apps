// =============================================================
// Global Bank · lib/block/useBlock.ts  (bloqueo y novedades, migración 52)
// Estado del bloqueo (mi_bloqueo): usuario bloqueado, cuentas bloqueadas con su
// motivo, solicitudes de desbloqueo y novedades sin leer. Se recarga cada vez que
// la pantalla vuelve a quedar al frente. Sin la 52 en el servidor: null (no se
// muestra nada y la app sigue como antes).
// =============================================================

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import * as api from '../api';

export function useBlock(enabled: boolean = true) {
  const [block, setBlock] = useState<api.BlockState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const n = ++seq.current;
    try {
      const b = await api.getMyBlock();
      if (n === seq.current) { setBlock(b); setError(null); }
    } catch (err) {
      if (n === seq.current) setError(err);
    } finally {
      if (n === seq.current) setLoaded(true);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (enabled) reload().catch(() => {});
    return undefined;
  }, [enabled, reload]));

  return { block, loaded, error, reload };
}
