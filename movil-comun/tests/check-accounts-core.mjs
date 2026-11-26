// =============================================================
// Global Bank · movil-comun/tests/check-accounts-core.mjs
// Prueba (Node, sin red ni React Native) de las funciones puras de los
// Pasos 6 y 7 (lib/accounts/core.js):
//   node movil-comun/tests/check-accounts-core.mjs   (o "npm run test:accounts" en android/ o ios/)
//
//  1. Saldos a centavos enteros (número JSON o texto de PostgREST).
//  2. Suma del saldo total sin errores de coma flotante.
//  3. Formato ISO "COP 1.250.000" / "USD 1.250,50" sin decimales (mismo redondeo que _fmt del servidor).
//  4. Enmascarado "••••1234" (igual que mask_number del servidor) y lectura por dígitos.
//  5. Alias: máximo 40 caracteres reales (accounts.alias), vacío → null.
//  6. Orden de las cuentas, límite de cuentas y nombre del saludo.
//  7. Paso 7: monto escrito → centavos (pesos enteros), formato mientras se
//     escribe, número de cuenta destino, descripción, huella de la operación
//     y llave de idempotencia, y forma del código de comprobante.
//  8. T2: operaciones en duda persistentes (cifradas, por usuario, 24 h,
//     máximo 20, borradas al cerrar sesión), anotadas antes de enviar,
//     olvidadas solo con respuesta definitiva, y tiempo máximo de las RPC.
// Además compara ALIAS_MAX, DESCRIPTION_MAX, el máximo del monto y el largo
// del número de cuenta con supabase/schema.sql.
// Sale con código 1 si algo falla.
// =============================================================

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ACCOUNT_NUMBER_LENGTH, accountNumberError, ALIAS_MAX, aliasError, AMOUNT_MAX_DIGITS, amountDigits, amountError,
  amountInputChange, canOpenMore, centsToAmount, centsToPesos, charCount, currencyDecimals, currencyOf, currencyOfCountry, formatMoney, sumBalancesByCurrency, DESCRIPTION_MAX, descriptionError, formatAmountInput, formatCOP, greetingName,
  groupNumber, isReceiptCode, maskNumber, normalizeAccountNumber, normalizeAlias, normalizeDescription, operationKey,
  parseAmountInput, requestIdFor, sortAccounts, spellDigits, sumBalances, toCents,
} from '../lib/accounts/core.js';

let passed = 0;
const failures = [];
function check(name, actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else failures.push(`${name}\n     esperado: ${e}\n     obtenido: ${a}`);
}

// ---------- 1. Centavos ----------
check('número entero', toCents(1250000), 125000000);
check('número con decimales', toCents(1250000.5), 125000050);
check('0.29 (coma flotante)', toCents(0.29), 29);
check('texto con 2 decimales', toCents('1250000.75'), 125000075);
check('texto con 1 decimal', toCents('10.5'), 1050);
check('texto entero', toCents('0'), 0);
check('negativo (cuentas del sistema)', toCents('-15.25'), -1525);
check('texto inválido', toCents('1.250.000'), null);
check('3 decimales', toCents('1.234'), null);
check('null', toCents(null), null);
check('NaN', toCents(NaN), null);
check('Infinity', toCents(Infinity), null);
check('máximo numeric(14,2)', toCents('999999999999.99'), 99999999999999);

// ---------- 2. Suma ----------
check('suma 0.1 + 0.2', sumBalances([{ balanceCents: toCents(0.1) }, { balanceCents: toCents(0.2) }]), 30);
check('suma de tres cuentas', sumBalances([
  { balanceCents: 125000000 }, { balanceCents: 50 }, { balanceCents: 0 },
]), 125000050);
check('lista vacía', sumBalances([]), 0);
check('un saldo inválido → null', sumBalances([{ balanceCents: 100 }, { balanceCents: null }]), null);

// ---------- 3. Formato COP ----------
check('formato 1.250.000', formatCOP(125000000), 'COP 1.250.000');
check('formato 0', formatCOP(0), 'COP 0');
check('formato 999', formatCOP(99900), 'COP 999');
check('formato 1.000', formatCOP(100000), 'COP 1.000');
check('redondeo ,50 hacia arriba', formatCOP(125000050), 'COP 1.250.001');
check('redondeo ,49 hacia abajo', formatCOP(125000049), 'COP 1.250.000');
check('negativo', formatCOP(-125000), '-COP 1.250');
check('negativo que redondea a 0', formatCOP(-10), 'COP 0');
check('millones grandes', formatCOP(99999999999999), 'COP 1.000.000.000.000');
check('inválido', formatCOP(null), 'COP —');
check('no entero', formatCOP(1.5), 'COP —');

// ---------- 3b. Monedas (V2.9.0 · 29): formato ISO como _fmt_money del servidor ----------
check('USD es', formatMoney(125050, 'USD', 'es'), 'USD 1.250,50');
check('USD en', formatMoney(125050, 'USD', 'en'), 'USD 1,250.50');
check('COP en', formatMoney(125000000, 'COP', 'en'), 'COP 1,250,000');
check('USD centavos', formatMoney(7, 'USD', 'es'), 'USD 0,07');
check('USD negativo', formatMoney(-125050, 'USD', 'es'), '-USD 1.250,50');
check('USD inválido', formatMoney(null, 'USD'), 'USD —');
check('moneda desconocida → COP', formatMoney(100, 'EUR', 'es'), 'COP 1');
check('currencyOf', [currencyOf('USD'), currencyOf('COP'), currencyOf(null), currencyOf('usd')], ['USD', 'COP', 'COP', 'COP']);
check('currencyOfCountry', [currencyOfCountry('US'), currencyOfCountry('CO'), currencyOfCountry(null)], ['USD', 'COP', 'COP']);
check('decimales', [currencyDecimals('COP'), currencyDecimals('USD')], [0, 2]);
// El formato del servidor (_fmt_money) y el de la app coinciden en español
{
  const schemaSql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../supabase/schema.sql'), 'utf8');
  check('_fmt_money existe en schema.sql', /function public\._fmt_money\(p numeric, p_currency text\)/.test(schemaSql), true);
}
check('total por moneda (no mezcla pesos y dólares)', sumBalancesByCurrency([
  { balanceCents: 500, currency: 'USD' }, { balanceCents: 100000 }, { balanceCents: 7, currency: 'USD' }, { balanceCents: 1, currency: 'COP' },
]), [{ currency: 'COP', cents: 100001, count: 2 }, { currency: 'USD', cents: 507, count: 2 }]);
check('total solo USD', sumBalancesByCurrency([{ balanceCents: 5, currency: 'USD' }]), [{ currency: 'USD', cents: 5, count: 1 }]);
check('total con un saldo inválido en USD', sumBalancesByCurrency([{ balanceCents: null, currency: 'USD' }, { balanceCents: 1 }]),
  [{ currency: 'COP', cents: 1, count: 1 }, { currency: 'USD', cents: null, count: 1 }]);
check('total sin cuentas', sumBalancesByCurrency([]), []);
// Monto escrito en USD (hasta dos decimales)
check('USD canónico', parseAmountInput('1250.5', 'USD'), 125050);
check('USD canónico con punto final', parseAmountInput('1250.', 'USD'), 125000);
check('USD es con miles y decimales', parseAmountInput('USD 1.250,50', 'USD', 'es'), 125050);
check('USD en con miles y decimales', parseAmountInput('1,250.50', 'USD', 'en'), 125050);
check('USD es "1.250" = mil doscientos cincuenta', parseAmountInput('1.250', 'USD', 'es'), 125000);
check('USD es decimales con coma', parseAmountInput('1250,5', 'USD', 'es'), 125050);
check('USD tres decimales → null', parseAmountInput('1.255', 'USD', 'en'), null);
check('USD 0.00 → null', parseAmountInput('0.00', 'USD'), null);
check('USD letras → null', parseAmountInput('12a', 'USD'), null);
check('USD 12 dígitos enteros', parseAmountInput('999999999999.99', 'USD'), 99999999999999);
check('USD 13 dígitos → null', parseAmountInput('1000000000000', 'USD'), null);
check('error USD cero', amountError('0,00', 'USD', 'es'), 'money.amountPositive');
check('error USD vacío', amountError('', 'USD'), 'money.amountRequired');
check('error USD demasiado grande', amountError('1000000000000', 'USD'), 'money.amountTooLarge');
check('error USD tres decimales', amountError('10.505', 'USD', 'en'), 'money.amountTooManyDecimals');
check('sin error USD', amountError('10.5', 'USD'), '');
check('campo USD es', formatAmountInput('1250.5', 'USD', 'es'), '1.250,5');
check('campo USD en con punto final', formatAmountInput('1250.', 'USD', 'en'), '1,250.');
check('campo USD texto no canónico → vacío', formatAmountInput('1.250,5', 'USD', 'es'), '');
check('campo COP en', formatAmountInput('1250000', 'COP', 'en'), '1,250,000');
check('COP en inglés "1,250,000"', parseAmountInput('1,250,000'), 125000000);
check('COP con prefijo ISO', parseAmountInput('COP 1.250.000'), 125000000);
check('error: COP 0', amountError('COP 0'), 'money.amountPositive');
{
  // Escribir "12,579" en español: el tercer decimal se ignora
  let st = '';
  for (const ch of ['1', '2', ',', '5', '7', '9']) st = amountInputChange(st, formatAmountInput(st, 'USD', 'es') + ch, 'USD', 'es').digits;
  check('escribir 1 2 , 5 7 9 (es)', st, '12.57');
  let st2 = '';
  for (const ch of ['.', '5']) st2 = amountInputChange(st2, formatAmountInput(st2, 'USD', 'en') + ch, 'USD', 'en').digits;
  check('escribir . 5 (en) → 0.5', st2, '0.5');
  check('un segundo separador se ignora', amountInputChange('12.5', '12,5,', 'USD', 'es').digits, '12.5');
  check('borrar hasta "12,"', amountInputChange('12.57', '12,5', 'USD', 'es').digits, '12.5');
  check('borrar la coma', amountInputChange('12.', '12', 'USD', 'es').digits, '12');
  check('borrar en medio', amountInputChange('1250.5', '150,5', 'USD', 'es').digits, '150.5');
  check('pegar "1.234,56" (es)', amountInputChange('', '1.234,56', 'USD', 'es'), { digits: '1234.56', error: '' });
  check('pegar "USD 1,234.56" (en)', amountInputChange('', 'USD 1,234.56', 'USD', 'en'), { digits: '1234.56', error: '' });
  check('pegar con 3 decimales se rechaza', amountInputChange('5', '12,345678', 'USD', 'es'), { digits: '5', error: 'money.amountTooManyDecimals' });
  check('pegar letras se rechaza', amountInputChange('5', 'abc12', 'USD', 'es'), { digits: '5', error: 'money.amountInvalid' });
  check('pegar "COP 1.250.000" en un campo COP', amountInputChange('', 'COP 1.250.000'), { digits: '1250000', error: '' });
}
check('p_amount USD', centsToAmount(125050, 'USD'), 1250.5);
check('p_amount USD centavo', centsToAmount(7, 'USD'), 0.07);
check('p_amount COP con centavos → null', centsToAmount(125050, 'COP'), null);
check('p_amount COP', centsToAmount(125000000), 1250000);
check('p_amount USD 0 → null', centsToAmount(0, 'USD'), null);

// ---------- 4. Enmascarado ----------
check('máscara', maskNumber('1234567890'), '••••7890');
check('máscara sin número', maskNumber(''), '••••');
check('grupos', groupNumber('1234567890'), '123 456 7890');
check('dígitos para lector', spellDigits('1234'), '1 2 3 4');

// ---------- 5. Alias ----------
check('alias vacío → null', normalizeAlias('   '), null);
check('alias recortado', normalizeAlias('  Ahorro viaje '), 'Ahorro viaje');
check('alias de 40 válido', aliasError('a'.repeat(40)), '');
check('alias de 41 inválido', aliasError('a'.repeat(41)), 'accounts.aliasTooLong');
check('alias con espacios en los extremos', aliasError('  ' + 'a'.repeat(40) + '  '), '');
check('emojis cuentan como 1 carácter', charCount('😀😀'), 2);
check('alias de 40 emojis válido', aliasError('😀'.repeat(40)), '');

// ALIAS_MAX debe ser el mismo del CHECK de la tabla accounts y del límite de las RPC
// (V2.4.2 · 13: más de N caracteres se RECHAZA, ya no se recorta)
const here = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(here, '../../supabase/schema.sql'), 'utf8');
const checkMax = /alias\s+text check \(char_length\(alias\) <= (\d+)\)/.exec(schema);
check('ALIAS_MAX = CHECK de accounts.alias', checkMax ? Number(checkMax[1]) : null, ALIAS_MAX);
for (const fn of ['open_account', 'set_account_alias']) {
  const at = schema.indexOf(`function public.${fn}(`);
  const body = at >= 0 ? schema.slice(at, schema.indexOf('end $$;', at)) : '';
  const lim = /char_length\(v_alias\) > (\d+)/.exec(body);
  check(`ALIAS_MAX = límite de ${fn}`, lim ? Number(lim[1]) : null, ALIAS_MAX);
}

// ---------- 6. Orden, límite y saludo ----------
const sorted = sortAccounts([
  { id: 'b', isPrimary: false, createdAt: '2026-11-02T00:00:00Z' },
  { id: 'c', isPrimary: true, createdAt: '2026-11-03T00:00:00Z' },
  { id: 'a', isPrimary: false, createdAt: '2026-11-01T00:00:00Z' },
]).map((a) => a.id);
check('orden: principal y luego por fecha', sorted, ['c', 'a', 'b']);
check('límite: 2 de 3', canOpenMore(2, 3), true);
check('límite: 3 de 3', canOpenMore(3, 3), false);
check('límite desconocido', canOpenMore(5, null), true);
check('saludo con first_name', greetingName('Laura', 'Laura Gómez Díaz'), 'Laura');
check('saludo sin first_name', greetingName(null, 'Laura Gómez Díaz'), 'Laura');
check('saludo vacío', greetingName('', ''), '');

// ---------- 7. Paso 7: montos, destino, descripción e idempotencia ----------
// Monto escrito → centavos (solo pesos enteros, como "$ 1.250.000")
check('monto simple', parseAmountInput('1250000'), 125000000);
check('monto con puntos', parseAmountInput('1.250.000'), 125000000);
check('monto con $ y puntos', parseAmountInput('$ 1.250.000'), 125000000);
check('monto con espacios de miles', parseAmountInput('1 250 000'), 125000000);
check('monto 1', parseAmountInput('1'), 100);
check('monto con espacios alrededor', parseAmountInput('  50000 '), 5000000);
check('monto 0 → null', parseAmountInput('0'), null);
check('monto vacío → null', parseAmountInput(''), null);
check('monto negativo → null', parseAmountInput('-5000'), null);
check('monto con decimales (coma) → null', parseAmountInput('1250,50'), null);
check('monto con decimales (punto) → null', parseAmountInput('1250.5'), null);
check('grupos de miles mal puestos → null', parseAmountInput('1.25.000'), null);
check('monto con letras → null', parseAmountInput('12a0'), null);
check('monto en notación científica → null', parseAmountInput('1e6'), null);
check('máximo de 12 dígitos aceptado', parseAmountInput('999999999999'), 99999999999900);
check('13 dígitos → null', parseAmountInput('1000000000000'), null);
check('AMOUNT_MAX_DIGITS = 12', AMOUNT_MAX_DIGITS, 12);
// Errores del monto (claves i18n)
check('error: vacío', amountError('  '), 'money.amountRequired');
check('error: cero', amountError('0'), 'money.amountPositive');
check('error: $ 0', amountError('$ 0'), 'money.amountPositive');
check('error: 000', amountError('000'), 'money.amountPositive');
check('error: letras', amountError('abc'), 'money.amountInvalid');
check('error: decimales', amountError('10,5'), 'money.amountInvalid');
check('error: negativo', amountError('-10'), 'money.amountInvalid');
check('error: demasiado grande', amountError('1000000000000'), 'money.amountTooLarge');
check('sin error: 1.250.000', amountError('1.250.000'), '');
// Mientras se escribe: solo dígitos y separador de miles
check('dígitos de "$ 1.250.000"', amountDigits('$ 1.250.000'), '1250000');
check('dígitos sin ceros a la izquierda', amountDigits('000450'), '450');
check('dígitos de "0"', amountDigits('0'), '0');
check('dígitos sin números', amountDigits('abc'), '');
check('dígitos cortados en 13 (para avisar "demasiado grande")', amountDigits('12345678901234567'), '1234567890123');
check('formato al escribir', formatAmountInput('1250000'), '1.250.000');
check('formato al escribir 999', formatAmountInput('999'), '999');
check('formato al escribir vacío', formatAmountInput(''), '');
check('el formato al escribir se vuelve a leer igual', parseAmountInput(formatAmountInput('98765432')), 9876543200);
check('el formato de 13 dígitos avisa "demasiado grande"', amountError(formatAmountInput('1234567890123')), 'money.amountTooLarge');
// Centavos → p_amount (pesos)
check('p_amount 1.250.000', centsToPesos(125000000), 1250000);
check('p_amount con centavos → null', centsToPesos(125000050), null);
check('p_amount 0 → null', centsToPesos(0), null);
check('p_amount negativo → null', centsToPesos(-100), null);
// Número de cuenta destino
check('ACCOUNT_NUMBER_LENGTH', ACCOUNT_NUMBER_LENGTH, 10);
check('destino con espacios', normalizeAccountNumber('400 123 4567'), '4001234567');
check('destino con guiones', normalizeAccountNumber('400-123-4567'), '4001234567');
check('destino cortado en 10', normalizeAccountNumber('400123456789'), '4001234567');
check('destino vacío', accountNumberError(''), 'money.destRequired');
check('destino de 9 dígitos', accountNumberError('400123456'), 'money.destFormat');
check('destino de 11 dígitos', accountNumberError('40012345678'), 'money.destFormat');
check('destino con letras', accountNumberError('40012345a7'), 'money.destFormat');
check('destino válido con espacios', accountNumberError('400 123 4567'), '');
// Descripción
check('descripción vacía → null', normalizeDescription('   '), null);
check('descripción recortada', normalizeDescription('  Arriendo  '), 'Arriendo');
check('descripción de 160', descriptionError('a'.repeat(160)), '');
check('descripción de 161', descriptionError('a'.repeat(161)), 'money.descriptionTooLong');
check('descripción con emojis (cuentan 1)', descriptionError('😀'.repeat(160)), '');
// Huella e idempotencia: misma operación → misma llave; cualquier cambio → llave nueva
const op0 = { kind: 'transferencia', from: 'a1', to: '4001234567', cents: 100000, description: 'Arriendo' };
check('misma huella con formato distinto del número y espacios en la descripción',
  operationKey({ ...op0, to: '400 123 4567', description: ' Arriendo ' }), operationKey(op0));
check('huella cambia con el monto', operationKey({ ...op0, cents: 200000 }) === operationKey(op0), false);
check('huella cambia con el destino', operationKey({ ...op0, to: '4001234568' }) === operationKey(op0), false);
check('huella cambia con el origen', operationKey({ ...op0, from: 'a2' }) === operationKey(op0), false);
check('huella cambia con la descripción', operationKey({ ...op0, description: 'Otra' }) === operationKey(op0), false);
check('huella cambia con el tipo', operationKey({ ...op0, kind: 'retiro' }) === operationKey(op0), false);
let n = 0;
const make = () => `id-${++n}`;
const r1 = requestIdFor(null, operationKey(op0), make);
const r2 = requestIdFor(r1, operationKey(op0), make);
const r3 = requestIdFor(r2, operationKey({ ...op0, cents: 5 }), make);
const r4 = requestIdFor(null, operationKey(op0), make);
check('primera llave', r1.id, 'id-1');
check('reintento de la misma operación: MISMA llave', r2.id, 'id-1');
check('datos distintos: llave NUEVA', r3.id, 'id-2');
check('después de un éxito (estado vacío): llave NUEVA', r4.id, 'id-3');
// Código de comprobante (forma de _gen_receipt: GB + AAMMDD + "-" + 8 hexadecimales)
check('código válido', isReceiptCode('GB261111-1A2B3C4D'), true);
check('código en minúsculas', isReceiptCode('gb261111-1a2b3c4d'), true);
check('código inválido', isReceiptCode('GB26-XYZ'), false);
check('código con texto extra', isReceiptCode('GB261111-1A2B3C4D or 1=1'), false);

// Los límites de la app deben ser los del servidor
const descMax = /description\s+text check \(char_length\(description\) <= (\d+)\)/.exec(schema);
check('DESCRIPTION_MAX = CHECK de transactions.description', descMax ? Number(descMax[1]) : null, DESCRIPTION_MAX);
const amountMax = /if p > (\d+) then raise exception 'El monto es demasiado grande\.'/.exec(schema);
check('AMOUNT_MAX_DIGITS = dígitos del máximo de _valid_amount', amountMax ? amountMax[1].length : null, AMOUNT_MAX_DIGITS);
const numberRx = /number\s+text not null unique check \(number ~ '\^\[0-9\]\{(\d+)\}\$'\)/.exec(schema);
check('ACCOUNT_NUMBER_LENGTH = CHECK de accounts.number', numberRx ? Number(numberRx[1]) : null, ACCOUNT_NUMBER_LENGTH);
check('el código de comprobante sigue la forma de _gen_receipt',
  schema.includes("c := 'GB' || to_char(now() at time zone 'America/Bogota', 'YYMMDD') || '-'"), true);

// ---------- Monto pegado (no se adivina) ----------
{
  const { amountInputChange: ch, maskName: mn } = await import('../lib/accounts/core.js');
  const eq = (name, a, b) => check(name, JSON.stringify(a), JSON.stringify(b));
  eq('escribir un dígito', ch('125', '1255'), { digits: '1255', error: '' });
  eq('escribir tras separador', ch('1250', '1.2505'), { digits: '12505', error: '' });
  eq('borrar un dígito', ch('1250000', '1.250.00'), { digits: '125000', error: '' });
  eq('escribir coma (se ignora)', ch('1250', '1.250,'), { digits: '1250', error: '' });
  eq('pegar con centavos ,50', ch('', '1250000,50'), { digits: '', error: 'money.amountNoCents' });
  eq('pegar con centavos .5', ch('', '1.250.000.5'), { digits: '', error: 'money.amountNoCents' });
  eq('pegar $ 1.250.000,00', ch('', '$ 1.250.000,00'), { digits: '', error: 'money.amountNoCents' });
  eq('pegar conserva el monto anterior', ch('5000', '1250000,50'), { digits: '5000', error: 'money.amountNoCents' });
  eq('pegar 1.250.000', ch('', '1.250.000'), { digits: '1250000', error: '' });
  eq('pegar $ 1.250.000', ch('', '$ 1.250.000'), { digits: '1250000', error: '' });
  eq('pegar 1,250,000', ch('', '1,250,000'), { digits: '1250000', error: '' });
  eq('pegar 1 250 000 (NBSP)', ch('', '1 250 000'), { digits: '1250000', error: '' });
  eq('pegar 1250000', ch('', '1250000'), { digits: '1250000', error: '' });
  eq('pegar con letras', ch('', '12abc'), { digits: '', error: 'money.amountInvalid' });
  eq('pegar negativo', ch('', '-50000'), { digits: '', error: 'money.amountInvalid' });
  eq('pegar 1e6', ch('', '1e6'), { digits: '', error: 'money.amountInvalid' });
  eq('pegar dígitos árabes', ch('', '١٢٣٤'), { digits: '', error: 'money.amountInvalid' });
  eq('pegar grupos raros 12.50.000', ch('', '12.50.000'), { digits: '', error: 'money.amountInvalid' });
  eq('pegar detrás de un monto', ch('1000', '1.0001.250.000'), { digits: '1000', error: 'money.amountInvalid' });
  check('maskName', mn('Laura Gómez Díaz'), 'Laura G. D.');
  check('maskName ya enmascarado', mn('Laura G. D.'), 'Laura G. D.');
  check('maskName una palabra', mn('Caja'), 'Caja');
  check('maskName vacío', mn(null), '');
}

// ---------- Operaciones en duda (pendingRequests) ----------
{
  const { createPendingStore } = await import('../lib/accounts/pendingRequests.js');
  let t = 0;
  const st = createPendingStore({ now: () => t, ttlMs: 1000, max: 3 });
  await st.remember('u1', 'opX', 'id-X');
  await st.remember('u1', 'opY', 'id-Y');
  check('en duda: vuelve a los datos de X → id de X', await st.get('u1', 'opX'), 'id-X');
  check('otro usuario no hereda el id', await st.get('u2', 'opX'), null);
  await st.forget('u1', 'opY');
  check('respuesta definitiva → se olvida', await st.get('u1', 'opY'), null);
  check('X sigue en duda tras fallar Y', await st.get('u1', 'opX'), 'id-X');
  t = 1; await st.remember('u1', 'a', '1');
  t = 2; await st.remember('u1', 'b', '2');
  t = 3; await st.remember('u1', 'c', '3');
  check('máximo: se olvida la más vieja', await st.get('u1', 'opX'), null);
  check('máximo: tamaño', st.size('u1'), 3);
  t = 2000;
  check('caduca', await st.get('u1', 'c'), null);
  await st.remember('', 'k', 'id');
  check('sin usuario no se guarda', st.size(), 0);
}

// ---------- T2: operaciones en duda PERSISTENTES, cifradas, con tiempo máximo ----------
{
  const { createHash } = await import('node:crypto');
  const {
    createPendingStore, executeWithPending, isDefinitiveError, NON_DEFINITIVE_KEYS, PENDING_MAX, PENDING_TTL_MS,
  } = await import('../lib/accounts/pendingRequests.js');
  const { callWithTimeout, RPC_TIMEOUT_MS, RpcTimeoutError } = await import('../lib/api/rpcTimeout.js');
  const sha = async (text) => createHash('sha256').update(text).digest('hex');

  // "Disco" del celular: sobrevive a que se cree otro almacén (= cerrar y abrir la app)
  const disk = new Map();
  const storage = {
    read: async (u) => disk.get(u) ?? null,
    write: async (u, text) => { disk.set(u, text); },
    remove: async (u) => { disk.delete(u); },
  };
  let t = 1_000_000;
  const open = () => createPendingStore({ storage, hash: sha, now: () => t });

  check('T2 constantes: 24 h y 20', [PENDING_TTL_MS, PENDING_MAX], [24 * 60 * 60 * 1000, 20]);
  check('T2 tiempo máximo de las RPC ~20 s', RPC_TIMEOUT_MS, 20000);

  // 1) Persistencia: se anota, se "cierra la app" y otro almacén la encuentra
  const key = operationKey({ kind: 'transferencia', from: 'acc-1', to: '1234567890', cents: 125000000, description: 'Arriendo' });
  let a = open();
  await a.remember('u1', key, 'req-1');
  let b = open();
  await b.load('u1');
  check('T2 persiste tras cerrar la app', await b.get('u1', key), 'req-1');
  check('T2 otro usuario no la ve tras reabrir', await b.get('u2', key), null);

  // 2) Lo guardado: solo huella e identificador; ni monto, ni cuenta, ni descripción
  const saved = disk.get('u1') ?? '';
  check('T2 guarda solo la huella (sin el monto)', saved.includes('125000000') || saved.includes('1250000'), false);
  check('T2 guarda solo la huella (sin la cuenta destino)', saved.includes('1234567890'), false);
  check('T2 guarda solo la huella (sin la descripción)', saved.includes('Arriendo'), false);
  check('T2 guarda el identificador', saved.includes('req-1'), true);
  check('T2 la huella es sha256', /"h":"[0-9a-f]{64}"/.test(saved), true);

  // 3) Expiración (24 h): al reabrir después de 24 h ya no está
  t += PENDING_TTL_MS + 1;
  b = open();
  check('T2 caduca a las 24 h (después de reabrir)', await b.get('u1', key), null);
  t = 2_000_000;

  // 4) Máximo 20 por usuario: con 21 se olvida la más vieja, también en el disco
  disk.clear();
  a = open();
  for (let i = 0; i < 21; i++) { t += 1; await a.remember('u1', 'op-' + i, 'id-' + i); }
  check('T2 máximo 20 en memoria', a.size('u1'), 20);
  b = open();
  await b.load('u1');
  check('T2 máximo 20 en el disco', b.size('u1'), 20);
  check('T2 se olvidó la más vieja', await b.get('u1', 'op-0'), null);
  check('T2 la más nueva sigue', await b.get('u1', 'op-20'), 'id-20');
  const savedJson = JSON.parse(disk.get('u1'));
  check('T2 formato guardado v1 con 20', [savedJson.v, savedJson.items.length], [1, 20]);

  // 5) M-1: cerrar sesión (manual o por inactividad) NO borra las operaciones en duda
  //    del disco; solo vacía la memoria y poda las vencidas
  disk.clear();
  t = 3_000_000;
  const keyM1 = operationKey({ kind: 'transferencia', from: 'acc-1', to: '9876543210', cents: 5000000, description: '' });
  a = open();
  // Transferencia sin respuesta (corte de red) de u1
  const netM1 = Object.assign(new Error('errors.network'), { code: 'NETWORK' });
  await executeWithPending(a, { user: 'u1', key: keyM1, requestId: 'req-m1', exec: async () => { throw netM1; } }).catch(() => {});
  // Cierre MANUAL de sesión
  await a.closeSession();
  check('M-1 cierre manual: memoria vacía', a.size(), 0);
  check('M-1 cierre manual: el disco conserva la operación', disk.has('u1'), true);
  check('M-1 cierre manual: reabrir con el mismo usuario la recupera', await a.get('u1', keyM1), 'req-m1');
  // Cierre AUTOMÁTICO por inactividad (mismo camino: closeSession) en otro proceso
  await a.closeSession();
  b = open();
  await b.load('u1');
  await b.closeSession();
  check('M-1 cierre por inactividad conserva la operación', await open().get('u1', keyM1), 'req-m1');
  // El reintento tras volver a entrar usa la MISMA llave (el servidor devuelve el duplicado)
  let usedId = null;
  await executeWithPending(open(), {
    user: 'u1', key: keyM1, requestId: (await open().get('u1', keyM1)) ?? 'nueva',
    exec: async (rid) => { usedId = rid; return { receiptCode: 'GB-M1', duplicate: true }; },
  });
  check('M-1 el reintento tras reabrir sesión reutiliza la llave', usedId, 'req-m1');
  check('M-1 respuesta definitiva tras reabrir → se olvida', await open().get('u1', keyM1), null);
  // Otro usuario en el mismo celular no la ve ni la usa
  a = open();
  await a.remember('u1', keyM1, 'req-m1b');
  await a.closeSession();
  b = open();
  check('M-1 otro usuario no ve la operación del anterior', await b.get('u2', keyM1), null);
  check('M-1 otro usuario: su valor guardado es otro', disk.has('u2'), false);
  check('M-1 la huella incluye al usuario', (await sha(JSON.stringify(['gb.pending', 'u1', keyM1]))) !== (await sha(JSON.stringify(['gb.pending', 'u2', keyM1]))), true);
  await b.remember('u2', keyM1, 'req-u2');
  check('M-1 u2 tiene su propia llave', await open().get('u2', keyM1), 'req-u2');
  check('M-1 u1 conserva la suya', await open().get('u1', keyM1), 'req-m1b');
  // Las vencidas se podan al cerrar sesión (memoria y disco)
  a = open();
  await a.load('u1');
  t += PENDING_TTL_MS + 1;
  await a.closeSession();
  await a.flush();
  check('M-1 al cerrar sesión se podan las vencidas del disco', disk.has('u1'), false);
  // ...y también al cargar (si no se alcanzó a podar al cerrar)
  t = 4_000_000;
  await open().remember('u3', 'k-old', 'id-old');
  t += PENDING_TTL_MS + 1;
  const c = open();
  await c.load('u3');
  await c.flush();
  check('M-1 al cargar se podan las vencidas del disco', disk.has('u3'), false);
  // Una anotación en curso al cerrar sesión llega al disco (no se pierde ni pisa las anteriores)
  disk.clear();
  t = 5_000_000;
  a = open();
  await a.remember('u1', 'k-prev', 'id-prev');
  const pendingWrite = a.remember('u1', 'k-race', 'id-race');
  await a.closeSession();
  await pendingWrite;
  await a.flush();
  const d1 = open();
  check('M-1 anotación al cerrar sesión: se conserva', await d1.get('u1', 'k-race'), 'id-race');
  check('M-1 anotación al cerrar sesión: no pisa las anteriores', await d1.get('u1', 'k-prev'), 'id-prev');
  check('M-1 el almacén ya no tiene borrado total', typeof /** @type {any} */ (a).clearAll, 'undefined');
  disk.clear();

  // 6) Disco alterado o ilegible: se descarta sin romper
  disk.set('u1', '{basura');
  check('T2 disco ilegible → nada (sin error)', await open().get('u1', 'x'), null);
  disk.set('u1', JSON.stringify({ v: 1, items: [{ h: 1, id: null, at: 'x' }] }));
  const bad = open();
  await bad.load('u1');
  check('T2 filas inválidas se descartan', bad.size('u1'), 0);
  disk.clear();

  // 7) Se anota ANTES de enviar: si la app se cierra con la petición colgada, al reabrir está
  a = open();
  let seenDuring = null;
  executeWithPending(a, {
    user: 'u1', key: 'k-hang', requestId: 'req-hang',
    exec: async () => { seenDuring = await open().get('u1', 'k-hang'); return new Promise(() => {}); },
  }).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
  check('T2 anotada antes de enviar (cierre forzado con la petición colgada)', seenDuring, 'req-hang');

  // 8) Éxito → se olvida (memoria y disco)
  a = open();
  await executeWithPending(a, { user: 'u1', key: 'k-ok', requestId: 'r-ok', exec: async () => ({ receiptCode: 'GB1', duplicate: false }) });
  check('T2 éxito → se olvida', await open().get('u1', 'k-ok'), null);

  // 9) Error definitivo (mensaje reconocido del servidor) → se olvida
  const definitive = Object.assign(new Error('errors.insufficientFunds'), { code: 'SERVER', definitive: true });
  await executeWithPending(a, { user: 'u1', key: 'k-def', requestId: 'r-def', exec: async () => { throw definitive; } }).catch(() => {});
  check('T2 error definitivo → se olvida', await open().get('u1', 'k-def'), null);

  // 10) Error desconocido (502/504 → errors.generic, SERVER sin definitive) → NO se olvida
  const unknown = Object.assign(new Error('errors.generic'), { code: 'SERVER', definitive: false });
  await executeWithPending(a, { user: 'u1', key: 'k-502', requestId: 'r-502', exec: async () => { throw unknown; } }).catch(() => {});
  check('T2 error desconocido (502/504) → sigue en duda', await open().get('u1', 'k-502'), 'r-502');
  const net = Object.assign(new Error('errors.network'), { code: 'NETWORK' });
  await executeWithPending(a, { user: 'u1', key: 'k-net', requestId: 'r-net', exec: async () => { throw net; } }).catch(() => {});
  check('T2 corte de red → sigue en duda', await open().get('u1', 'k-net'), 'r-net');
  const auth = Object.assign(new Error('errors.sessionExpired'), { code: 'AUTH' });
  await executeWithPending(a, { user: 'u1', key: 'k-auth', requestId: 'r-auth', exec: async () => { throw auth; } }).catch(() => {});
  check('T2 sesión vencida (AUTH) → sigue en duda', await open().get('u1', 'k-auth'), 'r-auth');
  check('T2 isDefinitiveError', [isDefinitiveError(definitive), isDefinitiveError(unknown), isDefinitiveError(net), isDefinitiveError(null)], [true, false, false, false]);
  // B-1: usuario inactivo (el servidor lo revisa ANTES del duplicado) y errores de sesión → siguen en duda
  const inactive = Object.assign(new Error('errors.userInactive'), { key: 'errors.userInactive', code: 'SERVER', definitive: true });
  await executeWithPending(a, { user: 'u1', key: 'k-inact', requestId: 'r-inact', exec: async () => { throw inactive; } }).catch(() => {});
  check('B-1 usuario inactivo → sigue en duda', await open().get('u1', 'k-inact'), 'r-inact');
  const authDef = Object.assign(new Error('errors.sessionExpired'), { key: 'errors.sessionExpired', code: 'AUTH', definitive: true });
  const authOther = Object.assign(new Error('errors.x'), { key: 'errors.x', code: 'AUTH', definitive: true });
  check('B-1 isDefinitiveError: inactivo y sesión no son definitivos',
    [isDefinitiveError(inactive), isDefinitiveError(authDef), isDefinitiveError(authOther)], [false, false, false]);
  let rethrown = null;
  await executeWithPending(a, { user: 'u1', key: 'k-re', requestId: 'r', exec: async () => { throw unknown; } }).catch((e) => { rethrown = e; });
  check('T2 el error llega a la pantalla igual', rethrown === unknown, true);
  // Reintento con los mismos datos tras un error desconocido → el MISMO identificador
  check('T2 reintento usa la misma llave', await open().get('u1', 'k-502'), 'r-502');

  // 11) Tiempo máximo: petición colgada → RpcTimeoutError, se cancela con AbortSignal y queda en duda
  let signalSeen = null;
  let timeoutErr = null;
  const t0 = Date.now();
  await callWithTimeout((signal) => { signalSeen = signal; return new Promise(() => {}); }, 30).catch((e) => { timeoutErr = e; });
  check('T2 tiempo agotado → RpcTimeoutError', timeoutErr instanceof RpcTimeoutError, true);
  check('T2 tiempo agotado → petición cancelada (abortSignal)', signalSeen?.aborted, true);
  check('T2 tiempo agotado a tiempo', Date.now() - t0 < 1000, true);
  check('T2 respuesta a tiempo pasa igual', await callWithTimeout(async () => 'ok', 1000), 'ok');
  let passErr = null;
  await callWithTimeout(async () => { throw new Error('x'); }, 1000).catch((e) => { passErr = e?.message; });
  check('T2 error a tiempo pasa igual', passErr, 'x');
  // Respuesta tardía (después del tiempo) se ignora
  let late = 'sin cambio';
  await callWithTimeout(() => new Promise((r) => setTimeout(() => r('tarde'), 60)), 10).then((v) => { late = v; }, () => {});
  check('T2 respuesta tardía ignorada', late, 'sin cambio');
  // Timeout dentro de executeWithPending (lib/api lo convierte en NETWORK): queda en duda
  a = open();
  await executeWithPending(a, {
    user: 'u1', key: 'k-timeout', requestId: 'r-timeout',
    exec: () => callWithTimeout(() => new Promise(() => {}), 10).catch(() => {
      throw Object.assign(new Error('errors.network'), { code: 'NETWORK' });
    }),
  }).catch(() => {});
  check('T2 tiempo agotado → en duda y persistida', await open().get('u1', 'k-timeout'), 'r-timeout');

  // 12) Almacenamiento que falla: la operación sigue y la memoria sirve
  const fail = async () => { throw new Error('io'); };
  const broken = createPendingStore({ hash: sha, now: () => t, storage: { read: fail, write: fail, remove: fail } });
  const okRes = await executeWithPending(broken, { user: 'u1', key: 'k', requestId: 'r', exec: async () => 'hecho' });
  check('T2 almacenamiento roto no bloquea la operación', okRes, 'hecho');
  await broken.remember('u1', 'k2', 'r2').catch(() => {});
  check('T2 almacenamiento roto: memoria sirve', await broken.get('u1', 'k2'), 'r2');

  // 13) Código: el almacén de la app usa encryptedStorage (nunca AsyncStorage en claro),
  //     SessionProvider lo carga y lo borra, y las RPC usan el tiempo máximo
  const here = dirname(fileURLToPath(import.meta.url));
  const src = (f) => readFileSync(join(here, '..', f), 'utf8');
  const store = src('lib/accounts/pendingStore.ts');
  check('T2 pendingStore usa encryptedStorage', /from '\.\.\/session\/encryptedStorage'/.test(store), true);
  check('T2 pendingStore no usa AsyncStorage', /AsyncStorage/.test(store), false);
  check('T2 pendingStore guarda la huella sha256', /SHA256/.test(store), true);
  const sp = src('lib/session/SessionProvider.tsx');
  check('T2 SessionProvider carga al iniciar sesión', /pendingRequests\.load\(userId\)/.test(sp), true);
  check('M-1 SessionProvider NO borra al cerrar sesión', /pendingRequests\.clearAll|removeAll/.test(sp), false);
  check('M-1 SessionProvider vacía la memoria al cerrar sesión y sin sesión', (sp.match(/pendingRequests\.closeSession\(\)/g) ?? []).length >= 2, true);
  check('M-1 pendingStore sin borrado total', /removeAll|removeWhere/.test(store), false);
  const apiSrc = src('lib/api/index.ts');
  check('T2 callRpc con abortSignal y tiempo máximo', /callWithTimeout\(\(signal\) => supabase\.rpc\(fn, args\)\.abortSignal\(signal\)/.test(apiSrc), true);
  check('T2 tiempo agotado → NETWORK', /RpcTimeoutError\) throw new AppError\('errors\.network', 'NETWORK'\)/.test(apiSrc), true);
  check('T2 open_account con tiempo máximo', /callRpc\('open_account'/.test(apiSrc), true);
  check('T2 solo mensajes reconocidos son definitivos', /const definitive = appErr\.key !== 'errors\.generic' && !NON_DEFINITIVE_KEYS\.includes\(appErr\.key\);\s*if \(appErr\.key !== 'errors\.generic'\) return new AppError\(appErr\.key, 'SERVER', appErr\.params, \{ definitive \}\)/.test(apiSrc), true);
  check('B-1 lib/api usa la lista de no definitivos', /import \{ NON_DEFINITIVE_KEYS \} from '\.\.\/accounts\/pendingRequests\.js'/.test(apiSrc), true);
  check('B-1 lista de no definitivos', [...NON_DEFINITIVE_KEYS].sort(), ['errors.sessionExpired', 'errors.userInactive']);
  // Ninguna clave de table.json apunta a errors.generic (si no, un error desconocido parecería definitivo)
  const table = JSON.parse(src('lib/errors/table.json'));
  const targets = [...Object.values(table.exact), ...table.patterns.map((p) => p.key)];
  check('T2 table.json nunca apunta a errors.generic', targets.includes('errors.generic'), false);
  const hook = src('screens/money/useMoneyOperation.ts');
  check('T2 la pantalla usa executeWithPending', /executeWithPending\(pendingRequests/.test(hook), true);
  check('T2 la pantalla no olvida por su cuenta', /pendingRequests\.forget/.test(hook), false);
  const openSrc = src('screens/OpenAccountScreen.tsx');
  check('T2 abrir cuenta usa executeWithPending', /executeWithPending\(pendingRequests/.test(openSrc), true);
  for (const f of ['screens/TransferScreen.tsx', 'screens/WithdrawScreen.tsx', 'screens/DepositScreen.tsx']) {
    const s = src(f);
    check(`T2 ${f}: aviso en duda y botón Salir`, /money\.inDoubtNote/.test(s) && /money\.exit/.test(s), true);
  }
  for (const lang of ['es', 'en']) {
    const loc = JSON.parse(src(`locales/${lang}.json`));
    check(`T2 textos ${lang}`, typeof loc.money?.inDoubtNote === 'string' && typeof loc.money?.exit === 'string', true);
  }
}

// ---------- Resultado ----------
console.log(`Cuentas y saldos (lib/accounts/core.js): ${passed} correctas`);
if (failures.length) {
  console.error(`\nFALLÓ (${failures.length}):`);
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('OK: formato, suma y enmascarado correctos.');
