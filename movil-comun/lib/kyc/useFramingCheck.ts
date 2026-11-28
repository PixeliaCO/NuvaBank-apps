// =============================================================
// GlobitiFib · lib/kyc/useFramingCheck.ts  (verificación de identidad: guía en vivo)
// Mientras la cámara está abierta, toma cada ~1 s una foto de prueba pequeña (sin
// sonido), la revisa con Google ML Kit en el celular (texto del documento o caras)
// y la borra enseguida. Devuelve el estado del encuadre (ver lib/kyc/framing.js).
// Nada sale del celular: las fotos de prueba no se suben ni se guardan.
//
// ML Kit es nativo: existe en el APK (y en la app de iPhone compilada), NO en Expo Go.
// Sin él, `available` es false y la pantalla funciona como antes, sin avisos.
// =============================================================

import FaceDetection from '@react-native-ml-kit/face-detection';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import type { CameraView } from 'expo-camera';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeModules } from 'react-native';

import { checkDocument, checkFace } from './framing';

export type FramingKind = 'doc' | 'face';
export type FramingStatus =
  | 'ok' | 'none' | 'outside' | 'far'
  | 'many' | 'left' | 'right' | 'up' | 'down' | 'closer' | 'farther';

/** ¿Este celular tiene el detector? (false en Expo Go) */
export function framingAvailable(kind: FramingKind): boolean {
  try {
    return kind === 'face' ? !!NativeModules.FaceDetection : !!NativeModules.TextRecognition;
  } catch {
    return false;
  }
}

const INTERVAL_MS = 900;

/**
 * @param cam    referencia a la cámara de la pantalla
 * @param kind   'doc' (frente o respaldo) o 'face' (selfie); null = sin revisar
 * @param active true solo con la cámara lista y sin foto tomada
 * @returns status (null mientras no hay resultado), available, y waitIdle() para
 *          esperar a que termine la foto de prueba antes de tomar la de verdad
 */
export function useFramingCheck(cam: React.RefObject<CameraView | null>, kind: FramingKind | null, active: boolean) {
  const available = kind ? framingAvailable(kind) : false;
  const [status, setStatus] = useState<FramingStatus | null>(null);
  const probe = useRef<Promise<void> | null>(null);
  const paused = useRef(false);

  useEffect(() => {
    setStatus(null);
    if (!kind || !active || !available) return undefined;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const once = async () => {
      const c = cam.current;
      if (!c || paused.current) return;
      let uri: string | undefined;
      try {
        const pic = await c.takePictureAsync({ quality: 0.25, imageType: 'jpg', shutterSound: false, exif: false });
        uri = pic?.uri;
        if (!uri || !alive) return;
        const img = { width: pic.width, height: pic.height };
        const next = kind === 'face'
          ? checkFace(await FaceDetection.detect(uri, { performanceMode: 'fast', minFaceSize: 0.15 }), img)
          : checkDocument((await TextRecognition.recognize(uri)).blocks, img);
        if (alive) setStatus(next as FramingStatus);
      } catch {
        // Una foto de prueba fallida no muestra nada nuevo; se reintenta en la siguiente
      } finally {
        if (uri) { try { new File(uri).delete(); } catch { /* ya no existe */ } }
      }
    };

    const loop = () => {
      if (!alive) return;
      probe.current = once().finally(() => {
        probe.current = null;
        if (alive) timer = setTimeout(loop, INTERVAL_MS);
      });
    };
    timer = setTimeout(loop, 400);
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [cam, kind, active, available]);

  /** Pausa las fotos de prueba y espera la que esté en curso (antes de la foto real). */
  const waitIdle = useCallback(async () => {
    paused.current = true;
    try { await probe.current; } catch { /* nada */ }
  }, []);
  const resume = useCallback(() => { paused.current = false; }, []);

  return { status, available, waitIdle, resume };
}
