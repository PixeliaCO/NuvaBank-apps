// =============================================================
// Global Bank · lib/api/signupData.ts
// Arma los metadatos del registro (options.data de supabase.auth.signUp) con
// las claves EXACTAS que lee handle_new_user (V2.4.0, ver "Claves que el
// cliente manda" en CLAUDE.md). Es una función pura (sin Supabase ni React
// Native) para poder probarla contra el esquema real:
// movil-comun/tests/check-signup-payload.mjs.
//
// NO se envía full_name ni is_minor (los calcula el servidor) ni las fechas de
// aceptación o autorización (las pone el servidor).
// =============================================================

import {
  cleanName, isMinorByBirthDate, needsBusiness, normEmail, normLegalName, normOwnership, normPhone, normTaxId,
  normUsername, trimWs,
} from '../../../shared/validation.js';

export type ProfileType = 'personal' | 'business' | 'both';
export type Country = 'CO' | 'US';

export type GuardianInput = {
  name: string;
  relationship: string;
  docType: string;
  docNumber: string;
  phone: string;
  email: string;
  birthDate: string;
  authorized: boolean;
};

export type BusinessInput = {
  legalName: string;
  dba: string;                // nombre comercial (opcional)
  taxId: string;
  entityType: string;         // código de ENTITY_TYPES[country]
  formationDate: string;      // AAAA-MM-DD
  formationRegion: string;    // nombre exacto de REGIONS
  industry: string;           // código de INDUSTRIES
  description: string;
  businessPhone: string;      // obligatorio desde V2.4.0; se envía en E.164
  businessEmail: string;
  businessAddress: string;
  businessCity: string;
  businessRegion: string;
  businessPostalCode: string;
  website: string;            // opcional, solo https://
  annualRevenue: string;      // código de REVENUE_RANGES[country]
  // Relación de quien registra la empresa
  role: string;               // código de BUSINESS_ROLES
  position: string;
  ownership: string;          // como lo escribió (acepta coma); se envía como número
  authorized: boolean;
};

export type SignUpInput = {
  profileType: ProfileType;
  username: string;           // 8 a 32 letras ASCII y dígitos (se inicia sesión con él)
  firstName: string;
  middleName: string;         // opcional
  lastName: string;
  citizenship: string;        // código de COUNTRIES
  postalCode: string;
  occupation: string;         // códigos de las listas cerradas de shared/validation.js
  employmentStatus: string;
  annualIncome: string;
  sourceOfFunds: string;
  country: Country;
  docType: string;
  docNumber: string;
  birthDate: string;          // AAAA-MM-DD
  phone: string;              // como lo escribió el usuario; se envía en E.164
  city: string;
  region: string;             // nombre exacto de REGIONS
  address: string;
  guardian: GuardianInput | null;   // solo si es menor según birthDate
  business: BusinessInput | null;   // solo si profileType es business o both
  email: string;
  password: string;
};

export type SignUpData = Record<string, string | number | boolean>;

/** Metadatos del registro para options.data (claves de handle_new_user). */
export function buildSignUpData(input: SignUpInput): SignUpData {
  const minor = isMinorByBirthDate(input.birthDate) === true;

  const data: SignUpData = {
    username: normUsername(input.username),
    first_name: cleanName(input.firstName),
    last_name: cleanName(input.lastName),
    citizenship: input.citizenship,
    postal_code: trimWs(input.postalCode),
    occupation: input.occupation,
    employment_status: input.employmentStatus,
    annual_income: input.annualIncome,
    source_of_funds: input.sourceOfFunds,
    country: input.country,
    doc_type: input.docType,
    // El número va como lo escribió (sin espacios en los extremos): el servidor
    // revisa la forma de SSN en el texto crudo y luego lo normaliza.
    doc_number: input.docNumber.trim(),
    terms_accepted: true,
    birth_date: input.birthDate,
    phone: normPhone(input.country, input.phone) ?? '',
    city: cleanName(input.city),
    region: input.region,
    address: cleanName(input.address),
    profile_type: input.profileType,
  };
  const middle = cleanName(input.middleName);
  if (middle) data.middle_name = middle;

  if (minor && input.guardian) {
    const g = input.guardian;
    data.guardian_name = cleanName(g.name);
    data.guardian_relationship = g.relationship;
    data.guardian_authorized = g.authorized === true;
    data.guardian_doc_type = g.docType;
    data.guardian_doc_number = g.docNumber.trim();
    data.guardian_phone = normPhone(input.country, g.phone) ?? '';
    data.guardian_email = normEmail(g.email);
    data.guardian_birth_date = g.birthDate;
  }

  // Un menor de edad nunca registra empresa (el servidor también lo rechaza)
  if (needsBusiness(input.profileType) && !minor && input.business) {
    const b = input.business;
    data.legal_name = normLegalName(b.legalName);
    const dba = cleanName(b.dba);
    if (dba) data.dba = dba;
    data.tax_id = normTaxId(input.country, b.taxId);
    data.entity_type = b.entityType;
    data.formation_date = b.formationDate;
    data.formation_region = b.formationRegion;
    data.industry = b.industry;
    data.business_description = cleanName(b.description);
    // Obligatorio desde V2.4.0: validado con validateBusinessPhone y enviado en E.164
    data.business_phone = normPhone(input.country, b.businessPhone) ?? '';
    data.business_email = normEmail(b.businessEmail);
    data.business_address = cleanName(b.businessAddress);
    data.business_city = cleanName(b.businessCity);
    data.business_region = b.businessRegion;
    data.business_postal_code = trimWs(b.businessPostalCode);
    const website = trimWs(b.website);
    if (website) data.website = website;
    data.annual_revenue = b.annualRevenue;
    data.business_role = b.role;
    data.business_position = cleanName(b.position);
    // Acepta coma decimal ("25,5"); se envía como número (25.5)
    data.ownership_percentage = normOwnership(b.ownership) ?? trimWs(b.ownership);
    data.business_authorized = b.authorized === true;
  }
  return data;
}
