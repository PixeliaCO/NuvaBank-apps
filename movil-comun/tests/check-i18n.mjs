// =============================================================
// GlobitiFib · movil-comun/tests/check-i18n.mjs
// Prueba de traducciones de las apps (Node, sin dependencias):
//   node movil-comun/tests/check-i18n.mjs     (o "npm run test:i18n" en movil/)
//
// Verifica que:
//  1. locales/es.json y locales/en.json tienen exactamente las mismas claves
//     (y ningún texto vacío).
//  2. TODOS los mensajes de error en español de shared/validation.js y de
//     supabase/schema.sql + supabase/migraciones/ (esquemaCompleto: handle_new_user, disparadores de registro y
//     funciones RPC de clientes) tienen traducción en lib/errors/table.json,
//     y la clave existe en los dos idiomas.
//  3. Toda clave usada en el código (t('...')) existe en los dos idiomas.
//  4. Ningún texto usa las palabras prohibidas por CLAUDE.md (Terminología y
//     Avisos de simulación).
// Sale con código 1 si algo falla.
// =============================================================

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { esquemaCompleto } from '../../supabase/esquema.mjs';
import { resolveMessage } from '../lib/errors/resolve.js';

const here = dirname(fileURLToPath(import.meta.url));
const comun = join(here, '..');
const root = join(comun, '..');

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const es = readJson(join(comun, 'locales/es.json'));
const en = readJson(join(comun, 'locales/en.json'));
const table = readJson(join(comun, 'lib/errors/table.json'));

const failures = [];
// Palabras prohibidas (se arman por partes para no escribirlas en el código)
const BANNED = new RegExp(['estudi' + 'ante', 'educa' + 'tiv'].join('|'), 'i');
const fail = (msg) => failures.push(msg);

// ---------- 1. Mismas claves en es y en ----------
function flatten(obj, prefix = '', out = new Map()) {
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out));
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else {
    out.set(prefix, obj);
  }
  return out;
}
const esKeys = flatten(es);
const enKeys = flatten(en);
for (const k of esKeys.keys()) if (!enKeys.has(k)) fail(`Falta en en.json: ${k}`);
for (const k of enKeys.keys()) if (!esKeys.has(k)) fail(`Falta en es.json: ${k}`);
for (const [name, map] of [['es', esKeys], ['en', enKeys]]) {
  for (const [k, v] of map) {
    if (typeof v !== 'string' || v.trim() === '') fail(`Texto vacío o no es texto en ${name}.json: ${k}`);
    if (BANNED.test(String(v))) fail(`Palabra prohibida en ${name}.json: ${k}`);
  }
}

/** ¿Existe la clave (hoja de texto) en los dos idiomas? */
const hasKey = (key) => esKeys.has(key) && enKeys.has(key);

// ---------- 2. Mensajes de validation.js y del servidor ----------
// Las variables de los mensajes (${kind} en JS, % en SQL) se reemplazan por un
// valor de ejemplo; los patrones de table.json deben reconocerlos igual.
const SAMPLE = 'X1';

// 2a. shared/validation.js: textos entre comillas simples y plantillas `...`
//     que parecen mensajes (empiezan en mayúscula, tienen espacios y terminan en punto).
const validationSrc = readFileSync(join(root, 'shared/validation.js'), 'utf8')
  .split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
const jsMessages = new Set();
for (const m of validationSrc.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) jsMessages.add(m[1]);
for (const m of validationSrc.matchAll(/`([^`]*)`/g)) jsMessages.add(m[1].replace(/\$\{[^}]*\}/g, SAMPLE));
const looksLikeMessage = (s) => /^[A-ZÁÉÍÓÚÑ¿]/.test(s) && s.split(' ').length >= 3 && /[.]$/.test(s)
  // Descripciones de PROFILE_TYPES (se traducen por código en profileTypes.*)
  && !s.startsWith('Recibes ');
const validationMessages = [...jsMessages].filter(looksLikeMessage);

// 2b. supabase/schema.sql + supabase/migraciones/ (esquemaCompleto, igual que
//     las pruebas con PGlite; antes solo se leía schema.sql y no se veían las
//     migraciones 37 en adelante): raise exception de todas las funciones que
//     puede disparar un cliente (se excluyen las del administrador).
//     Una función redefinida en una migración aparece dos veces (cuerpo viejo y
//     nuevo): se revisan las dos, así que los mensajes viejos siguen traducidos.
//     Los bloques "do $$" (pasos de una migración que solo corren en el SQL
//     Editor) cortan la función anterior y se marcan como '(do)'.
// La migración 68 cambia en la base el nombre del banco a "GlobitiFib" en todas las
// funciones (los archivos viejos conservan "Global Bank" / "NuvaBank"): se revisa el
// texto tal como queda en Supabase después de la 68.
const schema = esquemaCompleto().replace(/Global Bank|NuvaBank/g, 'GlobitiFib');
const fnRx = /create (?:or replace )?function public\.(\w+)\s*\(|^do \$\w*\$/gm;
const fns = [...schema.matchAll(fnRx)].map((m) => ({ name: m[1] ?? '(do)', at: m.index }));
// Formato de raise en PostgreSQL: "%%" es un "%" literal y cada "%" suelto es
// una variable (se reemplaza por SAMPLE).
const sqlText = (s) => s.replace(/''/g, "'").replace(/%%|%/g, (m) => (m === '%%' ? '%' : SAMPLE));
const serverMessages = [];
// Paso 8.5: funciones SOLO del panel que no empiezan por admin_ (créditos, 26).
// Decisión: se EXCLUYEN (no se traducen) porque la app nunca las llama:
//  - aprobar_prestamo, aprobar_prestamo_usd (V2.11.0 · 31) y rechazar_prestamo: las ejecuta el administrador (_require_admin);
//  - _block_loan_reversal: disparador de admin_reverse (solo el panel reversa).
// V2.17.0 (37): invitar_admin (se corre en el SQL Editor) y _check_max_admins
// (disparador que solo salta al crear o promover un administrador).
// Si alguna empezara a usarse desde la app, quitarla de aquí y traducir sus mensajes.
// V2.21.0 – V2.23.0 (41, 42, 43): disparadores que solo saltan en el SQL Editor o
// ante un error de programación (la app nunca escribe en esas tablas):
// _loan_contract_guard, _loan_installment_guard, _co_usury_no_overlap (calendario
// de usura del panel), _card_no_delete, _block_card_reversal (reverso general del
// panel) y _card_settings_validate (Configuración del panel).
const ADMIN_ONLY_FNS = ['aprobar_prestamo', 'aprobar_prestamo_usd', 'rechazar_prestamo', '_block_loan_reversal',
  'invitar_admin', '_check_max_admins',
  '_loan_contract_guard', '_loan_installment_guard', '_co_usury_no_overlap', '_card_no_delete', '_block_card_reversal',
  '_card_settings_validate', '_card_admin_fee',
  // 53: administrador principal + subadministrador (solo panel y SQL Editor)
  '_require_principal', '_check_subadmin_candidate', '_guard_principal', 'fijar_admin_principal',
  // 55: historial de bloqueos inmutable (solo SQL Editor)
  '_account_blocks_guard', '_account_blocks_no_truncate',
  // 56: bandeja de correos inmutable (solo SQL Editor y worker)
  '_email_outbox_guard', '_email_outbox_no_truncate', '_email_enqueue', 'email_outbox_marcar', 'email_outbox_tomar',
  // 58: registro del PANEL (la app no lo usa)
  '_handle_panel_signup',
  // 62: enlace del botón de los correos (solo panel o SQL Editor)
  'set_correo_enlace_app',
  // 65: regla de roles en profiles (solo la ve un administrador o una función con error)
  '_guard_roles',
  // 70: envío de correos desde Supabase (solo SQL Editor y pg_cron)
  'configurar_envio_correos', '_enviar_correos_disparar'];
// Mensajes SOLO del panel o del SQL Editor aunque aparezcan en el texto de una
// función de cliente o en un bloque "do $$" de una migración (que corre una vez
// en el SQL Editor y nunca lo ve un cliente). Se excluyen por texto exacto:
//  - 40: la regla nueva de admin_update_settings (solo panel);
//  - 40: los avisos de los pasos de la migración (SQL Editor).
const ADMIN_ONLY_MESSAGES = [
  'La tasa de mora no puede ser menor que la tasa de interés corriente.',
  'Falta la migración 39 (39_un_codigo_retiro.sql): córrela antes de la 40.',
  'Falta la migración 51 (51_verificacion_identidad.sql): córrela antes de la 52.',
  'Falta la migración 52 (52_bloqueo_novedades_pqr.sql): córrela antes de la 53.',
  'Falta la migración 53 (53_subadministrador.sql): córrela antes de la 54.',
  'Falta la migración 54 (54_login_barrio_postal.sql): córrela antes de la 55.',
  'Falta la migración 55 (55_seguridad_bloqueos.sql): córrela antes de la 56.',
  'Falta la migración 56 (56_correos_outbox.sql): córrela antes de la 57.',
  'Falta la migración 57 (57_registro_disponible_limites.sql): córrela antes de la 58.',
  // 59 a 61: avisos del SQL Editor y diagnóstico de correos (solo panel / SQL Editor)
  'Falta la migración 59 (59_correos_eventos.sql): córrela antes de la 60.',
  'Falta la migración 60 (60_correos_diseno.sql): córrela antes de la 61.',
  'Solo el administrador puede ver el diagnóstico de correos.',
  'La tasa de mora guardada es menor que la tasa corriente: corrígelas con admin_update_settings antes de correr la 40.',
];
// V2.23.0 (43): los SOPORTES DE INGRESOS ya no se piden. La app quitó su flujo y
// sus traducciones; estos mensajes siguen escritos en shared/validation.js (el
// panel los usa para el historial) y en el cuerpo viejo de registrar_soporte_prestamo
// (hoy sin execute para authenticated). Solo se traduce el mensaje nuevo
// "Los soportes de ingresos ya no se piden para los créditos." (se exige abajo).
const RETIRED_MESSAGES = [
  'Elige el tipo de soporte.',
  'El archivo del soporte no es válido. Súbelo de nuevo desde la app.',
  'Este archivo ya está registrado como otro soporte.',
  'Solo puedes agregar soportes mientras el crédito está en estudio.',
  'Ya tienes 5 soportes en revisión o aceptados para este crédito.',
  'Los soportes no están disponibles en este momento. Intenta más tarde.',
  'No encontramos el archivo del soporte. Súbelo de nuevo desde la app.',
  'El soporte debe ser un archivo PDF, JPG o PNG.',
  'El tipo del archivo no coincide con su extensión (.pdf, .jpg o .png). Súbelo de nuevo desde la app.',
  'El archivo del soporte está vacío o incompleto. Súbelo de nuevo desde la app.',
  'El soporte puede pesar máximo 5 MB.',
];
let skippedDo = 0;
fns.forEach((fn, i) => {
  if (/^admin_|^_setting_/.test(fn.name) || ADMIN_ONLY_FNS.includes(fn.name)) return;
  const body = schema.slice(fn.at, fns[i + 1]?.at ?? schema.length);
  for (const m of body.matchAll(/raise exception '((?:[^']|'')*)'/g)) {
    const msg = sqlText(m[1]);
    // raise exception '%', v_err: el texto real lo arma otra función (p. ej.
    // _username_error), cuyos mensajes se revisan abajo; aquí no hay nada que traducir
    if (msg === SAMPLE) continue;
    if (ADMIN_ONLY_MESSAGES.includes(msg) || RETIRED_MESSAGES.includes(msg)) continue;
    // Bloques "do $$" de las migraciones: pasos del SQL Editor (no los ve un cliente)
    if (fn.name === '(do)') { skippedDo++; continue; }
    serverMessages.push({ fn: fn.name, msg });
  }
  // V2.24.0 (44): raise exception '%', <expresión>: el texto está en los literales
  // de la expresión (p. ej. _card_check_place: case when p_delivery then 'Escribe
  // la ciudad de entrega.' else 'Escribe tu ciudad.' end). Antes se saltaban en
  // silencio; ahora se revisa cada literal que parece un mensaje.
  for (const m of body.matchAll(/raise exception '%',\s*([\s\S]*?);/g)) {
    if (fn.name === '(do)') continue;
    for (const lit of m[1].matchAll(/'((?:[^']|'')*)'/g)) {
      const msg = sqlText(lit[1]);
      if (!/^[A-ZÁÉÍÓÚÑ¿]/.test(msg) || msg.split(' ').length < 3 || !/[.]$/.test(msg)) continue;
      if (ADMIN_ONLY_MESSAGES.includes(msg) || RETIRED_MESSAGES.includes(msg)) continue;
      serverMessages.push({ fn: fn.name, msg, viaPercent: true });
    }
  }
  // Funciones que DEVUELVEN el mensaje de error (_xxx_error: "when ... then 'Mensaje.'")
  if (/^_\w+_error$/.test(fn.name)) {
    for (const m of body.matchAll(/\bthen '((?:[^']|'')*)'/g)) serverMessages.push({ fn: fn.name, msg: sqlText(m[1]) });
  }
});
if (!serverMessages.some((s) => s.fn === '_username_error')) fail('No se encontraron mensajes de _username_error en schema.sql');
if (!serverMessages.some((s) => s.fn === 'handle_new_user')) fail('No se encontraron mensajes de handle_new_user en schema.sql');
// Paso 7: las RPC de dinero de los clientes y sus auxiliares deben estar en la revisión
// (si una cambia de nombre o deja de encontrarse, la prueba falla en vez de pasar en silencio)
const MONEY_FNS = ['lookup_account', 'transfer', 'deposit', 'withdraw', 'get_receipt',
  '_valid_amount', '_find_duplicate', '_post', '_require_user', '_require_bank_open', '_apply_entry'];
for (const fn of MONEY_FNS) {
  if (!serverMessages.some((s) => s.fn === fn)) fail(`No se encontraron mensajes de ${fn} en schema.sql`);
}

// Paso 8.5: créditos (26) y reclamos (27) de los clientes también deben estar en la revisión
const LOAN_FNS = ['simular_prestamo', 'solicitar_prestamo', 'cancelar_solicitud_prestamo', 'aceptar_oferta_prestamo',
  'rechazar_oferta_prestamo', 'pagar_cuota', 'pagar_prestamo_total', 'simular_abono_capital', 'abonar_capital',
  'detalle_prestamo', 'paz_y_salvo_prestamo', '_loan_check_income', '_loan_prepay_plan', '_loan_lock_for_payment'];
const CLAIM_FNS = ['crear_reclamo', 'cancelar_reclamo', 'detalle_reclamo'];
// V2.21.0 – V2.23.0 (41, 42, 43): RPC nuevas de clientes (créditos y tarjeta de crédito)
const NEW_FNS = ['cotizar_prestamo', 'responder_reestructuracion', 'responder_aclaracion', 'pagar_parcial_prestamo',
  'solicitar_tarjeta', 'aceptar_oferta_tarjeta', 'cancelar_solicitud_tarjeta', 'compra_tarjeta', 'avance_tarjeta',
  'pagar_tarjeta', 'cancelar_tarjeta', 'detalle_tarjeta', 'movimientos_tarjeta',
  // V2.24.0 (44): cotización del avance y validación de la residencia / entrega
  'cotizar_avance_tarjeta', '_card_check_place',
  // V2.25.0 (45): transferencias por tipo (llave Bre-B, otro banco e interna)
  'transferir', '_ext_norm_key', '_ext_norm_holder', '_find_duplicate_externa'];
for (const fn of [...LOAN_FNS, ...CLAIM_FNS, ...NEW_FNS]) {
  if (!serverMessages.some((s) => s.fn === fn)) fail(`No se encontraron mensajes de ${fn} en schema.sql`);
}
// Las migraciones nuevas deben estar en la revisión (si esquemaCompleto dejara de
// leerlas, estas faltarían): 38 (celular único), 39 (códigos de retiro) y 40 (tasas)
const MIGRATION_MESSAGES = [
  ['_check_phone_unique', 'Ese número de celular ya está en uso.'],
  ['create_withdrawal_code', `Ya tienes ${SAMPLE} códigos de retiro vigentes. Úsalos o cancélalos antes de generar otro.`],
  ['simular_prestamo', `La tasa de interés la fija el banco: hoy es ${SAMPLE} mensual (${SAMPLE} E.A.). Simula sin indicar una tasa.`],
  ['simular_prestamo', `La tasa de interés la fija el banco: hoy es ${SAMPLE} APR. Simula sin indicar una tasa.`],
  ['solicitar_prestamo', `La tasa de interés cambió: ahora es ${SAMPLE} mensual (${SAMPLE} E.A.). Revisa la simulación y vuelve a enviar la solicitud.`],
  ['solicitar_prestamo', `La tasa de interés cambió: ahora es ${SAMPLE} APR. Revisa la simulación y vuelve a enviar la solicitud.`],
  // 41, 42 y 43
  ['solicitar_prestamo', 'La cotización venció. Simula de nuevo para ver las condiciones de hoy.'],
  ['pagar_tarjeta', `El valor a pagar cambió: hoy el pago mínimo es ${SAMPLE}. Revisa la tarjeta y vuelve a intentarlo.`],
  ['pagar_parcial_prestamo', `El pago parcial no puede superar lo que debes hoy (${SAMPLE}). Para pagar más usa "Pagar todo" o el abono a capital.`],
  ['registrar_soporte_prestamo', 'Los soportes de ingresos ya no se piden para los créditos.'],
  // 44: tarjeta por tipos (incluidos los de entrega que salen con raise '%')
  ['solicitar_tarjeta', 'Actualiza la app para solicitar la tarjeta: faltan el tipo de tarjeta, tus datos de contacto y tu dirección.'],
  ['aceptar_oferta_tarjeta', `Las condiciones de la oferta cambiaron: ahora la tarjeta es ${SAMPLE}, el cupo es ${SAMPLE}, la tasa es ${SAMPLE} mensual (${SAMPLE}) y el costo de la tarjeta es ${SAMPLE}. Revisa la oferta y vuelve a aceptarla.`],
  ['avance_tarjeta', `El cobro del avance cambió: hoy es ${SAMPLE}. Revisa el avance y vuelve a intentarlo.`],
  ['cotizar_avance_tarjeta', 'Elige el canal del retiro: cajero GlobitiFib u otra red.'],
  ['_card_check_place', 'Escribe la ciudad de entrega.'],
  ['_card_check_place', 'La ciudad de entrega puede tener máximo 60 caracteres.'],
  ['_card_check_place', 'Elige el departamento de entrega de la lista.'],
  ['_card_check_place', 'Elige el estado de entrega de la lista.'],
  ['_card_check_place', 'Escribe la dirección de entrega.'],
  ['_card_check_place', 'La dirección de entrega debe tener al menos 5 caracteres.'],
  ['_card_check_place', 'La dirección de entrega puede tener máximo 120 caracteres.'],
  ['_card_check_place', 'Escribe el código postal de entrega.'],
  // 45: transferencias por tipo
  ['transferir', 'Elige el tipo de transferencia: por llave, a otro banco o a otra cuenta de GlobitiFib.'],
  ['transferir', `En ${SAMPLE} el número de cuenta es el celular: 10 dígitos que empiezan por 3.`],
  ['transferir', 'Las transferencias por llave Bre-B están deshabilitadas por el administrador.'],
  ['_ext_norm_key', 'La llave documento debe tener de 5 a 15 letras o números.'],
  ['_ext_norm_holder', 'El nombre del titular debe tener al menos 3 letras.'],
];
for (const [fn, msg] of MIGRATION_MESSAGES) {
  if (!serverMessages.some((s) => s.fn === fn && s.msg === msg)) fail(`No se encontró en las migraciones (${fn}): "${msg}"`);
}

// La única traducción que queda de los soportes (43): el mensaje que responde el servidor
if (!resolveMessage(table, 'Los soportes de ingresos ya no se piden para los créditos.')) fail('Falta la traducción de "Los soportes de ingresos ya no se piden para los créditos."');
const checkMessage = (origin, msg) => {
  const found = resolveMessage(table, msg);
  if (!found) fail(`Sin traducción (${origin}): "${msg}"`);
  else if (!hasKey(found.key)) fail(`La clave ${found.key} (${origin}) no existe en es.json/en.json`);
};
validationMessages.filter((m) => !RETIRED_MESSAGES.includes(m)).forEach((msg) => checkMessage('validation.js', msg));
serverMessages.forEach(({ fn, msg }) => checkMessage(`schema.sql · ${fn}`, msg));

// Toda clave de table.json debe existir
for (const key of Object.values(table.exact)) if (!hasKey(key)) fail(`table.json (exact) usa una clave inexistente: ${key}`);
for (const p of table.patterns) {
  if (!hasKey(p.key)) fail(`table.json (patrón) usa una clave inexistente: ${p.key}`);
  try { new RegExp(p.regex); } catch { fail(`Expresión regular inválida en table.json: ${p.regex}`); }
}

// ---------- 3. Claves usadas en el código ----------
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    // .js: funciones puras que devuelven claves (p. ej. lib/accounts/core.js); se excluyen las pruebas
    else if (/\.(ts|tsx)$/.test(name) || (/\.js$/.test(name) && !dir.endsWith('tests'))) out.push(p);
  }
  return out;
}
const codeFiles = walk(comun);
let usedKeys = 0;
for (const file of codeFiles) {
  const src = readFileSync(file, 'utf8');
  // t('clave') con texto fijo
  for (const m of src.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) {
    usedKeys++;
    if (!hasKey(m[1])) fail(`Clave inexistente ${m[1]} en ${relative(root, file)}`);
  }
  // Claves "@grupo.clave" que guardan los formularios
  for (const m of src.matchAll(/'@([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)'/g)) {
    if (!hasKey(m[1])) fail(`Clave inexistente @${m[1]} en ${relative(root, file)}`);
  }
  // Claves que lanzan las AppError, avisos de sesión y listas de claves (errors, session, home, a11y,
  // entry, desde el Paso 6, accounts, profile y tabs, desde el Paso 7, money y receipt, y desde el Paso 8, history)
  for (const m of src.matchAll(/'((?:errors|session|home|a11y|entry|accounts|profile|tabs|money|receipt|history|loans|claims|scan|cards)\.[a-zA-Z0-9_]+)'/g)) {
    if (!hasKey(m[1])) fail(`Clave inexistente ${m[1]} en ${relative(root, file)}`);
  }
  if (BANNED.test(src)) fail(`Palabra prohibida en ${relative(root, file)}`);
}
// Claves armadas con variables (docTypes.*, relationships.*, profileTypes.*, register.steps.* /
// subtitles.* / helps.* de cada paso del registro V2.4.0, ver screens/register/form.ts)
const REGISTER_STEPS = ['basic', 'personal', 'contact', 'work', 'guardian', 'company', 'companyContact', 'relation', 'access', 'terms', 'basicBiz', 'workBiz', 'accessBiz'];
const dynamic = [
  ...['CC', 'TI', 'CE', 'PASAPORTE', 'ID_INSTITUCIONAL', 'OTRO'].map((v) => `docTypes.${v}`),
  ...['MADRE', 'PADRE', 'ACUDIENTE'].map((v) => `relationships.${v}`),
  ...['personal', 'business', 'both'].flatMap((v) => [`profileTypes.${v}.label`, `profileTypes.${v}.accounts`]),
  ...REGISTER_STEPS.flatMap((v) => [`register.steps.${v}`, `register.subtitles.${v}`, `register.helps.${v}`]),
  'lang.es', 'lang.en', 'countries.CO', 'countries.US',
];
// Paso 8.5: los destinos del crédito y los tipos de reclamo se muestran con las
// etiquetas es/en de shared/validation.js (LOAN_PURPOSES, CLAIM_CATEGORIES)
for (const k of dynamic) if (!hasKey(k)) fail(`Clave dinámica inexistente: ${k}`);

// ---------- 5. Nombres de las cuentas del sistema (V2.24.0 · 44) ----------
// El comprobante muestra el nombre de la cuenta del sistema (sin número) que
// guarda el servidor en español; cada uno debe estar en SYSTEM_NAMES de
// lib/accounts/labels.ts con una clave que exista en es y en. Se leen todos los
// insert de cuentas del sistema de schema.sql + migraciones/ (p. ej. la 44 agrega
// "Ingresos por comisiones de tarjetas" COP y USD).
const labelsSrc = readFileSync(join(comun, 'lib/accounts/labels.ts'), 'utf8');
const systemNames = new Set();
for (const m of schema.matchAll(/\('(0{4}\d{6})',\s*'sistema',\s*'sistema',\s*'((?:[^']|'')*)',\s*true/g)) systemNames.add(m[2].replace(/''/g, "'"));
if (!systemNames.has('Ingresos por comisiones de tarjetas') || !systemNames.has('Ingresos por comisiones de tarjetas USD')) {
  fail('No se encontraron las cuentas del sistema de la 44 ("Ingresos por comisiones de tarjetas" COP y USD)');
}
for (const name of systemNames) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`'${esc}':\\s*'([a-zA-Z0-9_.]+)'`).exec(labelsSrc);
  if (!m) fail(`Cuenta del sistema sin traducción en SYSTEM_NAMES (lib/accounts/labels.ts): "${name}"`);
  else if (!hasKey(m[1])) fail(`SYSTEM_NAMES usa una clave inexistente para "${name}": ${m[1]}`);
}
const percentMessages = serverMessages.filter((s) => s.viaPercent).length;

// ---------- Resultado ----------
console.log(`Claves en es.json: ${esKeys.size} · en en.json: ${enKeys.size}`);
console.log(`Mensajes revisados: ${validationMessages.length} de validation.js, ${serverMessages.length} de schema.sql + migraciones/`
  + ` (${serverMessages.filter((s) => MONEY_FNS.includes(s.fn)).length} de las RPC de dinero,`
  + ` ${serverMessages.filter((s) => LOAN_FNS.includes(s.fn)).length} de créditos,`
  + ` ${serverMessages.filter((s) => CLAIM_FNS.includes(s.fn)).length} de reclamos; excluidas solo del panel: ${ADMIN_ONLY_FNS.join(', ')}; ${ADMIN_ONLY_MESSAGES.length} mensajes solo del panel o del SQL Editor y ${skippedDo} de bloques "do"; con las migraciones ${MIGRATION_MESSAGES.length} de las 38 a 45 verificadas)`);
console.log(`Claves usadas en el código: ${usedKeys} (${codeFiles.length} archivos)`);
console.log(`Mensajes que salen con raise '%' (literales de la expresión): ${percentMessages} · cuentas del sistema con nombre traducido: ${systemNames.size}`);
if (failures.length) {
  console.error(`\nFALLÓ (${failures.length}):`);
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('\nOK: traducciones completas en español e inglés.');
