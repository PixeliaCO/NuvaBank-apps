// =============================================================
// GlobitiFib · navigation/RootLayout.tsx
// Diseño raíz de expo-router, común a Android e iPhone. Cada app lo
// re-exporta desde su app/_layout.tsx.
//
// Rutas protegidas (Stack.Protected): una pantalla solo existe si su
// condición se cumple; si deja de cumplirse, expo-router lleva a la primera
// pantalla disponible. Así nadie llega a "inicio" sin sesión, ni a
// "nueva-contrasena" sin un enlace de recuperación válido.
//
// Direcciones: "/" = pestaña Inicio ((tabs)/index, solo con sesión) y
// "/ingresar" = pantalla de entrada (solo sin sesión). Ver el comentario del
// grupo sin sesión: es la corrección del "Maximum update depth exceeded".
//
// Paso 6: con sesión, la primera pantalla es el grupo de pestañas "(tabs)"
// (Inicio, Cuentas, Perfil; ver TabsLayout) más dos pantallas apiladas
// encima: el detalle de una cuenta ("cuenta/[id]") y "abrir-cuenta".
// BankProvider carga el perfil y las cuentas (y verifica que sea un
// cliente activo) para todas ellas.
//
// Paso 7: también con sesión, apiladas encima: "transferir", "consignar",
// "retirar" (formulario → confirmación dentro de la misma pantalla) y
// "comprobante/[code]" (se llega con router.replace, así el formulario no
// queda en el historial). Ninguna está en "/" ni es una pestaña.
//
// Paso 8: "movimientos" (historial con filtros), también apilada encima de
// las pestañas; se abre desde Inicio y desde el detalle de una cuenta, y
// cada movimiento abre su "comprobante/[code]" (con PDF).
// =============================================================

import {
  PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold, useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BankProvider } from '../lib/bank/BankProvider';
import { I18nProvider } from '../lib/i18n';
import { SessionProvider, useSession } from '../lib/session/SessionProvider';
import { colors } from '../theme';
import { useAutoUpdate } from '../lib/updates/useAutoUpdate';

// La pantalla de carga nativa se queda hasta saber si hay sesión y hasta que
// cargue la tipografía Plus Jakarta Sans (GlobitiFib) (licencia libre SIL OFL, de Google Fonts)
SplashScreen.preventAutoHideAsync().catch(() => {});

function RootStack() {
  const { ready, session, recovery } = useSession();
  // Si la fuente no carga (error), la app sigue con la fuente del sistema
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
  });
  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (ready && fontsReady) SplashScreen.hideAsync().catch(() => {});
  }, [ready, fontsReady]);

  // Mientras carga la fuente se mantiene la pantalla de carga nativa
  if (!fontsReady) return null;

  const guest = !session;
  const signedIn = !!session && !recovery;
  const recovering = !!session && recovery;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      {/* Sin sesión: bienvenida, ingreso, registro y recuperación */}
      <Stack.Protected guard={guest}>
        {/* Pantalla de entrada (bienvenida + inicio de sesión). Debe ir en /ingresar y NO
            en "/": "/" es la pestaña Inicio ((tabs)/index). Si las dos pantallas usaran
            "/", al cerrar sesión expo-router entra en un ciclo infinito (y sin un index
            dentro de las pestañas, al iniciar sesión no se dibuja nada). Sin sesión, la
            app abre la PRIMERA pantalla de este grupo según el orden de expo-router
            (largo del nombre): "ingresar" (8) va antes que "recuperar" (9); "registro"
            también tiene 8 pero va después en orden alfabético. No renombrar sin probar. */}
        <Stack.Screen name="ingresar" />
        {/* Sin gesto de "deslizar para volver": el registro maneja su propio "Atrás" */}
        <Stack.Screen name="registro" options={{ gestureEnabled: false }} />
        <Stack.Screen name="recuperar" />
        {/* "¿Ya no tienes acceso a tu correo?" (74): solicitud al banco sin sesión.
            Nombre largo a propósito: no debe quedar antes que "ingresar" (ver arriba). */}
        <Stack.Screen name="sin-acceso-correo" />
        {/* Código de 6 dígitos para verificar el correo (después del registro) */}
        <Stack.Screen name="verificar-correo" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      {/* Con sesión: pestañas y pantallas apiladas encima */}
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="cuenta/[id]" />
        <Stack.Screen name="abrir-cuenta" />
        {/* Paso 7: sin gesto de "deslizar para volver" (iPhone): estas pantallas manejan su
            propio "Atrás" (de la confirmación vuelve al formulario y, mientras se envía el
            dinero, no se puede salir) */}
        <Stack.Screen name="transferir" options={{ gestureEnabled: false }} />
        <Stack.Screen name="consignar" options={{ gestureEnabled: false }} />
        <Stack.Screen name="retirar" options={{ gestureEnabled: false }} />
        <Stack.Screen name="comprobante/[code]" />
        {/* Paso 8: historial de movimientos (apilada, no es pestaña ni está en "/");
            "?cuenta=<id>" preselecciona una cuenta propia */}
        <Stack.Screen name="movimientos" />
        {/* Paso 8.5: créditos (la lista es la pestaña "creditos"). Solicitar y operar
            (aceptar la oferta, pagar, abonar) sin gesto de volver: manejan su propio
            "Atrás" y, mientras se envía, no se puede salir */}
        <Stack.Screen name="credito/[id]" />
        <Stack.Screen name="solicitar-credito" options={{ gestureEnabled: false }} />
        <Stack.Screen name="operar-credito" options={{ gestureEnabled: false }} />
        <Stack.Screen name="paz-y-salvo/[id]" />
        {/* V2.21.0 (41): "¿Cómo se calculó?" (liquidación del crédito) */}
        <Stack.Screen name="liquidacion/[id]" />
        {/* V2.22.0 (42): tarjeta de crédito. Solicitar y operar (aceptar, comprar,
            avance, pagar) sin gesto de volver: manejan su propio "Atrás" */}
        <Stack.Screen name="tarjetas" />
        <Stack.Screen name="tarjeta/[id]" />
        <Stack.Screen name="solicitar-tarjeta" options={{ gestureEnabled: false }} />
        <Stack.Screen name="operar-tarjeta" options={{ gestureEnabled: false }} />
        {/* V2.12.0 (32): cambio de país con verificación del banco */}
        <Stack.Screen name="cambiar-pais" options={{ gestureEnabled: false }} />
        {/* V2.15.0 (35): "Mis datos" (contacto, perfil financiero y empresa) */}
        <Stack.Screen name="mis-datos" />
        {/* Migración 61: cambiar la contraseña con la sesión iniciada */}
        <Stack.Screen name="cambiar-contrasena" />
        <Stack.Screen name="eliminar-cuenta" />
        {/* Paso 8.5: escáner del QR verificable de los comprobantes */}
        <Stack.Screen name="escanear" />
        {/* Migración 51: verificación de identidad (fotos del documento y selfie); mientras se
            envía no se puede salir (la pantalla maneja su propio "Atrás") */}
        <Stack.Screen name="verificar-identidad" options={{ gestureEnabled: false }} />
        {/* Migración 52: "Contactar a GlobitiFib" (PQR y desbloqueo) y novedades del banco;
            también disponibles en "modo bloqueado" */}
        <Stack.Screen name="contactar" />
        <Stack.Screen name="novedades" />
        {/* V2.7.0: reclamos (radicar desde un comprobante, lista y detalle) */}
        <Stack.Screen name="reclamar/[code]" />
        <Stack.Screen name="reclamos" />
        <Stack.Screen name="reclamo/[id]" />
      </Stack.Protected>
      {/* Con sesión de recuperación: solo la pantalla de contraseña nueva */}
      <Stack.Protected guard={recovering}>
        <Stack.Screen name="nueva-contrasena" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      {/* Disponibles sin sesión y con sesión, pero NO durante la recuperación: si
          estuvieran, al llegar el enlace (o al reabrir la app con la recuperación
          pendiente) expo-router caería en "terminos" (nombre más corto) en vez de
          "nueva-contrasena", y "Atrás" en Términos ('/') volvería a Términos:
          callejón sin salida. Así "nueva-contrasena" es la única pantalla. */}
      <Stack.Protected guard={!recovering}>
        <Stack.Screen name="terminos" />
        <Stack.Screen name="accesibilidad" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  useAutoUpdate();   // 24 nov 2026: aplica las actualizaciones publicadas sin abrir la app dos veces
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <SessionProvider>
          <StatusBar style="light" />
          <BankProvider>
            <RootStack />
          </BankProvider>
        </SessionProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}
