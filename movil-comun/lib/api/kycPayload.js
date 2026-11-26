// =============================================================
// Global Bank · lib/api/kycPayload.js  (verificación de identidad, migración 51)
// Funciones PURAS (sin React Native ni Supabase) para la verificación de identidad:
//  - parseKyc: respuesta de mi_verificacion() → estado para la pantalla y el aviso de Inicio.
//  - kycPhotoPath: ruta de cada foto en el bucket PRIVADO "verificacion-identidad":
//    <usuario>/<envío>/frente.jpg | respaldo.jpg | selfie.jpg. Es la ÚNICA forma que acepta
//    la política de Storage (puede_subir_verificacion) y la que revisa enviar_verificacion.
// Las fotos son datos sensibles (Ley 1581): solo las ve su dueño y el banco.
// =============================================================

/** Estados de la verificación (los mismos del servidor). */
export const KYC_STATUSES = ['pendiente', 'en_revision', 'aprobada', 'rechazada'];

/** Las tres fotos, en el orden en que se toman. */
export const KYC_PHOTOS = ['frente', 'respaldo', 'selfie'];

/** Peso máximo de cada foto (el mismo límite del bucket y del servidor: 5 MB). */
export const KYC_MAX_BYTES = 5 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Respuesta de mi_verificacion() → { status, canSubmit, bucket, folderPrefix, updatedAt, last }.
 * Con una respuesta rara devuelve null (la app no muestra nada en vez de adivinar).
 */
export function parseKyc(data) {
  if (!data || typeof data !== 'object') return null;
  const status = KYC_STATUSES.includes(data.status) ? data.status : null;
  if (!status) return null;
  const l = data.last && typeof data.last === 'object' ? data.last : null;
  return {
    status,
    // El servidor decide si se puede enviar (pendiente o rechazada); aquí solo se lee
    canSubmit: data.can_submit === true,
    bucket: typeof data.bucket === 'string' ? data.bucket : 'verificacion-identidad',
    folderPrefix: typeof data.folder_prefix === 'string' ? data.folder_prefix : '',
    updatedAt: typeof data.updated_at === 'string' ? data.updated_at : null,
    last: l ? {
      id: String(l.id ?? ''),
      status: String(l.status ?? ''),
      submittedAt: typeof l.submitted_at === 'string' ? l.submitted_at : null,
      reviewedAt: typeof l.reviewed_at === 'string' ? l.reviewed_at : null,
      rejectReason: typeof l.reject_reason === 'string' && l.reject_reason ? l.reject_reason : null,
    } : null,
  };
}

/** ¿Hay que mostrar el aviso amarillo de Inicio? (todo menos aprobada) */
export function kycNeedsAction(kyc) {
  return !!kyc && (kyc.status === 'pendiente' || kyc.status === 'rechazada');
}

/** Ruta de una foto: <usuario>/<envío>/<frente|respaldo|selfie>.jpg (null si algo no cuadra). */
export function kycPhotoPath(userId, folder, kind) {
  if (!UUID.test(String(userId ?? '')) || !UUID.test(String(folder ?? '')) || !KYC_PHOTOS.includes(kind)) return null;
  return `${String(userId).toLowerCase()}/${String(folder).toLowerCase()}/${kind}.jpg`;
}

/** Storage responde "ya existe" cuando la foto de ese envío ya se subió (p. ej. tras un corte de red). */
export function isAlreadyUploaded(err) {
  const e = err && typeof err === 'object' ? err : {};
  const txt = `${e.message ?? ''} ${e.error ?? ''} ${e.statusCode ?? ''}`.toLowerCase();
  return /already exists|duplicate|\b409\b/.test(txt);
}
