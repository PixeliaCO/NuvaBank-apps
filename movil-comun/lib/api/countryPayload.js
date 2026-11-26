// =============================================================
// Global Bank · lib/api/countryPayload.js  (V2.12.0 · 32)
// Funciones PURAS para el CAMBIO DE PAÍS: arman los argumentos de
// solicitar_cambio_pais y leen mis_cambios_pais / cancelar_cambio_pais sin
// confiar en la forma. Las usa lib/api/index.ts y la prueba de punta a punta.
//
// Reglas (las aplica el servidor): personas mayores de edad (una empresa o un
// menor lo hacen en el banco), una solicitud abierta a la vez, dirección,
// celular y código postal válidos en el país de destino, residencia fiscal y,
// si su documento no sirve allá, uno que sí. El BANCO la revisa (KYC y
// sanciones) y la aprueba o la rechaza; las cuentas y los créditos conservan su
// moneda y los nuevos van en la moneda del país nuevo.
// =============================================================

const COUNTRY_STATUSES = ['pendiente', 'aprobado', 'rechazado', 'cancelado'];

const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Argumentos de solicitar_cambio_pais(p_to_country, p_region, p_city, p_address,
 * p_postal_code, p_phone, p_tax_residence, p_annual_income, p_doc_type,
 * p_doc_number, p_request_id). El documento solo se envía si se escribió.
 * @param {{ toCountry: 'CO' | 'US', region: string, city: string, address: string, postalCode: string,
 *   phone: string, taxResidence: 'CO' | 'US', annualIncome: string, docType?: string | null,
 *   docNumber?: string | null, requestId: string }} q
 */
export function countryChangeArgs(q) {
  const docNumber = str(q.docNumber);
  return {
    p_to_country: q.toCountry === 'US' ? 'US' : 'CO',
    p_region: String(q.region ?? '').trim(),
    p_city: String(q.city ?? '').trim(),
    p_address: String(q.address ?? '').trim(),
    p_postal_code: String(q.postalCode ?? '').trim(),
    p_phone: String(q.phone ?? '').trim(),
    p_tax_residence: q.taxResidence === 'US' ? 'US' : 'CO',
    p_annual_income: String(q.annualIncome ?? ''),
    p_doc_type: docNumber ? str(q.docType) : null,
    p_doc_number: docNumber,
    p_request_id: String(q.requestId),
  };
}

/**
 * Una solicitud de cambio de país (mis_cambios_pais / solicitar / cancelar).
 * @param {unknown} v
 */
export function parseCountryChange(v) {
  const d = v && typeof v === 'object' ? /** @type {Record<string, unknown>} */ (v) : null;
  if (!d || typeof d.id !== 'string') return null;
  const country = (c) => (c === 'US' ? 'US' : 'CO');
  return {
    id: d.id,
    fromCountry: country(d.from_country),
    toCountry: country(d.to_country),
    status: COUNTRY_STATUSES.includes(/** @type {string} */ (d.status)) ? /** @type {string} */ (d.status) : 'pendiente',
    reviewNote: str(d.review_note),
    createdAt: str(d.created_at),
    reviewedAt: str(d.reviewed_at),
    duplicate: d.duplicate === true,
  };
}

/** Lista de mis_cambios_pais (las que no tengan forma válida se descartan). */
export function parseCountryChanges(v) {
  return (Array.isArray(v) ? v : []).map(parseCountryChange).filter(Boolean);
}
