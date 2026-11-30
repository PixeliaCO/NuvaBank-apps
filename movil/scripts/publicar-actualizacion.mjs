// =============================================================
// GlobitiFib · scripts/publicar-actualizacion.mjs  (npm run actualizar)
// Publica una actualización automática (EAS Update) para TODOS los celulares
// instalados: Android y iPhone, canales production y preview. Cada sistema va
// a su propio proyecto de Expo (ver app.config.js), así que se publica por
// separado con GB_PLATFORM.
// Uso: npm run actualizar -- "Qué cambió"
// Solo sirve para cambios de JavaScript (pantallas, textos, lógica). Cambiar el
// nombre, el ícono, el paquete, los permisos o agregar un módulo nativo exige
// compilar e instalar otra vez (npm run build:android / build:ios).
// =============================================================
import { spawnSync } from 'node:child_process';

const message = process.argv.slice(2).join(' ').trim();
if (!message) {
  console.error('Escribe qué cambió: npm run actualizar -- "Arreglo del comprobante"');
  process.exit(2);
}

const fallos = [];
for (const platform of ['android', 'ios']) {
  for (const channel of ['production', 'preview']) {
    console.log(`\n=== ${platform} · canal ${channel} ===`);
    const r = spawnSync(
      'npx',
      ['eas-cli', 'update', '--platform', platform, '--channel', channel, '--environment', channel,
        '--message', JSON.stringify(message), '--non-interactive'],
      { stdio: 'inherit', shell: true, env: { ...process.env, GB_PLATFORM: platform } },
    );
    if (r.status !== 0) fallos.push(`${platform}/${channel}`);
  }
}

if (fallos.length) {
  console.error(`\nNo se publicó en: ${fallos.join(', ')}. Revisa el error de arriba y vuelve a correr solo ese.`);
  process.exit(1);
}
console.log('\nListo: Android e iPhone, canales production y preview.');
