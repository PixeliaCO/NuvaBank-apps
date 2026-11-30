// =============================================================
// GlobitiFib · scripts/plataforma.mjs
// Corre un comando con GB_PLATFORM puesto (android | ios), para que
// app.config.js use el proyecto de Expo de ese sistema. Funciona igual en
// Windows, macOS y Linux (en Windows no existe "VAR=x comando").
// Uso: node scripts/plataforma.mjs <android|ios> <comando> [argumentos…]
//   p. ej. node scripts/plataforma.mjs ios npx expo export --platform ios
// =============================================================
import { spawnSync } from 'node:child_process';

const [platform, ...command] = process.argv.slice(2);
if (!['android', 'ios'].includes(platform) || command.length === 0) {
  console.error('Uso: node scripts/plataforma.mjs <android|ios> <comando> [argumentos…]');
  process.exit(2);
}

const r = spawnSync(command.join(' '), {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, GB_PLATFORM: platform },
});
process.exit(r.status ?? 1);
