// =============================================================
// Global Bank · screens/ScanScreen.tsx  (ruta "/escanear", Paso 8.5)
// Escáner del QR verificable de los comprobantes (expo-camera).
//  - Solo se aceptan QR con EXACTAMENTE "globalbank://comprobante/<código>"
//    (parseReceiptQr). Cualquier otro (una página web, un texto, otro
//    esquema) se rechaza con un aviso y NUNCA se abre.
//  - Con uno válido se abre /comprobante/<código>: el servidor (get_receipt)
//    solo responde a las partes del movimiento; a cualquier otro le dice
//    "Comprobante no encontrado.", y eso es lo que se muestra.
//  - Permiso de cámara: se explica antes de pedirlo; si se niega, se ofrece
//    abrir los ajustes. La cámara solo se usa mientras esta pantalla está
//    abierta (no se guarda ninguna imagen).
// =============================================================

import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { LoadingState } from '../components/StateViews';
import { useI18n } from '../lib/i18n';
import { parseReceiptQr } from '../lib/receipts/receiptQr.js';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';

// Tiempo antes de aceptar otra lectura tras un QR rechazado (evita avisos repetidos)
const RETRY_MS = 2000;

export default function ScanScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [rejected, setRejected] = useState(false);
  const locked = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const onScanned = (res: BarcodeScanningResult) => {
    if (locked.current) return;
    locked.current = true;
    touchActivity();
    const code = parseReceiptQr(res?.data);
    if (code) {
      router.replace({ pathname: '/comprobante/[code]', params: { code } });
      return;
    }
    setRejected(true);
    timer.current = setTimeout(() => { locked.current = false; }, RETRY_MS);
  };

  let body;
  if (!permission) body = <LoadingState />;
  else if (!permission.granted) {
    body = (
      <>
        <Notice kind="info" title={t('scan.permissionTitle')} text={t('scan.permissionBody')} />
        <View style={styles.actions}>
          {permission.canAskAgain ? (
            <Button label={t('scan.allow')} onPress={() => { requestPermission().catch(() => {}); }} />
          ) : (
            <>
              <Notice kind="warn" text={t('scan.permissionDenied')} />
              <Button label={t('scan.openSettings')} onPress={() => { Linking.openSettings().catch(() => {}); }} />
            </>
          )}
          <Button label={t('common.cancel')} variant="secondary" onPress={done} />
        </View>
      </>
    );
  } else {
    body = (
      <>
        <Text style={styles.help}>{t('scan.help')}</Text>
        <View style={styles.frame} accessible accessibilityLabel={t('scan.cameraA11y')}>
          <CameraView
            style={styles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onScanned}
          />
        </View>
        {rejected ? <Notice kind="error" text={t('scan.invalid')} /> : null}
        <Notice kind="info" text={t('scan.privacy')} />
        <View style={styles.actions}>
          <Button label={t('common.cancel')} variant="secondary" onPress={done} />
        </View>
      </>
    );
  }

  return <AppScreen title={t('scan.title')} onBack={done}>{body}</AppScreen>;
}

const styles = StyleSheet.create({
  help: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, marginBottom: spacing.md, lineHeight: 20 },
  frame: {
    width: '100%', aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 3,
    borderColor: colors.primary, marginBottom: spacing.lg, backgroundColor: colors.text,
  },
  camera: { flex: 1 },
  actions: { gap: spacing.md },
});
