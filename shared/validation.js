// =============================================================
// GlobitiFib · shared/validation.js
// Reglas de validación PURAS (sin DOM, sin React Native): documento,
// menores de edad y acudiente, nombre completo, correo, contraseña,
// tipo de registro, datos de empresa (razón social, NIT y EIN) y, desde
// V2.3.7, fecha de nacimiento, celular, departamento/estado, ciudad,
// dirección y datos del acudiente (documento, celular, correo, nacimiento),
// y desde V2.4.0 el registro ampliado: nombre de usuario, nombres y apellidos
// por separado, ciudadanía, código postal, perfil financiero y datos
// completos de la empresa (con las listas cerradas y sus etiquetas es/en).
// Copiadas de supabase/schema.sql (_norm_doc, _valid_doc, _norm_tax,
// _valid_nit, _valid_ein, _doc_key, _norm_phone, _regions, _parse_date,
// _age_on, _list, _username_error, _name_chars_ok, _valid_postal,
// _valid_email, _valid_website, handle_new_user);
// manda SIEMPRE el servidor, esto es solo para avisar al usuario antes.
//
// Las comparten:
//  - el panel admin web, a través de js/ui.js (que las re-exporta), y
//  - la app móvil de clientes (Expo / React Native), desde el Paso 5.
// Este archivo NO importa nada del navegador ni de React Native:
// es JavaScript estándar y se puede probar con Node.
// =============================================================

// Valor que usa la base de datos para el documento institucional de EE. UU.
// En pantalla se muestra como "ID institucional".
export const DOC_ID_INST = 'ID_INSTITUCIONAL';

// Catálogo de documentos por país (código de BD → texto en pantalla)
export const DOC_TYPES = {
  CO: [
    { value: 'CC', label: 'Cédula de ciudadanía' },
    { value: 'TI', label: 'Tarjeta de identidad' },
    { value: 'CE', label: 'Cédula de extranjería' },
    { value: 'PASAPORTE', label: 'Pasaporte' },
  ],
  US: [
    { value: 'PASAPORTE', label: 'Pasaporte' },
    { value: DOC_ID_INST, label: 'ID institucional' },
    { value: 'OTRO', label: 'Otro' },
  ],
};

// Tipos permitidos por país (igual que _valid_doc)
const ALLOWED = {
  CO: ['CC', 'TI', 'CE', 'PASAPORTE'],
  US: ['PASAPORTE', DOC_ID_INST, 'OTRO'],
};

// Formato de cada tipo (igual que _valid_doc, aplicado al número normalizado)
const DOC_RX = {
  CC: /^[0-9]{6,10}$/,
  TI: /^[0-9]{10,11}$/,
  CE: /^[0-9A-Z]{6,12}$/,
  PASAPORTE: /^[0-9A-Z]{5,20}$/,
  [DOC_ID_INST]: /^[0-9A-Z-]{4,20}$/,
  OTRO: /^[0-9A-Z-]{4,20}$/,
};

const DOC_MSG = {
  CC: 'La cédula debe tener entre 6 y 10 dígitos.',
  TI: 'La tarjeta de identidad debe tener 10 u 11 dígitos.',
  CE: 'La cédula de extranjería debe tener de 6 a 12 letras o números.',
  PASAPORTE: 'El pasaporte debe tener de 5 a 20 letras o números.',
  [DOC_ID_INST]: 'Debe tener de 4 a 20 letras, números o guiones.',
  OTRO: 'Debe tener de 4 a 20 letras, números o guiones.',
};

const SSN_MSG = 'Por seguridad no aceptamos números con formato de SSN. Usa otro documento.';
const SSN_FORMAT = /^[0-9]{3}-[0-9]{2}-[0-9]{4}$/;   // ddd-dd-dddd (cualquier tipo)
// Forma de SSN en el texto ORIGINAL, con cualquier separador (espacios, puntos
// o guiones): "123 45 6789", "123.45.6789", "123-45-6789". Se revisa antes de
// normalizar, porque normDoc quita espacios y puntos (igual que _looks_like_ssn, V2.3.4).
const SSN_ANY_SEP = /^\s*[0-9]{3}[\s.-]+[0-9]{2}[\s.-]+[0-9]{4}\s*$/;
const NINE_DIGITS = /^[0-9]{9}$/;                    // 9 dígitos al quitar guiones

// Mínimo alfanumérico real (igual que _valid_doc: char_length(regexp_replace(...,'[^0-9A-Z]','')) >= 4).
// Se aplica a TODOS los tipos sobre el número normalizado y rechaza "----", "AB-C", etc.
const MIN_ALNUM_MSG = 'El número de documento debe tener al menos 4 letras o números.';

/** Igual que _norm_doc: quita espacios y puntos (NO guiones) y pasa a mayúsculas. */
export const normDoc = (s) => (s ?? '').replace(/[\s.]/g, '').toUpperCase();

/** Tipos de documento que acepta un país. */
export function docTypesFor(country) {
  return DOC_TYPES[country] ?? [];
}

/**
 * Valida tipo y número de documento según el país.
 * @returns {string} mensaje de error, o '' si es válido
 */
export function validateDoc(country, type, raw) {
  if (!ALLOWED[country]) return 'Elige tu país.';
  if (!type) return 'Elige el tipo de documento.';
  if (!ALLOWED[country].includes(type)) return 'Ese tipo de documento no está disponible para el país elegido.';
  // Regla anti-SSN 0: forma de SSN con cualquier separador, en cualquier país
  if (SSN_ANY_SEP.test(raw ?? '')) return SSN_MSG;
  const n = normDoc(raw);
  if (!n) return 'Escribe el número de documento.';
  // Regla anti-SSN 1: el formato ddd-dd-dddd nunca se acepta
  if (SSN_FORMAT.test(n)) return SSN_MSG;
  // El pasaporte de EE. UU. SÍ puede tener 9 dígitos (formato clásico) o
  // letra + 8 dígitos (libreta nueva): no se rechaza por tener 9 dígitos (V2.3.4).
  // Riesgo residual aceptado: un SSN escrito sin separadores como pasaporte no
  // se puede distinguir de un pasaporte real.
  // Regla anti-SSN 2: en EE. UU., ID institucional u Otro con 9 dígitos al quitar guiones
  if (country === 'US' && (type === DOC_ID_INST || type === 'OTRO') && NINE_DIGITS.test(n.replace(/-/g, ''))) {
    return SSN_MSG;
  }
  // Solo caracteres ASCII (en el servidor [0-9A-Z] tampoco acepta tildes ni ñ)
  if (/[^\x20-\x7E]/.test(n) || !DOC_RX[type].test(n)) return DOC_MSG[type];
  // Mínimo 4 caracteres alfanuméricos reales (se suma a las reglas por tipo)
  if (n.replace(/[^0-9A-Z]/g, '').length < 4) return MIN_ALNUM_MSG;
  return '';
}

// =============================================================
// Menores de edad y acudiente (coinciden con handle_new_user)
// =============================================================

// Relaciones válidas del acudiente (código de BD → texto en pantalla)
export const GUARDIAN_RELATIONSHIPS = [
  { value: 'MADRE', label: 'Madre' },
  { value: 'PADRE', label: 'Padre' },
  { value: 'ACUDIENTE', label: 'Acudiente legal' },
];

/**
 * Según el tipo de documento, ¿queda fija la condición de menor?
 *  - 'TI' → true  (siempre menor de edad)
 *  - 'CC' → false (siempre mayor de edad)
 *  - resto (CE, PASAPORTE, ID institucional, OTRO) → null (lo elige el usuario)
 */
export function minorByDocType(type) {
  if (type === 'TI') return true;
  if (type === 'CC') return false;
  return null;
}

/** Normaliza el nombre del acudiente: recorta y colapsa espacios (igual que el servidor). */
export const normGuardianName = (s) => cleanName(s);

/** Nombre del acudiente del menor: obligatorio, con al menos 3 letras reales y máximo 80 caracteres. */
export function validateGuardianName(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 3) {
    return 'Escribe el nombre completo del acudiente del menor de edad.';
  }
  if (charLength(v) > 80) return 'El nombre del acudiente puede tener máximo 80 caracteres.';
  return '';
}

/** Parentesco del acudiente: debe ser MADRE, PADRE o ACUDIENTE. */
export function validateGuardianRelationship(value) {
  if (!['MADRE', 'PADRE', 'ACUDIENTE'].includes(value)) {
    return 'Indica la relación del acudiente del menor (madre, padre o acudiente).';
  }
  return '';
}

// ---------- Limpieza de nombres (igual que _clean_name y _name_letters, V2.3.6) ----------
// Invisibles que se QUITAN: guion suave, ancho cero, marcas de dirección, BOM y (V2.3.6)
// relleno Hangul, braille en blanco, U+034F, U+17B4/U+17B5, U+180B–U+180F, U+2060–U+206F,
// selectores de variación, etiquetas (U+E0000–U+E007F), U+1BCA0–U+1BCA3 y U+1D173–U+1D17A.
// Bandera "u" para poder escribir los caracteres de más de 4 cifras (U+E0000…).
const INVISIBLE_RX = /[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
// Controles (tab, saltos de línea…) y espacios especiales que se vuelven un espacio normal.
const SPACE_LIKE_RX = /[\u0001-\u001F\u007F-\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g;
// Letras reales: A–Z, a–z y latinas con tilde, ñ, ü, ç (sin × ni ÷). Por código, como el servidor.
const LETTER_RX = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]/g;

/**
 * Limpia un nombre: quita invisibles, normaliza a NFC (V2.3.6: "José" con tilde
 * combinante queda igual que con "é"), convierte controles/espacios raros, junta
 * espacios y recorta. Mismo orden que _clean_name en el servidor.
 */
export function cleanName(s) {
  return (s ?? '')
    .replace(INVISIBLE_RX, '')
    .normalize('NFC')
    .replace(SPACE_LIKE_RX, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/^ +| +$/g, '');
}

/** Cuántas letras reales tiene un texto. */
export function nameLetters(s) {
  return ((s ?? '').match(LETTER_RX) || []).length;
}

/**
 * Largo en caracteres reales (puntos de código), como char_length en el servidor.
 * .length cuenta un emoji como 2; [...s] lo cuenta como 1.
 */
export const charLength = (s) => [...(s ?? '')].length;

/** Nombre completo: al menos 3 letras reales y máximo 80 caracteres, ya limpio (el servidor rechaza, no recorta). */
export function validateFullName(value) {
  const v = cleanName(value);
  if (!v) return 'Escribe tu nombre completo.';
  if (nameLetters(v) < 3) return 'Escribe tu nombre completo (mínimo 3 letras).';
  if (charLength(v) > 80) return 'El nombre puede tener máximo 80 caracteres.';
  return '';
}

/** Normaliza el correo: sin espacios en los extremos y en minúsculas. */
export const normEmail = (s) => (s ?? '').trim().toLowerCase();

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correo: obligatorio, con formato válido y máximo 254 caracteres. */
export function validateEmail(value) {
  const v = normEmail(value);
  if (!v) return 'Escribe tu correo.';
  if (v.length > 254 || !EMAIL_RX.test(v)) return 'Revisa el correo escrito.';
  return '';
}

const PASSWORD_RX = /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/;

/**
 * Bytes que ocupa un texto en UTF-8 (sin TextEncoder, para que funcione igual
 * en el navegador, en Node y en React Native).
 */
export function utf8Bytes(value) {
  let n = 0;
  for (const ch of String(value ?? '')) {
    const cp = ch.codePointAt(0);
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * Contraseña nueva: 8 a 72 caracteres, con al menos una letra y un número, y
 * máximo 72 BYTES en UTF-8. bcrypt (GoTrue) y login_email_for_username solo
 * usan los primeros 72 bytes: una contraseña más larga en bytes (muchas
 * tildes, ñ o emojis) impediría entrar con el nombre de usuario (M-1).
 */
export function validateNewPassword(value) {
  if (!value) return 'Escribe una contraseña.';
  if (!PASSWORD_RX.test(value)) return 'Usa de 8 a 72 caracteres, con al menos una letra y un número.';
  if (utf8Bytes(value) > 72) return 'La contraseña es muy larga para los caracteres especiales que usa (tildes, ñ o emojis). Acórtala o usa menos de esos caracteres.';
  return '';
}

/** Confirmación de contraseña. */
export function validatePasswordMatch(password, confirm) {
  if (!confirm) return 'Confirma la contraseña.';
  if (password !== confirm) return 'Las contraseñas no coinciden.';
  return '';
}

// =============================================================
// Tipo de registro y datos de la empresa (V2.3)
// Coinciden con handle_new_user, _norm_tax, _valid_nit y _valid_ein
// de supabase/schema.sql V2.3.3 (migraciones 03, 04, 05 y 06).
// =============================================================

// Tipos de registro (código de BD → texto en pantalla y cuentas que se crean)
export const PROFILE_TYPES = [
  { value: 'personal', label: 'Personal', accounts: 'Recibes una cuenta de ahorros personal.' },
  { value: 'business', label: 'Negocios', accounts: 'Recibes una cuenta de ahorros de empresa.' },
  { value: 'both', label: 'Negocios y personal', accounts: 'Recibes una cuenta personal (la principal) y una de empresa.' },
];

/** ¿El tipo de registro pide datos de empresa? (business o both) */
export const needsBusiness = (profileType) => profileType === 'business' || profileType === 'both';

export const MINOR_BUSINESS_MSG = 'Un menor de edad no puede registrar una empresa.';

/**
 * Tipo de registro: personal, business o both.
 * Un menor de edad solo puede registrarse como personal (igual que el servidor, V2.3.1).
 * @param {string} value tipo elegido
 * @param {boolean} [isMinor] true si la persona es menor de edad
 */
export function validateProfileType(value, isMinor = false) {
  if (!PROFILE_TYPES.some((t) => t.value === value)) return 'Elige el tipo de registro.';
  if (isMinor === true && needsBusiness(value)) return MINOR_BUSINESS_MSG;
  return '';
}

/** Identificación tributaria según el país (igual que el servidor): CO → NIT, US → EIN. */
export function taxIdTypeFor(country) {
  if (country === 'CO') return 'NIT';
  if (country === 'US') return 'EIN';
  return '';
}

/** Normaliza la razón social: recorta los extremos (igual que el servidor). */
// La razón social se limpia igual que un nombre, pero puede llevar números:
// exige al menos 3 letras o dígitos reales (igual que el servidor, V2.3.6).
export const normLegalName = (s) => cleanName(s);

/** Razón social: obligatoria, con 3 letras o dígitos reales y máximo 120 caracteres (el servidor rechaza, no recorta). */
export function validateLegalName(value) {
  const v = normLegalName(value);
  if (!v) return 'Escribe la razón social de la empresa.';
  if (nameLetters(v) + (v.match(/[0-9]/g) || []).length < 3) {
    return 'Escribe la razón social de la empresa (mínimo 3 letras o números).';
  }
  if (charLength(v) > 120) return 'La razón social puede tener máximo 120 caracteres.';
  return '';
}

// Pesos de la DIAN para el dígito de verificación, del dígito de la derecha a la izquierda
const NIT_WEIGHTS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/**
 * Dígito de verificación de un NIT (algoritmo DIAN, igual que _valid_nit).
 * @param {string} body solo los dígitos del NIT, sin el DV (5 a 15 dígitos)
 * @returns {number} dígito de 0 a 9
 */
export function nitCheckDigit(body) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    // i = 0 es el dígito más a la derecha
    sum += Number(body[body.length - 1 - i]) * NIT_WEIGHTS[i];
  }
  const r = sum % 11;
  return r > 1 ? 11 - r : r;
}

// Al escribir se permiten puntos y espacios ("900.123.456-8"); se quitan.
// Después solo pueden quedar dígitos y guion: NUNCA letras (V2.3.1).
const TAX_CHARS_RX = /^[0-9-]*$/;
// NIT: dígitos, guion y dígito de verificación ("900123456-8").
const NIT_RX = /^([0-9]{5,15})-([0-9])$/;
// EIN: SOLO el formato XX-XXXXXXX (igual que _valid_ein en V2.3.1).
// Rechaza la forma de SSN (XXX-XX-XXXX) y los 9 dígitos sin guion.
const EIN_RX = /^[0-9]{2}-[0-9]{7}$/;

/**
 * Deja el NIT o EIN listo para enviar: quita puntos y espacios.
 *  - NIT: "900123456-8" · EIN: "12-3456789".
 * No corrige el formato: si no es válido, validateTaxId ya lo rechazó.
 * @param {string} _country se conserva para no cambiar la firma (el formato no depende del país)
 */
export function normTaxId(_country, raw) {
  return (raw ?? '').replace(/[\s.]/g, '');
}

/**
 * Valida el NIT (Colombia) o el EIN (EE. UU.) de la empresa.
 * El servidor decide el tipo por el país; aquí se hace igual.
 * @returns {string} mensaje de error, o '' si es válido
 */
export function validateTaxId(country, raw) {
  const kind = taxIdTypeFor(country);
  if (!kind) return 'Primero elige tu país.';
  const v = normTaxId(country, raw);
  if (!v) return `Escribe el ${kind} de la empresa.`;
  // Sin letras ni otros símbolos (el servidor guarda solo dígitos y guion)
  if (!TAX_CHARS_RX.test(v)) return `El ${kind} solo puede tener números y guion, sin letras.`;

  if (kind === 'NIT') {
    const m = NIT_RX.exec(v);
    if (!m) return 'Escribe el NIT con su dígito de verificación separado por guion (ej. 900123456-8).';
    // Sin ceros a la izquierda (igual que _valid_nit en V2.3.3, N1): "0800197268-4"
    // sería el mismo NIT que "800197268-4" escrito distinto.
    if (m[1].startsWith('0')) return 'El NIT no puede empezar por cero. Escríbelo sin ceros a la izquierda.';
    if (nitCheckDigit(m[1]) !== Number(m[2])) return 'El dígito de verificación del NIT no coincide. Revísalo.';
    return '';
  }

  // EIN
  if (SSN_FORMAT.test(v)) return 'Por seguridad no aceptamos números con formato de SSN. Escribe el EIN de la empresa (XX-XXXXXXX).';
  if (!EIN_RX.test(v)) return 'Escribe el EIN con el formato XX-XXXXXXX (ej. 12-3456789).';
  if (/^(.)\1{8}$/.test(v.replace(/-/g, ''))) return 'El EIN no es válido.';
  return '';
}

// =============================================================
// Datos de registro (V2.3.7 · supabase/10_registration_data.sql)
// Coinciden con handle_new_user, _parse_date, _age_on, _norm_phone y
// _regions. Mismos mensajes que el servidor.
// =============================================================

// ---------- Fecha de nacimiento y edad ----------

/**
 * Fecha de hoy en Bogotá ('AAAA-MM-DD'), la misma que usa el servidor.
 * Colombia está en UTC-5 todo el año (sin horario de verano desde 1993),
 * así que basta con restar 5 horas (no depende de Intl, que en React
 * Native no siempre trae zonas horarias).
 * @param {number} [now] milisegundos (para pruebas); por defecto, ahora
 */
export function todayBogota(now = Date.now()) {
  return new Date(now - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

const ISO_DATE_RX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/**
 * Lee una fecha 'AAAA-MM-DD' exacta (sin espacios) y revisa que exista
 * (31 de febrero, mes 13 o año 0000 no existen). Igual que _parse_date.
 * @returns {{y:number,m:number,d:number}|null}
 */
export function parseIsoDate(iso) {
  if (typeof iso !== 'string' || !ISO_DATE_RX.test(iso)) return null;
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10));
  if (y < 1 || m < 1 || m > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d > days ? null : { y, m, d };
}

/**
 * Edad cumplida en una fecha (igual que _age_on): años de diferencia, menos 1
 * si todavía no llega el día del cumpleaños. Quien nació un 29 de febrero
 * cumple el 1 de marzo en los años no bisiestos.
 * @returns {number} años, o NaN si alguna fecha no es válida
 */
export function ageOn(birthIso, todayIso) {
  const b = parseIsoDate(birthIso), t = parseIsoDate(todayIso);
  if (!b || !t) return NaN;
  return t.y - b.y - (t.m * 100 + t.d < b.m * 100 + b.d ? 1 : 0);
}

/** Edad cumplida hoy en Bogotá. */
export const ageFrom = (birthIso, todayIso = todayBogota()) => ageOn(birthIso, todayIso);

/**
 * ¿Es menor de edad según la fecha de nacimiento? (el servidor calcula
 * is_minor así y ya no confía en lo que mande la app)
 * @returns {boolean|null} null si la fecha no es válida
 */
export function isMinorByBirthDate(birthIso, todayIso = todayBogota()) {
  const a = ageOn(birthIso, todayIso);
  return Number.isNaN(a) ? null : a < 18;
}

// "Vacío" como en el servidor: btrim solo quita espacios normales
const isBlank = (s) => !/[^ ]/.test(s);

/** Fecha de nacimiento del cliente: válida, no futura, de 7 a 120 años. */
export function validateBirthDate(iso, todayIso = todayBogota()) {
  const s = String(iso ?? '');
  if (isBlank(s)) return 'Escribe tu fecha de nacimiento.';
  if (!parseIsoDate(s)) return 'La fecha de nacimiento no es válida (usa el formato AAAA-MM-DD).';
  if (s > todayIso) return 'La fecha de nacimiento no puede ser futura.';   // 'AAAA-MM-DD' se compara como texto
  const age = ageOn(s, todayIso);
  if (age < 7) return 'Debes tener al menos 7 años para registrarte.';
  if (age > 120) return 'Revisa la fecha de nacimiento: la edad máxima es 120 años.';
  return '';
}

/** Fecha de nacimiento del acudiente: válida, no futura, de 18 a 120 años. */
export function validateGuardianBirthDate(iso, todayIso = todayBogota()) {
  const s = String(iso ?? '');
  if (isBlank(s)) return 'Escribe la fecha de nacimiento del acudiente.';
  if (!parseIsoDate(s) || s > todayIso || ageOn(s, todayIso) > 120) return 'La fecha de nacimiento del acudiente no es válida.';
  if (ageOn(s, todayIso) < 18) return 'El acudiente debe ser mayor de edad.';
  return '';
}

// ---------- Celular (se guarda en E.164) ----------

// Separadores permitidos: espacio, punto, guion y paréntesis (nada más)
const PHONE_SEP_RX = /[ .()-]/g;
// CO: celular de 10 dígitos que empieza por 3, con prefijo opcional +57 / 57.
// US: 10 dígitos NANP (área y central no empiezan por 0 ni 1), con prefijo opcional +1 / 1.
const PHONE_RX = {
  CO: /^(\+57|57)?3[0-9]{9}$/,
  US: /^(\+1|1)?[2-9][0-9]{2}[2-9][0-9]{6}$/,
};
const PHONE_PREFIX = { CO: '+57', US: '+1' };

/**
 * Celular en formato E.164 ('+573001234567' / '+12025550123'), igual que
 * _norm_phone. Devuelve '' si no es válido para el país.
 */
export function normPhone(country, raw) {
  const r = String(raw ?? '');
  if (!PHONE_RX[country] || charLength(r) > 30) return '';
  const s = r.replace(PHONE_SEP_RX, '');
  if (!/^\+?[0-9]+$/.test(s) || !PHONE_RX[country].test(s)) return '';
  return PHONE_PREFIX[country] + s.slice(-10);
}

const phoneIsBlank = (raw) => String(raw ?? '').replace(PHONE_SEP_RX, '') === '';

/** Celular del cliente: obligatorio y válido para el país. */
export function validatePhone(country, raw) {
  if (!PHONE_RX[country]) return 'Elige tu país.';
  if (phoneIsBlank(raw)) return 'Escribe tu número de celular.';
  if (!normPhone(country, raw)) {
    return country === 'CO'
      ? 'Escribe un celular de Colombia válido: 10 dígitos que empiezan por 3 (ej. 300 123 4567).'
      : 'Escribe un teléfono de EE. UU. válido: 10 dígitos (ej. (202) 555-0123).';
  }
  return '';
}

/** Celular del acudiente: misma regla que el del cliente (país del menor). */
export function validateGuardianPhone(country, raw) {
  if (!PHONE_RX[country]) return 'Elige tu país.';
  if (phoneIsBlank(raw)) return 'Escribe el celular del acudiente.';
  if (!normPhone(country, raw)) {
    return country === 'CO'
      ? 'El celular del acudiente no es válido: deben ser 10 dígitos que empiezan por 3 (ej. 300 123 4567).'
      : 'El teléfono del acudiente no es válido: deben ser 10 dígitos (ej. (202) 555-0123).';
  }
  return '';
}

// ---------- Departamento / estado, ciudad y dirección ----------

// Lista fija (la misma de _regions en el servidor; las pruebas lo verifican).
// Se guarda el nombre tal cual aparece aquí.
export const REGIONS = Object.freeze({
  CO: Object.freeze([
    'Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bolívar', 'Boyacá', 'Caldas',
    'Caquetá', 'Casanare', 'Cauca', 'Cesar', 'Chocó', 'Córdoba', 'Cundinamarca',
    'Guainía', 'Guaviare', 'Huila', 'La Guajira', 'Magdalena', 'Meta', 'Nariño',
    'Norte de Santander', 'Putumayo', 'Quindío', 'Risaralda', 'San Andrés y Providencia',
    'Santander', 'Sucre', 'Tolima', 'Valle del Cauca', 'Vaupés', 'Vichada', 'Bogotá D.C.',
  ]),
  US: Object.freeze([
    'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut',
    'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa',
    'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan',
    'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada',
    'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina',
    'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island',
    'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont',
    'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming',
    'District of Columbia',
  ]),
});

/** Departamento (CO) o estado (US): debe ser uno de la lista (se compara ya limpio, como el servidor). */
export function validateRegion(country, value) {
  if (!REGIONS[country]) return 'Elige tu país.';
  if (!REGIONS[country].includes(cleanName(value))) {
    return country === 'CO' ? 'Elige tu departamento de la lista.' : 'Elige tu estado de la lista.';
  }
  return '';
}

/** Ciudad: limpia, con al menos 2 letras reales y máximo 60 caracteres. */
export function validateCity(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe tu ciudad.';
  if (charLength(v) > 60) return 'La ciudad puede tener máximo 60 caracteres.';
  return '';
}

/** Dirección de residencia: limpia, 5 a 120 caracteres, con al menos 3 letras o dígitos reales (más de 120 se rechaza). */
export function validateAddress(value) {
  const v = cleanName(value);
  if (nameLetters(v) + (v.match(/[0-9]/g) || []).length < 3) return 'Escribe tu dirección de residencia.';
  if (charLength(v) < 5) return 'La dirección debe tener al menos 5 caracteres.';
  if (charLength(v) > 120) return 'La dirección puede tener máximo 120 caracteres.';
  return '';
}

// ---------- Documento y correo del acudiente ----------

// Documentos que puede usar el acudiente según el país del menor
export const GUARDIAN_DOC_TYPES = {
  CO: [
    { value: 'CC', label: 'Cédula de ciudadanía' },
    { value: 'CE', label: 'Cédula de extranjería' },
    { value: 'PASAPORTE', label: 'Pasaporte' },
  ],
  US: [
    { value: 'PASAPORTE', label: 'Pasaporte' },
    { value: 'OTRO', label: 'Otro' },
  ],
};

/**
 * Llave de comparación de un documento (igual que _doc_key): sin espacios,
 * puntos ni guiones, en mayúsculas; en CC y TI, sin ceros a la izquierda.
 */
export function docKey(type, raw) {
  const k = String(raw ?? '').replace(/[\s.-]/g, '').toUpperCase();
  return type === 'CC' || type === 'TI' ? k.replace(/^0+/, '') : k;
}

/**
 * Documento del acudiente: tipo permitido para el país, mismas reglas que el
 * documento del cliente y distinto del documento del menor.
 * @returns {string} mensaje de error, o '' si es válido
 */
export function validateGuardianDoc(country, type, raw, minorDocType, minorDocRaw) {
  const allowed = GUARDIAN_DOC_TYPES[country];
  if (!allowed) return 'Elige tu país.';
  const t = String(type ?? '').trim().toUpperCase();
  if (!t) return 'Elige el tipo de documento del acudiente.';
  if (!allowed.some((o) => o.value === t)) return 'Ese tipo de documento no está permitido para el acudiente.';
  const r = String(raw ?? '');
  if (SSN_ANY_SEP.test(r)) return SSN_MSG;
  if (validateDoc(country, t, r)) return 'El documento del acudiente no es válido.';
  const minorType = String(minorDocType ?? '').trim().toUpperCase();
  if (docKey(t, normDoc(r)) === docKey(minorType, normDoc(minorDocRaw))) {
    return 'El documento del acudiente no puede ser el mismo del menor de edad.';
  }
  return '';
}

/** Correo del acudiente: obligatorio, con formato válido y máximo 254 caracteres (puede ser el mismo del menor). */
export function validateGuardianEmail(value) {
  const v = normEmail(String(value ?? ''));
  if (!v) return 'Escribe el correo del acudiente.';
  if (charLength(v) > 254 || !EMAIL_RX.test(v)) return 'Revisa el correo del acudiente.';
  return '';
}

// =============================================================
// Registro ampliado (V2.4.0 · supabase/11_extended_registration.sql)
// Coinciden con handle_new_user, _list, _username_error, _name_chars_ok,
// _valid_postal, _valid_email y _valid_website. Mismos mensajes que el
// servidor. Las listas traen el código que se envía (MAYÚSCULAS) y la
// etiqueta en español (es) y en inglés (en) para la interfaz.
// PROHIBIDO pedir o guardar SSN, ITIN, tarjetas o cuentas bancarias reales.
// =============================================================

/** Quita espacios (y BOM) de los extremos, igual que _trim_ws del servidor. */
export const trimWs = (s) => String(s ?? '').trim();

/** Código de lista como lo compara el servidor: sin espacios en los extremos y en mayúsculas. */
const normCode = (s) => trimWs(s).toUpperCase();

// Congela una lista de opciones { code, es, en }
const options = (rows) => Object.freeze(rows.map(([code, es, en]) => Object.freeze({ code, es, en })));

/** Solo los códigos de una lista de opciones (en el mismo orden que _list en el servidor). */
export const codesOf = (list) => list.map((o) => o.code);

// ---------- Nombre de usuario ----------

// Palabras que no puede contener un nombre de usuario (igual que _list('USERNAME_RESERVED'))
export const RESERVED_USERNAME_WORDS = Object.freeze([
  'admin', 'globitifib', 'globalbank', 'soporte', 'support', 'root', 'sistema', 'system',
  'tesoreria', 'treasury', 'oficial', 'official', 'moderador', 'moderator', 'superuser',
]);

/** Nombre de usuario como se guarda y se envía: sin espacios en los extremos (conserva mayúsculas). */
export const normUsername = (s) => trimWs(s);

/**
 * Nombre de usuario: 8 a 32 caracteres, solo letras ASCII y dígitos, al menos
 * una letra y un número, sin palabras reservadas (igual que _username_error).
 * El repetido lo rechaza el servidor: "Ese nombre de usuario ya está en uso. Elige otro."
 */
export function validateUsername(value) {
  const v = normUsername(value);
  if (!v) return 'Escribe un nombre de usuario.';
  if (!/^[A-Za-z0-9]+$/.test(v)) return 'El nombre de usuario solo puede tener letras sin tildes (A-Z) y números, sin espacios ni símbolos.';
  if (v.length < 8 || v.length > 32) return 'El nombre de usuario debe tener de 8 a 32 caracteres.';
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return 'El nombre de usuario debe tener al menos una letra y un número.';
  const low = v.toLowerCase();
  if (RESERVED_USERNAME_WORDS.some((w) => low.includes(w))) {
    return 'Ese nombre de usuario no está permitido (contiene una palabra reservada). Elige otro.';
  }
  return '';
}

/** ¿Tiene forma de nombre de usuario? (para decidir si el inicio de sesión va por usuario o por correo) */
export const looksLikeUsername = (s) => /^[A-Za-z0-9]{8,32}$/.test(normUsername(s));

// ---------- Nombres y apellidos ----------

// Letras latinas (con tildes, ñ, ü, letras vietnamitas...), espacio, apóstrofo (' y ’), punto y guion
const NAME_CHARS_RX = /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u1E00-\u1EFF '.\u2019-]*$/;

/** Primer nombre: limpio, al menos 2 letras reales, solo letras y signos de nombre, máximo 40. */
export function validateFirstName(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe tu nombre.';
  if (!NAME_CHARS_RX.test(v)) return 'Tu nombre solo puede tener letras, espacios, guion, apóstrofo o punto.';
  if (charLength(v) > 40) return 'Tu nombre puede tener máximo 40 caracteres.';
  return '';
}

/** Segundo nombre (opcional): si se escribe, solo letras y signos de nombre, máximo 40. */
export function validateMiddleName(value) {
  const v = cleanName(value);
  if (!v) return '';
  if (!NAME_CHARS_RX.test(v)) return 'Tu segundo nombre solo puede tener letras, espacios, guion, apóstrofo o punto.';
  if (nameLetters(v) < 1) return 'Revisa tu segundo nombre o déjalo vacío.';
  if (charLength(v) > 40) return 'Tu segundo nombre puede tener máximo 40 caracteres.';
  return '';
}

/** Apellidos: limpios, al menos 2 letras reales, solo letras y signos de nombre, máximo 40. */
export function validateLastName(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe tu apellido.';
  if (!NAME_CHARS_RX.test(v)) return 'Tus apellidos solo pueden tener letras, espacios, guion, apóstrofo o punto.';
  if (charLength(v) > 40) return 'Tus apellidos pueden tener máximo 40 caracteres.';
  return '';
}

/** Nombre completo que arma el servidor: "nombre segundo apellidos" (ya limpios). */
export function composeFullName(first, middle, last) {
  return [cleanName(first), cleanName(middle), cleanName(last)].filter(Boolean).join(' ');
}

/** Nombres y apellidos juntos: cada parte y el total (máximo 80, como full_name). */
export function validatePersonNames(first, middle, last) {
  const e = validateFirstName(first) || validateMiddleName(middle) || validateLastName(last);
  if (e) return e;
  if (charLength(composeFullName(first, middle, last)) > 80) {
    return 'Tu nombre completo (nombres y apellidos) puede tener máximo 80 caracteres.';
  }
  return '';
}

// ---------- País de ciudadanía (ISO 3166-1 alfa-2) ----------

// 193 países de la ONU + HK, MO, PS, TW, VA y XK (código provisional de Kosovo
// que usan la UE y EE. UU.). Mismo orden que _list('COUNTRY') (por código).
export const COUNTRIES = options([
  ['AD', 'Andorra', 'Andorra'], ['AE', 'Emiratos Árabes Unidos', 'United Arab Emirates'],
  ['AF', 'Afganistán', 'Afghanistan'], ['AG', 'Antigua y Barbuda', 'Antigua and Barbuda'],
  ['AL', 'Albania', 'Albania'], ['AM', 'Armenia', 'Armenia'], ['AO', 'Angola', 'Angola'],
  ['AR', 'Argentina', 'Argentina'], ['AT', 'Austria', 'Austria'], ['AU', 'Australia', 'Australia'],
  ['AZ', 'Azerbaiyán', 'Azerbaijan'], ['BA', 'Bosnia y Herzegovina', 'Bosnia and Herzegovina'],
  ['BB', 'Barbados', 'Barbados'], ['BD', 'Bangladés', 'Bangladesh'], ['BE', 'Bélgica', 'Belgium'],
  ['BF', 'Burkina Faso', 'Burkina Faso'], ['BG', 'Bulgaria', 'Bulgaria'], ['BH', 'Baréin', 'Bahrain'],
  ['BI', 'Burundi', 'Burundi'], ['BJ', 'Benín', 'Benin'], ['BN', 'Brunéi', 'Brunei'],
  ['BO', 'Bolivia', 'Bolivia'], ['BR', 'Brasil', 'Brazil'], ['BS', 'Bahamas', 'Bahamas'],
  ['BT', 'Bután', 'Bhutan'], ['BW', 'Botsuana', 'Botswana'], ['BY', 'Bielorrusia', 'Belarus'],
  ['BZ', 'Belice', 'Belize'], ['CA', 'Canadá', 'Canada'],
  ['CD', 'República Democrática del Congo', 'Democratic Republic of the Congo'],
  ['CF', 'República Centroafricana', 'Central African Republic'],
  ['CG', 'República del Congo', 'Republic of the Congo'], ['CH', 'Suiza', 'Switzerland'],
  ['CI', 'Costa de Marfil', "Côte d'Ivoire"], ['CL', 'Chile', 'Chile'], ['CM', 'Camerún', 'Cameroon'],
  ['CN', 'China', 'China'], ['CO', 'Colombia', 'Colombia'], ['CR', 'Costa Rica', 'Costa Rica'],
  ['CU', 'Cuba', 'Cuba'], ['CV', 'Cabo Verde', 'Cabo Verde'], ['CY', 'Chipre', 'Cyprus'],
  ['CZ', 'Chequia', 'Czechia'], ['DE', 'Alemania', 'Germany'], ['DJ', 'Yibuti', 'Djibouti'],
  ['DK', 'Dinamarca', 'Denmark'], ['DM', 'Dominica', 'Dominica'],
  ['DO', 'República Dominicana', 'Dominican Republic'], ['DZ', 'Argelia', 'Algeria'],
  ['EC', 'Ecuador', 'Ecuador'], ['EE', 'Estonia', 'Estonia'], ['EG', 'Egipto', 'Egypt'],
  ['ER', 'Eritrea', 'Eritrea'], ['ES', 'España', 'Spain'], ['ET', 'Etiopía', 'Ethiopia'],
  ['FI', 'Finlandia', 'Finland'], ['FJ', 'Fiyi', 'Fiji'], ['FM', 'Micronesia', 'Micronesia'],
  ['FR', 'Francia', 'France'], ['GA', 'Gabón', 'Gabon'], ['GB', 'Reino Unido', 'United Kingdom'],
  ['GD', 'Granada', 'Grenada'], ['GE', 'Georgia', 'Georgia'], ['GH', 'Ghana', 'Ghana'],
  ['GM', 'Gambia', 'Gambia'], ['GN', 'Guinea', 'Guinea'], ['GQ', 'Guinea Ecuatorial', 'Equatorial Guinea'],
  ['GR', 'Grecia', 'Greece'], ['GT', 'Guatemala', 'Guatemala'], ['GW', 'Guinea-Bisáu', 'Guinea-Bissau'],
  ['GY', 'Guyana', 'Guyana'], ['HK', 'Hong Kong', 'Hong Kong'], ['HN', 'Honduras', 'Honduras'],
  ['HR', 'Croacia', 'Croatia'], ['HT', 'Haití', 'Haiti'], ['HU', 'Hungría', 'Hungary'],
  ['ID', 'Indonesia', 'Indonesia'], ['IE', 'Irlanda', 'Ireland'], ['IL', 'Israel', 'Israel'],
  ['IN', 'India', 'India'], ['IQ', 'Irak', 'Iraq'], ['IR', 'Irán', 'Iran'], ['IS', 'Islandia', 'Iceland'],
  ['IT', 'Italia', 'Italy'], ['JM', 'Jamaica', 'Jamaica'], ['JO', 'Jordania', 'Jordan'],
  ['JP', 'Japón', 'Japan'], ['KE', 'Kenia', 'Kenya'], ['KG', 'Kirguistán', 'Kyrgyzstan'],
  ['KH', 'Camboya', 'Cambodia'], ['KI', 'Kiribati', 'Kiribati'], ['KM', 'Comoras', 'Comoros'],
  ['KN', 'San Cristóbal y Nieves', 'Saint Kitts and Nevis'], ['KP', 'Corea del Norte', 'North Korea'],
  ['KR', 'Corea del Sur', 'South Korea'], ['KW', 'Kuwait', 'Kuwait'], ['KZ', 'Kazajistán', 'Kazakhstan'],
  ['LA', 'Laos', 'Laos'], ['LB', 'Líbano', 'Lebanon'], ['LC', 'Santa Lucía', 'Saint Lucia'],
  ['LI', 'Liechtenstein', 'Liechtenstein'], ['LK', 'Sri Lanka', 'Sri Lanka'], ['LR', 'Liberia', 'Liberia'],
  ['LS', 'Lesoto', 'Lesotho'], ['LT', 'Lituania', 'Lithuania'], ['LU', 'Luxemburgo', 'Luxembourg'],
  ['LV', 'Letonia', 'Latvia'], ['LY', 'Libia', 'Libya'], ['MA', 'Marruecos', 'Morocco'],
  ['MC', 'Mónaco', 'Monaco'], ['MD', 'Moldavia', 'Moldova'], ['ME', 'Montenegro', 'Montenegro'],
  ['MG', 'Madagascar', 'Madagascar'], ['MH', 'Islas Marshall', 'Marshall Islands'],
  ['MK', 'Macedonia del Norte', 'North Macedonia'], ['ML', 'Malí', 'Mali'], ['MM', 'Myanmar', 'Myanmar'],
  ['MN', 'Mongolia', 'Mongolia'], ['MO', 'Macao', 'Macao'], ['MR', 'Mauritania', 'Mauritania'],
  ['MT', 'Malta', 'Malta'], ['MU', 'Mauricio', 'Mauritius'], ['MV', 'Maldivas', 'Maldives'],
  ['MW', 'Malaui', 'Malawi'], ['MX', 'México', 'Mexico'], ['MY', 'Malasia', 'Malaysia'],
  ['MZ', 'Mozambique', 'Mozambique'], ['NA', 'Namibia', 'Namibia'], ['NE', 'Níger', 'Niger'],
  ['NG', 'Nigeria', 'Nigeria'], ['NI', 'Nicaragua', 'Nicaragua'], ['NL', 'Países Bajos', 'Netherlands'],
  ['NO', 'Noruega', 'Norway'], ['NP', 'Nepal', 'Nepal'], ['NR', 'Nauru', 'Nauru'],
  ['NZ', 'Nueva Zelanda', 'New Zealand'], ['OM', 'Omán', 'Oman'], ['PA', 'Panamá', 'Panama'],
  ['PE', 'Perú', 'Peru'], ['PG', 'Papúa Nueva Guinea', 'Papua New Guinea'], ['PH', 'Filipinas', 'Philippines'],
  ['PK', 'Pakistán', 'Pakistan'], ['PL', 'Polonia', 'Poland'], ['PS', 'Palestina', 'Palestine'],
  ['PT', 'Portugal', 'Portugal'], ['PW', 'Palaos', 'Palau'], ['PY', 'Paraguay', 'Paraguay'],
  ['QA', 'Catar', 'Qatar'], ['RO', 'Rumania', 'Romania'], ['RS', 'Serbia', 'Serbia'],
  ['RU', 'Rusia', 'Russia'], ['RW', 'Ruanda', 'Rwanda'], ['SA', 'Arabia Saudita', 'Saudi Arabia'],
  ['SB', 'Islas Salomón', 'Solomon Islands'], ['SC', 'Seychelles', 'Seychelles'], ['SD', 'Sudán', 'Sudan'],
  ['SE', 'Suecia', 'Sweden'], ['SG', 'Singapur', 'Singapore'], ['SI', 'Eslovenia', 'Slovenia'],
  ['SK', 'Eslovaquia', 'Slovakia'], ['SL', 'Sierra Leona', 'Sierra Leone'], ['SM', 'San Marino', 'San Marino'],
  ['SN', 'Senegal', 'Senegal'], ['SO', 'Somalia', 'Somalia'], ['SR', 'Surinam', 'Suriname'],
  ['SS', 'Sudán del Sur', 'South Sudan'], ['ST', 'Santo Tomé y Príncipe', 'São Tomé and Príncipe'],
  ['SV', 'El Salvador', 'El Salvador'], ['SY', 'Siria', 'Syria'], ['SZ', 'Esuatini', 'Eswatini'],
  ['TD', 'Chad', 'Chad'], ['TG', 'Togo', 'Togo'], ['TH', 'Tailandia', 'Thailand'],
  ['TJ', 'Tayikistán', 'Tajikistan'], ['TL', 'Timor Oriental', 'Timor-Leste'],
  ['TM', 'Turkmenistán', 'Turkmenistan'], ['TN', 'Túnez', 'Tunisia'], ['TO', 'Tonga', 'Tonga'],
  ['TR', 'Turquía', 'Türkiye'], ['TT', 'Trinidad y Tobago', 'Trinidad and Tobago'], ['TV', 'Tuvalu', 'Tuvalu'],
  ['TW', 'Taiwán', 'Taiwan'], ['TZ', 'Tanzania', 'Tanzania'], ['UA', 'Ucrania', 'Ukraine'],
  ['UG', 'Uganda', 'Uganda'], ['US', 'Estados Unidos', 'United States'], ['UY', 'Uruguay', 'Uruguay'],
  ['UZ', 'Uzbekistán', 'Uzbekistan'], ['VA', 'Ciudad del Vaticano', 'Vatican City'],
  ['VC', 'San Vicente y las Granadinas', 'Saint Vincent and the Grenadines'], ['VE', 'Venezuela', 'Venezuela'],
  ['VN', 'Vietnam', 'Vietnam'], ['VU', 'Vanuatu', 'Vanuatu'], ['WS', 'Samoa', 'Samoa'],
  ['XK', 'Kosovo', 'Kosovo'], ['YE', 'Yemen', 'Yemen'], ['ZA', 'Sudáfrica', 'South Africa'],
  ['ZM', 'Zambia', 'Zambia'], ['ZW', 'Zimbabue', 'Zimbabwe'],
]);

/** País de ciudadanía: código de la lista (puede ser distinto del país de residencia). */
export function validateCitizenship(value) {
  return COUNTRIES.some((c) => c.code === normCode(value)) ? '' : 'Elige tu país de ciudadanía de la lista.';
}

// ---------- Código postal ----------

// CO: 6 dígitos. US: ZIP de 5 dígitos o ZIP+4 (9 dígitos sin guion se rechazan: forma de SSN).
const POSTAL_RX = { CO: /^[0-9]{6}$/, US: /^[0-9]{5}(-[0-9]{4})?$/ };

/** Código postal de residencia según el país. */
export function validatePostalCode(country, value) {
  if (!POSTAL_RX[country]) return 'Elige tu país.';
  const v = trimWs(value);
  if (!v) return 'Escribe tu código postal.';
  if (!POSTAL_RX[country].test(v)) {
    return country === 'CO'
      ? 'El código postal de Colombia debe tener 6 dígitos (ej. 110111).'
      : 'Escribe un código ZIP válido: 5 dígitos o ZIP+4 (ej. 12345 o 12345-6789).';
  }
  return '';
}

// ---------- 54: código postal según el departamento (CO) o el estado (US) ----------
// CO: los 2 primeros dígitos son el código DANE del departamento. US: los 3 primeros
// dígitos del ZIP por estado (USPS). Misma tabla que _postal_region_ok del servidor.
const CO_POSTAL_PREFIX = Object.freeze({
  'Amazonas': '91', 'Antioquia': '05', 'Arauca': '81', 'Atlántico': '08', 'Bolívar': '13', 'Boyacá': '15',
  'Caldas': '17', 'Caquetá': '18', 'Casanare': '85', 'Cauca': '19', 'Cesar': '20', 'Chocó': '27',
  'Córdoba': '23', 'Cundinamarca': '25', 'Guainía': '94', 'Guaviare': '95', 'Huila': '41', 'La Guajira': '44',
  'Magdalena': '47', 'Meta': '50', 'Nariño': '52', 'Norte de Santander': '54', 'Putumayo': '86', 'Quindío': '63',
  'Risaralda': '66', 'San Andrés y Providencia': '88', 'Santander': '68', 'Sucre': '70', 'Tolima': '73',
  'Valle del Cauca': '76', 'Vaupés': '97', 'Vichada': '99', 'Bogotá D.C.': '11',
});
const US_ZIP_RANGES = Object.freeze({
  'Alabama': [[350, 369]], 'Alaska': [[995, 999]], 'Arizona': [[850, 865]], 'Arkansas': [[716, 729]],
  'California': [[900, 961]], 'Colorado': [[800, 816]], 'Connecticut': [[60, 69]], 'Delaware': [[197, 199]],
  'District of Columbia': [[200, 200], [202, 205], [569, 569]], 'Florida': [[320, 349]], 'Georgia': [[300, 319], [398, 399]],
  'Hawaii': [[967, 968]], 'Idaho': [[832, 838]], 'Illinois': [[600, 629]], 'Indiana': [[460, 479]], 'Iowa': [[500, 528]],
  'Kansas': [[660, 679]], 'Kentucky': [[400, 427]], 'Louisiana': [[700, 714]], 'Maine': [[39, 49]],
  'Maryland': [[206, 219]], 'Massachusetts': [[10, 27], [55, 55]], 'Michigan': [[480, 499]], 'Minnesota': [[550, 567]],
  'Mississippi': [[386, 397]], 'Missouri': [[630, 658]], 'Montana': [[590, 599]], 'Nebraska': [[680, 693]],
  'Nevada': [[889, 898]], 'New Hampshire': [[30, 38]], 'New Jersey': [[70, 89]], 'New Mexico': [[870, 884]],
  'New York': [[5, 5], [100, 149]], 'North Carolina': [[270, 289]], 'North Dakota': [[580, 588]], 'Ohio': [[430, 459]],
  'Oklahoma': [[730, 732], [734, 749]], 'Oregon': [[970, 979]], 'Pennsylvania': [[150, 196]], 'Rhode Island': [[28, 29]],
  'South Carolina': [[290, 299]], 'South Dakota': [[570, 577]], 'Tennessee': [[370, 385]],
  'Texas': [[733, 733], [750, 799], [885, 885]], 'Utah': [[840, 847]], 'Vermont': [[50, 54], [56, 59]],
  'Virginia': [[201, 201], [220, 246]], 'Washington': [[980, 994]], 'West Virginia': [[247, 268]],
  'Wisconsin': [[530, 549]], 'Wyoming': [[820, 831]],
});

/** ¿El código postal (ya con formato válido) es del departamento o estado elegido? */
export function postalMatchesRegion(country, region, postal) {
  const v = trimWs(postal);
  const r = cleanName(region);
  if (country === 'CO') return !!CO_POSTAL_PREFIX[r] && v.slice(0, 2) === CO_POSTAL_PREFIX[r];
  if (country !== 'US' || !/^[0-9]{3}/.test(v) || !US_ZIP_RANGES[r]) return false;
  const pre = Number(v.slice(0, 3));
  return US_ZIP_RANGES[r].some(([lo, hi]) => pre >= lo && pre <= hi);
}

/** Con qué empieza el código postal del departamento/estado ("05" · "750–799, 733, 885"); '' si no hay. */
export function postalPrefixHint(country, region) {
  const r = cleanName(region);
  if (country === 'CO') return CO_POSTAL_PREFIX[r] || '';
  const ranges = US_ZIP_RANGES[r];
  if (!ranges) return '';
  const p3 = (n) => String(n).padStart(3, '0');
  return ranges.map(([lo, hi]) => (lo === hi ? p3(lo) : p3(lo) + '–' + p3(hi))).join(', ');
}

/**
 * Código postal de la solicitud de tarjeta: formato del país y, además, que sea del
 * departamento/estado (54). Mismos mensajes que _card_check_place.
 */
export function validateCardPostalCode(country, region, value, delivery = false) {
  const base = delivery ? validateDeliveryPostalCode(country, value) : validatePostalCode(country, value);
  if (base) return base;
  if (validateRegion(country, region)) return '';   // el error va en el departamento/estado
  if (postalMatchesRegion(country, region, value)) return '';
  if (country === 'CO') {
    return delivery ? 'El código postal de entrega no corresponde al departamento elegido.' : 'El código postal no corresponde al departamento elegido.';
  }
  return delivery ? 'El código ZIP de entrega no corresponde al estado elegido.' : 'El código ZIP no corresponde al estado elegido.';
}

/** 54: barrio de residencia (2 a 60 caracteres, al menos 2 letras o dígitos). */
export function validateNeighborhood(value) {
  const v = cleanName(value);
  if (nameLetters(v) + (v.match(/[0-9]/g) || []).length < 2) return 'Escribe tu barrio.';
  if (charLength(v) > 60) return 'El barrio puede tener máximo 60 caracteres.';
  return '';
}

// ---------- Perfil financiero (listas cerradas, nunca cifras exactas) ----------

export const OCCUPATIONS = options([
  ['ADMINISTRACION', 'Administración y oficina', 'Administration and office'],
  ['AGRO', 'Agricultura, ganadería y pesca', 'Agriculture, livestock and fishing'],
  ['ARTE_CULTURA', 'Arte, cultura y diseño', 'Arts, culture and design'],
  ['CIENCIA', 'Ciencia e investigación', 'Science and research'],
  ['COMERCIO', 'Comercio y ventas', 'Retail and sales'],
  ['COMUNICACIONES', 'Comunicaciones y medios', 'Communications and media'],
  ['CONSTRUCCION', 'Construcción', 'Construction'],
  ['DEPORTE', 'Deporte', 'Sports'],
  ['DERECHO', 'Derecho', 'Law'],
  ['EDUCACION', 'Educación y docencia', 'Education and teaching'],
  ['EN_FORMACION', 'En formación académica', 'In academic training'],
  ['FINANZAS', 'Finanzas y contabilidad', 'Finance and accounting'],
  ['FUERZA_PUBLICA', 'Fuerza pública', 'Military and police'],
  ['GASTRONOMIA', 'Gastronomía', 'Food service'],
  ['HOGAR', 'Labores del hogar', 'Homemaking'],
  ['INGENIERIA', 'Ingeniería', 'Engineering'],
  ['MANUFACTURA', 'Manufactura e industria', 'Manufacturing and industry'],
  ['OFICIOS', 'Oficios técnicos', 'Skilled trades'],
  ['SALUD', 'Salud', 'Healthcare'],
  ['SECTOR_PUBLICO', 'Sector público', 'Public sector'],
  ['SERVICIOS', 'Servicios generales', 'General services'],
  ['TECNOLOGIA', 'Tecnología', 'Technology'],
  ['TRANSPORTE', 'Transporte y logística', 'Transportation and logistics'],
  ['TURISMO', 'Turismo y hotelería', 'Tourism and hospitality'],
  ['NINGUNA', 'Ninguna', 'None'],
  ['OTRA', 'Otra', 'Other'],
]);

export const EMPLOYMENT_STATUSES = options([
  ['EMPLEADO', 'Empleado', 'Employed'],
  ['INDEPENDIENTE', 'Independiente', 'Self-employed'],
  ['EMPRESARIO', 'Empresario', 'Business owner'],
  ['EN_FORMACION', 'En formación académica', 'In academic training'],
  ['DESEMPLEADO', 'Desempleado', 'Unemployed'],
  ['PENSIONADO', 'Pensionado', 'Retired'],
  ['HOGAR', 'Labores del hogar', 'Homemaker'],
  ['OTRO', 'Otro', 'Other'],
]);

// Ingresos anuales de la persona: COP en Colombia, USD en EE. UU.
export const INCOME_RANGES = Object.freeze({
  CO: options([
    ['SIN_INGRESOS', 'Sin ingresos', 'No income'],
    ['COP_HASTA_20M', 'Hasta $ 20.000.000 COP', 'Up to COP 20,000,000'],
    ['COP_20M_50M', 'Más de $ 20.000.000 y hasta $ 50.000.000 COP', 'Over COP 20,000,000 up to 50,000,000'],
    ['COP_50M_100M', 'Más de $ 50.000.000 y hasta $ 100.000.000 COP', 'Over COP 50,000,000 up to 100,000,000'],
    ['COP_100M_200M', 'Más de $ 100.000.000 y hasta $ 200.000.000 COP', 'Over COP 100,000,000 up to 200,000,000'],
    ['COP_MAS_200M', 'Más de $ 200.000.000 COP', 'Over COP 200,000,000'],
  ]),
  US: options([
    ['SIN_INGRESOS', 'Sin ingresos', 'No income'],
    ['USD_HASTA_25K', 'Hasta US$ 25.000', 'Up to US$25,000'],
    ['USD_25K_50K', 'Más de US$ 25.000 y hasta US$ 50.000', 'Over US$25,000 up to US$50,000'],
    ['USD_50K_100K', 'Más de US$ 50.000 y hasta US$ 100.000', 'Over US$50,000 up to US$100,000'],
    ['USD_100K_200K', 'Más de US$ 100.000 y hasta US$ 200.000', 'Over US$100,000 up to US$200,000'],
    ['USD_MAS_200K', 'Más de US$ 200.000', 'Over US$200,000'],
  ]),
});

export const FUNDS_SOURCES = options([
  ['SALARIO', 'Salario', 'Salary'],
  ['NEGOCIO', 'Negocio propio', 'Own business'],
  ['PENSION', 'Pensión', 'Pension'],
  ['AHORROS', 'Ahorros', 'Savings'],
  ['INVERSIONES', 'Inversiones', 'Investments'],
  ['HERENCIA', 'Herencia', 'Inheritance'],
  ['APOYO_FAMILIAR', 'Apoyo familiar', 'Family support'],
  ['OTRO', 'Otro', 'Other'],
]);

// Lo que un menor de edad no puede elegir (igual que _list('MINOR_BLOCKED_*'))
export const MINOR_BLOCKED_EMPLOYMENT = Object.freeze(['EMPRESARIO', 'PENSIONADO']);
export const MINOR_BLOCKED_FUNDS = Object.freeze(['NEGOCIO', 'PENSION']);

const inList = (list, value) => list.some((o) => o.code === normCode(value));

/** Ocupación de la lista. */
export function validateOccupation(value) {
  return inList(OCCUPATIONS, value) ? '' : 'Elige tu ocupación de la lista.';
}

/** Situación laboral de la lista; un menor no puede ser EMPRESARIO ni PENSIONADO. */
export function validateEmploymentStatus(value, isMinor = false) {
  if (!inList(EMPLOYMENT_STATUSES, value)) return 'Elige tu situación laboral de la lista.';
  if (isMinor === true && MINOR_BLOCKED_EMPLOYMENT.includes(normCode(value))) {
    return 'Esa situación laboral no está disponible para menores de edad.';
  }
  return '';
}

/** Rango de ingresos anuales de la lista del país de residencia. */
export function validateAnnualIncome(country, value) {
  const list = INCOME_RANGES[country];
  if (!list) return 'Elige tu país.';
  return inList(list, value) ? '' : 'Elige tu rango de ingresos anuales de la lista.';
}

/** Origen de los fondos de la lista; un menor no puede elegir NEGOCIO ni PENSION. */
export function validateSourceOfFunds(value, isMinor = false) {
  if (!inList(FUNDS_SOURCES, value)) return 'Elige el origen de tus fondos de la lista.';
  if (isMinor === true && MINOR_BLOCKED_FUNDS.includes(normCode(value))) {
    return 'Ese origen de fondos no está disponible para menores de edad.';
  }
  return '';
}

// ---------- Empresa (business / both) ----------

// Tipo de sociedad según el país
export const ENTITY_TYPES = Object.freeze({
  CO: options([
    ['SAS', 'Sociedad por acciones simplificada (S.A.S.)', 'Simplified joint-stock company (S.A.S.)'],
    ['SA', 'Sociedad anónima (S.A.)', 'Corporation (S.A.)'],
    ['LTDA', 'Sociedad limitada (Ltda.)', 'Limited liability company (Ltda.)'],
    ['SCA', 'Sociedad en comandita por acciones (S.C.A.)', 'Partnership limited by shares (S.C.A.)'],
    ['EU', 'Empresa unipersonal (E.U.)', 'Sole-owner company (E.U.)'],
    ['PERSONA_NATURAL_COMERCIANTE', 'Persona natural comerciante', 'Individual merchant'],
    ['ESAL', 'Entidad sin ánimo de lucro (ESAL)', 'Nonprofit entity (ESAL)'],
    ['OTRA', 'Otra', 'Other'],
  ]),
  US: options([
    ['LLC', 'Sociedad de responsabilidad limitada (LLC)', 'Limited liability company (LLC)'],
    ['CORPORATION', 'Corporación (C Corporation)', 'Corporation (C Corporation)'],
    ['S_CORPORATION', 'Corporación S (S Corporation)', 'S Corporation'],
    ['PARTNERSHIP', 'Sociedad colectiva (Partnership)', 'Partnership'],
    ['SOLE_PROPRIETORSHIP', 'Propietario único (Sole proprietorship)', 'Sole proprietorship'],
    ['NONPROFIT', 'Organización sin ánimo de lucro (Nonprofit)', 'Nonprofit organization'],
    ['OTHER', 'Otra', 'Other'],
  ]),
});

export const INDUSTRIES = options([
  ['COMERCIO', 'Comercio', 'Retail and wholesale'],
  ['SERVICIOS', 'Servicios', 'Services'],
  ['TECNOLOGIA', 'Tecnología', 'Technology'],
  ['MANUFACTURA', 'Manufactura', 'Manufacturing'],
  ['CONSTRUCCION', 'Construcción', 'Construction'],
  ['AGRO', 'Agropecuario', 'Agriculture'],
  ['TRANSPORTE', 'Transporte y logística', 'Transportation and logistics'],
  ['SALUD', 'Salud', 'Healthcare'],
  ['EDUCACION', 'Educación', 'Education'],
  ['ALIMENTOS', 'Alimentos y bebidas', 'Food and beverages'],
  ['FINANZAS', 'Finanzas y seguros', 'Finance and insurance'],
  ['INMOBILIARIA', 'Inmobiliaria', 'Real estate'],
  ['ENTRETENIMIENTO', 'Entretenimiento', 'Entertainment'],
  ['TURISMO', 'Turismo y hotelería', 'Tourism and hospitality'],
  ['CONSULTORIA', 'Consultoría', 'Consulting'],
  ['COMUNICACIONES', 'Comunicaciones y medios', 'Communications and media'],
  ['MINERIA_ENERGIA', 'Minería y energía', 'Mining and energy'],
  ['OTRA', 'Otra', 'Other'],
]);

// Ingresos anuales de la empresa: COP en Colombia, USD en EE. UU.
export const REVENUE_RANGES = Object.freeze({
  CO: options([
    ['SIN_INGRESOS', 'Sin ingresos todavía', 'No revenue yet'],
    ['COP_HASTA_100M', 'Hasta $ 100.000.000 COP', 'Up to COP 100,000,000'],
    ['COP_100M_500M', 'Más de $ 100.000.000 y hasta $ 500.000.000 COP', 'Over COP 100,000,000 up to 500,000,000'],
    ['COP_500M_2000M', 'Más de $ 500.000.000 y hasta $ 2.000.000.000 COP', 'Over COP 500,000,000 up to 2,000,000,000'],
    ['COP_2000M_10000M', 'Más de $ 2.000.000.000 y hasta $ 10.000.000.000 COP', 'Over COP 2,000,000,000 up to 10,000,000,000'],
    ['COP_MAS_10000M', 'Más de $ 10.000.000.000 COP', 'Over COP 10,000,000,000'],
  ]),
  US: options([
    ['SIN_INGRESOS', 'Sin ingresos todavía', 'No revenue yet'],
    ['USD_HASTA_100K', 'Hasta US$ 100.000', 'Up to US$100,000'],
    ['USD_100K_500K', 'Más de US$ 100.000 y hasta US$ 500.000', 'Over US$100,000 up to US$500,000'],
    ['USD_500K_1M', 'Más de US$ 500.000 y hasta US$ 1.000.000', 'Over US$500,000 up to US$1,000,000'],
    ['USD_1M_5M', 'Más de US$ 1.000.000 y hasta US$ 5.000.000', 'Over US$1,000,000 up to US$5,000,000'],
    ['USD_MAS_5M', 'Más de US$ 5.000.000', 'Over US$5,000,000'],
  ]),
});

// Rol de quien registra la empresa (en esta versión es el único dueño o responsable)
export const BUSINESS_ROLES = options([
  ['DUENO', 'Dueño', 'Owner'],
  ['REPRESENTANTE_AUTORIZADO', 'Representante autorizado', 'Authorized representative'],
  ['ADMINISTRADOR', 'Administrador', 'Manager'],
]);

const lettersOrDigits = (v) => nameLetters(v) + (v.match(/[0-9]/g) || []).length;

/** Nombre comercial (opcional): si se escribe, 2 letras o dígitos reales y máximo 120. */
export function validateDba(value) {
  const v = cleanName(value);
  if (!v) return '';
  if (lettersOrDigits(v) < 2) return 'Revisa el nombre comercial o déjalo vacío.';
  if (charLength(v) > 120) return 'El nombre comercial puede tener máximo 120 caracteres.';
  return '';
}

/** Tipo de sociedad de la lista del país. */
export function validateEntityType(country, value) {
  const list = ENTITY_TYPES[country];
  if (!list) return 'Elige tu país.';
  return inList(list, value) ? '' : 'Elige el tipo de sociedad de la lista.';
}

/** Fecha de constitución: 'AAAA-MM-DD' válida, no futura y no anterior a 1800. */
export function validateFormationDate(iso, todayIso = todayBogota()) {
  const s = String(iso ?? '');
  if (isBlank(s)) return 'Escribe la fecha de constitución de la empresa.';
  if (!parseIsoDate(s)) return 'La fecha de constitución no es válida (usa el formato AAAA-MM-DD).';
  if (s > todayIso) return 'La fecha de constitución no puede ser futura.';
  if (s < '1800-01-01') return 'La fecha de constitución no puede ser anterior a 1800.';
  return '';
}

/** Departamento o estado donde se constituyó la empresa (lista REGIONS del país). */
export function validateFormationRegion(country, value) {
  if (!REGIONS[country]) return 'Elige tu país.';
  if (!REGIONS[country].includes(cleanName(value))) {
    return country === 'CO' ? 'Elige el departamento donde se constituyó la empresa.' : 'Elige el estado donde se constituyó la empresa.';
  }
  return '';
}

/** Actividad económica de la lista. */
export function validateIndustry(value) {
  return inList(INDUSTRIES, value) ? '' : 'Elige la actividad económica de la empresa de la lista.';
}

/** Descripción de la actividad: limpia, de 10 a 300 caracteres y al menos 5 letras o dígitos reales. */
export function validateBusinessDescription(value) {
  const v = cleanName(value);
  if (lettersOrDigits(v) < 5 || charLength(v) < 10) return 'Describe brevemente la actividad de la empresa (mínimo 10 caracteres).';
  if (charLength(v) > 300) return 'La descripción de la empresa puede tener máximo 300 caracteres.';
  return '';
}

/** Teléfono de la empresa: obligatorio, misma regla y formato E.164 que el celular (normPhone). */
export function validateBusinessPhone(country, raw) {
  if (!PHONE_RX[country]) return 'Elige tu país.';
  if (phoneIsBlank(raw)) return 'Escribe el teléfono de la empresa.';
  if (!normPhone(country, raw)) {
    return country === 'CO'
      ? 'El teléfono de la empresa no es válido: deben ser 10 dígitos que empiezan por 3 (ej. 300 123 4567).'
      : 'El teléfono de la empresa no es válido: deben ser 10 dígitos (ej. (202) 555-0123).';
  }
  return '';
}

/** Correo de la empresa: obligatorio, misma forma que el del acudiente. */
export function validateBusinessEmail(value) {
  const v = normEmail(String(value ?? ''));
  if (!v) return 'Escribe el correo de la empresa.';
  if (charLength(v) > 254 || !EMAIL_RX.test(v)) return 'Revisa el correo de la empresa.';
  return '';
}

/** Dirección de la empresa: misma regla que la dirección de residencia. */
export function validateBusinessAddress(value) {
  const v = cleanName(value);
  if (lettersOrDigits(v) < 3) return 'Escribe la dirección de la empresa.';
  if (charLength(v) < 5) return 'La dirección de la empresa debe tener al menos 5 caracteres.';
  if (charLength(v) > 120) return 'La dirección de la empresa puede tener máximo 120 caracteres.';
  return '';
}

/** Ciudad de la empresa: misma regla que la ciudad de residencia. */
export function validateBusinessCity(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe la ciudad de la empresa.';
  if (charLength(v) > 60) return 'La ciudad de la empresa puede tener máximo 60 caracteres.';
  return '';
}

/** Departamento o estado de la empresa (lista REGIONS del país). */
export function validateBusinessRegion(country, value) {
  if (!REGIONS[country]) return 'Elige tu país.';
  if (!REGIONS[country].includes(cleanName(value))) {
    return country === 'CO' ? 'Elige el departamento de la empresa de la lista.' : 'Elige el estado de la empresa de la lista.';
  }
  return '';
}

/** Código postal de la empresa (mismas reglas por país). */
export function validateBusinessPostalCode(country, value) {
  if (!POSTAL_RX[country]) return 'Elige tu país.';
  const v = trimWs(value);
  if (!v) return 'Escribe el código postal de la empresa.';
  if (!POSTAL_RX[country].test(v)) {
    return country === 'CO'
      ? 'El código postal de la empresa debe tener 6 dígitos (ej. 110111).'
      : 'El código ZIP de la empresa no es válido: 5 dígitos o ZIP+4 (ej. 12345 o 12345-6789).';
  }
  return '';
}

// Solo https://, dominio con al menos un punto y terminación de 2+ letras, puerto
// opcional y ruta con caracteres de URL (sin espacios, comillas ni < >). Igual que _valid_website.
const WEBSITE_RX = /^https:\/\/([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?[.])+[A-Za-z]{2,63}(:[0-9]{1,5})?([\/?#][-A-Za-z0-9._~:\/?#@!$&()*+,;=%]*)?$/;

/** Sitio web (opcional): si se escribe, solo https:// y máximo 200 caracteres. */
export function validateWebsite(value) {
  const v = trimWs(value);
  if (!v) return '';
  if (charLength(v) > 200) return 'El sitio web puede tener máximo 200 caracteres.';
  if (!WEBSITE_RX.test(v)) return 'Escribe el sitio web completo, empezando por https:// (ej. https://www.miempresa.com).';
  return '';
}

/** Rango de ingresos anuales de la empresa de la lista del país. */
export function validateAnnualRevenue(country, value) {
  const list = REVENUE_RANGES[country];
  if (!list) return 'Elige tu país.';
  return inList(list, value) ? '' : 'Elige el rango de ingresos anuales de la empresa de la lista.';
}

/** Rol en la empresa de la lista. */
export function validateBusinessRole(value) {
  return inList(BUSINESS_ROLES, value) ? '' : 'Elige tu rol en la empresa de la lista.';
}

/** Cargo en la empresa: limpio, al menos 2 letras reales y máximo 60 caracteres. */
export function validatePosition(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe tu cargo en la empresa.';
  if (charLength(v) > 60) return 'Tu cargo puede tener máximo 60 caracteres.';
  return '';
}

const OWNERSHIP_RX = /^[0-9]{1,3}([.,][0-9]{1,2})?$/;
const OWNERSHIP_BAD = 'El porcentaje de participación debe ser un número de 0 a 100, con máximo 2 decimales.';

/** Porcentaje como lo guarda el servidor (número) o null si no es válido. Acepta coma o punto decimal. */
export function normOwnership(value) {
  const v = trimWs(value);
  if (!OWNERSHIP_RX.test(v)) return null;
  const n = Number(v.replace(',', '.'));
  return n <= 100 ? n : null;
}

/**
 * Porcentaje de participación: de 0 a 100 con máximo 2 decimales; si el rol es
 * DUENO debe ser mayor que 0. Se puede enviar como número o como texto.
 */
export function validateOwnershipPercentage(value, role) {
  const v = trimWs(value);
  if (!v) return 'Escribe tu porcentaje de participación en la empresa (de 0 a 100).';
  const n = normOwnership(v);
  if (n === null) return OWNERSHIP_BAD;
  if (normCode(role) === 'DUENO' && n === 0) return 'Si eres dueño de la empresa, tu participación debe ser mayor que 0 %.';
  return '';
}

/** Casilla obligatoria "autorizo administrar la cuenta de la empresa". */
export function validateBusinessAuthorized(checked) {
  return checked === true ? '' : 'Debes autorizar la administración de la cuenta de la empresa.';
}

// =============================================================
// Créditos (V2.6.0 · 26_prestamos.sql). Mismas reglas y MISMOS mensajes que
// _loan_purposes y _loan_check_income del servidor: la app avisa antes de
// enviar; la validación que manda es la del servidor.
// =============================================================

/** Destinos del crédito (mismo orden y códigos que _loan_purposes()). */
export const LOAN_PURPOSES = options([
  ['LIBRE_INVERSION', 'Libre inversión', 'Personal use'],
  ['EDUCACION', 'Educación', 'Education'],
  ['VEHICULO', 'Vehículo', 'Vehicle'],
  ['VIVIENDA_MEJORAS', 'Mejoras de vivienda', 'Home improvements'],
  ['SALUD', 'Salud', 'Health'],
  ['NEGOCIO', 'Negocio', 'Business'],
  ['PAGO_DEUDAS', 'Pago de deudas', 'Debt payoff'],
  ['OTRO', 'Otro', 'Other'],
]);

/** Tope de cordura de los ingresos mensuales declarados (igual que el servidor). */
export const LOAN_INCOME_MAX = 10000000000;

const LOAN_NO_CENTS = 'Los ingresos y gastos mensuales deben ser en pesos, sin centavos.';

/**
 * Valor en pesos de un campo de ingresos o gastos: número, o texto con
 * dígitos (se aceptan puntos o espacios de miles: "1.250.000").
 * Devuelve NaN si está vacío o no es un número; un decimal se conserva (para
 * avisar "sin centavos").
 */
export function loanPesos(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const v = trimWs(value).replace(/^\$\s*/, '');
  if (!v) return NaN;
  if (/^\d+$/.test(v)) return Number(v);
  if (/^\d{1,3}([. ]\d{3})+$/.test(v)) return Number(v.replace(/\D/g, ''));
  if (/^\d+([.,]\d{3})*[.,]\d{1,2}$/.test(v)) return Number(v.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return NaN;
}

/** Destino del crédito: uno de LOAN_PURPOSES. */
export function validateLoanPurpose(value) {
  return codesOf(LOAN_PURPOSES).includes(normCode(value)) ? '' : 'Elige el destino del crédito.';
}

/** Ingresos mensuales declarados: mayores que cero, en pesos enteros y no absurdos. */
export function validateMonthlyIncome(value) {
  const n = loanPesos(value);
  if (!Number.isFinite(n) || n <= 0) return 'Escribe tus ingresos mensuales (mayores que cero).';
  if (!Number.isInteger(n)) return LOAN_NO_CENTS;
  if (n > LOAN_INCOME_MAX) return 'Los ingresos mensuales parecen demasiado altos. Revisa el valor.';
  return '';
}

/** Gastos mensuales declarados: cero o más, en pesos enteros y menores que los ingresos. */
export function validateMonthlyExpenses(value, income) {
  const n = loanPesos(value);
  if (!Number.isFinite(n) || n < 0) return 'Escribe tus gastos mensuales (cero o más).';
  if (!Number.isInteger(n)) return LOAN_NO_CENTS;
  const inc = loanPesos(income);
  if (Number.isFinite(inc) && n >= inc) return 'Tus gastos mensuales deben ser menores que tus ingresos.';
  return '';
}

// Solicitud de tarjeta (49): datos laborales, obligaciones y autorizaciones (mismos mensajes del servidor)
/** Situación laboral para la solicitud de tarjeta. */
export function validateCardEmployment(value) {
  return codesOf(EMPLOYMENT_STATUSES).includes(trimWs(value).toUpperCase()) ? '' : 'Elige tu situación laboral de la lista.';
}
/** Actividad económica para la solicitud de tarjeta. */
export function validateCardOccupation(value) {
  return codesOf(OCCUPATIONS).includes(trimWs(value).toUpperCase()) ? '' : 'Elige tu actividad económica de la lista.';
}
/** Empresa: obligatoria si es EMPLEADO; de 2 a 80 caracteres si se escribe. */
export function validateCardEmployer(status, value) {
  const v = cleanName(value);
  if (!v) return trimWs(status).toUpperCase() === 'EMPLEADO' ? 'Escribe la empresa donde trabajas.' : '';
  return charLength(v) < 2 || charLength(v) > 80 ? 'El nombre de la empresa debe tener de 2 a 80 caracteres.' : '';
}
/** Antigüedad laboral en meses enteros, de 0 a 720. */
export function validateJobMonths(value) {
  const v = trimWs(value);
  return /^\d{1,3}$/.test(v) && Number(v) <= 720 ? '' : 'La antigüedad laboral debe ser un número entero de meses, de 0 a 720.';
}
/** Obligaciones financieras mensuales: cero o más, en unidades enteras. */
export function validateMonthlyDebts(value, currency = 'COP') {
  const n = loanPesos(value);
  if (!Number.isFinite(n) || n < 0) return 'Escribe tus obligaciones financieras mensuales (cero o más).';
  return Number.isInteger(n) ? ''
    : `Las obligaciones financieras mensuales deben ser en ${currency === 'USD' ? 'dólares enteros' : 'pesos'}, sin centavos.`;
}
/** Autorizaciones obligatorias para solicitar la tarjeta. */
export function validateCardAuthorizations(data, bureau) {
  if (data !== true) return 'Debes autorizar el tratamiento de tus datos personales para solicitar la tarjeta.';
  if (bureau !== true) return 'Debes autorizar la consulta de tu información en centrales de riesgo para solicitar la tarjeta.';
  return '';
}

// =============================================================
// Reclamos (V2.7.0 · 27_reclamos.sql). Mismas reglas y MISMOS mensajes que
// _claim_categories y crear_reclamo del servidor.
// =============================================================

/** Tipos de problema de un reclamo (mismo orden y códigos que _claim_categories()). */
export const CLAIM_CATEGORIES = options([
  ['NO_RECONOCE', 'No reconozco este movimiento', "I don't recognize this transaction"],
  ['MONTO_INCORRECTO', 'El monto es incorrecto', 'The amount is wrong'],
  ['NO_LLEGO', 'El dinero no llegó', "The money didn't arrive"],
  ['DUPLICADO', 'Me cobraron dos veces', 'I was charged twice'],
  ['CREDITO', 'Problema con mi crédito', 'Problem with my loan'],
  ['OTRO', 'Otro problema', 'Other problem'],
]);

export const CLAIM_DESCRIPTION_MIN = 10;
export const CLAIM_DESCRIPTION_MAX = 1000;

/** Tipo de problema: uno de CLAIM_CATEGORIES. */
export function validateClaimCategory(value) {
  return codesOf(CLAIM_CATEGORIES).includes(normCode(value)) ? '' : 'Elige el tipo de problema.';
}

/**
 * Descripción del reclamo: de 10 a 1000 caracteres DESPUÉS de limpiarla como el
 * servidor (_clean_name: una sola línea, sin invisibles ni espacios repetidos).
 */
export function validateClaimDescription(value) {
  const n = charLength(cleanName(value));
  return n >= CLAIM_DESCRIPTION_MIN && n <= CLAIM_DESCRIPTION_MAX ? '' : 'Describe el problema (de 10 a 1000 caracteres).';
}

// =============================================================
// Soportes de ingresos de un crédito (V2.8.0 · 28_creditos_hardening.sql).
// Mismos códigos y MISMOS mensajes que _loan_document_kinds y
// registrar_soporte_prestamo del servidor (y que el bucket privado
// soportes-credito: PDF, JPG o PNG de hasta 5 MB). La app avisa antes de
// subir; manda el servidor, que revisa el tipo y el tamaño reales en Storage.
// =============================================================

/** Tipos de soporte (mismo orden y códigos que _loan_document_kinds()). */
export const LOAN_DOCUMENT_KINDS = options([
  ['DESPRENDIBLE_NOMINA', 'Desprendible de nómina', 'Pay stub'],
  ['CERTIFICADO_LABORAL', 'Certificado laboral', 'Employment letter'],
  ['CERTIFICADO_INGRESOS', 'Certificado de ingresos', 'Income certificate'],
  ['EXTRACTO_BANCARIO', 'Extracto bancario', 'Bank statement'],
  ['DECLARACION_RENTA', 'Declaración de renta', 'Tax return'],
  ['OTRO', 'Otro soporte', 'Other document'],
]);

/** Tamaño máximo de un soporte: 5 MB (file_size_limit del bucket y CHECK de loan_documents). */
export const LOAN_DOCUMENT_MAX_BYTES = 5242880;

/** Tipos de archivo aceptados y la extensión que les corresponde. */
export const LOAN_DOCUMENT_MIME_EXT = Object.freeze({ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' });

/** Tipo de soporte: uno de LOAN_DOCUMENT_KINDS. */
export function validateLoanDocumentKind(value) {
  return codesOf(LOAN_DOCUMENT_KINDS).includes(normCode(value)) ? '' : 'Elige el tipo de soporte.';
}

/** Tipo MIME de una extensión (.pdf, .jpg/.jpeg, .png), o '' si no es de las aceptadas. */
export function loanDocumentMimeOf(fileName) {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(fileName ?? '').trim());
  const ext = m ? m[1].toLowerCase() : '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  return '';
}

/**
 * Archivo de un soporte antes de subirlo: tipo (PDF, JPG o PNG), extensión que
 * coincida con el tipo (si el nombre trae extensión) y tamaño (1 byte a 5 MB).
 * Mismos mensajes que registrar_soporte_prestamo.
 * @param {{ name?: string | null, mimeType?: string | null, size?: number | null }} f
 */
export function validateLoanDocumentFile(f) {
  const mime = String(f?.mimeType ?? '').trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(LOAN_DOCUMENT_MIME_EXT, mime)) return 'El soporte debe ser un archivo PDF, JPG o PNG.';
  const name = String(f?.name ?? '').trim();
  if (/\.[A-Za-z0-9]+$/.test(name) && loanDocumentMimeOf(name) !== mime) {
    return 'El tipo del archivo no coincide con su extensión (.pdf, .jpg o .png). Súbelo de nuevo desde la app.';
  }
  const size = f?.size;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    return 'El archivo del soporte está vacío o incompleto. Súbelo de nuevo desde la app.';
  }
  if (size > LOAN_DOCUMENT_MAX_BYTES) return 'El soporte puede pesar máximo 5 MB.';
  return '';
}

// =============================================================
// Solicitud de la tarjeta de crédito (V2.24.0 · 44_tarjeta_tipos.sql).
// Mismas reglas y MISMOS mensajes que solicitar_tarjeta y _card_check_place
// del servidor. La residencia usa las reglas del registro (validateAddress,
// validateCity, validateRegion, validatePostalCode); la dirección de ENTREGA,
// las mismas reglas con los mensajes "de entrega". La validación que manda es
// la del servidor.
// =============================================================

/** Tipos de tarjeta (mismo orden y códigos que condiciones_tarjeta().tiers). */
export const CARD_TIERS = options([
  ['BASICA', 'Básica', 'Basic'],
  ['GOLD', 'Gold', 'Gold'],
  ['PREMIUM', 'Premium', 'Premium'],
]);

/** Tipos de vivienda (mismos códigos que card_applications.housing_type). */
export const HOUSING_TYPES = options([
  ['PROPIA', 'Propia', 'Owned'],
  ['ARRIENDO', 'Arriendo', 'Rented'],
  ['FAMILIAR', 'Familiar', 'Family home'],
  ['OTRA', 'Otra', 'Other'],
]);

/** Meses máximos en la residencia (igual que el servidor). */
export const RESIDENCE_MONTHS_MAX = 1200;

/**
 * Tipo de tarjeta: uno de CARD_TIERS (acepta minúsculas y la tilde de "Básica", como
 * _card_norm_tier). V2.26.0 (46): Normal pasó a llamarse Gold; 'NORMAL' se acepta como
 * alias de entrada (el servidor lo guarda como GOLD).
 */
export function validateCardTier(value) {
  const v = normCode(value).replace(/Á/g, 'A');
  return codesOf(CARD_TIERS).includes(v) || v === 'NORMAL' ? '' : 'Elige el tipo de tarjeta: Básica, Gold o Premium.';
}

/** Tipo de vivienda: uno de HOUSING_TYPES. */
export function validateHousingType(value) {
  return codesOf(HOUSING_TYPES).includes(normCode(value)) ? '' : 'Elige el tipo de vivienda: propia, arriendo, familiar u otra.';
}

/** Meses en la residencia: número entero de 0 a 1200 (texto de dígitos o número). */
export function validateResidenceMonths(value) {
  const v = typeof value === 'number' ? value : /^\d{1,5}$/.test(trimWs(value)) ? Number(trimWs(value)) : NaN;
  if (!Number.isInteger(v) || v < 0 || v > RESIDENCE_MONTHS_MAX) {
    return 'El tiempo en la residencia debe ser un número entero de meses, de 0 a 1200.';
  }
  return '';
}

/** ¿Entrega en la misma dirección de residencia? Debe estar elegido (true o false). */
export function validateDeliverySame(value) {
  return value === true || value === false ? '' : 'Indica si la tarjeta se entrega en tu dirección de residencia o en otra.';
}

/** Ciudad de entrega: mismas reglas que la ciudad del registro. */
export function validateDeliveryCity(value) {
  const v = cleanName(value);
  if (nameLetters(v) < 2) return 'Escribe la ciudad de entrega.';
  if (charLength(v) > 60) return 'La ciudad de entrega puede tener máximo 60 caracteres.';
  return '';
}

/** Departamento (CO) o estado (US) de entrega: de la lista REGIONS. */
export function validateDeliveryRegion(country, value) {
  if (!REGIONS[country]) return 'Elige tu país.';
  if (!REGIONS[country].includes(cleanName(value))) {
    return country === 'CO' ? 'Elige el departamento de entrega de la lista.' : 'Elige el estado de entrega de la lista.';
  }
  return '';
}

/** Dirección de entrega: mismas reglas que la dirección de residencia. */
export function validateDeliveryAddress(value) {
  const v = cleanName(value);
  if (nameLetters(v) + (v.match(/[0-9]/g) || []).length < 3) return 'Escribe la dirección de entrega.';
  if (charLength(v) < 5) return 'La dirección de entrega debe tener al menos 5 caracteres.';
  if (charLength(v) > 120) return 'La dirección de entrega puede tener máximo 120 caracteres.';
  return '';
}

/** Código postal de entrega (el formato inválido usa el mismo mensaje del registro, como el servidor). */
export function validateDeliveryPostalCode(country, value) {
  if (!trimWs(value)) return POSTAL_RX[country] ? 'Escribe el código postal de entrega.' : 'Elige tu país.';
  return validatePostalCode(country, value);
}

// =============================================================
// Transferencias por tipo (V2.25.0 · 45_transferencias_tipo.sql). Mismas reglas
// y MISMOS mensajes que transferir, _ext_norm_key y _ext_norm_holder del
// servidor (simulación: no hay conexión real con Bre-B ni con otros bancos).
// La validación que manda es la del servidor.
// =============================================================

/** Tipos de transferencia (transferir.p_type). */
export const TRANSFER_TYPES = options([
  ['llave', 'Por llave Bre-B', 'By Bre-B key'],
  ['otro_banco', 'A otro banco', 'To another bank'],
  ['interna', 'A otra cuenta de GlobitiFib', 'To another GlobitiFib account'],
]);

/** Tipos de llave Bre-B. */
export const BREB_KEY_TYPES = options([
  ['celular', 'Celular', 'Mobile phone'],
  ['correo', 'Correo', 'Email'],
  ['documento', 'Documento', 'ID document'],
  ['alfanumerica', 'Alfanumérica (@usuario)', 'Alphanumeric (@user)'],   // 47
]);

/** Tipo de documento de quien recibe en otro banco (47). */
export const DEST_DOC_TYPES = options([
  ['CC', 'Cédula de ciudadanía', 'Citizenship ID (CC)'],
  ['CE', 'Cédula de extranjería', 'Foreigner ID (CE)'],
  ['TI', 'Tarjeta de identidad', 'Identity card (TI)'],
  ['PASAPORTE', 'Pasaporte', 'Passport'],
  ['NIT', 'NIT (empresa)', 'NIT (company)'],
]);

/** Tipo de cuenta destino en otro banco (47; en billeteras no aplica). */
export const DEST_ACCOUNT_TYPES = options([
  ['ahorros', 'Ahorros', 'Savings'],
  ['corriente', 'Corriente', 'Checking'],
]);

/** Tipo de transferencia: uno de TRANSFER_TYPES. */
export function validateTransferType(value) {
  return codesOf(TRANSFER_TYPES).includes(trimWs(value).toLowerCase()) ? ''
    : 'Elige el tipo de transferencia: por llave, a otro banco o a otra cuenta de GlobitiFib.';
}

/** Llave Bre-B normalizada como el servidor ('' si no es válida). */
export function normBrebKey(type, value) {
  const v = trimWs(value);
  if (type === 'celular') return normPhone('CO', v);
  if (type === 'correo') return v.toLowerCase();
  if (type === 'documento') return v.replace(/[ .-]/g, '').toUpperCase();
  if (type === 'alfanumerica') return v.toLowerCase();
  return '';
}

/**
 * Tipo de llave Bre-B según lo escrito (47; la app no pregunta el tipo):
 * "@…" alfanumérica; con "@" en medio, correo; celular de Colombia; si no, documento.
 * '' si está vacío.
 */
export function detectBrebKeyType(value) {
  const v = trimWs(value);
  if (!v) return '';
  if (v.startsWith('@')) return 'alfanumerica';
  if (v.includes('@')) return 'correo';
  if (normPhone('CO', v)) return 'celular';
  return 'documento';
}

/** Llave Bre-B: tipo, que no esté vacía y su formato. */
export function validateBrebKey(type, value) {
  if (!codesOf(BREB_KEY_TYPES).includes(type)) return 'Elige el tipo de llave: celular, correo, documento o alfanumérica.';
  if (!trimWs(value)) return 'Escribe la llave.';
  const v = normBrebKey(type, value);
  if (type === 'celular' && !v) return 'La llave celular debe ser un celular de Colombia: 10 dígitos que empiezan por 3.';
  if (type === 'correo' && (v.length > 254 || !EMAIL_RX.test(v))) return 'La llave correo no es un correo válido.';
  if (type === 'documento' && !/^[0-9A-Z]{5,15}$/.test(v)) return 'La llave documento debe tener de 5 a 15 letras o números.';
  if (type === 'alfanumerica' && !/^@[a-z0-9._]{3,20}$/.test(v)) {
    return 'La llave alfanumérica empieza por @ y tiene de 3 a 20 letras, números, punto o guion bajo.';
  }
  return '';
}

/** Documento de quien recibe normalizado como el servidor (47; en el NIT el guion se conserva). */
export function normDestDoc(type, value) {
  const t = trimWs(type).toUpperCase();
  return String(value ?? '').replace(t === 'NIT' ? /[\s.]/g : /[\s.-]/g, '').toUpperCase();
}

/** Documento de quien recibe en otro banco: tipo y número (mismos mensajes del servidor, 47). */
export function validateDestDoc(type, value) {
  const t = trimWs(type).toUpperCase();
  if (!codesOf(DEST_DOC_TYPES).includes(t)) return 'Elige el tipo de documento de quien recibe.';
  const v = normDestDoc(t, value);
  if (!v) return 'Escribe el documento de quien recibe.';
  if (t === 'CC' && !/^[0-9]{5,10}$/.test(v)) return 'La cédula de ciudadanía de quien recibe debe tener de 5 a 10 dígitos.';
  if (t === 'TI' && !/^[0-9]{10,11}$/.test(v)) return 'La tarjeta de identidad de quien recibe debe tener 10 u 11 dígitos.';
  if (t === 'CE' && !/^[0-9A-Z]{5,12}$/.test(v)) return 'La cédula de extranjería de quien recibe debe tener de 5 a 12 letras o números.';
  if (t === 'PASAPORTE' && !/^[0-9A-Z]{5,15}$/.test(v)) return 'El pasaporte de quien recibe debe tener de 5 a 15 letras o números.';
  if (t === 'NIT' && !/^[0-9]{6,15}$/.test(v)) return 'El NIT de quien recibe debe tener de 6 a 15 dígitos, sin el dígito de verificación.';
  return '';
}

/**
 * Moneda en que recibe un banco según su país (48): 'CO' → ['COP'], 'US' → ['USD'],
 * 'INTL' (presente en los dos países) → ['COP', 'USD'].
 */
export function bankCurrencies(country) {
  return country === 'US' ? ['USD'] : country === 'INTL' ? ['COP', 'USD'] : ['COP'];
}

/** Moneda que recibe el destino (48): debe ser una de las del banco (mismos mensajes del servidor). */
export function validateDestCurrency(currency, bankName, country) {
  const c = trimWs(currency).toUpperCase();
  if (c !== 'COP' && c !== 'USD') return 'Elige la moneda en que recibe: COP o USD.';
  const ok = bankCurrencies(country);
  return ok.includes(c) ? '' : `${bankName} recibe solo en ${ok[0]}.`;
}

/** Routing number ABA normalizado (48): 9 dígitos con dígito de control 3-7-1; '' si no es válido. */
export function normRoutingNumber(value) {
  const v = String(value ?? '').replace(/[\s.-]/g, '');
  // 66: sin dígito de control (en la simulación se aceptan 9 dígitos)
  return /^[0-9]{9}$/.test(v) && v !== '000000000' ? v : '';
}

/** Routing number de un banco de EE. UU. (48; 66: OPCIONAL, si se escribe son 9 dígitos). */
export function validateRoutingNumber(value) {
  if (!trimWs(value)) return '';
  return normRoutingNumber(value) ? '' : 'El número de ruta (routing number) no es válido: son 9 dígitos.';
}

/** Número de cuenta en EE. UU. (48): de 4 a 17 dígitos. */
export function validateUsAccount(value) {
  const v = normDestAccount(value, false);
  if (!v) return 'Escribe el número de cuenta destino.';
  return /^[0-9]{4,17}$/.test(v) ? '' : 'En Estados Unidos el número de cuenta debe tener de 4 a 17 dígitos.';
}

/** Tipo de cuenta destino (47): ahorros o corriente; en billeteras (isWallet) no aplica. */
export function validateDestAccountType(value, isWallet) {
  if (isWallet) return '';
  return codesOf(DEST_ACCOUNT_TYPES).includes(trimWs(value).toLowerCase()) ? '' : 'Elige el tipo de cuenta: ahorros o corriente.';
}

/**
 * Banco destino: el código debe estar en la lista de bancos_destino() (codes).
 * "GlobitiFib" no es otro banco.
 */
export function validateDestBank(value, codes) {
  const v = trimWs(value);
  if (v.replace(/[ _-]/g, '').toLowerCase().match(/^(globitifib|globalbank)$/)) {
    return 'Para enviar a otra cuenta de GlobitiFib, elige "A otra cuenta de GlobitiFib".';
  }
  return v && Array.isArray(codes) && codes.includes(v.toUpperCase()) ? '' : 'Elige el banco de la lista.';
}

/** Número de cuenta destino normalizado (sin espacios, puntos ni guiones; billetera: el celular de 10 dígitos). */
export function normDestAccount(value, isWallet) {
  let v = String(value ?? '').replace(/[ .-]/g, '');
  if (isWallet && /^\+?573[0-9]{9}$/.test(v)) v = v.slice(-10);
  return v;
}

/** Número de cuenta destino: banco 6 a 20 dígitos; billetera (walletName) el celular de 10 dígitos que empieza por 3. */
export function validateDestAccount(value, walletName) {
  const v = normDestAccount(value, !!walletName);
  if (!v) return 'Escribe el número de cuenta destino.';
  if (walletName) {
    return /^3[0-9]{9}$/.test(v) ? '' : `En ${walletName} el número de cuenta es el celular: 10 dígitos que empiezan por 3.`;
  }
  return /^[0-9]{6,20}$/.test(v) ? '' : 'El número de cuenta destino debe tener de 6 a 20 dígitos.';
}

/** Titular del destino: obligatorio a otro banco (opcional por llave); limpio, máximo 80 y 3 letras reales. */
export function validateDestHolder(value, required) {
  const v = cleanName(value);
  if (!v) return required ? 'Escribe el nombre del titular de la cuenta destino.' : '';
  if (charLength(v) > 80) return 'El nombre del titular puede tener máximo 80 caracteres.';
  if (nameLetters(v) < 3) return 'El nombre del titular debe tener al menos 3 letras.';
  return '';
}
