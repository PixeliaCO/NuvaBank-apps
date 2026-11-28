# GlobitiFib · Apps de clientes (Expo + React Native)

- `android/` → app Android (paquete `com.globitifib.app`). Compilar: `cd android && eas build -p android --profile production`.
- `ios/` → app iPhone.
- `movil-comun/` → código común de las dos apps.
- `shared/validation.js` → reglas de validación compartidas (copia; la misma está en el repo web).

Configuración: copia `movil-comun/lib/config.example.ts` a `movil-comun/lib/config.ts` con la URL y la llave publicable de Supabase (no se sube a git).
Backend: repositorio **NuvaBank-backend**. Las pruebas de `movil-comun/tests/` usan `supabase/`; para correrlas, clona NuvaBank-backend al lado como `supabase/`.
