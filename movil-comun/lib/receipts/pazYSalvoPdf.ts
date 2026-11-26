// =============================================================
// Global Bank · lib/receipts/pazYSalvoPdf.ts  (Paso 8.5)
// Filas del paz y salvo de un crédito (pantalla y PDF) y su HTML, con la
// misma plantilla del comprobante (logo en SVG, todo escapado, sin red) y el
// aviso de simulación. Lleva el nombre del titular (es su certificado), el
// documento ENMASCARADO tal como lo da el servidor y el código de
// verificación (HMAC del servidor). Sin React Native: lo prueba
// tests/check-loans-rpc.mjs.
// =============================================================

import { formatMoney } from '../accounts/core.js';
import { formatDateTime } from '../accounts/dates';
import type { PazYSalvo } from '../api';
import type { Translate } from '../errors';
import type { Lang } from '../i18n';
import { buildReceiptHtml } from './receiptHtml.js';

export type CertRow = { label: string; value: string };

/** Filas del paz y salvo, en orden. */
export function pazYSalvoRows(p: PazYSalvo, t: Translate, lang: Lang): CertRow[] {
  const doc = [p.docType ?? '', p.docNumberMasked ?? ''].filter(Boolean).join(' ');
  // V2.11.0 (31): en la moneda del crédito
  const money = (c: number | null | undefined) => formatMoney(c, p.currency, lang);
  return [
    { label: t('loans.certHolder'), value: p.holderName },
    ...(doc ? [{ label: t('loans.certDoc'), value: doc }] : []),
    { label: t('loans.certLoan'), value: p.code },
    { label: t('loans.amount'), value: money(p.amountCents) },
    { label: t('loans.disbursedAt'), value: formatDateTime(p.disbursedAt ?? '', lang) },
    { label: t('loans.certPaidAt'), value: formatDateTime(p.paidAt ?? '', lang) },
    { label: t('loans.certTotalPaid'), value: money(p.totalPaidCents) },
    { label: t('loans.certInterestPaid'), value: money(p.interestPaidCents) },
    ...(p.lastPaymentReceipt ? [{ label: t('loans.certLastReceipt'), value: p.lastPaymentReceipt }] : []),
    { label: t('loans.certVerification'), value: p.verificationCode },
    { label: t('loans.certIssuedAt'), value: formatDateTime(p.issuedAt ?? '', lang) },
  ].filter((r) => r.value);
}

/** Texto que certifica el paz y salvo. */
export function pazYSalvoStatement(p: PazYSalvo, t: Translate): string {
  return t('loans.certStatement', { name: p.holderName, code: p.code });
}

/** HTML del paz y salvo en PDF (idioma activo de la app). */
export function pazYSalvoHtml(p: PazYSalvo, t: Translate, lang: Lang): string {
  return buildReceiptHtml({
    lang,
    appName: t('common.appName'),
    kindLabel: t('loans.certKind'),
    title: t('loans.certTitle'),
    amountText: p.code,
    direction: 'neutral',
    rows: pazYSalvoRows(p, t, lang).map((r) => ({ label: r.label, value: r.value })),
    codeLabel: '',
    code: p.code,
    simulation: t('loans.certSimulation'),
    notes: [pazYSalvoStatement(p, t)],
  });
}
