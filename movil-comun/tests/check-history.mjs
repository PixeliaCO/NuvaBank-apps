// =============================================================
// GlobitiFib · movil-comun/tests/check-history.mjs  (Paso 8)
// Prueba del historial de movimientos y del comprobante en PDF, SIN celular:
//  1. Funciones puras: movementsArgs, parseMovement, mergeMovements,
//     matchesKindFilter, shouldAutoLoadMore (lib/api/moneyPayload.js),
//     partyName / descriptionText (lib/accounts/labels.ts: B-2, un texto del
//     banco solo se traduce en su contexto) y escapeHtml / buildReceiptHtml /
//     receiptPdfName (lib/receipts/receiptHtml.js), incluida la inyección de
//     HTML con una descripción escrita por un cliente.
//  3. M-1: el PDF real (receiptPdfHtml, lib/receipts/receiptPdf.ts) armado con
//     los comprobantes de get_receipt NO lleva el número completo propio ni
//     ningún saldo.
//  2. De punta a punta: my_movements REAL de supabase/schema.sql en un
//     PostgreSQL 17 en memoria (PGlite), como el rol "authenticated" con la
//     sesión de cada cliente (igual que PostgREST), con los argumentos
//     EXACTOS de lib/api: orden, sentido, contraparte enmascarada, cuentas
//     del sistema, reversos, filtro por cuenta, páginas con p_offset sin
//     repetir ni perder filas, cuenta ajena y usuario inactivo.
//
// Uso (Node 22.18+ o 23.6+, que leen TypeScript sin compilar):
//   cd supabase/tests && npm install   (solo la primera vez: trae PGlite)
//   node ../../movil-comun/tests/check-history.mjs   (o "npm run test:history" en android/ o ios/)
// =============================================================

import fs from 'node:fs';
import { esquemaCompleto } from '../../supabase/esquema.mjs';
import { registerHooks } from 'node:module';

// Los módulos .ts de la app se importan sin extensión ("../accounts/labels"),
// como los resuelve Metro; para Node se prueba también con ".ts"
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (err) {
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) return next(specifier + '.ts', context);
      throw err;
    }
  },
});

const here = (p) => new URL(p, import.meta.url);
const money = await import(here('../lib/api/moneyPayload.js').href);
const core = await import(here('../lib/accounts/core.js').href);
const { partyName, descriptionText, receiptKindLabel } = await import(here('../lib/accounts/labels.ts').href);
const { escapeHtml, buildReceiptHtml, receiptPdfName } = await import(here('../lib/receipts/receiptHtml.js').href);
const { receiptPdfHtml, shareNumber } = await import(here('../lib/receipts/receiptPdf.ts').href);
const { resolveMessage } = await import(here('../lib/errors/resolve.js').href);
const table = JSON.parse(fs.readFileSync(here('../lib/errors/table.json'), 'utf8'));
const es = JSON.parse(fs.readFileSync(here('../locales/es.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(here('../locales/en.json'), 'utf8'));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘', m); } };

// t() mínimo con los textos reales (mismo formato %{var} de i18n-js)
const flat = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
const makeT = (dict) => (key, params = {}) => {
  const s = flat(dict, key);
  if (typeof s !== 'string') return `[missing "${key}"]`;
  return s.replace(/%\{(\w+)\}/g, (_, v) => String(params[v] ?? ''));
};
const tEs = makeT(es);
const tEn = makeT(en);

// ---------------------------------------------------------------------
console.log('Funciones puras del historial');
let a = money.movementsArgs({ accountId: null, limit: 30, offset: 0 });
ok(a.p_account === null && a.p_limit === 30 && a.p_offset === 0, 'movementsArgs: "Todas" = p_account null');
a = money.movementsArgs({ accountId: 'abc', limit: 9999, offset: -5 });
ok(a.p_account === 'abc' && a.p_limit === 500 && a.p_offset === 0, 'movementsArgs: límite máximo 500 y offset nunca negativo');

const row = {
  tx_id: '11111111-1111-1111-1111-111111111111', receipt_code: 'GB261111-ABCDEF12', kind: 'transferencia',
  direction: 'out', amount: '250000.00', account_number: '1234567890', counterparty_number: '••••5678',
  counterparty_name: 'Pedro R. M.', balance_after: '750000', description: 'Arriendo', reversed: false,
  created_at: '2026-11-11T15:00:00+00:00',
};
let m = money.parseMovement(row);
ok(m && m.amountCents === 25000000 && m.balanceAfterCents === 75000000 && m.direction === 'out'
  && m.counterpartyNumber === '••••5678' && m.counterpartyName === 'Pedro R. M.', 'parseMovement: montos en centavos y contraparte tal cual');
ok(money.parseMovement({ ...row, receipt_code: '' }) === null && money.parseMovement(null) === null && money.parseMovement('x') === null,
  'parseMovement: fila sin código o sin forma → se descarta');
m = money.parseMovement({ ...row, kind: 'raro', direction: 'cualquiera', reversed: 'true', counterparty_number: null, balance_after: null });
ok(m.kind === 'otro' && m.direction === 'in' && m.reversed === false && m.counterpartyNumber === null && m.balanceAfterCents === null,
  'parseMovement: tipo desconocido → "otro"; reversed solo con true; null se respeta');

const mk = (id, dir, acc = '1') => ({ txId: id, direction: dir, accountNumber: acc, kind: 'transferencia' });
const merged = money.mergeMovements([mk('a', 'out'), mk('b', 'in')], [mk('b', 'in'), mk('b', 'out', '2'), mk('c', 'in')]);
ok(merged.length === 4 && merged.map((x) => x.txId).join('') === 'abbc', 'mergeMovements: descarta la fila repetida al paginar y conserva el orden');
ok(money.movementKey(mk('t', 'out', '1')) !== money.movementKey(mk('t', 'in', '2')),
  'movementKey: la transferencia entre cuentas propias son dos filas distintas');

const kinds = ['transferencia', 'consignacion', 'retiro', 'abono_admin', 'debito_admin', 'reverso', 'devolucion_retiro',
  'desembolso_prestamo', 'pago_cuota_prestamo', 'pago_total_prestamo', 'abono_capital_prestamo'];
const byFilter = (f) => kinds.filter((k) => money.matchesKindFilter({ kind: k }, f)).join(',');
ok(byFilter('all') === kinds.join(','), 'filtro "Todos": todos los tipos');
ok(byFilter('retiro') === 'retiro,devolucion_retiro', 'filtro "Retiros": retiro + devolución de retiro');
ok(byFilter('credito') === 'desembolso_prestamo,pago_cuota_prestamo,pago_total_prestamo,abono_capital_prestamo',
  'filtro "Créditos" (Paso 8.5): desembolso, pago de cuota, pago total y abono a capital');
ok(byFilter('admin') === 'abono_admin,debito_admin', 'filtro "Ajustes del administrador": abono + débito');
ok(byFilter('transferencia') === 'transferencia' && byFilter('reverso') === 'reverso' && byFilter('consignacion') === 'consignacion',
  'filtros de un solo tipo');
ok(money.MOVEMENT_KIND_FILTERS.every((f) => kinds.some((k) => money.matchesKindFilter({ kind: k }, f))),
  'cada filtro de la lista coincide con al menos un tipo');
const auto = (o) => money.shouldAutoLoadMore({ visible: 0, target: 30, exhausted: false, pagesThisRound: 1, maxPages: 5, ...o });
ok(auto({}) && !auto({ visible: 30 }) && !auto({ exhausted: true }) && !auto({ pagesThisRound: 5 }),
  'shouldAutoLoadMore: sigue hasta llenar la página, sin pasar de 5 páginas ni del final');

console.log('\nTextos del servidor solo en su contexto (B-2)');
ok(partyName('Tesorería GlobitiFib', null, tEn) === 'GlobitiFib Treasury' && partyName('Caja GlobitiFib (efectivo)', null, tEn) === 'GlobitiFib Cash (cash desk)'
  && partyName('Retiros sin tarjeta GlobitiFib', null, tEn) === 'GlobitiFib cardless withdrawals' && partyName('GlobitiFib', null, tEn) === 'GlobitiFib',
  'cuentas del sistema (sin número) traducidas al inglés');
ok(partyName('Tesorería GlobitiFib', '••••1234', tEn) === 'Tesorería GlobitiFib' && partyName('GlobitiFib', '1234567890', tEn) === 'GlobitiFib',
  'un lado CON número (una persona) nunca se traduce como cuenta del sistema');
ok(partyName('Pedro R. M.', '••••5678', tEn) === 'Pedro R. M.' && partyName('constructor', null, tEn) === 'constructor',
  'nombres de personas y claves del prototipo quedan igual');
ok(descriptionText('Retiro simulado', 'retiro', tEn) === 'Simulated withdrawal' && descriptionText('Consignación simulada', 'consignacion', tEn) === 'Simulated deposit',
  'descripción por defecto traducida con su tipo');
ok(descriptionText('Asignación del administrador', 'abono_admin', tEn) === 'Bank allocation'
  && descriptionText('Asignación general del administrador', 'abono_admin', tEn) === 'General bank allocation'
  && descriptionText('Ajuste del administrador', 'debito_admin', tEn) === 'Bank adjustment', 'textos del administrador con su tipo');
ok(descriptionText('Devolución de retiro sin tarjeta vencido', 'devolucion_retiro', tEn) === 'Refund of expired cardless withdrawal'
  && descriptionText('Devolución de retiro sin tarjeta cancelado por el banco', 'devolucion_retiro', tEn) === 'Refund of cardless withdrawal cancelled by the bank'
  && descriptionText('Retiro sin tarjeta en cajero', 'retiro', tEn) === 'Cardless withdrawal at an ATM', 'retiro sin tarjeta y sus devoluciones');
ok(descriptionText('Consignación en corresponsal (referencia 12345678)', 'consignacion', tEn) === 'Deposit at a banking agent (reference 12345678)',
  'consignación en corresponsal con su referencia');
ok(descriptionText('Reverso de GB261111-ABCDEF12: Error de digitación', 'reverso', tEn) === 'Reversal of GB261111-ABCDEF12: Error de digitación',
  'reverso: se traduce el comienzo y el motivo queda tal cual');
const fakes = ['Reverso de GB261111-ABCDEF12: x', 'Asignación del administrador', 'Ajuste del administrador', 'Consignación simulada',
  'Retiro simulado', 'Consignación en corresponsal (referencia 12345678)', 'Devolución de retiro sin tarjeta vencido', 'Tesorería GlobitiFib'];
ok(fakes.every((d) => descriptionText(d, 'transferencia', tEn) === d && descriptionText(d, 'transferencia', tEs) === d),
  'en una TRANSFERENCIA esos textos (escritos por el cliente) se muestran tal cual, también en inglés');
ok(descriptionText('Asignación del administrador', 'debito_admin', tEn) === 'Asignación del administrador'
  && descriptionText('Reverso de GB261111-ABCDEF12: x', 'abono_admin', tEn) === 'Reverso de GB261111-ABCDEF12: x'
  && descriptionText('Retiro simulado', 'consignacion', tEn) === 'Retiro simulado', 'con otro tipo tampoco se traducen');
ok(descriptionText('constructor', 'consignacion', tEn) === 'constructor' && descriptionText('x', 'constructor', tEn) === 'x'
  && descriptionText('x', '__proto__', tEn) === 'x', 'tipos y textos con nombres del prototipo no rompen nada');
ok(kinds.every((k) => !receiptKindLabel(k, tEs).startsWith('[missing') && !receiptKindLabel(k, tEn).startsWith('[missing')),
  'receiptKindLabel tiene texto para los 7 tipos en los dos idiomas');

// ---------------------------------------------------------------------
console.log('\nHTML del comprobante en PDF');
ok(escapeHtml(`<img src=x onerror="alert('1')">&\``) === '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;&#96;',
  'escapeHtml: < > & " \' ` escapados');
ok(escapeHtml(null) === '' && escapeHtml(undefined) === '' && escapeHtml(12) === '12' && escapeHtml('a\u0000b\u001Fc') === 'abc',
  'escapeHtml: null/undefined vacíos, números a texto y sin caracteres de control');

const evil = '<script>alert(1)</script><img src="https://malo.example/x.png" onerror=alert(2)></td></tr><a href="javascript:x">';
const html = buildReceiptHtml({
  lang: 'es" onload="x', appName: 'GlobitiFib', kindLabel: 'Transferencia', title: 'Transferencia enviada',
  amountText: '− $ 250.000', direction: 'out', date: '11 de noviembre de 2026, 10:00 a. m. GMT-5',
  rows: [
    { label: 'Desde', value: 'Laura Gómez Díaz', sub: '1234 5678 90' },
    { label: 'Para', value: 'Pedro R. M.', sub: '••••5678' },
    { label: 'Descripción', value: evil },
    { label: 'Tu saldo después', value: '$ 750.000' },
  ],
  codeLabel: 'Código', code: 'GB261111-ABCDEF12', simulation: tEs('receipt.simulation'),
  notes: ['<b>nota</b>'], footer: '<i>pie</i>',
});
ok(!/<script/i.test(html) && !/<img/i.test(html) && !/<a\s/i.test(html) && !html.includes('</td></tr><a'),
  'la descripción maliciosa NO crea etiquetas (<script>, <img>, <a>)');
ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && html.includes('&lt;/td&gt;&lt;/tr&gt;'), 'la descripción se ve como texto escapado');
ok(!/<b>/.test(html) && html.includes('&lt;b&gt;nota&lt;/b&gt;'), 'las notas también se escapan');
ok(!/<i>/.test(html) && html.includes('&lt;i&gt;pie&lt;/i&gt;'), 'el pie también se escapa');
ok(html.includes('<html lang="es">'), 'idioma de una lista cerrada (un valor raro → "es")');
// (el texto escapado de la descripción dice "src=", pero dentro de ninguna etiqueta: no hay "<" crudo)
ok(html.includes("default-src 'none'") && !/<[a-z][^>]*\s(?:src|href)\s*=/i.test(html), 'política de contenido sin red y sin src/href (logo en SVG dentro del HTML)');
ok(html.includes('Comprobante de simulación · Sin validez financiera'), 'aviso exacto "Comprobante de simulación · Sin validez financiera"');
ok(html.includes('••••5678') && html.includes('Pedro R. M.') && html.includes('GB261111-ABCDEF12') && html.includes('− $ 250.000'),
  'lleva contraparte enmascarada, código y monto');
ok(html.includes('<svg') && html.includes('M27.1 14.4A9 9 0 1 0 29 20.5H20.8'), 'logo de GlobitiFib (la "G") dibujado en SVG');
const htmlEn = buildReceiptHtml({
  lang: 'en', appName: 'GlobitiFib', kindLabel: 'Deposit', title: 'Deposit', amountText: '+ $ 10.000', direction: 'in',
  rows: [{ label: 'To', value: 'Laura', sub: null }, { label: 'Empty', value: '' }], codeLabel: 'Code', code: 'GB261111-00000000',
  simulation: tEn('receipt.simulation'),
});
ok(htmlEn.includes('<html lang="en">') && htmlEn.includes('Simulation receipt · No financial validity') && !htmlEn.includes('Empty'),
  'en inglés: aviso traducido; filas vacías no se imprimen');
ok(!/estudi|educa/i.test(html + htmlEn), 'sin palabras prohibidas');
ok(receiptPdfName('gb261111-abcdef12') === 'Comprobante-GB261111-ABCDEF12.pdf' && receiptPdfName('../../x/y') === 'Comprobante-XY.pdf'
  && receiptPdfName('') === 'Comprobante-GB.pdf', 'B-1: nombre fijo del PDF, sin "/" ni ".." (no sale de su carpeta)');
ok(shareNumber('1234567890') === '••••7890' && shareNumber('••••5678') === '••••5678' && shareNumber(null) === '',
  'shareNumber (texto y PDF): el número propio sale enmascarado');

// ---------------------------------------------------------------------
// De punta a punta con my_movements real
const pglitePath = here('../../supabase/tests/node_modules/@electric-sql/pglite/dist/index.js');
if (!fs.existsSync(pglitePath)) {
  console.error('\nFalta PGlite: corre "npm install" en supabase/tests primero.');
  process.exit(1);
}
const { PGlite } = await import(pglitePath.href);
const { pgcrypto } = await import(here('../../supabase/tests/node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js').href);
const form = await import(here('../screens/register/form.ts').href);
const { buildSignUpData } = await import(here('../lib/api/signupData.ts').href);

// Migración 38: el celular no se repite. Si una prueba reusa el número de otra
// persona, se le cambian los 4 últimos dígitos (el primero conserva el suyo).
const usedPhones38 = new Set(); let nPhone38 = 0;
const uniqPhone38 = (data) => {
  const p = data.phone;
  if (!p) return data;
  let q = p;
  while (usedPhones38.has(q)) q = p.slice(0, -4) + String(++nPhone38).padStart(4, '0');
  usedPhones38.add(q);
  return { ...data, phone: q };
};
const shared = await import(here('../../shared/validation.js').href);

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  revoke all on schema public from public;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb,
    encrypted_password text, banned_until timestamptz, deleted_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`);
await db.exec(esquemaCompleto());   // schema.sql + supabase/migraciones/
console.log('\n✔ esquema cargado');

const TODAY = shared.todayBogota();
const yearsAgo = (n) => `${Number(TODAY.slice(0, 4)) - n}${TODAY.slice(4)}`.replace(/-02-29$/, '-02-28');
const person = (extra) => ({
  ...form.EMPTY_FORM,
  password: 'ClaveSegura2026', confirm: 'ClaveSegura2026', terms: true,
  profileType: 'personal', birthDate: yearsAgo(30), citizenship: 'CO', country: 'CO', docType: 'CC',
  phone: '300 123 4567', address: 'Calle 10 # 20-30', city: 'Bogotá', region: 'Bogotá D.C.', postalCode: '110111',
  occupation: 'TECNOLOGIA', employmentStatus: 'EMPLEADO', annualIncome: 'COP_20M_50M', sourceOfFunds: 'SALARIO',
  ...extra,
});
async function register(email, f) {
  const data = uniqPhone38(buildSignUpData(form.toSignUpInput(f)));
  const id = (await db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify(data)])).rows[0].id;
  const acc = (await db.query(`select id, number from accounts where owner_id = $1 and is_primary`, [id])).rows[0];
  return { id, acc };
}
const laura = await register('laura@correo.co', person({ username: 'LauraGomez2026', firstName: 'Laura', lastName: 'Gómez Díaz', docNumber: '1020304050', email: 'laura@correo.co' }));
const pedro = await register('pedro@correo.co', person({ username: 'PedroRuiz2026', firstName: 'Pedro', lastName: 'Ruiz Mora', docNumber: '1020304051', email: 'pedro@correo.co' }));
const admin = await register('admin@correo.co', person({ username: 'JefeBanco2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020304053', email: 'admin@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
// Como en check-money-rpc: transfer/deposit/withdraw directos abiertos para armar el historial
await db.query(`update settings set require_beneficiary = false, direct_cash_enabled = true where id = 1`);

const TYPES = {
  p_from: 'uuid', p_to_number: 'text', p_amount: 'numeric', p_description: 'text', p_request_id: 'uuid',
  p_account: 'uuid', p_limit: 'int', p_offset: 'int', p_code: 'text', p_reason: 'text', p_user: 'uuid', p_active: 'boolean',
  p_type: 'text', p_alias: 'text', p_category: 'text',
};
/** Llama public.fn como el usuario uid. Devuelve { data } o { error }. */
async function rpc(uid, fn, args) {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}::${TYPES[k]}`).join(', ')}) as r`;
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const r = (await db.query(sql, keys.map((k) => args[k]))).rows[0].r;
    await db.exec('commit');
    return { data: r };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message };
  }
}
/** my_movements devuelve filas: se leen como arreglo (igual que supabase.rpc). */
async function movements(uid, q) {
  const args = money.movementsArgs(q);
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const r = (await db.query(
      `select coalesce(json_agg(x), '[]'::json) as r from public.my_movements(p_account => $1::uuid, p_limit => $2::int, p_offset => $3::int) x`,
      [args.p_account, args.p_limit, args.p_offset])).rows[0].r;
    await db.exec('commit');
    return { data: r.map(money.parseMovement).filter(Boolean) };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message };
  }
}
const reqId = () => crypto.randomUUID();
const expectError = (res, key, label) => {
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && found?.key === key && typeof flat(es, key) === 'string' && typeof flat(en, key) === 'string',
    `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
};
// Fecha distinta para cada operación (el orden por fecha queda determinista)
let minute = 0;
const stamp = async (code) => {
  minute += 1;
  await db.query(`alter table transactions disable trigger user`);
  await db.query(`update transactions set created_at = now() - interval '1 day' + ($2 || ' minutes')::interval where receipt_code = $1`, [code, String(minute)]);
  await db.query(`alter table transactions enable trigger user`);
};
const step = async (label, res) => {
  const code = res.data?.receipt_code;
  ok(!res.error && !!code, `${label}${res.error ? ': ' + res.error : ''}`);
  if (code) await stamp(code);
  return code;
};

console.log('\nArmado del historial de Laura');
const second = await rpc(laura.id, 'open_account', { p_type: 'corriente', p_alias: 'Gastos', p_category: null, p_request_id: reqId() });
ok(!second.error && second.data?.id, 'Laura abre una segunda cuenta');
const laura2 = { id: second.data.id, number: second.data.number };
// Pedro recibe fondos para poder devolver y para que el reverso tenga saldo
const c0 = await step('abono a Pedro $ 100.000', await rpc(admin.id, 'admin_credit', { p_account: pedro.acc.id, p_amount: 100000, p_description: null, p_request_id: reqId() }));
const c1 = await step('abono del administrador $ 500.000', await rpc(admin.id, 'admin_credit', { p_account: laura.acc.id, p_amount: 500000, p_description: null, p_request_id: reqId() }));
const c2 = await step('transferencia a Pedro $ 100.000', await rpc(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: pedro.acc.number, cents: 10000000, description: '<b>Arriendo</b>', requestId: reqId() })));
const c3 = await step('transferencia entre sus cuentas $ 50.000', await rpc(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: laura2.number, cents: 5000000, description: null, requestId: reqId() })));
const c4 = await step('consignación $ 20.000', await rpc(laura.id, 'deposit', money.cashArgs({ accountId: laura.acc.id, cents: 2000000, description: null, requestId: reqId() })));
const c5 = await step('retiro $ 10.000', await rpc(laura.id, 'withdraw', money.cashArgs({ accountId: laura2.id, cents: 1000000, description: null, requestId: reqId() })));
const c6 = await step('Pedro le devuelve $ 30.000', await rpc(pedro.id, 'transfer', money.transferArgs({ fromId: pedro.acc.id, toNumber: laura.acc.number, cents: 3000000, description: 'Devolución', requestId: reqId() })));
const c7 = await step('el administrador reversa la transferencia a Pedro', await rpc(admin.id, 'admin_reverse', { p_code: c2, p_reason: 'Prueba de reverso', p_request_id: reqId() }));

console.log('\nmy_movements (todas las cuentas)');
let res = await movements(laura.id, { accountId: null, limit: 30, offset: 0 });
const all = res.data ?? [];
ok(!res.error && all.length === 8, `8 filas (la transferencia entre cuentas propias cuenta dos veces): ${all.length}`);
const dates = all.map((x) => Date.parse(x.createdAt));
ok(dates.every((d, i) => i === 0 || dates[i - 1] >= d) && all[0].receiptCode === c7, 'más recientes primero (el reverso arriba)');
const toPedro = all.find((x) => x.receiptCode === c2);
ok(toPedro && toPedro.direction === 'out' && toPedro.kind === 'transferencia' && toPedro.amountCents === 10000000
  && toPedro.counterpartyNumber === core.maskNumber(pedro.acc.number) && toPedro.counterpartyName === 'Pedro R. M.',
  `salida a Pedro: contraparte enmascarada por el servidor (${toPedro?.counterpartyName} · ${toPedro?.counterpartyNumber})`);
ok(toPedro.reversed === true && toPedro.description === '<b>Arriendo</b>', 'la transferencia reversada viene marcada (reversed = true) y la descripción tal cual (se escapa al imprimir)');
const rev = all.find((x) => x.receiptCode === c7);
ok(rev && rev.kind === 'reverso' && rev.direction === 'in' && rev.reversed === false
  && descriptionText(rev.description, rev.kind, tEn) === `Reversal of ${c2}: Prueba de reverso`, 'el reverso: entrada, tipo "reverso" y descripción traducida');
const fromPedro = all.find((x) => x.receiptCode === c6);
ok(fromPedro && fromPedro.direction === 'in' && fromPedro.counterpartyName === 'Pedro R. M.', 'entrada desde Pedro con su nombre enmascarado');
const credit = all.find((x) => x.receiptCode === c1);
ok(credit && credit.kind === 'abono_admin' && credit.counterpartyNumber === null && credit.counterpartyName === 'Tesorería GlobitiFib'
  && partyName(credit.counterpartyName, credit.counterpartyNumber, tEn) === 'GlobitiFib Treasury', 'abono: cuenta del sistema sin número y con su nombre (traducible)');
const dep = all.find((x) => x.receiptCode === c4);
const wd = all.find((x) => x.receiptCode === c5);
ok(dep && dep.direction === 'in' && dep.counterpartyName === 'Caja GlobitiFib (efectivo)' && descriptionText(dep.description, dep.kind, tEn) === 'Simulated deposit',
  'consignación: entrada desde la Caja, descripción por defecto traducible');
ok(wd && wd.direction === 'out' && wd.accountNumber === laura2.number && wd.counterpartyNumber === null, 'retiro desde la segunda cuenta');
const own = all.filter((x) => x.receiptCode === c3);
ok(own.length === 2 && own.some((x) => x.direction === 'out' && x.accountNumber === laura.acc.number)
  && own.some((x) => x.direction === 'in' && x.accountNumber === laura2.number)
  && new Set(own.map(money.movementKey)).size === 2, 'entre cuentas propias: dos filas (salida y entrada) con llaves distintas');
ok(all.every((x) => x.balanceAfterCents !== null && x.accountNumber && /^\d{10}$/.test(x.accountNumber)), 'cada fila trae saldo después y la cuenta propia');
ok(all.every((x) => !x.counterpartyNumber || x.counterpartyNumber.startsWith('••••')), 'ningún número de contraparte llega completo');
ok(all.filter((x) => money.matchesKindFilter(x, 'transferencia')).length === 4 && all.filter((x) => money.matchesKindFilter(x, 'admin')).length === 1,
  'filtro por tipo en el celular sobre las filas traídas');

console.log('\nFiltro por cuenta y páginas');
res = await movements(laura.id, { accountId: laura2.id, limit: 30, offset: 0 });
ok(!res.error && res.data.length === 2 && res.data.every((x) => x.accountNumber === laura2.number), 'solo la segunda cuenta: 2 filas');
let pages = [], offset = 0;
for (;;) {
  const p = await movements(laura.id, { accountId: null, limit: 3, offset });
  if (p.error) break;
  pages = money.mergeMovements(pages, p.data);
  offset += p.data.length;
  if (p.data.length < 3) break;
}
ok(pages.length === all.length && pages.every((x, i) => money.movementKey(x) === money.movementKey(all[i])),
  'páginas de 3 con p_offset: las mismas filas, en el mismo orden, sin repetir ni perder');
res = await movements(laura.id, { accountId: null, limit: 30, offset: 100 });
ok(!res.error && res.data.length === 0, 'offset después del final: sin filas (la app muestra "No hay más")');

console.log('\nSeguridad');
res = await movements(laura.id, { accountId: pedro.acc.id, limit: 30, offset: 0 });
ok(!res.error && res.data.length === 0, 'cuenta de OTRA persona como filtro: el servidor no devuelve nada');
res = await movements(pedro.id, { accountId: null, limit: 30, offset: 0 });
ok(!res.error && res.data.length === 4 && !res.data.some((x) => x.receiptCode === c3 || x.receiptCode === c1),
  'Pedro solo ve sus 4 movimientos (no los internos de Laura)');
ok(res.data.filter((x) => x.receiptCode !== c0).every((x) => x.counterpartyName === 'Laura G. D.' && x.counterpartyNumber?.startsWith('••••')),
  'Pedro ve a Laura enmascarada');
let receiptsOk = true;
for (const x of all) {
  const rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: x.receiptCode })).data);
  if (!rc || rc.kind !== x.kind || rc.code !== x.receiptCode) receiptsOk = false;
}
ok(receiptsOk, 'cada movimiento abre su comprobante con get_receipt (mismo código y tipo)');
console.log('\nPDF que sale del celular (M-1: números enmascarados y sin saldos)');
const ownNumbers = [laura.acc.number, laura2.number];
const groupedOwn = ownNumbers.map(core.groupNumber);
let pdfOk = true, pdfMasked = true, pdfNoBalance = true, pdfNote = true;
for (const code of [c1, c2, c3, c4, c5, c6, c7]) {
  const rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: code })).data);
  if (!rc) { pdfOk = false; continue; }
  for (const [lang, t] of [['es', tEs], ['en', tEn]]) {
    const h = receiptPdfHtml(rc, t, lang);
    // Ni el número seguido, ni en grupos, ni con otros separadores
    const digitsOnly = h.replace(/[^0-9]/g, '');
    if (ownNumbers.some((n) => h.includes(n) || digitsOnly.includes(n)) || groupedOwn.some((g) => h.includes(g))) pdfMasked = false;
    const ownSide = rc.direction === 'in' ? rc.toNumber : rc.fromNumber;
    if (ownSide && /^[0-9]{10}$/.test(ownSide) && !h.includes('••••' + ownSide.slice(-4))) pdfMasked = false;
    const balances = [rc.fromBalanceAfterCents, rc.toBalanceAfterCents].filter((b) => typeof b === 'number' && b !== rc.amountCents);
    if (balances.some((b) => h.includes(core.formatCOP(b))) || h.includes(t('receipt.balanceAfter'))
      || h.includes(t('receipt.balanceAfterFrom')) || h.includes(t('receipt.balanceAfterTo'))) pdfNoBalance = false;
    if (!h.includes(t('receipt.simulation')) || !h.includes(rc.code)) pdfNote = false;
  }
}
ok(pdfOk, 'los 7 comprobantes de Laura se leen con get_receipt');
ok(pdfMasked, 'el PDF NO trae el número completo de las cuentas propias (ni en grupos): solo ••••1234');
ok(pdfNoBalance, 'el PDF NO trae ningún saldo después');
ok(pdfNote, 'el PDF trae el código y el aviso de simulación en los dos idiomas');
const own3 = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: c3 })).data);
ok(own3 && own3.direction === 'both' && own3.fromBalanceAfterCents !== null && own3.toBalanceAfterCents !== null,
  'B-3: entre cuentas propias el servidor da los dos saldos (la pantalla muestra origen y destino)');
const toPedroPdf = receiptPdfHtml(money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: c2 })).data), tEs, 'es');
ok(toPedroPdf.includes('Laura Gómez Díaz') && toPedroPdf.includes('Pedro R. M.') && toPedroPdf.includes(core.maskNumber(pedro.acc.number))
  && !toPedroPdf.includes(pedro.acc.number) && toPedroPdf.includes('&lt;b&gt;Arriendo&lt;/b&gt;'),
  'nombre propio completo (prueba de pago), tercero enmascarado y descripción escapada');

await rpc(admin.id, 'admin_set_user_active', { p_user: laura.id, p_active: false, p_reason: 'Motivo de prueba' });
expectError(await movements(laura.id, { accountId: null, limit: 30, offset: 0 }), 'errors.userInactive', 'usuario inactivo (la app cierra la sesión con el aviso)');
await rpc(admin.id, 'admin_set_user_active', { p_user: laura.id, p_active: true, p_reason: 'Motivo de prueba' });
res = await movements(laura.id, { accountId: null, limit: 30, offset: 0 });
ok(!res.error && res.data.length === 8, 'reactivada: vuelve a ver su historial');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
