# movil-comun/ — Código común de las apps de clientes (Android e iPhone)

Código **React Native** que comparten [`../android/`](../android/) y
[`../ios/`](../ios/) para no escribirlo dos veces. No es un proyecto Expo: no
tiene `package.json` ni `node_modules`. Cada app lo importa con el alias
`@comun/...` (tsconfig.json + metro.config.js) y resuelve las librerías desde
su propio `node_modules`.

```
movil-comun/
├── lib/
│   ├── api/index.ts           # ÚNICO módulo que habla con Supabase (Auth con PKCE, perfil, enlaces del correo, cuentas, Realtime,
│   │                          #   y desde el Paso 7: lookupAccount, transfer, deposit, withdraw, getReceipt)
│   ├── api/moneyPayload.js    # Paso 7 (puro): argumentos de las RPC de dinero y lectura de sus respuestas
│   ├── accounts/core.js       # Funciones puras: centavos, saldo total, formato "$ 1.250.000", ••••1234, alias;
│   │                          #   Paso 7: monto escrito → centavos, número destino, descripción, llave de idempotencia
│   ├── accounts/labels.ts · dates.ts  # Textos de una cuenta (tipo, categoría, estado), de un comprobante y fechas con zona horaria
│   ├── bank/BankProvider.tsx  # Perfil + cuentas + reglas; verifica cliente activo (B5); saldo en vivo (Realtime)
│   ├── api/authLink.js        # Validación pura de enlaces profundos (prefijo propio + ruta + ?code=)
│   ├── api/cryptoPolyfill.ts  # crypto.getRandomValues / subtle.digest con expo-crypto (PKCE seguro)
│   ├── config.ts              # URL + Publishable key (FUERA de git)
│   ├── config.example.ts      # Plantilla sin valores reales
│   ├── errors/                # AppError, tabla español → clave (table.json) y resolve.js
│   ├── i18n/index.tsx         # i18n-js + expo-localization, selector de idioma recordado
│   └── session/               # Sesión cifrada (encryptedStorage), inactividad (15 min; reglas puras en inactivityCore.js), SessionProvider
├── navigation/RootLayout.tsx  # Diseño raíz de expo-router con rutas protegidas
├── navigation/TabsLayout.tsx  # Pestañas inferiores con sesión: Inicio, Cuentas, Perfil (Paso 6)
├── screens/                   # Bienvenida, ingreso, registro por pasos, recuperación, términos, inicio,
│                              # cuentas, detalle de cuenta, abrir cuenta y perfil; Paso 7: TransferScreen,
│                              # DepositScreen, WithdrawScreen (money/CashOperationScreen), ReceiptScreen
│                              # y money/ (useMoneyOperation: pasos, doble envío, idempotencia; MoneyParts)
├── components/                # Botón, campos, selector, casilla, fecha (.android.tsx / .ios.tsx), logo, MoneyActions (Paso 7)…
├── theme/index.ts             # Paleta y medidas de Global Bank
├── locales/es.json, en.json   # TODOS los textos de la interfaz
├── tests/check-i18n.mjs       # Prueba de traducciones: node movil-comun/tests/check-i18n.mjs
├── tests/check-deeplink-inactivity.mjs # Prueba de enlaces profundos e inactividad (sin red)
├── tests/check-accounts-core.mjs     # Prueba de formato, suma, enmascarado y montos (npm run test:accounts)
└── tests/check-money-rpc.mjs         # Paso 7: transfer/deposit/withdraw/get_receipt contra schema.sql real (npm run test:money)
```

Reglas: lo específico de una plataforma va en su carpeta (`android/`, `ios/`) o
en archivos `.android.tsx` / `.ios.tsx`. Las reglas de validación se importan de
`../shared/validation.js` (no se copian aquí).
