// =============================================================
// Global Bank · lib/receipts/receiptPdf.ts  (Pasos 8 y 8.5)
// Datos del comprobante que SALEN del celular (PDF y texto compartido).
//
// M-1 (revisión del Paso 8), misma regla que "Compartir como texto" (B-3 del
// Paso 7): lo que sale del celular lleva TODOS los números enmascarados
// ("••••1234", también el de la cuenta propia) y NINGÚN saldo. En el PDF el
// nombre propio puede ir completo (sirve como prueba de pago); el de terceros
// ya viene enmascarado del servidor y nunca se desenmascara.
//
// Paso 8.5: el PDF sigue la MISMA estructura de banco real que la pantalla
// (receiptLayout.ts, modo 'pdf': sin saldos) y lleva el QR verificable como
// SVG dentro del HTML (qrSvg, armado con qrMatrix.ts; el HTML solo acepta un
// SVG con la forma exacta de qrSvgMarkup).
//
// Sin React Native: se prueba con tests/check-history.mjs y
// tests/check-receipt-layout.mjs.
// =============================================================

import { receiptKindLabel } from '../accounts/labels';
import type { Account, Receipt } from '../api';
import type { Translate } from '../errors';
import type { Lang } from '../i18n';
import { buildReceiptHtml } from './receiptHtml.js';
import { amountSign, receiptLayout, shownNumber } from './receiptLayout';

export { amountSign };

/** Número que sale del celular: siempre "••••1234" (el ajeno ya viene así del servidor). */
export function shareNumber(n: string | null): string {
  return shownNumber(n);
}

/** HTML del comprobante en PDF, en el idioma activo de la app. */
export function receiptPdfHtml(
  r: Receipt,
  t: Translate,
  lang: Lang,
  opts: { ownAccounts?: Pick<Account, 'number' | 'alias' | 'type'>[]; qrSvg?: string } = {},
): string {
  const l = receiptLayout(r, t, lang, { mode: 'pdf', ownAccounts: opts.ownAccounts });
  return buildReceiptHtml({
    lang,
    appName: t('common.appName'),
    kindLabel: receiptKindLabel(r.kind, t),
    title: l.title,
    amountText: l.amountText,
    direction: r.direction,
    rows: l.rows.map((row) => ({ label: row.label, value: row.value, sub: row.sub ?? null })),
    codeLabel: '',
    code: r.code,
    simulation: l.simulation,
    notes: r.reversedBy ? [t('receipt.reversedNote')] : [],
    qrSvg: opts.qrSvg,
    qrCaption: opts.qrSvg ? t('receipt.qrCaption') : undefined,
  });
}
