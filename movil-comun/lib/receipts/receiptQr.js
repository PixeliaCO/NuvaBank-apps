// =============================================================
// GlobitiFib · lib/receipts/receiptQr.js  (Paso 8.5)
// QR verificable de los comprobantes. Funciones PURAS (sin React Native):
// las prueban tests/check-receipt-layout.mjs.
//
//  - El QR lleva SOLO el texto "globitifib://comprobante/<CÓDIGO>" (nada de
//    montos, nombres ni cuentas): quien lo escanea con la app de GlobitiFib
//    abre /comprobante/<código> y el servidor (get_receipt) decide; si no es
//    una de las partes del movimiento responde "Comprobante no encontrado.".
//  - El escáner rechaza cualquier QR que no tenga EXACTAMENTE ese formato
//    (sin espacios, sin mayúsculas/minúsculas mezcladas en el esquema, sin
//    consulta ni fragmento, con el código real GB + AAMMDD + "-" + 8
//    hexadecimales, el mismo de isReceiptCode en lib/accounts/core.js).
//  - qrSvgMarkup arma el SVG del PDF a partir de la matriz del QR (la calcula
//    la librería "qrcode" en qrMatrix.ts): solo rectángulos negros sobre
//    blanco, sin texto del servidor ni enlaces (src/href).
// =============================================================

export const RECEIPT_QR_PREFIX = 'globitifib://comprobante/';
/**
 * Formato exacto del contenido del QR (código real de transactions.receipt_code).
 * También acepta "globalbank://" (comprobantes impresos antes del cambio de marca).
 */
export const RECEIPT_QR_RX = /^(?:globitifib|globalbank):\/\/comprobante\/(GB[0-9]{6}-[0-9A-F]{8})$/;

/** Texto del QR de un comprobante, o null si el código no tiene la forma real. */
export function receiptQrText(code) {
  const c = String(code ?? '');
  return /^GB[0-9]{6}-[0-9A-F]{8}$/.test(c) ? RECEIPT_QR_PREFIX + c : null;
}

/**
 * Código del comprobante leído de un QR, o null si el QR no es EXACTAMENTE
 * "globitifib://comprobante/GB……-……". Largo máximo para no procesar basura.
 * @param {unknown} text
 */
export function parseReceiptQr(text) {
  if (typeof text !== 'string' || text.length > 64) return null;
  const m = RECEIPT_QR_RX.exec(text);
  return m ? m[1] : null;
}

/**
 * SVG del QR (para el PDF). isDark(fila, columna) dice si el módulo es negro.
 * Lleva el margen blanco de 4 módulos que exige el estándar.
 * @param {number} size  módulos por lado
 * @param {(row: number, col: number) => boolean} isDark
 * @param {number} [px]  tamaño en puntos del dibujo
 */
export function qrSvgMarkup(size, isDark, px = 132) {
  const n = Number.isInteger(size) && size > 0 && size <= 177 ? size : 0;
  if (!n) return '';
  const quiet = 4;
  const total = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  const s = Number.isFinite(px) && px > 0 ? Math.round(px) : 132;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${total} ${total}" xmlns="http://www.w3.org/2000/svg" `
    + `shape-rendering="crispEdges" aria-hidden="true"><rect width="${total}" height="${total}" fill="#FFFFFF"/>`
    + `<path d="${d}" fill="#000000"/></svg>`;
}
