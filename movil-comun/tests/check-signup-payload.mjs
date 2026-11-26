// =============================================================
// Global Bank · movil-comun/tests/check-signup-payload.mjs
// Prueba de punta a punta del registro V2.4.0 de las apps, SIN celular:
//  1. Llena el formulario del registro (screens/register/form.ts) como lo
//     haría una persona: adulto en Colombia, menor en EE. UU., empresa en
//     Colombia (personal y negocio) y empresa en EE. UU.
//  2. Valida cada paso con las reglas de la app (shared/validation.js).
//  3. Arma los metadatos que la app envía a supabase.auth.signUp
//     (lib/api/signupData.ts) y los registra contra el esquema REAL
//     (supabase/schema.sql) en un PostgreSQL 17 en memoria (PGlite).
//  4. Revisa lo guardado, que raw_user_meta_data quede solo con el nombre
//     (M-2) y el inicio de sesión con nombre de usuario.
//
// Uso (Node 22.18+ o 23.6+, que leen TypeScript sin compilar):
//   cd supabase/tests && npm install   (solo la primera vez: trae PGlite)
//   node ../../movil-comun/tests/check-signup-payload.mjs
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

// Fecha de hace N años (AAAA-MM-DD), con la fecha de hoy en Bogotá como el servidor
const TODAY = shared.todayBogota();
const yearsAgo = (n) => `${Number(TODAY.slice(0, 4)) - n}${TODAY.slice(4)}`.replace(/-02-29$/, '-02-28');
const nit = (body) => body + '-' + shared.nitCheckDigit(body);

/** Registra como lo haría GoTrue: inserta en auth.users con los metadatos. */
async function register(email, f) {
  // 1. Cada paso que aplica debe pasar la validación de la app
  const steps = form.stepsFor(f);
  const bad = steps.map((s) => [s, form.validateStep(s, f)]).filter(([, e]) => Object.keys(e).length > 0);
  // 2. Metadatos que envía la app
  const data = uniqPhone38(buildSignUpData(form.toSignUpInput(f)));
  let error = '';
  let id = null;
  try {
    id = (await db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`,
      [email, JSON.stringify(data)])).rows[0].id;
  } catch (e) { error = e.message; }
  return { steps, bad, data, error, id };
}
const profile = async (id) => (await db.query(`select p.*, p.birth_date::text bd from profiles p where id = $1`, [id])).rows[0];
const business = async (id) => (await db.query(`select b.*, b.formation_date::text fd, b.ownership_percentage::text own
  from business_details b where profile_id = $1`, [id])).rows[0];
const accounts = async (id) => (await db.query(`select category from accounts where owner_id = $1 order by is_primary desc`, [id])).rows.map((r) => r.category);
const meta = async (id) => (await db.query(`select raw_user_meta_data m from auth.users where id = $1`, [id])).rows[0].m;

// Datos comunes de un adulto (lo que escribiría la persona, con espacios y formatos variados)
const base = (extra) => ({
  ...form.EMPTY_FORM,
  password: 'ClaveSegura2026', confirm: 'ClaveSegura2026', terms: true,
  ...extra,
});

// ---------------------------------------------------------------------
console.log('Adulto en Colombia, cuenta personal');
const co = base({
  profileType: 'personal', username: '  LauraGomez2026 ',
  firstName: 'Laura', middleName: 'María', lastName: 'Gómez Díaz', birthDate: yearsAgo(30), citizenship: 'VE',
  country: 'CO', docType: 'CC', docNumber: '1.020.304.050',
  phone: '300 123 4567', email: 'Laura@Correo.co', address: 'Calle 10 # 20-30 apto 401', city: 'Medellín',
  region: 'Antioquia', postalCode: ' 050021 ',
  occupation: 'TECNOLOGIA', employmentStatus: 'EMPLEADO', annualIncome: 'COP_20M_50M', sourceOfFunds: 'SALARIO',
});
const rCo = await register('laura@correo.co', co);
ok(rCo.steps.join(',') === 'basic,personal,contact,work,access,terms', 'pasos: ' + rCo.steps.join(' → '));
ok(rCo.bad.length === 0, 'todos los pasos pasan la validación de la app' + (rCo.bad.length ? ' ' + JSON.stringify(rCo.bad) : ''));
ok(!('full_name' in rCo.data) && !('is_minor' in rCo.data), 'la app NO envía full_name ni is_minor (los calcula el servidor)');
ok(rCo.error === '', 'el servidor acepta el registro' + (rCo.error ? ': ' + rCo.error : ''));
if (rCo.id) {
  const p = await profile(rCo.id);
  ok(p.username === 'LauraGomez2026' && p.full_name === 'Laura María Gómez Díaz' && p.first_name === 'Laura'
    && p.middle_name === 'María' && p.last_name === 'Gómez Díaz', 'usuario sin espacios y nombre armado por el servidor: ' + p.full_name);
  ok(p.citizenship === 'VE' && p.postal_code === '050021' && p.phone === '+573001234567' && p.doc_number === '1020304050' && p.is_minor === false,
    'ciudadanía, código postal, celular E.164 y documento normalizado');
  ok(p.occupation === 'TECNOLOGIA' && p.employment_status === 'EMPLEADO' && p.annual_income === 'COP_20M_50M' && p.source_of_funds === 'SALARIO',
    'perfil financiero guardado');
  ok(p.email === 'laura@correo.co', 'correo en minúsculas');
  ok(JSON.stringify(await accounts(rCo.id)) === '["personal"]', 'una cuenta personal');
  const m = await meta(rCo.id);
  ok(JSON.stringify(m) === JSON.stringify({ full_name: 'Laura María Gómez Díaz' }), 'M-2: raw_user_meta_data queda solo con el nombre');
}

// ---------------------------------------------------------------------
console.log('\nMenor en EE. UU. (con acudiente)');
const us = base({
  profileType: 'personal', username: 'SofiaSmith2012',
  firstName: 'Sofía', lastName: 'Smith', birthDate: yearsAgo(12), citizenship: 'US',
  country: 'US', docType: 'PASAPORTE', docNumber: 'a12345678',
  phone: '(202) 555-0123', email: 'sofia@mail.us', address: '100 Main Street Apt 4', city: 'Miami',
  region: 'Florida', postalCode: '33101-1234',
  occupation: 'EN_FORMACION', employmentStatus: 'EN_FORMACION', annualIncome: 'SIN_INGRESOS', sourceOfFunds: 'APOYO_FAMILIAR',
  gName: 'Ana Smith', gRelationship: 'MADRE', gDocType: 'PASAPORTE', gDocNumber: 'G7900001', gPhone: '305-555-0188',
  gEmail: 'Ana.Smith@Mail.us', gBirthDate: yearsAgo(40), gAuthorized: true,
});
const rUs = await register('sofia@mail.us', us);
ok(rUs.steps.join(',') === 'basic,personal,contact,work,guardian,access,terms', 'pasos: ' + rUs.steps.join(' → '));
ok(rUs.bad.length === 0, 'todos los pasos pasan la validación de la app' + (rUs.bad.length ? ' ' + JSON.stringify(rUs.bad) : ''));
ok(rUs.error === '', 'el servidor acepta el registro del menor' + (rUs.error ? ': ' + rUs.error : ''));
if (rUs.id) {
  const p = await profile(rUs.id);
  ok(p.is_minor === true && p.guardian_name === 'Ana Smith' && p.guardian_phone === '+13055550188' && p.guardian_email === 'ana.smith@mail.us'
    && p.guardian_authorized_at !== null, 'menor calculado por el servidor y datos del acudiente guardados');
  ok(p.middle_name === null && p.full_name === 'Sofía Smith' && p.postal_code === '33101-1234', 'sin segundo nombre; ZIP+4 guardado');
}
// Un menor no puede elegir "Pensionado" ni "Pensión" (la app no los muestra y la validación los rechaza)
const usBad = { ...us, employmentStatus: 'PENSIONADO', sourceOfFunds: 'PENSION' };
const eWork = form.validateStep('work', usBad);
ok(!!eWork.employmentStatus && !!eWork.sourceOfFunds, 'la app rechaza Pensionado / Pensión para un menor');
// Un menor que eligió Negocio no puede avanzar del paso personal
const eMinorBiz = form.validateStep('personal', { ...us, profileType: 'business' });
ok(eMinorBiz.birthDate === '@register.minorBusinessBody', 'un menor con cuenta de negocio recibe el aviso "Solo cuenta Personal"');

// ---------------------------------------------------------------------
console.log('\nEmpresa en Colombia (personal y negocio)');
const biz = base({
  profileType: 'both', username: 'CarlosRuiz77',
  firstName: 'Carlos', lastName: 'Ruiz', birthDate: yearsAgo(45), citizenship: 'CO',
  country: 'CO', docType: 'CC', docNumber: '79123456',
  phone: '3105551234', email: 'carlos@empresa.co', address: 'Carrera 43A # 1-50', city: 'Medellín',
  region: 'Antioquia', postalCode: '050021',
  occupation: 'COMERCIO', employmentStatus: 'EMPRESARIO', annualIncome: 'COP_100M_200M', sourceOfFunds: 'NEGOCIO',
  legalName: 'Papelería El Lápiz S.A.S.', dba: 'El Lápiz', taxId: nit('900123456'), entityType: 'SAS',
  formationDate: '2015-03-20', formationRegion: 'Antioquia', industry: 'COMERCIO',
  description: 'Venta de papelería al por mayor y al detal', annualRevenue: 'COP_100M_500M',
  businessPhone: '(300) 555-1234', businessEmail: 'Contacto@ElLapiz.co', businessAddress: 'Calle 50 # 40-20 local 3',
  businessCity: 'Medellín', businessRegion: 'Antioquia', businessPostalCode: '050010', website: 'https://www.ellapiz.co',
  role: 'DUENO', position: 'Gerente general', ownership: '25,5', businessAuthorized: true,
});
const rBiz = await register('carlos@empresa.co', biz);
ok(rBiz.steps.join(',') === 'basic,contact,company,companyContact,work,access', 'pasos: ' + rBiz.steps.join(' → '));
ok(rBiz.bad.length === 0, 'todos los pasos pasan la validación de la app' + (rBiz.bad.length ? ' ' + JSON.stringify(rBiz.bad) : ''));
ok(rBiz.data.ownership_percentage === 25.5, 'la participación "25,5" se envía como número 25.5');
ok(rBiz.error === '', 'el servidor acepta el registro de la empresa' + (rBiz.error ? ': ' + rBiz.error : ''));
if (rBiz.id) {
  const b = await business(rBiz.id);
  ok(b && b.legal_name === 'Papelería El Lápiz S.A.S.' && b.dba === 'El Lápiz' && b.tax_id_type === 'NIT' && b.entity_type === 'SAS'
    && b.fd === '2015-03-20' && b.formation_region === 'Antioquia' && b.industry === 'COMERCIO', 'datos de la empresa guardados');
  ok(b.business_phone === '+573005551234' && b.business_email === 'contacto@ellapiz.co' && b.business_postal_code === '050010'
    && b.website === 'https://www.ellapiz.co' && b.annual_revenue === 'COP_100M_500M', 'contacto de la empresa guardado (teléfono E.164, correo en minúsculas)');
  ok(b.business_role === 'DUENO' && b.business_position === 'Gerente general' && b.own === '25.50' && b.business_authorized_at !== null,
    'relación con la empresa guardada (25,50 %)');
  ok(JSON.stringify(await accounts(rBiz.id)) === '["personal","empresa"]', 'una cuenta personal (principal) y una de empresa');
}

// ---------------------------------------------------------------------
console.log('\nEmpresa en EE. UU. (solo negocio)');
const bizUs = base({
  profileType: 'business', username: 'MikeLee2026',
  firstName: 'Mike', lastName: 'Lee', birthDate: yearsAgo(38), citizenship: 'US',
  country: 'US', docType: 'OTRO', docNumber: 'DL-55443',
  phone: '202.555.0177', email: 'mike@company.us', address: '200 Biscayne Blvd Suite 5', city: 'Miami',
  region: 'Florida', postalCode: '33131',
  occupation: 'TECNOLOGIA', employmentStatus: 'INDEPENDIENTE', annualIncome: 'USD_50K_100K', sourceOfFunds: 'NEGOCIO',
  legalName: 'Lee Software LLC', taxId: '12-3456789', entityType: 'LLC', formationDate: '2018-07-01',
  formationRegion: 'Delaware', industry: 'TECNOLOGIA', description: 'Software development services',
  annualRevenue: 'USD_100K_500K', businessPhone: '(305) 555-0100', businessEmail: 'contact@leesoftware.us',
  businessAddress: '200 Biscayne Blvd Suite 5', businessCity: 'Miami', businessRegion: 'Florida', businessPostalCode: '33131-0001',
  role: 'REPRESENTANTE_AUTORIZADO', position: 'Operations manager', ownership: '0', businessAuthorized: true,
});
const rBizUs = await register('mike@company.us', bizUs);
ok(rBizUs.bad.length === 0, 'todos los pasos pasan la validación de la app' + (rBizUs.bad.length ? ' ' + JSON.stringify(rBizUs.bad) : ''));
ok(rBizUs.error === '', 'el servidor acepta la empresa de EE. UU. (EIN, representante con 0 %)' + (rBizUs.error ? ': ' + rBizUs.error : ''));
if (rBizUs.id) {
  const b = await business(rBizUs.id);
  ok(b && b.tax_id_type === 'EIN' && b.tax_id === '12-3456789' && b.dba === null && b.website === null && b.own === '0.00',
    'EIN guardado; nombre comercial y sitio web vacíos (opcionales)');
  ok(JSON.stringify(await accounts(rBizUs.id)) === '["empresa"]', 'una sola cuenta de empresa');
}

// ---------------------------------------------------------------------
console.log('\nUsuario repetido e inicio de sesión con usuario');
const dup = await register('otra@correo.co', { ...co, username: 'lauragomez2026', docNumber: '1020304099' });
ok(dup.bad.length === 0 && dup.error === 'Ese nombre de usuario ya está en uso. Elige otro.',
  'el servidor rechaza el usuario repetido sin distinguir mayúsculas (la app lo muestra con un mensaje neutro)');
// Contraseña como la guarda GoTrue (bcrypt $2a$) y login como anónimo, igual que la app
await db.query(`update auth.users set encrypted_password = extensions.crypt('ClaveSegura2026', extensions.gen_salt('bf', 10)) where id = $1`, [rCo.id]);
const loginAs = async (u, p) => {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '', true); set local role anon;`);
    const r = (await db.query(`select login_email_for_username($1, $2) as r`, [u, p])).rows[0].r;
    await db.exec('commit');
    return r;
  } catch (e) { await db.exec('rollback'); throw e; }
};
ok(await loginAs(shared.normUsername(' lauragomez2026 '), 'ClaveSegura2026') === 'laura@correo.co', 'con usuario y contraseña correctos devuelve el correo (sin distinguir mayúsculas)');
ok(await loginAs('LauraGomez2026', 'otraClave1') === null, 'contraseña incorrecta → null (la app muestra "Usuario o contraseña incorrectos.")');
ok(await loginAs('laura@correo.co', 'ClaveSegura2026') === null, 'con el correo NO entra: solo con nombre de usuario');

// ---------------------------------------------------------------------
console.log('\nContraseña medida en bytes (M-1)');
const longEnye = 'ñ'.repeat(40) + 'a1';           // 42 caracteres, 82 bytes
const okEnye = 'ñ'.repeat(34) + 'a1';             // 36 caracteres, 70 bytes
ok(shared.utf8Bytes(longEnye) === 82 && shared.utf8Bytes('a' + String.fromCodePoint(0x1F600)) === 5,
  'utf8Bytes cuenta bytes UTF-8 (ñ = 2, emoji = 4)');
ok(form.validateStep('access', { ...co, password: longEnye, confirm: longEnye }).password
  === 'La contraseña es muy larga para los caracteres especiales que usa (tildes, ñ o emojis). Acórtala o usa menos de esos caracteres.',
  'la app rechaza una contraseña de 42 caracteres con ñ (82 bytes): con ella no se podría entrar por usuario');
ok(!form.validateStep('access', { ...co, password: okEnye, confirm: okEnye }).password, 'acepta una con ñ que cabe en 72 bytes');
await db.query(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 10)) where id = $1`, [rUs.id, okEnye]);
ok(await loginAs('SofiaSmith2012', okEnye) === 'sofia@mail.us', 'y con esa contraseña (70 bytes) sí entra por usuario');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
