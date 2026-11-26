// =============================================================
// Global Bank · screens/register/form.ts
// Estado del registro por pasos (V2.4.0) y validación de CADA paso con las
// reglas de shared/validation.js (las mismas que aplica handle_new_user en el
// servidor). Aquí no se reescribe ninguna regla: solo se llaman.
//
// Pasos según el caso (cada paso agrupa una o más SECCIONES de campos):
//   personal:     basic → personal → contact → work → access → terms        (6)
//   menor:        … → work → guardian → access → terms                      (7)
//   empresa o persona + empresa (6 pasos, pedido del 16 nov 2026):
//     basic (tipo, usuario y datos del titular) → contact → company →
//     companyContact → work (actividad + relación con la empresa) →
//     access (contraseña + términos). Nunca un menor (el paso 1 lo bloquea).
//
// Los errores se guardan como texto en español de validation.js (se traducen
// al mostrarse con lib/errors) o como "@clave" de i18n cuando la regla no
// tiene función en validation.js (p. ej. TI ⇒ menor).
// =============================================================

import {
  isMinorByBirthDate, minorByDocType, needsBusiness, validateAddress, validateAnnualIncome, validateAnnualRevenue,
  validateBirthDate, validateBusinessAddress, validateBusinessAuthorized, validateBusinessCity,
  validateBusinessDescription, validateBusinessEmail, validateBusinessPhone, validateBusinessPostalCode,
  validateBusinessRegion, validateBusinessRole, validateCitizenship, validateCity, validateDba, validateDoc,
  validateEmail, validateEmploymentStatus, validateEntityType, validateFirstName, validateFormationDate,
  validateFormationRegion, validateGuardianBirthDate, validateGuardianDoc, validateGuardianEmail,
  validateGuardianName, validateGuardianPhone, validateGuardianRelationship, validateIndustry, validateLastName,
  validateLegalName, validateMiddleName, validateNewPassword, validateOccupation, validateOwnershipPercentage,
  validatePasswordMatch, validatePersonNames, validatePhone, validatePosition, validatePostalCode,
  validateProfileType, validateRegion, validateSourceOfFunds, validateTaxId, validateUsername, validateWebsite,
} from '../../../shared/validation.js';
import type { Country, ProfileType, SignUpInput } from '../../lib/api';

export type StepId =
  | 'basic' | 'personal' | 'contact' | 'work' | 'guardian'
  | 'company' | 'companyContact' | 'relation' | 'access' | 'terms';

export type RegisterForm = {
  // Información básica
  profileType: ProfileType | '';
  username: string;
  // Datos personales
  firstName: string;
  middleName: string;
  lastName: string;
  birthDate: string;
  citizenship: string;
  country: Country | '';
  docType: string;
  docNumber: string;
  // Contacto y dirección
  phone: string;
  email: string;
  address: string;
  city: string;
  region: string;
  postalCode: string;
  // Información laboral y financiera (listas cerradas)
  occupation: string;
  employmentStatus: string;
  annualIncome: string;
  sourceOfFunds: string;
  // Acudiente (solo menores)
  gName: string;
  gRelationship: string;
  gDocType: string;
  gDocNumber: string;
  gPhone: string;
  gEmail: string;
  gBirthDate: string;
  gAuthorized: boolean;
  // Empresa (business / both)
  legalName: string;
  dba: string;
  taxId: string;
  entityType: string;
  formationDate: string;
  formationRegion: string;
  industry: string;
  description: string;
  annualRevenue: string;
  // Contacto de la empresa
  businessPhone: string;
  businessEmail: string;
  businessAddress: string;
  businessCity: string;
  businessRegion: string;
  businessPostalCode: string;
  website: string;
  // Relación con la empresa
  role: string;
  position: string;
  ownership: string;
  businessAuthorized: boolean;
  // Acceso y términos
  password: string;
  confirm: string;
  terms: boolean;
};

export type FieldErrors = Partial<Record<keyof RegisterForm, string>>;

export const EMPTY_FORM: RegisterForm = {
  profileType: '', username: '',
  firstName: '', middleName: '', lastName: '', birthDate: '', citizenship: '', country: '', docType: '', docNumber: '',
  phone: '', email: '', address: '', city: '', region: '', postalCode: '',
  occupation: '', employmentStatus: '', annualIncome: '', sourceOfFunds: '',
  gName: '', gRelationship: '', gDocType: '', gDocNumber: '', gPhone: '', gEmail: '', gBirthDate: '', gAuthorized: false,
  legalName: '', dba: '', taxId: '', entityType: '', formationDate: '', formationRegion: '', industry: '',
  description: '', annualRevenue: '',
  businessPhone: '', businessEmail: '', businessAddress: '', businessCity: '', businessRegion: '',
  businessPostalCode: '', website: '',
  role: '', position: '', ownership: '', businessAuthorized: false,
  password: '', confirm: '', terms: false,
};

// Campos que dependen del país de residencia: se vacían si el país cambia
export const COUNTRY_DEPENDENT: (keyof RegisterForm)[] = [
  'docType', 'region', 'postalCode', 'annualIncome', 'gDocType',
  'entityType', 'formationRegion', 'annualRevenue', 'businessRegion', 'businessPostalCode', 'city', 'businessCity',
];

/** ¿Es menor según la fecha de nacimiento? (misma regla que el servidor) */
export const isMinor = (f: RegisterForm) => isMinorByBirthDate(f.birthDate) === true;

/** ¿Registra empresa? (un menor nunca: el servidor lo rechaza) */
export const hasBusiness = (f: RegisterForm) => !isMinor(f) && needsBusiness(f.profileType);

/** ¿El registro va con el formato corto de empresa? (depende solo del tipo elegido) */
export const isBusinessFlow = (f: RegisterForm) => needsBusiness(f.profileType) === true;

/** Pasos que aplican según la edad y el tipo de cuenta. */
export function stepsFor(f: RegisterForm): StepId[] {
  if (isBusinessFlow(f)) return ['basic', 'contact', 'company', 'companyContact', 'work', 'access'];
  const steps: StepId[] = ['basic', 'personal', 'contact', 'work'];
  if (isMinor(f)) steps.push('guardian');
  steps.push('access', 'terms');
  return steps;
}

/** Secciones de campos que muestra un paso (con empresa, tres pasos juntan dos secciones). */
export function sectionsOf(step: StepId, f: RegisterForm): StepId[] {
  if (isBusinessFlow(f)) {
    if (step === 'basic') return ['basic', 'personal'];
    if (step === 'work') return ['work', 'relation'];
    if (step === 'access') return ['access', 'terms'];
  }
  return [step];
}

/** Clave de i18n del título/subtítulo/ayuda del paso (los pasos combinados tienen la suya). */
export function stepTextKey(step: StepId, f: RegisterForm): string {
  return sectionsOf(step, f).length > 1 ? `${step}Biz` : step;
}

/** Valida un paso: todas sus secciones. Devuelve los errores por campo. */
export function validateStep(step: StepId, f: RegisterForm): FieldErrors {
  return Object.assign({}, ...sectionsOf(step, f).map((s) => validateSection(s, f)));
}

// Mensajes de validateDoc que se refieren al TIPO de documento (no al número)
const DOC_TYPE_MSGS = new Set([
  'Elige tu país.',
  'Elige el tipo de documento.',
  'Ese tipo de documento no está disponible para el país elegido.',
]);
const GUARDIAN_TYPE_MSGS = new Set([
  'Elige tu país.',
  'Elige el tipo de documento del acudiente.',
  'Ese tipo de documento no está permitido para el acudiente.',
]);

/** Quita las entradas vacías ('' = campo válido). */
function clean(e: FieldErrors): FieldErrors {
  const out: FieldErrors = {};
  for (const [k, v] of Object.entries(e)) if (v) out[k as keyof RegisterForm] = v;
  return out;
}

/** Valida una sección. Devuelve los errores por campo (vacío si todo está bien). */
function validateSection(step: StepId, f: RegisterForm): FieldErrors {
  const country = f.country;
  const minor = isMinor(f);
  switch (step) {
    case 'basic':
      return clean({
        profileType: validateProfileType(f.profileType),
        username: validateUsername(f.username),
      });

    case 'personal': {
      const e: FieldErrors = {
        firstName: validateFirstName(f.firstName),
        middleName: validateMiddleName(f.middleName),
        lastName: validateLastName(f.lastName),
        citizenship: validateCitizenship(f.citizenship),
      };
      // Total de nombres y apellidos (máximo 80, como full_name)
      if (!e.firstName && !e.middleName && !e.lastName) {
        e.lastName = validatePersonNames(f.firstName, f.middleName, f.lastName);
      }
      if (!country) e.country = 'Elige tu país.';
      const docMsg = validateDoc(country, f.docType, f.docNumber);
      if (DOC_TYPE_MSGS.has(docMsg)) e.docType = docMsg; else e.docNumber = docMsg;
      e.birthDate = validateBirthDate(f.birthDate);
      if (!e.birthDate) {
        // Igual que el servidor: TI ⇒ menor y CC ⇒ mayor (con la edad calculada)
        const fixed = minorByDocType(f.docType);
        if (fixed === true && !minor) e.docType = '@errors.tiRequiresMinor';
        if (fixed === false && minor) e.docType = '@errors.ccRequiresAdult';
        // Un menor solo puede abrir una cuenta Personal (se cambia arriba, en el paso 1)
        if (validateProfileType(f.profileType, minor)) e.birthDate = '@register.minorBusinessBody';
      }
      return clean(e);
    }

    case 'contact':
      return clean({
        phone: validatePhone(country, f.phone),
        email: validateEmail(f.email),
        address: validateAddress(f.address),
        city: validateCity(f.city),
        region: validateRegion(country, f.region),
        postalCode: validatePostalCode(country, f.postalCode),
      });

    case 'work':
      return clean({
        occupation: validateOccupation(f.occupation),
        employmentStatus: validateEmploymentStatus(f.employmentStatus, minor),
        annualIncome: validateAnnualIncome(country, f.annualIncome),
        sourceOfFunds: validateSourceOfFunds(f.sourceOfFunds, minor),
      });

    case 'guardian': {
      const e: FieldErrors = {
        gName: validateGuardianName(f.gName),
        gRelationship: validateGuardianRelationship(f.gRelationship),
        gPhone: validateGuardianPhone(country, f.gPhone),
        gEmail: validateGuardianEmail(f.gEmail),
        gBirthDate: validateGuardianBirthDate(f.gBirthDate),
        gAuthorized: f.gAuthorized ? '' : '@errors.guardianAuthorizeRequired',
      };
      const docMsg = validateGuardianDoc(country, f.gDocType, f.gDocNumber, f.docType, f.docNumber);
      if (GUARDIAN_TYPE_MSGS.has(docMsg)) e.gDocType = docMsg; else e.gDocNumber = docMsg;
      return clean(e);
    }

    case 'company':
      return clean({
        legalName: validateLegalName(f.legalName),
        dba: validateDba(f.dba),
        taxId: validateTaxId(country, f.taxId),
        entityType: validateEntityType(country, f.entityType),
        formationDate: validateFormationDate(f.formationDate),
        formationRegion: validateFormationRegion(country, f.formationRegion),
        industry: validateIndustry(f.industry),
        description: validateBusinessDescription(f.description),
        annualRevenue: validateAnnualRevenue(country, f.annualRevenue),
      });

    case 'companyContact':
      return clean({
        businessPhone: validateBusinessPhone(country, f.businessPhone),
        businessEmail: validateBusinessEmail(f.businessEmail),
        businessAddress: validateBusinessAddress(f.businessAddress),
        businessCity: validateBusinessCity(f.businessCity),
        businessRegion: validateBusinessRegion(country, f.businessRegion),
        businessPostalCode: validateBusinessPostalCode(country, f.businessPostalCode),
        website: validateWebsite(f.website),
      });

    case 'relation':
      return clean({
        role: validateBusinessRole(f.role),
        position: validatePosition(f.position),
        ownership: validateOwnershipPercentage(f.ownership, f.role),
        businessAuthorized: validateBusinessAuthorized(f.businessAuthorized),
      });

    case 'access':
      return clean({
        password: validateNewPassword(f.password),
        confirm: validatePasswordMatch(f.password, f.confirm),
      });

    case 'terms':
      return clean({ terms: f.terms ? '' : '@errors.termsRequired' });
  }
}

/** Arma los datos para lib/api.signUp (solo se llama con todos los pasos válidos). */
export function toSignUpInput(f: RegisterForm): SignUpInput {
  const minor = isMinor(f);
  return {
    profileType: (f.profileType || 'personal') as ProfileType,
    username: f.username,
    firstName: f.firstName,
    middleName: f.middleName,
    lastName: f.lastName,
    citizenship: f.citizenship,
    postalCode: f.postalCode,
    occupation: f.occupation,
    employmentStatus: f.employmentStatus,
    annualIncome: f.annualIncome,
    sourceOfFunds: f.sourceOfFunds,
    country: f.country as Country,
    docType: f.docType,
    docNumber: f.docNumber,
    birthDate: f.birthDate,
    phone: f.phone,
    city: f.city,
    region: f.region,
    address: f.address,
    guardian: minor
      ? {
          name: f.gName, relationship: f.gRelationship, docType: f.gDocType, docNumber: f.gDocNumber,
          phone: f.gPhone, email: f.gEmail, birthDate: f.gBirthDate, authorized: f.gAuthorized,
        }
      : null,
    business: hasBusiness(f)
      ? {
          legalName: f.legalName, dba: f.dba, taxId: f.taxId, entityType: f.entityType,
          formationDate: f.formationDate, formationRegion: f.formationRegion, industry: f.industry,
          description: f.description, businessPhone: f.businessPhone, businessEmail: f.businessEmail,
          businessAddress: f.businessAddress, businessCity: f.businessCity, businessRegion: f.businessRegion,
          businessPostalCode: f.businessPostalCode, website: f.website, annualRevenue: f.annualRevenue,
          role: f.role, position: f.position, ownership: f.ownership, authorized: f.businessAuthorized,
        }
      : null,
    email: f.email,
    password: f.password,
  };
}
