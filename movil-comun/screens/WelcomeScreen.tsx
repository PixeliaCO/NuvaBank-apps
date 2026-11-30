// =============================================================
// GlobitiFib · screens/WelcomeScreen.tsx  (ruta "/ingresar", pantalla de entrada)
// Bienvenida e inicio de sesión en una sola pantalla, con identidad PROPIA
// de GlobitiFib (logo "G", paleta del proyecto, textos en locales/).
// Composición:
//  - Fondo en dos bloques: arriba azul #255CB1 (logo "G" blanco y debajo
//    "GLOBITIFIB", centrados) y abajo negro azulado #080911.
//  - Recuadro #101222 (esquinas casi rectas, contorno #565D70) montado sobre la
//    división: nombre de usuario (con ícono de biometría DESHABILITADO a la derecha de la
//    línea), contraseña con "Mostrar / Ocultar", "Recuérdame" (solo el usuario,
//    en expo-secure-store), biometría deshabilitada ("Próximamente"), botón
//    "Ingresar" y "¿Olvidaste tu contraseña?".
//  - Sobre el fondo oscuro: Inscribirse (registro); "…" (Más opciones)
//    despliega dos espacios reservados VACÍOS y Accesibilidad (ahí está el
//    selector de idioma). Sin "Abrir una cuenta" (llevaba al mismo registro),
//    "Privacidad" ni "Términos de uso" (pedido del cliente, 22 nov 2026).
//  - Sin aviso de simulación (pedido de la usuaria, 24 nov 2026).
// El ingreso usa el mismo lib/api.signIn (mensajes neutros y traducidos).
//
// Colores: paleta "entry" de theme/index.ts (elegida por el cliente).
// Contraste (WCAG AA, calculado): blanco sobre #255CB1 6,5:1; texto blanco del
// botón #3474D3 4,6:1. Sobre #101222: enlaces #93C3F5 9,6:1, guías #B9BEDC
// 10,7:1, casillas #EDEEF6 16,9:1, error #FF9B9B 8,9:1. Sobre #080911: #93C3F5
// 10,3:1 y #B9BEDC 11,5:1. Líneas y bordes de casillas #626A9B: 3,6:1.
// =============================================================

import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View, type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { looksLikeUsername, normUsername, validateEmail } from '../../shared/validation.js';
import Button from '../components/Button';
import Checkbox from '../components/Checkbox';
import Logo from '../components/Logo';
import { NavyArc } from '../components/Gold';
import Notice from '../components/Notice';
import UnderlineField, { DARK } from '../components/UnderlineField';
import * as api from '../lib/api';
import { AppError, errorText, translateMessage } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { forgetUser, loadRememberedUser, rememberUser } from '../lib/session/rememberUser';
import { useSession } from '../lib/session/SessionProvider';
import { colors, entry, entryType, font, fonts, spacing, TOUCH_MIN } from '../theme';
import SimulatorNote from '../components/SimulatorNote';

// Paleta de las pantallas de acceso (elegida por el cliente; ver theme/index.ts, "entry")
const TOP_BG = entry.topBg;          // fondo superior #255CB1
const CARD_BG = entry.panel;         // recuadro del formulario #101222
const CARD_BORDER = entry.panelBorder; // contorno del recuadro #565D70
const DARK_BG = entry.bottomBg;      // fondo inferior #080911
// Cuánto se monta el recuadro sobre el bloque azul
const OVERLAP = 90;
// El azul termina estos puntos antes del borde inferior del recuadro (casi al final de "¿Olvidaste tu usuario?")
const BLUE_UNDER_END = 14;
// Ancho máximo del recuadro de ingreso (más chico que el resto del contenido)
const CARD_MAX = 380;
// Ancho máximo del contenido en pantallas grandes
const MAX_WIDTH = 420;

/**
 * Enlace de texto en azul claro, con área táctil de 44 o más.
 * kind: "forgot" = ¿Olvidaste tu contraseña? (Open Sans Semibold 22, sin subrayar);
 * "main" = Inscribirse (Regular 21, subrayado);
 * "footer" = Accesibilidad (Regular 18, subrayado).
 */
function TextLink({ label, onPress, kind = 'footer' }: {
  label: string; onPress: () => void; kind?: 'forgot' | 'main' | 'footer';
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={[styles.linkText, kind === 'forgot' ? styles.linkForgot : kind === 'main' ? styles.linkMain : styles.linkFooter]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Espacio reservado: el cliente lo llenará después. Sin contenido visible y
 * oculto para los lectores de pantalla (no se anuncian cajas vacías).
 */
function ReservedSpace({ bordered = false }: { bordered?: boolean }) {
  return (
    <View
      style={[styles.reserved, bordered && styles.reservedBordered]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

export default function WelcomeScreen() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const { notice, setNotice, canRetryLink, retryLink } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  // Se guarda el error (no el texto) para traducirlo si cambia el idioma
  const [formError, setFormError] = useState<unknown>(null);
  // 55: bloqueo temporal (15 min) con cuenta regresiva
  const [lockUntil, setLockUntil] = useState<number | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!lockUntil) return;
    const id = setInterval(() => {
      if (Date.now() >= lockUntil) { setLockUntil(null); setFormError(null); } else setTick((n) => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [lockUntil]);
  const lockLeft = lockUntil ? Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000)) : 0;
  const lockText = lockLeft ? t('errors.loginLockedCountdown', { time: `${Math.floor(lockLeft / 60)}:${String(lockLeft % 60).padStart(2, '0')}` }) : '';
  const [busy, setBusy] = useState(false);
  // "…" Más opciones: desplegado u oculto
  const [moreOpen, setMoreOpen] = useState(false);
  // Alto del fondo azul (se ajusta al medir el recuadro de ingreso)
  const [blueHeight, setBlueHeight] = useState(460);
  const sending = useRef(false);   // evita el doble envío aunque se toque dos veces muy rápido
  const passwordRef = useRef<TextInputInstance>(null);

  // Usuario recordado ("Recuérdame"): si existe, se llena y la casilla queda marcada
  useEffect(() => {
    let alive = true;
    loadRememberedUser().then((saved) => {
      if (alive && saved) {
        setUsername((cur) => cur || saved);
        setRemember(true);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Inicio de sesión SOLO con nombre de usuario (decisión del cliente, V2.4.0).
  // La forma del usuario es una regla pública: avisarla no revela nada. Si no
  // entra, el mensaje es siempre el mismo (no dice si el usuario existe).
  const submit = async () => {
    if (sending.current) return;
    // Usuario o correo (30 nov 2026): con "@" se revisa como correo
    const isEmail = username.includes('@');
    const eUser = !normUsername(username) ? '@login.usernameRequired'
      : isEmail ? (validateEmail(username) ? '@login.emailInvalid' : '')
      : looksLikeUsername(username) ? '' : '@login.usernameInvalid';
    const ePass = password ? '' : '@login.passwordRequired';
    setErrors({ username: eUser, password: ePass });
    setFormError(null);
    if (eUser || ePass) return;

    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await api.signIn(username, password);
      // Solo el usuario, y solo si la casilla está marcada; si no, se borra
      if (remember) await rememberUser(username); else await forgetUser();
      // Con la sesión abierta, Stack.Protected cambia a "inicio"
    } catch (err) {
      // Correo sin verificar: a la pantalla del código (se reenvía uno nuevo allí)
      if (err instanceof AppError && err.key === 'errors.emailNotConfirmed' && err.params?.email) {
        setBusy(false);
        sending.current = false;
        router.push({ pathname: '/verificar-correo', params: { correo: err.params.email, reenviar: '1' } });
        return;
      }
      const secs = err instanceof AppError && /^errors\.loginLocked/.test(err.key) ? Number(err.params?.seconds) : NaN;
      setLockUntil(Number.isFinite(secs) && secs > 0 ? Date.now() + secs * 1000 : null);
      setFormError(err);
      setBusy(false);
      sending.current = false;
    }
  };

  // Errores de validation.js (en español) o propios con "@clave"
  const show = (msg?: string) => (!msg ? '' : msg.startsWith('@') ? t(msg.slice(1)) : translateMessage(msg, t));

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {/* Zona segura superior en el azul del bloque de arriba */}
      <View style={[styles.topInset, { height: insets.top }]} />
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.scroll, { paddingBottom: spacing.xl + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          {/* Fondo azul: cubre el logo y baja detrás del recuadro hasta casi el final de
              "¿Olvidaste tu usuario?" (se mide el recuadro; pedido del cliente, 17 nov 2026) */}
          <View style={styles.hero}>
          <View style={[styles.blueBg, { height: blueHeight }]} importantForAccessibility="no-hide-descendants">
            <NavyArc />
          </View>
          {/* ---------- Bloque azul: logo y nombre centrados ---------- */}
          <View style={styles.blueBlock}>
            <View
              style={styles.brand}
              accessible
              accessibilityRole="header"
              accessibilityLabel={t('common.appName')}
            >
              <Logo size={58} showName={false} inverted />
              <Text style={styles.brandText} importantForAccessibility="no">
                Globiti<Text style={styles.brandGold}>Fib</Text>
              </Text>
              <Text style={styles.tagline} importantForAccessibility="no">{t('entry.tagline')}</Text>
              <View style={styles.simWrap}><SimulatorNote tone="dark" /></View>
            </View>
          </View>

          {/* ---------- Recuadro "montado" sobre la división azul / oscuro ---------- */}
          <View
            style={[styles.inner, styles.cardWrap]}
            onLayout={(e) => {
              const { y, height } = e.nativeEvent.layout;
              setBlueHeight(Math.max(0, y + height - BLUE_UNDER_END));
            }}
          >
            <View style={styles.card}>
              {notice ? <Notice kind="info" text={t(notice)} /> : null}
              {/* Un enlace del correo falló por la red; se puede reintentar */}
              {canRetryLink ? (
                <View style={styles.retry}>
                  <Button label={t('common.retry')} variant="secondary" onPress={() => { retryLink().catch(() => {}); }} />
                </View>
              ) : null}
              <Notice kind="error" text={lockText || (formError ? errorText(formError, t) : '')} />

              <UnderlineField
                label={t('entry.usernamePlaceholder')}
                value={username}
                onChangeText={setUsername}
                error={show(errors.username)}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="username"
                textContentType="username"
                keyboardType="email-address"
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                maxLength={254}
              />
              <UnderlineField
                ref={passwordRef}
                label={t('entry.passwordPlaceholder')}
                value={password}
                onChangeText={setPassword}
                error={show(errors.password)}
                password
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={submit}
                maxLength={72}
              />

              <Checkbox
                tone="dark"
                label={t('entry.remember')}
                checked={remember}
                onChange={setRemember}
              />
              {/* La huella / Face ID llegará en una versión nueva de la tienda (necesita un módulo nativo);
                  no se muestra deshabilitada: las tiendas rechazan funciones "próximamente". */}

              <View style={styles.actions}>
                <Button square label={t('entry.submit')} loadingLabel={t('entry.submitting')} loading={busy} onPress={submit} />
                <TextLink kind="forgot" label={t('entry.forgot')} onPress={() => router.push('/recuperar')} />
                {/* V2.13.0 (33): "¿Olvidaste tu usuario?" */}
                <TextLink kind="forgot" label={t('entry.forgotUsername')} onPress={() => router.push({ pathname: '/recuperar', params: { modo: 'usuario' } })} />
              </View>
            </View>
          </View>
          </View>

          {/* ---------- Enlaces sobre el fondo oscuro ---------- */}
          <View style={[styles.inner, styles.links]} accessibilityLabel={t('entry.linksLabel')}>
            <TextLink kind="main" label={t('entry.enroll')} onPress={() => router.push('/registro')} />
          </View>

          {/* ---------- "…" Más opciones: despliega / oculta ---------- */}
          <View style={styles.inner}>
            <Pressable
              onPress={() => setMoreOpen((o) => !o)}
              accessibilityRole="button"
              accessibilityLabel={t('entry.moreOptions')}
              accessibilityState={{ expanded: moreOpen }}
              style={({ pressed }) => [styles.more, pressed && styles.pressed]}
            >
              <View style={styles.dots} importantForAccessibility="no-hide-descendants">
                <View style={styles.dot} />
                <View style={styles.dot} />
                <View style={styles.dot} />
              </View>
            </Pressable>

            {moreOpen ? (
              <View style={styles.moreBody}>
                {/* Espacio reservado 1 (ancho completo, bloque de texto): lo llenará el cliente */}
                <ReservedSpace />
                {/* Espacio reservado 2 (con borde): lo llenará el cliente */}
                <ReservedSpace bordered />
                <View style={styles.footerLinks} accessibilityLabel={t('entry.footerLinksLabel')}>
                  <TextLink label={t('entry.accessibility')} onPress={() => router.push('/accesibilidad')} />
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  // El fondo general es el oscuro; el bloque azul va arriba
  root: { flex: 1, backgroundColor: DARK_BG },
  flex: { flex: 1 },
  topInset: { backgroundColor: TOP_BG },
  scroll: { flexGrow: 1, backgroundColor: DARK_BG },
  // Contenido centrado con ancho máximo (celulares grandes y tabletas)
  inner: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 20 },
  // Logo + nombre sobre el azul; el azul real es blueBg (medido) detrás del recuadro
  hero: { position: 'relative' },
  blueBg: {
    position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: TOP_BG, overflow: 'hidden',
    borderBottomLeftRadius: 36, borderBottomRightRadius: 36,
  },
  blueBlock: { paddingTop: spacing.lg, paddingBottom: OVERLAP + spacing.lg },
  brand: { alignItems: 'center', gap: spacing.sm },
  brandText: { color: colors.onNavy, fontFamily: fonts.heavy, fontSize: 32, letterSpacing: -0.6, textAlign: 'center', marginTop: spacing.xs },
  brandGold: { color: colors.goldLight },
  tagline: { color: entry.info, fontFamily: fonts.regular, fontSize: 15, textAlign: 'center' },
  simWrap: { marginTop: spacing.md, alignSelf: 'stretch' },
  // El recuadro sube OVERLAP puntos sobre el bloque azul
  cardWrap: { marginTop: -OVERLAP, maxWidth: CARD_MAX + 20, paddingHorizontal: 20 },
  card: {
    backgroundColor: CARD_BG,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    paddingHorizontal: 20,
    paddingTop: spacing.xl,
    paddingBottom: spacing.md,
    shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8,
  },
  retry: { marginBottom: spacing.lg },
  actions: { gap: spacing.xs, marginTop: spacing.sm, alignItems: 'stretch' },
  links: { alignItems: 'center', paddingTop: spacing.xxl, paddingBottom: spacing.lg, gap: spacing.md },
  link: { minHeight: TOUCH_MIN, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.md },
  linkText: { color: DARK.link, textAlign: 'center' },
  linkForgot: { fontFamily: fonts.semibold, fontSize: entryType.forgot, lineHeight: 24 },
  linkMain: { fontFamily: fonts.regular, fontSize: entryType.link, lineHeight: 24, textDecorationLine: 'underline' },
  linkFooter: { fontFamily: fonts.regular, fontSize: entryType.legal, lineHeight: 20, textDecorationLine: 'underline' },
  pressed: { opacity: 0.7 },
  more: { alignSelf: 'center', minWidth: TOUCH_MIN * 1.5, minHeight: TOUCH_MIN, alignItems: 'center', justifyContent: 'center' },
  // "…" de Más opciones: tres puntos del grosor de un texto Bold de 24
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: DARK.link },
  moreBody: { marginTop: spacing.md },
  reserved: { minHeight: 72, marginBottom: spacing.lg },
  reservedBordered: { borderWidth: 1, borderColor: CARD_BORDER, borderRadius: 18 },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.md, marginBottom: spacing.md },
});
