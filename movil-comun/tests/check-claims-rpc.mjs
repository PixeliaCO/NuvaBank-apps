// =============================================================
// Global Bank · movil-comun/tests/check-claims-rpc.mjs  (V2.7.0 · reclamos)
// Prueba de punta a punta de los RECLAMOS de las apps, SIN celular: arma los
// argumentos EXACTOS de lib/api (lib/api/claimPayload.js) y llama a las
// funciones REALES de supabase/schema.sql (V2.7.0) en PGlite, como el rol
// "authenticated" con la sesión de cada usuario:
//  - shared/validation.js: CLAIM_CATEGORIES = _claim_categories() y
//    validateClaimDescription con el MISMO mensaje del servidor;
//  - crear_reclamo (con reintento del mismo p_request_id, el reclamo abierto
//    que ya existe sobre el comprobante, un tercero que no es parte →
//    "Comprobante no encontrado.", tipo y descripción inválidos, máximo de
//    abiertos, movimientos de más de 90 días);
//  - get_receipt trae claim { id, radicado, status };
//  - mis_reclamos y detalle_reclamo (plazo en días hábiles), cancelar_reclamo
//    solo radicado, respuesta del banco con comprobante de corrección;
//  - los mensajes se traducen con lib/errors/table.json (es y en).
// Uso: npm run test:claims (en android/ o ios/).
// =============================================================

import fs from 'node:fs';
import { esquemaCompleto } from '../../supabase/esquema.mjs';
import { registerHooks } from 'node:module';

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
const claims = await import(here('../lib/api/claimPayload.js').href);
const labels = await import(here('../lib/loans/labels.ts').href);
const { resolveMessage } = await import(here('../lib/errors/resolve.js').href);
const table = JSON.parse(fs.readFileSync(here('../lib/errors/table.json'), 'utf8'));
const es = JSON.parse(fs.readFileSync(here('../locales/es.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(here('../locales/en.json'), 'utf8'));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘', m); } };
const flat = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
const makeT = (dict) => (key, params = {}) => {
  const v = flat(dict, key);
  return typeof v === 'string' ? v.replace(/%\{(\w+)\}/g, (_, n) => String(params[n] ?? '')) : `[missing "${key}" translation]`;
};
const tEs = makeT(es);

console.log('shared/validation.js (reclamos)');
ok(shared.validateClaimCategory('no_llego') === '' && shared.validateClaimCategory('X') === 'Elige el tipo de problema.', 'tipo de problema de la lista');
ok(shared.validateClaimDescription('corto') === 'Describe el problema (de 10 a 1000 caracteres).'
  && shared.validateClaimDescription('a'.repeat(1001)) === 'Describe el problema (de 10 a 1000 caracteres).'
  && shared.validateClaimDescription('  El dinero\nno llegó   a la cuenta  ') === '', 'descripción: de 10 a 1000 después de limpiarla (una línea)');
ok(claims.claimArgs({ receiptCode: ' gb261111-abcdef12 ', category: 'otro', description: 'Hola\n  mundo  bonito', requestId: 'x' }).p_description === 'Hola mundo bonito'
  && claims.claimArgs({ receiptCode: ' gb261111-abcdef12 ', category: 'otro', description: '', requestId: 'x' }).p_receipt_code === 'GB261111-ABCDEF12',
  'argumentos: código en mayúsculas y descripción en una sola línea');
ok(claims.claimKey({ receiptCode: 'A', category: 'OTRO', description: 'x y' }) === claims.claimKey({ receiptCode: 'a', category: 'otro', description: ' x   y ' }),
  'la huella del reclamo (p_request_id al reintentar) ignora mayúsculas y espacios');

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
const cats = (await db.query(`select public._claim_categories() as c`)).rows[0].c;
ok(JSON.stringify(shared.codesOf(shared.CLAIM_CATEGORIES)) === JSON.stringify(cats), 'CLAIM_CATEGORIES = _claim_categories() del servidor');

const TODAY = shared.todayBogota();
const yearsAgo = (n) => `${Number(TODAY.slice(0, 4)) - n}${TODAY.slice(4)}`.replace(/-02-29$/, '-02-28');
const person = (extra) => ({
  ...form.EMPTY_FORM, password: 'ClaveSegura2026', confirm: 'ClaveSegura2026', terms: true,
  profileType: 'personal', birthDate: yearsAgo(30), citizenship: 'CO', country: 'CO', docType: 'CC',
  phone: '300 123 4567', address: 'Calle 10 # 20-30', city: 'Bogotá', region: 'Bogotá D.C.', postalCode: '110111',
  occupation: 'TECNOLOGIA', employmentStatus: 'EMPLEADO', annualIncome: 'COP_20M_50M', sourceOfFunds: 'SALARIO', ...extra,
});
async function register(email, f) {
  const data = uniqPhone38(buildSignUpData(form.toSignUpInput(f)));
  const id = (await db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify(data)])).rows[0].id;
  const acc = (await db.query(`select id, number from accounts where owner_id = $1 and is_primary`, [id])).rows[0];
  return { id, acc };
}
const laura = await register('laura@correo.co', person({ username: 'LauraGomez2026', firstName: 'Laura', lastName: 'Gómez Díaz', docNumber: '1020304050', email: 'laura@correo.co' }));
const pedro = await register('pedro@correo.co', person({ username: 'PedroRuiz2026', firstName: 'Pedro', lastName: 'Ruiz Mora', docNumber: '1020304051', email: 'pedro@correo.co' }));
const ana = await register('ana@correo.co', person({ username: 'AnaLopez2026', firstName: 'Ana', lastName: 'López', docNumber: '1020304052', email: 'ana@correo.co' }));
const admin = await register('admin@correo.co', person({ username: 'JefeBanco2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020304053', email: 'admin@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
await db.query(`update settings set require_beneficiary = false where id = 1`);

const TYPES = {
  p_account: 'uuid', p_amount: 'numeric', p_description: 'text', p_request_id: 'uuid', p_from: 'uuid', p_to_number: 'text',
  p_code: 'text', p_receipt_code: 'text', p_category: 'text', p_id: 'uuid', p_status: 'text', p_response: 'text', p_correction_receipt: 'text',
};
async function rpc(uid, fn, args = {}) {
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
const reqId = () => crypto.randomUUID();
function expectError(res, key, label) {
  const found = res.error ? resolveMessage(table, res.error) : null;
  const exists = found && typeof flat(es, found.key) === 'string' && typeof flat(en, found.key) === 'string';
  ok(!!res.error && found?.key === key && exists, `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
}

await rpc(admin.id, 'admin_credit', { p_account: laura.acc.id, p_amount: 1000000, p_description: null, p_request_id: reqId() });
const tx = async (amount) => (await rpc(laura.id, 'transfer', { p_from: laura.acc.id, p_to_number: pedro.acc.number, p_amount: amount, p_description: 'Arriendo', p_request_id: reqId() })).data?.receipt_code;
const c1 = await tx(10000);
ok(!!c1, `transferencia de prueba: ${c1}`);

console.log('\ncrear_reclamo');
const q1 = { receiptCode: c1, category: 'monto_incorrecto', description: 'El monto que salió no es el que escribí en la app.', requestId: reqId() };
let r = await rpc(laura.id, 'crear_reclamo', claims.claimArgs(q1));
const cl = claims.parseClaim(r.data);
ok(cl && claims.CLAIM_RADICADO_RX.test(cl.radicado) && cl.status === 'radicado' && cl.duplicate === false && cl.receiptCode === c1 && cl.category === 'MONTO_INCORRECTO',
  `reclamo radicado: ${cl?.radicado}`);
ok(cl && cl.dueDate && cl.businessDaysLeft === 15 && cl.overdue === false, `plazo: ${cl?.dueDate} (${cl?.businessDaysLeft} días hábiles)`);
r = await rpc(laura.id, 'crear_reclamo', claims.claimArgs(q1));
ok(claims.parseClaim(r.data)?.duplicate === true && claims.parseClaim(r.data)?.id === cl.id, 'reintento con el mismo p_request_id: el mismo reclamo (duplicate)');
r = await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ ...q1, category: 'otro', requestId: reqId() }));
ok(claims.parseClaim(r.data)?.duplicate === true && claims.parseClaim(r.data)?.id === cl.id, 'otro id sobre el mismo comprobante con reclamo abierto: devuelve el abierto');
expectError(await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ ...q1, description: 'Otro texto distinto del primero.' })), 'errors.requestIdReused', 'mismo id con otro texto');
expectError(await rpc(ana.id, 'crear_reclamo', claims.claimArgs({ ...q1, requestId: reqId() })), 'errors.receiptNotFound', 'un tercero que no es parte');
expectError(await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ ...q1, category: 'VIAJE', requestId: reqId() })), 'errors.claimCategoryRequired', 'tipo fuera de la lista');
expectError(await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ ...q1, description: 'Corto', requestId: reqId() })), 'errors.claimDescription', 'descripción corta');
r = await rpc(pedro.id, 'crear_reclamo', claims.claimArgs({ ...q1, category: 'NO_RECONOCE', description: 'No conozco a quien me envió este dinero.', requestId: reqId() }));
ok(claims.parseClaim(r.data)?.status === 'radicado', 'quien recibe también puede reclamar (es parte)');

console.log('\nget_receipt con claim');
r = await rpc(laura.id, 'get_receipt', { p_code: c1 });
let rc = money.parseReceipt(r.data);
ok(rc && rc.claim && rc.claim.id === cl.id && rc.claim.radicado === cl.radicado && claims.isClaimOpen(rc.claim.status), 'el comprobante trae el reclamo abierto');
const c2 = await tx(20000);
rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: c2 })).data);
ok(rc && rc.claim === null, 'un comprobante sin reclamo trae claim = null');

console.log('\nmis_reclamos, detalle, retirar y respuesta del banco');
r = await rpc(laura.id, 'mis_reclamos');
let list = (r.data ?? []).map(claims.parseClaim);
ok(list.length === 1 && list[0].id === cl.id, 'mis_reclamos: solo los propios');
r = await rpc(laura.id, 'detalle_reclamo', { p_id: cl.id });
ok(claims.parseClaim(r.data)?.description === q1.description, 'detalle del reclamo');
expectError(await rpc(ana.id, 'detalle_reclamo', { p_id: cl.id }), 'errors.claimNotFound', 'otro cliente no ve el reclamo');
// El banco lo toma: ya no se puede retirar
await rpc(admin.id, 'admin_tomar_reclamo', { p_id: cl.id });
expectError(await rpc(laura.id, 'cancelar_reclamo', { p_id: cl.id }), 'errors.claimCancelNotAllowed', 'retirar uno en trámite');
const corr = (await rpc(admin.id, 'admin_credit', { p_account: laura.acc.id, p_amount: 5000, p_description: 'Corrección del reclamo', p_request_id: reqId() })).data?.receipt_code;
r = await rpc(admin.id, 'admin_responder_reclamo', { p_id: cl.id, p_status: 'resuelto_a_favor', p_response: 'Revisamos y te devolvimos la diferencia.', p_correction_receipt: corr });
ok(!r.error, `el banco responde a favor con comprobante de corrección${r.error ? ': ' + r.error : ''}`);
const done = claims.parseClaim((await rpc(laura.id, 'detalle_reclamo', { p_id: cl.id })).data);
ok(done && done.status === 'resuelto_a_favor' && done.response && done.correctionReceipt === corr && done.businessDaysLeft === null,
  'el cliente ve la respuesta y el comprobante de la corrección');
rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: c1 })).data);
ok(rc.claim && !claims.isClaimOpen(rc.claim.status), 'cerrado: el comprobante vuelve a ofrecer "¿Algún problema…?" (claim no abierto)');
// Retirar uno radicado
r = await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: c2, category: 'otro', description: 'Quiero revisar este movimiento con calma.', requestId: reqId() }));
const cl2 = claims.parseClaim(r.data);
r = await rpc(laura.id, 'cancelar_reclamo', { p_id: cl2.id });
ok(claims.parseClaim(r.data)?.status === 'cancelado', 'retirar un reclamo radicado');
r = await rpc(laura.id, 'cancelar_reclamo', { p_id: cl2.id });
ok(claims.parseClaim(r.data)?.duplicate === true, 'retirarlo otra vez: duplicate');

console.log('\nlímites');
const codes = [];
for (let i = 0; i < 6; i++) codes.push(await tx(1000 + i));
for (let i = 0; i < 5; i++) await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: codes[i], category: 'otro', description: `Revisión número ${i + 1} de este movimiento.`, requestId: reqId() }));
expectError(await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: codes[5], category: 'otro', description: 'Uno más de los permitidos.', requestId: reqId() })),
  'errors.claimMaxOpen', 'máximo de reclamos abiertos');
// Movimiento de hace más de 90 días (transactions es inalterable: se apaga el disparador solo para la prueba)
const old = await tx(3000);
await db.exec('alter table transactions disable trigger user');
await db.query(`update transactions set created_at = now() - interval '100 days' where receipt_code = $1`, [old]);
await db.exec('alter table transactions enable trigger user');
await db.query(`update claims set status = 'cancelado', cancelled_at = now() where client_id = $1 and status = 'radicado'`, [laura.id]);
expectError(await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: old, category: 'otro', description: 'Este movimiento es muy viejo.', requestId: reqId() })),
  'errors.claimTooOld', 'movimiento de más de 90 días');

// V2.8.0 (28, B-7): máximo 10 reclamos radicados y 10 retirados por cliente al día (Bogotá)
console.log('\nlímite diario (28, B-7)');
let dailyErr = null;
for (let i = 0; i < 12 && !dailyErr; i++) {
  const code = await tx(5000 + i);
  const res = await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: code, category: 'otro', description: `Reclamo del día número ${i + 1}.`, requestId: reqId() }));
  if (res.error) dailyErr = res;
}
expectError(dailyErr ?? {}, 'errors.claimDailyLimit', 'el reclamo 11 del día');
// Los de hoy pasan a ayer (solo para la prueba) y se radican y retiran hasta el límite de retiros
await db.query(`update claims set created_at = created_at - interval '1 day' where client_id = $1`, [laura.id]);
let cancelErr = null;
for (let i = 0; i < 12 && !cancelErr; i++) {
  const code = await tx(6000 + i);
  const made = claims.parseClaim((await rpc(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: code, category: 'otro', description: `Reclamo para retirar número ${i + 1}.`, requestId: reqId() }))).data);
  if (!made) break;
  const res = await rpc(laura.id, 'cancelar_reclamo', { p_id: made.id });
  if (res.error) cancelErr = res;
}
expectError(cancelErr ?? {}, 'errors.claimCancelDailyLimit', 'el retiro 11 del día');

console.log('\netiquetas');
ok(claims.CLAIM_STATUSES.every((s) => !labels.claimStatusLabel(s, tEs).startsWith('[missing')), 'cada estado del reclamo tiene etiqueta');
ok(labels.claimCategoryLabel('NO_LLEGO', 'en') === "The money didn't arrive" && labels.claimCategoryLabel('NO_LLEGO', 'es') === 'El dinero no llegó', 'tipos de problema en es/en');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
