// =============================================================
// Global Bank · lib/errors/resolve.js
// Función PURA (JavaScript estándar, sin React Native) que busca la clave
// de traducción de un mensaje en español. La usan lib/errors/index.ts y
// la prueba tests/check-i18n.mjs (por eso no es TypeScript).
// =============================================================

/**
 * @typedef {{ exact: Record<string, string>, patterns: { regex: string, key: string, params: string[] }[] }} ErrorTable
 */

/**
 * Busca la clave de traducción de un mensaje en español.
 *  1. Coincidencia exacta en table.exact.
 *  2. Coincidencia por patrón (mensajes con variables); cada grupo de la
 *     expresión regular se vuelve un parámetro con el nombre de params[i].
 * @param {ErrorTable} table
 * @param {string} message
 * @returns {{ key: string, params: Record<string, string> } | null} null si no está en la tabla
 */
export function resolveMessage(table, message) {
  const msg = String(message ?? '').trim();
  if (!msg) return null;
  // Solo claves propias de la tabla (no "constructor", "toString"… del prototipo)
  const key = Object.prototype.hasOwnProperty.call(table.exact, msg) ? table.exact[msg] : undefined;
  if (typeof key === 'string' && key) return { key, params: {} };
  for (const p of table.patterns) {
    const m = new RegExp(p.regex).exec(msg);
    if (m) {
      /** @type {Record<string, string>} */
      const params = {};
      p.params.forEach((name, i) => { params[name] = m[i + 1] ?? ''; });
      return { key: p.key, params };
    }
  }
  return null;
}
