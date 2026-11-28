// =============================================================
// GlobitiFib · lib/updates/useAutoUpdate.ts  (24 nov 2026)
// Actualización automática (EAS Update): al abrir la app y cada vez que vuelve a
// primer plano, busca una versión publicada; si hay, la descarga y recarga la app en
// ese momento. Así no hace falta abrirla dos veces.
// - No hace nada en desarrollo ni en Expo Go (Updates.isEnabled = false).
// - Sin red o con error: sigue con la versión que tiene (no molesta al cliente).
// - Al volver a primer plano revisa como máximo cada 2 minutos.
// - La sesión está guardada cifrada: recargar no la cierra.
// =============================================================

import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

const MIN_GAP_MS = 2 * 60 * 1000;

export function useAutoUpdate() {
  const busy = useRef(false);
  const last = useRef(0);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return undefined;
    const check = async () => {
      if (busy.current || Date.now() - last.current < MIN_GAP_MS) return;
      busy.current = true;
      last.current = Date.now();
      try {
        const res = await Updates.checkForUpdateAsync();
        if (!res.isAvailable) return;
        const got = await Updates.fetchUpdateAsync();
        if (got.isNew) await Updates.reloadAsync();
      } catch {
        // Sin red o error del servidor de Expo: se intenta en la próxima apertura
      } finally {
        busy.current = false;
      }
    };
    check().catch(() => {});
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check().catch(() => {}); });
    return () => sub.remove();
  }, []);
}
