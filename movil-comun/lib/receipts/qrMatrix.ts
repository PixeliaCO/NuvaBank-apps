// =============================================================
// Global Bank · lib/receipts/qrMatrix.ts  (Paso 8.5)
// Matriz del QR con la librería "qrcode" (la misma que usa por dentro
// react-native-qrcode-svg para dibujarlo en pantalla). Con ella el PDF lleva
// el MISMO QR dibujado como SVG (receiptQr.js → qrSvgMarkup).
// =============================================================

import QRCode from 'qrcode';

import { qrSvgMarkup } from './receiptQr.js';

/** SVG del QR con el texto dado ('' si no se pudo generar). Corrección de errores M. */
export function qrSvgFor(text: string, px = 132): string {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    return qrSvgMarkup(size, (r, c) => !!qr.modules.get(r, c), px);
  } catch {
    return '';
  }
}
