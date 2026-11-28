// =============================================================
// GlobitiFib · lib/accounts/labels.ts
// Textos traducidos de una cuenta (nombre, tipo, categoría, estado).
// Las claves se escriben completas (sin armarlas con variables) para que
// tests/check-i18n.mjs verifique que existen en es.json y en.json.
// =============================================================

import type { Account } from '../api';
import type { Translate } from '../errors';

export function typeLabel(a: Pick<Account, 'type'>, t: Translate): string {
  return a.type === 'corriente' ? t('accounts.typeCorriente') : t('accounts.typeAhorros');
}

export function categoryLabel(a: Pick<Account, 'category'>, t: Translate): string {
  return a.category === 'empresa' ? t('accounts.categoryEmpresa') : t('accounts.categoryPersonal');
}

export function statusLabel(a: Pick<Account, 'status'>, t: Translate): string {
  if (a.status === 'cerrada') return t('accounts.statusClosed');
  return a.status === 'bloqueada' ? t('accounts.statusBlocked') : t('accounts.statusActive');
}

/** Alias de la cuenta o, si no tiene, "Cuenta de ahorros" / "Cuenta corriente". */
export function accountName(a: Pick<Account, 'alias' | 'type'>, t: Translate): string {
  if (a.alias) return a.alias;
  return a.type === 'corriente' ? t('accounts.defaultCorriente') : t('accounts.defaultAhorros');
}

// ---------- Comprobantes (Paso 7) ----------

/** Nombre del tipo de operación de un comprobante. */
export function receiptKindLabel(kind: string, t: Translate): string {
  switch (kind) {
    case 'transferencia': return t('receipt.kindTransfer');
    case 'consignacion': return t('receipt.kindDeposit');
    case 'retiro': return t('receipt.kindWithdraw');
    case 'abono_admin': return t('receipt.kindAdminCredit');
    case 'debito_admin': return t('receipt.kindAdminDebit');
    case 'reverso': return t('receipt.kindReversal');
    case 'devolucion_retiro': return t('receipt.kindWithdrawRefund');
    // Créditos (V2.6.0 · 26)
    case 'desembolso_prestamo': return t('receipt.kindLoanDisbursement');
    case 'pago_cuota_prestamo': return t('receipt.kindLoanInstallment');
    case 'pago_total_prestamo': return t('receipt.kindLoanPayoff');
    case 'abono_capital_prestamo': return t('receipt.kindLoanPrepayment');
    // V2.23.0 (43) y V2.22.0 (42)
    case 'pago_parcial_prestamo': return t('receipt.kindLoanPartial');
    case 'compra_tarjeta': return t('receipt.kindCardPurchase');
    case 'avance_tarjeta': return t('receipt.kindCardAdvance');
    case 'pago_tarjeta': return t('receipt.kindCardPayment');
    // V2.24.0 (44)
    case 'cargo_tarjeta': return t('receipt.kindCardFee');
    default: return t('receipt.kindOther');
  }
}

/**
 * Título del comprobante según el tipo y el sentido para el cliente (Paso 8.5,
 * estructura de banco real con la identidad de GlobitiFib): "Envío
 * realizado", "Envío recibido", "Pago de cuota", "Retiro sin tarjeta"…
 * El retiro sin tarjeta se reconoce SOLO por la descripción que pone el
 * servidor con el tipo 'retiro' (un cliente no escribe descripciones de retiros).
 */
export function receiptTitle(kind: string, direction: string, t: Translate, description?: string | null): string {
  switch (kind) {
    case 'transferencia':
      if (direction === 'both') return t('receipt.titleTransferOwn');
      if (direction === 'in') return t('receipt.titleTransferIn');
      return t('receipt.titleTransferOut');
    case 'pago_cuota_prestamo': return t('receipt.titleLoanInstallment');
    case 'pago_total_prestamo': return t('receipt.titleLoanPayoff');
    case 'abono_capital_prestamo': return t('receipt.titleLoanPrepayment');
    case 'desembolso_prestamo': return t('receipt.titleLoanDisbursement');
    case 'pago_parcial_prestamo': return t('receipt.titleLoanPartial');
    case 'compra_tarjeta': return t('receipt.titleCardPurchase');
    case 'avance_tarjeta': return t('receipt.titleCardAdvance');
    case 'pago_tarjeta': return t('receipt.titleCardPayment');
    case 'cargo_tarjeta': return t('receipt.titleCardFee');
    case 'retiro':
      return description === 'Retiro sin tarjeta en cajero' || description === 'Retiro sin tarjeta (código reservado)'
        ? t('receipt.titleCardless') : t('receipt.titleWithdraw');
    case 'consignacion': return t('receipt.titleDeposit');
    case 'abono_admin': return t('receipt.titleAdminCredit');
    case 'debito_admin': return t('receipt.titleAdminDebit');
    case 'reverso': return t('receipt.titleReversal');
    case 'devolucion_retiro': return t('receipt.titleWithdrawRefund');
    default: return receiptKindLabel(kind, t);
  }
}

// ---------- Textos que pone el SERVIDOR (en español) ----------
// B-2 (revisión del Paso 8): un cliente puede escribir en la descripción de
// su transferencia "Asignación del administrador" o "Reverso de GB…: x". Para
// que eso NUNCA se vea como un texto del banco, cada texto se traduce SOLO en
// su contexto:
//  - los NOMBRES de las cuentas del sistema, solo si ese lado es del sistema
//    (el servidor lo manda sin número de cuenta);
//  - cada DESCRIPCIÓN por defecto, solo con el tipo de operación que la pone.
// Cualquier otro texto (lo que escribió el cliente) se muestra tal cual.
// Se buscan solo claves PROPIAS de las tablas: "constructor", "toString" o
// "__proto__" no toman nada heredado del prototipo.

const SYSTEM_NAMES: Record<string, string> = {
  'Caja GlobitiFib (efectivo)': 'receipt.systemCash',
  'Tesorería GlobitiFib': 'receipt.systemTreasury',
  'GlobitiFib': 'common.appName',
  // Retiro sin tarjeta (migración 19)
  'Retiros sin tarjeta GlobitiFib': 'receipt.systemCardless',
  // Créditos (migración 26): origen de los desembolsos y destino de los pagos
  'Cartera de créditos GlobitiFib': 'receipt.systemLoans',
  // V2.9.0 (29): las mismas cuentas del sistema en USD
  'Caja GlobitiFib USD (efectivo)': 'receipt.systemCash',
  'Tesorería GlobitiFib USD': 'receipt.systemTreasury',
  'Retiros sin tarjeta GlobitiFib USD': 'receipt.systemCardless',
  'Cartera de créditos GlobitiFib USD': 'receipt.systemLoans',
  // V2.10.0 (30): Posición de cambio (lado del banco en un cambio de moneda)
  'Posición de cambio GlobitiFib COP': 'receipt.systemFx',
  'Posición de cambio GlobitiFib USD': 'receipt.systemFx',
  // V2.22.0 (42): tarjeta de crédito (cartera y liquidación de comercios simulada)
  'Cartera de tarjetas GlobitiFib': 'receipt.systemCards',
  'Cartera de tarjetas GlobitiFib USD': 'receipt.systemCards',
  'Liquidación de comercios (simulada)': 'receipt.systemMerchants',
  'Liquidación de comercios USD (simulada)': 'receipt.systemMerchants',
  // V2.24.0 (44): ingresos por los cobros de la tarjeta (costo, retiros, otra red y cuota de manejo)
  'Ingresos por comisiones de tarjetas': 'receipt.systemCardFees',
  'Ingresos por comisiones de tarjetas USD': 'receipt.systemCardFees',
  // V2.25.0 (45): salidas externas simuladas (llave Bre-B y otros bancos)
  'Salidas externas GlobitiFib': 'receipt.systemExternal',
  'Salidas externas GlobitiFib USD': 'receipt.systemExternal',
  'Envíos de tarjetas GlobitiFib': 'receipt.systemCardShipping',   // 49
  'Envíos de tarjetas GlobitiFib USD': 'receipt.systemCardShipping',
};

const DEFAULT_DESCRIPTIONS: Record<string, Record<string, string>> = {
  consignacion: {
    'Consignación simulada': 'receipt.defaultDeposit',
  },
  retiro: {
    'Retiro simulado': 'receipt.defaultWithdraw',
    'Retiro sin tarjeta (código reservado)': 'receipt.defaultCardless',
    'Retiro sin tarjeta en cajero': 'receipt.defaultCardlessAtm',
  },
  devolucion_retiro: {
    'Devolución de retiro sin tarjeta vencido': 'receipt.defaultCardlessExpired',
    'Devolución de retiro sin tarjeta cancelado': 'receipt.defaultCardlessCancelled',
    'Devolución de retiro sin tarjeta cancelado por el banco': 'receipt.defaultCardlessCancelledBank',
  },
  abono_admin: {
    'Asignación del administrador': 'receipt.defaultAdminCredit',
    'Asignación general del administrador': 'receipt.defaultAdminCreditAll',
  },
  debito_admin: {
    'Ajuste del administrador': 'receipt.defaultAdminDebit',
  },
};

const own = (o: Record<string, string>, k: string) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/**
 * Nombre de una parte de la operación. Se traduce solo si es una cuenta del
 * SISTEMA (sin número); el de una persona (o el que coincida por casualidad con
 * un nombre del sistema) queda tal cual.
 */
export function partyName(name: string | null, number: string | null, t: Translate): string {
  if (!name) return '';
  if (number) return name;
  // Los comprobantes de antes del cambio de marca (migración 68) guardan el
  // nombre viejo de la cuenta del sistema ("Caja Global Bank…"): se traduce igual.
  const key = own(SYSTEM_NAMES, name.replace(/Global Bank|NuvaBank/g, 'GlobitiFib'));
  return typeof key === 'string' ? t(key) : name;
}

/** Descripción de la operación: el texto por defecto se traduce solo con su tipo. */
export function descriptionText(text: string | null, kind: string, t: Translate): string {
  if (!text) return '';
  if (kind === 'consignacion') {
    // Consignación con referencia (migración 20): el número va dentro del texto
    const agent = /^Consignación en corresponsal \(referencia ([0-9]{8})\)$/.exec(text);
    if (agent) return t('receipt.defaultAgentDeposit', { reference: agent[1] });
  }
  if (kind === 'reverso') {
    // Reverso del administrador: "Reverso de <código>: <motivo>"; el motivo
    // (escrito por el administrador) queda tal cual, solo se traduce el comienzo
    const reversal = /^Reverso de (GB\d{6}-[0-9A-F]{8}): ([\s\S]+)$/.exec(text);
    if (reversal) return t('receipt.defaultReversal', { code: reversal[1], reason: reversal[2] });
  }
  // Créditos (migración 26): textos que pone el servidor, solo con su tipo
  if (kind === 'desembolso_prestamo') {
    const m = /^Desembolso del crédito (CR-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultLoanDisbursement', { code: m[1] });
  }
  if (kind === 'pago_cuota_prestamo') {
    const m = /^Pago cuota ([0-9]{1,2})\/([0-9]{1,2}) del crédito (CR-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultLoanInstallment', { number: m[1], of: m[2], code: m[3] });
  }
  if (kind === 'pago_total_prestamo') {
    const m = /^Pago total del crédito (CR-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultLoanPayoff', { code: m[1] });
  }
  if (kind === 'abono_capital_prestamo') {
    const m = /^Abono a capital del crédito (CR-[0-9A-F]{8}) \(reduce (la cuota|el plazo)\)$/.exec(text);
    if (m) {
      return m[2] === 'la cuota'
        ? t('receipt.defaultLoanPrepaymentInstallment', { code: m[1] })
        : t('receipt.defaultLoanPrepaymentTerm', { code: m[1] });
    }
  }
  // V2.23.0 (43): pago parcial de un crédito
  if (kind === 'pago_parcial_prestamo') {
    const m = /^Pago parcial del crédito (CR-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultLoanPartial', { code: m[1] });
  }
  // V2.22.0 (42): tarjeta de crédito (el comercio lo escribió el cliente y queda tal cual)
  if (kind === 'compra_tarjeta') {
    const m = /^Compra con tarjeta (TC-[0-9A-F]{8}) en ([\s\S]+)$/.exec(text);
    if (m) return t('receipt.defaultCardPurchase', { code: m[1], merchant: m[2] });
  }
  if (kind === 'avance_tarjeta') {
    const m = /^Avance de la tarjeta (TC-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultCardAdvance', { code: m[1] });
    // V2.24.0 (44): avance en un cajero de otra red
    const o = /^Avance de la tarjeta (TC-[0-9A-F]{8}) en cajero de otra red$/.exec(text);
    if (o) return t('receipt.defaultCardAdvanceOther', { code: o[1] });
  }
  // V2.24.0 (44): cobros de la tarjeta (los pone el servidor; solo con su tipo)
  if (kind === 'cargo_tarjeta') {
    let m = /^Costo de la tarjeta (TC-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultCardIssueFee', { code: m[1] });
    m = /^Cobro por retiro n\.º ([0-9]{1,4}) del mes \(tarjeta (Básica|Normal|Gold|Premium)\) · tarjeta (TC-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultCardWithdrawalFee', { n: m[1], tier: tierFromLabel(m[2], t), code: m[3] });
    m = /^Cobro por retiro en cajero de otra red · tarjeta (TC-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultCardOtherNetworkFee', { code: m[1] });
    m = /^Cuota de manejo (Básica|Normal|Gold|Premium) · tarjeta (TC-[0-9A-F]{8}) \(corte ([0-9]{4}-[0-9]{2}-[0-9]{2})\)$/.exec(text);
    if (m) return t('receipt.defaultCardMonthlyFee', { tier: tierFromLabel(m[1], t), code: m[2], date: m[3] });
  }
  if (kind === 'pago_tarjeta') {
    const m = /^Pago de la tarjeta (TC-[0-9A-F]{8})$/.exec(text);
    if (m) return t('receipt.defaultCardPayment', { code: m[1] });
  }
  const table = Object.prototype.hasOwnProperty.call(DEFAULT_DESCRIPTIONS, kind) ? DEFAULT_DESCRIPTIONS[kind] : undefined;
  const key = table ? own(table, text) : undefined;
  return typeof key === 'string' ? t(key) : text;
}

/**
 * Contraparte de un movimiento (45): en una salida externa por llave el servidor
 * escribe "Llave Bre-B · Laura G. D." (o "Llave Bre-B"); solo ese comienzo se
 * traduce. El nombre del banco y el titular quedan tal cual.
 */
export function counterpartyText(name: string | null, number: string | null, kind: string, t: Translate): string {
  if (kind === 'transferencia' && name && number) {
    const m = /^Llave Bre-B( · [\s\S]+)?$/.exec(name);
    if (m) return t('transfers.brebKey') + (m[1] ?? '');
  }
  return partyName(name, number, t);
}

/** Nombre del tipo de tarjeta que el servidor escribe en español ("Básica") → traducido ("Normal" de antes de la 46 = Gold). */
function tierFromLabel(label: string, t: Translate): string {
  return label === 'Básica' ? t('cards.tierBasic') : label === 'Premium' ? t('cards.tierPremium') : t('cards.tierGold');
}
