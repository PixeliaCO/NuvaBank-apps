// =============================================================
// Global Bank · movil-comun/tests/check-money-rpc.mjs  (Paso 7)
// Prueba de punta a punta de las operaciones de dinero de las apps, SIN
// celular: arma los argumentos EXACTOS que envía lib/api (moneyPayload.js)
// y llama a las funciones REALES de supabase/schema.sql en un PostgreSQL 17
// en memoria (PGlite), como el rol "authenticated" con la sesión de cada
// cliente (igual que PostgREST):
//  - lookup_account: titular enmascarado de otra persona, completo si es
//    propia, can_receive y "La cuenta no existe." para las del sistema;
//  - transfer, deposit y withdraw, incluido el REINTENTO con el mismo
//    p_request_id (duplicate = true, mismo comprobante, sin cobrar dos veces)
//    y el identificador reutilizado con otro monto;
//  - get_receipt: lado propio completo, el otro enmascarado; un tercero no
//    lo ve;
//  - los errores del servidor (saldo, límites por operación y diarios, banco
//    cerrado, consignaciones/retiros deshabilitados, cuentas bloqueadas,
//    destino inexistente o que no puede recibir, misma cuenta, usuario
//    inactivo, monto inválido) se traducen con lib/errors/table.json a una
//    clave que existe en es.json y en.json.
//
// Uso (Node 22.18+ o 23.6+, que leen TypeScript sin compilar):
//   cd supabase/tests && npm install   (solo la primera vez: trae PGlite)
//   node ../../movil-comun/tests/check-money-rpc.mjs   (o "npm run test:money" en android/ o ios/)
// =============================================================

import fs from 'node:fs';
import { esquemaCompleto } from '../../supabase/esquema.mjs';

const here = (p) => new URL(p, import.meta.url);
const pglitePath = here('../../supabase/tests/node_modules/@electric-sql/pglite/dist/index.js');
if (!fs.existsSync(pglitePath)) {
  console.error('Falta PGlite: corre "npm install" en supabase/tests primero.');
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
const money = await import(here('../lib/api/moneyPayload.js').href);
const login = await import(here('../lib/api/loginLookup.js').href);
const core = await import(here('../lib/accounts/core.js').href);
const { resolveMessage } = await import(here('../lib/errors/resolve.js').href);
const table = JSON.parse(fs.readFileSync(here('../lib/errors/table.json'), 'utf8'));
const es = JSON.parse(fs.readFileSync(here('../locales/es.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(here('../locales/en.json'), 'utf8'));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘', m); } };

// ---------- Base en memoria con lo mínimo de Supabase (igual que supabase/tests) ----------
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
console.log('✔ esquema cargado\n');

// ---------- Clientes de prueba (registrados como lo hace la app) ----------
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
const ana = await register('ana@correo.co', person({ username: 'AnaLopez2026', firstName: 'Ana', lastName: 'López', docNumber: '1020304052', email: 'ana@correo.co' }));
const admin = await register('admin@correo.co', person({ username: 'JefeBanco2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020304053', email: 'admin@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
ok(laura.acc && pedro.acc && ana.acc, 'tres clientes registrados con su cuenta principal');

// ---------- Llamadas como lo hace supabase.rpc (rol authenticated + sesión) ----------
const TYPES = {
  p_from: 'uuid', p_to_number: 'text', p_amount: 'numeric', p_description: 'text', p_request_id: 'uuid',
  p_account: 'uuid', p_number: 'text', p_code: 'text', p_status: 'text', p_active: 'boolean', p_user: 'uuid', p: 'jsonb',
  p_alias: 'text', p_id: 'uuid', p_reason: 'text', p_type: 'text', p_category: 'text',
  p_full_name: 'text', p_doc_number: 'text', p_doc_type: 'text',
};
TYPES.p_code = 'text';
TYPES.p_reference = 'text';
/** Llama public.fn(args con nombre) como el usuario uid. Devuelve { data } o { error } (mensaje del servidor). */
async function rpc(uid, fn, args) {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}::${TYPES[k]}`).join(', ')}) as r`;
  // JSON → parámetros (PostgREST convierte igual: número → numeric, objeto → jsonb)
  const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const r = (await db.query(sql, values)).rows[0].r;
    await db.exec('commit');
    return { data: r };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message };
  }
}
/** Función que devuelve filas (como supabase.rpc: un arreglo de objetos). */
async function rpcRows(uid, fn) {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const r = (await db.query(`select coalesce(json_agg(x), '[]'::json) as r from public.${fn}() x`)).rows[0].r;
    await db.exec('commit');
    return { data: r };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message };
  }
}
const balance = async (accId) => Number((await db.query(`select balance from accounts where id = $1`, [accId])).rows[0].balance);
const setSettings = (p) => rpc(admin.id, 'admin_update_settings', { p });
// Migración 21: por defecto se exige destinatario inscrito y withdraw/deposit directos
// están cerrados. Estas pruebas cubren las reglas de esas RPC, así que corren con
// los dos interruptores abiertos; el bloque de la 21 (al final) prueba los valores por defecto.
await db.query(`update settings set require_beneficiary = false, direct_cash_enabled = true where id = 1`);
const reqId = () => crypto.randomUUID();

/** El error del servidor se traduce a la clave esperada, que existe en los dos idiomas. */
const flat = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
function expectError(res, key, label) {
  const found = res.error ? resolveMessage(table, res.error) : null;
  const exists = found && typeof flat(es, found.key) === 'string' && typeof flat(en, found.key) === 'string';
  ok(!!res.error && found?.key === key && exists,
    `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
  return found;
}

// Fondos iniciales: el administrador abona 1.000.000 a Laura
const credit = await rpc(admin.id, 'admin_credit', { p_account: laura.acc.id, p_amount: 1000000, p_description: null, p_request_id: reqId() });
ok(!credit.error && (await balance(laura.acc.id)) === 1000000, 'abono inicial de $ 1.000.000 a Laura');

// ---------------------------------------------------------------------
console.log('\nlookup_account (titular enmascarado antes de pagar)');
let r = await rpc(laura.id, 'lookup_account', { p_number: core.normalizeAccountNumber(core.groupNumber(pedro.acc.number)) });
let look = money.parseLookup(r.data);
ok(look && look.holder === 'Pedro R. M.' && look.own === false && look.canReceive === true && look.number === pedro.acc.number,
  `cuenta de otra persona: titular enmascarado "${look?.holder}", own = false, can_receive = true`);
r = await rpc(laura.id, 'lookup_account', { p_number: laura.acc.number });
look = money.parseLookup(r.data);
ok(look && look.own === true && look.holder === 'Laura Gómez Díaz', 'cuenta propia: nombre completo y own = true');
expectError(await rpc(laura.id, 'lookup_account', { p_number: '0000000001' }), 'errors.accountMissing', 'cuenta del sistema (Caja)');
expectError(await rpc(laura.id, 'lookup_account', { p_number: '4999999999' }), 'errors.accountMissing', 'cuenta inexistente');
expectError(await rpc(laura.id, 'lookup_account', { p_number: '12345' }), 'errors.accountNumberFormat', 'número incompleto');

// ---------------------------------------------------------------------
console.log('\ntransfer (con idempotencia)');
const t1 = { fromId: laura.acc.id, toNumber: core.groupNumber(pedro.acc.number), cents: core.parseAmountInput('250.000'), description: '  Arriendo  ', requestId: reqId() };
const t1Args = money.transferArgs(t1);
ok(t1Args.p_to_number === pedro.acc.number && t1Args.p_amount === 250000 && t1Args.p_description === 'Arriendo',
  'argumentos: número sin espacios, monto en pesos (250000) y descripción sin espacios en los extremos');
r = await rpc(laura.id, 'transfer', t1Args);
const op1 = money.parseOperationResult(r.data);
ok(op1 && op1.duplicate === false && core.isReceiptCode(op1.receiptCode), `transferencia hecha: ${op1?.receiptCode}`);
ok((await balance(laura.acc.id)) === 750000 && (await balance(pedro.acc.id)) === 250000, 'saldos: Laura $ 750.000 · Pedro $ 250.000');

// Reintento (p. ej. tras un corte de red) con el MISMO p_request_id
r = await rpc(laura.id, 'transfer', money.transferArgs(t1));
const op1b = money.parseOperationResult(r.data);
ok(op1b && op1b.duplicate === true && op1b.receiptCode === op1.receiptCode, 'reintento con el mismo p_request_id: duplicate = true y el MISMO comprobante');
ok((await balance(laura.acc.id)) === 750000 && (await balance(pedro.acc.id)) === 250000, 'el reintento NO cobró dos veces');
expectError(await rpc(laura.id, 'transfer', money.transferArgs({ ...t1, cents: 100000 })), 'errors.requestIdReused',
  'mismo p_request_id con otro monto');

// ---------------------------------------------------------------------
console.log('\nget_receipt (lado propio completo, el otro enmascarado)');
r = await rpc(laura.id, 'get_receipt', { p_code: op1.receiptCode.toLowerCase() });
let rc = money.parseReceipt(r.data);
ok(rc && rc.kind === 'transferencia' && rc.direction === 'out' && rc.amountCents === 25000000 && rc.description === 'Arriendo',
  'quien envía: tipo, sentido "out", monto y descripción');
ok(rc.fromNumber === laura.acc.number && rc.fromName === 'Laura Gómez Díaz' && rc.fromBalanceAfterCents === 75000000,
  'su lado completo: número, nombre y saldo después');
ok(rc.toNumber === '••••' + pedro.acc.number.slice(-4) && rc.toName === 'Pedro R. M.' && rc.toBalanceAfterCents === null,
  `el otro lado enmascarado: ${rc.toNumber} · ${rc.toName}, sin su saldo`);
ok(!Number.isNaN(new Date(rc.createdAt).getTime()), 'fecha ISO válida (se muestra en la hora local con zona)');
r = await rpc(pedro.id, 'get_receipt', { p_code: op1.receiptCode });
rc = money.parseReceipt(r.data);
ok(rc && rc.direction === 'in' && rc.fromNumber === '••••' + laura.acc.number.slice(-4) && rc.fromName === 'Laura G. D.'
  && rc.toNumber === pedro.acc.number && rc.toBalanceAfterCents === 25000000, 'quien recibe: sentido "in", el que envía enmascarado');
expectError(await rpc(ana.id, 'get_receipt', { p_code: op1.receiptCode }), 'errors.receiptNotFound', 'un tercero NO ve el comprobante');

// ---------------------------------------------------------------------
console.log('\nErrores de transfer');
const tr = (extra) => money.transferArgs({ ...t1, requestId: reqId(), description: null, ...extra });
expectError(await rpc(laura.id, 'transfer', tr({ cents: 90000000 })), 'errors.insufficientFunds', 'saldo insuficiente ($ 900.000 con $ 750.000)');
let f = expectError(await rpc(laura.id, 'transfer', tr({ cents: 600000000 })), 'errors.limitTransfer', 'límite por transferencia');
ok(f?.params.limit === 'COP 5.000.000', `el límite llega como parámetro: ${f?.params.limit}`);
expectError(await rpc(laura.id, 'transfer', tr({ toNumber: laura.acc.number })), 'errors.sameAccount', 'a la misma cuenta');
expectError(await rpc(laura.id, 'transfer', tr({ toNumber: '4999999999' })), 'errors.destMissing', 'destino inexistente');
expectError(await rpc(laura.id, 'transfer', tr({ toNumber: '0000000002' })), 'errors.destMissing', 'destino del sistema (Tesorería)');
expectError(await rpc(laura.id, 'transfer', tr({ fromId: pedro.acc.id, toNumber: ana.acc.number })), 'errors.sourceInvalid', 'origen que no es suyo');
expectError(await rpc(laura.id, 'transfer', { ...tr({}), p_amount: 0 }), 'errors.amountPositive', 'monto cero (la app no lo envía)');
expectError(await rpc(laura.id, 'transfer', { ...tr({}), p_amount: 10.555 }), 'errors.amountDecimals', 'monto con 3 decimales (la app no lo envía)');

// Límite diario: máximo por transferencia 200.000 y diario 300.000 (ya envió 250.000 hoy)
ok(!(await setSettings({ max_transfer: 200000, daily_transfer_limit: 300000 })).error, 'el admin baja los límites de transferencia');
f = expectError(await rpc(laura.id, 'transfer', tr({ cents: 10000000 })), 'errors.dailyTransfer', 'límite diario de transferencias');
ok(f?.params.limit === 'COP 300.000' && f?.params.available === 'COP 50.000', `parámetros: límite ${f?.params.limit}, disponible ${f?.params.available}`);

// V2.5.0 (25, A2): entre cuentas propias no hay máximo por transferencia ni límite diario
const opened = await rpc(laura.id, 'open_account', { p_type: 'ahorros', p_alias: 'Ahorro propio', p_category: null, p_request_id: reqId() });
const laura2 = opened.data;
ok(!opened.error && laura2?.number, 'Laura abre una segunda cuenta para probar transferencias entre propias ' + (opened.error ?? ''));
const before2 = laura2?.id ? await balance(laura2.id) : NaN;
r = await rpc(laura.id, 'transfer', tr({ toNumber: laura2?.number, cents: 40000000 }));
ok(!r.error && r.data?.receipt_code && (await balance(laura2.id)) === before2 + 400000,
  'A2: $ 400.000 entre cuentas propias pasan aunque superan el máximo ($ 200.000) y el diario ($ 300.000) ' + (r.error ?? ''));
f = expectError(await rpc(laura.id, 'transfer', tr({ cents: 10000000 })), 'errors.dailyTransfer', 'A2: a otra persona el límite diario sigue');
ok(f?.params.available === 'COP 50.000', `A2: la transferencia entre propias no sumó en el límite diario (disponible ${f?.params.available})`);
expectError(await rpc(laura.id, 'transfer', tr({ toNumber: laura2?.number, cents: 999999900 })), 'errors.insufficientFunds',
  'A2: entre propias el saldo sí se revisa');
r = await rpc(laura.id, 'transfer', tr({ fromId: laura2?.id, toNumber: laura.acc.number, cents: 40000000 }));
ok(!r.error, 'A2: Laura devuelve los $ 400.000 a su cuenta principal');
ok(!!es.money.ownNoLimits && !!en.money.ownNoLimits, 'A2: la app tiene el texto "sin límites entre tus cuentas" en los dos idiomas');
ok(/medianoche, hora de Colombia/.test(es.errors.dailyTransfer) && /midnight, Colombia time/.test(en.errors.dailyTransfer),
  'A12: el texto del límite diario dice que se reinicia a medianoche, hora de Colombia');
await setSettings({ daily_transfer_limit: 10000000, max_transfer: 5000000 });

// Cuentas bloqueadas y usuario inactivo
await rpc(admin.id, 'admin_set_account_status', { p_account: pedro.acc.id, p_status: 'bloqueada', p_reason: 'Motivo de prueba' });
look = money.parseLookup((await rpc(laura.id, 'lookup_account', { p_number: pedro.acc.number })).data);
ok(look && look.canReceive === false, 'lookup_account: destino bloqueado → can_receive = false (la app no deja continuar)');
expectError(await rpc(laura.id, 'transfer', tr({})), 'errors.destCannotReceive', 'destino bloqueado');
await rpc(admin.id, 'admin_set_account_status', { p_account: pedro.acc.id, p_status: 'activa', p_reason: 'Motivo de prueba' });
await rpc(admin.id, 'admin_set_account_status', { p_account: laura.acc.id, p_status: 'bloqueada', p_reason: 'Motivo de prueba' });
expectError(await rpc(laura.id, 'transfer', tr({})), 'errors.sourceBlocked', 'origen bloqueado');
expectError(await rpc(laura.id, 'deposit', money.cashArgs({ accountId: laura.acc.id, cents: 100000, description: null, requestId: reqId() })),
  'errors.accountBlocked', 'consignar en una cuenta bloqueada');
expectError(await rpc(laura.id, 'withdraw', money.cashArgs({ accountId: laura.acc.id, cents: 100000, description: null, requestId: reqId() })),
  'errors.accountBlocked', 'retirar de una cuenta bloqueada');
await rpc(admin.id, 'admin_set_account_status', { p_account: laura.acc.id, p_status: 'activa', p_reason: 'Motivo de prueba' });
await rpc(admin.id, 'admin_set_user_active', { p_user: pedro.id, p_active: false, p_reason: 'Motivo de prueba' });
expectError(await rpc(laura.id, 'transfer', tr({})), 'errors.destCannotReceive', 'destino de un usuario inactivo');
expectError(await rpc(pedro.id, 'transfer', money.transferArgs({ fromId: pedro.acc.id, toNumber: laura.acc.number, cents: 100, description: null, requestId: reqId() })),
  'errors.userInactive', 'usuario inactivo (la app cierra la sesión con BankProvider.handleError)');
await rpc(admin.id, 'admin_set_user_active', { p_user: pedro.id, p_active: true, p_reason: 'Motivo de prueba' });

// ---------------------------------------------------------------------
console.log('\ndeposit y withdraw (con idempotencia)');
const d1 = { accountId: laura.acc.id, cents: core.parseAmountInput('100.000'), description: '', requestId: reqId() };
const d1Args = money.cashArgs(d1);
ok(d1Args.p_description === null && d1Args.p_amount === 100000, 'argumentos: sin descripción → null (el servidor pone "Consignación simulada")');
r = await rpc(laura.id, 'deposit', d1Args);
const dep = money.parseOperationResult(r.data);
ok(dep && !dep.duplicate && (await balance(laura.acc.id)) === 850000, 'consignación de $ 100.000: saldo $ 850.000');
r = await rpc(laura.id, 'deposit', money.cashArgs(d1));
ok(money.parseOperationResult(r.data)?.duplicate === true && (await balance(laura.acc.id)) === 850000, 'reintento: duplicate = true y no consigna dos veces');
rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: dep.receiptCode })).data);
ok(rc && rc.kind === 'consignacion' && rc.direction === 'in' && rc.fromNumber === null && rc.fromName === 'Caja Global Bank (efectivo)'
  && rc.description === 'Consignación simulada' && rc.toNumber === laura.acc.number,
  'comprobante: la Caja sin número y descripción por defecto (la app las traduce)');

const w1 = { accountId: laura.acc.id, cents: core.parseAmountInput('50000'), description: 'Efectivo', requestId: reqId() };
r = await rpc(laura.id, 'withdraw', money.cashArgs(w1));
const wd = money.parseOperationResult(r.data);
ok(wd && !wd.duplicate && (await balance(laura.acc.id)) === 800000, 'retiro de $ 50.000: saldo $ 800.000');
r = await rpc(laura.id, 'withdraw', money.cashArgs(w1));
ok(money.parseOperationResult(r.data)?.receiptCode === wd.receiptCode && (await balance(laura.acc.id)) === 800000, 'reintento del retiro: mismo comprobante, sin cobrar dos veces');
rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: wd.receiptCode })).data);
ok(rc && rc.kind === 'retiro' && rc.direction === 'out' && rc.toNumber === null && rc.fromBalanceAfterCents === 80000000, 'comprobante del retiro');

const cash = (fn, extra) => rpc(laura.id, fn, money.cashArgs({ accountId: laura.acc.id, cents: 100000, description: null, requestId: reqId(), ...extra }));
expectError(await cash('withdraw', { cents: 90000000 }), 'errors.insufficientFunds', 'retiro con saldo insuficiente');
f = expectError(await cash('withdraw', { cents: 200000000 }), 'errors.limitWithdraw', 'límite por retiro');
ok(f?.params.limit === 'COP 1.000.000', `parámetro del límite: ${f?.params.limit}`);
expectError(await cash('deposit', { cents: 200000000 }), 'errors.limitDeposit', 'límite por consignación');
expectError(await cash('deposit', { accountId: pedro.acc.id }), 'errors.accountInvalid', 'consignar en una cuenta ajena');
await setSettings({ max_deposit: 100000, daily_deposit_limit: 150000 });
f = expectError(await cash('deposit', { cents: 10000000 }), 'errors.dailyDeposit', 'límite diario de consignaciones');
ok(f?.params.available === 'COP 50.000', `disponible hoy: ${f?.params.available}`);
await setSettings({ max_withdraw: 60000, daily_withdraw_limit: 60000 });
expectError(await cash('withdraw', { cents: 2000000 }), 'errors.dailyWithdraw', 'límite diario de retiros');
await setSettings({ max_deposit: 1000000, daily_deposit_limit: 5000000, daily_withdraw_limit: 3000000, max_withdraw: 1000000 });

// ---------------------------------------------------------------------
console.log('\nBanco cerrado y operaciones deshabilitadas (desde el panel)');
await setSettings({ deposits_enabled: false, withdrawals_enabled: false });
expectError(await cash('deposit', {}), 'errors.depositDisabled', 'consignaciones deshabilitadas');
expectError(await cash('withdraw', {}), 'errors.withdrawDisabled', 'retiros deshabilitados');
await setSettings({ deposits_enabled: true, withdrawals_enabled: true, bank_open: false });
expectError(await rpc(laura.id, 'transfer', tr({})), 'errors.bankClosed', 'transferir con el banco cerrado');
expectError(await cash('deposit', {}), 'errors.bankClosed', 'consignar con el banco cerrado');
expectError(await cash('withdraw', {}), 'errors.bankClosed', 'retirar con el banco cerrado');
await setSettings({ bank_open: true });
r = await rpc(laura.id, 'transfer', tr({ cents: 1000000 }));
ok(!!money.parseOperationResult(r.data), 'al reabrir el banco, la transferencia funciona');

// ---------------------------------------------------------------------
console.log('\nReglas de la V2.4.3 (migración 14)');
// L-1: el mismo p_request_id con OTRO destino se rechaza y no mueve dinero
r = await rpc(laura.id, 'transfer', money.transferArgs({ ...t1, toNumber: ana.acc.number }));
expectError(r, 'errors.requestIdReused', 'L-1: mismo p_request_id con otro destino');
ok((await balance(ana.acc.id)) === 0, 'L-1: no movió dinero');
// L-2: la descripción de más de 160 se rechaza (la app avisa antes con descriptionError)
r = await rpc(laura.id, 'transfer', { ...tr({ cents: 100 }), p_description: 'x'.repeat(161) });
expectError(r, 'errors.moneyDescriptionTooLong', 'L-2: descripción de 161 caracteres');
r = await rpc(laura.id, 'transfer', { ...tr({ cents: 100 }), p_description: 'x'.repeat(160) });
rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: money.parseOperationResult(r.data).receiptCode })).data);
ok(rc.description.length === 160, 'L-2: 160 caracteres sí se aceptan');

// Migración 18: destinatarios inscritos y tope a cuentas no inscritas
console.log('\nDestinatarios inscritos (migración 18)');
let bn = await rpc(laura.id, 'add_beneficiary', { p_number: core.normalizeAccountNumber(core.groupNumber(ana.acc.number)), p_alias: ' Ana  arriendo ' });
const benef = money.parseBeneficiary(bn.data);
ok(benef && benef.number === ana.acc.number && benef.holder === 'Ana L.' && benef.alias === 'Ana arriendo' && !benef.duplicate,
  'add_beneficiary: número completo, titular enmascarado y alias limpio (' + JSON.stringify(benef && { holder: benef.holder, alias: benef.alias }) + ')');
ok(benef && !money.isTrustedBeneficiary(benef) && money.isTrustedBeneficiary(benef, Date.parse(benef.trustedAt) + 1),
  'recién inscrita: todavía con tope (isTrustedBeneficiary false; true después de trusted_at)');
const list = ((await rpcRows(laura.id, 'my_beneficiaries')).data ?? []).map(money.parseBeneficiary);
ok(list.length === 1 && list[0].id === benef.id, 'my_beneficiaries devuelve el destinatario inscrito');
// V2.5.0 (25, T8): inscribir otra vez la misma cuenta → duplicate con can_receive null (la app lo tolera)
bn = await rpc(laura.id, 'add_beneficiary', { p_number: ana.acc.number, p_alias: null });
const again = money.parseBeneficiary(bn.data);
ok(!bn.error && bn.data?.can_receive === null && again?.duplicate === true && again.id === benef.id && again.canReceive === true,
  'T8: add_beneficiary duplicado devuelve can_receive null y la app lo lee como "puede" (decide transfer)');
expectError(await rpc(laura.id, 'add_beneficiary', { p_number: laura.acc.number, p_alias: null }), 'errors.beneficiaryOwn', 'inscribir una cuenta propia');
expectError(await rpc(laura.id, 'add_beneficiary', { p_number: ana.acc.number, p_alias: 'x'.repeat(41) }), 'errors.aliasTooLong', 'alias de más de 40');
ok(!(await setSettings({ new_beneficiary_daily_limit: 1000 })).error, 'el admin baja el tope a cuentas no inscritas a $ 1.000');
f = expectError(await rpc(laura.id, 'transfer', tr({ toNumber: ana.acc.number, cents: 500000 })), 'errors.newBeneficiaryCap', 'tope a cuenta recién inscrita');
ok(f && f.params.hours === '24' && f.params.limit === 'COP 1.000', 'el mensaje trae las horas y el tope (' + JSON.stringify(f && f.params) + ')');
await setSettings({ new_beneficiary_daily_limit: 500000 });
await rpc(laura.id, 'remove_beneficiary', { p_id: benef.id });
expectError(await rpc(laura.id, 'remove_beneficiary', { p_id: benef.id }), 'errors.beneficiaryMissing', 'eliminar un destinatario que ya no existe');

// L-5: límite de búsquedas de cuentas ajenas (30 en 10 minutos)
let lastLook = null;
for (let k = 0; k < 31; k++) lastLook = await rpc(laura.id, 'lookup_account', { p_number: pedro.acc.number });
expectError(lastLook, 'errors.lookupRateLimited', 'L-5: búsqueda 31 de cuentas ajenas');
ok(!!money.parseLookup((await rpc(laura.id, 'lookup_account', { p_number: laura.acc.number })).data),
  'L-5: la búsqueda de una cuenta propia sigue permitida');

// Migración 19: retiro sin tarjeta con código
console.log('\nRetiro sin tarjeta (migración 19)');
await rpc(admin.id, 'admin_credit', { p_account: ana.acc.id, p_amount: 300000, p_description: null, p_request_id: reqId() });
ok(money.cardlessAmountError(1500000) === 'errors.cardlessMin' && money.cardlessAmountError(2500000) === 'errors.cardlessMultiple'
  && money.cardlessAmountError(5000000) === null, 'la app avisa antes: mínimo $ 20.000 y múltiplos de $ 10.000 (cardlessAmountError)');
expectError(await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 25000, p_request_id: reqId() }), 'errors.cardlessMultipleOf', 'código por $ 25.000');
expectError(await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 10000, p_request_id: reqId() }), 'errors.cardlessMinAmount', 'código por $ 10.000');
const wReq = reqId();
const wc = money.parseWithdrawalCode((await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 50000, p_request_id: wReq })).data);
const balAna0 = await balance(ana.acc.id);
ok(wc && /^[0-9]{6}$/.test(wc.code) && wc.amountCents === 5000000 && wc.status === 'pendiente' && wc.receiptCode === null,
  'create_withdrawal_code: código de 6 dígitos, $ 50.000, pendiente y sin comprobante todavía (migración 23)');
const wcDup = money.parseWithdrawalCode((await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 50000, p_request_id: wReq })).data);
ok(wcDup && wcDup.duplicate && wcDup.id === wc.id && wcDup.code === null, 'reintento con el mismo id: mismo código pendiente, sin el número');
expectError(await rpc(ana.id, 'redeem_withdrawal_code', { p_code: '12345' }), 'errors.cardlessCodeFormat', 'cajero: código de 5 dígitos');
expectError(await rpc(ana.id, 'redeem_withdrawal_code', { p_code: wc.code === '999999' ? '999998' : '999999' }), 'errors.cardlessInvalid', 'cajero: código equivocado');
ok(await balance(ana.acc.id) === balAna0, 'generar el código no descuenta el dinero (migración 23)');
const red = (await rpc(ana.id, 'redeem_withdrawal_code', { p_code: wc.code })).data;
ok(red && Number(red.amount) === 50000 && core.isReceiptCode(red.receipt_code) && await balance(ana.acc.id) === balAna0 - 50000,
  'cajero: el código correcto entrega $ 50.000 y AHÍ se descuenta, con comprobante');
const rcW = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: red.receipt_code })).data);
ok(rcW && rcW.kind === 'retiro' && rcW.toName === 'Retiros sin tarjeta Global Bank' && rcW.description === 'Retiro sin tarjeta en cajero',
  'el comprobante es un retiro "Retiro sin tarjeta en cajero" hacia "Retiros sin tarjeta Global Bank"');
const wc2 = money.parseWithdrawalCode((await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 20000, p_request_id: reqId() })).data);
// 39: un solo código vigente a la vez (settings.withdrawal_max_active = 1)
expectError(await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 20000, p_request_id: reqId() }),
  'errors.cardlessOneActive', '39: otro código con uno vigente');
const balBeforeCancel = await balance(ana.acc.id);
const canc = (await rpc(ana.id, 'cancel_withdrawal_code', { p_id: wc2.id })).data;
ok(canc && canc.receipt_code === null && await balance(ana.acc.id) === balBeforeCancel, 'cancelar un código no mueve dinero (nunca se descontó)');
expectError(await rpc(ana.id, 'cancel_withdrawal_code', { p_id: wc2.id }), 'errors.cardlessNotActive', 'cancelar otra vez');
const wl = ((await rpcRows(ana.id, 'my_withdrawal_codes')).data ?? []).map(money.parseWithdrawalCode);
ok(wl.length === 2 && wl.every((w) => w.code === null) && wl.some((w) => w.status === 'cobrado' && w.receiptCode === red.receipt_code) && wl.some((w) => w.status === 'cancelado' && w.resolveReceipt === null),
  'my_withdrawal_codes: el cobrado y el cancelado, sin códigos');
// 39: con un máximo de 2 el mensaje trae el número y la traducción lo usa (patrón
// de table.json: antes era el texto fijo "Ya tienes 3…")
await db.query(`update settings set withdrawal_max_active = 2 where id = 1`);
const wcA = money.parseWithdrawalCode((await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 20000, p_request_id: reqId() })).data);
const wcB = money.parseWithdrawalCode((await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 20000, p_request_id: reqId() })).data);
const maxW = expectError(await rpc(ana.id, 'create_withdrawal_code', { p_account: ana.acc.id, p_amount: 20000, p_request_id: reqId() }),
  'errors.cardlessMaxActive', '39: un tercer código con 2 vigentes (máximo 2)');
ok(maxW?.params?.count === '2' && flat(en, 'errors.cardlessMaxActive').replace('%{count}', maxW.params.count).startsWith('You already have 2 active')
  && flat(es, 'errors.cardlessMaxActive').replace('%{count}', maxW.params.count).startsWith('Ya tienes 2 códigos'),
  'el máximo de códigos vigentes (2) llega en el mensaje traducido (es/en)');
for (const w of [wcA, wcB]) if (w) await rpc(ana.id, 'cancel_withdrawal_code', { p_id: w.id });
await db.query(`update settings set withdrawal_max_active = 1 where id = 1`);
// 38: el celular no se repite (mensaje del disparador, traducido)
ok(resolveMessage(table, 'Ese número de celular ya está en uso.')?.key === 'errors.phoneTaken'
  && resolveMessage(table, 'Demasiados intentos. Espera un minuto e inténtalo de nuevo.')?.key === 'errors.loginLockedOne',
  '38: "Ese número de celular ya está en uso." y el límite de registro_disponible tienen traducción');

// Migración 20: consignación con referencia
console.log('\nConsignación con referencia (migración 20)');
ok(money.cashDepositAmountError(500000) === 'errors.depositMin' && money.cashDepositAmountError(1050000) === 'errors.depositMultiple'
  && money.cashDepositAmountError(1100000) === null, 'la app avisa antes: mínimo $ 10.000 y múltiplos de $ 1.000 (cashDepositAmountError)');
expectError(await rpc(ana.id, 'create_deposit_reference', { p_account: ana.acc.id, p_amount: 10500, p_request_id: reqId() }), 'errors.depositMultipleOf', 'referencia por $ 10.500');
expectError(await rpc(ana.id, 'create_deposit_reference', { p_account: ana.acc.id, p_amount: 5000, p_request_id: reqId() }), 'errors.depositMinAmount', 'referencia por $ 5.000');
const dReq = reqId();
const dr = money.parseDepositReference((await rpc(ana.id, 'create_deposit_reference', { p_account: ana.acc.id, p_amount: 70000, p_request_id: dReq })).data);
ok(dr && /^[0-9]{8}$/.test(dr.reference) && dr.amountCents === 7000000 && dr.status === 'pendiente' && money.groupReference(dr.reference).length === 9,
  'create_deposit_reference: referencia de 8 dígitos por $ 70.000 (se muestra "1234 5678")');
const drDup = money.parseDepositReference((await rpc(ana.id, 'create_deposit_reference', { p_account: ana.acc.id, p_amount: 70000, p_request_id: dReq })).data);
ok(drDup && drDup.duplicate && drDup.reference === dr.reference, 'reintento con el mismo id: la misma referencia');
const balBeforeDep = await balance(ana.acc.id);
expectError(await rpc(ana.id, 'redeem_deposit_reference', { p_reference: '1234' }), 'errors.depositRefFormat', 'corresponsal: referencia incompleta');
expectError(await rpc(pedro.id, 'redeem_deposit_reference', { p_reference: dr.reference }), 'errors.depositRefInvalid', 'corresponsal: referencia de otro cliente');
// V2.14.0 (34): la consignación la confirma el banco (panel); el cliente ya no consigna solo
expectError(await rpc(ana.id, 'redeem_deposit_reference', { p_reference: dr.reference }), 'errors.depositBankConfirms', 'corresponsal: el cliente no consigna solo, lo confirma el banco');
const dep20 = money.parseOperationResult((await rpc(admin.id, 'admin_confirmar_consignacion', { p_reference: money.groupReference(dr.reference) })).data);
ok(dep20 && core.isReceiptCode(dep20.receiptCode) && await balance(ana.acc.id) === balBeforeDep + 70000, 'corresponsal: el banco confirma, el dinero entra y hay comprobante');
const rcDep = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: dep20.receiptCode })).data);
ok(rcDep && rcDep.kind === 'consignacion' && rcDep.direction === 'in', 'el comprobante es una consignación (entrada)');
const depAgain = (await rpc(ana.id, 'redeem_deposit_reference', { p_reference: dr.reference })).data;
ok(depAgain && depAgain.duplicate === true && depAgain.receipt_code === dep20.receiptCode, 'reintento de la misma referencia: mismo comprobante (duplicate), no suma dos veces');
const dr2 = money.parseDepositReference((await rpc(ana.id, 'create_deposit_reference', { p_account: ana.acc.id, p_amount: 10000, p_request_id: reqId() })).data);
ok(!(await rpc(ana.id, 'cancel_deposit_reference', { p_id: dr2.id })).error, 'cancelar una referencia vigente');
expectError(await rpc(ana.id, 'cancel_deposit_reference', { p_id: dr2.id }), 'errors.depositRefNotActive', 'cancelarla otra vez');
const dl = ((await rpcRows(ana.id, 'my_deposit_references')).data ?? []).map(money.parseDepositReference);
ok(dl.length === 2 && dl.some((d) => d.status === 'consignado' && d.receiptCode === dep20.receiptCode) && dl.some((d) => d.status === 'cancelado'),
  'my_deposit_references: la consignada (con comprobante) y la cancelada');

// Migración 21: destinatario obligatorio y ventanilla cerrada (valores por defecto)
console.log('\nDestinatario obligatorio y ventanilla cerrada (migración 21)');
ok(!(await setSettings({ require_beneficiary: true, direct_cash_enabled: false })).error, 'el admin deja los valores por defecto de la 21');
expectError(await rpc(pedro.id, 'transfer', money.transferArgs({ fromId: pedro.acc.id, toNumber: ana.acc.number, cents: 100, description: null, requestId: reqId() })),
  'errors.beneficiaryRequired', 'transferir a otra persona sin inscribirla');
expectError(await rpc(ana.id, 'withdraw', money.cashArgs({ accountId: ana.acc.id, cents: 1000000, description: null, requestId: reqId() })),
  'errors.directWithdrawClosed', 'withdraw directo cerrado');
expectError(await rpc(ana.id, 'deposit', money.cashArgs({ accountId: ana.acc.id, cents: 1000000, description: null, requestId: reqId() })),
  'errors.directDepositClosed', 'deposit directo cerrado');

// ---------------------------------------------------------------------
// V2.5.0 (25, A4): inicio de sesión con login_lookup (como anónimo, igual que la app)
console.log('\nInicio de sesión con login_lookup (migración 25)');
const anonCall = async (fn, u, p) => {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '', true); set local role anon;`);
    const out = (await db.query(`select public.${fn}($1, $2) as r`, [u, p])).rows[0].r;
    await db.exec('commit');
    return out;
  } catch (e) { await db.exec('rollback'); throw e; }
};
const lookupLogin = async (u, p) => login.parseLoginLookup(await anonCall('login_lookup', shared.normUsername(u), p));
await db.query(`update auth.users set encrypted_password = extensions.crypt('ClaveSegura2026', extensions.gen_salt('bf', 10)) where id = any($1)`,
  [[laura.id, pedro.id]]);
let lg = await lookupLogin('laura.gomez', 'ClaveSegura2026');
ok(lg.status === 'invalid', 'usuario con forma inválida → invalid');
lg = await lookupLogin(' lauragomez2026 ', 'ClaveSegura2026');
ok(lg.status === 'ok' && lg.email === 'laura@correo.co' && login.loginLookupError(lg) === null,
  'ok: devuelve el correo (sin distinguir mayúsculas) y la app sigue con signInWithPassword');
lg = await lookupLogin('LauraGomez2026', 'otraClave1');
ok(lg.status === 'invalid' && login.loginLookupError(lg)?.key === 'errors.invalidCredentials', 'invalid: contraseña mala → el mensaje genérico');
const ghost = await lookupLogin('NoExiste2026', 'otraClave1');
ok(ghost.status === 'invalid' && login.loginLookupError(ghost)?.key === 'errors.invalidCredentials',
  'invalid: usuario que no existe → el MISMO mensaje genérico');
for (let k = 0; k < 4; k++) await lookupLogin('NoExiste2026', 'otraClave1');
lg = await lookupLogin('NoExiste2026', 'otraClave1');
const le = login.loginLookupError(lg);
ok(lg.status === 'locked' && lg.retryAfterSeconds > 840 && lg.retryAfterSeconds <= 900 && le?.key === 'errors.loginLocked' && le.params.minutes === '15',
  `locked: con 5 fallos, también para un usuario que no existe (no revela nada): ${JSON.stringify(lg)} → ${le?.key} ${JSON.stringify(le?.params)}`);
ok(es.errors.loginLocked.replace('%{minutes}', '15') === 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.',
  'locked: texto "Demasiados intentos. Espera N minutos e inténtalo de nuevo."');
ok(login.loginLookupError({ status: 'locked', retryAfterSeconds: 61 })?.params.minutes === '2'
  && login.loginLookupError({ status: 'locked', retryAfterSeconds: 60 })?.key === 'errors.loginLockedOne'
  && login.loginLookupError({ status: 'locked', retryAfterSeconds: 1 })?.key === 'errors.loginLockedOne'
  && login.loginLookupError({ status: 'locked', retryAfterSeconds: null })?.key === 'errors.rateLimit',
  'locked: los minutos se redondean hacia arriba (61 s → 2; 60 s y 1 s → 1 minuto; sin segundos → "unos minutos")');
await rpc(admin.id, 'admin_set_user_active', { p_user: pedro.id, p_active: false, p_reason: 'Motivo de prueba' });
lg = await lookupLogin('PedroRuiz2026', 'ClaveSegura2026');
ok(lg.status === 'inactive' && login.loginLookupError(lg)?.key === 'errors.userInactive', 'inactive: contraseña correcta y usuario inactivo');
lg = await lookupLogin('PedroRuiz2026', 'otraClave1');
ok(lg.status === 'invalid', 'inactive solo con la contraseña correcta: con una mala → invalid');
await rpc(admin.id, 'admin_set_user_active', { p_user: pedro.id, p_active: true, p_reason: 'Motivo de prueba' });
ok(await anonCall('login_email_for_username', 'LauraGomez2026', 'ClaveSegura2026') === 'laura@correo.co',
  'respaldo: login_email_for_username sigue igual (la app la usa si el servidor no tiene la 25)');
ok(login.parseLoginLookup(null).status === 'invalid' && login.parseLoginLookup({ status: 'ok' }).status === 'invalid'
  && login.parseLoginLookup({ status: 'raro', email: 'x@y.co' }).status === 'invalid' && login.parseLoginLookup([]).status === 'invalid',
  'respuestas desconocidas o sin correo → invalid (nunca deja entrar)');
ok(login.isMissingFunction({ code: 'PGRST202' }) && login.isMissingFunction({ code: '42883' }) && !login.isMissingFunction({ code: 'P0001' })
  && !login.isMissingFunction(null), 'isMissingFunction: PGRST202 y 42883 activan el respaldo; otros errores no');

// V2.5.0 (25, A1): el cliente ya no cambia su nombre
expectError(await rpc(laura.id, 'update_my_profile', { p_full_name: 'Otra Persona Distinta', p_doc_number: null, p_doc_type: null }),
  'errors.nameChangeAdmin', 'A1: cambiar el nombre desde la app');

// ---------------------------------------------------------------------
// V2.9.0 (29) · Monedas: un cliente de EE. UU. opera en USD (con centavos)
console.log('\nmonedas (USD con centavos, formato ISO)');
// Como el resto de las pruebas de transfer: sin exigir destinatario inscrito (lo prueba el bloque de la 21)
await db.query(`update settings set require_beneficiary = false where id = 1`);
const usPerson = (extra) => person({
  citizenship: 'US', country: 'US', docType: 'PASAPORTE', phone: '(202) 555-0123',
  address: '100 Main Street Apt 4', city: 'Miami', region: 'Florida', postalCode: '33101',
  annualIncome: 'USD_50K_100K', ...extra,
});
const john = await register('john@mail.us', usPerson({ username: 'JohnSmith2026', firstName: 'John', lastName: 'Smith', docNumber: 'b12345678', email: 'john@mail.us' }));
const mary = await register('mary@mail.us', usPerson({ username: 'MarySmith2026', firstName: 'Mary', lastName: 'Smith', docNumber: 'c12345678', email: 'mary@mail.us' }));
const curOfAcc = async (id) => (await db.query(`select currency from accounts where id = $1`, [id])).rows[0].currency;
ok(await curOfAcc(john.acc.id) === 'USD' && await curOfAcc(mary.acc.id) === 'USD' && await curOfAcc(laura.acc.id) === 'COP',
  'la cuenta de un cliente de EE. UU. se abre en USD; la de Colombia, en COP');
r = await rpc(admin.id, 'admin_credit', { p_account: john.acc.id, p_amount: 1000.5, p_description: null, p_request_id: reqId() });
ok(!r.error && (await balance(john.acc.id)) === 1000.5, 'abono de USD 1.000,50 (con centavos) a John');
// El cliente escribe "125,75" (español): la app lo lee como USD 125,75 y lo envía con centavos
const usdCents = core.parseAmountInput(core.amountInputChange('', '125,75', 'USD', 'es').digits, 'USD', 'es');
const tUsd = money.transferArgs({ fromId: john.acc.id, toNumber: mary.acc.number, cents: usdCents, description: null, requestId: reqId() });
ok(usdCents === 12575 && tUsd.p_amount === 125.75, `monto escrito en USD: 12575 centavos → p_amount ${tUsd.p_amount}`);
r = await rpc(john.id, 'transfer', tUsd);
const opUsd = money.parseOperationResult(r.data);
ok(opUsd && (await balance(john.acc.id)) === 874.75 && (await balance(mary.acc.id)) === 125.75,
  `transferencia en USD con centavos: John USD 874,75 · Mary USD 125,75${r.error ? ' — ' + r.error : ''}`);
r = await rpc(john.id, 'get_receipt', { p_code: opUsd?.receiptCode ?? '' });
const recUsd = money.parseReceipt(r.data);
ok(recUsd && recUsd.currency === 'USD' && recUsd.amountCents === 12575 && recUsd.fx === null
  && core.formatMoney(recUsd.amountCents, recUsd.currency, 'es') === 'USD 125,75'
  && core.formatMoney(recUsd.amountCents, recUsd.currency, 'en') === 'USD 125.75',
  'comprobante en USD: currency USD, sin cambio de moneda y "USD 125,75" / "USD 125.75"');
r = await rpc(laura.id, 'get_receipt', { p_code: op1?.receiptCode ?? '' });
ok(money.parseReceipt(r.data)?.currency === 'COP', 'un comprobante en pesos trae currency COP');
// COP no admite centavos: el servidor lo rechaza con su mensaje (la app ni siquiera lo arma)
expectError(await rpc(laura.id, 'transfer', { p_from: laura.acc.id, p_to_number: pedro.acc.number, p_amount: 100.5, p_description: null, p_request_id: reqId() }),
  'errors.copNoDecimals', 'COP con centavos');
ok(core.parseAmountInput('100,5', 'COP') === null && core.amountError('100,5') === 'money.amountInvalid', 'la app no acepta centavos en COP');
// Entre monedas: transfer lo rechaza y manda a la transferencia con cambio (8.2)
expectError(await rpc(john.id, 'transfer', { p_from: john.acc.id, p_to_number: pedro.acc.number, p_amount: 10, p_description: null, p_request_id: reqId() }),
  'errors.transferUseFx', 'transfer de USD a una cuenta en COP');
// Límites en USD (country_settings) que la app lee para informar
const usRow = (await db.query(`select max_transfer, daily_transfer_limit, min_withdraw, withdraw_step, min_deposit from country_settings where country = 'US'`)).rows[0];
ok(Number(usRow.max_transfer) === 2000 && Number(usRow.min_withdraw) === 20 && Number(usRow.withdraw_step) === 20 && Number(usRow.min_deposit) === 10,
  'country_settings de EE. UU. (demostración): máx. USD 2.000, retiro desde USD 20 en múltiplos de 20, consignación desde USD 10');
const fmtEs = (c, cur) => core.formatMoney(c, cur, 'es');
ok(money.cashAmountIssue('retiro', 3000, 'USD', { minWithdrawCents: 2000, withdrawStepCents: 2000 }, fmtEs)?.params?.amount === 'USD 20,00'
  && money.cashAmountIssue('retiro', 1000, 'USD', { minWithdrawCents: 2000, withdrawStepCents: 2000 }, fmtEs)?.key === 'errors.cardlessMinAmount'
  && money.cashAmountIssue('retiro', 4000, 'USD', { minWithdrawCents: 2000, withdrawStepCents: 2000 }, fmtEs) === null
  && money.cashAmountIssue('consignacion', 1050, 'USD', { minDepositCents: 1000 }, fmtEs)?.key === 'errors.depositMultipleOf'
  && money.cashAmountIssue('consignacion', 1500000, 'COP', null, fmtEs) === null
  && money.cashAmountIssue('retiro', 2500000, 'COP', null, fmtEs)?.params?.amount === 'COP 10.000',
  'efectivo por moneda: mínimos y múltiplos de USD (country_settings) y de COP');
r = await rpc(john.id, 'create_withdrawal_code', { p_account: john.acc.id, p_amount: 30, p_request_id: reqId() });
expectError(r, 'errors.cardlessMultipleOf', 'retiro sin tarjeta de USD 30 (múltiplos de USD 20)');

// ---------------------------------------------------------------------
// V2.10.0 (30) · Cambio de moneda con los argumentos que arma la app
console.log('\ncambio de moneda (cotización → confirmación con la tasa mostrada)');
Object.assign(TYPES, { p_to: 'uuid', p_rate_id: 'uuid', p_expected_to: 'numeric', p_to_currency: 'text', p_amount_is_target: 'boolean' });
// Laura (Colombia) con una segunda cuenta en USD (como la de alguien que cambió de país)
const lauraUsd = (await db.query(`insert into accounts (owner_id, number, type, category, currency)
  values ($1, '4099990001', 'ahorros', 'personal', 'USD') returning id, number`, [laura.id])).rows[0];
// El trigger de la 29 la abre en la moneda de su país (COP); sin movimientos, la moneda aún se puede cambiar
await db.query(`update accounts set currency = 'USD' where id = $1`, [lauraUsd.id]);
ok((await db.query(`select currency from accounts where id = $1`, [lauraUsd.id])).rows[0].currency === 'USD', 'Laura tiene una cuenta en COP y otra en USD');
r = await rpc(laura.id, 'tasa_cambio_vigente', {});
const rate = money.parseFxRate(r.data);
ok(rate && rate.available && rate.rateId && rate.rate === 4000 && rate.isDemo && rate.minCopCents === 1000000 && rate.minUsdCents === 500,
  `tasa vigente de demostración: 1 USD = COP 4.000, mínimos COP 10.000 y USD 5 (${core.formatRate(rate?.rate, 'es')})`);
// a) Entre cuentas propias: COP 100.000 → USD
const lauraBefore = await balance(laura.acc.id);
r = await rpc(laura.id, 'simular_conversion', money.fxSimulateArgs({ fromId: laura.acc.id, toCurrency: 'USD', cents: 10000000 }));
const q1 = money.parseFxQuote(r.data);
ok(q1 && q1.fromCurrency === 'COP' && q1.toCurrency === 'USD' && q1.amountFromCents === 10000000 && q1.amountToCents === 2500
  && q1.feeCents === 0 && q1.totalDebitCents === 10000000 && core.formatMoney(q1.amountToCents, 'USD', 'es') === 'USD 25,00',
  `cotización: COP 100.000 → USD 25,00, comisión 0 y tasa ${core.formatRate(q1?.effectiveRate, 'es')}`);
const conv = { fromId: laura.acc.id, toId: lauraUsd.id, quote: q1, requestId: reqId() };
r = await rpc(laura.id, 'convertir_moneda', money.fxConvertArgs(conv));
const fx1 = money.parseFxResult(r.data);
ok(fx1 && fx1.duplicate === false && core.isReceiptCode(fx1.receiptCode) && core.isReceiptCode(fx1.receiptIn)
  && (await balance(laura.acc.id)) === lauraBefore - 100000 && (await balance(lauraUsd.id)) === 25,
  `cambio entre cuentas propias: dos comprobantes (${fx1?.receiptCode} / ${fx1?.receiptIn})${r.error ? ' — ' + r.error : ''}`);
r = await rpc(laura.id, 'convertir_moneda', money.fxConvertArgs(conv));
ok(money.parseFxResult(r.data)?.duplicate === true && (await balance(lauraUsd.id)) === 25, 'reintento con la misma llave: duplicate, no se cambia dos veces');
r = await rpc(laura.id, 'get_receipt', { p_code: fx1?.receiptCode ?? '' });
const recFx = money.parseReceipt(r.data);
ok(recFx?.currency === 'COP' && recFx.fx?.kind === 'conversion' && recFx.fx.leg === 'out' && recFx.fx.amountToCents === 2500
  && recFx.fx.toCurrency === 'USD' && recFx.fx.otherReceipt === fx1?.receiptIn,
  'comprobante de la salida: en COP, con el cambio (lo que recibe en USD) y el comprobante de la entrada');
r = await rpc(laura.id, 'get_receipt', { p_code: fx1?.receiptIn ?? '' });
ok(money.parseReceipt(r.data)?.currency === 'USD' && money.parseReceipt(r.data)?.fx?.leg === 'in', 'comprobante de la entrada: en USD');
// b) "Lo que recibe": quiere recibir USD 10 → el servidor calcula lo que sale en COP
r = await rpc(laura.id, 'simular_conversion', money.fxSimulateArgs({ fromId: laura.acc.id, toCurrency: 'USD', cents: 1000, isTarget: true }));
const q2 = money.parseFxQuote(r.data);
ok(q2 && q2.amountToCents >= 1000 && q2.amountFromCents === 4000000, `monto a recibir USD 10,00 → salen COP ${(q2?.amountFromCents ?? 0) / 100}`);
// c) La tasa o el monto mostrados cambiaron → se rechaza SIN mover dinero
const balNow = await balance(laura.acc.id);
expectError(await rpc(laura.id, 'convertir_moneda', money.fxConvertArgs({ ...conv, quote: { ...q1, amountToCents: 2600 }, requestId: reqId() })),
  'errors.fxAmountChanged', 'el monto a recibir no es el mostrado');
Object.assign(TYPES, { p_rate: 'numeric', p_source: 'text', p_valid_from: 'timestamptz', p_valid_until: 'timestamptz' });
r = await rpc(admin.id, 'admin_set_exchange_rate', { p_rate: 4100, p_source: 'Prueba', p_reason: 'Cambio de tasa de prueba', p_valid_from: null, p_valid_until: null });
expectError(await rpc(laura.id, 'convertir_moneda', money.fxConvertArgs({ ...conv, requestId: reqId() })),
  'errors.fxRateChanged', `cotización con la tasa anterior${r.error ? ' (' + r.error + ')' : ''}`);
ok((await balance(laura.acc.id)) === balNow, 'los rechazos no movieron dinero');
expectError(await rpc(laura.id, 'simular_conversion', money.fxSimulateArgs({ fromId: laura.acc.id, toCurrency: 'COP', cents: 10000000 })),
  'errors.fxSameCurrency', 'cotizar hacia la misma moneda');
// d) A otra persona en otra moneda: John (USD) → Pedro (COP), con destinatario inscrito (36: trae la moneda)
Object.assign(TYPES, { p_alias: 'text' });
r = await rpc(john.id, 'add_beneficiary', { p_number: pedro.acc.number, p_alias: 'Pedro' });
ok(money.parseBeneficiary(r.data)?.currency === 'COP', 'add_beneficiary dice que la cuenta de Pedro es en COP (36)');
r = await rpcRows(john.id, 'mis_destinatarios');
ok(Array.isArray(r.data) && r.data.map(money.parseBeneficiary).some((b) => b?.number === pedro.acc.number && b.currency === 'COP'),
  'mis_destinatarios trae la moneda de cada destinatario (36)');
r = await rpc(john.id, 'simular_conversion', money.fxSimulateArgs({ fromId: john.acc.id, toCurrency: 'COP', cents: 2000 }));
const q3 = money.parseFxQuote(r.data);
const pedroBefore = await balance(pedro.acc.id), johnBefore = await balance(john.acc.id);
r = await rpc(john.id, 'transferir_con_cambio', money.fxTransferArgs({ fromId: john.acc.id, toNumber: pedro.acc.number, quote: q3, description: ' Regalo ', requestId: reqId() }));
const fx3 = money.parseFxResult(r.data);
ok(fx3 && q3 && (await balance(john.acc.id)) === johnBefore - 20 && (await balance(pedro.acc.id)) === pedroBefore + q3.amountToCents / 100,
  `envío con cambio: John USD 20,00 → Pedro ${core.formatMoney(q3?.amountToCents, 'COP', 'es')}${r.error ? ' — ' + r.error : ''}`);
r = await rpc(pedro.id, 'get_receipt', { p_code: fx3?.receiptIn ?? '' });
const recIn = money.parseReceipt(r.data);
ok(recIn?.fx?.kind === 'transferencia' && recIn.fx.senderName === 'John S.' && recIn.fx.otherReceipt === null && recIn.description === 'Regalo',
  'Pedro ve quién le envió (enmascarado), sin el comprobante del otro lado');
expectError(await rpc(john.id, 'transferir_con_cambio', money.fxTransferArgs({ fromId: john.acc.id, toNumber: mary.acc.number, quote: q3, description: null, requestId: reqId() })),
  'errors.fxUseTransfer', 'transferir con cambio a una cuenta de la misma moneda');

// ---------------------------------------------------------------------
// V2.13.0 (33) y V2.15.0 (35) · Cerrar cuenta, recordar usuario y "Mis datos"
console.log('\ncerrar cuenta, recordar usuario y mis datos');
const prof = await import(here('../lib/api/profilePayload.js').href);
Object.assign(TYPES, { p_to_account: 'uuid', p_email: 'text' });
// a) Cerrar cuenta: Ana abre una segunda cuenta, le pasan saldo y la cierra
r = await rpc(ana.id, 'open_account', { p_type: 'ahorros', p_alias: 'Para cerrar', p_category: null, p_request_id: reqId() });
const anaSecond = r.data?.id ?? r.data?.account_id;
await rpc(admin.id, 'admin_credit', { p_account: anaSecond, p_amount: 30000, p_description: null, p_request_id: reqId() });
const anaMainBefore = await balance(ana.acc.id);
expectError(await rpc(ana.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: anaSecond })), 'errors.accountCloseChooseDest', 'cerrar con saldo sin elegir dónde pasa');
expectError(await rpc(ana.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: anaSecond, toAccountId: ana.acc.id, reason: 'no' })), 'errors.reasonLength', 'motivo de menos de 5 caracteres');
r = await rpc(ana.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: anaSecond, toAccountId: ana.acc.id, reason: '  Ya no la uso  ' }));
const closed = prof.parseCloseResult(r.data);
ok(closed && closed.duplicate === false && core.isReceiptCode(closed.receiptCode) && (await balance(ana.acc.id)) === anaMainBefore + 30000
  && (await balance(anaSecond)) === 0 && (await db.query(`select status from accounts where id = $1`, [anaSecond])).rows[0].status === 'cerrada',
  `cerrar cuenta: el saldo pasa a la principal (comprobante ${closed?.receiptCode}) y queda cerrada${r.error ? ' — ' + r.error : ''}`);
r = await rpc(ana.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: anaSecond, toAccountId: ana.acc.id }));
ok(prof.parseCloseResult(r.data)?.duplicate === true, 'cerrarla otra vez: duplicate (no mueve nada)');
expectError(await rpc(ana.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: ana.acc.id, toAccountId: null })), 'errors.accountCloseOnly', 'cerrar la única cuenta abierta');
// b) "¿Olvidaste tu usuario?" sin sesión: siempre la misma respuesta
const remind = async (email) => {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '', true); set local role anon;`);
    const out = (await db.query(`select public.recordar_usuario($1) as r`, [email])).rows[0].r;
    await db.exec('commit');
    return out;
  } catch (e) { await db.exec('rollback'); return { error: e.message }; }
};
const rem1 = await remind('ana@correo.co'), rem2 = await remind('nadie@correo.co');
ok(rem1?.ok === true && JSON.stringify(rem1) === JSON.stringify(rem2)
  && (await db.query(`select count(*)::int n from username_reminders`)).rows[0].n === 1,
  'recordar_usuario responde igual con un correo registrado y con uno que no (solo el registrado queda en la cola)');
// c) "Mis datos": solo se envía lo que cambió
const before = prof.editableFrom((await db.query(`select * from profiles where id = $1`, [laura.id])).rows[0], prof.MY_FIELDS);
const after = { ...before, city: 'Medellín', region: 'Antioquia', postal_code: '050021', occupation: before.occupation };
const p = prof.changedFields(before, after, prof.MY_FIELDS);
ok(JSON.stringify(Object.keys(p).sort()) === '["city","postal_code","region"]', `solo viajan los campos que cambiaron (${Object.keys(p).join(', ')})`);
r = await rpc(laura.id, 'actualizar_mis_datos', { p });
const upd = prof.parseUpdateResult(r.data);
const nowRow = (await db.query(`select city, region from profiles where id = $1`, [laura.id])).rows[0];
ok(upd && upd.changed.length === 3 && nowRow.city === 'Medellín' && nowRow.region === 'Antioquia', `datos guardados${r.error ? ' — ' + r.error : ''}`);
expectError(await rpc(laura.id, 'actualizar_mis_datos', { p: { full_name: 'Otra Persona' } }), 'errors.profileFieldLocked', 'el nombre no se cambia desde la app');
ok(prof.MY_FIELDS.every((f) => !['full_name', 'doc_number', 'country', 'annual_income'].includes(f)),
  'la app no edita nombre, documento, país ni el rango de ingresos (decisión del 14 nov 2026)');

// ---------------------------------------------------------------------
// Contabilidad: todo cuadra (partida doble)
const unb = (await db.query(`select count(*)::int n from (select tx_id from ledger_entries group by tx_id having sum(amount) <> 0) x`)).rows[0].n;
ok(unb === 0, 'libro mayor: todas las transacciones suman cero');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
