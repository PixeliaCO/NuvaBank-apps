// =============================================================
// Global Bank · lib/config.example.ts (plantilla, SIN valores reales)
//
// Copia este archivo como config.ts (en esta misma carpeta) y llena
// los dos valores con los de tu proyecto Supabase:
//   Project Settings → API Keys  (y Project Settings → Data API para la URL)
// Son los mismos de web/js/config.js.
//
// config.ts está en el .gitignore de la raíz: no se sube al repositorio.
//
// SEGURIDAD:
// - Solo va la llave pública ("Publishable key", sb_publishable_..., o la
//   antigua "anon"). Los permisos reales los controla RLS en el servidor.
// - NUNCA pongas aquí la "Secret key" (sb_secret_...) ni la service_role:
//   saltan todas las reglas RLS y darían control total de la base de datos.
// =============================================================

export const SUPABASE_URL = 'https://TU-PROYECTO.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_REEMPLAZAR';
