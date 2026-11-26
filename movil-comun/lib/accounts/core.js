// =============================================================
// Global Bank · lib/accounts/core.js
// Funciones PURAS (JavaScript estándar, sin React Native) para MOSTRAR
// cuentas y saldos. Las usan lib/api, las pantallas y la prueba
// tests/check-accounts-core.mjs (por eso no es TypeScript).
//
// Aquí NO hay reglas de dinero: el saldo lo calcula y lo guarda el servidor
// (supabase/schema.sql). Esto solo convierte, suma para mostrar el total,
// da formato y enmascara.
//
// Los saldos se manejan en CENTAVOS enteros para no acumular errores de
// coma flotante al sumar (numeric(14,2) cabe de sobra en un entero seguro
// de JavaScript: 99.999.999.999.999 centavos < 2^53).
// =============================================================

/** Largo máximo del alias de una cuenta (accounts.alias: char_length <= 40). */
export const ALIAS_MAX = 40;

/**
 * Convierte un saldo del servidor (número JSON o texto "1250000.50") en
 * centavos enteros. Devuelve null si el valor no es un monto válido.
 * @param {unknown} value
 * @returns {number | null}
 */
export function toCents(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const cents = Math.round(value * 100);
    return Number.isSafeInteger(cents) ? cents : null;
  }
  if (typeof value === 'string') {
    const m = /^(-?)(\d{1,15})(?:\.(\d{1,2}))?$/.exec(value.trim());
    if (!m) return null;
    const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
    if (!Number.isSafeInteger(cents)) return null;
    return m[1] === '-' && cents !== 0 ? -cents : cents;
  }
  return null;
}

/**
 * Suma los saldos (en centavos) de una lista de cuentas para mostrar el total.
 * Si algún saldo no es válido devuelve null (la interfaz no muestra un total
 * equivocado).
 * @param {{ balanceCents: number | null }[]} accounts
 * @returns {number | null}
 */
export function sumBalances(accounts) {
  let total = 0;
  for (const a of accounts ?? []) {
    if (typeof a?.balanceCents !== 'number' || !Number.isSafeInteger(a.balanceCents)) return null;
    total += a.balanceCents;
  }
  return Number.isSafeInteger(total) ? total : null;
}

// =============================================================
// V2.9.0 (29) · Monedas por país: COP (Colombia) y USD (Estados Unidos).
// Formato ISO 4217 SIEMPRE (decisión del cliente, 13 nov 2026), igual que
// _fmt_money del servidor y con los separadores del idioma de la app:
//   español: "COP 1.250.000" · "USD 1.250,50"
//   inglés:  "COP 1,250,000" · "USD 1,250.50"
// COP va sin decimales (redondeo al peso) y USD con dos.
// =============================================================

/** Monedas que maneja el banco. */
export const CURRENCIES = /** @type {const} */ (['COP', 'USD']);

/**
 * Moneda válida: 'USD' o 'COP' (cualquier otro valor o vacío → 'COP', lo que
 * tienen las cuentas y movimientos de antes de la 29).
 * @param {unknown} c
 * @returns {'COP' | 'USD'}
 */
export function currencyOf(c) {
  return c === 'USD' ? 'USD' : 'COP';
}

/** Moneda de un país: US → USD; Colombia (o sin país) → COP (como _currency_of_country). */
export function currencyOfCountry(country) {
  return country === 'US' ? 'USD' : 'COP';
}

/** Decimales de cada moneda: COP 0, USD 2. */
export function currencyDecimals(currency) {
  return currencyOf(currency) === 'USD' ? 2 : 0;
}

// Idioma con el que se formatean los montos. Lo fija I18nProvider (lib/i18n)
// al cambiar el idioma; las pantallas se vuelven a dibujar con el idioma nuevo.
let moneyLang = 'es';

/** Idioma de los montos ('es' o 'en'). Solo lo llama lib/i18n. */
export function setMoneyLanguage(lang) {
  moneyLang = lang === 'en' ? 'en' : 'es';
}

/** Separadores del idioma: { group, decimal }. */
function separators(lang) {
  return (lang ?? moneyLang) === 'en' ? { group: ',', decimal: '.' } : { group: '.', decimal: ',' };
}

/** Miles con el separador del idioma: "1250000" → "1.250.000" (es) o "1,250,000" (en). */
function groupThousands(digits, group) {
  return String(digits).replace(/\B(?=(\d{3})+(?!\d))/g, group);
}

/**
 * Monto en su moneda con formato ISO: "COP 1.250.000" / "USD 1.250,50" (es),
 * "COP 1,250,000" / "USD 1,250.50" (en). COP redondea al peso más cercano (la
 * mitad se aleja de cero), igual que el servidor. null o inválido → "COP —".
 * @param {number | null | undefined} cents
 * @param {unknown} [currency]  'COP' (por defecto) o 'USD'
 * @param {'es' | 'en'} [lang]  por defecto, el idioma de la app
 * @returns {string}
 */
export function formatMoney(cents, currency, lang) {
  const cur = currencyOf(currency);
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents)) return cur + ' —';
  const { group, decimal } = separators(lang);
  const negative = cents < 0;
  const abs = Math.abs(cents);
  if (cur === 'USD') {
    const units = Math.floor(abs / 100);
    const dec = String(abs % 100).padStart(2, '0');
    return (negative ? '-' : '') + 'USD ' + groupThousands(units, group) + decimal + dec;
  }
  const pesos = Math.floor((abs + 50) / 100);
  return (negative && pesos > 0 ? '-' : '') + 'COP ' + groupThousands(pesos, group);
}

/**
 * Tasa de cambio para mostrar (V2.10.0 · 30), como _fx_rate_text del servidor
 * pero con los separadores del idioma: "1 USD = COP 4.000" o, con decimales,
 * "1 USD = COP 4.012,35" (es) / "1 USD = COP 4,012.35" (en). Inválida → "".
 * @param {unknown} rate  pesos por dólar (número o texto del servidor)
 * @param {'es' | 'en'} [lang]
 */
export function formatRate(rate, lang) {
  const n = typeof rate === 'number' ? rate : typeof rate === 'string' && rate.trim() ? Number(rate) : NaN;
  if (!Number.isFinite(n) || n <= 0) return '';
  const { group, decimal } = separators(lang);
  const cents = Math.round(n * 100);
  const units = Math.floor(cents / 100);
  const dec = cents % 100;
  return '1 USD = COP ' + groupThousands(units, group) + (dec ? decimal + String(dec).padStart(2, '0') : '');
}

/**
 * Pesos colombianos: formatMoney(cents, 'COP'). Se conserva para el código que
 * SIEMPRE es en pesos; lo que puede ser en otra moneda usa formatMoney.
 * @param {number | null | undefined} cents
 */
export function formatCOP(cents) {
  return formatMoney(cents, 'COP');
}

/**
 * Saldo total POR MONEDA (nunca se suman pesos con dólares). Devuelve una
 * entrada por cada moneda que tenga alguna cuenta, COP primero:
 * [{ currency: 'COP', cents: 125000000, count: 2 }, { currency: 'USD', … }].
 * cents = null si algún saldo de esa moneda no es válido.
 * @param {{ balanceCents: number | null, currency?: string }[]} accounts
 * @returns {{ currency: 'COP' | 'USD', cents: number | null, count: number }[]}
 */
export function sumBalancesByCurrency(accounts) {
  /** @type {{ currency: 'COP' | 'USD', cents: number | null, count: number }[]} */
  const out = [];
  for (const cur of CURRENCIES) {
    const list = (accounts ?? []).filter((a) => currencyOf(a?.currency) === cur);
    if (list.length) out.push({ currency: cur, cents: sumBalances(list), count: list.length });
  }
  return out;
}

/**
 * Número de cuenta enmascarado: "••••1234" (igual que mask_number del servidor).
 * @param {string | null | undefined} number
 */
export function maskNumber(number) {
  const digits = String(number ?? '').replace(/\D/g, '');
  if (!digits) return '••••';
  return '••••' + digits.slice(-4);
}

/**
 * Número completo en grupos para leerlo mejor: "123 456 7890".
 * @param {string | null | undefined} number
 */
export function groupNumber(number) {
  const digits = String(number ?? '').replace(/\D/g, '');
  if (digits.length !== 10) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

/**
 * Dígitos separados por espacios para el lector de pantalla
 * ("1 2 3 4"), así no los lee como una cifra enorme.
 * @param {string | null | undefined} number
 */
export function spellDigits(number) {
  return String(number ?? '').replace(/\D/g, '').split('').join(' ');
}

/** Cantidad de caracteres reales (no unidades UTF-16), como char_length de PostgreSQL. */
export function charCount(s) {
  return [...String(s ?? '')].length;
}

/**
 * Alias tal como lo guardará el servidor: sin espacios en los extremos;
 * vacío → null (sin alias).
 * @param {string | null | undefined} alias
 * @returns {string | null}
 */
export function normalizeAlias(alias) {
  const v = String(alias ?? '').trim();
  return v ? v : null;
}

/**
 * Error del alias (clave i18n) o '' si es válido. Misma regla del servidor
 * (V2.4.2: más de 40 caracteres se rechaza); aquí se avisa antes de enviar.
 * @param {string | null | undefined} alias
 */
export function aliasError(alias) {
  const v = normalizeAlias(alias);
  if (v && charCount(v) > ALIAS_MAX) return 'accounts.aliasTooLong';
  return '';
}

/**
 * Orden de las tarjetas: primero la principal, luego por fecha de apertura.
 * No modifica la lista recibida.
 * @template {{ isPrimary: boolean, createdAt: string }} T
 * @param {T[]} accounts
 * @returns {T[]}
 */
export function sortAccounts(accounts) {
  return [...(accounts ?? [])].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
}

/**
 * ¿Se puede ofrecer abrir otra cuenta? Solo para la interfaz: quien decide
 * es open_account en el servidor. Sin máximo conocido (null) → true.
 * @param {number} count
 * @param {number | null} max
 */
export function canOpenMore(count, max) {
  if (typeof max !== 'number' || !Number.isFinite(max)) return true;
  return count < max;
}

/**
 * Nombre para el saludo: first_name si existe (perfiles V2.4.0); si no
 * (perfiles anteriores), la primera palabra de full_name.
 * @param {string | null | undefined} firstName
 * @param {string | null | undefined} fullName
 */
export function greetingName(firstName, fullName) {
  const first = String(firstName ?? '').trim();
  // first_name ya es solo el nombre (el segundo nombre va en middle_name)
  if (first) return first;
  return String(fullName ?? '').trim().split(/\s+/)[0] ?? '';
}

// =============================================================
// Paso 7 · Montos, número de cuenta destino y descripción (SOLO FORMA)
// Aquí no hay reglas de dinero: saldo, límites, banco abierto y estado de las
// cuentas los decide el servidor (transfer, deposit, withdraw). Estas
// funciones solo avisan antes de enviar algo que el servidor rechazaría por
// su forma (monto vacío, cero, con letras, número de cuenta incompleto).
// =============================================================

/** Máximo de dígitos del monto en pesos (el servidor rechaza montos > 999.999.999.999). */
export const AMOUNT_MAX_DIGITS = 12;
/** Largo máximo de la descripción (transactions.description: char_length <= 160). */
export const DESCRIPTION_MAX = 160;
/** Largo del número de cuenta (accounts.number: 10 dígitos). */
export const ACCOUNT_NUMBER_LENGTH = 10;

/**
 * Deja solo los dígitos de lo que la persona escribió en el campo del monto
 * (la app pide pesos ENTEROS: el formato "$ 1.250.000" no lleva decimales).
 * Quita ceros a la izquierda y corta en AMOUNT_MAX_DIGITS + 1 (para poder
 * avisar "demasiado grande" en vez de ignorar lo escrito).
 * "1.250.000" → "1250000" · "$ 0045" → "45" · "abc" → ""
 * @param {string | null | undefined} text
 */
export function amountDigits(text) {
  const digits = String(text ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digits.slice(0, AMOUNT_MAX_DIGITS + 1);
}

/**
 * Lo escrito con separador de miles, para mostrarlo en el campo mientras se
 * escribe: "1250000" → "1.250.000". Vacío → "".
 * @param {string | null | undefined} text
 * @param {unknown} [currency]  'COP' (por defecto) o 'USD'
 * @param {'es' | 'en'} [lang]  por defecto, el idioma de la app
 */
export function formatAmountInput(text, currency, lang) {
  if (currencyOf(currency) === 'USD') {
    // Texto canónico de USD ("1250.5") con los separadores del idioma ("1.250,5")
    const raw = USD_RAW.test(String(text ?? '')) ? String(text ?? '') : '';
    if (!raw) return '';
    const { group, decimal } = separators(lang);
    const [int = '', dec] = raw.split('.');
    return groupThousands(int || '0', group) + (dec === undefined ? '' : decimal + dec);
  }
  const digits = amountDigits(text);
  if (!digits) return '';
  return groupThousands(digits, separators(lang).group);
}

/**
 * Convierte lo escrito en centavos enteros (pesos × 100), o null si no es un
 * monto con forma válida. Acepta "1250000", "1.250.000", "$ 1.250.000" y
 * "1 250 000". Rechaza decimales (",50" o ".5" al final), letras y signos.
 * @param {string | null | undefined} text
 * @returns {number | null}
 * @param {unknown} [currency]  'COP' (por defecto) o 'USD'
 * @param {'es' | 'en'} [lang]  por defecto, el idioma de la app
 */
export function parseAmountInput(text, currency, lang) {
  if (currencyOf(currency) === 'USD') return parseUsdInput(text, lang);
  const raw = String(text ?? '').trim().replace(/^(COP\s*|\$\s*)/i, '').replace(/,(?=\d{3}(\D|$))/g, '.');
  if (!raw) return null;
  // Solo dígitos con separadores de miles (punto o espacio) en grupos de 3
  if (!/^\d+$/.test(raw) && !/^\d{1,3}([. ]\d{3})+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length > AMOUNT_MAX_DIGITS) return null;
  const pesos = Number(digits);
  if (!Number.isSafeInteger(pesos) || pesos <= 0) return null;
  return pesos * 100;
}

/**
 * Error del monto (clave i18n) o '' si tiene forma válida.
 * Solo forma: el saldo y los límites los revisa el servidor.
 * @param {string | null | undefined} text
 * @param {unknown} [currency]  'COP' (por defecto) o 'USD'
 * @param {'es' | 'en'} [lang]  por defecto, el idioma de la app
 */
export function amountError(text, currency, lang) {
  const raw = String(text ?? '').trim();
  if (!raw) return 'money.amountRequired';
  if (currencyOf(currency) === 'USD') {
    const body = raw.replace(/^(USD|US\$|\$)\s*/i, '');
    // Parte entera (antes de la marca de decimales) con más de 12 dígitos
    const intPart = body.replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '').replace(/^0+/, '');
    if (intPart.length > AMOUNT_MAX_DIGITS) return 'money.amountTooLarge';
    if (/^[\s.,0]*$/.test(body) && /0/.test(body)) return 'money.amountPositive';
    if (parseUsdInput(raw, lang) === null) return usdTooManyDecimals(body, lang) ? 'money.amountTooManyDecimals' : 'money.amountInvalid';
    return '';
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.replace(/^0+/, '').length > AMOUNT_MAX_DIGITS) return 'money.amountTooLarge';
  if (/^(COP)?[\s$.,0]*$/i.test(raw) && /0/.test(raw)) return 'money.amountPositive';
  if (parseAmountInput(raw) === null) return 'money.amountInvalid';
  return '';
}

/**
 * Monto en centavos → valor que se envía como p_amount (pesos, número JSON).
 * Solo para centavos enteros múltiplos de 100 (pesos enteros); si no, null.
 * @param {number | null | undefined} cents
 * @returns {number | null}
 */
export function centsToPesos(cents) {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents <= 0 || cents % 100 !== 0) return null;
  return cents / 100;
}

/**
 * Monto en centavos → p_amount en su moneda: COP en pesos enteros (centsToPesos)
 * y USD con hasta dos decimales (125050 → 1250.5). Inválido o ≤ 0 → null.
 * @param {number | null | undefined} cents
 * @param {unknown} [currency]
 * @returns {number | null}
 */
export function centsToAmount(cents, currency) {
  if (currencyOf(currency) === 'COP') return centsToPesos(cents);
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents / 100;
}

// -------------------------------------------------------------
// Monto escrito en USD (V2.9.0 · 29): hasta dos decimales.
// Lo que guarda la pantalla es un texto CANÓNICO: dígitos y, si hay
// decimales, un punto y de 0 a 2 dígitos ("1250", "1250.", "1250.5").
// En el campo se muestra con los separadores del idioma ("1.250,5" en
// español, "1,250.5" en inglés). En COP todo sigue como antes (solo dígitos).
// -------------------------------------------------------------

/** ¿Texto canónico de USD? */
const USD_RAW = /^\d*(\.\d{0,2})?$/;

/**
 * Normaliza el texto canónico de USD: sin ceros a la izquierda, parte entera
 * cortada en AMOUNT_MAX_DIGITS + 1 (para avisar "demasiado grande").
 * @param {string} raw
 */
function tidyUsdRaw(raw) {
  const [int = '', dec] = String(raw).split('.');
  const i = int.replace(/^0+(?=\d)/, '').slice(0, AMOUNT_MAX_DIGITS + 1);
  return dec === undefined ? i : (i || '0') + '.' + dec.slice(0, 2);
}

/**
 * Monto escrito (texto canónico o con el formato del idioma) → centavos en
 * USD, o null si no tiene forma válida. Acepta "1250", "1250.5", "USD 1.250,50"
 * (es) y "1,250.50" (en). Rechaza más de dos decimales, separadores mal puestos
 * y lo que sea ambiguo (regla de banco: nunca adivinar un monto).
 * @param {string | null | undefined} text
 * @param {'es' | 'en'} [lang]
 * @returns {number | null}
 */
function parseUsdInput(text, lang) {
  const raw = String(text ?? '').trim().replace(/^(USD|US\$|\$)\s*/i, '').replace(/\s/g, '');
  if (!raw) return null;
  const { group, decimal } = separators(lang);
  const g = group === '.' ? '\\.' : ',';
  const d = decimal === '.' ? '\\.' : ',';
  let int; let dec = '';
  let m;
  if ((m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(raw))) {
    // canónico (lo que guarda la pantalla): "1250", "1250.", "1250.50"
    int = m[1]; dec = m[2] ?? '';
  } else if ((m = new RegExp(`^(\\d{1,3}(?:${g}\\d{3})+)(?:${d}(\\d{1,2}))?$`).exec(raw))) {
    // con miles del idioma: "1.250.000,50" (es) o "1,250,000.50" (en)
    int = m[1].split(group).join(''); dec = m[2] ?? '';
  } else if ((m = new RegExp(`^(\\d+)${d}(\\d{1,2})$`).exec(raw))) {
    // decimales con el separador del idioma, sin miles: "1250,5" (es)
    int = m[1]; dec = m[2];
  } else {
    return null;
  }
  const intDigits = int.replace(/^0+(?=\d)/, '');
  if (intDigits.length > AMOUNT_MAX_DIGITS) return null;
  const cents = Number(intDigits) * 100 + Number(dec.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/**
 * ¿El monto en USD trae más de dos decimales? (para avisarlo con un mensaje
 * claro). Termina en la marca de decimales del idioma (o el punto canónico) con
 * 3 o más dígitos, y NO es un monto con miles bien puestos en ese idioma.
 * @param {string} body  sin el prefijo de la moneda
 * @param {'es' | 'en'} [lang]
 */
function usdTooManyDecimals(body, lang) {
  const { group, decimal } = separators(lang);
  const esc = (s) => (s === '.' ? '\\.' : s);
  const s = String(body).replace(/\s/g, '');
  if (new RegExp(`^\\d{1,3}(${esc(group)}\\d{3})+$`).test(s)) return false;
  return new RegExp(`(${esc(decimal)}|\\.)\\d{3,}$`).test(s);
}

/**
 * Cambio en el campo del monto en USD. Al escribir: los dígitos se agregan y
 * la coma o el punto (el que tenga el teclado) marcan los decimales; más de
 * dos decimales se ignoran. Al pegar: el texto debe tener una forma válida
 * (parseUsdInput); si no, se conserva lo anterior y se avisa.
 * @param {string} prevRaw
 * @param {string} nextText
 * @param {'es' | 'en'} [lang]
 * @returns {{ digits: string, error: '' | 'money.amountInvalid' | 'money.amountTooManyDecimals' }}
 */
function usdInputChange(prevRaw, nextText, lang) {
  const prev = USD_RAW.test(prevRaw ?? '') ? String(prevRaw ?? '') : '';
  const prevText = formatAmountInput(prev, 'USD', lang);
  const next = String(nextText ?? '');
  if (next.length <= prevText.length + 1) {
    // Se agregó UN carácter al final: dígito o marca de decimales
    if (next.length === prevText.length + 1 && next.startsWith(prevText)) {
      const ch = next.slice(-1);
      if (ch === '.' || ch === ',') return { digits: prev.includes('.') ? prev : tidyUsdRaw((prev || '0') + '.'), error: '' };
      if (/\d/.test(ch)) {
        if (/\.\d{2}$/.test(prev)) return { digits: prev, error: '' };   // ya tiene dos decimales
        return { digits: tidyUsdRaw(prev + ch), error: '' };
      }
      return { digits: prev, error: '' };
    }
    // Se borró o se editó en medio: se vuelve a leer con los separadores del idioma
    const { group, decimal } = separators(lang);
    let s = next.replace(/\s/g, '').split(group).join('');
    s = s.split(decimal).join('.').replace(/[^\d.]/g, '');
    const i = s.indexOf('.');
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '').slice(0, 2);
    return { digits: tidyUsdRaw(s), error: '' };
  }
  // Texto pegado
  const cleaned = next.trim();
  if (!cleaned) return { digits: '', error: '' };
  const cents = parseUsdInput(cleaned, lang);
  if (cents === null) {
    const body = cleaned.replace(/^(USD|US\$|\$)\s*/i, '').replace(/\s/g, '');
    if (usdTooManyDecimals(body, lang)) return { digits: prev, error: 'money.amountTooManyDecimals' };
    return { digits: prev, error: 'money.amountInvalid' };
  }
  const units = Math.floor(cents / 100), dec = cents % 100;
  return { digits: dec ? `${units}.${String(dec).padStart(2, '0')}` : String(units), error: '' };
}

/**
 * Número de cuenta destino tal como se envía: solo dígitos (se aceptan
 * espacios o guiones al escribir o pegar), máximo 10.
 * @param {string | null | undefined} text
 */
export function normalizeAccountNumber(text) {
  return String(text ?? '').replace(/\D/g, '').slice(0, ACCOUNT_NUMBER_LENGTH);
}

/**
 * Error del número de cuenta destino (clave i18n) o '' si tiene 10 dígitos.
 * La existencia y el estado de la cuenta los dice el servidor (lookup_account).
 * @param {string | null | undefined} text
 */
export function accountNumberError(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return 'money.destRequired';
  if (/[^\d\s-]/.test(raw)) return 'money.destFormat';
  if (raw.replace(/\D/g, '').length !== ACCOUNT_NUMBER_LENGTH) return 'money.destFormat';
  return '';
}

/**
 * Descripción tal como se envía: sin espacios en los extremos; vacía → null.
 * @param {string | null | undefined} text
 * @returns {string | null}
 */
export function normalizeDescription(text) {
  const v = String(text ?? '').trim();
  return v ? v : null;
}

/**
 * Error de la descripción (clave i18n) o ''. El servidor la recortaría en
 * silencio a 160 caracteres; la app avisa antes para no perder texto.
 * @param {string | null | undefined} text
 */
export function descriptionError(text) {
  const v = normalizeDescription(text);
  if (v && charCount(v) > DESCRIPTION_MAX) return 'money.descriptionTooLong';
  return '';
}

/**
 * Huella de una operación para la llave de idempotencia (p_request_id):
 * mientras la huella sea la misma, al reintentar se reutiliza el mismo
 * identificador; si cambia cualquier dato (tipo, cuentas, monto o
 * descripción) se usa uno nuevo. Desde la V2.4.3 (migración 14) el servidor
 * compara la solicitud completa y rechaza un identificador reutilizado con
 * otros datos ("Este identificador ya se usó en otra operación.").
 * @param {{ kind: string, from?: string | null, to?: string | null, cents?: number | null, description?: string | null }} op
 */
export function operationKey(op) {
  return JSON.stringify([
    String(op?.kind ?? ''),
    String(op?.from ?? ''),
    normalizeAccountNumber(op?.to ?? ''),
    typeof op?.cents === 'number' ? op.cents : null,
    normalizeDescription(op?.description) ?? '',
  ]);
}

/**
 * Llave de idempotencia de la operación en curso: la misma mientras la huella
 * no cambie; nueva si cambia. `make` genera un identificador (api.newRequestId).
 * Función pura: devuelve el estado nuevo (la pantalla lo guarda en un useRef).
 * @param {{ id: string, key: string } | null} current
 * @param {string} key   huella de operationKey
 * @param {() => string} make
 * @returns {{ id: string, key: string }}
 */
export function requestIdFor(current, key, make) {
  if (current && current.key === key && current.id) return current;
  return { id: make(), key };
}

/**
 * Código de comprobante con forma válida para pedirlo al servidor
 * (GBAAMMDD-XXXXXXXX; se acepta en minúsculas). Solo evita llamar con basura
 * de la URL: el servidor (get_receipt) decide si existe y si es del cliente.
 * @param {string | null | undefined} code
 */
export function isReceiptCode(code) {
  return /^GB\d{6}-[0-9A-F]{8}$/i.test(String(code ?? '').trim());
}

/**
 * Cambio en el campo del monto (regla de banco: NUNCA adivinar un monto).
 *  - Al ESCRIBIR o borrar de a un carácter se dejan solo los dígitos (el
 *    teclado numérico no tiene coma ni punto; el campo muestra "1.250.000").
 *  - Al PEGAR (o autocompletar: entra más de un carácter a la vez) se revisa
 *    el texto completo: si trae centavos ("1250000,50", "1.250.000.5") o
 *    letras/signos, se RECHAZA, se conserva el monto anterior y se avisa.
 *    Nunca se convierte "1250000,50" en 125.000.050.
 * @param {string} prevDigits  dígitos guardados antes del cambio
 * @param {string | null | undefined} nextText  texto nuevo del campo
 * @param {unknown} [currency]  'COP' (por defecto) o 'USD'
 * @param {'es' | 'en'} [lang]  por defecto, el idioma de la app
 * @returns {{ digits: string, error: '' | 'money.amountNoCents' | 'money.amountInvalid' }}
 */
export function amountInputChange(prevDigits, nextText, currency, lang) {
  if (currencyOf(currency) === 'USD') return usdInputChange(prevDigits, nextText, lang);
  const prevText = formatAmountInput(prevDigits, 'COP', lang);
  const next = String(nextText ?? '');
  // Un solo carácter más (o menos): es escritura normal
  if (next.length <= prevText.length + 1) return { digits: amountDigits(next), error: '' };
  // Texto pegado: solo dígitos ASCII, "$", espacios y separadores . ,
  // (\s de JavaScript incluye el espacio de no separación y el espacio fino)
  const raw = next.replace(/\s/g, '').replace(/^(COP|\$)/i, '');
  if (/[.,]\d{1,2}$/.test(raw)) return { digits: prevDigits, error: 'money.amountNoCents' };
  if (!/^[0-9.,]*$/.test(raw) || /[.,]{2}/.test(raw)) return { digits: prevDigits, error: 'money.amountInvalid' };
  // Los separadores que queden deben ser de miles: "1.250.000" o "1,250,000"
  // (no "12.50.000" ni lo pegado detrás de un monto que ya había)
  if (/[.,]/.test(raw) && !/^\d{1,3}([.,]\d{3})+$/.test(raw)) return { digits: prevDigits, error: 'money.amountInvalid' };
  return { digits: amountDigits(raw), error: '' };
}

/**
 * Nombre enmascarado como mask_name del servidor: "Laura Gómez Díaz" →
 * "Laura G. D." (primera palabra completa, las demás con su inicial).
 * Se usa al COMPARTIR un comprobante (sale del celular).
 * @param {string | null | undefined} name
 */
export function maskName(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  return words.map((w, i) => (i === 0 ? w : [...w][0] + '.')).join(' ');
}
