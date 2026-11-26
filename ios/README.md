# ios/ — App de clientes para iPhone (iOS)

App de clientes de **Global Bank para iPhone**, hecha con **Expo (SDK 58) +
React Native + expo-router** e interfaz **nativa**. La versión para Android va
aparte, en [`../android/`](../android/). Las pantallas, la conexión con
Supabase, la sesión, los textos (español/inglés) y los componentes son
**comunes** y viven en [`../movil-comun/`](../movil-comun/); aquí solo hay rutas
delgadas y la configuración propia de iOS.

## Reglas (ver CLAUDE.md, sección Arquitectura)
- Interfaz **nativa**. **Prohibido** usar WebView o empaquetar la web como app.
- Backend: **el mismo Supabase** que el panel web. El dinero se mueve **solo**
  con las funciones RPC de `supabase/schema.sql`. Ninguna regla de dinero vive en la app.
- Validaciones: se importan de [`../shared/validation.js`](../shared/validation.js) (no se duplican).
- Supabase solo a través de `movil-comun/lib/api` (único módulo con supabase-js).
- Sesión cifrada con AES-256-GCM (expo-crypto) y llave aleatoria en `expo-secure-store`
  (Keychain, solo este dispositivo). Nunca en texto plano.
- Solo la llave pública (Publishable key). **Nunca** `service_role` ni `sb_secret_`.

## Estructura
```
ios/
├── app/                 # Rutas de expo-router: cada archivo solo re-exporta una pantalla de movil-comun
│   ├── _layout.tsx      # → movil-comun/navigation/RootLayout (rutas protegidas)
│   ├── ingresar.tsx · registro.tsx · recuperar.tsx
│   ├── nueva-contrasena.tsx · terminos.tsx · accesibilidad.tsx · +not-found.tsx
│   ├── (tabs)/_layout.tsx · index.tsx (Inicio) · cuentas.tsx · mi-perfil.tsx   # Pestañas con sesión (Paso 6)
│   ├── cuenta/[id].tsx · abrir-cuenta.tsx   # Detalle de cuenta y abrir cuenta nueva (Paso 6)
│   ├── transferir.tsx · consignar.tsx · retirar.tsx · comprobante/[code].tsx   # Dinero y comprobante (Paso 7)
│   │   (ingresar = pantalla de entrada con inicio de sesión; "/" es la pestaña Inicio, (tabs)/index)
├── assets/images/       # Ícono y pantalla de carga con el logo "G" de Global Bank
├── app.json             # Nombre "Global Bank", slug globalbank-movil-ios, scheme globalbank, bundleIdentifier com.globalbank.movil
├── metro.config.js      # Incluye ../movil-comun y ../shared; alias @comun/* y @shared/*
├── tsconfig.json        # TypeScript estricto; alias y archivos *.ios.tsx
└── package.json
```

## Requisitos
- **Node.js 24 LTS** (recomendado; Metro pide `^22.13`, `^24.3` o `>=26`). **No se necesita Mac.**
- En el iPhone: la app **Expo Go** (App Store), versión para el **SDK 58**.
- El archivo `../movil-comun/lib/config.ts` con la URL y la Publishable key
  (si no existe, cópialo de `config.example.ts` y llénalo; está fuera de git).

## Correr la app con Expo Go (terminal de VS Code en Windows)
```powershell
cd C:\Users\HP\Downloads\NuvaBank\NuvaBank\ios
npm install
npx expo start
```
1. Se muestra un **código QR** en la terminal.
2. En el iPhone abre la **Cámara**, apunta al QR y toca el aviso **"Abrir en Expo Go"**.
3. El iPhone y el computador deben estar en la **misma red Wi-Fi**. Si Windows
   pregunta por el firewall, permite el acceso de Node.js en **redes privadas**.
   La primera vez iOS pide permiso de "red local" para Expo Go: acéptalo.

Si el iPhone **no está en la misma red** (o la red bloquea la conexión):
```powershell
npx expo start --tunnel
```
(la primera vez Expo pide instalar `@expo/ngrok`: responde que sí).
Si algo queda en caché: `npx expo start -c`.

## Verificaciones
```powershell
npx tsc --noEmit                     # tipos (TypeScript estricto)
npx expo-doctor                      # dependencias y configuración
npx expo export --platform ios       # Metro resuelve el bundle (crea dist/, ignorada en git)
npm run test:i18n                    # español/inglés completos y mensajes de error traducidos
npm run test:security                # enlaces profundos (PKCE) e inactividad
npm run test:signup                  # registro de punta a punta contra schema.sql (PGlite)
npm run test:accounts                # formato COP, enmascarado, montos e idempotencia
npm run test:money                   # transferir/consignar/retirar/comprobante contra schema.sql (PGlite)
```

## Recuperación de contraseña (enlace profundo, PKCE)
El correo de recuperación vuelve a la app en la ruta `nueva-contrasena` con un
`?code=` de un solo uso (flujo **PKCE**). Ese código solo se puede canjear en el
iPhone que pidió el correo (el verificador secreto queda guardado cifrado en él).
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
Abre el correo **en el mismo iPhone** donde pediste el enlace. Si había una sesión abierta
en la app cuando llega el enlace, la app pregunta antes de cerrarla (Cancelar la deja abierta;
Continuar la cierra y pide solicitar un enlace nuevo). Si el enlace falla por la red, la
pantalla de entrada muestra "Reintentar" para usar el mismo enlace.

## Base de datos (importante)
El registro envía todos los datos de la migración **10** (`supabase/10_registration_data.sql`,
V2.3.7). **Funciona contra Supabase solo cuando la 10 esté aplicada** (ver CLAUDE.md, "M-3").

## Compilación y publicación (Paso 9, ver CLAUDE.md)
- Se compila con **EAS Build** en la nube (`npx eas-cli@latest build -p ios`), sin Mac.
- Distribución **ad hoc** (hasta 100 dispositivos) o **TestFlight**, con cuenta
  **Apple Developer** (USD 99/año).
