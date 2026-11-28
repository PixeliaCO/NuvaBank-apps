// =============================================================
// GlobitiFib · movil-comun/tests/check-block-rpc.mjs  (bloqueo, novedades y PQR, migración 52)
// Prueba de punta a punta del BLOQUEO de la app, SIN celular: funciones puras de
// lib/api/blockPayload.js, claimPayload.js y loginLookup.js contra mi_bloqueo,
// mis_novedades, crear_solicitud_desbloqueo, crear_pqr y login_lookup REALES (PGlite).
// Uso: npm run test:block (en android/ o ios/).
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
console.log('✔ esquema cargado (schema.sql + migraciones, con la 52)');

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
  // 52
  p_user: 'uuid', p_profile: 'uuid', p_reason_code: 'text', p_resolution: 'text', p_active: 'boolean', p_phone: 'text', p_email: 'text', p_unlock: 'boolean', p_note: 'text', p_username: 'text', p_password: 'text', p_ids: 'uuid[]',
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


const blockP = await import(here('../lib/api/blockPayload.js').href);
const claimP = await import(here('../lib/api/claimPayload.js').href);
const login = await import(here('../lib/api/loginLookup.js').href);

const ana = await register('ana.blq@correo.co', person({ username: 'AnaBloq2026', firstName: 'Ana', lastName: 'Ríos Paz', docNumber: '1020309001', email: 'ana.blq@correo.co' }));
const beto = await register('beto.blq@correo.co', person({ username: 'BetoBloq2026', firstName: 'Beto', lastName: 'Luna Gil', docNumber: '1020309002', email: 'beto.blq@correo.co' }));
const admin = await register('jefe.blq@correo.co', person({ username: 'JefeBloq2026', firstName: 'Admin', lastName: 'Banco', docNumber: '1020309003', email: 'jefe.blq@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
const tr = (key, params) => [tEs(key, params), tEn(key, params)];
const noMissing = (key, params) => tr(key, params).every((s) => !s.includes('[missing') && !/%\{|\{\{/.test(s));

// ---------- 1. Cuenta bloqueada ----------
console.log('\nCuenta bloqueada: motivo, aviso y solicitud de desbloqueo');
await rpc(admin.id, 'admin_set_account_status', { p_account: ana.acc.id, p_status: 'bloqueada', p_reason: 'Revisión de seguridad del banco' });
let b = blockP.parseBlock((await rpc(ana.id, 'mi_bloqueo')).data);
ok(b && !b.userBlocked && b.accounts.length === 1 && b.accounts[0].id === ana.acc.id && b.accounts[0].reason === 'Revisión de seguridad del banco'
  && b.accounts[0].number === '••••' + ana.acc.number.slice(-4) && b.unreadNotices === 1 && b.contact.email === 'ana.blq@correo.co',
  'parseBlock: la cuenta bloqueada con su motivo (enmascarada) y 1 novedad');
ok(noMissing('block.accountTitle', { number: b.accounts[0].number }) && tEs('block.accountTitle', { number: '••••1234' }) === 'Tu cuenta ••••1234 está bloqueada'
  && tEs('block.contact') === 'Contactar a GlobitiFib', 'textos del aviso: "Tu cuenta ••••1234 está bloqueada" y "Contactar a GlobitiFib" (es y en, sin marcadores sueltos)');
const ns = blockP.parseNotices((await rpc(ana.id, 'mis_novedades', { p_limit: 100 })).data);
ok(ns.length === 1 && ns[0].kind === 'cuenta_bloqueada' && /Revisión de seguridad/.test(ns[0].message), 'parseNotices: la novedad del bloqueo con su motivo');
const args = blockP.unblockArgs({ accountId: ana.acc.id, phone: ' 300 123 4567 ', email: 'ANA.blq@correo.co ', description: '  Los movimientos son míos,\n por favor desbloquéenla. ', requestId: reqId() });
ok(args.p_email === 'ana.blq@correo.co' && args.p_description === 'Los movimientos son míos, por favor desbloquéenla.' && args.p_account === ana.acc.id,
  'unblockArgs: correo en minúsculas y descripción limpia en una línea (como el servidor)');
expectError(await rpc(ana.id, 'crear_solicitud_desbloqueo', { ...args, p_phone: '12' }), 'errors.pqrPhone', 'celular inválido');
const s1 = claimP.parseClaim((await rpc(ana.id, 'crear_solicitud_desbloqueo', args)).data);
ok(s1 && s1.pqrType === 'SOLICITUD' && s1.topic === 'DESBLOQUEO_CUENTA' && s1.accountNumber === '••••' + ana.acc.number.slice(-4) && s1.receiptCode === null,
  'parseClaim: solicitud de desbloqueo (tipo, tema y cuenta enmascarada, sin comprobante)');
ok(noMissing('pqr.sentBody', { radicado: s1.radicado, type: tEs(`pqr.type.${s1.pqrType}`) }) && noMissing('pqr.topic.DESBLOQUEO_CUENTA', { number: s1.accountNumber }),
  'textos de la confirmación y del tema (es y en)');
b = blockP.parseBlock((await rpc(ana.id, 'mi_bloqueo')).data);
ok(b.requests.length === 1 && claimP.isClaimOpen(b.requests[0].status), 'mi_bloqueo trae la solicitud abierta (la app muestra "Ya enviaste tu solicitud…")');
await rpc(admin.id, 'admin_resolver_desbloqueo', { p_id: s1.id, p_unlock: true, p_note: 'Revisamos y la cuenta queda desbloqueada.' });
b = blockP.parseBlock((await rpc(ana.id, 'mi_bloqueo')).data);
ok(b.accounts.length === 0 && b.requests[0].status === 'resuelto_a_favor', 'desbloqueada: ya no aparece el aviso; la solicitud queda resuelta a favor');

// ---------- 2. Usuario bloqueado: modo bloqueado ----------
console.log('\nUsuario bloqueado: entra en "modo bloqueado"');
await db.query(`update auth.users set encrypted_password = extensions.crypt('ClaveSegura2026', extensions.gen_salt('bf')) where id = $1`, [beto.id]);
await rpc(admin.id, 'admin_set_user_active', { p_user: beto.id, p_active: false, p_reason: 'Documento pendiente de verificación' });
const lk = login.parseLoginLookup((await rpc(null, 'login_lookup', { p_username: 'BetoBloq2026', p_password: 'ClaveSegura2026' })).data);
ok(lk.status === 'inactive' && lk.email === 'beto.blq@correo.co', 'login_lookup: "inactive" con el correo → la app entra en modo bloqueado');
const lkBad = login.parseLoginLookup((await rpc(null, 'login_lookup', { p_username: 'BetoBloq2026', p_password: 'OtraClave2026' })).data);
ok(lkBad.status === 'invalid' && login.loginLookupError({ status: 'inactive' })?.key === 'errors.userInactive',
  'con otra contraseña: genérico; sin correo (servidor sin la 52): el aviso de siempre');
// 54: el teclado puso la primera letra en minúscula → entra igual y la app usa la variante correcta
const lkFlip = login.parseLoginLookup((await rpc(null, 'login_lookup', { p_username: 'BetoBloq2026', p_password: 'claveSegura2026' })).data);
ok(lkFlip.status === 'inactive' && lkFlip.flipped === true && login.flipFirstLetter('claveSegura2026') === 'ClaveSegura2026'
  && login.flipFirstLetter('ClaveSegura2026') === 'claveSegura2026' && login.flipFirstLetter('2026Clave') === null && lk.flipped === undefined,
  '54: la primera letra en mayúscula o minúscula entra (flipped) y flipFirstLetter da la contraseña real');
b = blockP.parseBlock((await rpc(beto.id, 'mi_bloqueo')).data);
ok(b.userBlocked && b.userReason === 'Documento pendiente de verificación', 'modo bloqueado: ve que está bloqueado y el motivo');
expectError(await rpc(beto.id, 'lookup_account', { p_number: '0000000001' }), 'errors.userInactive', 'lo demás sigue cerrado');
ok(/Contactar a GlobitiFib/.test(tEs('errors.userInactive')), 'el aviso de usuario inactivo ahora dice "Contactar a GlobitiFib"');
const s2 = claimP.parseClaim((await rpc(beto.id, 'crear_solicitud_desbloqueo', blockP.unblockArgs({ accountId: null, phone: '3105550102', email: 'beto.blq@correo.co',
  description: 'Ya entregué mi documento en la oficina.', requestId: reqId() }))).data);
ok(s2 && s2.topic === 'DESBLOQUEO_USUARIO' && s2.pqrType === 'SOLICITUD', 'el usuario bloqueado radica su solicitud de desbloqueo');
const myC = (await rpc(beto.id, 'mis_reclamos')).data.map(claimP.parseClaim);
ok(myC.some((c) => c.id === s2.id), 'y la ve en Mis reclamos');

// ---------- 3. PQR general: clasificación ----------
console.log('\nPQR general');
ok(blockP.pqrDescriptionIssue('corto') === 'errors.pqrDescription' && blockP.pqrDescriptionIssue('Esto es un mensaje válido') === null, 'validación previa de la descripción');
const q = claimP.parseClaim((await rpc(ana.id, 'crear_pqr', blockP.pqrArgs({ description: 'Sugiero que agreguen el modo oscuro.', requestId: reqId() }))).data);
ok(q.pqrType === 'SUGERENCIA' && q.topic === 'GENERAL' && noMissing(`pqr.type.${q.pqrType}`) && noMissing('pqr.topic.GENERAL'), 'clasificada como sugerencia, con su texto en es y en');
ok(blockP.PQR_TYPES.every((x) => noMissing(`pqr.type.${x}`)), 'los 5 tipos tienen nombre en es y en');

// ---------- 4. KYC: los textos con datos se arman bien (corrección del 21 nov) ----------
ok(tEs('kyc.stepOf', { n: 1, total: 3 }) === 'Foto 1 de 3' && tEn('kyc.uploading', { n: 2, total: 3 }) === 'Uploading photo 2 of 3…'
  && !JSON.stringify(es.kyc).includes('{{'), 'verificación de identidad: "Foto 1 de 3" (antes salían las llaves {{n}})');

// ---------- 5. Seguridad y bloqueos (55) ----------
console.log('\nSeguridad y bloqueos (55)');
const lp = (data) => login.loginLookupError(login.parseLoginLookup(data));
ok(lp({ status: 'invalid', attempts_left: 2 }).key === 'errors.loginAttemptsLeft' && lp({ status: 'invalid', attempts_left: 2 }).params.count === '2'
  && lp({ status: 'invalid', attempts_left: 1 }).key === 'errors.loginAttemptsLeftOne' && lp({ status: 'invalid' }).key === 'errors.invalidCredentials'
  && lp({ status: 'locked', retry_after_seconds: 900 }).params.seconds === '900'
  && tEs('errors.loginAttemptsLeft', { count: 2 }).includes('Te quedan 2 intentos') && noMissing('errors.loginLockedCountdown'),
  'login: "Te quedan X intentos…" en el 3.º y 4.º fallo y los segundos del bloqueo para la cuenta regresiva');
await db.query(`update auth.users set encrypted_password = extensions.crypt('ClaveAna2026', extensions.gen_salt('bf')) where id = $1`, [ana.id]);
const tries = [];
for (let i = 0; i < 5; i++) { const rr = await rpc('', 'login_lookup', { p_username: 'AnaBloq2026', p_password: 'Mala2026x' }); tries.push(login.parseLoginLookup(rr.data)); }
ok(tries[2].attemptsLeft === 2 && tries[3].attemptsLeft === 1 && tries[4].status === 'locked', 'contra el servidor real: avisos y bloqueo temporal al 5.º fallo' + (tries[4].status === 'locked' ? '' : ' ' + JSON.stringify(tries)));
let stA = blockP.parseAccountState((await rpc(ana.id, 'mi_estado_cuenta')).data);
ok(stA?.state === 'bloqueo_temporal' && stA.lockedUntil && noMissing('security.title.bloqueo_temporal'), 'mi_estado_cuenta: bloqueo temporal con su hora de fin');
await rpc(admin.id, 'admin_unblock_account', { p_profile: ana.id, p_note: 'Prueba de la app', p_resolution: 'desbloqueado' });
await rpc(admin.id, 'admin_block_account', { p_profile: ana.id, p_reason_code: 'uso_indebido', p_note: 'Prueba de restricción' });
stA = blockP.parseAccountState((await rpc(ana.id, 'mi_estado_cuenta')).data);
ok(stA?.state === 'restringida' && stA.canOperate === false && stA.reasonEs === 'Uso indebido' && stA.fullName && stA.docLast4?.length === 4,
  'restringida: estado, motivo bilingüe y datos del formulario (nombre y documento enmascarado)');
const accAna = (await db.query(`select id from accounts where owner_id = $1 and is_primary`, [ana.id])).rows[0].id;
await db.query(`update accounts set balance = balance where id = $1`, [accAna]);
await rpc(admin.id, 'admin_credit', { p_account: accAna, p_amount: 100000, p_description: null, p_request_id: reqId() });
expectError(await rpc(ana.id, 'create_withdrawal_code', { p_account: accAna, p_amount: 20000, p_request_id: reqId() }), 'errors.stateRestricted',
  'restringida: el retiro se rechaza con un mensaje traducido');
ok(blockP.NOTICE_KINDS.includes('usuario_restringido') && blockP.parseNotices((await rpc(ana.id, 'mis_novedades', { p_limit: 50 })).data)
  .some((n) => n.kind === 'usuario_restringido'), 'la novedad de la restricción llega a la app');
await rpc(admin.id, 'admin_unblock_account', { p_profile: ana.id, p_note: 'Fin de la prueba', p_resolution: 'desbloqueado' });

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
