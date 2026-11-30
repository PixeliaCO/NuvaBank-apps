# GlobitiFib · Apps de clientes (Expo + React Native)

- `movil/` → la app de clientes, **una sola para Android e iPhone** (paquete y bundle `com.globitifib.app`). Cada sistema publica en su propio proyecto de Expo; usa siempre los scripts: `npm run actualizar -- "Qué cambió"`, `npm run build:android`, `npm run build:ios` (ver `movil/README.md`).
- `movil-comun/` → pantallas, conexión con Supabase, sesión, textos y componentes de la app.
- `shared/validation.js` → reglas de validación compartidas (copia; la misma está en el repo web).

Configuración: copia `movil-comun/lib/config.example.ts` a `movil-comun/lib/config.ts` con la URL y la llave publicable de Supabase (no se sube a git).
Backend: repositorio **NuvaBank-backend**. Las pruebas de `movil-comun/tests/` usan `supabase/`; para correrlas, clona NuvaBank-backend al lado como `supabase/`.
