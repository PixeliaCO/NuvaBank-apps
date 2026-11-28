// =============================================================
// GlobitiFib · lib/receipts/receiptHtml.js  (Paso 8)
// Arma el HTML del comprobante en PDF (lo imprime expo-print en
// screens/ReceiptScreen.tsx). Funciones PURAS (JavaScript estándar, sin
// React Native): se prueban con tests/check-history.mjs.
//
// Seguridad:
//  - TODO texto que entra al HTML pasa por escapeHtml (la descripción la
//    escribe un cliente: "<img onerror=…>" debe salir como texto, nunca como
//    etiqueta). Los valores que no son texto libre (idioma, sentido) se
//    eligen de una lista cerrada.
//  - Política de contenido dentro del documento: sin scripts, sin red, sin
//    imágenes externas (solo estilos en línea). El logo va dibujado en SVG
//    dentro del mismo HTML.
//  - Aquí no se enmascara ni se desenmascara nada: la pantalla pasa los datos
//    tal como los dio el servidor (lo de terceros ya viene "••••1234" y
//    "Laura G. D.").
// =============================================================

// Colores de la identidad GlobitiFib (los mismos de theme/index.ts)
const C = {
  primary: '#0B1A2C',
  logoAccent: '#E8CB93',
  gold: '#D9B77E',
  text: '#0B1A2C',
  muted: '#5C6573',
  border: '#EDE5D8',
  inText: '#17694A',
  outText: '#A3391F',
  primary50: '#F6EBD6',
  primary700: '#7A5A1E',
};

/**
 * Escapa un texto para meterlo en HTML (contenido o atributo entre comillas).
 * null/undefined → ''. Quita además los caracteres de control (salvo salto
 * de línea y tabulación), que no tienen nada que hacer en un comprobante.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
}

/** Logo de GlobitiFib: la "G" azul noche sobre dorado (mismo dibujo de components/Logo.tsx). */
function logoSvg() {
  return `<svg width="40" height="40" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
    + `<rect width="40" height="40" rx="11" fill="${C.gold}"/>`
    + `<path d="M27.1 14.4A9 9 0 1 0 29 20.5H20.8" fill="none" stroke="${C.primary}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`
    + `</svg>`;
}

/**
 * HTML completo del comprobante. Todos los textos llegan YA traducidos al
 * idioma activo de la app (la pantalla usa t()); aquí solo se escapan.
 * @param {{
 *   lang: string,
 *   appName: string,
 *   kindLabel: string,
 *   title: string,
 *   amountText: string,
 *   direction: string,
 *   date?: string,
 *   rows: { label: string, value: string, sub?: string | null }[],
 *   codeLabel?: string,
 *   code: string,
 *   simulation: string,
 *   footer?: string,
 *   notes?: string[],
 *   qrSvg?: string,
 *   qrCaption?: string,
 * }} r
 *
 * Paso 8.5: rows llega ya en el orden de banco real (receiptLayout.ts, con
 * la Referencia dentro); codeLabel vacío = no se repite el código al final.
 * qrSvg: el QR verificable dibujado por qrSvgMarkup (solo rectángulos; NUNCA
 * texto del servidor): se acepta solo si tiene esa forma exacta.
 * @returns {string}
 */
export function buildReceiptHtml(r) {
  const lang = r.lang === 'en' ? 'en' : 'es';
  const amountColor = r.direction === 'in' ? C.inText : r.direction === 'out' ? C.outText : C.text;
  const rows = (Array.isArray(r.rows) ? r.rows : [])
    .filter((row) => row && (row.value || row.sub))
    .map((row) => `<tr><th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}`
      + (row.sub ? `<div class="sub">${escapeHtml(row.sub)}</div>` : '')
      + `</td></tr>`)
    .join('');
  // QR: solo el SVG que arma qrSvgMarkup (rect + un path de M/h/v/z con números)
  const qr = typeof r.qrSvg === 'string' && isQrSvg(r.qrSvg)
    ? `<div class="qr">${r.qrSvg}${r.qrCaption ? `<p>${escapeHtml(r.qrCaption)}</p>` : ''}</div>` : '';
  const notes = (Array.isArray(r.notes) ? r.notes : [])
    .filter(Boolean)
    .map((n) => `<p class="note">${escapeHtml(n)}</p>`)
    .join('');
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(r.appName)} · ${escapeHtml(r.code)}</title>
<style>
  @page { margin: 24mm 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, "Open Sans", Arial, sans-serif; color: ${C.text}; }
  .card { border: 1px solid ${C.border}; border-top: 6px solid ${C.primary}; border-radius: 14px; padding: 24px; max-width: 560px; margin: 0 auto; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 20px; font-weight: 700; }
  .brand span { color: ${C.primary}; }
  .kind { font-size: 12px; font-weight: 600; color: ${C.primary700}; background: ${C.primary50}; padding: 3px 10px; border-radius: 999px; }
  h1 { font-size: 18px; margin: 0; }
  .amount { font-size: 32px; font-weight: 700; margin: 8px 0 4px; color: ${amountColor}; }
  .date { font-size: 13px; color: ${C.muted}; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { padding: 10px 0; border-top: 1px solid ${C.border}; font-size: 14px; vertical-align: top; }
  th { text-align: left; font-weight: 400; color: ${C.muted}; width: 40%; padding-right: 12px; }
  td { text-align: right; font-weight: 600; word-break: break-word; }
  .sub { font-size: 12px; font-weight: 400; color: ${C.muted}; margin-top: 2px; }
  .code td { font-weight: 700; letter-spacing: 0.5px; }
  .note { font-size: 13px; color: ${C.text}; margin: 12px 0 0; }
  .simulation { margin-top: 16px; padding-top: 14px; border-top: 1px solid ${C.border}; text-align: center; font-size: 12px; font-weight: 600; color: ${C.muted}; }
  .footer { text-align: center; font-size: 11px; color: ${C.muted}; margin-top: 14px; }
  .qr { text-align: center; margin-top: 18px; }
  .qr p { font-size: 12px; color: ${C.muted}; margin: 6px 0 0; }
  h1.in { color: ${C.inText}; } h1.out { color: ${C.outText}; }
</style>
</head>
<body>
<div class="card">
  <div class="head">
    <div class="brand">${logoSvg()}${brandName(r.appName)}</div>
    <div class="kind">${escapeHtml(r.kindLabel)}</div>
  </div>
  <h1 class="${r.direction === 'in' ? 'in' : r.direction === 'out' ? 'out' : ''}">${escapeHtml(r.title)}</h1>
  <p class="amount">${escapeHtml(r.amountText)}</p>
  ${r.date ? `<p class="date">${escapeHtml(r.date)}</p>` : ''}
  <table>
    ${rows}
    ${r.codeLabel ? `<tr class="code"><th scope="row">${escapeHtml(r.codeLabel)}</th><td>${escapeHtml(r.code)}</td></tr>` : ''}
  </table>
  ${notes}
  ${qr}
  <!-- Paso de reclamos (migración 27, pendiente): aquí irá "¿Algún problema con este movimiento?" -->
  <p class="simulation">${escapeHtml(r.simulation)}</p>
</div>
${r.footer ? `<p class="footer">${escapeHtml(r.footer)}</p>` : ''}
</body>
</html>`;
}

/** ¿Es exactamente un SVG de qrSvgMarkup? (nada de texto, enlaces ni scripts) */
export function isQrSvg(svg) {
  return /^<svg width="\d{1,4}" height="\d{1,4}" viewBox="0 0 \d{1,3} \d{1,3}" xmlns="http:\/\/www\.w3\.org\/2000\/svg" shape-rendering="crispEdges" aria-hidden="true"><rect width="\d{1,3}" height="\d{1,3}" fill="#FFFFFF"\/><path d="[Mhvz0-9 -]*" fill="#000000"\/><\/svg>$/.test(svg);
}

/** "GlobitiFib": la primera palabra en el color del texto y el resto en azul (como el logo de la app). */
function brandName(name) {
  const [first, ...rest] = String(name ?? '').split(' ');
  return escapeHtml(first) + (rest.length ? ` <span>${escapeHtml(rest.join(' '))}</span>` : '');
}


/**
 * Nombre fijo del PDF: "Comprobante-GB261111-ABCDEF12.pdf". Solo letras ASCII,
 * dígitos y guiones (el código viene del servidor; nunca se arma una ruta con
 * "/" o ".." que salga de la carpeta).
 * @param {string} code
 */
export function receiptPdfName(code, prefix = 'Comprobante') {
  const clean = String(code ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  // Paso 8.5: el paz y salvo usa el prefijo "PazYSalvo" (lista cerrada)
  const name = prefix === 'PazYSalvo' ? 'PazYSalvo' : 'Comprobante';
  return `${name}-${clean || 'GB'}.pdf`;
}
