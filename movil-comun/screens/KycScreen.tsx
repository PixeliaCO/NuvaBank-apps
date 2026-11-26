// =============================================================
// Global Bank · screens/KycScreen.tsx  (ruta "/verificar-identidad", migración 51)
// Verificación de identidad del cliente (módulo APARTE de los créditos):
//  1. Estado: pendiente, en revisión, aprobada o rechazada (con el motivo del banco).
//  2. Si puede enviar (pendiente o rechazada): toma con la cámara la foto del documento
//     por el FRENTE, por el RESPALDO y una SELFIE (cámara frontal), con vista previa y
//     "Tomar de nuevo".
//  3. "Enviar al banco": sube las 3 fotos al bucket PRIVADO de Supabase Storage
//     (<usuario>/<envío>/frente.jpg …) y llama enviar_verificacion, que revisa en el
//     servidor que estén las 3, su tipo y su peso. Queda "en revisión" hasta que el
//     banco la apruebe o la rechace desde el panel.
// Datos sensibles (Ley 1581): las fotos solo las ven el cliente y el banco; las copias
// temporales del celular se borran al enviar o al salir. Mientras se envía no se puede salir.
// =============================================================

import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Image, Linking, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import Button from '../components/Button';
import Notice from '../components/Notice';
import { LoadingState } from '../components/StateViews';
import { formatDateTime } from '../lib/accounts/dates';
import * as api from '../lib/api';
import { useBank } from '../lib/bank/BankProvider';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { useFramingCheck, type FramingStatus } from '../lib/kyc/useFramingCheck';
import { useKyc } from '../lib/kyc/useKyc';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon from '../components/Icon';

const PHOTOS: api.KycPhoto[] = ['frente', 'respaldo', 'selfie'];
type Step = 'intro' | api.KycPhoto | 'review';

// Guía de encuadre en vivo (solo con ML Kit: APK o app compilada, no Expo Go)
const FRAME_OK = colors.in;
const FRAME_BAD = '#E03131';
/** Clave del mensaje de la guía (kyc.framing.*) */
function framingKey(kind: api.KycPhoto, s: FramingStatus): string {
  if (kind !== 'selfie') return s;
  return s === 'ok' ? 'faceOk' : s === 'none' ? 'faceNone' : s;
}

/** Borra la copia temporal de una foto (no debe quedar en el celular). */
function forget(uri: string | undefined) {
  if (!uri) return;
  try { new File(uri).delete(); } catch { /* ya no existe */ }
}

export default function KycScreen() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { kyc, loaded, reload } = useKyc();
  const [permission, requestPermission] = useCameraPermissions();
  const [step, setStep] = useState<Step>('intro');
  const [shots, setShots] = useState<Partial<Record<api.KycPhoto, string>>>({});
  const [taking, setTaking] = useState(false);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const cam = useRef<CameraView | null>(null);
  // Un envío = una carpeta. Se reutiliza al reintentar; si se cambia una foto ya subida, carpeta nueva.
  const folder = useRef<string>(api.newVerificationFolder());
  const uploaded = useRef<Set<api.KycPhoto>>(new Set());
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  // Guía en vivo: documento (frente/respaldo) o cara (selfie) mientras la cámara está abierta
  const isPhotoStep = step === 'frente' || step === 'respaldo' || step === 'selfie';
  const framing = useFramingCheck(cam, isPhotoStep && !shots[step] ? (step === 'selfie' ? 'face' : 'doc') : null,
    ready && !taking && !!permission?.granted);

  // Al salir de la pantalla se borran las fotos temporales
  useEffect(() => () => { Object.values(shotsRef.current).forEach(forget); }, []);

  // Atrás de Android: bloqueado mientras se envía; en los pasos, vuelve al anterior
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sending) return true;
      if (step !== 'intro') { goBackStep(); return true; }
      return false;
    });
    return () => sub.remove();
  });

  const done = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const goBackStep = () => {
    if (sending) return;
    setError(null);
    if (step === 'intro') { done(); return; }
    if (step === 'review') { setStep('selfie'); return; }
    const i = PHOTOS.indexOf(step);
    setStep(i <= 0 ? 'intro' : PHOTOS[i - 1]);
  };

  const take = async () => {
    if (!cam.current || taking || step === 'intro' || step === 'review') return;
    touchActivity();
    setTaking(true);
    setError(null);
    try {
      // Espera a que termine la foto de prueba de la guía (la cámara toma una a la vez)
      await framing.waitIdle();
      const pic = await cam.current.takePictureAsync({ quality: 0.55, imageType: 'jpg', shutterSound: false, exif: false });
      if (!pic?.uri) throw new Error('sin foto');
      const kind = step;
      // Foto nueva de una que ya se había subido: el envío empieza en una carpeta nueva
      if (uploaded.current.has(kind)) { folder.current = api.newVerificationFolder(); uploaded.current = new Set(); }
      setShots((s) => { forget(s[kind]); return { ...s, [kind]: pic.uri }; });
    } catch {
      setError(t('kyc.takeError'));
    } finally {
      framing.resume();
      setTaking(false);
    }
  };

  const retake = (kind: api.KycPhoto) => {
    if (uploaded.current.has(kind)) { folder.current = api.newVerificationFolder(); uploaded.current = new Set(); }
    setShots((s) => { forget(s[kind]); const n = { ...s }; delete n[kind]; return n; });
    setReady(false);
    setStep(kind);
  };

  const next = () => {
    touchActivity();
    if (step === 'intro') { setStep('frente'); return; }
    if (step === 'review') return;
    const i = PHOTOS.indexOf(step);
    setReady(false);
    setStep(i >= PHOTOS.length - 1 ? 'review' : PHOTOS[i + 1]);
  };

  const send = async () => {
    if (sending || !kyc || !bank.profile) return;
    touchActivity();
    setSending(true);
    setError(null);
    try {
      for (const [i, kind] of PHOTOS.entries()) {
        if (uploaded.current.has(kind)) continue;
        const uri = shots[kind];
        if (!uri) { setStep(kind); throw new Error('falta'); }
        setProgress(t('kyc.uploading', { n: i + 1, total: PHOTOS.length }));
        await api.uploadVerificationPhoto({ bucket: kyc.bucket, userId: bank.profile.id, folder: folder.current, kind, uri });
        uploaded.current.add(kind);
      }
      setProgress(t('kyc.submitting'));
      await api.submitVerification(folder.current);
      Object.values(shots).forEach(forget);
      setShots({});
      setSent(true);
      await reload();
    } catch (err) {
      setError(err instanceof Error && err.message === 'falta' ? t('kyc.missingPhoto') : errorText(err, t));
    } finally {
      setSending(false);
      setProgress('');
    }
  };

  // ---------- Vistas ----------
  const statusBox = kyc ? (
    <View style={[styles.status, styles[`st_${kyc.status}`]]} accessible accessibilityRole="text">
      <View style={styles.statusIcon} importantForAccessibility="no-hide-descendants">
        <Icon name={({ pendiente: 'id', en_revision: 'clock', aprobada: 'check', rechazada: 'alert' } as const)[kyc.status]} color={colors.primary} size={30} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.statusLabel}>{t('kyc.statusLabel')}</Text>
        <Text style={styles.statusValue}>{t(`kyc.status.${kyc.status}`)}</Text>
        <Text style={styles.statusText}>{t(`kyc.statusBody.${kyc.status}`)}</Text>
        {kyc.last?.submittedAt ? <Text style={styles.meta}>{t('kyc.sentAt', { date: formatDateTime(kyc.last.submittedAt, lang) })}</Text> : null}
        {kyc.last?.reviewedAt ? <Text style={styles.meta}>{t('kyc.reviewedAt', { date: formatDateTime(kyc.last.reviewedAt, lang) })}</Text> : null}
        {kyc.status === 'rechazada' && kyc.last?.rejectReason ? (
          <Text style={styles.reason}>{t('kyc.reasonLabel')}: {kyc.last.rejectReason}</Text>
        ) : null}
      </View>
    </View>
  ) : null;

  let body;
  if (!loaded) body = <LoadingState />;
  else if (!kyc) body = <Notice kind="info" text={t('kyc.unavailable')} />;
  else if (sent && kyc.status === 'en_revision') {
    body = (
      <>
        {statusBox}
        <Notice kind="success" title={t('kyc.sentTitle')} text={t('kyc.sentBody')} />
        <Button label={t('kyc.backHome')} onPress={() => router.replace('/')} />
      </>
    );
  } else if (!kyc.canSubmit) {
    body = (
      <>
        {statusBox}
        <Button label={t('common.close')} variant="secondary" onPress={done} />
      </>
    );
  } else if (step === 'intro') {
    body = (
      <>
        {statusBox}
        <Text style={styles.h2} accessibilityRole="header">{t('kyc.introTitle')}</Text>
        {PHOTOS.map((k, i) => (
          <View key={k} style={styles.introRow}>
            <View style={styles.introNum}><Text style={styles.introNumText}>{i + 1}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.introName}>{t(`kyc.photo.${k}`)}</Text>
              <Text style={styles.introHint}>{t(`kyc.photoHint.${k}`)}</Text>
            </View>
          </View>
        ))}
        <Notice kind="info" title={t('kyc.tipsTitle')} text={t('kyc.tips')} />
        <Notice kind="info" title={t('kyc.privacyTitle')} text={t('kyc.privacy')} />
        <Button label={t('kyc.start')} onPress={next} />
      </>
    );
  } else if (step === 'review') {
    body = (
      <>
        <Text style={styles.h2} accessibilityRole="header">{t('kyc.reviewTitle')}</Text>
        <Text style={styles.help}>{t('kyc.reviewHelp')}</Text>
        <View style={styles.thumbs}>
          {PHOTOS.map((k) => (
            <View key={k} style={styles.thumbBox}>
              {shots[k] ? <Image source={{ uri: shots[k] }} style={styles.thumb} accessibilityLabel={t(`kyc.photo.${k}`)} /> : <View style={styles.thumb} />}
              <Text style={styles.thumbLabel} numberOfLines={1}>{t(`kyc.photoShort.${k}`)}</Text>
              <Button label={t('kyc.retake')} variant="link" disabled={sending} onPress={() => retake(k)} />
            </View>
          ))}
        </View>
        {error ? <Notice kind="error" text={error} /> : null}
        {sending ? <Text style={styles.progress} accessibilityLiveRegion="polite">{progress}</Text> : null}
        <Button label={t('kyc.send')} loading={sending} loadingLabel={t('kyc.sending')} onPress={() => { send().catch(() => {}); }} />
        <Button label={t('common.back')} variant="secondary" disabled={sending} onPress={goBackStep} />
      </>
    );
  } else {
    // Paso de una foto: permiso → cámara → vista previa
    const kind = step;
    const n = PHOTOS.indexOf(kind) + 1;
    const header = (
      <>
        <Text style={styles.stepCount}>{t('kyc.stepOf', { n, total: PHOTOS.length })}</Text>
        <Text style={styles.h2} accessibilityRole="header">{t(`kyc.photo.${kind}`)}</Text>
        <Text style={styles.help}>{t(`kyc.photoHint.${kind}`)}</Text>
      </>
    );
    if (!permission) body = <LoadingState />;
    else if (!permission.granted) {
      body = (
        <>
          {header}
          <Notice kind="info" title={t('kyc.permissionTitle')} text={t('kyc.permissionBody')} />
          {permission.canAskAgain ? (
            <Button label={t('scan.allow')} onPress={() => { requestPermission().catch(() => {}); }} />
          ) : (
            <>
              <Notice kind="warn" text={t('scan.permissionDenied')} />
              <Button label={t('scan.openSettings')} onPress={() => { Linking.openSettings().catch(() => {}); }} />
            </>
          )}
          <Button label={t('common.back')} variant="secondary" onPress={goBackStep} />
        </>
      );
    } else if (shots[kind]) {
      body = (
        <>
          {header}
          <View style={[styles.frame, kind === 'selfie' && styles.frameSelfie]}>
            <Image source={{ uri: shots[kind] }} style={styles.preview} resizeMode="cover" accessibilityLabel={t('kyc.previewA11y')} />
          </View>
          <Text style={styles.help}>{t('kyc.previewHelp')}</Text>
          <Button label={t('kyc.usePhoto')} onPress={next} />
          <Button label={t('kyc.retake')} variant="secondary" onPress={() => retake(kind)} />
        </>
      );
    } else {
      // Verde si el encuadre está bien, rojo si no; sin detector (Expo Go), como siempre
      const fs = framing.available ? framing.status : null;
      const tone = fs == null ? null : fs === 'ok' ? FRAME_OK : FRAME_BAD;
      body = (
        <>
          {header}
          <View style={[styles.frame, kind === 'selfie' && styles.frameSelfie, tone ? { borderColor: tone } : null]}
            accessible accessibilityLabel={t('kyc.cameraA11y')}>
            <CameraView ref={cam} style={styles.camera} facing={kind === 'selfie' ? 'front' : 'back'}
              onCameraReady={() => setReady(true)} />
            {/* Guía: rectángulo para el documento u óvalo para la cara */}
            <View pointerEvents="none" style={[kind === 'selfie' ? styles.guideFace : styles.guideDoc,
              tone ? { borderColor: tone, borderWidth: 3 } : null]} />
          </View>
          {fs ? (
            <Text style={[styles.framingHint, { color: tone ?? colors.text }]} accessibilityLiveRegion="polite">
              {t(`kyc.framing.${framingKey(kind, fs)}`)}
            </Text>
          ) : null}
          {error ? <Notice kind="error" text={error} /> : null}
          <Button label={t('kyc.take')} loading={taking} disabled={!ready} onPress={() => { take().catch(() => {}); }} />
          <Button label={t('common.back')} variant="secondary" onPress={goBackStep} />
        </>
      );
    }
  }

  return (
    <AppScreen title={t('kyc.title')} onBack={sending ? undefined : goBackStep}>
      <View style={styles.wrap}>{body}</View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  status: { flexDirection: 'row', gap: spacing.md, borderWidth: 1.5, borderRadius: radius.lg, padding: spacing.lg },
  st_pendiente: { backgroundColor: colors.warnBg, borderColor: '#E8B04A' },
  st_en_revision: { backgroundColor: colors.primary50, borderColor: '#C9D8F0' },
  st_aprobada: { backgroundColor: colors.inBg, borderColor: colors.inBorder },
  st_rechazada: { backgroundColor: colors.outBg, borderColor: colors.outBorder },
  statusIcon: { paddingTop: 3 },
  statusLabel: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.muted, textTransform: 'uppercase', letterSpacing: 1 },
  statusValue: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, marginBottom: 2 },
  statusText: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
  meta: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: spacing.xs },
  reason: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.outText, marginTop: spacing.sm, lineHeight: 20 },
  h2: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  help: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
  stepCount: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.primary, textTransform: 'uppercase', letterSpacing: 1 },
  introRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'center', backgroundColor: colors.white,
    borderWidth: 1, borderColor: '#DDE3EC', borderRadius: radius.md, padding: spacing.md },
  introNum: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  introNumText: { color: colors.white, fontFamily: fonts.bold, fontSize: font.small },
  introName: { fontSize: font.body, fontFamily: fonts.semibold, color: colors.text },
  introHint: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, lineHeight: 18 },
  frame: { width: '100%', aspectRatio: 1.4, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 3,
    borderColor: colors.primary, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  frameSelfie: { aspectRatio: 0.85 },
  camera: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  preview: { width: '100%', height: '100%' },
  guideDoc: { width: '86%', aspectRatio: 1.586, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 12, borderStyle: 'dashed' },
  guideFace: { width: '62%', aspectRatio: 0.78, borderWidth: 2, borderColor: 'rgba(255,255,255,0.9)', borderRadius: 999, borderStyle: 'dashed' },
  framingHint: { fontSize: font.body, fontFamily: fonts.bold, textAlign: 'center', lineHeight: 22 },
  thumbs: { flexDirection: 'row', gap: spacing.sm },
  thumbBox: { flex: 1, alignItems: 'center' },
  thumb: { width: '100%', aspectRatio: 0.8, borderRadius: radius.md, backgroundColor: '#DDE3EC' },
  thumbLabel: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.text, marginTop: spacing.xs },
  progress: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.primary, textAlign: 'center' },
});
