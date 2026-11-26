// =============================================================
// Global Bank · movil-comun/tests/check-kyc-rpc.mjs  (verificación de identidad, migración 51)
// Prueba de punta a punta de la VERIFICACIÓN DE IDENTIDAD de las apps, SIN celular:
// usa las funciones puras de lib/api/kycPayload.js (parseKyc, kycPhotoPath,
// kycNeedsAction, isAlreadyUploaded) y llama a mi_verificacion / enviar_verificacion /
// admin_revisar_verificacion REALES (schema.sql + migraciones/) en PGlite. Las fotos se
// "suben" como lo hace Supabase Storage: un insert en storage.objects con el rol del
// cliente, que pasa por la política del bucket privado.
//  1. funciones puras (rutas, estados, "ya existe");
//  2. pendiente → aviso amarillo; subir solo a SU carpeta; sin selfie no se envía;
//  3. en revisión (sin aviso amarillo); doble envío rechazado;
//  4. rechazada con motivo → aviso amarillo con el motivo; reenvío en una carpeta nueva;
//  5. aprobada: ya no sube ni envía; todos los mensajes traducidos (es y en).
// Uso: npm run test:kyc (en android/ o ios/). Requiere supabase/tests con PGlite.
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
const kycP = await import(here('../lib/api/kycPayload.js').href);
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
console.log('✔ esquema cargado (schema.sql + migraciones, con la 51)');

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
  p_from: 'uuid', p_type: 'text', p_amount: 'numeric', p_to_number: 'text', p_key_type: 'text', p_key: 'text', p_bank: 'text',
  p_account_number: 'text', p_holder: 'text', p_description: 'text', p_request_id: 'uuid', p_account: 'uuid', p_code: 'text',
  p_number: 'text', p_alias: 'text', p_limit: 'int', p_offset: 'int', p_enabled: 'boolean', p_reason: 'text',
  // 47
  p_account_type: 'text', p_holder_doc_type: 'text', p_holder_doc_number: 'text', p_save_favorite: 'boolean', p_id: 'uuid',
  // 48
  p_dest_currency: 'text', p_routing_number: 'text', p_rate_id: 'uuid', p_expected_to: 'numeric', p_to_currency: 'text', p_amount_is_target: 'boolean',
  // 51
  p_folder: 'uuid', p_approve: 'boolean', p_status: 'text', p_search: 'text',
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
const C = (u) => u * 100;
const balance = async (accId) => Number((await db.query(`select balance from accounts where id = $1`, [accId])).rows[0].balance);
function expectError(res, key, label) {
  const found = res.error ? resolveMessage(table, res.error) : null;
  const exists = found && typeof flat(es, found.key) === 'string' && typeof flat(en, found.key) === 'string';
  ok(!!res.error && found?.key === key && exists, `${label}: "${res.error ?? '(sin error)'}" → ${found?.key ?? 'SIN TRADUCCIÓN'}`);
  return found;
}

async function upload(uid, path, meta = { mimetype: 'image/jpeg', size: 300000 }) {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    await db.query(`insert into storage.objects (bucket_id, name, owner, metadata) values ('verificacion-identidad', $1, $2, $3)`, [path, uid, JSON.stringify(meta)]);
    await db.exec('commit');
    return '';
  } catch (e) { await db.exec('rollback'); return e.message; }
}
const mine = async (uid) => kycP.parseKyc((await rpc(uid, 'mi_verificacion')).data);
const keys = (dict) => ['pendiente', 'en_revision', 'aprobada', 'rechazada'].every((s) => typeof flat(dict, `kyc.status.${s}`) === 'string' && typeof flat(dict, `kyc.statusBody.${s}`) === 'string');

const ana = await register('ana.kyc@correo.co', person({ username: 'AnaKyc2026', firstName: 'Ana', lastName: 'Ríos Paz', docNumber: '1020308001', email: 'ana.kyc@correo.co' }));
const beto = await register('beto.kyc@correo.co', person({ username: 'BetoKyc2026', firstName: 'Beto', lastName: 'Luna Gil', docNumber: '1020308002', email: 'beto.kyc@correo.co' }));
const admin = await register('jefe.kyc@correo.co', person({ username: 'JefeKyc2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020308003', email: 'jefe.kyc@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);

// ---------- 1. Funciones puras ----------
console.log('\nFunciones puras (kycPayload.js)');
const F = reqId();
ok(kycP.kycPhotoPath(ana.id, F, 'frente') === `${ana.id}/${F}/frente.jpg` && kycP.kycPhotoPath(ana.id, F, 'selfie') === `${ana.id}/${F}/selfie.jpg`
  && kycP.kycPhotoPath(ana.id, 'x', 'frente') === null && kycP.kycPhotoPath('../x', F, 'frente') === null && kycP.kycPhotoPath(ana.id, F, 'cedula') === null,
  'kycPhotoPath: <usuario>/<envío>/frente|respaldo|selfie.jpg; nada raro (sin uuid, "../", otro nombre)');
ok(kycP.isAlreadyUploaded({ message: 'The resource already exists', statusCode: '409' }) && !kycP.isAlreadyUploaded({ message: 'new row violates row-level security policy' }),
  'isAlreadyUploaded: "ya existe" (reintento tras un corte) sí; un rechazo de la política no');
ok(kycP.parseKyc(null) === null && kycP.parseKyc({ status: 'otra' }) === null && kycP.KYC_MAX_BYTES === 5242880,
  'parseKyc: con una respuesta rara no muestra nada; tope de 5 MB = el del bucket');
ok(keys(es) && keys(en), 'los 4 estados tienen nombre y explicación en es y en');

// ---------- 2. Pendiente ----------
console.log('\nPendiente: aviso amarillo y subida de las fotos');
let k = await mine(ana.id);
ok(k && k.status === 'pendiente' && k.canSubmit && kycP.kycNeedsAction(k) && k.folderPrefix === ana.id && k.bucket === 'verificacion-identidad' && k.last === null,
  'cuenta nueva: "pendiente", puede enviar y se muestra el aviso amarillo de Inicio');
ok(await upload(ana.id, kycP.kycPhotoPath(beto.id, F, 'frente')) !== '' && await upload(ana.id, `${ana.id}/${F}/frente.pdf`) !== '',
  'no sube a la carpeta de otro cliente ni con otro nombre/extensión (política del bucket)');
ok(await upload(ana.id, kycP.kycPhotoPath(ana.id, F, 'frente')) === '' && await upload(ana.id, kycP.kycPhotoPath(ana.id, F, 'respaldo')) === '',
  'sube el frente y el respaldo a SU carpeta con las rutas de la app');
expectError(await rpc(ana.id, 'enviar_verificacion', { p_folder: F }), 'errors.kycMissingSelfie', 'sin la selfie');
ok(await upload(ana.id, kycP.kycPhotoPath(ana.id, F, 'selfie')) === '', 'sube la selfie');
const seen = (await rpc(beto.id, 'mi_verificacion')).data;
ok(seen.status === 'pendiente' && seen.last === null, 'otro cliente no ve nada de la verificación de Ana');

// ---------- 3. En revisión ----------
console.log('\nEn revisión');
const sent = await rpc(ana.id, 'enviar_verificacion', { p_folder: F });
k = await mine(ana.id);
ok(!sent.error && k.status === 'en_revision' && !k.canSubmit && !kycP.kycNeedsAction(k) && !!k.last?.submittedAt,
  'enviada: "en revisión", ya no se puede enviar y el aviso cambia a "Estamos verificando"');
ok(sent.data && !('front_path' in sent.data) && !('client' in sent.data), 'la respuesta al cliente no trae rutas ni datos del perfil');
expectError(await rpc(ana.id, 'enviar_verificacion', { p_folder: reqId() }), 'errors.kycInReview', 'otro envío mientras está en revisión');
ok(await upload(ana.id, kycP.kycPhotoPath(ana.id, reqId(), 'frente')) !== '', 'en revisión no se pueden subir más fotos');

// ---------- 4. Rechazada ----------
console.log('\nRechazada con motivo');
const list = (await rpc(admin.id, 'admin_verificaciones', { p_status: 'en_revision' })).data;
const vid = list.find((x) => x.client_id === ana.id)?.id;
const rej = await rpc(admin.id, 'admin_revisar_verificacion', { p_id: vid, p_approve: false, p_reason: 'La foto del frente está borrosa, tómala de nuevo.' });
k = await mine(ana.id);
ok(!rej.error && k.status === 'rechazada' && k.canSubmit && kycP.kycNeedsAction(k) && k.last?.rejectReason === 'La foto del frente está borrosa, tómala de nuevo.',
  'rechazada: vuelve el aviso amarillo con el motivo del banco y puede enviar de nuevo');
const F2 = reqId();
for (const kind of kycP.KYC_PHOTOS) await upload(ana.id, kycP.kycPhotoPath(ana.id, F2, kind));
ok(!(await rpc(ana.id, 'enviar_verificacion', { p_folder: F2 })).error && (await mine(ana.id)).status === 'en_revision', 'reenvío en una carpeta nueva → en revisión');

// ---------- 5. Aprobada ----------
console.log('\nAprobada');
const vid2 = (await rpc(admin.id, 'admin_verificaciones', { p_status: 'en_revision' })).data.find((x) => x.client_id === ana.id)?.id;
await rpc(admin.id, 'admin_revisar_verificacion', { p_id: vid2, p_approve: true });
k = await mine(ana.id);
ok(k.status === 'aprobada' && !k.canSubmit && !kycP.kycNeedsAction(k), 'aprobada: sin aviso y sin poder enviar');
const F3 = reqId();
ok(await upload(ana.id, kycP.kycPhotoPath(ana.id, F3, 'frente')) !== '', 'aprobada: ya no sube fotos');
expectError(await rpc(ana.id, 'enviar_verificacion', { p_folder: F3 }), 'errors.kycAlreadyApproved', 'enviar ya aprobada');
expectError(await rpc(beto.id, 'enviar_verificacion', { p_folder: F3 }), 'errors.kycMissingFront', 'enviar sin fotos');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
