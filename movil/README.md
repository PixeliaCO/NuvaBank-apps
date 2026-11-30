# movil/ — App de clientes (Android e iPhone)

La **única** app de clientes de **GlobitiFib**, para **Android y iPhone**, hecha
con **Expo (SDK 58) + React Native + expo-router** e interfaz **nativa**. Hasta
el 28 nov 2026 eran dos carpetas (`android/` e `ios/`) con las mismas pantallas;
ahora es una sola. Las pantallas, la conexión con Supabase, la sesión, los textos
(español/inglés) y los componentes viven en [`../movil-comun/`](../movil-comun/);
aquí solo hay rutas delgadas y la configuración.

## Un código, dos proyectos de Expo
Cada sistema sigue con **su propio proyecto de Expo**, para que los celulares ya
instalados sigan recibiendo las actualizaciones automáticas:

| Sistema | Proyecto Expo | Paquete / bundle |
|---|---|---|
| Android | `globitifib-android` (`e1f4c57a-…`) | `com.globitifib.app` |
| iPhone | `globitifib-ios` (`9f61a65f-…`) | `com.globitifib.app` |

`app.config.js` elige el proyecto con la variable `GB_PLATFORM` (`android` o
`ios`), que ponen los scripts de `package.json`. **No corras `eas update` ni
`eas build` a mano**: usa los scripts, que eligen el proyecto bien.

```powershell
npm run actualizar -- "Qué cambió"   # actualización automática: Android e iPhone, production y preview
npm run build:android                # AAB para Google Play (perfil production)
npm run build:android:apk            # APK para instalar directo (perfil preview)
npm run build:ios                    # app de iPhone (se compila en la nube)
npm run export:android               # revisar que el bundle de Android arma
npm run export:ios                   # revisar que el bundle de iPhone arma
npm run typecheck                    # tipos de Android y de iPhone (*.android.tsx y *.ios.tsx)
```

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
movil/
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
├── assets/images/       # Ícono y pantalla de carga con el logo "G" de GlobitiFib
├── app.config.js        # Nombre "GlobitiFib", scheme globitifib, com.globitifib.app; proyecto de Expo según GB_PLATFORM
├── languages/           # Textos de los permisos de iPhone (es/en)
├── scripts/             # plataforma.mjs (pone GB_PLATFORM) y publicar-actualizacion.mjs (npm run actualizar)
├── eas.json             # Perfiles de compilación (preview = APK, production = AAB) y canales
├── metro.config.js      # Incluye ../movil-comun y ../shared; alias @comun/* y @shared/*
├── tsconfig.json        # TypeScript estricto; alias y archivos *.android.tsx
├── tsconfig.ios.json    # Lo mismo con archivos *.ios.tsx (npm run typecheck revisa los dos)
└── package.json
```

## Requisitos
- **Node.js 24 LTS** (recomendado; Metro pide `^22.13`, `^24.3` o `>=26`).
- En el celular: la app **Expo Go** (Play Store o App Store), versión para el **SDK 58**.
- El archivo `../movil-comun/lib/config.ts` con la URL y la Publishable key
  (si no existe, cópialo de `config.example.ts` y llénalo; está fuera de git).

## Correr la app con Expo Go (terminal de VS Code en Windows)
```powershell
cd repos\NuvaBank-apps\movil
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
npm run typecheck                        # tipos de Android y de iPhone (TypeScript estricto)
npx expo-doctor                          # dependencias y configuración
npm run export:android                   # Metro arma el bundle de Android (crea dist/, ignorada en git)
npm run export:ios                       # lo mismo para iPhone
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
- **Producción (Paso 9):** solo `globitifib://nueva-contrasena` (ideal: App Links /
  Universal Links). Si se activa "Confirm email", también la raíz exacta de la app
  (`globitifib://`) para el correo de confirmación.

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
- **Android:** `npm run build:android` (AAB) y **EAS Submit**; distribución por el canal de **prueba interna** de Google Play Console.
- **iPhone:** `npm run build:ios` (se compila en la nube, no requiere Mac); TestFlight o ad hoc con cuenta Apple Developer.
- **Actualizaciones sin reinstalar:** `npm run actualizar -- "Qué cambió"`. Solo para JavaScript; nombre, ícono, paquete, permisos o módulos nativos nuevos exigen compilar e instalar otra vez.
