// =============================================================
// Global Bank · lib/loans/labels.ts  (Paso 8.5)
// Textos traducidos de créditos y reclamos (estado, destino, avisos, tipo de
// problema). Las claves se escriben completas (sin armarlas con variables)
// para que tests/check-i18n.mjs verifique que existen en es.json y en.json.
// Los destinos y tipos de problema usan las etiquetas es/en de
// shared/validation.js (LOAN_PURPOSES, CLAIM_CATEGORIES), la misma fuente que
// la lista del servidor.
// Sin React Native: se prueba con tests/check-loans-rpc.mjs.
// =============================================================

import { CLAIM_CATEGORIES, LOAN_PURPOSES } from '../../../shared/validation.js';
import { formatMoney } from '../accounts/core.js';
import type { Translate } from '../errors';
import type { Lang } from '../i18n';

/** Opción de las listas de shared/validation.js: { code, es, en }. */
export type Option = { code: string; es: string; en: string };

export type Tone = 'info' | 'success' | 'warn' | 'error' | 'neutral';

/** Nombre del estado de un crédito. */
export function loanStatusLabel(status: string, t: Translate): string {
  switch (status) {
    case 'en_estudio': return t('loans.statusStudy');
    case 'aprobado': return t('loans.statusOffer');
    case 'rechazado': return t('loans.statusRejected');
    case 'cancelado': return t('loans.statusCancelled');
    case 'vencido': return t('loans.statusExpired');
    case 'activo': return t('loans.statusActive');
    case 'en_mora': return t('loans.statusOverdue');
    case 'pagado': return t('loans.statusPaid');
    default: return t('loans.statusStudy');
  }
}

/** Color del chip de estado. */
export function loanStatusTone(status: string): Tone {
  switch (status) {
    case 'aprobado': return 'info';
    case 'activo': return 'success';
    case 'pagado': return 'success';
    case 'en_mora': return 'error';
    case 'en_estudio': return 'warn';
    default: return 'neutral';
  }
}

/** Etiqueta del destino del crédito en el idioma activo. */
export function purposeLabel(code: string | null, lang: Lang): string {
  const o = (LOAN_PURPOSES as Option[]).find((p) => p.code === code);
  return o ? (lang === 'en' ? o.en : o.es) : (code ?? '');
}

/**
 * V2.23.0 (43): etapa del proceso del crédito (process_stage del servidor) en
 * texto claro para el cliente: título corto y una explicación.
 */
export function processStageText(stage: string, t: Translate): { label: string; body: string; tone: Tone } {
  switch (stage) {
    case 'recibida': return { label: t('loans.stageReceived'), body: t('loans.stageReceivedBody'), tone: 'warn' };
    case 'en_estudio': return { label: t('loans.stageStudy'), body: t('loans.stageStudyBody'), tone: 'warn' };
    case 'pendiente_aclaracion': return { label: t('loans.stageClarification'), body: t('loans.stageClarificationBody'), tone: 'error' };
    case 'oferta_pendiente': return { label: t('loans.stageOffer'), body: t('loans.stageOfferBody'), tone: 'info' };
    case 'oferta_aceptada_desembolsada': return { label: t('loans.stageDisbursed'), body: t('loans.stageDisbursedBody'), tone: 'success' };
    case 'oferta_rechazada': return { label: t('loans.stageOfferRejected'), body: t('loans.stageOfferRejectedBody'), tone: 'neutral' };
    case 'rechazada_por_banco': return { label: t('loans.stageRejected'), body: t('loans.stageRejectedBody'), tone: 'error' };
    case 'cancelada': return { label: t('loans.stageCancelled'), body: t('loans.stageCancelledBody'), tone: 'neutral' };
    case 'vencida': return { label: t('loans.stageExpired'), body: t('loans.stageExpiredBody'), tone: 'neutral' };
    case 'desembolsada_activa': return { label: t('loans.stageActive'), body: t('loans.stageActiveBody'), tone: 'success' };
    case 'en_mora': return { label: t('loans.stageOverdue'), body: t('loans.stageOverdueBody'), tone: 'error' };
    case 'pagada': return { label: t('loans.stagePaid'), body: t('loans.stagePaidBody'), tone: 'success' };
    default: return { label: t('loans.stageReceived'), body: t('loans.stageReceivedBody'), tone: 'warn' };
  }
}

/** Estado de una propuesta de reestructuración (41). */
export function restructuringStatusLabel(status: string, t: Translate): string {
  switch (status) {
    case 'aceptada': return t('loans.restrStatusAccepted');
    case 'rechazada': return t('loans.restrStatusRejected');
    case 'cancelada': return t('loans.restrStatusCancelled');
    case 'vencida': return t('loans.restrStatusExpired');
    default: return t('loans.restrStatusProposed');
  }
}

/** Nombre de un evento de la liquidación ("¿Cómo se calculó?", 41). */
export function liquidationEventLabel(event: string, t: Translate): string {
  switch (event) {
    case 'desembolso': return t('loans.liqEventDisbursement');
    case 'pago_cuota': return t('loans.liqEventInstallment');
    case 'pago_total': return t('loans.liqEventPayoff');
    case 'pago_parcial': return t('loans.liqEventPartial');
    case 'abono_capital': return t('loans.liqEventPrepayment');
    case 'reestructuracion': return t('loans.liqEventRestructuring');
    case 'condonacion': return t('loans.liqEventCondonation');
    case 'reverso_pago': return t('loans.liqEventReversal');
    default: return t('loans.liqEventHistoric');
  }
}

/** Explicación en lenguaje claro de cómo se calcula cada evento (sin números: los da el servidor). */
export function liquidationEventFormula(event: string, currency: 'COP' | 'USD', t: Translate, reduces?: string | null): string {
  switch (event) {
    case 'desembolso': return currency === 'USD' ? t('loans.liqFormulaDisbursementUsd') : t('loans.liqFormulaDisbursement');
    case 'pago_cuota': case 'pago_total': case 'historico':
      return currency === 'USD' ? t('loans.liqFormulaPaymentUsd') : t('loans.liqFormulaPayment');
    case 'pago_parcial': return t('loans.liqFormulaPartial');
    case 'abono_capital': return reduces === 'plazo' ? t('loans.liqFormulaPrepayTerm') : t('loans.liqFormulaPrepayInstallment');
    case 'reestructuracion': return t('loans.liqFormulaRestructuring');
    case 'condonacion': return t('loans.liqFormulaCondonation');
    case 'reverso_pago': return t('loans.liqFormulaReversal');
    default: return '';
  }
}

/** Etiqueta del tipo de problema de un reclamo. */
export function claimCategoryLabel(code: string | null, lang: Lang): string {
  const o = (CLAIM_CATEGORIES as Option[]).find((p) => p.code === code);
  return o ? (lang === 'en' ? o.en : o.es) : (code ?? '');
}

/** Nombre del estado de un reclamo. */
export function claimStatusLabel(status: string, t: Translate): string {
  switch (status) {
    case 'radicado': return t('claims.statusFiled');
    case 'en_tramite': return t('claims.statusInProgress');
    case 'resuelto_a_favor': return t('claims.statusResolvedFavor');
    case 'resuelto_en_contra': return t('claims.statusResolvedAgainst');
    case 'cancelado': return t('claims.statusCancelled');
    default: return t('claims.statusFiled');
  }
}

export function claimStatusTone(status: string): Tone {
  switch (status) {
    case 'radicado': return 'warn';
    case 'en_tramite': return 'info';
    case 'resuelto_a_favor': return 'success';
    case 'resuelto_en_contra': return 'error';
    default: return 'neutral';
  }
}

/**
 * Fecha de calendario del servidor ("2026-11-20", sin hora) como día local:
 * "20 de noviembre de 2026". Se arma con sus partes (no con new Date(iso), que
 * la tomaría en UTC y podría mostrar el día anterior).
 */
export function formatDay(day: string | null, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day ?? ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  try {
    return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
}

/** Fecha corta de una cuota: "20 nov 2026". */
export function formatDayShort(day: string | null, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day ?? ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  try {
    return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
}

type Notice = {
  type: string; code: string; date: string; amountCents: number | null; number: number | null;
  lateDays: number | null; lateInterestCents: number | null; daysLeft: number | null;
  /** V2.11.0 (31): moneda del crédito (COP si no llega) */
  currency?: 'COP' | 'USD';
};

/** Título y texto de un aviso de mis_avisos_prestamos (traducido por tipo). */
export function loanNoticeText(n: Notice, t: Translate, lang: Lang): { title: string; body: string; tone: Tone } {
  const formatCOP = (c: number | null | undefined) => formatMoney(c, n.currency ?? 'COP', lang);
  const amount = formatCOP(n.amountCents);
  switch (n.type) {
    case 'cuota_vencida':
      return {
        title: t('loans.noticeOverdueTitle', { code: n.code }),
        body: t('loans.noticeOverdueBody', {
          number: n.number ?? '', date: formatDay(n.date, lang), days: n.lateDays ?? 0, amount,
          late: formatCOP(n.lateInterestCents ?? 0),
        }),
        tone: 'error',
      };
    case 'cuota_por_vencer':
      return {
        title: t('loans.noticeDueTitle', { code: n.code }),
        body: n.daysLeft === 0
          ? t('loans.noticeDueToday', { number: n.number ?? '', amount })
          : t('loans.noticeDueBody', { number: n.number ?? '', date: formatDay(n.date, lang), days: n.daysLeft ?? 0, amount }),
        tone: 'warn',
      };
    case 'oferta_por_vencer':
      return {
        title: t('loans.noticeOfferEndingTitle', { code: n.code }),
        body: t('loans.noticeOfferEndingBody', { amount }),
        tone: 'warn',
      };
    default:
      return {
        title: t('loans.noticeOfferTitle', { code: n.code }),
        body: t('loans.noticeOfferBody', { amount }),
        tone: 'info',
      };
  }
}
