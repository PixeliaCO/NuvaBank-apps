// =============================================================
// Global Bank · lib/receipts/pdfFiles.ts  (Paso 8, B-1 de la revisión)
// Archivos PDF de los comprobantes en el celular.
//  - expo-print deja el PDF con un nombre al azar en el caché. Aquí se mueve
//    a una carpeta PROPIA del caché ("gb-comprobantes") con un nombre fijo
//    "Comprobante-<código>.pdf" (el nombre que ve quien lo recibe).
//  - Al generar uno nuevo se borran los anteriores de esa carpeta (no se
//    acumulan comprobantes en el celular).
//  - Al cerrar sesión se borra la carpeta completa (SessionProvider).
//  - NO se borra justo después de compartir: la app que lo recibe (correo,
//    Drive…) puede leerlo un poco después.
//  - Ningún fallo de archivos rompe el flujo: si no se puede mover, se
//    comparte el archivo original; si no se puede borrar, se ignora.
// =============================================================

import { Directory, File, Paths } from 'expo-file-system';

import { receiptPdfName } from './receiptHtml.js';

const FOLDER = 'gb-comprobantes';

function folder(): Directory {
  return new Directory(Paths.cache, FOLDER);
}

/** Borra los PDF que haya en la carpeta (y la crea si no existe). */
function emptyFolder(dir: Directory): void {
  if (dir.exists) {
    for (const item of dir.list()) {
      try { item.delete(); } catch { /* se ignora: se intenta con el siguiente */ }
    }
  } else {
    dir.create({ intermediates: true, idempotent: true });
  }
}

/**
 * Deja el PDF recién creado por expo-print como "Comprobante-<código>.pdf" en
 * la carpeta propia (borrando los anteriores) y devuelve su uri. Si algo falla,
 * devuelve la uri original para poder compartirlo igual.
 */
export function placeReceiptPdf(tempUri: string, code: string, prefix: 'Comprobante' | 'PazYSalvo' = 'Comprobante'): string {
  try {
    const dir = folder();
    emptyFolder(dir);
    // Se COPIA (no se mueve): si compartir la copia falla, queda el original de respaldo
    const src = new File(tempUri);
    const dest = new File(dir, receiptPdfName(code, prefix));
    src.copy(dest);
    return dest.exists ? dest.uri : tempUri;
  } catch {
    // Se comparte el temporal de expo-print (queda en el caché del sistema)
    return tempUri;
  }
}

/** Borra la carpeta de comprobantes (al cerrar sesión). Nunca lanza. */
export function clearReceiptPdfs(): void {
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch {
    // El cierre de sesión sigue aunque no se pueda borrar
  }
}
