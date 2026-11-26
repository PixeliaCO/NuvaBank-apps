// =============================================================
// Global Bank · movil-comun/tests/check-cards-rpc.mjs  (V2.22.0 · 42)
// Prueba de punta a punta de la TARJETA DE CRÉDITO de las apps, SIN celular.
// Arma los argumentos EXACTOS que envía lib/api (lib/api/cardPayload.js) y
// llama a las funciones REALES de supabase/schema.sql + migraciones/ en un
// PostgreSQL 17 en memoria (PGlite), como el rol "authenticated" con la sesión
// de cada usuario (igual que PostgREST):
//  1. originación: solicitar (reintento duplicate, una por moneda, menor de
//     edad, cupo fuera de rango), oferta del banco con versión, aceptar
//     (versión vieja, app vieja, la correcta, reintento) y rechazar;
//  2. sin número de tarjeta real (TC-…, ni PAN ni CVV ni expiración);
//  3. compra simulada (comercio 2–60, cupo), avance (cuenta propia de la misma
//     moneda, tope por periodo) y los saldos de la tarjeta NO suman a las cuentas;
//  4. extractos con admin_generar_extractos (como admin), pago mínimo, fecha
//     límite, MORA (días) y pagos mínimo / total / otro con p_expected_amount,
//     imputación mora → interés → cargos → capital e idempotencia;
//  5. comprobantes con el bloque "card" (pantalla, PDF y texto) en es y en;
//  6. movimientos paginados, cancelar (solo con saldo 0) y USD (APR);
//  7. todos los errores del servidor se traducen (table.json → es/en);
//  8. V2.24.0 (44): solicitud completa (tipo, contacto, residencia, entrega)
//     válida e inválida con los MISMOS mensajes de shared/validation.js,
//     condiciones_tarjeta, aviso al aprobar y al rechazar, aceptar con tipo y
//     costo (cargo con su comprobante), entrega, Básica (cada retiro cobra),
//     Gold (8 gratis y el 9.º con cobro), Premium (cuota de manejo en el
//     corte, ilimitados), otra red, cobro cambiado / sin confirmar, avance +
//     cobro sobre el disponible y cambio de tipo programado.
// Uso: npm run test:cards (en android/ o ios/). Requiere supabase/tests con PGlite.
// =============================================================

import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { esquemaCompleto } from '../../supabase/esquema.mjs';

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
const shared = await import(here('../../shared/validation.js').href);
const cards = await import(here('../lib/api/cardPayload.js').href);
const money = await import(here('../lib/api/moneyPayload.js').href);
const core = await import(here('../lib/accounts/core.js').href);
const cardLabels = await import(here('../lib/cards/labels.ts').href);
const layoutMod = await import(here('../lib/receipts/receiptLayout.ts').href);
const { resolveMessage } = await import(here('../lib/errors/resolve.js').href);
const table = JSON.parse(fs.readFileSync(here('../lib/errors/table.json'), 'utf8'));
const es = JSON.parse(fs.readFileSync(here('../locales/es.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(here('../locales/en.json'), 'utf8'));

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘', m); } };
const flat = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
const makeT = (dict) => (key, params = {}) => {
  const v = flat(dict, key);
  if (typeof v !== 'string') return `[missing "${key}" translation]`;
  return v.replace(/%\{(\w+)\}/g, (_, n) => (params[n] === undefined ? '' : String(params[n])));
};
const tEs = makeT(es);
const tEn = makeT(en);

// ---------- Base en memoria con lo mínimo de Supabase ----------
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
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text not null, owner uuid, metadata jsonb, created_at timestamptz not null default now(), unique (bucket_id, name));
  create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
    declare _parts text[] := string_to_array(name, '/'); begin return _parts[1:array_length(_parts, 1) - 1]; end $$;
  alter table storage.buckets enable row level security;
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
  grant select on storage.buckets to authenticated;
  grant execute on function storage.foldername(text) to anon, authenticated;
`);
await db.exec(esquemaCompleto());
console.log('✔ esquema cargado (schema.sql + migraciones, con la 42 y la 44)');

const TODAY = shared.todayBogota();
const yearsAgo = (n) => `${Number(TODAY.slice(0, 4)) - n}${TODAY.slice(4)}`.replace(/-02-29$/, '-02-28');
const usedPhones = new Set(); let nPhone = 0;
const person = (extra) => ({
  ...form.EMPTY_FORM,
  password: 'ClaveSegura2026', confirm: 'ClaveSegura2026', terms: true,
  profileType: 'personal', birthDate: yearsAgo(30), citizenship: 'CO', country: 'CO', docType: 'CC',
  phone: '300 123 4567', address: 'Calle 10 # 20-30', city: 'Bogotá', region: 'Bogotá D.C.', postalCode: '110111',
  occupation: 'TECNOLOGIA', employmentStatus: 'EMPLEADO', annualIncome: 'COP_20M_50M', sourceOfFunds: 'SALARIO',
  ...extra,
});
async function register(email, f) {
  let data = buildSignUpData(form.toSignUpInput(f));
  let q = data.phone;
  while (usedPhones.has(q)) q = data.phone.slice(0, -4) + String(++nPhone).padStart(4, '0');
  usedPhones.add(q);
  data = { ...data, phone: q };
  const id = (await db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify(data)])).rows[0].id;
  const acc = (await db.query(`select id, number, alias, type, currency from accounts where owner_id = $1 and is_primary`, [id])).rows[0];
  return { id, acc };
}
const TYPES = {
  p_card: 'uuid', p_requested_limit: 'numeric', p_monthly_income: 'numeric', p_monthly_expenses: 'numeric', p_request_id: 'uuid',
  p_accept: 'boolean', p_version: 'int', p_rate: 'numeric', p_limit: 'numeric', p_amount: 'numeric', p_merchant: 'text',
  p_to_account: 'uuid', p_from_account: 'uuid', p_kind: 'text', p_expected_amount: 'numeric', p_reason: 'text',
  p_concept: 'text', p_date: 'date', p_offset: 'int', p_code: 'text', p_account: 'uuid', p_description: 'text',
  // V2.24.0 (44)
  p_tier: 'text', p_phone: 'text', p_email: 'text', p_address: 'text', p_city: 'text', p_region: 'text', p_postal_code: 'text',
  p_housing_type: 'text', p_residence_months: 'int', p_neighborhood: 'text', p_delivery_same: 'boolean', p_delivery_address: 'text',
  p_delivery_city: 'text', p_delivery_region: 'text', p_delivery_postal_code: 'text', p_issue_fee: 'numeric',
  p_delivery_days: 'int', p_channel: 'text', p_expected_fee: 'numeric', p_status: 'text', p_note: 'text',
  // V2.29.0 (49)
  p_employment_status: 'text', p_occupation: 'text', p_employer: 'text', p_job_months: 'int', p_monthly_debts: 'numeric',
  p_authorize_data: 'boolean', p_authorize_bureau: 'boolean', p_shipping_fee: 'numeric', p_shipping_account: 'uuid',
  p_shipping_note: 'text', p_conditions: 'text', p_monthly_fee: 'numeric', p_cutoff_day: 'int', p_due_days: 'int',
  p_carrier: 'text', p_tracking: 'text', p_event_date: 'date', p_message: 'text', p_request: 'text',
};
async function rpc(uid, fn, args = {}) {
  // 49: el valor del envío es obligatorio al aprobar; las pruebas que no lo prueban aprueban sin envío (0)
  if (fn === 'admin_aprobar_tarjeta' && !('p_shipping_fee' in args)) args = { ...args, p_shipping_fee: 0 };
  const keys = Object.keys(args);
  // movimientos_tarjeta recibe p_limit como int (en las demás es el cupo)
  const typeOf = (k) => (fn === 'movimientos_tarjeta' && k === 'p_limit' ? 'int' : TYPES[k]);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}::${typeOf(k)}`).join(', ')}) as r`;
  const values = keys.map((k) => args[k]);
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
const reqId = () => crypto.randomUUID();
const C = (u) => u * 100;
const balance = async (accId) => Number((await db.query(`select balance from accounts where id = $1`, [accId])).rows[0].balance);
function expectError(res, key, label) {
  const found = res.error ? resolveMessage(table, res.error) : null;
  const exists = found && typeof flat(es, found.key) === 'string' && typeof flat(en, found.key) === 'string';
  ok(!!res.error && found?.key === key && exists, `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
  return found;
}
const fmt = (c, cur = 'COP') => core.formatMoney(c, cur, 'es');

const lina = await register('lina@correo.co', person({ username: 'LinaCastro2026', firstName: 'Lina', lastName: 'Castro Díaz', docNumber: '1020305001', email: 'lina@correo.co' }));
const otro = await register('otro@correo.co', person({ username: 'OtroCliente2026', firstName: 'Otro', lastName: 'Cliente Paz', docNumber: '1020305002', email: 'otro@correo.co' }));
const admin = await register('jefe@correo.co', person({ username: 'JefeTarjetas26', firstName: 'Admin', lastName: 'Banco', docNumber: '1020305003', email: 'jefe@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
const nina = await register('nina@correo.co', person({
  username: 'NinaRuiz2012', firstName: 'Nina', lastName: 'Ruiz', birthDate: yearsAgo(12), docType: 'TI', docNumber: '1020305004',
  email: 'nina@correo.co', occupation: 'EN_FORMACION', employmentStatus: 'EN_FORMACION', annualIncome: 'SIN_INGRESOS', sourceOfFunds: 'APOYO_FAMILIAR',
  gName: 'Rosa Ruiz', gRelationship: 'MADRE', gDocType: 'CC', gDocNumber: '52000111', gPhone: '310 555 0101', gEmail: 'rosa@correo.co',
  gBirthDate: yearsAgo(40), gAuthorized: true,
}));
ok(lina.acc && otro.acc && nina.acc && lina.acc.currency === 'COP', 'clientes registrados como lo hace la app (incluida una menor de edad)');
await rpc(admin.id, 'admin_credit', { p_account: lina.acc.id, p_amount: 5000000, p_description: null, p_request_id: reqId() });

// ---------- 1. Originación ----------
console.log('\nsolicitar_tarjeta → oferta con versión → aceptar');
const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'credit_cards'`)).rows.map((x) => x.column_name);
ok(cols.length > 10 && !cols.some((c) => /^(pan|card_pan|cvv|cvc|card_number|number|expiry|expiration|expiration_date|exp_month|exp_year)$/i.test(c)), 'la tabla de tarjetas no tiene número de tarjeta real, CVV ni expiración');
// V2.24.0 (44): solicitud completa (tipo, contacto, residencia y entrega), como la arma la pantalla
const APP_CO = {
  tier: 'Gold', phone: '300 123 4567', email: ' Lina@Correo.co ', address: 'Calle 10 # 20-30', city: 'Bogotá', region: 'Bogotá D.C.',
  postalCode: '110111', housingType: 'arriendo', neighborhood: ' Chapinero ', deliverySame: true,
  deliveryAddress: '', deliveryCity: '', deliveryRegion: '', deliveryPostalCode: '',
  // 49: información laboral y autorizaciones
  employmentStatus: 'empleado', occupation: 'TECNOLOGIA', employer: 'Acme SAS', jobMonths: '36', authorizeData: true, authorizeBureau: true,
};
const reqC = { incomeCents: C(3000000), expensesCents: C(1000000), debtsCents: C(200000), requestId: reqId(), ...APP_CO };
ok(JSON.stringify(cards.requestCardArgs(reqC)) === JSON.stringify({
  p_monthly_income: 3000000, p_monthly_expenses: 1000000, p_request_id: reqC.requestId,
  p_tier: 'GOLD', p_phone: '300 123 4567', p_email: 'lina@correo.co', p_address: 'Calle 10 # 20-30', p_city: 'Bogotá',
  p_region: 'Bogotá D.C.', p_postal_code: '110111', p_housing_type: 'ARRIENDO', p_delivery_same: true,
  p_delivery_address: null, p_delivery_city: null, p_delivery_region: null, p_delivery_postal_code: null,
  p_employment_status: 'EMPLEADO', p_occupation: 'TECNOLOGIA', p_employer: 'Acme SAS', p_job_months: 36, p_monthly_debts: 200000,
  p_authorize_data: true, p_authorize_bureau: true, p_neighborhood: 'Chapinero',
}), 'requestCardArgs (49): SIN cupo; ingresos, gastos y obligaciones en unidades enteras, tipo, contacto, residencia, entrega, trabajo y autorizaciones');
const reqOld = { p_requested_limit: 3000000, p_monthly_income: 3000000, p_monthly_expenses: 1000000, p_request_id: reqId() };
ok(!!(await rpc(lina.id, 'solicitar_tarjeta', reqOld)).error, 'una app que todavía envía el cupo pedido no crea la solicitud (la firma ya no existe)');
for (const [change, sh, key] of [
  [{ authorizeData: false }, () => shared.validateCardAuthorizations(false, true), 'errors.cardAuthorizeData'],
  [{ authorizeBureau: false }, () => shared.validateCardAuthorizations(true, false), 'errors.cardAuthorizeBureau'],
  [{ employmentStatus: 'x' }, () => shared.validateCardEmployment('x'), 'errors.cardEmploymentRequired'],
  [{ occupation: 'x' }, () => shared.validateCardOccupation('x'), 'errors.cardOccupationRequired'],
  [{ employer: '' }, () => shared.validateCardEmployer('EMPLEADO', ''), 'errors.cardEmployerRequired'],
  [{ jobMonths: '900' }, () => shared.validateJobMonths('900'), 'errors.cardJobMonths'],
]) {
  const res = await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, ...change, requestId: reqId() }));
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sh() && found?.key === key, `49: ${JSON.stringify(change)} → "${res.error}" (shared igual: ${res.error === sh()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}

console.log('\nsolicitud completa inválida: shared/validation.js da el MISMO mensaje que el servidor');
// Cada caso: [lo que cambia, validador de shared con el mismo mensaje, clave esperada]
const bad = [
  [{ tier: 'Oro' }, () => shared.validateCardTier('Oro'), 'errors.cardTierRequired'],
  [{ phone: '' }, () => shared.validatePhone('CO', ''), null],
  [{ phone: '200 123 4567' }, () => shared.validatePhone('CO', '200 123 4567'), null],
  [{ email: '' }, () => shared.validateEmail(''), 'errors.emailRequired'],
  [{ address: 'ab' }, () => shared.validateAddress('ab'), null],
  [{ city: 'B' }, () => shared.validateCity('B'), 'errors.cityRequired'],
  [{ region: 'Narnia' }, () => shared.validateRegion('CO', 'Narnia'), null],
  [{ postalCode: '12' }, () => shared.validatePostalCode('CO', '12'), null],
  [{ housingType: 'castillo' }, () => shared.validateHousingType('castillo'), 'errors.housingTypeRequired'],
  // 54: barrio obligatorio y código postal del departamento elegido (sin meses en la residencia)
  [{ neighborhood: '' }, () => shared.validateNeighborhood(''), 'errors.neighborhoodRequired'],
  [{ neighborhood: 'B'.repeat(61) }, () => shared.validateNeighborhood('B'.repeat(61)), 'errors.neighborhoodTooLong'],
  [{ postalCode: '050001' }, () => shared.validateCardPostalCode('CO', 'Bogotá D.C.', '050001'), 'errors.postalNotInRegion'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '110111' },
    () => shared.validateCardPostalCode('CO', 'Antioquia', '110111', true), 'errors.deliveryPostalNotInRegion'],
  [{ deliverySame: null }, () => shared.validateDeliverySame(null), 'errors.deliverySameRequired'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: '', deliveryRegion: 'Antioquia', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryCity(''), 'errors.deliveryCityRequired'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'M'.repeat(61), deliveryRegion: 'Antioquia', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryCity('M'.repeat(61)), 'errors.deliveryCityMax'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'Medellín', deliveryRegion: 'Texas', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryRegion('CO', 'Texas'), 'errors.deliveryDepartmentRequired'],
  [{ deliverySame: false, deliveryAddress: '#', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryAddress('#'), 'errors.deliveryAddressRequired'],
  [{ deliverySame: false, deliveryAddress: 'Cl 1', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryAddress('Cl 1'), 'errors.deliveryAddressMin'],
  [{ deliverySame: false, deliveryAddress: 'Calle ' + '9'.repeat(120), deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '050001' },
    () => shared.validateDeliveryAddress('Calle ' + '9'.repeat(120)), 'errors.deliveryAddressMax'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '' },
    () => shared.validateDeliveryPostalCode('CO', ''), 'errors.deliveryPostalRequired'],
  [{ deliverySame: false, deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '0500' },
    () => shared.validateDeliveryPostalCode('CO', '0500'), null],
];
for (const [change, sharedMsg, key] of bad) {
  const res = await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, ...change, requestId: reqId() }));
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sharedMsg() && !!found && (key === null || found.key === key) && !/missing/.test(tEn(found.key, found.params)),
    `${JSON.stringify(change).slice(0, 70)} → "${res.error}" (shared igual: ${res.error === sharedMsg()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}
const delUS = expectError(await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, requestId: reqId(), deliverySame: false,
  deliveryAddress: 'Carrera 7 # 1-1', deliveryCity: 'Medellín', deliveryRegion: 'Antioquia', deliveryPostalCode: '050001', tier: '' })),
'errors.cardTierRequired', 'sin tipo de tarjeta');
ok(delUS && tEn('errors.deliveryStateRequired') === 'Choose the delivery state from the list.', 'mensaje "de entrega" de EE. UU. en inglés');

console.log('\nsolicitud completa válida');
let r = await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs(reqC));
let card = cards.parseCard(r.data);
ok(card && cards.CARD_CODE_RX.test(card.code) && card.status === 'en_estudio' && card.currency === 'COP' && card.requestedLimitCents === null && card.studyStage === 'en_estudio' && card.duplicate === false,
  `solicitud ${card?.code} en estudio (identificador TC-…, nunca un PAN)${r.error ? ' — ' + r.error : ''}`);
ok(card?.requestedTier === 'GOLD' && card.tier === 'GOLD' && card.application?.phone === '+573001234567' && card.application.email === 'lina@correo.co'
  && card.application.housingType === 'ARRIENDO' && card.application.residenceMonths === null && card.application.neighborhood === 'Chapinero' && card.application.deliverySame === true
  && card.application.deliveryAddress === 'Calle 10 # 20-30' && card.application.deliveryRegion === 'Bogotá D.C.' && card.notice === null && card.delivery === null,
  'la solicitud guarda el tipo, el celular en E.164, el correo, la residencia y la entrega (la misma dirección)');
ok(cardLabels.placeText({ address: card.application.deliveryAddress, city: card.application.deliveryCity, region: card.application.deliveryRegion,
  postalCode: card.application.deliveryPostalCode }) === 'Calle 10 # 20-30, Bogotá, Bogotá D.C. 110111', 'dirección de entrega en una línea');
expectError(await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, address: 'Calle 99 # 1-1' })), 'errors.requestIdReused',
  'mismo id con otra dirección');
ok(cards.cardOperationKey({ kind: 'solicitar', application: { address: 'Calle 1' } }) !== cards.cardOperationKey({ kind: 'solicitar', application: { address: 'Calle 2' } })
  && cards.cardOperationKey({ kind: 'solicitar', application: { address: 'Calle  1 ' } }) === cards.cardOperationKey({ kind: 'solicitar', application: { address: 'Calle 1' } }),
  'la huella cambia con cualquier dato de la solicitud (y no con espacios de más)');
r = await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs(reqC));
ok(cards.parseCard(r.data)?.duplicate === true && cards.parseCard(r.data)?.id === card.id, 'reintento con el mismo p_request_id: la misma solicitud (duplicate)');
expectError(await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, debtsCents: C(300000) })), 'errors.requestIdReused', 'mismo id con otras obligaciones');
const dupe = expectError(await rpc(lina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, requestId: reqId() })), 'errors.cardAlreadyOpen', 'otra tarjeta en la misma moneda');
ok(dupe?.params?.code === card.code && tEn('errors.cardAlreadyOpen', dupe.params) === `You already have a credit card in COP (${card.code}).`, 'el aviso trae el código, en es y en');
expectError(await rpc(nina.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, requestId: reqId() })), 'errors.cardMinor', 'menor de edad');
// 49: el cliente ya no pide cupo: el rango lo valida el banco al aprobar
expectError(await rpc(lina.id, 'aceptar_oferta_tarjeta', { p_card: card.id, p_accept: true, p_version: 1, p_rate: 1.5, p_limit: 3000000, p_request_id: reqId() }),
  'errors.cardOfferNotCurrent', 'aceptar sin oferta');
expectError(await rpc(otro.id, 'detalle_tarjeta', { p_card: card.id }), 'errors.cardNotFound', 'otro cliente no ve la tarjeta');
// 44: condiciones ANTES de solicitar (tipos, cobros, cupo y tasas)
r = await rpc(lina.id, 'condiciones_tarjeta');
const cond = cards.parseCardConditions(r.data);
const tierOf = (code) => cond?.tiers.find((x) => x.tier === code);
ok(cond && cond.currency === 'COP' && cond.cardsEnabled && cond.minLimitCents === C(500000) && cond.maxLimitCents === C(20000000)
  && cond.rate > 0 && cond.rateEa > 0 && cond.issueFeeCents === 0 && cond.deliveryDays === 10 && cond.tiers.length === 3
  && tierOf('BASICA')?.withdrawalFeeCents === C(6000) && tierOf('BASICA')?.freeWithdrawals === 0 && tierOf('BASICA')?.otherNetworkFeeCents === C(9000)
  && tierOf('BASICA')?.monthlyFeeCents === C(15000) && tierOf('BASICA')?.monthlyFeeOnlyWithUse === true
  && tierOf('GOLD')?.freeWithdrawals === 8 && tierOf('GOLD')?.withdrawalFeeCents === C(5000) && tierOf('GOLD')?.monthlyFeeCents === C(25000) && tierOf('GOLD')?.monthlyFeeOnlyWithUse === true
  && tierOf('PREMIUM')?.monthlyFeeCents === C(45000) && tierOf('PREMIUM')?.monthlyFeeOnlyWithUse === true && tierOf('PREMIUM')?.freeWithdrawals === null && tierOf('PREMIUM')?.unlimitedFree === true
  && tierOf('PREMIUM')?.otherNetworkFeeCents === 0, `condiciones_tarjeta: rango de cupo, tasas, costo, entrega y los 3 tipos con sus cobros${r.error ? ' — ' + r.error : ''}`);
const fmtEn = (c) => core.formatMoney(c, 'COP', 'en');
ok(cardLabels.tierRulesText(tierOf('GOLD'), fmt, tEs) === '8 retiros gratis al mes; desde el siguiente, cada retiro cobra COP 5.000. Cuota de manejo de COP 25.000 al mes, en cada corte. La cuota de manejo solo se cobra los meses en que usas la tarjeta (compras o avances). En cajeros de otra red se suma COP 9.000.'
  && cardLabels.tierRulesText(tierOf('PREMIUM'), fmtEn, tEn) === 'Unlimited free withdrawals at every ATM. Monthly fee of COP 45,000, charged at each statement. The monthly fee is only charged in months when you use the card (purchases or cash advances). No fee at other networks\' ATMs.'
  && cardLabels.tierRulesText(tierOf('BASICA'), fmt, tEs) === 'Cada retiro (avance) cobra COP 6.000. Cuota de manejo de COP 15.000 al mes, en cada corte. La cuota de manejo solo se cobra los meses en que usas la tarjeta (compras o avances). En cajeros de otra red se suma COP 9.000.'
  && cardLabels.cardTierLabel('BASICA', tEs) === 'Básica' && cardLabels.cardTierLabel('GOLD', tEn) === 'Gold' && cardLabels.cardTierLabel('NORMAL', tEs) === 'Gold'
  && cards.parseTierRules({ tier: 'NORMAL', currency: 'COP', monthly_fee: 0 })?.tier === 'GOLD',
  'reglas de cada tipo en texto claro (Básica, Gold y Premium con cuota solo con uso) y NORMAL histórico se lee como Gold');
ok(shared.validateCardTier('gold') === '' && shared.validateCardTier('normal') === '' && shared.validateCardTier('Oro') === 'Elige el tipo de tarjeta: Básica, Gold o Premium.',
  'shared: Gold (y "normal" como alias de entrada), mismo mensaje del servidor');
expectError(await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: card.id, p_limit: 2000000, p_rate: 1.5, p_concept: 'Buen comportamiento de pago interno.', p_tier: 'ORO' }),
  'errors.cardTierRequired', 'el banco aprueba con un tipo que no existe');
r = await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: card.id, p_limit: 2000000, p_rate: 1.5, p_concept: 'Buen comportamiento de pago interno.', p_issue_fee: 0 });
ok(!r.error, `el banco aprueba con cupo COP 2.000.000, 1,50 % mensual, tipo pedido (Gold) y sin costo${r.error ? ': ' + r.error : ''}`);
r = await rpc(lina.id, 'detalle_tarjeta', { p_card: card.id });
card = cards.parseCard(r.data);
const offer = card.offer;
ok(card.status === 'aprobada' && offer && offer.version >= 1 && offer.creditLimitCents === C(2000000) && offer.rate === 1.5 && offer.rateEa > 0
  && offer.lateRate >= offer.rate && offer.lateRateEa > 0 && offer.cutoffDay === 20 && offer.dueDays === 15 && offer.minPaymentPct === 5
  && offer.minPaymentAmountCents === C(20000) && !!offer.expiresAt && cards.cardOfferIsComplete(offer),
  'oferta: versión, cupo, tasa mensual + E.A., mora, día de corte, días para pagar, pago mínimo y vigencia');
ok(!/"concept"|monthly_income|contract_hash|"history"/.test(JSON.stringify(r.data)), 'el cliente no ve el concepto del banco ni datos internos');
ok(cardLabels.cardRateText({ currency: 'COP', rate: offer.rate, rateEa: offer.rateEa, apr: null }, tEs) === `1,50 % mensual · ${shared.formatRate ? '' : ''}${offer.rateEa.toFixed(2).replace('.', ',')} % E.A.`
  && cardLabels.cardRateText({ currency: 'COP', rate: 1.5, rateEa: 19.56, apr: null }, tEn) === '1,50 % per month · 19,56 % effective annual',
  'tasa de la oferta en texto claro (es y en)');
const acc1 = cards.acceptCardArgs({ cardId: card.id, requestId: 'x', offer });
ok(acc1.p_version === offer.version && acc1.p_rate === 1.5 && acc1.p_limit === 2000000 && acc1.p_accept === true
  && acc1.p_tier === 'GOLD' && acc1.p_issue_fee === 0, 'acceptCardArgs: versión, tasa, cupo, tipo y costo mostrados');
ok(offer.tier === 'GOLD' && offer.issueFeeCents === 0 && offer.fees?.freeWithdrawals === 8 && offer.fees.withdrawalFeeCents === C(5000)
  && offer.fees.otherNetworkFeeCents === C(9000) && offer.fees.monthlyFeeCents === C(25000) && offer.deliveryDays === 10 && !!offer.deliveryBy
  && offer.deliveryAddress?.address === 'Calle 10 # 20-30' && offer.tierRules?.tier === 'GOLD',
  'oferta con tipo, cobros (cuota, retiro, retiros gratis, otra red), costo, fecha máxima y dirección de entrega');
ok(card.notice?.kind === 'aprobada' && card.notice.issueFeeCents === 0 && card.notice.deliveryBy === offer.deliveryBy
  && card.notice.creditLimitCents === C(2000000) && card.notice.shippingFeeCents === 0
  && /^Tu tarjeta Gold fue aprobada con un cupo de COP 2\.000\.000\. Costo de la tarjeta: sin costo\. Valor del envío: sin costo .*Llegará a más tardar el \d{4}-\d{2}-\d{2} a Calle 10 # 20-30, Bogotá, Bogotá D\.C\. Acepta/.test(card.notice.message ?? ''),
  `aviso del banco al aprobar: "${card.notice?.message}"`);
const noticeArgs = { reason: null, address: cardLabels.placeText(offer.deliveryAddress), date: (d) => d ?? '' };
ok(cardLabels.noticeText(card.notice, noticeArgs, fmt, tEs) === `Tu tarjeta Gold fue aprobada con un cupo de COP 2.000.000. Costo de la tarjeta: Sin costo. Valor del envío: Sin costo. Llegará a más tardar el ${offer.deliveryBy} a Calle 10 # 20-30, Bogotá, Bogotá D.C. 110111.`
  && cardLabels.noticeText(card.notice, noticeArgs, fmtEn, tEn).startsWith('Your Gold card was approved with a limit of COP 2,000,000. Card fee: No fee. Shipping: No fee.'),
  'aviso en texto claro (es y en) con el tipo, el cupo asignado, el costo, el envío, la fecha máxima y la dirección');
expectError(await rpc(lina.id, 'aceptar_oferta_tarjeta', { ...acc1, p_tier: null, p_issue_fee: null, p_request_id: reqId() }),
  'errors.cardAcceptTierUpdateApp', 'aceptar sin confirmar el tipo ni el costo (app de la 42)');
expectError(await rpc(lina.id, 'aceptar_oferta_tarjeta', { p_card: card.id, p_accept: true, p_request_id: reqId() }), 'errors.cardAcceptUpdateApp', 'app vieja (sin versión, tasa ni cupo)');
const chg = expectError(await rpc(lina.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: card.id, requestId: reqId(), offer: { ...offer, version: offer.version + 7 } })),
  'errors.cardOfferChanged', 'versión que no es la vigente');
ok(chg?.params?.limit === 'COP 2.000.000' && chg?.params?.rate === '1,50 %' && /E\.A\./.test(tEs('errors.cardOfferChanged', chg.params))
  && tEn('errors.cardOfferChanged', chg.params).includes('effective annual'), 'el aviso trae el cupo y la tasa vigentes, en es y en');
const aId = reqId();
r = await rpc(lina.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: card.id, requestId: aId, offer }));
card = cards.parseCard(r.data);
ok(card?.status === 'activa' && card.creditLimitCents === C(2000000) && card.availableCents === C(2000000) && card.usedCents === 0 && card.utilizationPct === 0,
  `tarjeta ACTIVA con cupo ${fmt(card?.creditLimitCents)}${r.error ? ' — ' + r.error : ''}`);
r = await rpc(lina.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: card.id, requestId: aId, offer }));
ok(cards.parseCard(r.data)?.duplicate === true, 'reintento con el mismo id: duplicate');
ok(card.issueFeeReceipt === null && card.balances.feesCents === 0 && card.delivery?.status === 'pendiente_emision' && card.delivery.events.length === 1
  && card.delivery.address?.address === 'Calle 10 # 20-30' && card.withdrawals?.used === 0 && card.withdrawals.free === 8 && card.withdrawals.freeLeft === 8,
  'sin costo: no hay cargo; la entrega queda "pendiente de emisión" y el mes empieza con 8 retiros gratis');

console.log('\nseguimiento de la entrega (admin_entrega_tarjeta)');
expectError(await rpc(lina.id, 'admin_entrega_tarjeta', { p_card: card.id, p_status: 'enviada', p_note: null }), 'errors.adminOnly', 'un cliente no registra la entrega');
r = await rpc(admin.id, 'admin_entrega_tarjeta', { p_card: card.id, p_status: 'enviada', p_note: 'Guía 12345 con la transportadora.', p_carrier: 'Servientrega', p_tracking: '12345' });
ok(!r.error, `el banco la envía${r.error ? ': ' + r.error : ''}`);
r = await rpc(admin.id, 'admin_entrega_tarjeta', { p_card: card.id, p_status: 'entregada', p_note: null });
let dlv = cards.parseCard((await rpc(lina.id, 'detalle_tarjeta', { p_card: card.id })).data)?.delivery;
ok(dlv?.status === 'entregada' && dlv.events.map((e) => e.status).join('>') === 'pendiente_emision>enviada>entregada' && dlv.carrier === 'Servientrega'
  && dlv.events[1].note === 'Guía 12345 con la transportadora.' && cardLabels.deliveryStatusLabel('enviada', tEn) === 'Shipped'
  && cardLabels.deliveryStatusLabel(dlv.status, tEs) === 'Entregada',
  'pendiente de emisión → enviada (con transportadora) → entregada, con sus eventos (es y en)');
ok(cards.cardOperationKey({ kind: 'aceptar', cardId: card.id, version: 1 }) !== cards.cardOperationKey({ kind: 'aceptar', cardId: card.id, version: 2 }),
  'la huella de aceptar cambia con la versión de la oferta (otro p_request_id)');
// Rechazar una oferta (otra clienta)
r = await rpc(otro.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, requestId: reqId() }));
const cOtro = cards.parseCard(r.data);
await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: cOtro.id, p_limit: 1000000, p_rate: 1.5, p_concept: 'Aprobada con cupo inicial bajo.' });
r = await rpc(otro.id, 'aceptar_oferta_tarjeta', cards.rejectCardArgs(cOtro.id));
ok(cards.parseCard(r.data)?.status === 'oferta_rechazada', 'rechazar la oferta (sin mover dinero)');
expectError(await rpc(otro.id, 'cancelar_solicitud_tarjeta', { p_card: cOtro.id }), 'errors.cardCancelRequestInvalid', 'retirar una solicitud ya cerrada');
r = await rpc(otro.id, 'mis_tarjetas');
ok(cards.openCardOf((r.data ?? []).map(cards.parseCard), 'COP') === null, 'sin tarjeta vigente: la app ofrece solicitar otra');
// 44: rechazo del banco con el motivo (aviso para el cliente)
r = await rpc(otro.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, tier: 'premium', requestId: reqId() }));
const cRej = cards.parseCard(r.data);
r = await rpc(admin.id, 'admin_rechazar_tarjeta', { p_card: cRej.id, p_reason: 'Ingresos insuficientes para el tipo pedido.' });
const rej = cards.parseCard((await rpc(otro.id, 'detalle_tarjeta', { p_card: cRej.id })).data);
ok(rej?.status === 'rechazada' && rej.notice?.kind === 'rechazada' && rej.notice.message === 'Tu solicitud de tarjeta Premium fue rechazada. Motivo: Ingresos insuficientes para el tipo pedido.'
  && rej.notice.issueFeeCents === null && cardLabels.noticeText(rej.notice, { reason: rej.rejectReason, date: (d) => d ?? '' }, fmtEn, tEn)
    === 'Your Premium card request was declined. Reason: Ingresos insuficientes para el tipo pedido.',
  `aviso al rechazar con el motivo: "${rej?.notice?.message}"`);

// ---------- 2. Compra y avance ----------
console.log('\ncompra simulada y avance (los saldos de la tarjeta NO suman a las cuentas)');
const accsBefore = (await db.query(`select balance from accounts where owner_id = $1`, [lina.id])).rows.map((x) => ({ balanceCents: core.toCents(x.balance) }));
expectError(await rpc(lina.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: card.id, amountCents: C(100000), merchant: 'x', requestId: reqId() })),
  'errors.cardMerchantLength', 'comercio de 1 carácter');
ok(cards.merchantLength('  Café   Central ') === 12, 'largo del comercio como lo limpia el servidor');
const overP = expectError(await rpc(lina.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: card.id, amountCents: C(2500000), merchant: 'Almacén Norte', requestId: reqId() })),
  'errors.cardPurchaseOverLimit', 'compra por encima del cupo');
ok(overP?.params?.amount === 'COP 2.000.000', 'el aviso trae el disponible de hoy');
const pReq = reqId();
r = await rpc(lina.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: card.id, amountCents: C(600000), merchant: 'Almacén Norte', requestId: pReq }));
const buy = cards.parseCardMoneyResult(r.data);
ok(buy && core.isReceiptCode(buy.receiptCode) && buy.duplicate === false && buy.card?.usedCents === C(600000) && buy.card.availableCents === C(1400000)
  && buy.card.utilizationPct === 30, `compra ${buy?.receiptCode}: usado ${fmt(buy?.card?.usedCents)}, disponible ${fmt(buy?.card?.availableCents)}, utilización 30 %`);
r = await rpc(lina.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: card.id, amountCents: C(600000), merchant: 'Almacén Norte', requestId: pReq }));
ok(cards.parseCardMoneyResult(r.data)?.duplicate === true && cards.parseCardMoneyResult(r.data)?.receiptCode === buy.receiptCode, 'reintento: el MISMO comprobante (no compra dos veces)');
const accsAfter = (await db.query(`select balance from accounts where owner_id = $1`, [lina.id])).rows.map((x) => ({ balanceCents: core.toCents(x.balance) }));
ok(core.sumBalances(accsBefore) === core.sumBalances(accsAfter), 'la compra no cambia el saldo total de las cuentas (la deuda de la tarjeta no es una cuenta)');
expectError(await rpc(lina.id, 'avance_tarjeta', cards.advanceArgs({ cardId: card.id, toAccountId: otro.acc.id, amountCents: C(100000), requestId: reqId() })),
  'errors.accountInvalid', 'avance a una cuenta ajena');
const cap = expectError(await rpc(lina.id, 'avance_tarjeta', cards.advanceArgs({ cardId: card.id, toAccountId: lina.acc.id, amountCents: C(700000), requestId: reqId() })),
  'errors.cardAdvanceOverCap', 'avance por encima del 30 % del cupo en el periodo');
ok(cap?.params?.amount === 'COP 600.000', 'el aviso dice cuánto queda de avances');
const balL = await balance(lina.acc.id);
r = await rpc(lina.id, 'avance_tarjeta', cards.advanceArgs({ cardId: card.id, toAccountId: lina.acc.id, amountCents: C(200000), requestId: reqId() }));
const adv = cards.parseCardMoneyResult(r.data);
ok(adv && (await balance(lina.acc.id)) === balL + 200000 && adv.card?.usedCents === C(800000) && adv.card.advanceAvailableCents === C(400000),
  `avance ${adv?.receiptCode}: llegó a la cuenta y subió lo usado${r.error ? ' — ' + r.error : ''}`);

// ---------- 3. Comprobantes con el bloque card ----------
console.log('\ncomprobantes de la tarjeta (bloque card) en es y en');
r = await rpc(lina.id, 'get_receipt', { p_code: buy.receiptCode });
const recBuy = money.parseReceipt(r.data);
ok(recBuy?.kind === 'compra_tarjeta' && recBuy.card?.code === card.code && recBuy.card.kind === 'compra' && recBuy.card.merchant === 'Almacén Norte'
  && recBuy.card.availableAfterCents === C(1400000), 'get_receipt: la dueña ve su compra con el bloque card');
expectError(await rpc(otro.id, 'get_receipt', { p_code: buy.receiptCode }), 'errors.receiptNotFound', 'otro cliente no ve el comprobante de la compra');
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  const lay = layoutMod.receiptLayout(recBuy, tt, lg, { mode: 'screen', ownAccounts: [lina.acc] });
  const ids = lay.rows.map((x) => x.id);
  const share = layoutMod.receiptShareText(recBuy, tt, lg, [lina.acc]);
  ok(lay.icon === 'card' && lay.title === tt('receipt.titleCardPurchase') && ids.includes('cardCode') && ids.includes('cardMerchant')
    && ids.includes('cardAvailableAfter') && !share.includes(tt('receipt.cardAvailableAfter')) && !/missing/.test(share)
    && share.includes(card.code) && !/\b\d{13,19}\b/.test(share),
    `compra (${lg}): "${lay.title}", TC-…, comercio; el cupo después solo en pantalla (no en el texto compartido)`);
}
r = await rpc(lina.id, 'get_receipt', { p_code: adv.receiptCode });
const recAdv = money.parseReceipt(r.data);
const layAdv = layoutMod.receiptLayout(recAdv, tEn, 'en', { mode: 'screen', ownAccounts: [lina.acc] });
ok(recAdv?.kind === 'avance_tarjeta' && recAdv.direction === 'in' && layAdv.rows.some((x) => x.id === 'source' && x.value.includes(card.code))
  && layAdv.title === 'Credit card cash advance', 'avance: entra a la cuenta y "de dónde salió" es la tarjeta');

// ---------- 4. Extractos, mora y pagos ----------
console.log('\nextracto (admin_generar_extractos), mora y pagos');
// La tarjeta y sus movimientos se mueven ~75 días al pasado (tablas inalterables para la app)
await db.exec(`alter table card_movements disable trigger user; alter table credit_cards disable trigger user;`);
await db.query(`update credit_cards set activated_on = $2::date - 75, last_cutoff = null where id = $1`, [card.id, TODAY]);
await db.query(`update card_movements set value_date = $2::date - 70, created_at = now() - interval '70 days' where card_id = $1`, [card.id, TODAY]);
await db.exec(`alter table card_movements enable trigger user; alter table credit_cards enable trigger user;`);
expectError(await rpc(lina.id, 'admin_generar_extractos', { p_date: TODAY }), 'errors.adminOnly', 'un cliente no genera extractos');
r = await rpc(admin.id, 'admin_generar_extractos', { p_date: TODAY });
ok(!r.error && Number(r.data?.statements) >= 2, `el banco genera los extractos pendientes: ${JSON.stringify(r.data)}${r.error ? ' — ' + r.error : ''}`);
r = await rpc(lina.id, 'detalle_tarjeta', { p_card: card.id });
card = cards.parseCard(r.data);
const st = card.currentStatement;
ok(st && st.minPaymentCents > 0 && !!st.dueDate && st.totalBalanceCents >= C(800000) && st.purchasesCents >= 0 && card.statements.length >= 2,
  `extracto vigente del ${st?.cutoffDate}: saldo ${fmt(st?.totalBalanceCents)}, mínimo ${fmt(st?.minPaymentCents)}, fecha límite ${st?.dueDate}`);
ok(card.paymentStatus === 'en_mora' && card.daysPastDue > 0 && card.balances.lateInterestCents + card.balances.interestCents > 0 && card.minPaymentCents > 0,
  `en mora: ${card.daysPastDue} días, intereses ${fmt(card.balances.interestCents)} y mora ${fmt(card.balances.lateInterestCents)} (del servidor)`);
ok(['pendiente', 'pagado_minimo', 'pagado_total', 'vencido'].includes(card.statements[card.statements.length - 1].status ?? '')
  && cardLabels.statementStatusLabel('vencido', tEn) === 'Overdue' && tEs('cards.overdueBody', { days: 3, date: 'hoy' }).startsWith('3 días de mora'),
  'estado de los extractos y textos de mora en es y en');
// Pago mínimo con el valor de hoy (y uno viejo)
const minNow = card.minPaymentCents;
const pay = { cardId: card.id, accountId: lina.acc.id };
ok(JSON.stringify(cards.payCardArgs({ ...pay, kind: 'minimo', amountCents: minNow, requestId: 'x' }))
  === JSON.stringify({ p_card: card.id, p_from_account: lina.acc.id, p_amount: minNow / 100, p_kind: 'minimo', p_expected_amount: minNow / 100, p_request_id: 'x' }),
  'payCardArgs: tipo y valor mostrado (p_expected_amount)');
const minCh = expectError(await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'minimo', amountCents: minNow + C(1), requestId: reqId() })),
  'errors.cardMinChanged', 'pago mínimo con un valor viejo');
ok(minCh?.params?.amount === fmt(minNow), 'el aviso trae el mínimo de hoy');
expectError(await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'nada', amountCents: minNow, requestId: reqId() })), 'errors.cardPayKindRequired', 'tipo de pago inválido');
expectError(await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'otro', amountCents: card.totalPaymentCents + C(1000), requestId: reqId() })),
  'errors.cardPayOverTotal', 'más de lo que se debe');
expectError(await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'total', amountCents: card.totalPaymentCents - C(1), requestId: reqId() })),
  'errors.cardTotalChanged', 'pago total con un valor viejo');
const before = card.balances;
const mId = reqId();
const balP = await balance(lina.acc.id);
r = await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'minimo', amountCents: minNow, requestId: mId }));
const pMin = cards.parseCardMoneyResult(r.data);
ok(pMin && pMin.applied && pMin.applied.lateInterestCents === before.lateInterestCents && pMin.applied.interestCents === before.interestCents
  && pMin.applied.lateInterestCents + pMin.applied.interestCents + pMin.applied.feesCents + pMin.applied.principalCents === minNow
  && (await balance(lina.acc.id)) === balP - minNow / 100,
  `pago mínimo ${pMin?.receiptCode}: primero la mora, luego el interés, los cargos y el capital${r.error ? ' — ' + r.error : ''}`);
r = await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'minimo', amountCents: minNow, requestId: mId }));
ok(cards.parseCardMoneyResult(r.data)?.duplicate === true && (await balance(lina.acc.id)) === balP - minNow / 100, 'reintento del pago: duplicate, sin cobrar dos veces');
r = await rpc(lina.id, 'get_receipt', { p_code: pMin.receiptCode });
const recPay = money.parseReceipt(r.data);
ok(recPay?.kind === 'pago_tarjeta' && recPay.card?.payKind === 'minimo' && recPay.card.applied.lateInterestCents === pMin.applied.lateInterestCents,
  'comprobante del pago con el bloque card (tipo y lo aplicado)');
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  const lay = layoutMod.receiptLayout(recPay, tt, lg, { mode: 'pdf', ownAccounts: [lina.acc] });
  const ids = lay.rows.map((x) => x.id);
  ok(['cardPayKind', 'cardLate', 'cardInterest', 'cardFees', 'cardPrincipal', 'cardOrder', 'target'].every((x) => ids.includes(x))
    && !ids.includes('cardBalanceAfter') && lay.rows.find((x) => x.id === 'cardOrder')?.value === tt('receipt.cardOrderValue')
    && !lay.rows.some((x) => /missing/.test(x.label + x.value)),
    `pago (${lg}, PDF): tipo, mora, intereses, cargos, capital y el orden; sin saldos`);
}
r = await rpc(lina.id, 'detalle_tarjeta', { p_card: card.id });
card = cards.parseCard(r.data);
ok(card.minPaymentCents === 0 || card.paymentStatus === 'al_dia', `después del mínimo: ${card.paymentStatus}, mínimo pendiente ${fmt(card.minPaymentCents)}`);
expectError(await rpc(lina.id, 'cancelar_tarjeta', { p_card: card.id, p_reason: null }), 'errors.cardCancelBalance', 'cancelar con saldo');
// Movimientos paginados
r = await rpc(lina.id, 'movimientos_tarjeta', cards.cardMovementsArgs(card.id, 0, 2));
const pg1 = cards.parseCardMovements(r.data);
r = await rpc(lina.id, 'movimientos_tarjeta', cards.cardMovementsArgs(card.id, 2, 2));
const pg2 = cards.parseCardMovements(r.data);
ok(pg1.items.length === 2 && pg1.total >= 4 && pg2.offset === 2 && pg2.items.length >= 1 && !pg2.items.some((m) => pg1.items.some((x) => x.id === m.id))
  && pg1.items.every((m) => cards.CARD_MOVEMENT_KINDS.includes(m.kind)), `movimientos por páginas: ${pg1.total} en total`);
const advMov = [...pg1.items, ...pg2.items].find((m) => m.kind === 'avance');
ok(!advMov || /^••••\d{4}$/.test(advMov.accountNumber ?? ''), 'la cuenta del avance llega enmascarada ••••1234');
expectError(await rpc(otro.id, 'movimientos_tarjeta', cards.cardMovementsArgs(card.id)), 'errors.cardNotFound', 'otro cliente no ve los movimientos');
// Pago total y cancelación
r = await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'total', amountCents: card.totalPaymentCents, requestId: reqId() }));
const pTot = cards.parseCardMoneyResult(r.data);
ok(pTot?.card?.totalPaymentCents === 0 && pTot.card.availableCents === pTot.card.creditLimitCents, `pago total: la tarjeta queda en 0${r.error ? ' — ' + r.error : ''}`);
expectError(await rpc(lina.id, 'pagar_tarjeta', cards.payCardArgs({ ...pay, kind: 'otro', amountCents: C(1000), requestId: reqId() })), 'errors.cardNoBalance', 'pagar sin saldo');
r = await rpc(lina.id, 'cancelar_tarjeta', { p_card: card.id, p_reason: null });
ok(cards.parseCard(r.data)?.status === 'cancelada', `con saldo 0 se cancela${r.error ? ' — ' + r.error : ''}`);
expectError(await rpc(lina.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: card.id, amountCents: C(1000), merchant: 'Tienda', requestId: reqId() })),
  'errors.cardNotActive', 'comprar con la tarjeta cancelada');

// ---------- 5. USD (APR) ----------
console.log('\ntarjeta en USD (APR)');
const joe = await register('joe@mail.us', person({
  username: 'JoeMiller2026', firstName: 'Joe', lastName: 'Miller', citizenship: 'US', country: 'US', docType: 'PASAPORTE',
  docNumber: 'j12345678', phone: '(202) 555-0199', email: 'joe@mail.us', address: '300 Pine Street', city: 'Austin', region: 'Texas',
  postalCode: '73301', annualIncome: 'USD_50K_100K',
}));
const APP_US = { tier: 'BASICA', phone: '(202) 555-0199', email: 'joe@mail.us', address: '300 Pine Street', city: 'Austin', region: 'Texas',
  postalCode: '73301', housingType: 'PROPIA', neighborhood: 'Downtown', deliverySame: true,
  employmentStatus: 'INDEPENDIENTE', occupation: 'TECNOLOGIA', employer: '', jobMonths: '12', authorizeData: true, authorizeBureau: true };
const usState = expectError(await rpc(joe.id, 'solicitar_tarjeta', cards.requestCardArgs({ incomeCents: C(5000), expensesCents: C(1500), debtsCents: 0,
  requestId: reqId(), ...APP_US, deliverySame: false, deliveryAddress: '1 Main St', deliveryCity: 'Dallas', deliveryRegion: 'Antioquia', deliveryPostalCode: '75201' })),
'errors.deliveryStateRequired', 'entrega en EE. UU. con un estado que no es de la lista');
ok(usState && shared.validateDeliveryRegion('US', 'Antioquia') === 'Elige el estado de entrega de la lista.', 'shared da el mismo mensaje para EE. UU.');
r = await rpc(joe.id, 'solicitar_tarjeta', cards.requestCardArgs({ incomeCents: C(5000), expensesCents: C(1500), debtsCents: 0, requestId: reqId(), ...APP_US }));
const cJoe = cards.parseCard(r.data);
ok(cJoe?.currency === 'USD' && joe.acc.currency === 'USD', `la tarjeta es en la moneda del país (USD)${r.error ? ' — ' + r.error : ''}`);
await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: cJoe.id, p_limit: 1500, p_rate: 1.75, p_concept: 'Ingresos estables verificados.' });
const offJ = cards.parseCard((await rpc(joe.id, 'detalle_tarjeta', { p_card: cJoe.id })).data)?.offer;
ok(offJ?.apr === 21 && offJ.rateEa === null && cardLabels.cardRateText({ currency: 'USD', rate: offJ.rate, rateEa: null, apr: offJ.apr }, tEn) === '1,75 % per month · 21,00 % APR',
  'en USD la oferta trae la APR (tasa mensual × 12, del servidor)');
r = await rpc(joe.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: cJoe.id, requestId: reqId(), offer: { ...offJ, rate: 1.8 } }));
const chJ = expectError(r, 'errors.cardOfferChangedApr', 'aceptar con otra tasa (USD)');
ok(tEn('errors.cardOfferChangedApr', chJ?.params ?? {}).includes('APR'), 'aviso en inglés con la APR');

// ---------- 5b. V2.24.0 (44): tipos, costo de la tarjeta y cobros ----------
let nDoc = 10;
async function newClient(user, first) {
  nDoc++;
  return register(`${user.toLowerCase()}@correo.co`, person({ username: user, firstName: first, lastName: 'Prueba Tipos', docNumber: `10203060${nDoc}`, email: `${user.toLowerCase()}@correo.co` }));
}
/** Solicita (con el tipo pedido), el banco aprueba (con otro tipo o costo si se pide) y el cliente acepta lo que vio. */
async function activeCard(cli, tier, approve = {}) {
  let x = await rpc(cli.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, tier, email: `${cli.id.slice(0, 6)}@correo.co`, requestId: reqId() }));
  const c0 = cards.parseCard(x.data);
  x = await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: c0?.id, p_limit: 2000000, p_rate: 1.5, p_concept: 'Aprobada en la prueba de tipos.', ...approve });
  if (x.error) console.log('    (aprobar)', x.error);
  const off = cards.parseCard((await rpc(cli.id, 'detalle_tarjeta', { p_card: c0?.id })).data);
  x = await rpc(cli.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: c0?.id, requestId: reqId(), offer: off?.offer }));
  if (x.error) console.log('    (aceptar)', x.error);
  return { offered: off, accepted: cards.parseCard(x.data) };
}
const quoteAdv = async (cli, cardId, cents, channel) => rpc(cli.id, 'cotizar_avance_tarjeta', cards.quoteAdvanceArgs({ cardId, amountCents: cents, channel }));
const advance = async (cli, cardId, accId, cents, channel, expectedFeeCents, requestId = reqId()) =>
  rpc(cli.id, 'avance_tarjeta', cards.advanceArgs({ cardId, toAccountId: accId, amountCents: cents, requestId, channel, expectedFeeCents }));

console.log('\naceptar la oferta CON costo: cargo con su comprobante (Premium)');
const premi = await newClient('PremiumCli2026', 'Paula');
// Oferta con un costo y el cliente con la versión vieja del costo: "cambiaron… costo"
let x = await rpc(premi.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, tier: 'PREMIUM', email: 'paula@correo.co', requestId: reqId() }));
const pReqCard = cards.parseCard(x.data);
await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: pReqCard.id, p_limit: 2000000, p_rate: 1.5, p_concept: 'Aprobada en la prueba de tipos.', p_issue_fee: 25000 });
let pOff = cards.parseCard((await rpc(premi.id, 'detalle_tarjeta', { p_card: pReqCard.id })).data);
ok(pOff.offer?.tier === 'PREMIUM' && pOff.offer.issueFeeCents === C(25000) && pOff.offer.fees?.monthlyFeeCents === C(45000) && pOff.offer.fees.freeWithdrawals === null
  && pOff.notice?.message?.includes('Costo de la tarjeta: COP 25.000.'), 'oferta Premium: costo COP 25.000 (lo fija el banco), cuota de manejo COP 45.000 y retiros ilimitados');
const chgFee = expectError(await rpc(premi.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: pReqCard.id, requestId: reqId(), offer: { ...pOff.offer, issueFeeCents: C(10000) } })),
  'errors.cardOfferChangedTier', 'aceptar con un costo que ya no es el de la oferta');
ok(chgFee?.params?.tier === 'Premium' && chgFee.params.fee === 'COP 25.000' && chgFee.params.limit === 'COP 2.000.000'
  && tEn('errors.cardOfferChangedTier', chgFee.params).includes('card fee (COP 25.000)'), 'el aviso trae el tipo, el cupo, la tasa y el costo vigentes (es y en)');
ok(cards.cardOperationKey({ kind: 'aceptar', tier: 'GOLD', issueFeeCents: 0 }) !== cards.cardOperationKey({ kind: 'aceptar', tier: 'GOLD', issueFeeCents: 100 }),
  'la huella de aceptar cambia con el costo de la tarjeta');
const pAccId = reqId();
x = await rpc(premi.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: pReqCard.id, requestId: pAccId, offer: pOff.offer }));
let pCard = cards.parseCard(x.data);
ok(pCard?.status === 'activa' && core.isReceiptCode(pCard.issueFeeReceipt ?? '') && pCard.balances.feesCents === C(25000) && pCard.usedCents === C(25000)
  && pCard.availableCents === C(1975000) && pCard.balances.principalCents === 0,
  `activa con el costo como CARGO (${pCard?.issueFeeReceipt}): cargos COP 25.000, disponible ${fmt(pCard?.availableCents)}${x.error ? ' — ' + x.error : ''}`);
x = await rpc(premi.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: pReqCard.id, requestId: pAccId, offer: pOff.offer }));
ok(cards.parseCard(x.data)?.duplicate === true && cards.parseCard(x.data)?.issueFeeReceipt === pCard.issueFeeReceipt
  && cards.parseCard(x.data)?.balances.feesCents === C(25000), 'reintento: el mismo comprobante del costo (no se cobra dos veces)');
const recIssue = money.parseReceipt((await rpc(premi.id, 'get_receipt', { p_code: pCard.issueFeeReceipt })).data);
ok(recIssue?.kind === 'cargo_tarjeta' && recIssue.card?.kind === 'cargo' && recIssue.card.feeKind === 'costo_tarjeta' && recIssue.card.fees.length === 1
  && recIssue.card.feesTotalCents === C(25000) && recIssue.toName === 'Ingresos por comisiones de tarjetas' && recIssue.toNumber === null,
  'comprobante del costo: tipo cargo_tarjeta, cobro "costo_tarjeta" hacia Ingresos por comisiones de tarjetas');
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  const lay = layoutMod.receiptLayout(recIssue, tt, lg, { mode: 'screen', ownAccounts: [premi.acc] });
  const row = (id) => lay.rows.find((y) => y.id === id);
  ok(lay.title === tt('receipt.titleCardFee') && lay.icon === 'card' && row('cardFeeKind')?.value === tt('cards.feeIssue')
    && row('party')?.value === tt('receipt.systemCardFees') && row('source')?.value.includes(pCard.code)
    && row('note')?.value === tt('receipt.defaultCardIssueFee', { code: pCard.code }) && !lay.rows.some((y) => /missing/.test(y.label + y.value)),
    `comprobante del costo (${lg}): "${lay.title}", "${row('party')?.value}", nota "${row('note')?.value}"`);
}
ok(pCard.tier === 'PREMIUM' && pCard.withdrawals?.free === null && cardLabels.withdrawalsText(pCard.withdrawals, tEs) === '0 usados · ilimitados',
  'Premium: retiros ilimitados en el detalle');
let q = cards.parseAdvanceQuote((await quoteAdv(premi, pCard.id, C(50000), 'otra_red')).data);
ok(q && q.feeCents === 0 && q.fees.length === 0 && q.freeWithdrawals === null && q.totalCents === C(50000) && q.tier === 'PREMIUM',
  'Premium en otra red: sin cobro (ilimitados y gratis en todos los cajeros)');
x = await advance(premi, pCard.id, premi.acc.id, C(50000), 'otra_red', 0);
ok(cards.parseCardMoneyResult(x.data)?.feeCents === 0 && cards.parseCardMoneyResult(x.data)?.channel === 'otra_red', `avance Premium en otra red sin cobro${x.error ? ' — ' + x.error : ''}`);
// Cuota de manejo en el corte: la tarjeta se mueve ~40 días al pasado y el banco genera los extractos
await db.exec(`alter table card_movements disable trigger user; alter table credit_cards disable trigger user;`);
await db.query(`update credit_cards set activated_on = $2::date - 40, last_cutoff = null where id = $1`, [pCard.id, TODAY]);
await db.query(`update card_movements set value_date = $2::date - 38, created_at = now() - interval '38 days' where card_id = $1`, [pCard.id, TODAY]);
await db.exec(`alter table card_movements enable trigger user; alter table credit_cards enable trigger user;`);
x = await rpc(admin.id, 'admin_generar_extractos', { p_date: TODAY });
pCard = cards.parseCard((await rpc(premi.id, 'detalle_tarjeta', { p_card: pCard.id })).data);
const cuotas = (pCard.movements?.items ?? []).filter((m) => m.kind === 'cargo' && m.feeKind === 'cuota_manejo');
ok(cuotas.length >= 1 && cuotas.every((m) => m.amountCents === C(45000) && !!m.receiptCode && !!m.feeDetail?.cutoff)
  && pCard.statements.some((st) => st.feesCents >= C(45000)) && pCard.balances.feesCents >= C(25000 + 45000)   // el extracto con la cuota (puede no ser el último según la fecha)
  && pCard.statements.some((st) => st.handlingFeeCents === C(45000) && st.handlingFeeWaived === false),
  `Premium usada: cuota de manejo COP 45.000 cobrada en el corte (${cuotas.length}), en los cargos del extracto (${fmt(pCard.currentStatement?.feesCents)})${x.error ? ' — ' + x.error : ''}`);
ok(cardLabels.feeItemText({ kind: cuotas[0]?.feeKind ?? '', detail: cuotas[0]?.feeDetail }, tEn).startsWith('Monthly fee · statement of')
  && cardLabels.cardMovementLabel('cargo', tEs) === 'Cobro', 'el movimiento de la cuota se lee claro (es y en)');
const recCuota = money.parseReceipt((await rpc(premi.id, 'get_receipt', { p_code: cuotas[0]?.receiptCode })).data);
const layCuota = recCuota && layoutMod.receiptLayout(recCuota, tEn, 'en', { mode: 'pdf', ownAccounts: [premi.acc] });
ok(recCuota?.card?.feeKind === 'cuota_manejo' && layCuota?.rows.find((y) => y.id === 'note')?.value.startsWith('Premium monthly fee · card '),
  `comprobante de la cuota de manejo en inglés: "${layCuota?.rows.find((y) => y.id === 'note')?.value}"`);

console.log('\nGold: 8 retiros gratis al mes y el 9.º con cobro; otra red; cobro cambiado');
const normi = await newClient('NormalCli2026', 'Nora');
let nCard = (await activeCard(normi, 'GOLD', { p_issue_fee: 0 })).accepted;
ok(nCard?.status === 'activa' && nCard.tier === 'GOLD' && nCard.withdrawals?.freeLeft === 8, 'tarjeta Gold activa (sin costo) con 8 retiros gratis');
for (let i = 1; i <= 8; i++) {
  const qi = cards.parseAdvanceQuote((await quoteAdv(normi, nCard.id, C(10000), 'cajero_global_bank')).data);
  x = await advance(normi, nCard.id, normi.acc.id, C(10000), 'cajero_global_bank', qi?.feeCents ?? 0);
  if (i === 1 || i === 8) {
    ok(qi?.feeCents === 0 && qi.withdrawalNumber === i && qi.freeWithdrawalsLeft === 8 - i && !x.error,
      `retiro ${i} del mes: gratis (quedan ${qi?.freeWithdrawalsLeft})${x.error ? ' — ' + x.error : ''}`);
  }
}
nCard = cards.parseCard((await rpc(normi.id, 'detalle_tarjeta', { p_card: nCard.id })).data);
ok(nCard.withdrawals?.used === 8 && nCard.withdrawals.freeLeft === 0 && nCard.balances.feesCents === 0
  && cardLabels.withdrawalsText(nCard.withdrawals, tEs) === '8 usados de 8 gratis · te quedan 0', 'después de 8: usados 8 de 8, sin cobros');
q = cards.parseAdvanceQuote((await quoteAdv(normi, nCard.id, C(10000), 'cajero_global_bank')).data);
ok(q?.feeCents === C(5000) && q.withdrawalNumber === 9 && q.fees.length === 1 && q.fees[0].kind === 'retiro' && q.totalCents === C(15000)
  && q.freeWithdrawalsLeft === 0, `9.º retiro: cobro ${fmt(q?.feeCents)}, total ${fmt(q?.totalCents)} (cotizar_avance_tarjeta, sin mover dinero)`);
const balN = await balance(normi.acc.id);
const unconf = expectError(await advance(normi, nCard.id, normi.acc.id, C(10000), 'cajero_global_bank', null), 'errors.cardAdvanceFeeUnconfirmed',
  '9.º retiro sin confirmar el cobro (app vieja)');
ok(unconf?.params?.amount === 'COP 5.000' && (await balance(normi.acc.id)) === balN, 'no se movió dinero y el aviso trae el cobro');
const changed = expectError(await advance(normi, nCard.id, normi.acc.id, C(10000), 'cajero_global_bank', 0), 'errors.cardAdvanceFeeChanged',
  'cobro cambiado (la app vio 0 y hoy es COP 5.000)');
ok(changed?.params?.amount === 'COP 5.000' && tEn('errors.cardAdvanceFeeChanged', changed.params) === 'The cash advance fee changed: today it is COP 5.000. Review the advance and try again.'
  && (await balance(normi.acc.id)) === balN, 'sin mover dinero; la pantalla re-cotiza y muestra el cobro nuevo');
ok(cards.cardOperationKey({ kind: 'avance', cents: 1, channel: 'cajero_global_bank', feeCents: 0 }) !== cards.cardOperationKey({ kind: 'avance', cents: 1, channel: 'cajero_global_bank', feeCents: 400000 })
  && cards.cardOperationKey({ kind: 'avance', cents: 1, channel: 'otra_red', feeCents: 0 }) !== cards.cardOperationKey({ kind: 'avance', cents: 1, channel: 'cajero_global_bank', feeCents: 0 }),
  'la huella del avance cambia con el canal y con el cobro (otro p_request_id)');
const adv9Id = reqId();
x = await advance(normi, nCard.id, normi.acc.id, C(10000), 'cajero_global_bank', q.feeCents, adv9Id);
const adv9 = cards.parseCardMoneyResult(x.data);
ok(adv9 && adv9.feeCents === C(5000) && adv9.fees.length === 1 && adv9.fees[0].kind === 'retiro' && core.isReceiptCode(adv9.fees[0].receiptCode ?? '')
  && adv9.totalCents === C(15000) && adv9.withdrawalNumber === 9 && adv9.card?.balances.feesCents === C(5000) && (await balance(normi.acc.id)) === balN + 10000,
  `9.º retiro con su cobro: avance ${adv9?.receiptCode} + cargo ${adv9?.fees[0]?.receiptCode}${x.error ? ' — ' + x.error : ''}`);
x = await advance(normi, nCard.id, normi.acc.id, C(10000), 'cajero_global_bank', q.feeCents, adv9Id);
ok(cards.parseCardMoneyResult(x.data)?.duplicate === true && cards.parseCardMoneyResult(x.data)?.fees[0]?.receiptCode === adv9.fees[0].receiptCode
  && (await balance(normi.acc.id)) === balN + 10000, 'reintento del 9.º: el mismo avance y el mismo cobro (no cobra dos veces)');
expectError(await advance(normi, nCard.id, normi.acc.id, C(10000), 'otra_red', q.feeCents, adv9Id), 'errors.requestIdReused', 'mismo id con otro canal');
const recAdv9 = money.parseReceipt((await rpc(normi.id, 'get_receipt', { p_code: adv9.receiptCode })).data);
ok(recAdv9?.card?.channel === 'cajero_global_bank' && recAdv9.card.fees.length === 1 && recAdv9.card.feesTotalCents === C(5000)
  && recAdv9.card.fees[0].detail?.withdrawalNumber === 9, 'comprobante del avance con su cobro (fees) y el canal');
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  const lay = layoutMod.receiptLayout(recAdv9, tt, lg, { mode: 'screen', ownAccounts: [normi.acc] });
  const fee = lay.rows.find((y) => y.id === 'cardFeeItem');
  ok(lay.rows.find((y) => y.id === 'cardChannel')?.value === tt('cards.channelGb') && fee?.value === core.formatMoney(C(5000), 'COP', lg)
    && fee.label.includes(tt('cards.withdrawalNumber', { n: 9 })) && fee.sub === adv9.fees[0].receiptCode
    && lay.rows.find((y) => y.id === 'cardFeesTotal')?.value === core.formatMoney(C(5000), 'COP', lg),
    `avance (${lg}): canal, "${fee?.label}" ${fee?.value} con su comprobante y el total de cobros`);
}
const recFee9 = money.parseReceipt((await rpc(normi.id, 'get_receipt', { p_code: adv9.fees[0].receiptCode })).data);
const layFee9 = recFee9 && layoutMod.receiptLayout(recFee9, tEn, 'en', { mode: 'screen', ownAccounts: [normi.acc] });
ok(recFee9?.card?.feeKind === 'retiro' && recFee9.card.relatedReceipt === adv9.receiptCode
  && layFee9?.rows.find((y) => y.id === 'cardRelated')?.value === adv9.receiptCode
  && layFee9.rows.find((y) => y.id === 'note')?.value === `Withdrawal fee, withdrawal no. 9 this month (Gold card) · card ${nCard.code}`,
  `comprobante del cobro por retiro, ligado al avance: "${layFee9?.rows.find((y) => y.id === 'note')?.value}"`);
// Otra red: el 10.º retiro suma dos cobros (retiro + otra red), cada uno con su comprobante
q = cards.parseAdvanceQuote((await quoteAdv(normi, nCard.id, C(10000), 'otra_red')).data);
ok(q?.feeCents === C(5000 + 9000) && q.fees.map((f) => f.kind).join('+') === 'retiro+otra_red' && q.channel === 'otra_red',
  `otra red: cobro por retiro + cobro de otra red = ${fmt(q?.feeCents)}`);
x = await advance(normi, nCard.id, normi.acc.id, C(10000), 'otra_red', q.feeCents);
const adv10 = cards.parseCardMoneyResult(x.data);
ok(adv10?.fees.length === 2 && adv10.fees.every((f) => core.isReceiptCode(f.receiptCode ?? '')) && adv10.card?.balances.feesCents === C(5000 + 14000),
  `10.º retiro en otra red: dos cargos separados con su comprobante${x.error ? ' — ' + x.error : ''}`);
const recAdv10 = money.parseReceipt((await rpc(normi.id, 'get_receipt', { p_code: adv10.receiptCode })).data);
ok(recAdv10?.description === `Avance de la tarjeta ${nCard.code} en cajero de otra red`
  && layoutMod.receiptLayout(recAdv10, tEn, 'en', { mode: 'screen', ownAccounts: [normi.acc] }).rows.find((y) => y.id === 'note')?.value
    === `Cash advance from card ${nCard.code} at another network's ATM`, 'la descripción del avance en otra red se traduce');
const movsN = cards.parseCardMovements((await rpc(normi.id, 'movimientos_tarjeta', cards.cardMovementsArgs(nCard.id, 0, 50))).data);
const feesN = movsN.items.filter((m) => m.kind === 'cargo');
if (feesN.length !== 3 || !feesN.every((m) => m.feeKind && !!m.receiptCode && !!m.relatedReceiptCode)) console.log('    cargos:', JSON.stringify(feesN.map((m) => [m.feeKind, m.receiptCode, m.relatedReceiptCode])));
ok(feesN.length === 3 && feesN.every((m) => m.feeKind && !!m.receiptCode && !!m.relatedReceiptCode)
  && movsN.items.some((m) => m.kind === 'avance' && m.channel === 'otra_red')
  && cardLabels.feeItemText({ kind: feesN.find((m) => m.feeKind === 'otra_red')?.feeKind ?? '' }, tEn) === 'Other network ATM fee',
  'movimientos: cada cobro es un "cargo" con su tipo legible, su comprobante y el avance al que pertenece');
// El avance más su cobro no puede pasar el disponible
await db.exec(`alter table credit_cards disable trigger user;`);
await db.query(`update credit_cards set principal_balance = credit_limit - fees_balance - 12000 where id = $1`, [nCard.id]);
await db.exec(`alter table credit_cards enable trigger user;`);
const over = expectError(await quoteAdv(normi, nCard.id, C(10000), 'cajero_global_bank'), 'errors.cardAdvanceFeeOverLimit', 'avance + cobro por encima del disponible');
ok(over?.params?.total === 'COP 15.000' && over.params.amount === 'COP 12.000', `el aviso trae el avance más su cobro (${over?.params?.total}) y el disponible`);
expectError(await rpc(normi.id, 'cotizar_avance_tarjeta', { p_card: nCard.id, p_amount: 10000, p_channel: 'satelite' }), 'errors.cardChannelRequired', 'canal que no existe');
ok(cards.quoteAdvanceArgs({ cardId: 'x', amountCents: 100, channel: 'satelite' }).p_channel === 'cajero_global_bank', 'la app solo envía canales válidos (por defecto, cajero Global Bank)');

console.log('\nBásica: cada retiro cobra; el banco cambia el tipo pedido');
const basi = await newClient('BasicaCli2026', 'Beto');
const bas = await activeCard(basi, 'GOLD', { p_tier: 'BASICA', p_issue_fee: 0 });
ok(bas.offered?.requestedTier === 'GOLD' && bas.offered.offer?.tier === 'BASICA' && bas.accepted?.tier === 'BASICA'
  && tEs('cards.tierChangedByBank', { requested: 'Gold', offered: 'Básica' }) === 'Pediste la tarjeta Gold; el banco te ofrece la Básica.',
  'pidió Gold y el banco ofreció Básica (la app lo avisa); al aceptar queda Básica');
q = cards.parseAdvanceQuote((await quoteAdv(basi, bas.accepted.id, C(20000), 'cajero_global_bank')).data);
ok(q?.feeCents === C(6000) && q.freeWithdrawals === 0 && q.withdrawalNumber === 1, 'Básica: el 1.er retiro ya cobra COP 6.000');
x = await advance(basi, bas.accepted.id, basi.acc.id, C(20000), 'cajero_global_bank', q.feeCents);
ok(cards.parseCardMoneyResult(x.data)?.card?.balances.feesCents === C(6000), `avance Básica con su cobro${x.error ? ' — ' + x.error : ''}`);
q = cards.parseAdvanceQuote((await quoteAdv(basi, bas.accepted.id, C(20000), 'otra_red')).data);
ok(q?.feeCents === C(6000 + 9000) && q.fees.length === 2, 'Básica en otra red: retiro + otra red');

console.log('\nBásica (46): cuota de manejo SOLO los meses con uso (exonerada sin uso, cobrada con uso)');
ok(bas.accepted?.tierRules?.monthlyFeeCents === C(15000) && bas.accepted.tierRules.monthlyFeeOnlyWithUse === true,
  'la Básica aprobada con la 46 trae cuota de manejo COP 15.000 que solo se cobra con uso');
/** Mueve la tarjeta ~40 días al pasado y genera los extractos (como el banco). */
async function pastCutoff(cardId, days = 40, movDays = 38) {
  await db.exec(`alter table card_movements disable trigger user; alter table credit_cards disable trigger user;`);
  await db.query(`update credit_cards set activated_on = $2::date - $3::int, last_cutoff = null where id = $1`, [cardId, TODAY, days]);
  await db.query(`update card_movements set value_date = $2::date - $3::int, created_at = now() - make_interval(days => $3::int) where card_id = $1`, [cardId, TODAY, movDays]);
  await db.exec(`alter table card_movements enable trigger user; alter table credit_cards enable trigger user;`);
  return rpc(admin.id, 'admin_generar_extractos', { p_date: TODAY });
}
const basNo = await newClient('BasicaSinUso26', 'Sara');
const bNo = (await activeCard(basNo, 'BASICA', { p_issue_fee: 0 })).accepted;
// Una compra en el PRIMER periodo y nada después: el periodo siguiente (con saldo, sin uso) exonera la cuota
await rpc(basNo.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: bNo.id, amountCents: C(30000), merchant: 'Tienda Norte', requestId: reqId() }));
x = await pastCutoff(bNo.id, 75, 72);
const bNoDet = cards.parseCard((await rpc(basNo.id, 'detalle_tarjeta', { p_card: bNo.id })).data);
const waived = bNoDet?.statements.filter((st) => st.handlingFeeWaived === true) ?? [];
const cuotasNo = (bNoDet?.movements?.items ?? []).filter((m) => m.feeKind === 'cuota_manejo');
ok(waived.length >= 1 && waived.every((st) => st.handlingFeeCents === 0) && bNoDet.statements.length === waived.length + cuotasNo.length
  && cuotasNo.every((m) => m.amountCents === C(15000))
  && tEs('cards.stmtHandlingWaived') === 'Cuota de manejo exonerada: no usaste la tarjeta en este periodo.'
  && tEn('cards.stmtHandlingWaived').startsWith('Monthly fee waived'),
  `periodo sin compras ni avances: cuota EXONERADA (${waived.length}); con uso, cobrada (${cuotasNo.length})${x.error ? ' — ' + x.error : ''}`);
const basUse = await newClient('BasicaConUso26', 'Tomas');
const bUse = (await activeCard(basUse, 'BASICA', { p_issue_fee: 0 })).accepted;
await rpc(basUse.id, 'compra_tarjeta', cards.purchaseArgs({ cardId: bUse.id, amountCents: C(30000), merchant: 'Tienda Centro', requestId: reqId() }));
x = await pastCutoff(bUse.id);
const bUseDet = cards.parseCard((await rpc(basUse.id, 'detalle_tarjeta', { p_card: bUse.id })).data);
const cuotaB = (bUseDet?.movements?.items ?? []).filter((m) => m.kind === 'cargo' && m.feeKind === 'cuota_manejo');
ok(cuotaB.length >= 1 && cuotaB.every((m) => m.amountCents === C(15000)) && bUseDet.statements.some((st) => st.handlingFeeCents === C(15000) && st.handlingFeeWaived === false),
  `con una compra en el periodo: cuota de manejo COP 15.000 COBRADA (${cuotaB.length})${x.error ? ' — ' + x.error : ''}`);

console.log('\ncambio de tipo programado (admin_cambiar_tipo_tarjeta)');
x = await rpc(admin.id, 'admin_cambiar_tipo_tarjeta', { p_card: bas.accepted.id, p_tier: 'PREMIUM', p_reason: 'Cliente con buen comportamiento.' });
const basNext = cards.parseCard((await rpc(basi.id, 'detalle_tarjeta', { p_card: bas.accepted.id })).data);
ok(basNext?.tier === 'BASICA' && basNext.tierNext?.tier === 'PREMIUM' && !!basNext.tierNext.effectiveFrom && basNext.tierNext.rules?.monthlyFeeCents === C(45000)
  && tEn('cards.tierNextValue', { tier: cardLabels.cardTierLabel('PREMIUM', tEn), date: basNext.tierNext.effectiveFrom }).startsWith('Changes to Premium from'),
  `el periodo en curso sigue Básica; Premium desde el ${basNext?.tierNext?.effectiveFrom}${x.error ? ' — ' + x.error : ''}`);

// ---------- 6. Etiquetas y textos ----------
console.log('\netiquetas');
ok(cards.CARD_STATUSES.every((s) => !/missing/.test(cardLabels.cardStatusText(s, tEs).label + cardLabels.cardStatusText(s, tEn).label)),
  'cada estado de la tarjeta tiene etiqueta en es y en');
ok(cards.CARD_MOVEMENT_KINDS.every((k) => !/missing/.test(cardLabels.cardMovementLabel(k, tEn))), 'cada tipo de movimiento tiene etiqueta');
ok(tEn('cards.notInTotal').includes('does not add'), 'aviso: la deuda de la tarjeta no suma al saldo total');
// Tarjeta visual de Inicio: estado según la tarjeta vigente (sin tarjeta → "Pedir tarjeta" con los 3 tipos)
const vis = (c) => cardLabels.cardVisualState(c, (d) => d ?? '', tEs);
const base = { id: 'x', code: 'TC-4F2A9C1B', tier: 'GOLD', requestedTier: 'GOLD', delivery: null };
ok(vis(null).mode === 'none' && vis({ ...base, status: 'rechazada' }).mode === 'none' && vis(null).status === 'Aún no la tienes'
  && vis({ ...base, status: 'en_estudio' }).status === 'En estudio' && vis({ ...base, status: 'aprobada' }).status === 'Tienes una oferta: revísala'
  && vis({ ...base, status: 'activa', delivery: { status: 'enviada', deliveryBy: '2026-12-01' } }).status === 'En camino · llega antes del 2026-12-01'
  && vis({ ...base, status: 'activa', delivery: { status: 'entregada', deliveryBy: '2026-12-01' } }).mode === 'active'
  && vis({ ...base, status: 'activa' }).last4 === '•••• 9C1B' && vis({ ...base, status: 'bloqueada' }).mode === 'blocked'
  && cardLabels.cardVisualState(null, (d) => d ?? '', tEn).status === 'You don\'t have one yet' && tEn('cards.visualActivate') === 'Request card' && tEs('cards.visualActivate') === 'Pedir tarjeta',
  'tarjeta visual de Inicio: sin tarjeta "Pedir tarjeta", en estudio, oferta, en camino, activa (•••• 9C1B) y bloqueada (es y en)');
ok(cards.cardCodeFromDescription(`Pago de la tarjeta ${card.code}`, 'pago_tarjeta') === card.code && cards.cardCodeFromDescription(`Pago de la tarjeta ${card.code}`, 'transferencia') === null,
  'el código TC-… se lee solo de las descripciones de tarjeta');

// ---------- 49: flujo completo sin cupo pedido: pendiente → respuesta → aprobación con envío → aceptar pagando el envío ----------
console.log('\n49 · solicitud sin cupo, pendiente con respuesta, aprobación con envío y entrega');
{
  const sara = await register('sara49@correo.co', person({ username: 'SaraEnvio2026', firstName: 'Sara', lastName: 'Envío Ruiz', docNumber: '1020305099', email: 'sara49@correo.co' }));
  await rpc(admin.id, 'admin_credit', { p_account: sara.acc.id, p_amount: 500000, p_description: null, p_request_id: reqId() });
  let x = await rpc(sara.id, 'solicitar_tarjeta', cards.requestCardArgs({ ...reqC, email: 'sara49@correo.co', requestId: reqId() }));
  let sc = cards.parseCard(x.data);
  ok(sc?.status === 'en_estudio' && sc.requestedLimitCents === null && sc.application?.employmentStatus === 'EMPLEADO'
    && sc.application.monthlyDebtsCents === C(200000) && !!sc.application.authorizedBureauAt, `solicitud sin cupo con datos laborales y autorizaciones${x.error ? ' — ' + x.error : ''}`);
  x = await rpc(admin.id, 'admin_pendiente_tarjeta', { p_card: sc.id, p_request: 'Envía tu certificado laboral reciente.' });
  sc = cards.parseCard((await rpc(sara.id, 'detalle_tarjeta', { p_card: sc.id })).data);
  ok(sc?.notice?.kind === 'pendiente' && sc.info?.pending === true && /certificado laboral/.test(sc.notice.infoRequest ?? '')
    && cardLabels.noticeText(sc.notice, { date: (d) => d ?? '' }, fmt, tEs).startsWith('Tu solicitud de tarjeta Gold está pendiente. El banco necesita: Envía tu certificado laboral reciente'),
    `pendiente: el cliente ve qué pide el banco${x.error ? ' — ' + x.error : ''}`);
  expectError(await rpc(sara.id, 'responder_solicitud_tarjeta', { p_card: sc.id, p_message: 'ok' }), 'errors.cardInfoReplyLength', 'respuesta muy corta');
  x = await rpc(sara.id, 'responder_solicitud_tarjeta', { p_card: sc.id, p_message: 'Ya lo envié: trabajo en Acme desde 2023.' });
  sc = cards.parseCard(x.data);
  ok(!x.error && sc?.info?.pending === false && sc.notice === null && sc.studyStage === 'respondida', 'el cliente responde y la solicitud vuelve al estudio');
  expectError(await rpc(sara.id, 'responder_solicitud_tarjeta', { p_card: sc.id, p_message: 'Otra respuesta más' }), 'errors.cardNoInfoRequested', 'no responde dos veces');
  x = await rpc(admin.id, 'admin_aprobar_tarjeta', { p_card: sc.id, p_limit: 2500000, p_rate: 1.5, p_concept: 'Certificado laboral verificado.',
    p_shipping_fee: 15000, p_shipping_note: 'Mensajería a Bogotá', p_conditions: 'Cupo revisable en 6 meses.' });
  sc = cards.parseCard((await rpc(sara.id, 'detalle_tarjeta', { p_card: sc.id })).data);
  const off = sc?.offer;
  ok(off?.shippingFeeCents === C(15000) && off.shippingNote === 'Mensajería a Bogotá' && off.conditions === 'Cupo revisable en 6 meses.'
    && sc.notice?.shippingFeeCents === C(15000) && sc.notice.creditLimitCents === C(2500000) && cards.cardOfferIsComplete(off),
    `oferta con cupo asignado, valor del envío y condiciones${x.error ? ' — ' + x.error : ''}`);
  const a1 = cards.acceptCardArgs({ cardId: sc.id, requestId: 'x', offer: off, shippingAccountId: sara.acc.id });
  ok(a1.p_shipping_fee === 15000 && a1.p_shipping_account === sara.acc.id, 'acceptCardArgs: confirma el envío y la cuenta de pago');
  expectError(await rpc(sara.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: sc.id, requestId: reqId(), offer: off })),
    'errors.cardShippingAccountRequired', 'sin cuenta para el envío');
  expectError(await rpc(sara.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: sc.id, requestId: reqId(), offer: { ...off, shippingFeeCents: C(1000) }, shippingAccountId: sara.acc.id })),
    'errors.cardOfferChangedShipping', 'si el valor del envío cambió');
  const bal0 = await balance(sara.acc.id);
  x = await rpc(sara.id, 'aceptar_oferta_tarjeta', cards.acceptCardArgs({ cardId: sc.id, requestId: reqId(), offer: off, shippingAccountId: sara.acc.id }));
  sc = cards.parseCard(x.data);
  const shipRec = sc?.shippingReceipt ? money.parseReceipt((await rpc(sara.id, 'get_receipt', { p_code: sc.shippingReceipt })).data) : null;
  ok(sc?.status === 'activa' && !!sc.shippingReceipt && await balance(sara.acc.id) === bal0 - 15000 && sc.availableCents === C(2500000)
    && sc.shipping?.paid === true && sc.delivery?.status === 'pendiente_emision' && !!shipRec,
    `al aceptar, el envío se paga desde la cuenta (comprobante ${sc?.shippingReceipt}) y el cupo queda completo${x.error ? ' — ' + x.error : ''}`);
  for (const [st, extra] of [['en_preparacion', {}], ['pendiente_despacho', {}], ['enviada', { p_carrier: 'Servientrega', p_tracking: 'SV-1' + '23' }], ['en_transito', {}]]) {
    await rpc(admin.id, 'admin_entrega_tarjeta', { p_card: sc.id, p_status: st, p_note: null, ...extra });
  }
  const dv = cards.parseCard((await rpc(sara.id, 'detalle_tarjeta', { p_card: sc.id })).data)?.delivery;
  ok(dv?.status === 'en_transito' && dv.carrier === 'Servientrega' && dv.tracking === 'SV-123' && !!dv.dispatchedOn
    && cardLabels.deliveryStatusLabel('en_transito', tEs) === 'En tránsito' && cardLabels.deliveryStatusLabel('pendiente_emision', tEn) === 'Pending issuance',
    'el cliente sigue la entrega: transportadora, guía, fecha de despacho y estado (es y en)');
}

const sum = (await db.query(`select coalesce(sum(amount), 0)::numeric as s from ledger_entries`)).rows[0].s;
ok(Number(sum) === 0, 'libro mayor: todas las transacciones suman cero');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
