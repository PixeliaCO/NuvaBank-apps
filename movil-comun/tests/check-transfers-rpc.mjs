// =============================================================
// Global Bank · movil-comun/tests/check-transfers-rpc.mjs  (V2.25.0 · 45)
// Prueba de punta a punta de las TRANSFERENCIAS POR TIPO de las apps, SIN
// celular: arma los argumentos EXACTOS de lib/api (moneyPayload.js:
// transferirArgs, transferirKey) y llama a transferir / bancos_destino /
// get_receipt / my_movements REALES (schema.sql + migraciones/) en PGlite como
// el rol "authenticated":
//  1. bancos_destino: solo nombres (sin logos ni colores), bancos y billeteras;
//  2. por llave Bre-B (celular, correo, documento) válidas e inválidas, con el
//     MISMO mensaje que shared/validation.js;
//  3. a otro banco (banco y billetera) válidas e inválidas;
//  4. a otra cuenta de Global Bank (flujo interno de siempre);
//  5. duplicado (mismo id) y mismo id con otros datos; canal apagado;
//     solo COP; límite por transferencia y límite diario (uno solo);
//  6. comprobante con get_receipt.transfer enmascarado (pantalla, PDF y texto,
//     es y en) y movimientos con la contraparte nueva.
// Uso: npm run test:transfers (en android/ o ios/). Requiere supabase/tests con PGlite.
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
const money = await import(here('../lib/api/moneyPayload.js').href);
const core = await import(here('../lib/accounts/core.js').href);
const labels = await import(here('../lib/accounts/labels.ts').href);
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
console.log('✔ esquema cargado (schema.sql + migraciones, con la 45)');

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
/** my_movements devuelve filas (como supabase.rpc). */
async function movements(uid, accountId) {
  await db.exec('begin');
  try {
    await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', true); set local role authenticated;`);
    const rows = (await db.query(`select * from public.my_movements(p_account => $1::uuid, p_limit => 50, p_offset => 0)`, [accountId])).rows;
    await db.exec('commit');
    return rows.map(money.parseMovement).filter(Boolean);
  } catch (e) {
    await db.exec('rollback');
    return [];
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
// 47: a otro banco van siempre el documento y el tipo de cuenta (por defecto CC y ahorros; cada caso puede cambiarlos)
const BANK47 = { accountType: 'ahorros', holderDocType: 'CC', holderDoc: '1020304050' };
const send = (cli, op) => rpc(cli.id, 'transferir', money.transferirArgs({ fromId: cli.acc.id, requestId: reqId(), description: null,
  ...(op.type === 'otro_banco' ? BANK47 : {}), ...op }));

const ana = await register('ana@correo.co', person({ username: 'AnaTransfer26', firstName: 'Ana', lastName: 'Ríos Paz', docNumber: '1020307001', email: 'ana@correo.co' }));
const beto = await register('beto@correo.co', person({ username: 'BetoTransfer26', firstName: 'Beto', lastName: 'Luna Gil', docNumber: '1020307002', email: 'beto@correo.co' }));
const admin = await register('jefe@correo.co', person({ username: 'JefeTransfer26', firstName: 'Admin', lastName: 'Banco', docNumber: '1020307003', email: 'jefe@correo.co' }));
await db.query(`update profiles set role = 'admin' where id = $1`, [admin.id]);
await rpc(admin.id, 'admin_credit', { p_account: ana.acc.id, p_amount: 3000000, p_description: null, p_request_id: reqId() });
ok(ana.acc && beto.acc && ana.acc.currency === 'COP', 'clientes registrados como lo hace la app');

// ---------- 1. Bancos ----------
console.log('\nbancos_destino: solo nombres (sin logos ni colores)');
let r = await rpc(ana.id, 'bancos_destino');
const banks = money.parseBanks(r.data);
const raw = Array.isArray(r.data) ? r.data : [];
ok(banks.length >= 20 && banks.some((b) => b.code === 'NEQUI' && b.name === 'Nequi' && b.kind === 'billetera')
  && banks.some((b) => b.code === 'BANCOLOMBIA' && b.kind === 'banco') && !banks.some((b) => /global/i.test(b.name))
  && raw.every((b) => Object.keys(b).sort().join(',') === 'code,country,currencies,kind,name')
  && banks.some((b) => b.code === 'BOFA' && b.country === 'US' && b.currencies.join() === 'USD')
  && banks.some((b) => b.code === 'CITIBANK' && b.country === 'INTL' && b.currencies.join() === 'COP,USD'),
  `lista de ${banks.length} bancos y billeteras por nombre, con país y monedas (48)${r.error ? ' — ' + r.error : ''}`);
const codes = banks.map((b) => b.code);

// ---------- 2. Por llave Bre-B ----------
console.log('\npor llave Bre-B (simulada): válidas e inválidas');
const op1 = { type: 'llave', cents: C(120000), keyType: 'celular', key: '300 765 4321', holder: 'Laura Gómez Díaz', description: 'Arriendo' };
const args1 = money.transferirArgs({ fromId: ana.acc.id, requestId: 'id', ...op1 });
ok(JSON.stringify(args1) === JSON.stringify({ p_from: ana.acc.id, p_type: 'llave', p_amount: 120000, p_to_number: null, p_key_type: 'celular',
  p_key: '300 765 4321', p_bank: null, p_account_number: null, p_holder: 'Laura Gómez Díaz', p_description: 'Arriendo', p_request_id: 'id',
  p_account_type: null, p_holder_doc_type: null, p_holder_doc_number: null, p_save_favorite: false,
  p_dest_currency: null, p_routing_number: null, p_rate_id: null, p_expected_to: null }),
'transferirArgs: los argumentos exactos (solo los del tipo elegido)');
const balA0 = await balance(ana.acc.id);
const id1 = reqId();
r = await rpc(ana.id, 'transferir', money.transferirArgs({ fromId: ana.acc.id, requestId: id1, ...op1 }));
const res1 = money.parseOperationResult(r.data);
ok(res1 && core.isReceiptCode(res1.receiptCode) && res1.duplicate === false && r.data.transfer_type === 'llave' && (await balance(ana.acc.id)) === balA0 - 120000,
  `llave celular: sale de la cuenta (${res1?.receiptCode})${r.error ? ' — ' + r.error : ''}`);
const ext = (await db.query(`select balance from accounts where number = '0000000009'`)).rows[0];
ok(Number(ext.balance) === 120000, 'el dinero llega a la cuenta del sistema "Salidas externas Global Bank" (0000000009)');
r = await rpc(ana.id, 'transferir', money.transferirArgs({ fromId: ana.acc.id, requestId: id1, ...op1 }));
ok(money.parseOperationResult(r.data)?.duplicate === true && money.parseOperationResult(r.data)?.receiptCode === res1.receiptCode
  && (await balance(ana.acc.id)) === balA0 - 120000, 'reintento con el mismo id: el MISMO comprobante (duplicate), sin cobrar dos veces');
expectError(await rpc(ana.id, 'transferir', money.transferirArgs({ fromId: ana.acc.id, requestId: id1, ...op1, key: '300 765 4322' })),
  'errors.requestIdReused', 'mismo id con otra llave');
ok(money.transferirKey({ fromId: 'a', ...op1 }) !== money.transferirKey({ fromId: 'a', ...op1, key: '3007654322' })
  && money.transferirKey({ fromId: 'a', ...op1 }) !== money.transferirKey({ fromId: 'a', ...op1, holder: 'Otra Persona' })
  && money.transferirKey({ fromId: 'a', ...op1 }) === money.transferirKey({ fromId: 'a', ...op1, holder: ' Laura  Gómez Díaz ' }),
  'la huella (p_request_id) cambia con cualquier dato del destino, no con espacios de más');
r = await send(ana, { type: 'llave', cents: C(50000), keyType: 'correo', key: ' Laura@Correo.CO ' });
ok(!r.error && r.data?.transfer_type === 'llave', `llave correo sin titular (opcional)${r.error ? ' — ' + r.error : ''}`);
const resMail = money.parseOperationResult(r.data);
r = await send(ana, { type: 'llave', cents: C(30000), keyType: 'documento', key: '1.020.304-050' });
ok(!r.error, `llave documento (sin puntos ni guiones)${r.error ? ' — ' + r.error : ''}`);
const badKeys = [
  [{ keyType: 'twitter', key: 'x' }, () => shared.validateBrebKey('twitter', 'x'), 'errors.brebKeyTypeRequired4'],
  [{ keyType: 'alfanumerica', key: 'laura' }, () => shared.validateBrebKey('alfanumerica', 'laura'), 'errors.brebKeyAlnum'],
  [{ keyType: 'celular', key: '' }, () => shared.validateBrebKey('celular', ''), 'errors.brebKeyRequired'],
  [{ keyType: 'celular', key: '200 123 4567' }, () => shared.validateBrebKey('celular', '200 123 4567'), 'errors.brebKeyPhone'],
  [{ keyType: 'correo', key: 'laura@correo' }, () => shared.validateBrebKey('correo', 'laura@correo'), 'errors.brebKeyEmail'],
  [{ keyType: 'documento', key: '12' }, () => shared.validateBrebKey('documento', '12'), 'errors.brebKeyDocument'],
  [{ keyType: 'celular', key: '3001234567', holder: 'Al' }, () => shared.validateDestHolder('Al', false), 'errors.destHolderLetters'],
];
for (const [change, sh, key] of badKeys) {
  const res = await send(ana, { type: 'llave', cents: C(10000), ...change });
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sh() && found?.key === key && !/missing/.test(tEn(found.key, found.params)),
    `${JSON.stringify(change)} → "${res.error}" (shared igual: ${res.error === sh()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}
expectError(await send(ana, { type: 'cheque', cents: C(10000) }), 'errors.transferTypeRequired', 'tipo de transferencia que no existe');
// 46 (B1): por llave y a otro banco el p_request_id es obligatorio
const noId = { ...money.transferirArgs({ fromId: ana.acc.id, requestId: 'x', type: 'llave', cents: C(10000), keyType: 'celular', key: '3001234567' }) };
delete noId.p_request_id;
const balNoId = await balance(ana.acc.id);
const missing = expectError(await rpc(ana.id, 'transferir', noId), 'errors.requestIdMissing', 'por llave sin p_request_id (app vieja)');
ok(missing && tEn('errors.requestIdMissing').length > 10 && (await balance(ana.acc.id)) === balNoId, 'sin identificador no se mueve dinero (mensaje en es y en)');
const noIdBank = { ...money.transferirArgs({ fromId: ana.acc.id, requestId: 'x', type: 'otro_banco', cents: C(10000), bank: 'NEQUI', accountNumber: '3105550101', holder: 'Pedro Pérez' }) };
delete noIdBank.p_request_id;
expectError(await rpc(ana.id, 'transferir', noIdBank), 'errors.requestIdMissing', 'a otro banco sin p_request_id');
ok(shared.validateTransferType('cheque') === 'Elige el tipo de transferencia: por llave, a otro banco o a otra cuenta de Global Bank.'
  && shared.validateTransferType('llave') === '', 'shared valida el tipo con el mismo mensaje');

// ---------- 3. A otro banco ----------
console.log('\na otro banco (simulada): banco y billetera, válidas e inválidas');
r = await send(ana, { type: 'otro_banco', cents: C(80000), bank: 'BANCOLOMBIA', accountNumber: '123-456.789 01', holder: 'Laura Gómez Díaz' });
const resBank = money.parseOperationResult(r.data);
ok(resBank && r.data.transfer_type === 'otro_banco', `a Bancolombia (cuenta con guiones y puntos)${r.error ? ' — ' + r.error : ''}`);
r = await send(ana, { type: 'otro_banco', cents: C(40000), bank: 'NEQUI', accountNumber: '+57 310 555 0101', holder: 'Pedro Pérez Ruiz' });
const resNequi = money.parseOperationResult(r.data);
ok(resNequi && shared.validateDestAccount('+57 310 555 0101', 'Nequi') === '', `a Nequi: la cuenta es el celular (acepta +57)${r.error ? ' — ' + r.error : ''}`);
const badBank = [
  [{ bank: 'Banco Inventado' }, () => shared.validateDestBank('Banco Inventado', codes), 'errors.destBankRequired'],
  [{ bank: 'Global Bank' }, () => shared.validateDestBank('Global Bank', codes), 'errors.destBankIsGlobal'],
  [{ accountNumber: '' }, () => shared.validateDestAccount('', ''), 'errors.destAccountRequired'],
  [{ accountNumber: '12345' }, () => shared.validateDestAccount('12345', ''), 'errors.destAccountFormat'],
  [{ bank: 'NEQUI', accountNumber: '12345678' }, () => shared.validateDestAccount('12345678', 'Nequi'), 'errors.destWalletPhone'],
  [{ holder: '' }, () => shared.validateDestHolder('', true), 'errors.destHolderRequired'],
  [{ holder: 'A'.repeat(81) }, () => shared.validateDestHolder('A'.repeat(81), true), 'errors.destHolderMax'],
];
for (const [change, sh, key] of badBank) {
  const res = await send(ana, { type: 'otro_banco', cents: C(10000), bank: 'BANCOLOMBIA', accountNumber: '12345678901', holder: 'Laura Gómez Díaz', ...change });
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sh() && found?.key === key && !/missing/.test(tEn(found.key, found.params)),
    `${JSON.stringify(change).slice(0, 60)} → "${res.error}" (shared igual: ${res.error === sh()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}
ok(tEn('errors.destWalletPhone', { wallet: 'Nequi' }) === 'In Nequi the account number is the mobile phone: 10 digits starting with 3.', 'el mensaje de la billetera trae su nombre (en)');

// ---------- 4. A otra cuenta de Global Bank ----------
console.log('\na otra cuenta de Global Bank (flujo interno de siempre)');
await rpc(ana.id, 'add_beneficiary', { p_number: beto.acc.number, p_alias: 'Beto' });
const balB0 = await balance(beto.acc.id);
r = await send(ana, { type: 'interna', cents: C(25000), toNumber: beto.acc.number, holder: 'ignorado', key: 'ignorada' });
const resInt = money.parseOperationResult(r.data);
ok(resInt && r.data.transfer_type === 'interna' && (await balance(beto.acc.id)) === balB0 + 25000
  && money.transferirArgs({ fromId: 'a', type: 'interna', cents: 100, toNumber: '40 1234 5678', holder: 'x', requestId: 'i' }).p_holder === null,
`interna: Beto recibe en Global Bank (los datos de otros tipos no se envían)${r.error ? ' — ' + r.error : ''}`);

// ---------- 5. Reglas: canal, COP, límites ----------
console.log('\ncanal apagado, solo COP, límite por transferencia y límite diario (uno solo)');
await rpc(admin.id, 'admin_set_channel', { p_code: 'breb', p_enabled: false, p_reason: 'Prueba de canal apagado.' });
expectError(await send(ana, { type: 'llave', cents: C(10000), keyType: 'celular', key: '3001234567' }), 'errors.brebDisabled', 'Bre-B apagado por el admin');
r = await rpc(ana.id, 'transferir', money.transferirArgs({ fromId: ana.acc.id, requestId: id1, ...op1 }));
ok(money.parseOperationResult(r.data)?.duplicate === true, 'con el canal apagado, el reintento de una ya hecha devuelve su comprobante');
await rpc(admin.id, 'admin_set_channel', { p_code: 'breb', p_enabled: true, p_reason: 'Fin de la prueba de canal.' });
await rpc(admin.id, 'admin_set_channel', { p_code: 'otros_bancos', p_enabled: false, p_reason: 'Prueba de canal apagado.' });
expectError(await send(ana, { type: 'otro_banco', cents: C(10000), bank: 'NEQUI', accountNumber: '3105550101', holder: 'Pedro Pérez' }),
  'errors.otherBanksDisabled', 'otros bancos apagado por el admin');
await rpc(admin.id, 'admin_set_channel', { p_code: 'otros_bancos', p_enabled: true, p_reason: 'Fin de la prueba de canal.' });
const joe = await register('joe@mail.us', person({
  username: 'JoeTransfer26', firstName: 'Joe', lastName: 'Miller', citizenship: 'US', country: 'US', docType: 'PASAPORTE',
  docNumber: 'j12345670', phone: '(202) 555-0198', email: 'joe@mail.us', address: '300 Pine Street', city: 'Austin', region: 'Texas',
  postalCode: '73301', annualIncome: 'USD_50K_100K',
}));
await rpc(admin.id, 'admin_credit', { p_account: joe.acc.id, p_amount: 500, p_description: null, p_request_id: reqId() });
// 48: desde una cuenta en USD → banco de EE. UU. (sin cambio) y Bre-B (con cambio a COP a la tasa del día)
const usOp = { type: 'otro_banco', cents: C(50), bank: 'BOFA', accountNumber: '123456789', holder: 'Mary Smith Jones',
  accountType: 'corriente', routing: '021-000-021', holderDocType: '', holderDoc: '' };
r = await send(joe, usOp);
const resUs = money.parseOperationResult(r.data);
const recUs = resUs ? money.parseReceipt((await rpc(joe.id, 'get_receipt', { p_code: resUs.receiptCode })).data) : null;
const layUs = recUs ? layoutMod.receiptLayout(recUs, tEs, 'es', { mode: 'screen', ownAccounts: [joe.acc] }) : null;
ok(!r.error && r.data?.dest_currency === 'USD' && recUs?.transfer?.routing === '••••0021' && recUs.transfer.destCurrency === 'USD'
  && layUs.rows.find((y) => y.id === 'transferRouting')?.value === '••••0021',
  `cuenta en USD → Bank of America en USD con routing (enmascarado en el comprobante)${r.error ? ' — ' + r.error : ''}`);
for (const [change, sh, key] of [
  [{ routing: '12345' }, () => shared.validateRoutingNumber('12345'), 'errors.routingInvalid'],
  [{ accountNumber: '123' }, () => shared.validateUsAccount('123'), 'errors.usAccountFormat'],
  [{ destCurrency: 'COP' }, () => shared.validateDestCurrency('COP', 'Bank of America', 'US'), 'errors.bankOnlyCurrency'],
]) {
  const res = await send(joe, { ...usOp, ...change });
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sh() && found?.key === key && !/missing/.test(tEn(found.key, found.params)),
    `EE. UU. ${JSON.stringify(change)} → "${res.error}" (shared igual: ${res.error === sh()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}
ok(shared.bankCurrencies('INTL').join() === 'COP,USD' && shared.normRoutingNumber('011000015') === '011000015' && shared.normRoutingNumber('210005663') === '210005663'
  && shared.normRoutingNumber('12345') === '' && shared.validateRoutingNumber('') === '',
  'shared: monedas del banco internacional; routing opcional de 9 dígitos (66)');
{
  const noRouting = await send(joe, { ...usOp, routing: '' });
  ok(!noRouting.error && noRouting.data?.dest_currency === 'USD', '66: a un banco de EE. UU. sin routing también se transfiere' + (noRouting.error ? ' — ' + noRouting.error : ''));
}
const brebOp = { type: 'llave', cents: C(20), keyType: 'celular', key: '3001234567', destCurrency: 'COP' };
expectError(await send(joe, brebOp), 'errors.fxRateChanged', 'con cambio y sin la tasa mostrada no se mueve dinero');
const qJ = money.parseFxQuote((await rpc(joe.id, 'simular_conversion', { p_from: joe.acc.id, p_to_currency: 'COP', p_amount: 20, p_amount_is_target: false })).data);
expectError(await send(joe, { ...brebOp, quote: { ...qJ, amountToCents: qJ.amountToCents + 100 } }), 'errors.fxAmountChanged', 'con otro monto a recibir no se mueve dinero');
r = await send(joe, { ...brebOp, quote: qJ });
const resFx = money.parseOperationResult(r.data);
const recFx = resFx ? money.parseReceipt((await rpc(joe.id, 'get_receipt', { p_code: resFx.receiptCode })).data) : null;
ok(!r.error && qJ.toCurrency === 'COP' && r.data?.dest_currency === 'COP' && Math.round(Number(r.data.amount_to) * 100) === qJ.amountToCents
  && recFx?.fx?.toCurrency === 'COP' && recFx.fx.amountToCents === qJ.amountToCents
  && !!layoutMod.receiptLayout(recFx, tEs, 'es', { mode: 'screen', ownAccounts: [joe.acc] }).rows.find((y) => y.id === 'fxReceived'),
  `cuenta en USD → Bre-B: USD 20 se convierten a ${qJ ? core.formatMoney(qJ.amountToCents, 'COP') : '?'} con la tasa del día; el comprobante trae el cambio${r.error ? ' — ' + r.error : ''}`);
ok(money.transferirKey({ fromId: 'a', ...usOp }) !== money.transferirKey({ fromId: 'a', ...usOp, routing: '011000015' })
  && money.transferirKey({ fromId: 'a', ...brebOp, quote: qJ }) === money.transferirKey({ fromId: 'a', ...brebOp, quote: { ...qJ, rateId: 'otra' } }),
  'la huella cambia con el routing o la moneda, no con la tasa (el reintento en duda devuelve el mismo comprobante)');
// Límites bajos para probar (la Configuración del admin)
await db.query(`update settings set max_transfer = 200000, daily_transfer_limit = 600000`);
const lim = expectError(await send(ana, { type: 'llave', cents: C(250000), keyType: 'celular', key: '3001234567' }), 'errors.limitTransfer', 'más que el máximo por transferencia');
ok(lim?.params?.amount !== undefined || Object.values(lim?.params ?? {}).some((v) => /200\.000/.test(v)), 'el aviso trae el máximo');
// Hoy ya salió a terceros: 120k + 50k + 30k + 80k + 40k (externas) + 25k (Beto) = 345k; quedan 255k
r = await send(ana, { type: 'otro_banco', cents: C(200000), bank: 'DAVIVIENDA', accountNumber: '0099887766', holder: 'Laura Gómez Díaz' });
ok(!r.error, `todavía cabe en el límite diario (545k de 600k)${r.error ? ' — ' + r.error : ''}`);
const balBefore = await balance(ana.acc.id);
const day = expectError(await send(ana, { type: 'llave', cents: C(100000), keyType: 'correo', key: 'laura@correo.co' }), 'errors.dailyTransfer',
  'supera el límite diario (las externas y las internas cuentan juntas)');
ok(Object.values(day?.params ?? {}).some((v) => /55\.000/.test(v)) && (await balance(ana.acc.id)) === balBefore, 'el aviso dice cuánto queda hoy (COP 55.000) y no se movió dinero');
expectError(await send(ana, { type: 'interna', cents: C(100000), toNumber: beto.acc.number }), 'errors.dailyTransfer', 'la interna también ve lo enviado por llave y a otros bancos');
await db.query(`update settings set max_transfer = 5000000, daily_transfer_limit = 10000000`);

// ---------- 6. Comprobante y movimientos ----------
console.log('\ncomprobante (get_receipt.transfer, enmascarado) y movimientos');
let rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: res1.receiptCode })).data);
ok(rec?.transfer?.type === 'llave' && rec.transfer.keyType === 'celular' && rec.transfer.key === '••••4321' && rec.transfer.holder === 'Laura G. D.'
  && rec.transfer.bankName === null && rec.toName === 'Salidas externas Global Bank' && rec.toNumber === null,
  `llave: tipo, llave ${rec?.transfer?.key} y titular ${rec?.transfer?.holder} enmascarados por el servidor`);
for (const [tt, lg] of [[tEs, 'es'], [tEn, 'en']]) {
  for (const mode of ['screen', 'pdf', 'share']) {
    const lay = layoutMod.receiptLayout(rec, tt, lg, { mode, ownAccounts: [ana.acc] });
    const row = (id) => lay.rows.find((y) => y.id === id);
    const all = lay.rows.map((y) => `${y.label} ${y.value} ${y.sub ?? ''}`).join(' | ');
    ok(row('party')?.value === 'Laura G. D.' && row('transferType')?.value === tt('transfers.typeKey')
      && row('transferKey')?.value === '••••4321' && row('transferKey')?.label === tt('transfers.keyRow', { type: tt('transfers.keyPhone') })
      && !all.includes('3007654321') && !all.includes('Gómez') && !/missing/.test(all),
      `llave (${lg}, ${mode}): para Laura G. D., tipo y llave ••••4321, nada completo`);
  }
}
rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: resMail.receiptCode })).data);
const layMail = layoutMod.receiptLayout(rec, tEn, 'en', { mode: 'screen', ownAccounts: [ana.acc] });
ok(rec?.transfer?.key === 'la•••@correo.co' && layMail.rows.find((y) => y.id === 'party')?.value === 'Bre-B key',
  'llave correo enmascarada (la•••@correo.co); sin titular, "Para" dice la llave Bre-B (en)');
rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: resBank.receiptCode })).data);
const layBank = layoutMod.receiptLayout(rec, tEs, 'es', { mode: 'pdf', ownAccounts: [ana.acc] });
ok(rec?.transfer?.type === 'otro_banco' && rec.transfer.bankName === 'Bancolombia' && rec.transfer.accountNumber === '••••8901'
  && layBank.rows.find((y) => y.id === 'transferBank')?.value === 'Bancolombia' && layBank.rows.find((y) => y.id === 'transferAccount')?.value === '••••8901'
  && layBank.rows.find((y) => y.id === 'transferType')?.value === 'A otro banco',
  'otro banco: banco por nombre, cuenta ••••8901 y el tipo en el comprobante');
expectError(await rpc(beto.id, 'get_receipt', { p_code: resBank.receiptCode }), 'errors.receiptNotFound', 'otro cliente no ve el comprobante');
rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: resInt.receiptCode })).data);
ok(rec?.transfer?.type === 'interna' && rec.transfer.bankName === 'Global Bank'
  && !layoutMod.receiptLayout(rec, tEn, 'en', { mode: 'screen', ownAccounts: [ana.acc] }).rows.some((y) => y.id === 'transferType')
  && layoutMod.transferTypeLabel('interna', tEn) === 'To another NuvaBank account',
  'interna: transfer.type "interna" y el comprobante de siempre (sin filas nuevas)');
ok(labels.partyName('Salidas externas Global Bank', null, tEn) === 'NuvaBank external transfers'
  && labels.partyName('Salidas externas Global Bank USD', null, tEs) === 'Salidas externas NuvaBank', 'cuentas del sistema 0000000009 / 0000000019 traducidas');
const movs = await movements(ana.id, ana.acc.id);
const mNequi = movs.find((m) => m.receiptCode === resNequi.receiptCode);
const mKey = movs.find((m) => m.receiptCode === res1.receiptCode);
ok(mNequi?.counterpartyName === 'Nequi · Pedro P. R.' && mNequi.counterpartyNumber === '••••0101' && mNequi.direction === 'out'
  && mKey?.counterpartyName === 'Llave Bre-B · Laura G. D.' && mKey.counterpartyNumber === '••••4321'
  && labels.counterpartyText(mKey.counterpartyName, mKey.counterpartyNumber, mKey.kind, tEn) === 'Bre-B key · Laura G. D.'
  && labels.counterpartyText(mNequi.counterpartyName, mNequi.counterpartyNumber, mNequi.kind, tEn) === 'Nequi · Pedro P. R.',
  `movimientos: "${mNequi?.counterpartyName}" ${mNequi?.counterpartyNumber} · "${mKey?.counterpartyName}" (en: Bre-B key)`);

// ---------- 47: Bre-B con una sola casilla, envíos a bancos con documento y favoritos ----------
console.log('\n47 · Bre-B (llave detectada), bancos con documento y tipo de cuenta, favoritos');
ok(shared.detectBrebKeyType('@Laura.G') === 'alfanumerica' && shared.detectBrebKeyType(' laura@correo.co ') === 'correo'
  && shared.detectBrebKeyType('+57 300 123 4567') === 'celular' && shared.detectBrebKeyType('1.020.304.050') === 'documento'
  && shared.detectBrebKeyType('  ') === '',
  'detectBrebKeyType: @usuario → alfanumérica, correo, celular de Colombia, documento; vacío → ""');
r = await send(ana, { type: 'llave', cents: C(15000), keyType: shared.detectBrebKeyType('@Laura.G'), key: '@Laura.G', saveFavorite: true });
const resAlfa = money.parseOperationResult(r.data);
ok(!r.error && r.data?.favorite_saved === true, `llave alfanumérica detectada y guardada en favoritos${r.error ? ' — ' + r.error : ''}`);
rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: resAlfa.receiptCode })).data);
ok(rec?.transfer?.key === '@la•••' && layoutMod.keyTypeLabel('alfanumerica', tEs) === 'Alfanumérica'
  && layoutMod.receiptLayout(rec, tEs, 'es', { mode: 'screen', ownAccounts: [ana.acc] }).rows.find((y) => y.id === 'transferKey')?.label === 'Llave (Alfanumérica)',
  'comprobante: llave alfanumérica enmascarada (@la•••) y su tipo');
const bankBase = { type: 'otro_banco', cents: C(10000), bank: 'BANCOLOMBIA', accountNumber: '12345678901', holder: 'Laura Gómez Díaz' };
const bad47 = [
  [{ accountType: '' }, () => shared.validateDestAccountType('', false), 'errors.destAccountTypeRequired'],
  [{ holderDocType: '' }, () => shared.validateDestDoc('', '1'), 'errors.destDocTypeRequired'],
  [{ holderDoc: '' }, () => shared.validateDestDoc('CC', ''), 'errors.destDocRequired'],
  [{ holderDoc: '1234' }, () => shared.validateDestDoc('CC', '1234'), 'errors.destDocCC'],
  [{ holderDocType: 'TI', holderDoc: '123' }, () => shared.validateDestDoc('TI', '123'), 'errors.destDocTI'],
  [{ holderDocType: 'CE', holderDoc: 'A1' }, () => shared.validateDestDoc('CE', 'A1'), 'errors.destDocCE'],
  [{ holderDocType: 'PASAPORTE', holderDoc: 'A1' }, () => shared.validateDestDoc('PASAPORTE', 'A1'), 'errors.destDocPassport'],
  [{ holderDocType: 'NIT', holderDoc: '900123456-7' }, () => shared.validateDestDoc('NIT', '900123456-7'), 'errors.destDocNit'],
];
for (const [change, sh, key] of bad47) {
  const res = await send(ana, { ...bankBase, ...change });
  const found = res.error ? resolveMessage(table, res.error) : null;
  ok(!!res.error && res.error === sh() && found?.key === key && !/missing/.test(tEn(found.key, found.params)),
    `${JSON.stringify(change)} → "${res.error}" (shared igual: ${res.error === sh()}; ${found?.key ?? 'SIN TRADUCCIÓN'})`);
}
ok(shared.validateDestAccountType('', true) === '' && shared.validateDestDoc('NIT', '900.123.456') === '' && shared.validateDestDoc('ce', 'ab-123') === '',
  'shared: en billeteras no se pide el tipo de cuenta; NIT sin DV y CE con guion válidos');
r = await send(ana, { ...bankBase, accountType: 'corriente', holderDocType: 'NIT', holderDoc: '900.123.456', saveFavorite: true });
const resNit = money.parseOperationResult(r.data);
rec = money.parseReceipt((await rpc(ana.id, 'get_receipt', { p_code: resNit.receiptCode })).data);
const layNit = layoutMod.receiptLayout(rec, tEs, 'es', { mode: 'screen', ownAccounts: [ana.acc] });
ok(!r.error && rec?.transfer?.accountType === 'corriente' && rec.transfer.holderDocType === 'NIT' && rec.transfer.holderDoc === '••••3456'
  && layNit.rows.find((y) => y.id === 'transferAccountType')?.value === 'Corriente' && layNit.rows.find((y) => y.id === 'transferHolderDoc')?.value === 'NIT ••••3456',
  `a otro banco con NIT y cuenta corriente: el comprobante los muestra (documento enmascarado)${r.error ? ' — ' + r.error : ''}`);
r = await rpc(ana.id, 'mis_favoritos_transferencia', {});
const favs = money.parseFavorites(r.data);
const favBank = favs.find((f) => f.type === 'otro_banco');
ok(favs.length === 2 && favs.some((f) => f.type === 'llave' && f.keyType === 'alfanumerica' && f.key === '@laura.g')
  && favBank?.bankName === 'Bancolombia' && favBank.accountType === 'corriente' && favBank.holderDocType === 'NIT' && favBank.holderDoc === '900123456'
  && favBank.accountNumber === '12345678901' && money.parseFavorites([{ id: 'x', type: 'raro' }, null]).length === 0,
  'mis favoritos: la llave y la cuenta (con banco, tipo de cuenta y documento) para llenar el formulario; filas raras se descartan');
r = await rpc(ana.id, 'eliminar_favorito_transferencia', { p_id: favBank.id });
expectError(await rpc(beto.id, 'eliminar_favorito_transferencia', { p_id: favs[0].id }), 'errors.favoriteNotFound', 'otro cliente no borra mis favoritos');
ok(!r.error && money.parseFavorites((await rpc(ana.id, 'mis_favoritos_transferencia', {})).data).length === 1, 'borrar un favorito propio');

const sum = (await db.query(`select coalesce(sum(amount), 0)::numeric as s from ledger_entries`)).rows[0].s;
ok(Number(sum) === 0, 'libro mayor: todas las transacciones suman cero (partida doble)');

// ---------- 23 nov 2026 · rechazo del servidor que la app no conoce ----------
console.log('\nRechazo de la base de datos que la app no tiene traducido (caso real: app vieja a JPMorgan Chase)');
{
  const { serverRejection } = await import(here('../lib/errors/rejection.js').href);
  // Lo que mandaba la app vieja: otro banco de EE. UU. sin routing ni cotización
  const anaBefore = await balance(ana.acc.id);
  const old = await rpc(ana.id, 'transferir', money.transferirArgs({ fromId: ana.acc.id, requestId: reqId(), type: 'otro_banco', cents: C(300000),
    bank: 'CHASE', accountNumber: '123453865', holder: 'MUa', description: 'Gracias', ...BANK47 }));
  ok(!!old.error && await balance(ana.acc.id) === anaBefore, `el servidor la rechaza sin mover dinero: "${old.error}"`);
  const rj = serverRejection('P0001', 'Una regla nueva   del banco\nque esta app no conoce.');
  ok(rj?.key === 'errors.serverRejectedDetail' && rj.params.detail === 'Una regla nueva del banco que esta app no conoce.',
    'un mensaje desconocido con código P0001 = rechazo DEFINITIVO, con el motivo del banco (una línea)');
  ok(serverRejection('23514', 'new row violates check constraint')?.key === 'errors.serverRejected'
    && !('detail' in (serverRejection('23514', 'x')?.params ?? {})),
    'otros códigos de PostgreSQL: definitivo, sin mostrar el texto técnico');
  ok(serverRejection(undefined, 'Bad Gateway') === null && serverRejection('PGRST202', 'Could not find the function') === null
    && serverRejection('', '') === null,
    'un 502, un corte de red o un error de PostgREST siguen "en duda" (no son rechazos de la base)');
  const tDetail = tEs('errors.serverRejectedDetail', { detail: 'X' });
  ok(/no se movió dinero: X$/.test(tDetail) && /no money was moved/.test(tEn('errors.serverRejected'))
    && !/missing/.test(tEs('errors.serverRejected') + tEn('errors.serverRejectedDetail', { detail: 'X' })),
    'mensajes en español e inglés: "el banco rechazó la operación y no se movió dinero"');
}

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
