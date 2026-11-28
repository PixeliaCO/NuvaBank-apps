// =============================================================
// GlobitiFib · movil-comun/tests/check-loans-rpc.mjs  (Paso 8.5)
// Prueba de punta a punta de los CRÉDITOS de las apps y de la estructura de
// los comprobantes, SIN celular. Arma los argumentos EXACTOS que envía lib/api
// (lib/api/loanPayload.js) y llama a las funciones REALES de
// supabase/schema.sql en un PostgreSQL 17 en memoria (PGlite), como el rol
// "authenticated" con la sesión de cada usuario (igual que PostgREST):
//  1. shared/validation.js: LOAN_PURPOSES = _loan_purposes() y los validadores
//     de ingresos y gastos con los MISMOS mensajes del servidor;
//  2. flujo completo: simular (cuota, E.A., capacidad), solicitar (con
//     reintento duplicate), aprobar como admin (oferta), aceptar (desembolso,
//     idempotente), pagar cuota, mora simulada cambiando fechas, "El valor a
//     pagar cambió…", abono por cuota y por plazo, pagar todo, paz y salvo;
//  3. avisos (mis_avisos_prestamos) y sus textos;
//  4. los errores del servidor se traducen con lib/errors/table.json a una
//     clave que existe en es.json y en.json;
//  5. comprobantes: estructura de banco real (receiptLayout) por tipo y
//     dirección, enmascarado en pantalla / PDF / texto, PDF sin saldos y con
//     el QR en SVG, y validación del QR (parseReceiptQr).
//  6. V2.8.0 (28): aceptar con tasa E.A., mora E.A., cuota y versión de la
//     oferta (y la oferta rehecha), pagar la cuota con su número y los pagos de
//     créditos con el banco cerrado (B-3).
//  7. V2.23.0 (43): los soportes de ingresos ya NO se piden (el detalle no los
//     trae, registrar_soporte_prestamo no se puede ejecutar y su mensaje está
//     traducido); aprobar sobre la capacidad exige p_policy_exception y con
//     ingresos incoherentes exige admin_revisar_ingresos antes.
//  8. V2.21.0 – V2.23.0 (41, 43): cotización (vigente, vencida, usada, que no
//     corresponde), etapas del proceso, aclaración y respuesta, oferta definitiva
//     con cambios frente a la cotización, pago parcial y su comprobante,
//     reestructuración (antes/después, versión, aceptar), liquidación, en es y en.
//
// Uso (Node 22.18+ o 23.6+, que leen TypeScript sin compilar):
//   cd supabase/tests && npm install   (solo la primera vez: trae PGlite)
//   npm run test:loans   (en android/ o ios/; necesita qrcode en su node_modules)
// =============================================================

import fs from 'node:fs';
import { esquemaCompleto } from '../../supabase/esquema.mjs';
import { createRequire, registerHooks } from 'node:module';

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
const loans = await import(here('../lib/api/loanPayload.js').href);
const core = await import(here('../lib/accounts/core.js').href);
const labels = await import(here('../lib/loans/labels.ts').href);
const country = await import(here('../lib/api/countryPayload.js').href);
const layoutMod = await import(here('../lib/receipts/receiptLayout.ts').href);
const { receiptPdfHtml } = await import(here('../lib/receipts/receiptPdf.ts').href);
const { pazYSalvoHtml, pazYSalvoRows } = await import(here('../lib/receipts/pazYSalvoPdf.ts').href);
const qr = await import(here('../lib/receipts/receiptQr.js').href);
const { isQrSvg } = await import(here('../lib/receipts/receiptHtml.js').href);
const { resolveMessage } = await import(here('../lib/errors/resolve.js').href);
const table = JSON.parse(fs.readFileSync(here('../lib/errors/table.json'), 'utf8'));
const es = JSON.parse(fs.readFileSync(here('../locales/es.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(here('../locales/en.json'), 'utf8'));
// La librería del QR (la misma de react-native-qrcode-svg) desde el node_modules de la app
const appRequire = createRequire(new URL(`file://${process.cwd().replace(/\\/g, '/')}/package.json`));
let QRCode = null;
try { QRCode = appRequire('qrcode'); } catch { QRCode = null; }

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘', m); } };

// Traductor igual al de la app (i18n-js: %{var})
const flat = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
const makeT = (dict) => (key, params = {}) => {
  const v = flat(dict, key);
  if (typeof v !== 'string') return `[missing "${key}" translation]`;
  return v.replace(/%\{(\w+)\}/g, (_, n) => (params[n] === undefined ? '' : String(params[n])));
};
const tEs = makeT(es);
const tEn = makeT(en);

// ---------- 1. Reglas compartidas ----------
console.log('shared/validation.js (créditos)');
ok(shared.LOAN_PURPOSES.length === 8 && shared.LOAN_PURPOSES.every((o) => o.code && o.es && o.en), 'LOAN_PURPOSES: 8 destinos con etiqueta es/en');
ok(shared.validateMonthlyIncome('') === 'Escribe tus ingresos mensuales (mayores que cero).'
  && shared.validateMonthlyIncome('0') === 'Escribe tus ingresos mensuales (mayores que cero).'
  && shared.validateMonthlyIncome('1.250.000') === '' && shared.validateMonthlyIncome(2500000) === '',
  'ingresos: vacío o cero rechazados; "1.250.000" y números aceptados');
ok(shared.validateMonthlyIncome('1250000,50') === 'Los ingresos y gastos mensuales deben ser en pesos, sin centavos.'
  && shared.validateMonthlyIncome(10000000001) === 'Los ingresos mensuales parecen demasiado altos. Revisa el valor.',
  'ingresos: con centavos y demasiado altos (mismos mensajes del servidor)');
ok(shared.validateMonthlyExpenses('', 1000) === 'Escribe tus gastos mensuales (cero o más).'
  && shared.validateMonthlyExpenses('0', 1000) === '' && shared.validateMonthlyExpenses('1000', 1000) === 'Tus gastos mensuales deben ser menores que tus ingresos.',
  'gastos: obligatorios, pueden ser 0 y deben ser menores que los ingresos');
ok(shared.validateLoanPurpose('salud') === '' && shared.validateLoanPurpose('VIAJE') === 'Elige el destino del crédito.',
  'destino: de la lista (sin importar mayúsculas)');
for (const m of [shared.validateMonthlyIncome(''), shared.validateMonthlyExpenses('', 1), shared.validateLoanPurpose('')]) {
  const f = resolveMessage(table, m);
  ok(f && typeof flat(es, f.key) === 'string' && typeof flat(en, f.key) === 'string', `mensaje traducido: "${m}" → ${f?.key}`);
}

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
  -- V2.8.0 (28): lo mínimo de Supabase Storage (igual que supabase/tests): buckets,
  -- objetos con RLS y storage.foldername. Una subida de la app = un INSERT en
  -- storage.objects como el usuario (lo que hace la API de Storage con su JWT).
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
await db.exec(esquemaCompleto());   // schema.sql + supabase/migraciones/
console.log('\n✔ esquema cargado');

const purposes = (await db.query(`select public._loan_purposes() as p`)).rows[0].p;
ok(JSON.stringify(shared.codesOf(shared.LOAN_PURPOSES)) === JSON.stringify(purposes), 'LOAN_PURPOSES = _loan_purposes() del servidor (mismo orden)');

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
  const acc = (await db.query(`select id, number, alias, type from accounts where owner_id = $1 and is_primary`, [id])).rows[0];
  return { id, acc };
}
const laura = await register('laura@correo.co', person({ username: 'LauraGomez2026', firstName: 'Laura', lastName: 'Gómez Díaz', docNumber: '1020304050', email: 'laura@correo.co' }));
const pedro = await register('pedro@correo.co', person({ username: 'PedroRuiz2026', firstName: 'Pedro', lastName: 'Ruiz Mora', docNumber: '1020304051', email: 'pedro@correo.co' }));
const admin = await register('admin@correo.co', person({ username: 'JefeBanco2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020304053', email: 'admin@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
const sofia = await register('sofia@mail.us', person({
  username: 'SofiaSmith2012', firstName: 'Sofía', lastName: 'Smith', birthDate: yearsAgo(12), citizenship: 'US',
  country: 'US', docType: 'PASAPORTE', docNumber: 'a12345678', phone: '(202) 555-0123', email: 'sofia@mail.us',
  address: '100 Main Street Apt 4', city: 'Miami', region: 'Florida', postalCode: '33101-1234',
  occupation: 'EN_FORMACION', employmentStatus: 'EN_FORMACION', annualIncome: 'SIN_INGRESOS', sourceOfFunds: 'APOYO_FAMILIAR',
  gName: 'Ana Smith', gRelationship: 'MADRE', gDocType: 'PASAPORTE', gDocNumber: 'G7900001', gPhone: '305-555-0188',
  gEmail: 'Ana.Smith@Mail.us', gBirthDate: yearsAgo(40), gAuthorized: true,
}));
ok(laura.acc && pedro.acc && sofia.acc, 'clientes registrados como lo hace la app (incluida una menor de edad)');

const TYPES = {
  p_account: 'uuid', p_amount: 'numeric', p_months: 'int', p_rate: 'numeric', p_monthly_income: 'numeric',
  p_monthly_expenses: 'numeric', p_purpose: 'text', p_request_id: 'uuid', p_loan: 'uuid', p_accept: 'boolean',
  p_expected_amount: 'numeric', p_option: 'text', p_reason: 'text', p_code: 'text', p_description: 'text', p: 'jsonb',
  p_from: 'uuid', p_to_number: 'text',
  // V2.8.0 (28)
  p_concept: 'text', p_rate_ea: 'numeric', p_installment: 'numeric', p_late_rate_ea: 'numeric', p_offer_version: 'bigint',
  p_path: 'text', p_kind: 'text', p_document: 'uuid', p_status: 'text', p_note: 'text',
  // 41 – 43
  p_quote_id: 'uuid', p_policy_exception: 'text', p_message: 'text', p_id: 'uuid', p_version: 'int', p_months_new: 'int',
  p_condone_late: 'boolean', p_date: 'date', p_card: 'uuid', p_receipt: 'text',
  // V2.20.0 (40)
  p_expected_rate: 'numeric',
};
// pagar_cuota recibe p_installment como int (en aceptar_oferta_prestamo es la cuota en pesos)
const typeOf = (fn, k) => (fn === 'pagar_cuota' && k === 'p_installment' ? 'int' : TYPES[k]);
async function rpc(uid, fn, args = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}::${typeOf(fn, k)}`).join(', ')}) as r`;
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
/** SQL directo como el usuario (rol authenticated + su JWT): así sube un archivo la API de Storage. */
async function asUser(uid, sql, values = []) {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const rows = (await db.query(sql, values)).rows;
    await db.exec('commit');
    return { rows };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message };
  }
}
const balance = async (accId) => Number((await db.query(`select balance from accounts where id = $1`, [accId])).rows[0].balance);
const curOfAcc = async (id) => (await db.query(`select currency from accounts where id = $1`, [id])).rows[0]?.currency;
const reqId = () => crypto.randomUUID();
function expectError(res, key, label) {
  const found = res.error ? resolveMessage(table, res.error) : null;
  const exists = found && typeof flat(es, found.key) === 'string' && typeof flat(en, found.key) === 'string';
  ok(!!res.error && found?.key === key && exists, `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
  return found;
}
const C = (pesos) => pesos * 100;   // centavos

// Fondos de Laura para pagar
await rpc(admin.id, 'admin_credit', { p_account: laura.acc.id, p_amount: 5000000, p_description: null, p_request_id: reqId() });
await db.query(`update settings set require_beneficiary = false where id = 1`);

// ---------- 2. Simular y solicitar ----------
console.log('\nsimular_prestamo y solicitar_prestamo');
let r = await rpc(laura.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(1200000), months: 12, incomeCents: C(3000000), expensesCents: C(1000000) }));
const sim = loans.parseSimulation(r.data);
ok(sim && sim.months === 12 && sim.schedule.length === 12 && sim.installmentCents > 0, `simulación: cuota ${core.formatCOP(sim?.installmentCents)} a 12 meses`);
// V2.20.0 (40): tasa por defecto 1,00 % mensual (12,68 % E.A.) y mora 1,50 % (19,56 % E.A.)
ok(sim && sim.rate === 1 && sim.rateEa === 12.68 && loans.formatRate(sim.rateEa) === '12,68 %', `tasa 1,00 % mensual = ${loans.formatRate(sim?.rateEa)} E.A.`);
ok(sim && sim.lateRate === 1.5 && sim.lateRateEa === 19.56 && sim.rateSource === 'vigente' && sim.currency === 'COP',
  `mora ${loans.formatRate(sim?.lateRate)} mensual (${loans.formatRate(sim?.lateRateEa)} E.A.) y rate_source = vigente`);

// ---------- V2.20.0 (40): la tasa la fija el banco ----------
console.log('\ntasa fijada por el banco (40): simular sin tasa y solicitar con la tasa esperada');
const simArgs40 = loans.simulateArgs({ amountCents: C(1200000), months: 12, incomeCents: C(3000000), expensesCents: C(1000000), purpose: 'educacion' });
ok(!('p_rate' in simArgs40) && simArgs40.p_purpose === 'EDUCACION'
  && !('p_purpose' in loans.simulateArgs({ amountCents: C(1200000), months: 12 })),
  'simulateArgs: nunca envía p_rate; el destino va en mayúsculas solo si se eligió');
r = await rpc(laura.id, 'simular_prestamo', simArgs40);
ok(loans.parseSimulation(r.data)?.installmentCents === sim.installmentCents, 'simular con el destino (COP): la misma cuota con la tasa vigente');
ok(loans.expectedRateOf(sim) === 1 && loans.expectedRateOf({ currency: 'USD', rate: 1.5, apr: 18 }) === 18 && loans.expectedRateOf(null) === null,
  'expectedRateOf: COP → la tasa mensual mostrada; USD → la APR mostrada');
const fixed = expectError(await rpc(laura.id, 'simular_prestamo', { ...simArgs40, p_rate: 1.5 }), 'errors.loanRateFixed', 'un cliente que manda otra tasa');
ok(fixed?.params?.rate === '1,00 %' && fixed?.params?.ea === '12,68 %'
  && tEs('errors.loanRateFixed', fixed.params) === 'La tasa de interés la fija el banco: hoy es 1,00 % mensual (12,68 % E.A.). Vuelve a simular.'
  && tEn('errors.loanRateFixed', fixed.params).startsWith('The interest rate is set by the bank: today it is 1,00 % per month (12,68 % effective annual)'),
  `"la fija el banco" traducido en los dos idiomas: ${tEn('errors.loanRateFixed', fixed?.params ?? {})}`);
r = await rpc(laura.id, 'simular_prestamo', { ...simArgs40, p_rate: 1 });
ok(!r.error && loans.parseSimulation(r.data)?.rate === 1, 'p_rate igual a la vigente: se acepta (no se usa desde la app)');
ok(loans.LOAN_RATE_CHANGED_KEYS.every((k) => typeof flat(es, k) === 'string' && typeof flat(en, k) === 'string'),
  'las claves de "la tasa cambió" existen en es y en');
const loanCount = async () => Number((await db.query(`select count(*) from loans where client_id = $1`, [laura.id])).rows[0].count);
ok(sim && sim.schedule.reduce((a, x) => a + x.principalCents, 0) === C(1200000) && sim.schedule[11].balanceAfterCents === 0,
  'la suma del capital es exactamente el monto y el saldo final queda en 0');
ok(sim && sim.totalToPayCents === sim.totalInterestCents + C(1200000), 'total a pagar = monto + intereses');
ok(sim && sim.capacity && sim.capacity.overCapacity === false && sim.capacity.maxDebtRatio === 40, 'capacidad de pago dentro del máximo (40 %)');
r = await rpc(laura.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(20000000), months: 6, incomeCents: C(1000000), expensesCents: 0 }));
ok(loans.parseSimulation(r.data)?.capacity?.overCapacity === true, 'cuota que supera la capacidad: over_capacity = true (aviso, no bloquea)');
expectError(await rpc(laura.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(50000), months: 12 })), 'errors.loanAmountRange', 'monto fuera del rango');
const termErr = expectError(await rpc(laura.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(500000), months: 7 })), 'errors.loanTermInvalid', 'plazo que no está en la lista');
ok(termErr?.params?.terms === '6, 12, 24 o 36', 'el parámetro del plazo trae la lista de settings');
expectError(await rpc(laura.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(500000), months: 12, incomeCents: C(1000), expensesCents: C(1000) })),
  'errors.loanExpensesOverIncome', 'gastos iguales a los ingresos');

const reqA = { accountId: laura.acc.id, amountCents: C(1200000), months: 12, purpose: 'educacion', incomeCents: C(3000000), expensesCents: C(1000000), requestId: reqId(),
  expectedRate: loans.expectedRateOf(sim) };
const argsA = loans.requestArgs(reqA);
ok(argsA.p_purpose === 'EDUCACION' && argsA.p_amount === 1200000 && argsA.p_monthly_expenses === 1000000 && argsA.p_expected_rate === 1,
  'argumentos: destino en mayúsculas, pesos y p_expected_rate = la tasa mostrada (1,00 %)');
ok(!('p_expected_rate' in loans.requestArgs({ ...reqA, expectedRate: null })), 'sin tasa mostrada no se envía p_expected_rate');
// 40: tasa esperada VIEJA (la app mostró otra): error traducido y no se crea nada
const nBefore = await loanCount();
const stale = expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, expectedRate: 1.8, requestId: reqId() })),
  'errors.loanRateChanged', 'solicitar con la tasa esperada vieja (1,80 %)');
ok(stale?.params?.rate === '1,00 %' && stale?.params?.ea === '12,68 %'
  && tEs('errors.loanRateChanged', stale.params) === 'La tasa de interés cambió: ahora es 1,00 % mensual (12,68 % E.A.). Revisa la simulación y vuelve a enviar la solicitud.'
  && tEn('errors.loanRateChanged', stale.params) === 'The interest rate changed: it is now 1,00 % per month (12,68 % effective annual). Review the simulation and send the application again.',
  'el aviso "la tasa cambió" trae la tasa nueva en español e inglés');
ok(loans.LOAN_RATE_CHANGED_KEYS.includes(stale?.key) && (await loanCount()) === nBefore, 'la pantalla lo reconoce (vuelve a simular) y no se creó ningún crédito');
ok(loans.loanOperationKey({ kind: 'solicitar', accountId: laura.acc.id, cents: 1, expectedRate: 1.8 })
  !== loans.loanOperationKey({ kind: 'solicitar', accountId: laura.acc.id, cents: 1, expectedRate: 1 }),
  'al re-simular con otra tasa la huella cambia (llave de idempotencia nueva)');
// Tasa esperada correcta: se crea y devuelve las condiciones cotizadas (las de la simulación)
r = await rpc(laura.id, 'solicitar_prestamo', argsA);
const sol = loans.parseLoanStatusResult(r.data);
ok(sol && sol.status === 'en_estudio' && sol.duplicate === false && loans.LOAN_CODE_RX.test(sol.code), `solicitud ${sol?.code} en estudio con la tasa esperada correcta`);
ok(sol?.terms && sol.terms.rate === 1 && sol.terms.rateEa === 12.68 && sol.terms.lateRate === 1.5 && sol.terms.lateRateEa === 19.56
  && sol.terms.installmentCents === sim.installmentCents && sol.terms.totalToPayCents === sim.totalToPayCents && sol.terms.currency === 'COP',
  `la respuesta trae la tasa, la mora, la cuota (${core.formatCOP(sol?.terms?.installmentCents)}) y el total de la simulación`);
r = await rpc(laura.id, 'solicitar_prestamo', argsA);
ok(loans.parseLoanStatusResult(r.data)?.duplicate === true && loans.parseLoanStatusResult(r.data)?.id === sol.id
  && loans.parseLoanStatusResult(r.data)?.terms?.installmentCents === sim.installmentCents, 'reintento con el mismo p_request_id: el mismo crédito (duplicate), con sus condiciones');
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, expectedRate: 1.2 })), 'errors.requestIdReused',
  'el mismo p_request_id con otra tasa esperada (por eso la app usa una llave nueva al re-simular)');
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(1300000) })), 'errors.requestIdReused', 'mismo id con otro monto');
expectError(await rpc(sofia.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, accountId: sofia.acc.id, requestId: reqId() })), 'errors.loanMinor', 'menor de edad');
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, purpose: 'VIAJE', requestId: reqId() })), 'errors.loanPurposeRequired', 'destino fuera de la lista');
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, accountId: pedro.acc.id, requestId: reqId() })), 'errors.accountInvalid', 'cuenta ajena');
// Segunda solicitud (para cancelarla) y tercera (supera el máximo de 2)
r = await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(500000), months: 6, requestId: reqId() }));
const sol2 = loans.parseLoanStatusResult(r.data);
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(400000), requestId: reqId() })), 'errors.loanMaxPerClient', 'máximo de créditos vigentes');
r = await rpc(laura.id, 'cancelar_solicitud_prestamo', { p_loan: sol2.id });
ok(loans.parseLoanStatusResult(r.data)?.status === 'cancelado', 'cancelar la solicitud en estudio');
expectError(await rpc(pedro.id, 'detalle_prestamo', { p_loan: sol.id }), 'errors.loanNotFound', 'otro cliente no ve el crédito');
expectError(await rpc(pedro.id, 'cancelar_solicitud_prestamo', { p_loan: sol.id }), 'errors.loanNotFound', 'otro cliente no cancela el crédito');

// Lista y detalle en estudio
r = await rpc(laura.id, 'mis_prestamos');
let list = (r.data ?? []).map(loans.parseLoan);
ok(list.length === 2 && list.every(Boolean) && list.some((l) => l.id === sol.id && l.status === 'en_estudio' && l.capacity?.estimated === true),
  'mis_prestamos: los dos créditos, el de estudio con capacidad estimada');

// ---------- V2.23.0 (43): sin soportes de ingresos ----------
console.log('\nsoportes de ingresos: ya no se piden (43)');
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
let det = loans.parseLoanDetail(r.data);
ok(det && !('documents' in r.data) && !('documents_required' in r.data) && !('documents_folder' in r.data) && !('documents' in det),
  'el detalle ya no trae documents, documents_required ni la carpeta de Storage (la app tampoco los lee)');
r = await rpc(laura.id, 'registrar_soporte_prestamo', { p_loan: sol.id, p_path: `${laura.id}/${sol.id}/x.pdf`, p_kind: 'OTRO' });
ok(!!r.error && /permission denied/i.test(r.error), `registrar_soporte_prestamo sin execute para el cliente: ${r.error}`);
const retired = resolveMessage(table, 'Los soportes de ingresos ya no se piden para los créditos.');
ok(retired?.key === 'errors.supportsRetired' && tEs(retired.key) === 'Los soportes de ingresos ya no se piden para los créditos.'
  && tEn(retired.key) === 'Proof of income is no longer required for loans.', 'el único mensaje de los soportes que queda está traducido en es y en');
ok(!Object.values(table.exact).some((k) => /^errors\.support[A-Z]/.test(k)) && !Object.keys(es.loans).some((k) => /^docs[A-Z]/.test(k))
  && !('supportFolder' in loans) && !('registerSupportArgs' in loans), 'la app ya no tiene textos, claves ni funciones de soportes');
// 43: etapa del proceso en estudio, sin datos internos del banco
ok(det.processStage === 'recibida' && labels.processStageText('recibida', tEs).label === 'Recibida'
  && labels.processStageText('recibida', tEn).label === 'Received', `etapa "${det.processStage}" con texto claro en es y en`);
const raw43 = JSON.stringify(r.data ?? {}) + JSON.stringify((await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id })).data);
ok(!/income_review|analysis_concept|admin_notes|internal_history|debt_policy_exception|"concept"/.test(raw43),
  'el cliente no recibe concepto, notas, revisión de ingresos ni historial interno');

// ---------- Aprobar (admin) y aceptar (desembolso) ----------
console.log('\naprobar (admin) → oferta → aceptar (desembolso)');
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: reqId() })), 'errors.loanNoOffer', 'aceptar sin oferta');
const CONCEPT = 'Ingresos estables y buena capacidad de pago.';
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: sol.id, p_concept: CONCEPT });
ok(!r.error && r.data?.status === 'aprobado', `el administrador aprueba con la tasa por defecto${r.error ? ': ' + r.error : ''}`);
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
ok(det && det.status === 'aprobado' && det.offer && det.offer.schedule.length === 12 && det.offer.expiresAt && det.offer.totalToPayCents > C(1200000),
  'la oferta trae condiciones, tabla, costo total y vigencia');
// 40: aprobar sin tasa usa la COTIZADA al solicitar (1,00 % → 12,68 % E.A.)
ok(det.offer && Number.isSafeInteger(det.offer.version) && det.offer.version > 1e15 && det.offer.rateEa === 12.68 && det.offer.lateRateEa > 0
  && loans.offerIsComplete(det.offer), `la oferta trae su versión (${det.offer?.version}), la E.A. y la mora E.A.`);
ok(det.quotedRate === 1 && det.quotedLateRate === 1.5 && det.quotedInstallmentCents === sim.installmentCents && det.mora === null,
  'detalle (40): la cotización guardada al solicitar y sin bloque de mora antes del desembolso');
r = await rpc(laura.id, 'mis_avisos_prestamos');
let notices = (r.data ?? []).map(loans.parseLoanNotice).filter(Boolean);
ok(notices.some((n) => n.type === 'oferta_disponible' && n.loanId === sol.id && n.offerVersion === det.offer.version && n.lateRateEa === det.offer.lateRateEa),
  'aviso: oferta disponible, con la misma versión y mora de la oferta');
const offerText = labels.loanNoticeText(notices[0], tEs, 'es');
ok(offerText.title.includes(sol.code) && offerText.body.includes('COP 1.200.000'), `texto del aviso: "${offerText.title}"`);
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', { p_loan: sol.id, p_accept: false, p_request_id: reqId() }), 'errors.loanMustAccept', 'p_accept = false');
// M-1: la app envía EXACTAMENTE lo que mostró
const shownOffer = det.offer;
const aArgs = loans.acceptArgs({ loanId: sol.id, requestId: reqId(), offer: shownOffer });
ok(aArgs.p_rate_ea === shownOffer.rateEa && aArgs.p_late_rate_ea === shownOffer.lateRateEa && aArgs.p_installment === shownOffer.installmentCents / 100
  && aArgs.p_offer_version === shownOffer.version, 'argumentos de aceptar: tasa E.A., mora E.A., cuota en pesos y versión de la oferta mostrada');
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', { p_loan: sol.id, p_accept: true, p_request_id: reqId() }), 'errors.loanAcceptUpdateApp', 'app vieja (sin tasa, mora, cuota ni versión)');
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: reqId(), offer: { ...shownOffer, installmentCents: shownOffer.installmentCents + 100 } })),
  'errors.loanOfferChanged', 'otra cuota');
// El admin rehace la oferta (aunque con la MISMA tasa) mientras el cliente la mira: la versión vieja ya no sirve
await new Promise((res) => setTimeout(res, 5));
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: sol.id, p_rate: 1.7, p_concept: CONCEPT });
const r2 = await rpc(admin.id, 'aprobar_prestamo', { p_loan: sol.id, p_rate: 1.8, p_concept: CONCEPT });
ok(!r.error && !r2.error && r2.data?.rate === 1.8 && r2.data?.duplicate === false, 'el administrador rehace la oferta (1,70 %) y vuelve a la MISMA tasa (1,80 %)');
const changed = expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: reqId(), offer: shownOffer })),
  'errors.loanOfferChanged', 'oferta rehecha mientras se miraba (versión vieja)');
ok(changed?.params?.rate === '23,87 %' && /^COP [\d.]+$/.test(changed?.params?.amount ?? '') && tEn('errors.loanOfferChanged', changed.params).includes('23,87 %'),
  `el mensaje trae las condiciones nuevas: ${JSON.stringify(changed?.params)}`);
ok(loans.loanOperationKey({ kind: 'aceptar', loanId: sol.id, version: 1 }) !== loans.loanOperationKey({ kind: 'aceptar', loanId: sol.id, version: 2 }),
  'la huella de aceptar cambia con la versión de la oferta (otro p_request_id)');
// La app recarga y vuelve a mostrar la oferta; el cliente vuelve a aceptar
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
ok(det.offer.version !== shownOffer.version, 'la oferta recargada trae la versión nueva');
const accId = reqId();
const before = await balance(laura.acc.id);
r = await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: accId, offer: det.offer }));
const acc = loans.parseLoanMoneyResult(r.data);
ok(acc && core.isReceiptCode(acc.receiptCode) && acc.duplicate === false && acc.loanStatus === 'activo', `desembolso hecho: ${acc?.receiptCode ?? r.error}`);
ok((await balance(laura.acc.id)) === before + 1200000, 'el dinero llegó a la cuenta del crédito');
r = await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: accId, offer: det.offer }));
ok(loans.parseLoanMoneyResult(r.data)?.duplicate === true && loans.parseLoanMoneyResult(r.data)?.receiptCode === acc.receiptCode
  && (await balance(laura.acc.id)) === before + 1200000, 'reintento con el mismo id: el MISMO comprobante, sin desembolsar dos veces');
r = await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: accId, offer: shownOffer }));
ok(loans.parseLoanMoneyResult(r.data)?.duplicate === true, 'reintento en duda con el mismo id: el desembolso hecho (antes de comparar condiciones)');
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol.id, requestId: reqId(), offer: det.offer })), 'errors.loanNoOffer', 'aceptar otra vez con otro id');

// Comprobante del desembolso
r = await rpc(laura.id, 'get_receipt', { p_code: acc.receiptCode });
const rcDis = money.parseReceipt(r.data);
ok(rcDis && rcDis.kind === 'desembolso_prestamo' && rcDis.direction === 'in' && rcDis.fromName === 'Cartera de créditos GlobitiFib' && rcDis.fromNumber === null,
  'comprobante del desembolso: entra desde la Cartera de créditos (cuenta del sistema, sin número)');

// ---------- Pagar cuota ----------
console.log('\npagar_cuota');
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
ok(det.status === 'activo' && det.installments.length === 12 && det.next && det.next.number === 1 && det.next.lateInterestCents === 0,
  `próxima cuota 1/12: ${core.formatCOP(det.next?.payTodayCents)} (sin mora)`);
ok(det.mora && det.mora.paymentState === 'al_dia' && det.mora.overdueInstallments === 0 && det.mora.lateInterestCents === 0
  && det.mora.lateMethod === 'interes_moratorio' && det.mora.lateRate === det.lateRate
  && JSON.stringify(det.mora.paymentOrder) === '["mora","interes","capital"]',
  'bloque mora (40) recién desembolsado: al día, sin mora, interés moratorio a la tasa del crédito');
ok(tEs('loans.upToDate') === 'Al día' && tEn('loans.upToDate') === 'Up to date', 'indicador "Al día" / "Up to date"');
const pay1 = { loanId: sol.id, accountId: laura.acc.id, expectedCents: det.next.payTodayCents, requestId: reqId(), installment: det.next.number };
ok(loans.installmentPayArgs(pay1).p_expected_amount === det.next.payTodayCents / 100 && loans.installmentPayArgs(pay1).p_installment === 1
  && !('p_installment' in loans.payArgs(pay1)), 'p_expected_amount = pay_today en pesos y p_installment = la cuota que se muestra (solo en pagar_cuota)');
expectError(await rpc(laura.id, 'pagar_cuota', loans.payArgs({ ...pay1, requestId: reqId() })), 'errors.loanInstallmentUpdateApp', 'app vieja (sin el número de la cuota)');
const notNext = expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, installment: 2, requestId: reqId() })),
  'errors.loanInstallmentNotNext', 'otra cuota que no es la que sigue (la app recarga)');
ok(notNext?.params?.number === '1', 'el mensaje dice cuál cuota sigue (1)');
expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, expectedCents: pay1.expectedCents + 100, requestId: reqId() })),
  'errors.loanAmountChanged', '"El valor a pagar cambió" (la app recarga y muestra el nuevo)');
// B-3: con el banco CERRADO los pagos de créditos siguen funcionando
await db.query(`update settings set bank_open = false where id = 1`);
r = await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs(pay1));
const p1 = loans.parseLoanMoneyResult(r.data);
ok(p1 && p1.duplicate === false && p1.loanStatus === 'activo', `cuota 1 pagada con el banco cerrado (B-3): ${p1?.receiptCode ?? r.error}`);
ok(p1?.applied && p1.applied.lateInterestCents === 0 && p1.applied.interestCents === det.next.interestCents
  && p1.applied.principalCents === det.next.principalCents && JSON.stringify(p1.applied.order) === '["mora","interes","capital"]',
  'pagar_cuota (40) devuelve lo aplicado: mora 0, el interés y el capital de la cuota, en ese orden');
expectError(await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(300000), months: 6, requestId: reqId() })),
  'errors.bankClosed', 'con el banco cerrado no se solicita');
await db.query(`update settings set bank_open = true where id = 1`);
r = await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs(pay1));
ok(loans.parseLoanMoneyResult(r.data)?.duplicate === true, 'reintento del pago con el mismo id: duplicate');
expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, installment: 2 })), 'errors.requestIdReused', 'el mismo id con otra cuota');
const paid = expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, requestId: reqId() })),
  'errors.loanInstallmentAlreadyPaid', 'dos toques seguidos: la cuota 1 ya está pagada (no paga la 2)');
ok(paid?.params?.number === '1' && tEs('errors.loanInstallmentAlreadyPaid', paid.params).startsWith('La cuota 1 ya está pagada'), 'el mensaje trae el número de la cuota');
const k1 = loans.loanOperationKey({ kind: 'cuota', loanId: sol.id, accountId: laura.acc.id, expectedCents: 100, installment: 1 });
ok(k1 !== loans.loanOperationKey({ kind: 'cuota', loanId: sol.id, accountId: laura.acc.id, expectedCents: 200, installment: 1 })
  && k1 !== loans.loanOperationKey({ kind: 'cuota', loanId: sol.id, accountId: laura.acc.id, expectedCents: 100, installment: 2 })
  && k1 === loans.loanOperationKey({ kind: 'cuota', loanId: sol.id, accountId: laura.acc.id, expectedCents: 100, installment: 1 }),
  'la huella (p_request_id) cambia si cambia el valor a pagar o la cuota');
expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, accountId: pedro.acc.id, requestId: reqId(), installment: 2 })), 'errors.accountInvalid', 'pagar desde una cuenta ajena');

// ---------- Mora simulada ----------
console.log('\nmora (fechas movidas al pasado)');
// La cuota 2 "venció" hace 10 días (fecha de Bogotá)
await db.query(`update loan_installments set due_date = (now() at time zone 'America/Bogota')::date - 10 where loan_id = $1 and number = 2`, [sol.id]);
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
const inst2 = det.installments.find((x) => x.number === 2);
ok(det.status === 'en_mora' && inst2.status === 'en_mora' && inst2.lateDaysToday > 0 && inst2.lateInterestTodayCents > 0,
  `cuota 2 vencida: ${inst2.lateDaysToday} días, mora ${core.formatCOP(inst2.lateInterestTodayCents)}`);
ok(det.next.number === 2 && det.next.overdue && det.next.payTodayCents === det.next.amountCents + det.next.lateInterestCents,
  'valor de hoy = cuota + mora (sobre el capital)');
// 40: bloque mora del detalle y de mis_prestamos (lo calcula el servidor; la app solo lo muestra)
const mora = det.mora;
ok(mora && mora.paymentState === 'en_mora' && mora.overdueInstallments === 1 && mora.maxLateDays === 10
  && mora.lateInterestCents === det.next.lateInterestCents && mora.overdueAmountCents === det.next.amountCents
  && mora.totalDueTodayCents === det.next.payTodayCents && mora.lateRate === det.lateRate && mora.lateRateEa === det.lateRateEa && mora.currency === 'COP',
  `bloque mora: 1 cuota vencida, ${mora?.maxLateDays} días, mora ${core.formatCOP(mora?.lateInterestCents)}, total hoy ${core.formatCOP(mora?.totalDueTodayCents)}`);
r = await rpc(laura.id, 'mis_prestamos');
ok((r.data ?? []).map(loans.parseLoan).find((l) => l?.id === sol.id)?.mora?.paymentState === 'en_mora', 'mis_prestamos trae el mismo bloque mora');
ok(loans.parseLoanMora(null) === null && loans.parseLoanMora({ payment_state: 'raro', late_method: 'x' })?.paymentState === 'al_dia',
  'parseLoanMora: sin bloque → null; valores desconocidos no se toman como mora');
ok(tEs('loans.paymentOrderNote') === 'Al pagar, se cubre primero la mora, luego los intereses y después el capital.'
  && tEn('loans.paymentOrderNote') === 'When you pay, late interest is covered first, then interest, and then principal.',
  'texto del orden de imputación en español e inglés');
ok(tEs('loans.moraDaysValue', { days: mora?.maxLateDays }) === '10 días' && tEn('loans.moraDaysValue', { days: mora?.maxLateDays }) === '10 days'
  && tEs('loans.moraTitle') === 'Crédito en mora' && tEn('loans.moraTitle') === 'Loan past due', 'aviso de mora (título y días) en los dos idiomas');
r = await rpc(laura.id, 'mis_avisos_prestamos');
notices = (r.data ?? []).map(loans.parseLoanNotice).filter(Boolean);
const overdue = notices.find((n) => n.type === 'cuota_vencida');
ok(overdue && overdue.lateDays > 0, 'aviso: cuota vencida con días y mora');
ok(labels.loanNoticeText(overdue, tEn, 'en').body.includes('days late'), 'texto del aviso en inglés');
expectError(await rpc(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: sol.id, amountCents: C(100000), option: 'cuota' })),
  'errors.prepayOverdueFirst', 'abonar a capital con cuotas vencidas');
r = await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ loanId: sol.id, accountId: laura.acc.id, expectedCents: det.next.payTodayCents, requestId: reqId(), installment: det.next.number }));
const pMora = loans.parseLoanMoneyResult(r.data);
ok(pMora?.loanStatus === 'activo', 'pagar la cuota vencida con su mora: el crédito vuelve a estar al día');
ok(pMora?.applied && pMora.applied.lateInterestCents === mora.lateInterestCents
  && pMora.applied.lateInterestCents + pMora.applied.interestCents + pMora.applied.principalCents === pMora.amountCents,
  'lo aplicado: primero la mora, luego el interés y el capital (suman lo pagado)');
// Comprobante del pago con mora: desglose loan_payment en pantalla, PDF y texto, en los dos idiomas
r = await rpc(laura.id, 'get_receipt', { p_code: pMora.receiptCode });
const rcMora = money.parseReceipt(r.data);
const lpMora = rcMora?.loanPayment;
ok(lpMora && lpMora.loanCode === sol.code && lpMora.kind === 'cuota' && JSON.stringify(lpMora.installments) === '[2]' && lpMora.installmentsTotal === 12
  && lpMora.lateDays === 10 && lpMora.lateRate === det.lateRate && lpMora.lateRateEa === det.lateRateEa && lpMora.lateInterestCents === mora.lateInterestCents
  && lpMora.interestCents + lpMora.principalCents + lpMora.lateInterestCents === lpMora.totalCents && lpMora.totalCents === rcMora.amountCents
  && lpMora.items.length === 1 && lpMora.items[0].number === 2 && JSON.stringify(lpMora.paymentOrder) === '["mora","interes","capital"]',
  `get_receipt.loan_payment: cuota 2/12, 10 días, mora ${core.formatCOP(lpMora?.lateInterestCents)}, total ${core.formatCOP(lpMora?.totalCents)}`);
r = await rpc(laura.id, 'get_receipt', { p_code: acc.receiptCode });
ok(money.parseReceipt(r.data)?.loanPayment === null && loans.parseLoanPayment({}) === null, 'otros comprobantes (desembolso): loan_payment null');
for (const [lang, tr] of [['es', tEs], ['en', tEn]]) {
  const lay = layoutMod.receiptLayout(rcMora, tr, lang, { mode: 'screen', ownAccounts: [laura.acc] });
  const row = (id) => lay.rows.find((x) => x.id === id);
  const m = (c) => core.formatMoney(c, 'COP', lang);
  ok(row('loanInstallments')?.value === (lang === 'es' ? '2 de 12' : '2 of 12') && row('loanLateDays')?.value === (lang === 'es' ? '10 días' : '10 days')
    && row('loanLate')?.value === m(lpMora.lateInterestCents) && row('loanInterest')?.value === m(lpMora.interestCents)
    && row('loanPrincipal')?.value === m(lpMora.principalCents) && row('loanTotal')?.value === m(lpMora.totalCents)
    && row('loanLateRate')?.value === `${loans.formatRate(det.lateRate)} ${lang === 'es' ? 'mensual' : 'per month'} · ${loans.formatRate(det.lateRateEa)} ${lang === 'es' ? 'E.A.' : 'effective annual'}`,
    `comprobante (${lang}): cuota, días de mora, tasa de mora, mora, interés, capital y total`);
  const ids = lay.rows.map((x) => x.id);
  ok(ids.indexOf('loanLate') < ids.indexOf('loanInterest') && ids.indexOf('loanInterest') < ids.indexOf('loanPrincipal')
    && ids.indexOf('amount') < ids.indexOf('loanLate'), `comprobante (${lang}): el desglose va después de "¿Cuánto?" y en el orden mora → interés → capital`);
  const html = receiptPdfHtml(rcMora, tr, lang, { ownAccounts: [laura.acc] });
  const share = layoutMod.receiptShareText(rcMora, tr, lang, [laura.acc]);
  ok(html.includes(tr('receipt.loanLateDays')) && html.includes(tr('receipt.loanPrincipal')) && html.includes(m(lpMora.lateInterestCents))
    && html.includes(m(lpMora.totalCents)), `PDF (${lang}) con el desglose (mora, capital, total)`);
  ok(!html.includes(laura.acc.number) && !share.includes(laura.acc.number) && share.includes(m(lpMora.lateInterestCents)),
    `PDF y texto (${lang}): el desglose sí, el número de cuenta completo no (enmascarado)`);
}

// ---------- Abonos a capital ----------
console.log('\nabono a capital (reduce la cuota y reduce el plazo)');
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
r = await rpc(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: sol.id, amountCents: C(200000), option: 'cuota' }));
let ps = loans.parsePrepaySim(r.data);
ok(ps && ps.reduces === 'cuota' && ps.after.installmentCents < ps.before.installmentCents && ps.after.installments === ps.before.installments && ps.interestSavedCents > 0,
  `reduce la cuota: ${core.formatCOP(ps?.before.installmentCents)} → ${core.formatCOP(ps?.after.installmentCents)}, ahorra ${core.formatCOP(ps?.interestSavedCents)}`);
expectError(await rpc(laura.id, 'abonar_capital', loans.prepayArgs({ loanId: sol.id, accountId: laura.acc.id, amountCents: C(200000), option: 'cuota', expectedInstallmentCents: ps.after.installmentCents + 100, requestId: reqId() })),
  'errors.prepayInstallmentChanged', '"La nueva cuota cambió"');
const pre1 = { loanId: sol.id, accountId: laura.acc.id, amountCents: C(200000), option: 'cuota', expectedInstallmentCents: ps.after.installmentCents, requestId: reqId() };
r = await rpc(laura.id, 'abonar_capital', loans.prepayArgs(pre1));
const a1 = loans.parseLoanMoneyResult(r.data);
ok(a1 && core.isReceiptCode(a1.receiptCode), `abono por cuota hecho: ${a1?.receiptCode}`);
expectError(await rpc(laura.id, 'abonar_capital', loans.prepayArgs({ ...pre1, option: 'plazo' })), 'errors.requestIdReused', 'mismo id con la otra opción');
r = await rpc(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: sol.id, amountCents: C(150000), option: 'plazo' }));
ps = loans.parsePrepaySim(r.data);
ok(ps && ps.reduces === 'plazo' && ps.after.installments < ps.before.installments, `reduce el plazo: ${ps?.before.installments} → ${ps?.after.installments} cuotas`);
await db.query(`update settings set bank_open = false where id = 1`);   // B-3: también con el banco cerrado
r = await rpc(laura.id, 'abonar_capital', loans.prepayArgs({ loanId: sol.id, accountId: laura.acc.id, amountCents: C(150000), option: 'plazo', expectedInstallmentCents: ps.after.installmentCents, requestId: reqId() }));
const a2 = loans.parseLoanMoneyResult(r.data);
await db.query(`update settings set bank_open = true where id = 1`);
ok(a2 && !r.error, '(banco cerrado, B-3) ' + `abono por plazo hecho: ${a2?.receiptCode}`);
r = await rpc(laura.id, 'detalle_prestamo', { p_loan: sol.id });
det = loans.parseLoanDetail(r.data);
ok(det.prepayments.length === 2 && det.prepayments[0].reduces === 'cuota' && det.prepayments[1].reduces === 'plazo', 'el detalle lista los dos abonos');
expectError(await rpc(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: sol.id, amountCents: C(5000), option: 'cuota' })), 'errors.prepayMin', 'abono menor que el mínimo');
expectError(await rpc(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: sol.id, amountCents: C(5000000), option: 'cuota' })), 'errors.prepayTooLarge', 'abono mayor que el capital');

// ---------- Pagar todo y paz y salvo ----------
console.log('\npagar todo y paz y salvo');
expectError(await rpc(laura.id, 'paz_y_salvo_prestamo', { p_loan: sol.id }), 'errors.loanNotPaidYet', 'paz y salvo con saldo pendiente');
ok(det.payoff && det.payoff.totalCents === det.payoff.dueAmountCents + det.payoff.lateInterestCents + det.payoff.principalNotDueCents && det.payoff.interestWaivedCents > 0,
  `desglose del pago total: ${core.formatCOP(det.payoff?.totalCents)} (ahorra ${core.formatCOP(det.payoff?.interestWaivedCents)} de intereses)`);
const payAll = { loanId: sol.id, accountId: laura.acc.id, expectedCents: det.payoff.totalCents, requestId: reqId() };
await db.query(`update settings set bank_open = false where id = 1`);   // B-3: también con el banco cerrado
r = await rpc(laura.id, 'pagar_prestamo_total', loans.payArgs(payAll));
await db.query(`update settings set bank_open = true where id = 1`);
const pt = loans.parseLoanMoneyResult(r.data);
ok(pt && pt.loanStatus === 'pagado', '(banco cerrado, B-3) ' + `crédito pagado: ${pt?.receiptCode}`);
r = await rpc(laura.id, 'pagar_prestamo_total', loans.payArgs(payAll));
ok(loans.parseLoanMoneyResult(r.data)?.duplicate === true, 'reintento del pago total: duplicate');
expectError(await rpc(laura.id, 'pagar_cuota', loans.installmentPayArgs({ ...pay1, requestId: reqId() })), 'errors.loanAlreadyPaid', 'pagar un crédito ya pagado');
r = await rpc(laura.id, 'paz_y_salvo_prestamo', { p_loan: sol.id });
const cert = loans.parsePazYSalvo(r.data);
ok(cert && cert.holderName === 'Laura Gómez Díaz' && cert.docNumberMasked === '••••4050' && /^PS-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(cert.verificationCode),
  `paz y salvo: ${cert?.verificationCode}, documento enmascarado`);
const certHtml = pazYSalvoHtml(cert, tEs, 'es');
ok(certHtml.includes('Certificado de simulación · Sin validez financiera') && certHtml.includes(cert.verificationCode) && !certHtml.includes('1020304050'),
  'PDF del paz y salvo: aviso de simulación, código de verificación y SIN el documento completo');
ok(pazYSalvoRows(cert, tEn, 'en').some((x) => x.label === 'Verification code'), 'filas del paz y salvo en inglés');
expectError(await rpc(pedro.id, 'paz_y_salvo_prestamo', { p_loan: sol.id }), 'errors.loanNotFound', 'otro cliente no pide el paz y salvo');

// Rechazar oferta
r = await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(300000), months: 6, requestId: reqId() }));
const sol3 = loans.parseLoanStatusResult(r.data);
await rpc(admin.id, 'aprobar_prestamo', { p_loan: sol3.id, p_concept: CONCEPT });
r = await rpc(laura.id, 'rechazar_oferta_prestamo', { p_loan: sol3.id });
ok(loans.parseLoanStatusResult(r.data)?.status === 'cancelado', 'rechazar la oferta: el crédito queda cancelado sin mover dinero');
// Oferta vencida
r = await rpc(laura.id, 'solicitar_prestamo', loans.requestArgs({ ...reqA, amountCents: C(300000), months: 6, requestId: reqId() }));
const sol4 = loans.parseLoanStatusResult(r.data);
await rpc(admin.id, 'aprobar_prestamo', { p_loan: sol4.id, p_concept: CONCEPT });
await db.query(`update loans set offer_expires_at = now() - interval '1 minute' where id = $1`, [sol4.id]);
expectError(await rpc(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: sol4.id, requestId: reqId() })), 'errors.loanOfferExpired', 'oferta vencida');

// Etiquetas
ok(loans.LOAN_STATUSES.every((s) => !labels.loanStatusLabel(s, tEs).startsWith('[missing') && !labels.loanStatusLabel(s, tEn).startsWith('[missing')),
  'cada estado del crédito tiene etiqueta en los dos idiomas');
ok(labels.purposeLabel('VIVIENDA_MEJORAS', 'en') === 'Home improvements' && labels.formatDay('2026-11-09', 'es').includes('noviembre'),
  'destino traducido y fecha de calendario local');

// ---------- 5. Comprobantes: estructura de banco real ----------
console.log('\ncomprobantes (estructura, enmascarado, PDF y QR)');
const own = [{ number: laura.acc.number, alias: 'Ahorros casa', type: 'ahorros' }];
const t2 = await rpc(laura.id, 'transfer', { p_from: laura.acc.id, p_to_number: pedro.acc.number, p_amount: 50000, p_description: 'Mercado', p_request_id: reqId() });
const tCode = t2.data?.receipt_code;
ok(!t2.error && core.isReceiptCode(tCode), `transferencia de prueba hecha${t2.error ? ': ' + t2.error : ''}`);
const rcOut = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: tCode })).data);
const rcIn = money.parseReceipt((await rpc(pedro.id, 'get_receipt', { p_code: tCode })).data);
const lo = layoutMod.receiptLayout(rcOut, tEs, 'es', { mode: 'screen', ownAccounts: own });
const ids = lo.rows.map((x) => x.id).join(',');
ok(lo.title === 'Envío realizado' && lo.tone === 'out' && lo.icon === 'send' && lo.amountText === '− COP 50.000', `enviado: "${lo.title}", rojo coral, ${lo.amountText}`);
ok(ids.startsWith('party,amount,counterAccount,date,reference,source,note'), `orden de banco real: ${ids}`);
const row = (l, id) => l.rows.find((x) => x.id === id);
ok(row(lo, 'party').label === 'Para' && row(lo, 'party').value === 'Pedro R. M.' && row(lo, 'counterAccount').value === core.maskNumber(pedro.acc.number),
  'Para: tercero enmascarado y su cuenta ••••1234');
ok(row(lo, 'source').value === `Ahorros casa · ${core.maskNumber(laura.acc.number)}` && row(lo, 'source').sub === 'Laura Gómez Díaz',
  '¿De dónde salió la plata?: su cuenta con alias y ••••1234 (y su nombre completo en pantalla)');
ok(!lo.rows.some((x) => x.id === 'bank'), 'lo enviado no lleva "¿De qué banco?"');
ok(row(lo, 'balance') && lo.qrText === `globitifib://comprobante/${tCode}`, 'en pantalla: saldo después y QR con el texto exacto');
ok(/ a las /.test(row(lo, 'date').value) && /\(.+\)$/.test(row(lo, 'date').value), `fecha "${row(lo, 'date').value}"`);
const li = layoutMod.receiptLayout(rcIn, tEs, 'es', { mode: 'screen' });
ok(li.title === 'Envío recibido' && li.tone === 'in' && row(li, 'party').label === 'De' && row(li, 'party').value === 'Laura G. D.'
  && row(li, 'bank')?.value === 'GlobitiFib' && row(li, 'target')?.label === '¿A dónde llegó la plata?',
  'recibido: verde, De (enmascarado), ¿De qué banco? GlobitiFib y ¿A dónde llegó la plata?');
const sh = layoutMod.receiptShareText(rcOut, tEs, 'es', own);
ok(!sh.includes('Laura Gómez Díaz') && sh.includes('Laura G. D.') && !sh.includes(laura.acc.number) && !sh.includes(core.formatCOP(rcOut.fromBalanceAfterCents)),
  'texto compartido (B-3): todo enmascarado, también el propio, y sin saldos');
const pdfLo = layoutMod.receiptLayout(rcOut, tEs, 'es', { mode: 'pdf', ownAccounts: own });
ok(!pdfLo.rows.some((x) => x.id.startsWith('balance')), 'PDF (M-1): sin saldos');
// Pagos de créditos
const rcPay = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: p1.receiptCode })).data);
const lp = layoutMod.receiptLayout(rcPay, tEs, 'es', { mode: 'screen', ownAccounts: own });
ok(lp.title === 'Pago de cuota' && lp.icon === 'loan' && row(lp, 'party').value === 'Cartera de créditos GlobitiFib'
  && row(lp, 'target')?.value === `Cartera de créditos GlobitiFib · Crédito ${sol.code}`,
  `pago de cuota: "¿A dónde llegó la plata?" = Cartera · Crédito ${sol.code}`);
ok(row(lp, 'note').value === `Pago cuota 1/12 del crédito ${sol.code}` && row(layoutMod.receiptLayout(rcPay, tEn, 'en', { mode: 'screen' }), 'note').value === `Installment 1/12 of loan ${sol.code}`,
  'descripción del servidor traducida solo con su tipo');
for (const [code, title] of [[pt.receiptCode, 'Pago total del crédito'], [a1.receiptCode, 'Abono a capital'], [acc.receiptCode, 'Desembolso de crédito']]) {
  const rc = money.parseReceipt((await rpc(laura.id, 'get_receipt', { p_code: code })).data);
  ok(layoutMod.receiptLayout(rc, tEs, 'es', { mode: 'screen' }).title === title, `título: "${title}"`);
}
const ld = layoutMod.receiptLayout(rcDis, tEs, 'es', { mode: 'screen', ownAccounts: own });
ok(ld.tone === 'in' && row(ld, 'source').value.includes(sol.code) && row(ld, 'bank'), 'desembolso: entra (verde), sale de la Cartera · Crédito');
ok(loans.loanCodeFromDescription('Pago cuota 1/12 del crédito CR-ABCDEF12', 'transferencia') === null
  && loans.loanCodeFromDescription('Pago total del crédito CR-ABCDEF12', 'pago_total_prestamo') === 'CR-ABCDEF12',
  'el código del crédito solo se saca de la descripción en los tipos de crédito (no de una transferencia)');
// Títulos fijos por tipo
const mk = (kind, direction, description = null) => layoutMod.receiptLayout({ code: 'GB261111-ABCDEF12', kind, amountCents: 100000, description, createdAt: new Date().toISOString(),
  direction, fromNumber: null, fromName: 'Caja GlobitiFib (efectivo)', toNumber: laura.acc.number, toName: 'Laura Gómez Díaz',
  fromBalanceAfterCents: null, toBalanceAfterCents: 5, reversalOf: null, reversedBy: null, claim: null }, tEs, 'es', { mode: 'screen' }).title;
ok(mk('consignacion', 'in') === 'Consignación' && mk('abono_admin', 'in') === 'Abono de GlobitiFib' && mk('debito_admin', 'out') === 'Débito de GlobitiFib'
  && mk('reverso', 'in') === 'Reverso' && mk('devolucion_retiro', 'in') === 'Devolución de retiro'
  && mk('retiro', 'out', 'Retiro sin tarjeta en cajero') === 'Retiro sin tarjeta' && mk('retiro', 'out', 'Retiro simulado') === 'Retiro',
  'títulos por tipo: Consignación, Abono/Débito de GlobitiFib, Reverso, Devolución de retiro, Retiro sin tarjeta');
// V2.10.0 (30): comprobante de un envío con cambio de moneda (salida en COP, recibe en USD)
{
  const fxRc = {
    code: 'GB261114-ABCDEF12', kind: 'transferencia', amountCents: 10000000, description: 'Transferencia con cambio a USD',
    createdAt: new Date().toISOString(), direction: 'out', fromNumber: laura.acc.number, fromName: 'Laura Gómez Díaz',
    toNumber: null, toName: 'Posición de cambio GlobitiFib COP', fromBalanceAfterCents: 5, toBalanceAfterCents: null,
    reversalOf: null, reversedBy: null, claim: null, currency: 'COP',
    fx: { kind: 'transferencia', leg: 'out', fromCurrency: 'COP', toCurrency: 'USD', amountFromCents: 10000000, feeCents: 0,
      totalDebitCents: 10000000, amountToCents: 2500, rate: 4000, spreadPct: 0, feePct: 0, effectiveRate: 4000,
      senderNumber: laura.acc.number, senderName: 'Laura Gómez Díaz', recipientNumber: '••••4321', recipientName: 'John S.',
      otherReceipt: null },
  };
  const lf = layoutMod.receiptLayout(fxRc, tEs, 'es', { mode: 'screen', ownAccounts: own });
  const lfEn = layoutMod.receiptLayout(fxRc, tEn, 'en', { mode: 'share', ownAccounts: own });
  ok(lf.title === 'Envío con cambio de moneda' && lf.amountText === '− COP 100.000' && row(lf, 'party').value === 'John S.'
    && row(lf, 'counterAccount').value === '••••4321' && row(lf, 'fxRate').value === '1 USD = COP 4.000'
    && row(lf, 'fxReceived').value === 'USD 25,00' && row(lf, 'fxTotal').value === 'COP 100.000'
    && row(lf, 'note').value === 'Transferencia con cambio a USD',
    'comprobante con cambio: para quién (no la Posición de cambio), tasa, total en COP y lo que recibe en USD');
  ok(row(lfEn, 'fxReceived').value === 'USD 25.00' && row(lfEn, 'fxRate').value === '1 USD = COP 4,000'
    && row(lfEn, 'note').value === 'Transfer with exchange to USD' && !row(lfEn, 'balance'),
    'en inglés: "USD 25.00", "1 USD = COP 4,000" y la nota traducida (sin saldos al compartir)');
  // Sin r.fx, el mismo texto escrito por un cliente NO se traduce (B-2)
  const fake = layoutMod.receiptLayout({ ...fxRc, fx: null, toName: 'Pedro R. M.', toNumber: '••••9999' }, tEn, 'en', { mode: 'screen' });
  ok(row(fake, 'note').value === 'Transferencia con cambio a USD', 'una descripción igual escrita por un cliente queda tal cual (solo se traduce con r.fx)');
}
// PDF con QR
if (QRCode) {
  const m = QRCode.create(lo.qrText, { errorCorrectionLevel: 'M' }).modules;
  const svg = qr.qrSvgMarkup(m.size, (a, b) => !!m.get(a, b));
  ok(isQrSvg(svg), 'el SVG del QR tiene la forma exacta que acepta el PDF');
  const html = receiptPdfHtml(rcOut, tEs, 'es', { ownAccounts: own, qrSvg: svg });
  ok(html.includes(svg) && html.includes('Escanea este QR con la app de GlobitiFib para verificar el movimiento')
    && html.includes('Comprobante de simulación · Sin validez financiera') && !html.includes(laura.acc.number),
    'PDF: QR embebido como SVG, texto del QR, aviso de simulación y sin el número completo');
  const evilSvg = svg.replace('<path', '<path onload="alert(1)"');
  ok(!receiptPdfHtml(rcOut, tEs, 'es', { qrSvg: evilSvg }).includes('onload'), 'un SVG que no es del generador NO entra al PDF');
} else {
  ok(false, 'no se encontró la librería qrcode en el node_modules de la app (corre la prueba desde android/ o ios/)');
}
// Validación del QR
const good = `globitifib://comprobante/${tCode}`;
ok(qr.parseReceiptQr(good) === tCode, 'QR válido → código');
const bad = [
  `${good} `, ` ${good}`, good.toLowerCase(), `GLOBALBANK://comprobante/${tCode}`, `globitifib://comprobante/${tCode}?x=1`,
  `globitifib://comprobante/${tCode}#a`, `https://globitifib.com/comprobante/${tCode}`, `globitifib://comprobante/GB26111-ABCDEF12`,
  `globitifib://comprobante/GB261111-ABCDEFG1`, `globitifib://comprobante/../credito/x`, 'globitifib://nueva-contrasena?code=abc',
  tCode, '', null, 42, `globitifib://comprobante/${tCode}\n`, `exp://192.168.1.5:8081/--/comprobante/${tCode}`,
];
ok(bad.every((b) => qr.parseReceiptQr(b) === null), `se rechazan ${bad.length} QR con otro formato (espacios, minúsculas, consulta, otro esquema, código mal formado…)`);
ok(qr.receiptQrText('GB261111-ABCDEF12') === 'globitifib://comprobante/GB261111-ABCDEF12' && qr.receiptQrText('x') === null, 'receiptQrText solo con códigos reales');

// ---------- 6. V2.11.0 (31) · Crédito en USD con APR y divulgación TILA ----------
console.log('\ncrédito en USD (APR, cargo por mora y TILA)');
Object.assign(TYPES, {
  p_apr: 'numeric', p_justification: 'text', p_risk: 'text', p_old_loan: 'uuid', p_id: 'uuid', p_approve: 'boolean', p_checks: 'jsonb',
  p_to_country: 'text', p_region: 'text', p_city: 'text', p_address: 'text', p_postal_code: 'text', p_phone: 'text',
  p_tax_residence: 'text', p_annual_income: 'text', p_doc_type: 'text', p_doc_number: 'text', p_type: 'text', p_alias: 'text', p_category: 'text',
});
const mike = await register('mike@mail.us', person({
  username: 'MikeBrown2026', firstName: 'Mike', lastName: 'Brown', citizenship: 'US', country: 'US', docType: 'PASAPORTE',
  docNumber: 'm12345678', phone: '(202) 555-0177', email: 'mike@mail.us', address: '200 Oak Street', city: 'Austin', region: 'Texas',
  postalCode: '73301', annualIncome: 'USD_50K_100K',
}));
// 40: en USD la app simula CON el destino (la APR es la del producto de ese destino)
r = await rpc(mike.id, 'simular_prestamo', loans.simulateArgs({ amountCents: C(1000), months: 12, incomeCents: C(4000), expensesCents: C(1000), purpose: 'educacion' }));
const simUsd = loans.parseSimulation(r.data);
ok(simUsd && simUsd.currency === 'USD' && simUsd.capacity?.currency === 'USD' && simUsd.schedule.length === 12,
  `un cliente de EE. UU. simula en USD (cuota ${core.formatMoney(simUsd?.installmentCents, 'USD', 'es')})${r.error ? ' — ' + r.error : ''}`);
const eduApr = Number((await db.query(`select default_apr from us_loan_products where loan_type = 'EDUCATION'`)).rows[0]?.default_apr);
ok(simUsd && simUsd.apr === eduApr && simUsd.usLoanType === 'EDUCATION' && simUsd.lateRate === null && simUsd.lateFee?.graceDays === 15
  && simUsd.rateSource === 'vigente' && loans.expectedRateOf(simUsd) === eduApr,
  `simulación USD con el destino: APR del producto EDUCATION (${loans.formatRate(simUsd?.apr)}), cargo por mora y tasa esperada = APR`);
const fixedApr = expectError(await rpc(mike.id, 'simular_prestamo', { ...loans.simulateArgs({ amountCents: C(1000), months: 12, purpose: 'educacion' }), p_rate: eduApr + 1 }),
  'errors.loanRateFixedApr', 'USD: un cliente que manda otra APR');
ok(fixedApr?.params?.apr === loans.formatRate(eduApr), `"la fija el banco" en USD trae la APR: ${tEn('errors.loanRateFixedApr', fixedApr?.params ?? {})}`);
const usdReq = { accountId: mike.acc.id, amountCents: C(1000), months: 12, purpose: 'educacion', incomeCents: C(4000), expensesCents: C(1000) };
const staleApr = expectError(await rpc(mike.id, 'solicitar_prestamo', loans.requestArgs({ ...usdReq, requestId: reqId(), expectedRate: eduApr + 2 })),
  'errors.loanRateChangedApr', 'USD: solicitar con una APR vieja');
ok(staleApr?.params?.apr === loans.formatRate(eduApr)
  && tEs('errors.loanRateChangedApr', staleApr.params).startsWith(`La tasa de interés cambió: ahora es ${loans.formatRate(eduApr)} APR.`)
  && tEn('errors.loanRateChangedApr', staleApr.params).startsWith(`The interest rate changed: it is now ${loans.formatRate(eduApr)} APR.`),
  'el aviso de APR cambiada, traducido en los dos idiomas');
r = await rpc(mike.id, 'solicitar_prestamo', loans.requestArgs({ ...usdReq, requestId: reqId(), expectedRate: loans.expectedRateOf(simUsd) }));
const solUsd = loans.parseLoanStatusResult(r.data);
ok(solUsd?.status === 'en_estudio' && solUsd.terms?.apr === eduApr && solUsd.terms?.currency === 'USD' && solUsd.terms?.installmentCents === simUsd?.installmentCents,
  `solicitud en USD en estudio con la APR esperada correcta${r.error ? ' — ' + r.error : ''}`);
r = await rpc(admin.id, 'aprobar_prestamo_usd', { p_loan: solUsd?.id, p_apr: null, p_concept: CONCEPT });
ok(!r.error, `el banco aprueba con la APR del producto${r.error ? ' — ' + r.error : ''}`);
const detUsd = loans.parseLoanDetail((await rpc(mike.id, 'detalle_prestamo', { p_loan: solUsd?.id })).data);
const tila = detUsd?.offer?.tila;
ok(detUsd?.currency === 'USD' && detUsd.apr > 0 && detUsd.offer?.currency === 'USD' && tila && tila.apr === detUsd.apr
  && tila.amountFinancedCents === C(1000) && tila.numberOfPayments === 12 && tila.paymentAmountCents === detUsd.offer.installmentCents
  && tila.totalOfPaymentsCents === detUsd.offer.totalToPayCents && tila.financeChargeCents === tila.totalOfPaymentsCents - tila.amountFinancedCents
  && tila.prepaymentPenalty === false && tila.graceDays === 15,
  `oferta en USD con TILA: APR ${detUsd?.apr} %, ${tila?.numberOfPayments} cuotas de ${core.formatMoney(tila?.paymentAmountCents, 'USD', 'es')}, sin penalidad por prepago`);
ok(detUsd?.lateFee && detUsd.lateFee.graceDays === 15 && detUsd.lateFee.fixedCents === C(15) && detUsd.lateFee.pct === 5,
  'cargo por mora en USD: USD 15 o 5 % de la cuota, después de 15 días');
ok(detUsd?.offer?.rateEa === detUsd?.apr && detUsd?.offer?.lateRateEa === 0, 'la oferta en USD trae rate_ea = APR y mora E.A. 0 (lo que la app devuelve al aceptar)');
r = await rpc(mike.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: solUsd?.id, requestId: reqId(), offer: detUsd?.offer }));
const accUsd = loans.parseLoanMoneyResult(r.data);
ok(accUsd && core.isReceiptCode(accUsd.receiptCode) && (await balance(mike.acc.id)) === 1000,
  `aceptar la oferta en USD: desembolso de USD 1.000 en su cuenta en USD${r.error ? ' — ' + r.error : ''}`);
r = await rpc(mike.id, 'mis_avisos_prestamos');
const nUsd = (r.data ?? []).map(loans.parseLoanNotice).filter(Boolean);
ok(nUsd.every((n) => n.currency === 'USD'), 'los avisos de un crédito en USD traen su moneda');

// ---------- 7. V2.12.0 (32) · Cambio de país y refinanciación COP → USD ----------
console.log('\ncambio de país y refinanciación COP → USD');
const carlos = await register('carlos@correo.co', person({ username: 'CarlosRey2026', firstName: 'Carlos', lastName: 'Rey Paz', docNumber: '1020304077', email: 'carlos@correo.co' }));
// COP 4.000.000 ≈ USD 1.000 (la refinanciación debe quedar entre USD 500 y 25.000)
r = await rpc(carlos.id, 'solicitar_prestamo', loans.requestArgs({ accountId: carlos.acc.id, amountCents: C(4000000), months: 12, purpose: 'educacion',
  incomeCents: C(8000000), expensesCents: C(1000000), requestId: reqId() }));
const solC = loans.parseLoanStatusResult(r.data);
// 43: ingresos declarados (COP 8.000.000 al mes) que no cuadran con su rango del
// perfil → la solicitud queda en revisión de ingresos: aprobar exige revisarla antes
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: solC?.id, p_concept: CONCEPT });
ok(!!r.error && /Revisa primero la inconsistencia de ingresos/.test(r.error), `43: aprobar con ingresos incoherentes sin revisarlos se rechaza: ${r.error}`);
r = await rpc(admin.id, 'admin_revisar_ingresos', { p_loan: solC?.id, p_status: 'aclarada', p_note: 'Ingresos verificados con el cliente por llamada.' });
ok(!r.error, `el banco revisa los ingresos (aclarada)${r.error ? ': ' + r.error : ''}`);
await rpc(admin.id, 'aprobar_prestamo', { p_loan: solC?.id, p_concept: CONCEPT });
const offC = loans.parseLoanDetail((await rpc(carlos.id, 'detalle_prestamo', { p_loan: solC?.id })).data)?.offer;
r = await rpc(carlos.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: solC?.id, requestId: reqId(), offer: offC }));
ok(!r.error, `Carlos (Colombia) tiene un crédito en COP activo${r.error ? ' — ' + r.error : ''}`);
// La app arma la solicitud con countryChangeArgs
const ccq = { toCountry: 'US', region: 'Florida', city: 'Miami', address: '300 Bay Road Apt 2', postalCode: '33101', phone: '(305) 555-0144',
  taxResidence: 'US', annualIncome: 'USD_25K_50K', docType: 'PASAPORTE', docNumber: 'k7654321', requestId: reqId() };
expectError(await rpc(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs({ ...ccq, docNumber: '', requestId: reqId() })),
  'errors.countryChangeDocNeeded', 'su cédula no sirve en EE. UU. y no agregó otro documento');
r = await rpc(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs(ccq));
const cc1 = country.parseCountryChange(r.data);
ok(cc1 && cc1.status === 'pendiente' && cc1.toCountry === 'US' && cc1.duplicate === false, `solicitud de cambio de país en revisión${r.error ? ' — ' + r.error : ''}`);
r = await rpc(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs(ccq));
ok(country.parseCountryChange(r.data)?.duplicate === true, 'reintento con la misma llave: la misma solicitud (duplicate)');
expectError(await rpc(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs({ ...ccq, requestId: reqId() })), 'errors.countryChangeOpen', 'otra solicitud con una abierta');
r = await rpc(carlos.id, 'mis_cambios_pais');
ok(country.parseCountryChanges(r.data).length === 1 && country.parseCountryChanges(r.data)[0].status === 'pendiente', 'mis_cambios_pais la lista en revisión');
// Retirarla y volver a pedirla
r = await rpc(carlos.id, 'cancelar_cambio_pais', { p_id: cc1?.id });
ok(country.parseCountryChange(r.data)?.status === 'cancelado', 'el cliente retira la solicitud');
r = await rpc(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs({ ...ccq, requestId: reqId() }));
const cc2 = country.parseCountryChange(r.data);
r = await rpc(admin.id, 'admin_revisar_cambio_pais', { p_id: cc2?.id, p_approve: true, p_note: 'Documentos verificados',
  p_checks: { identity_verified: true, address_verified: true, tax_residence_verified: true, sanctions_clear: true } });
const prof = (await db.query(`select country, region from profiles where id = $1`, [carlos.id])).rows[0];
ok(!r.error && prof.country === 'US' && prof.region === 'Florida', `el banco aprueba: Carlos queda en EE. UU.${r.error ? ' — ' + r.error : ''}`);
ok(await curOfAcc(carlos.acc.id) === 'COP', 'su cuenta en COP conserva su moneda');
r = await rpc(carlos.id, 'open_account', { p_type: 'ahorros', p_alias: 'Dólares', p_category: null, p_request_id: reqId() });
const usdAcc = r.data?.id ?? r.data?.account_id;
ok(usdAcc && await curOfAcc(usdAcc) === 'USD', `la cuenta nueva se abre en USD${r.error ? ' — ' + r.error : ''}`);
// Refinanciación: solicitud NUEVA en USD por el saldo de hoy (lo calcula el servidor)
const refiQ = { oldLoanId: solC?.id, accountId: usdAcc, months: 12, incomeCents: C(3000), expensesCents: C(800), requestId: reqId() };
expectError(await rpc(carlos.id, 'solicitar_refinanciacion_usd', loans.refinanceArgs({ ...refiQ, accountId: carlos.acc.id, requestId: reqId() })),
  'errors.refiUsdAccount', 'refinanciar desembolsando en la cuenta en COP');
r = await rpc(carlos.id, 'solicitar_refinanciacion_usd', loans.refinanceArgs(refiQ));
const refi = loans.parseLoanStatusResult(r.data);
ok(refi && refi.status === 'en_estudio' && refi.duplicate === false, `refinanciación pedida: ${refi?.code}${r.error ? ' — ' + r.error : ''}`);
r = await rpc(carlos.id, 'solicitar_refinanciacion_usd', loans.refinanceArgs(refiQ));
ok(loans.parseLoanStatusResult(r.data)?.duplicate === true, 'reintento con la misma llave: la misma solicitud');
const detRefi = loans.parseLoanDetail((await rpc(carlos.id, 'detalle_prestamo', { p_loan: refi?.id })).data);
ok(detRefi?.currency === 'USD' && detRefi.refinances?.id === solC?.id && detRefi.amountCents > 0,
  `la solicitud nueva es en USD (${core.formatMoney(detRefi?.amountCents, 'USD', 'es')}) y dice qué crédito refinancia`);

// ---------- 8. V2.14.0 (34) · Menores: solo cuentas de ahorros ----------
console.log('\nmenores de edad');
expectError(await rpc(sofia.id, 'open_account', { p_type: 'corriente', p_alias: null, p_category: null, p_request_id: reqId() }),
  'errors.minorSavingsOnly', 'una menor no abre cuenta corriente (la app ni la ofrece)');
r = await rpc(sofia.id, 'open_account', { p_type: 'ahorros', p_alias: null, p_category: null, p_request_id: reqId() });
ok(!r.error && await curOfAcc(r.data?.id ?? r.data?.account_id) === 'USD', `una menor sí abre cuenta de ahorros (en la moneda de su país)${r.error ? ' — ' + r.error : ''}`);

// ---------- 9. V2.21.0 – V2.23.0 (41, 43): cotización, aclaración, oferta definitiva,
// pago parcial, reestructuración y liquidación ----------
console.log('\ncotización guardada (41): vigente, que no corresponde, vencida y usada');
const ana = await register('ana@correo.co', person({ username: 'AnaLopez2026', firstName: 'Ana', lastName: 'López Ruiz', docNumber: '1020304091', email: 'ana@correo.co' }));
await rpc(admin.id, 'admin_credit', { p_account: ana.acc.id, p_amount: 3000000, p_description: null, p_request_id: reqId() });
const qIn = { amountCents: C(1200000), months: 12, purpose: 'vehiculo', incomeCents: C(3000000), expensesCents: C(1000000) };
ok(JSON.stringify(loans.quoteArgs(qIn)) === JSON.stringify({ p_amount: 1200000, p_months: 12, p_purpose: 'VEHICULO', p_monthly_income: 3000000, p_monthly_expenses: 1000000 }),
  'quoteArgs: los argumentos exactos de cotizar_prestamo');
r = await rpc(ana.id, 'cotizar_prestamo', loans.quoteArgs(qIn));
const quote = loans.parseQuote(r.data);
ok(quote && quote.currency === 'COP' && quote.amountCents === C(1200000) && quote.months === 12 && quote.installmentsCount === 12
  && quote.purpose === 'VEHICULO' && quote.rate === 1 && quote.rateEa === 12.68 && quote.lateRate === 1.5 && quote.lateRateEa === 19.56
  && quote.installmentCents > 0 && quote.totalToPayCents === quote.totalInterestCents + C(1200000) && quote.schedule.length === 12,
  `cotización guardada con capital, tasas, plazo, cuotas, cuota (${core.formatMoney(quote?.installmentCents, 'COP', 'es')}) y total${r.error ? ' — ' + r.error : ''}`);
ok(quote && new Date(quote.expiresAt).getTime() - new Date(quote.createdAt).getTime() === 24 * 3600 * 1000 && quote.expired === false && quote.used === false,
  'fecha y hora de la cotización y VÁLIDA HASTA = 24 horas después (loan_quote_hours)');
ok(loans.expectedRateOf(quote) === 1, 'la tasa que se envía como p_expected_rate es la de la cotización');
const reqQ = { accountId: ana.acc.id, amountCents: C(1200000), months: 12, purpose: 'vehiculo', incomeCents: C(3000000), expensesCents: C(1000000),
  requestId: reqId(), expectedRate: loans.expectedRateOf(quote), quoteId: quote?.id };
ok(loans.requestArgs(reqQ).p_quote_id === quote?.id && !('p_quote_id' in loans.requestArgs({ ...reqQ, quoteId: 'no-es-un-uuid' })),
  'requestArgs envía p_quote_id solo si es un identificador válido');
let qe = expectError(await rpc(ana.id, 'solicitar_prestamo', loans.requestArgs({ ...reqQ, amountCents: C(1300000), requestId: reqId() })),
  'errors.loanQuoteMismatch', 'cotización con otro monto');
ok(loans.LOAN_QUOTE_RETRY_KEYS.includes(qe?.key) && tEn(qe.key).startsWith('The quote does not match'), 'la pantalla la reconoce (vuelve a cotizar) y está en inglés');
expectError(await rpc(pedro.id, 'solicitar_prestamo', loans.requestArgs({ ...reqQ, accountId: pedro.acc.id, requestId: reqId() })),
  'errors.loanQuoteNotFound', 'cotización de otro cliente');
// Cotización vencida (se vence moviendo su fecha: la tabla es inalterable para la app)
r = await rpc(ana.id, 'cotizar_prestamo', loans.quoteArgs(qIn));
const quoteOld = loans.parseQuote(r.data);
await db.exec(`alter table loan_quotes disable trigger user`);
await db.query(`update loan_quotes set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [quoteOld.id]);
await db.exec(`alter table loan_quotes enable trigger user`);
qe = expectError(await rpc(ana.id, 'solicitar_prestamo', loans.requestArgs({ ...reqQ, quoteId: quoteOld.id, requestId: reqId() })),
  'errors.loanQuoteExpired', 'cotización vencida');
ok(tEs(qe.key) === 'La cotización venció. Simula de nuevo para ver las condiciones de hoy.'
  && tEn(qe.key) === 'The quote expired. Simulate again to see today\'s terms.', 'aviso de cotización vencida en es y en');
// Vigente: la solicitud toma sus condiciones
r = await rpc(ana.id, 'solicitar_prestamo', loans.requestArgs(reqQ));
const solQ = loans.parseLoanStatusResult(r.data);
ok(solQ && solQ.status === 'en_estudio' && solQ.quote?.id === quote.id && solQ.quote.used === true && solQ.terms?.installmentCents === quote.installmentCents,
  `solicitud ${solQ?.code} con la cotización vigente (sus condiciones; la cotización queda usada)${r.error ? ' — ' + r.error : ''}`);
qe = expectError(await rpc(ana.id, 'solicitar_prestamo', loans.requestArgs({ ...reqQ, requestId: reqId() })), 'errors.loanQuoteUsed', 'la misma cotización otra vez');
ok(qe?.params?.code === solQ?.code && tEn('errors.loanQuoteUsed', qe.params).includes(solQ.code), 'el aviso dice en qué solicitud se usó');
ok(loans.loanOperationKey({ kind: 'solicitar', quoteId: 'a' }) !== loans.loanOperationKey({ kind: 'solicitar', quoteId: 'b' }),
  'otra cotización → otra llave de idempotencia');
let detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.quote?.id === quote.id && detQ.processStage === 'recibida' && detQ.capacity?.loanObligationsCents === 0 && detQ.capacity?.cardObligationsCents === 0,
  'el detalle trae la cotización, la etapa "recibida" y las obligaciones con GlobitiFib (las suma el banco)');

// 44: p_request_id en cotizar_prestamo (doble toque → la MISMA cotización)
const qId = reqId();
ok(loans.quoteArgs({ ...qIn, requestId: qId }).p_request_id === qId && !('p_request_id' in loans.quoteArgs({ ...qIn, requestId: 'x' })),
  'quoteArgs envía p_request_id solo si es un identificador válido');
r = await rpc(ana.id, 'cotizar_prestamo', loans.quoteArgs({ ...qIn, requestId: qId }));
const qA = loans.parseQuote(r.data);
r = await rpc(ana.id, 'cotizar_prestamo', loans.quoteArgs({ ...qIn, requestId: qId }));
const qB = loans.parseQuote(r.data);
ok(qA && qA.duplicate === false && qB?.duplicate === true && qB.id === qA.id, 'cotizar dos veces con el mismo id: la MISMA cotización (duplicate), no dos');
expectError(await rpc(ana.id, 'cotizar_prestamo', loans.quoteArgs({ ...qIn, months: 24, requestId: qId })), 'errors.requestIdReused', 'mismo id con otro plazo');

console.log('\naclaración del banco y respuesta del cliente (43)');
const ASK = 'Confirma por favor si tus ingresos incluyen bonificaciones.';
r = await rpc(admin.id, 'admin_pedir_aclaracion', { p_loan: solQ.id, p_message: ASK });
ok(!r.error, `el banco pide una aclaración${r.error ? ': ' + r.error : ''}`);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.processStage === 'pendiente_aclaracion' && detQ.clarifications.length === 1 && detQ.clarifications[0].kind === 'solicitud'
  && detQ.clarifications[0].message === ASK && !('author_name' in ((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data.clarifications[0])),
  'el cliente ve la etapa "pendiente de aclaración" y el mensaje del banco (sin el autor)');
ok(labels.processStageText('pendiente_aclaracion', tEs).label === 'Pendiente de aclaración' && labels.processStageText('pendiente_aclaracion', tEn).label === 'Clarification needed',
  'etapa en texto claro en es y en');
ok(loans.clarificationLength('  corta  ') === 5 && JSON.stringify(loans.clarifyArgs({ loanId: solQ.id, message: '  Hola banco  ' })) === JSON.stringify({ p_loan: solQ.id, p_message: 'Hola banco' }),
  'clarifyArgs y el largo como lo cuenta el servidor');
expectError(await rpc(ana.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'corta' })), 'errors.clarificationLength', 'respuesta de menos de 10 caracteres');
expectError(await rpc(pedro.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'No es mi crédito, pero respondo.' })), 'errors.loanNotFound', 'otro cliente no responde');
const clId = reqId();
ok(loans.clarifyArgs({ loanId: solQ.id, message: ' x ', requestId: clId }).p_request_id === clId, 'clarifyArgs envía p_request_id (44)');
r = await rpc(ana.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'Sí, incluyen una bonificación semestral.', requestId: clId }));
ok(!r.error && r.data?.process_stage === 'en_estudio', `respuesta enviada: vuelve a "en estudio"${r.error ? ' — ' + r.error : ''}`);
const clDup = await rpc(ana.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'Sí, incluyen una bonificación semestral.', requestId: clId }));
ok(clDup.data?.duplicate === true && clDup.data?.process_stage === 'en_estudio', 'doble toque con el mismo id: la misma respuesta (duplicate), sin otra aclaración');
expectError(await rpc(ana.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'Otra respuesta distinta y larga.', requestId: clId })),
  'errors.requestIdReused', 'mismo id con otra respuesta');
expectError(await rpc(ana.id, 'responder_aclaracion', loans.clarifyArgs({ loanId: solQ.id, message: 'Otra respuesta distinta y larga.' })),
  'errors.clarificationNone', 'sin aclaración pendiente');

console.log('\noferta definitiva con cambios frente a la cotización (43)');
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: solQ.id, p_rate: 1.5, p_concept: CONCEPT });
ok(!r.error, `el banco aprueba con OTRA tasa (1,50 %)${r.error ? ': ' + r.error : ''}`);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
const offQ = detQ.offer;
ok(offQ && offQ.amountCents === C(1200000) && offQ.currency === 'COP' && offQ.rateType === 'EA' && offQ.rateEa > 0 && offQ.periodicRate === 1.5
  && offQ.months === 12 && offQ.installmentsCount === 12 && offQ.financialChargesCents === 0 && offQ.paymentDates.length === 12
  && offQ.totalToPayCents === offQ.totalInterestCents + C(1200000) && offQ.lateConditions?.method === 'interes_moratorio'
  && offQ.lateConditions.usuryCap === true && !!offQ.acceptanceExpiresAt,
  'oferta definitiva: monto, moneda, E.A., tasa periódica, plazo, cuotas, cargos financieros 0, total, fechas, mora y vigencia');
ok(offQ.changedFromQuote === true && offQ.quoted?.source === 'cotizacion' && offQ.differences.rate?.quoted === 1 && offQ.differences.rate?.offered === 1.5
  && offQ.differences.installment?.offered === offQ.installmentCents && offQ.differences.installment.quoted === quote.installmentCents && !!offQ.differences.totalToPay,
  'changed_from_quote con las diferencias (tasa, cuota y total) frente a la cotización');
ok(tEs('loans.diffRate', { quoted: '1,00 %', offered: '1,50 %' }) === 'Tasa: cotizaste 1,00 % mensual y la oferta es 1,50 % mensual.'
  && tEn('loans.diffRate', { quoted: '1,00 %', offered: '1,50 %' }) === 'Rate: you were quoted 1,00 % per month and the offer is 1,50 % per month.'
  && tEn('loans.offerChangedCheck').startsWith('I understand'), 'aviso de cambios y aceptación expresa en es y en');
ok(detQ.processStage === 'oferta_pendiente', 'etapa "oferta pendiente"');
r = await rpc(ana.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: solQ.id, requestId: reqId(), offer: offQ }));
ok(loans.parseLoanMoneyResult(r.data)?.loanStatus === 'activo', `aceptada (con versión) y desembolsada${r.error ? ' — ' + r.error : ''}`);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.processStage === 'oferta_aceptada_desembolsada' && /^[0-9a-f]{64}$/.test(detQ.contractHash ?? '') && detQ.partial?.available === false,
  'etapa "aceptada y desembolsada", huella del contrato y sin pago parcial disponible (nada vence hoy)');

console.log('\npolítica de endeudamiento (43): aprobar sobre la capacidad exige p_policy_exception');
const beto = await register('beto@correo.co', person({ username: 'BetoRamos2026', firstName: 'Beto', lastName: 'Ramos Gil', docNumber: '1020304092', email: 'beto@correo.co' }));
r = await rpc(beto.id, 'solicitar_prestamo', loans.requestArgs({ accountId: beto.acc.id, amountCents: C(20000000), months: 6, purpose: 'vehiculo',
  incomeCents: C(2500000), expensesCents: 0, requestId: reqId() }));
const solB = loans.parseLoanStatusResult(r.data);
const detB = loans.parseLoanDetail((await rpc(beto.id, 'detalle_prestamo', { p_loan: solB?.id })).data);
ok(detB?.capacity?.overCapacity === true, 'la solicitud supera la política (aviso al cliente, no bloquea)');
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: solB?.id, p_concept: CONCEPT });
ok(!!r.error && /política interna de endeudamiento/.test(r.error), `sin excepción no se aprueba: ${r.error?.slice(0, 90)}…`);
r = await rpc(admin.id, 'aprobar_prestamo', { p_loan: solB?.id, p_concept: CONCEPT, p_policy_exception: 'Cliente con ahorros y garantía real verificada por el banco.' });
ok(!r.error && r.data?.status === 'aprobado', `con p_policy_exception se aprueba${r.error ? ': ' + r.error : ''}`);
ok(!/debt_policy_exception|policy_exception/.test(JSON.stringify((await rpc(beto.id, 'detalle_prestamo', { p_loan: solB?.id })).data)),
  'el cliente no ve la justificación de la excepción');

console.log('\npago parcial ("Pagar otro valor", 43)');
const anaPay = { loanId: solQ.id, accountId: ana.acc.id };
expectError(await rpc(ana.id, 'pagar_parcial_prestamo', loans.partialPayArgs({ ...anaPay, amountCents: C(10000), requestId: reqId() })),
  'errors.partialNothingDue', 'sin nada vencido hoy');
await db.query(`update loan_installments set due_date = (now() at time zone 'America/Bogota')::date - 5 where loan_id = $1 and number = 1`, [solQ.id]);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
const maxP = detQ.partial?.maxAmountCents;
ok(detQ.partial?.available === true && maxP > detQ.installments[0].amountCents && detQ.mora?.paymentState === 'en_mora',
  `con la cuota 1 vencida: máximo de hoy ${core.formatMoney(maxP, 'COP', 'es')} (cuota + mora, del servidor)`);
const over = expectError(await rpc(ana.id, 'pagar_parcial_prestamo', loans.partialPayArgs({ ...anaPay, amountCents: maxP + C(1000), requestId: reqId() })),
  'errors.partialOverDue', 'más de lo que se debe hoy');
ok(over?.params?.amount === core.formatMoney(maxP, 'COP', 'es') && tEn('errors.partialOverDue', over.params).includes('Pay all'), 'el aviso trae el máximo, en es y en');
ok(JSON.stringify(loans.partialPayArgs({ ...anaPay, amountCents: C(50000), requestId: 'x' })) === JSON.stringify({ p_loan: solQ.id, p_account: ana.acc.id, p_amount: 50000, p_request_id: 'x' }),
  'partialPayArgs: los argumentos exactos');
const pId = reqId();
const balA = await balance(ana.acc.id);
r = await rpc(ana.id, 'pagar_parcial_prestamo', loans.partialPayArgs({ ...anaPay, amountCents: C(50000), requestId: pId }));
const part1 = loans.parsePartialResult(r.data);
ok(part1 && core.isReceiptCode(part1.receiptCode) && part1.duplicate === false && part1.amountCents === C(50000) && part1.completed.length === 0
  && part1.applied?.order.join(',') === 'mora,interes,capital' && part1.applied.lateInterestCents > 0
  && part1.applied.lateInterestCents + part1.applied.interestCents + part1.applied.principalCents === C(50000),
  `pago parcial ${part1?.receiptCode}: mora → interés → capital, la cuota sigue pendiente${r.error ? ' — ' + r.error : ''}`);
ok((await balance(ana.acc.id)) === balA - 50000 && part1.dueTodayAfterCents === maxP - C(50000), 'salió de la cuenta y baja lo que se debe hoy');
r = await rpc(ana.id, 'pagar_parcial_prestamo', loans.partialPayArgs({ ...anaPay, amountCents: C(50000), requestId: pId }));
ok(loans.parsePartialResult(r.data)?.duplicate === true && loans.parsePartialResult(r.data)?.receiptCode === part1.receiptCode && (await balance(ana.acc.id)) === balA - 50000,
  'reintento con el mismo id: el MISMO comprobante, sin cobrar dos veces');
ok(loans.loanOperationKey({ kind: 'parcial', loanId: solQ.id, accountId: ana.acc.id, cents: C(50000) })
  !== loans.loanOperationKey({ kind: 'parcial', loanId: solQ.id, accountId: ana.acc.id, cents: C(60000) }), 'otro monto → otra llave');
// Con la cuota a medio pagar (sin nada vencido): no se abona a capital hasta terminarla
await db.query(`update loan_installments set due_date = (now() at time zone 'America/Bogota')::date + 20, status = 'pendiente' where loan_id = $1 and number = 1`, [solQ.id]);
await db.query(`update loans set status = 'activo' where id = $1`, [solQ.id]);
const ppf = expectError(await rpc(ana.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: solQ.id, amountCents: C(100000), option: 'cuota' })),
  'errors.prepayPartialFirst', 'abono a capital con una cuota a medio pagar');
ok(ppf?.params?.number === '1' && tEn('errors.prepayPartialFirst', ppf.params).startsWith('Installment 1 has a partial payment'), 'el aviso trae la cuota, en es y en');
await db.query(`update loan_installments set due_date = (now() at time zone 'America/Bogota')::date - 5 where loan_id = $1 and number = 1`, [solQ.id]);
// Comprobante del pago parcial (kind 'parcial') en es y en
r = await rpc(ana.id, 'get_receipt', { p_code: part1.receiptCode });
const recP = money.parseReceipt(r.data);
ok(recP?.kind === 'pago_parcial_prestamo' && recP.loanPayment?.kind === 'parcial' && recP.loanPayment.items.length === 1
  && recP.loanPayment.items[0].completed === false && recP.loanPayment.totalCents === C(50000)
  && recP.loanPayment.lateInterestCents === part1.applied.lateInterestCents, 'get_receipt.loan_payment con kind "parcial" y lo aplicado por cuota');
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  const lay = layoutMod.receiptLayout(recP, tt, lg, { mode: 'screen', ownAccounts: [ana.acc] });
  const ids = lay.rows.map((x) => x.id);
  ok(lay.icon === 'loan' && ids.includes('loanInstallments') && ids.includes('loanCompleted') && ids.includes('loanOrder')
    && !lay.rows.some((x) => /missing/.test(x.label + x.value)) && lay.title === tt('receipt.titleLoanPartial'),
    `comprobante del pago parcial (${lg}): "${lay.title}", cuotas abonadas, cuotas pagadas y orden de imputación`);
}
ok(labels.loanNoticeText && core.formatMoney && tEn('receipt.defaultLoanPartial', { code: solQ.code }) === `Partial payment of loan ${solQ.code}`, 'descripción del pago parcial traducida');
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.partialPayments.length === 1 && detQ.partialPayments[0].receiptCode === part1.receiptCode && detQ.next?.paidPartialCents === C(50000)
  && detQ.installments[0].partialPaidCents === C(50000), 'el detalle muestra el pago parcial y lo abonado a la cuota');
// Completa la cuota con lo que falta hoy (valor del servidor)
r = await rpc(ana.id, 'pagar_parcial_prestamo', loans.partialPayArgs({ ...anaPay, amountCents: detQ.partial.maxAmountCents, requestId: reqId() }));
const part2 = loans.parsePartialResult(r.data);
ok(part2?.completed.includes(1) && part2.dueTodayAfterCents === 0, `con lo que faltaba la cuota 1 queda pagada${r.error ? ' — ' + r.error : ''}`);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.installments[0].status === 'pagada' && detQ.processStage === 'desembolsada_activa' && detQ.status === 'activo', 'cuota pagada, crédito activo (etapa "activa")');

console.log('\nreestructuración (41): antes / después, versión y aceptar');
const REASON = 'Ajuste de plazo pedido por la clienta por cambio de empleo.';
r = await rpc(admin.id, 'admin_proponer_reestructuracion', { p_loan: solQ.id, p_months: 18, p_rate: 1.2, p_condone_late: false, p_reason: REASON });
const prop1 = loans.parseRestructuring(r.data);
ok(prop1 && prop1.version === 1 && prop1.status === 'propuesta', `el banco propone (versión 1)${r.error ? ': ' + r.error : ''}`);
r = await rpc(admin.id, 'admin_proponer_reestructuracion', { p_loan: solQ.id, p_months: 18, p_rate: 1.1, p_condone_late: false, p_reason: REASON });
const prop2 = loans.parseRestructuring(r.data);
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
const ro = detQ.restructuringOffer;
ok(ro && ro.id === prop2.id && ro.version === 2 && ro.months === 18 && ro.rate === 1.1 && ro.before.months === 12 && ro.after.months === 18
  && ro.before.installmentCents === detQ.installmentCents && ro.after.installmentCents < ro.before.installmentCents && ro.principalCents === detQ.principalBalanceCents
  && ro.condoneLate === false && ro.schedule.length === 18, 'propuesta vigente con ANTES y DESPUÉS (plazo, tasa, cuota y capital)');
ok(!('reason' in ro), 'el motivo del analista no se lee en la app');
r = await rpc(ana.id, 'mis_reestructuraciones', { p_loan: solQ.id });
const myR = (r.data ?? []).map(loans.parseRestructuring);
ok(myR.length === 2 && myR[0].version === 2 && myR[1].status === 'cancelada' && labels.restructuringStatusLabel('cancelada', tEn) === 'Cancelled by the bank',
  'mis_reestructuraciones: la nueva y la reemplazada (cancelada)');
expectError(await rpc(ana.id, 'responder_reestructuracion', loans.restructureAnswerArgs({ id: prop2.id, accept: true, version: 1, requestId: reqId() })),
  'errors.restrChanged', 'responder con la versión vieja');
expectError(await rpc(ana.id, 'responder_reestructuracion', loans.restructureAnswerArgs({ id: prop1.id, accept: true, version: 1, requestId: reqId() })),
  'errors.restrNotCurrent', 'la propuesta reemplazada');
expectError(await rpc(pedro.id, 'responder_reestructuracion', loans.restructureAnswerArgs({ id: prop2.id, accept: true, version: 2, requestId: reqId() })),
  'errors.restrNotFound', 'otro cliente');
const rId = reqId();
r = await rpc(ana.id, 'responder_reestructuracion', loans.restructureAnswerArgs({ id: prop2.id, accept: true, version: 2, requestId: rId }));
ok(!r.error && loans.parseRestructuring(r.data?.restructuring)?.status === 'aceptada' && r.data?.duplicate === false, `aceptada${r.error ? ': ' + r.error : ''}`);
r = await rpc(ana.id, 'responder_reestructuracion', loans.restructureAnswerArgs({ id: prop2.id, accept: true, version: 2, requestId: rId }));
ok(r.data?.duplicate === true, 'la misma respuesta otra vez: duplicate, sin cambiar nada');
detQ = loans.parseLoanDetail((await rpc(ana.id, 'detalle_prestamo', { p_loan: solQ.id })).data);
ok(detQ.months === 18 && detQ.rate === 1.1 && detQ.restructuringOffer === null && detQ.installments.filter((i) => i.status !== 'pagada').length === 18,
  'el crédito queda con el plazo, la tasa y la tabla nuevos');
ok(tEs('errors.restrPayOverdueFirst', { amount: 'COP 10.000' }).includes('COP 10.000') && tEn('errors.restrOverUsury').includes('usury'), 'mensajes de la reestructuración en es y en');

console.log('\n¿cómo se calculó? (liquidacion_prestamo, 41)');
r = await rpc(ana.id, 'liquidacion_prestamo', { p_loan: solQ.id });
const liq = loans.parseLiquidation(r.data);
const evs = liq?.events.map((e) => e.event) ?? [];
ok(liq && liq.code === solQ.code && evs[0] === 'desembolso' && evs.filter((e) => e === 'pago_parcial').length === 2 && evs.includes('reestructuracion'),
  `eventos: ${evs.join(', ')}`);
const evD = liq.events[0];
ok(evD.amountCents === C(1200000) && evD.months === 12 && evD.rate === 1.5 && evD.principalAfterCents === C(1200000) && evD.actor === 'cliente',
  'desembolso: monto, plazo, tasa y saldo de capital');
const evP = liq.events.find((e) => e.event === 'pago_parcial');
ok(evP.totalCents === C(50000) && evP.items.length === 1 && evP.items[0].number === 1 && evP.items[0].lateDays === 5 && evP.items[0].tramos.length >= 1
  && evP.items[0].tramos.every((tr) => tr.appliedRate !== null && tr.appliedRate <= tr.contractRate && tr.appliedRate <= tr.usuryMonthly),
  'pago parcial: cuota, días de mora y tramos con la menor entre la mora del contrato y la usura del periodo');
const evR = liq.events.find((e) => e.event === 'reestructuracion');
ok(evR.monthsBefore === 12 && evR.monthsAfter === 18 && evR.installmentAfterCents < evR.installmentBeforeCents, 'reestructuración: plazo y cuota antes y después');
ok(!JSON.stringify(r.data).includes('actor_name":"') || r.data.events.every((e) => e.actor_name === null), 'sin nombres de funcionarios para el cliente');
for (const [tt] of [[tEs], [tEn]]) {
  ok(evs.every((e) => !/missing/.test(labels.liquidationEventLabel(e, tt)) && !/missing/.test(labels.liquidationEventFormula(e, 'COP', tt) || 'ok')),
    `cada evento con nombre y explicación (${tt === tEs ? 'es' : 'en'}): ${evs.map((e) => labels.liquidationEventLabel(e, tt)).join(' · ')}`);
}
expectError(await rpc(pedro.id, 'liquidacion_prestamo', { p_loan: solQ.id }), 'errors.loanNotFound', 'otro cliente no ve la liquidación');
// La de Laura (cuota pagada con mora, 40): tramos con la usura del periodo
const liqL = loans.parseLiquidation((await rpc(laura.id, 'liquidacion_prestamo', { p_loan: sol.id })).data);
ok(liqL?.events.some((e) => (e.event === 'pago_cuota' || e.event === 'pago_total') && e.items.some((i) => i.tramos.length > 0)),
  'crédito de Laura: un pago con mora trae sus tramos (tasa del contrato, usura y tasa aplicada)');

// Libro mayor cuadrado
const sum = (await db.query(`select coalesce(sum(amount), 0)::numeric as s from ledger_entries`)).rows[0].s;
ok(Number(sum) === 0, 'libro mayor: todas las transacciones suman cero');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
