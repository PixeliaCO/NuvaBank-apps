// =============================================================
// Global Bank · lib/kyc/useKyc.ts  (verificación de identidad, migración 51)
// Estado de la verificación del cliente, recargado cada vez que la pantalla
// vuelve a quedar al frente (p. ej. al regresar de enviar las fotos).
// Si el servidor aún no tiene la 51, kyc queda en null y no se muestra nada.
// =============================================================

import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import * as api from '../api';

export function useKyc(enabled: boolean = true) {
  const [kyc, setKyc] = useState<api.KycState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const n = ++seq.current;
    try {
      const k = await api.getMyVerification();
      if (n === seq.current) setKyc(k);
    } catch {
      // Un fallo al leer el estado no bloquea nada: se deja el último conocido
    } finally {
      if (n === seq.current) setLoaded(true);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    if (enabled) reload().catch(() => {});
    return undefined;
  }, [enabled, reload]));

  return { kyc, loaded, reload };
}
