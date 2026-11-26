# android/ — App de clientes para Android

App de clientes de **Global Bank para Android**, hecha con **Expo (SDK 58) +
React Native + expo-router** e interfaz **nativa**. La versión para iPhone va
aparte, en [`../ios/`](../ios/). Las pantallas, la conexión con Supabase, la
sesión, los textos (español/inglés) y los componentes son **comunes** y viven en
[`../movil-comun/`](../movil-comun/); aquí solo hay rutas delgadas y la
configuración propia de Android.

## Reglas (ver CLAUDE.md, sección Arquitectura)
- Interfaz **nativa**. **Prohibido** usar WebView o empaquetar la web como app.
- Backend: **el mismo Supabase** que el panel web. El dinero se mueve **solo**
  con las funciones RPC de `supabase/schema.sql`. Ninguna regla de dinero vive en la app.
- Validaciones: se importan de [`../shared/validation.js`](../shared/validation.js) (no se duplican).
- Supabase solo a través de `movil-comun/lib/api` (único módulo con supabase-js).
- Sesión cifrada con AES-256-GCM (expo-crypto) y llave aleatoria en `expo-secure-store`. Nunca en texto plano.
- Solo la llave pública (Publishable key). **Nunca** `service_role` ni `sb_secret_`.

## Estructura
```
android/
├── app/                 # Rutas de expo-router: cada archivo solo re-exporta una pantalla de movil-comun
│   ├── _layout.tsx      # → movil-comun/navigation/RootLayout (rutas protegidas)
│   ├── ingresar.tsx     # Pantalla de entrada: bienvenida + inicio de sesión ("/ingresar"; "/" es la pestaña Inicio)
│   ├── registro.tsx     # Registro por pasos
│   ├── recuperar.tsx    # Recuperar contraseña (pide el correo)
│   ├── nueva-contrasena.tsx  # Contraseña nueva (enlace del correo)
│   ├── terminos.tsx     # Términos y aviso de privacidad
│   ├── accesibilidad.tsx # Compromiso de accesibilidad
│   ├── (tabs)/          # Pestañas con sesión (Paso 6): _layout → navigation/TabsLayout
│   │   ├── index.tsx    # Inicio ("/"): saludo, saldo total en vivo y tarjetas de cuentas
│   │   ├── cuentas.tsx  # Cuentas: lista, límite de cuentas y "Abrir cuenta nueva"
│   │   └── mi-perfil.tsx   # Perfil: nombre, usuario, idioma y cerrar sesión
│   ├── cuenta/[id].tsx  # Detalle de una cuenta (ver/copiar número, alias)
│   ├── abrir-cuenta.tsx # Abrir una cuenta nueva (open_account)
│   ├── transferir.tsx   # Paso 7: transferir (lookup_account → confirmación → transfer)
│   ├── consignar.tsx    # Paso 7: consignación simulada (deposit)
│   ├── retirar.tsx      # Paso 7: retiro simulado (withdraw)
│   ├── comprobante/[code].tsx # Paso 7: comprobante (get_receipt) con compartir
│   └── +not-found.tsx   # Rutas desconocidas → bienvenida
├── assets/images/       # Ícono y pantalla de carga con el logo "G" de Global Bank
├── app.json             # Nombre "Global Bank", slug globalbank-movil-android, scheme globalbank, package com.nuvabank.Maicol
├── metro.config.js      # Incluye ../movil-comun y ../shared; alias @comun/* y @shared/*
├── tsconfig.json        # TypeScript estricto; alias y archivos *.android.tsx
└── package.json
```

## Requisitos
- **Node.js 24 LTS** (recomendado; Metro pide `^22.13`, `^24.3` o `>=26`).
- En el celular Android: la app **Expo Go** (Play Store), versión para el **SDK 58**.
- El archivo `../movil-comun/lib/config.ts` con la URL y la Publishable key
  (si no existe, cópialo de `config.example.ts` y llénalo; está fuera de git).

## Correr la app con Expo Go (terminal de VS Code en Windows)
```powershell
cd C:\Users\HP\Downloads\NuvaBank\NuvaBank\android
npm install
npx expo start
```
1. Se muestra un **código QR** en la terminal.
2. En el celular abre **Expo Go** → **Scan QR code** y escanéalo.
3. El celular y el computador deben estar en la **misma red Wi-Fi**. Si Windows
   pregunta por el firewall, permite el acceso de Node.js en **redes privadas**.

Si el celular **no está en la misma red** (o la red bloquea la conexión):
```powershell
npx expo start --tunnel
```
(la primera vez Expo pide instalar `@expo/ngrok`: responde que sí).
Si algo queda en caché: `npx expo start -c`.

## Verificaciones
```powershell
npx tsc --noEmit                         # tipos (TypeScript estricto)
npx expo-doctor                          # dependencias y configuración
npx expo export --platform android       # Metro resuelve el bundle (crea dist/, ignorada en git)
npm run test:i18n                        # español/inglés completos y mensajes de error traducidos
npm run test:security                    # enlaces profundos (PKCE) e inactividad
npm run test:signup                      # registro de punta a punta contra schema.sql (PGlite)
npm run test:accounts                    # formato COP, enmascarado, montos e idempotencia
npm run test:money                       # transferir/consignar/retirar/comprobante contra schema.sql (PGlite)
```

## Recuperación de contraseña (enlace profundo, PKCE)
El correo de recuperación vuelve a la app en la ruta `nueva-contrasena` con un
`?code=` de un solo uso (flujo **PKCE**). Ese código solo se puede canjear en el
celular que pidió el correo (el verificador secreto queda guardado cifrado en él).
La app ignora cualquier otro enlace y rechaza los que traen tokens en la URL.

En **Supabase → Authentication → URL Configuration → Redirect URLs** registra
**solo URL exactas** (nunca comodines como `exp://**`: alguien podría pedir la
recuperación de tu correo con una dirección de su propio servidor Expo y quedarse
con el enlace):
- **Desarrollo con Expo Go:** la URL exacta de tu sesión de `npx expo start`. La
  terminal muestra `Metro waiting on exp://192.168.1.50:8081`; la URL a registrar es
  esa más `/--/nueva-contrasena`, p. ej. `exp://192.168.1.50:8081/--/nueva-contrasena`.
  Con `--tunnel` es la exacta `exp://xxxx-anonymous-8081.exp.direct/--/nueva-contrasena`.
  Si cambia la IP o el túnel, hay que registrar la nueva. **Quítala al terminar de probar.**
- **Producción (Paso 9):** solo `globalbank://nueva-contrasena` (ideal: App Links /
  Universal Links). Si se activa "Confirm email", también la raíz exacta de la app
  (`globalbank://`) para el correo de confirmación.

Si la URL no está en la lista, Supabase manda el enlace al "Site URL" (el panel web) y la app no lo recibe.
Abre el correo **en el mismo celular** donde pediste el enlace. Si había una sesión abierta
en la app cuando llega el enlace, la app pregunta antes de cerrarla (Cancelar la deja abierta;
Continuar la cierra y pide solicitar un enlace nuevo). Si el enlace falla por la red, la
pantalla de entrada muestra "Reintentar" para usar el mismo enlace.

## Base de datos (importante)
El registro envía todos los datos de la migración **10** (`supabase/10_registration_data.sql`,
V2.3.7). **Funciona contra Supabase solo cuando la 10 esté aplicada** (ver CLAUDE.md, "M-3").
Mientras no se aplique, el servidor ignora los datos nuevos (y confía en el `is_minor` viejo);
no publiques la app sin la 10.

## Compilación y publicación (Paso 9, ver CLAUDE.md)
- **EAS Build** para el **AAB** (`npx eas-cli@latest build -p android`) y **EAS Submit**.
- Distribución por el canal de **prueba interna** de Google Play Console.
