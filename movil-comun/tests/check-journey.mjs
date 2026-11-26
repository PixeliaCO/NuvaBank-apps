// =============================================================
// Global Bank · movil-comun/tests/check-journey.mjs
// RECORRIDO COMPLETO de un cliente real, de punta a punta, con las 3
// personalidades del registro (Personal, Negocio, Personal y negocio) y un
// menor de edad. Usa lo MISMO que la app (formulario de registro, armado de
// argumentos y lectura de respuestas de lib/api/*Payload.js) contra
// supabase/schema.sql real (PGlite, con el rol authenticated y la sesión de
// cada persona; el admin hace lo del panel). Cada paso que falla se anota con
// el mensaje del servidor y el recorrido sigue.
// Uso (desde android/ o ios/):  node ../movil-comun/tests/check-journey.mjs
// =============================================================

import * as h from '../../web/tests/harness.mjs';

const here = (p) => new URL(p, import.meta.url);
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
const core = await import(here('../lib/accounts/core.js').href);
const money = await import(here('../lib/api/moneyPayload.js').href);
const loans = await import(here('../lib/api/loanPayload.js').href);
const claims = await import(here('../lib/api/claimPayload.js').href);
const country = await import(here('../lib/api/countryPayload.js').href);
const prof = await import(here('../lib/api/profilePayload.js').href);
const login = await import(here('../lib/api/loginLookup.js').href);

let pass = 0;
const failures = [];
const ok = (c, m, detail = '') => {
  if (c) { pass++; console.log('  ✔', m); } else { failures.push(m + (detail ? ' — ' + detail : '')); console.log('  ✘', m + (detail ? ' — ' + detail : '')); }
};
const reqId = () => crypto.randomUUID();
const C = (n) => Math.round(n * 100);
const fmt = (c, cur) => core.formatMoney(c, cur, 'es');
const bal = async (id) => Number((await h.db.query(`select balance from accounts where id = $1`, [id])).rows[0].balance);
/** RPC como la persona uid (o el admin con uid = h.admin.id). → { data, error } */
async function as(uid, fn, args = {}) {
  h.setSession(uid);
  const r = await h.runRpc(fn, args);
  h.setSession(h.admin.id);
  return { data: r.data, error: r.error ? r.error.message : null };
}
const asAdmin = (fn, args) => as(h.admin.id, fn, args);
const err = (r) => (r.error ? ' (' + r.error + ')' : '');
async function anon(sql, params) {
  await h.db.exec('begin');
  try {
    await h.db.exec(`select set_config('request.jwt.claim.sub', '', true); set local role anon;`);
    const r = (await h.db.query(sql, params)).rows[0];
    await h.db.exec('commit');
    return r;
  } catch (e) { await h.db.exec('rollback'); return { error: e.message }; }
}

// ---------- Registro como en la app (cada paso validado y luego el servidor) ----------
const TODAY = shared.todayBogota();
const yearsAgo = (n) => `${Number(TODAY.slice(0, 4)) - n}${TODAY.slice(4)}`.replace(/-02-29$/, '-02-28');
const nit = (body) => body + '-' + shared.nitCheckDigit(body);
const base = (x) => ({ ...form.EMPTY_FORM, password: 'ClaveSegura2026', confirm: 'ClaveSegura2026', terms: true, ...x });
async function registerLikeApp(label, email, f) {
  const steps = form.stepsFor(f);
  const bad = steps.map((s) => [s, form.validateStep(s, f)]).filter(([, e]) => Object.keys(e).length);
  ok(!bad.length, `${label}: los ${steps.length} pasos del registro pasan la validación de la app`, bad.length ? JSON.stringify(bad) : '');
  let id = null, error = '';
  try {
    id = (await h.db.query(`insert into auth.users(email, raw_user_meta_data) values ($1, $2) returning id`,
      [email, JSON.stringify(uniqPhone38(buildSignUpData(form.toSignUpInput(f))))])).rows[0].id;
  } catch (e) { error = e.message; }
  ok(!!id, `${label}: el servidor acepta el registro`, error);
  const accs = id ? (await h.db.query(`select id, number, category, currency, type, is_primary from accounts where owner_id = $1 order by is_primary desc, created_at`, [id])).rows : [];
  return { id, accs, acc: accs[0], user: f.username };
}

console.log('1. Registro con las 3 personalidades y un menor');
const laura = await registerLikeApp('Personal (Colombia)', 'laura@correo.co', base({
  profileType: 'personal', username: 'LauraGomez2026', firstName: 'Laura', lastName: 'Gómez Díaz', birthDate: yearsAgo(30),
  citizenship: 'CO', country: 'CO', docType: 'CC', docNumber: '1020304050', phone: '300 123 4567', email: 'laura@correo.co',
  address: 'Calle 10 # 20-30', city: 'Bogotá', region: 'Bogotá D.C.', postalCode: '110111',
  occupation: 'TECNOLOGIA', employmentStatus: 'EMPLEADO', annualIncome: 'COP_20M_50M', sourceOfFunds: 'SALARIO',
}));
const carlos = await registerLikeApp('Personal y negocio (Colombia)', 'carlos@empresa.co', base({
  profileType: 'both', username: 'CarlosRuiz77', firstName: 'Carlos', lastName: 'Ruiz', birthDate: yearsAgo(45), citizenship: 'CO',
  country: 'CO', docType: 'CC', docNumber: '79123456', phone: '3105551234', email: 'carlos@empresa.co', address: 'Carrera 43A # 1-50',
  city: 'Medellín', region: 'Antioquia', postalCode: '050021', occupation: 'COMERCIO', employmentStatus: 'EMPRESARIO',
  annualIncome: 'COP_100M_200M', sourceOfFunds: 'NEGOCIO', legalName: 'Papelería El Lápiz S.A.S.', dba: 'El Lápiz', taxId: nit('900123456'),
  entityType: 'SAS', formationDate: '2015-03-20', formationRegion: 'Antioquia', industry: 'COMERCIO',
  description: 'Venta de papelería al por mayor y al detal', annualRevenue: 'COP_100M_500M', businessPhone: '(300) 555-1234',
  businessEmail: 'Contacto@ElLapiz.co', businessAddress: 'Calle 50 # 40-20 local 3', businessCity: 'Medellín', businessRegion: 'Antioquia',
  businessPostalCode: '050010', website: 'https://www.ellapiz.co', role: 'DUENO', position: 'Gerente general', ownership: '60', businessAuthorized: true,
}));
const mike = await registerLikeApp('Negocio (EE. UU.)', 'mike@company.us', base({
  profileType: 'business', username: 'MikeLee2026', firstName: 'Mike', lastName: 'Lee', birthDate: yearsAgo(38), citizenship: 'US',
  country: 'US', docType: 'OTRO', docNumber: 'DL-55443', phone: '202.555.0177', email: 'mike@company.us', address: '200 Biscayne Blvd Suite 5',
  city: 'Miami', region: 'Florida', postalCode: '33131', occupation: 'TECNOLOGIA', employmentStatus: 'INDEPENDIENTE',
  annualIncome: 'USD_50K_100K', sourceOfFunds: 'NEGOCIO', legalName: 'Lee Software LLC', taxId: '12-3456789', entityType: 'LLC',
  formationDate: '2018-07-01', formationRegion: 'Delaware', industry: 'TECNOLOGIA', description: 'Software development services',
  annualRevenue: 'USD_100K_500K', businessPhone: '(305) 555-0100', businessEmail: 'contact@leesoftware.us',
  businessAddress: '200 Biscayne Blvd Suite 5', businessCity: 'Miami', businessRegion: 'Florida', businessPostalCode: '33131-0001',
  role: 'REPRESENTANTE_AUTORIZADO', position: 'Operations manager', ownership: '0', businessAuthorized: true,
}));
const sofia = await registerLikeApp('Menor de edad (Colombia)', 'sofia@correo.co', base({
  profileType: 'personal', username: 'SofiaRuiz2026', firstName: 'Sofía', lastName: 'Ruiz Gómez', birthDate: yearsAgo(15), citizenship: 'CO',
  country: 'CO', docType: 'TI', docNumber: '1035000123', phone: '311 222 3344', email: 'sofia@correo.co', address: 'Calle 10 # 20-30',
  city: 'Bogotá', region: 'Bogotá D.C.', postalCode: '110111', occupation: 'EN_FORMACION', employmentStatus: 'EN_FORMACION',
  annualIncome: 'SIN_INGRESOS', sourceOfFunds: 'APOYO_FAMILIAR', gName: 'Laura Gómez Díaz', gRelationship: 'MADRE', gDocType: 'CC',
  gDocNumber: '1020304050', gPhone: '300 123 4567', gEmail: 'laura@correo.co', gBirthDate: yearsAgo(30), gAuthorized: true,
}));
ok(laura.accs.length === 1 && laura.acc?.currency === 'COP' && laura.acc.category === 'personal', 'Personal: una cuenta personal en COP');
ok(carlos.accs.length === 2 && carlos.accs.map((a) => a.category).join() === 'personal,empresa' && carlos.accs.every((a) => a.currency === 'COP'),
  'Personal y negocio: cuenta personal (principal) y de empresa, en COP');
ok(mike.accs.length === 1 && mike.acc?.category === 'empresa' && mike.acc.currency === 'USD', 'Negocio en EE. UU.: una cuenta de empresa en USD');
ok(sofia.accs.length === 1 && (await h.db.query(`select is_minor from profiles where id = $1`, [sofia.id])).rows[0]?.is_minor === true, 'Menor: queda marcada como menor de edad');

console.log('\n2. Inicio de sesión con usuario');
// Supabase Auth guarda la contraseña cifrada (bcrypt) al registrarse: aquí se hace igual
await h.db.query(`update auth.users set encrypted_password = extensions.crypt('ClaveSegura2026', extensions.gen_salt('bf', 10)) where id = any($1)`,
  [[laura.id, carlos.id, mike.id, sofia.id]]);
for (const p of [laura, carlos, mike, sofia]) {
  const r = await anon(`select public.login_lookup($1, $2) r`, [p.user, 'ClaveSegura2026']);
  ok(login.parseLoginLookup(r.r).status === 'ok', `${p.user}: entra con su usuario y contraseña`, r.error || '');
}
ok(login.parseLoginLookup((await anon(`select public.login_lookup($1, $2) r`, ['LauraGomez2026', 'otraClave1'])).r).status === 'invalid', 'contraseña equivocada → no entra');

console.log('\n3. Dinero inicial (el banco abona desde el panel)');
for (const [p, acc, amount] of [[laura, laura.acc, 2000000], [carlos, carlos.accs[0], 5000000], [carlos, carlos.accs[1], 3000000], [mike, mike.acc, 5000], [sofia, sofia.acc, 300000]]) {
  const r = await asAdmin('admin_credit', { p_account: acc.id, p_amount: amount, p_description: null, p_request_id: reqId() });
  ok(!r.error, `abono a ${p.user} (${acc.currency} ${amount})`, r.error || '');
}

console.log('\n4. Abrir cuentas');
let r = await as(laura.id, 'open_account', { p_type: 'corriente', p_alias: 'Gastos', p_category: null, p_request_id: reqId() });
const lauraCte = r.data?.id ?? r.data?.account_id;
ok(!!lauraCte, 'Personal: abre una cuenta corriente', err(r));
r = await as(carlos.id, 'open_account', { p_type: 'ahorros', p_alias: 'Nómina empresa', p_category: 'empresa', p_request_id: reqId() });
ok(!r.error, 'Personal y negocio: elige abrir otra cuenta de empresa', err(r));
r = await as(mike.id, 'open_account', { p_type: 'corriente', p_alias: null, p_category: null, p_request_id: reqId() });
ok(!r.error && (await h.db.query(`select currency, category from accounts where id = $1`, [r.data?.id ?? r.data?.account_id])).rows[0]?.currency === 'USD', 'Negocio en EE. UU.: la cuenta nueva es de empresa en USD', err(r));
r = await as(sofia.id, 'open_account', { p_type: 'corriente', p_alias: null, p_category: null, p_request_id: reqId() });
ok(/ahorros/.test(r.error || ''), 'Menor: no puede abrir cuenta corriente', r.error || 'sin error');
r = await as(laura.id, 'set_account_alias', { p_account: lauraCte, p_alias: 'Gastos del mes' });
ok(!r.error, 'Personal: cambia el alias de una cuenta', err(r));

console.log('\n5. Transferencias');
r = await as(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: (await h.db.query(`select number from accounts where id = $1`, [lauraCte])).rows[0].number, cents: C(150000), description: 'Para gastos', requestId: reqId() }));
ok(!r.error && money.parseOperationResult(r.data), 'entre cuentas propias', err(r));
r = await as(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: carlos.acc.number, cents: C(50000), description: null, requestId: reqId() }));
ok(/inscribe/.test(r.error || ''), 'a otra persona sin inscribirla: el banco exige destinatario inscrito', r.error || 'sin error');
r = await as(laura.id, 'add_beneficiary', { p_number: carlos.acc.number, p_alias: 'Carlos' });
const benef = money.parseBeneficiary(r.data);
ok(benef && benef.currency === 'COP', 'inscribe a Carlos como destinatario (con su moneda)', err(r));
const tId = reqId();
r = await as(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: carlos.acc.number, cents: C(100000), description: 'Pago papelería', requestId: tId }));
const t1 = money.parseOperationResult(r.data);
ok(!!t1, 'transfiere a Carlos (destinatario nuevo, dentro del tope diario)', err(r));
r = await as(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: carlos.acc.number, cents: C(100000), description: 'Pago papelería', requestId: tId }));
ok(money.parseOperationResult(r.data)?.duplicate === true, 'reintento con la misma llave: no cobra dos veces', err(r));
r = await as(laura.id, 'transfer', money.transferArgs({ fromId: laura.acc.id, toNumber: carlos.acc.number, cents: C(600000), description: null, requestId: reqId() }));
ok(/máximo|tope|quedan/.test(r.error || ''), 'tope diario a destinatarios nuevos', r.error || 'sin error');
await as(sofia.id, 'add_beneficiary', { p_number: laura.acc.number, p_alias: 'Mamá' });
r = await as(sofia.id, 'transfer', money.transferArgs({ fromId: sofia.acc.id, toNumber: laura.acc.number, cents: C(250000), description: null, requestId: reqId() }));
ok(/límite|máximo/.test(r.error || ''), 'Menor: el límite de menores (COP 200.000 por transferencia) se aplica', r.error || 'sin error');
r = await as(sofia.id, 'transfer', money.transferArgs({ fromId: sofia.acc.id, toNumber: laura.acc.number, cents: C(20000), description: 'Para la mamá', requestId: reqId() }));
ok(!r.error, 'Menor: transfiere dentro de su límite', err(r));
// Cambio de moneda: Mike (USD) a Laura (COP)
await as(mike.id, 'add_beneficiary', { p_number: laura.acc.number, p_alias: 'Laura' });
r = await as(mike.id, 'simular_conversion', money.fxSimulateArgs({ fromId: mike.acc.id, toCurrency: 'COP', cents: C(50) }));
const q = money.parseFxQuote(r.data);
ok(!!q, `cotiza un envío USD → COP (${q ? fmt(q.amountFromCents, 'USD') + ' → ' + fmt(q.amountToCents, 'COP') : ''})`, err(r));
const lauraBefore = await bal(laura.acc.id);
r = await as(mike.id, 'transferir_con_cambio', money.fxTransferArgs({ fromId: mike.acc.id, toNumber: laura.acc.number, quote: q, description: 'Invoice 001', requestId: reqId() }));
const fx = money.parseFxResult(r.data);
ok(!!fx && (await bal(laura.acc.id)) === lauraBefore + (q?.amountToCents ?? 0) / 100, 'envío con cambio de moneda: Laura recibe en pesos', err(r));
r = await as(laura.id, 'get_receipt', { p_code: fx?.receiptIn ?? '' });
ok(money.parseReceipt(r.data)?.fx?.kind === 'transferencia', 'el comprobante de Laura muestra el cambio de moneda', err(r));

console.log('\n6. Historial y comprobantes');
r = await as(laura.id, 'my_movements', { p_account: null, p_limit: 50, p_offset: 0 });
const movs = (r.data ?? []).map(money.parseMovement).filter(Boolean);
ok(movs.length >= 5, `historial de Laura (${movs.length} movimientos)`, err(r));
r = await as(laura.id, 'get_receipt', { p_code: t1?.receiptCode ?? '' });
ok(money.parseReceipt(r.data)?.direction === 'out', 'comprobante de una transferencia enviada', err(r));
r = await as(mike.id, 'get_receipt', { p_code: t1?.receiptCode ?? '' });
ok(!!r.error, 'otro cliente no ve un comprobante ajeno', r.error ? '' : 'lo vio');

console.log('\n7. Retiro sin tarjeta (cajero)');
r = await as(laura.id, 'create_withdrawal_code', { p_account: laura.acc.id, p_amount: 50000, p_request_id: reqId() });
const code = money.parseWithdrawalCode(r.data);
ok(code && /^\d{6}$/.test(code.code ?? ''), 'genera el código de 6 dígitos', err(r));
const beforeAtm = await bal(laura.acc.id);
r = await as(laura.id, 'redeem_withdrawal_code', { p_code: code?.code ?? '' });
ok(!r.error && (await bal(laura.acc.id)) === beforeAtm - 50000, 'retira en el cajero con el código (descuenta COP 50.000)', err(r));
r = await as(laura.id, 'create_withdrawal_code', { p_account: laura.acc.id, p_amount: 25000, p_request_id: reqId() });
ok(/múltiplo/.test(r.error || ''), 'el retiro debe ser múltiplo de COP 10.000', r.error || 'sin error');

console.log('\n8. Consignación con referencia (la confirma el banco)');
r = await as(carlos.id, 'create_deposit_reference', { p_account: carlos.acc.id, p_amount: 200000, p_request_id: reqId() });
const ref = money.parseDepositReference(r.data);
ok(ref && /^\d{8}$/.test(ref.reference), 'genera la referencia de 8 dígitos', err(r));
r = await as(carlos.id, 'redeem_deposit_reference', { p_reference: ref?.reference ?? '' });
ok(/confirma el banco/.test(r.error || ''), 'el cliente no la completa solo', r.error || 'sin error');
const beforeDep = await bal(carlos.acc.id);
r = await asAdmin('admin_confirmar_consignacion', { p_reference: ref?.reference ?? '', p_note: null });
ok(!r.error && (await bal(carlos.acc.id)) === beforeDep + 200000, 'el banco la confirma y el dinero entra', err(r));

console.log('\n9. Crédito en COP: simular, solicitar, aprobar, aceptar, pagar, abonar, pagar todo y paz y salvo');
const reqLoan = { accountId: laura.acc.id, amountCents: C(1200000), months: 12, purpose: 'educacion', incomeCents: C(4500000), expensesCents: C(1500000), requestId: reqId() };
r = await as(laura.id, 'simular_prestamo', loans.simulateArgs(reqLoan));
ok(!!loans.parseSimulation(r.data), 'simula el crédito', err(r));
r = await as(laura.id, 'solicitar_prestamo', loans.requestArgs(reqLoan));
const loan = loans.parseLoanStatusResult(r.data);
ok(loan?.status === 'en_estudio', 'solicita el crédito', err(r));
r = await asAdmin('aprobar_prestamo', { p_loan: loan?.id, p_rate: null, p_concept: 'Ingresos estables y buena capacidad de pago.' });
ok(!r.error, 'el banco aprueba (oferta)', err(r));
let det = loans.parseLoanDetail((await as(laura.id, 'detalle_prestamo', { p_loan: loan?.id })).data);
r = await as(laura.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: loan?.id, requestId: reqId(), offer: det?.offer }));
ok(!!loans.parseLoanMoneyResult(r.data), 'acepta la oferta y recibe el desembolso', err(r));
det = loans.parseLoanDetail((await as(laura.id, 'detalle_prestamo', { p_loan: loan?.id })).data);
r = await as(laura.id, 'pagar_cuota', loans.installmentPayArgs({ loanId: loan?.id, accountId: laura.acc.id, expectedCents: det?.next?.payTodayCents, requestId: reqId(), installment: det?.next?.number }));
ok(!r.error, 'paga la cuota 1', err(r));
r = await as(laura.id, 'simular_abono_capital', loans.prepaySimArgs({ loanId: loan?.id, amountCents: C(200000), option: 'plazo' }));
const ps = loans.parsePrepaySim(r.data);
r = await as(laura.id, 'abonar_capital', loans.prepayArgs({ loanId: loan?.id, accountId: laura.acc.id, amountCents: C(200000), option: 'plazo', expectedInstallmentCents: ps?.after?.installmentCents, requestId: reqId() }));
ok(!r.error, 'abona a capital (reduce el plazo)', err(r));
det = loans.parseLoanDetail((await as(laura.id, 'detalle_prestamo', { p_loan: loan?.id })).data);
r = await as(laura.id, 'pagar_prestamo_total', loans.payArgs({ loanId: loan?.id, accountId: laura.acc.id, expectedCents: det?.payoff?.totalCents, requestId: reqId() }));
ok(!r.error, 'paga todo el crédito', err(r));
r = await as(laura.id, 'paz_y_salvo_prestamo', { p_loan: loan?.id });
ok(!!loans.parsePazYSalvo(r.data), 'descarga el paz y salvo', err(r));
r = await as(sofia.id, 'solicitar_prestamo', loans.requestArgs({ ...reqLoan, accountId: sofia.acc.id, requestId: reqId() }));
ok(/menor/i.test(r.error || ''), 'Menor: no puede pedir créditos', r.error || 'sin error');

console.log('\n10. Crédito en USD (empresa de EE. UU.)');
const reqUsd = { accountId: mike.acc.id, amountCents: C(1000), months: 12, purpose: 'capital_trabajo', incomeCents: C(8000), expensesCents: C(2000), requestId: reqId() };
r = await as(mike.id, 'solicitar_prestamo', loans.requestArgs(reqUsd));
let usdLoan = loans.parseLoanStatusResult(r.data);
if (!usdLoan && /destino/.test(r.error || '')) {   // si "capital_trabajo" no es un destino válido, se usa otro de la lista
  const purpose = (shared.LOAN_PURPOSES?.[0]?.code || 'educacion').toLowerCase();
  r = await as(mike.id, 'solicitar_prestamo', loans.requestArgs({ ...reqUsd, purpose, requestId: reqId() }));
  usdLoan = loans.parseLoanStatusResult(r.data);
}
ok(usdLoan?.status === 'en_estudio', 'Negocio en EE. UU.: solicita un crédito en USD', err(r));
r = await asAdmin('aprobar_prestamo_usd', { p_loan: usdLoan?.id, p_apr: null, p_concept: 'Empresa con flujo de caja estable.', p_justification: null, p_risk: null });
ok(!r.error, 'el banco aprueba con APR y TILA', err(r));
det = loans.parseLoanDetail((await as(mike.id, 'detalle_prestamo', { p_loan: usdLoan?.id })).data);
ok(det?.currency === 'USD' && !!det.offer?.tila, `la oferta en USD trae la divulgación TILA (APR ${det?.apr} %)`);
r = await as(mike.id, 'aceptar_oferta_prestamo', loans.acceptArgs({ loanId: usdLoan?.id, requestId: reqId(), offer: det?.offer }));
ok(!r.error, 'acepta y recibe USD 1.000', err(r));

console.log('\n11. Reclamo desde un comprobante');
r = await as(laura.id, 'crear_reclamo', claims.claimArgs({ receiptCode: t1?.receiptCode, category: 'NO_RECONOCE', description: 'No reconozco este movimiento en mi cuenta', requestId: reqId() }));
const cl = claims.parseClaim(r.data);
ok(cl && /^RC-/.test(cl.radicado), `radica el reclamo (${cl?.radicado})`, err(r));
r = await asAdmin('admin_tomar_reclamo', { p_id: cl?.id });
r = await asAdmin('admin_responder_reclamo', { p_id: cl?.id, p_status: 'resuelto_en_contra', p_response: 'Revisamos el movimiento y fue hecho por la clienta.', p_correction_receipt: null });
ok(!r.error, 'el banco lo toma y responde', err(r));
ok(claims.parseClaim((await as(laura.id, 'detalle_reclamo', { p_id: cl?.id })).data)?.status === 'resuelto_en_contra', 'la clienta ve la respuesta');

console.log('\n12. Mis datos y datos de la empresa');
const before = prof.editableFrom((await h.db.query(`select * from profiles where id = $1`, [laura.id])).rows[0], prof.MY_FIELDS);
r = await as(laura.id, 'actualizar_mis_datos', { p: prof.changedFields(before, { ...before, address: 'Carrera 7 # 72-41', occupation: 'EDUCACION' }, prof.MY_FIELDS) });
ok(!r.error, 'Personal: actualiza su dirección y ocupación', err(r));
r = await as(carlos.id, 'actualizar_datos_empresa', { p: { business_email: 'ventas@ellapiz.co', website: 'https://ellapiz.co' } });
ok(!r.error, 'Personal y negocio: actualiza el contacto de la empresa', err(r));
r = await as(laura.id, 'actualizar_datos_empresa', { p: { business_email: 'x@y.co' } });
ok(/empresa registrada/.test(r.error || ''), 'Personal: no tiene empresa que editar', r.error || 'sin error');

console.log('\n13. Cambio de país (Colombia → EE. UU.) y cuenta nueva en USD');
r = await as(laura.id, 'solicitar_cambio_pais', country.countryChangeArgs({ toCountry: 'US', region: 'Florida', city: 'Miami', address: '300 Bay Road Apt 2',
  postalCode: '33101', phone: '(305) 555-0144', taxResidence: 'US', annualIncome: 'USD_25K_50K', docType: 'PASAPORTE', docNumber: 'k7654321', requestId: reqId() }));
const cc = country.parseCountryChange(r.data);
ok(cc?.status === 'pendiente', 'pide el cambio de país', err(r));
r = await asAdmin('admin_revisar_cambio_pais', { p_id: cc?.id, p_approve: true, p_note: 'Documentos verificados',
  p_checks: { identity_verified: true, address_verified: true, tax_residence_verified: true, sanctions_clear: true } });
ok(!r.error, 'el banco verifica y aprueba', err(r));
r = await as(laura.id, 'open_account', { p_type: 'ahorros', p_alias: 'Dólares', p_category: null, p_request_id: reqId() });
ok(!r.error && (await h.db.query(`select currency from accounts where id = $1`, [r.data?.id ?? r.data?.account_id])).rows[0]?.currency === 'USD', 'abre su cuenta en USD', err(r));
r = await as(carlos.id, 'solicitar_cambio_pais', country.countryChangeArgs({ toCountry: 'US', region: 'Florida', city: 'Miami', address: '300 Bay Road Apt 2',
  postalCode: '33101', phone: '(305) 555-0144', taxResidence: 'US', annualIncome: 'USD_25K_50K', docType: 'PASAPORTE', docNumber: 'k7654322', requestId: reqId() }));
ok(/empresa/.test(r.error || ''), 'Personal y negocio: el cambio de país de una empresa se hace en el banco', r.error || 'sin error');

console.log('\n14. Cerrar una cuenta');
r = await as(laura.id, 'cerrar_cuenta', prof.closeAccountArgs({ accountId: lauraCte, toAccountId: laura.acc.id, reason: 'Ya no la uso' }));
ok(prof.parseCloseResult(r.data)?.accountId === lauraCte, 'cierra la cuenta corriente; el saldo pasa a la principal', err(r));

console.log('\n15. ¿Olvidaste tu usuario? y mayoría de edad');
const rem = await anon(`select public.recordar_usuario($1) r`, ['carlos@empresa.co']);
ok(rem.r?.ok === true, 'recordar usuario responde sin revelar si el correo existe', rem.error || '');
await h.db.query(`update profiles set birth_date = $2 where id = $1`, [sofia.id, yearsAgo(18)]);
r = await asAdmin('admin_ejecutar_mayoria_edad', {});
const sRow = (await h.db.query(`select is_minor, doc_update_required from profiles where id = $1`, [sofia.id])).rows[0];
ok(sRow.is_minor === false && sRow.doc_update_required === true, 'al cumplir 18 pasa a mayor de edad con aviso de actualizar la TI', err(r));

console.log('\n16. Contabilidad al final');
r = await asAdmin('admin_reconcile', {});
ok(r.data?.ok === true, 'conciliación: todos los libros cuadran (por moneda)', JSON.stringify(r.data ?? r.error));

console.log(`\n${pass} pasaron, ${failures.length} fallaron`);
if (failures.length) { console.log('\nFALLAS:'); failures.forEach((f) => console.log(' - ' + f)); }
process.exit(failures.length ? 1 : 0);
