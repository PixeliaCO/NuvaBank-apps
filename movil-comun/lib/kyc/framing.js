// =============================================================
// GlobitiFib · lib/kyc/framing.js  (verificación de identidad: guía de encuadre)
// Funciones PURAS (sin React Native) que dicen si el documento está dentro del
// recuadro y si la cara está centrada en la silueta, a partir de lo que detecta
// Google ML Kit en una foto de prueba (texto del documento o caras).
//
// Geometría: la vista de la cámara llena el recuadro en modo "cover" (recorta lo
// que sobra de la foto), así que las coordenadas de la foto se pasan a las del
// recuadro con la misma escala y recorte. La cámara frontal se ve como espejo.
// Todo se mide en unidades del recuadro: ancho = 1, alto = 1 / proporción.
// =============================================================

/** Proporciones de la pantalla (iguales a los estilos de KycScreen). */
export const FRAME_ASPECT = { doc: 1.4, face: 0.85 };
/** Guías: ancho relativo al recuadro y proporción (ancho / alto). */
export const GUIDE = { doc: { width: 0.86, aspect: 1.586 }, face: { width: 0.62, aspect: 0.78 } };

/** Rectángulo de la guía en unidades del recuadro (centrada). */
export function guideRect(kind) {
  const fh = 1 / FRAME_ASPECT[kind];
  const w = GUIDE[kind].width;
  const h = w / GUIDE[kind].aspect;
  return { x: (1 - w) / 2, y: (fh - h) / 2, w, h };
}

/**
 * Pasa un rectángulo de la foto ({ left, top, width, height } en píxeles) a
 * unidades del recuadro. `mirror` = cámara frontal (la vista es un espejo).
 */
export function toFrame(rect, img, kind, mirror = false) {
  const fw = 1;
  const fh = 1 / FRAME_ASPECT[kind];
  const s = Math.max(fw / img.width, fh / img.height);
  const ox = (fw - img.width * s) / 2;
  const oy = (fh - img.height * s) / 2;
  let x = ox + rect.left * s;
  const w = rect.width * s;
  if (mirror) x = fw - (x + w);
  return { x, y: oy + rect.top * s, w, h: rect.height * s };
}

/**
 * Documento: une los bloques de texto que ML Kit leyó y revisa si quedan dentro
 * de la guía. Resultado: 'ok' | 'none' (no se ve un documento) | 'outside'
 * (se sale del recuadro) | 'far' (muy pequeño: hay que acercarlo).
 */
export function checkDocument(blocks, img) {
  const g = guideRect('doc');
  const boxes = (blocks || [])
    .filter((b) => b && b.frame && String(b.text || '').replace(/\s/g, '').length >= 2)
    .map((b) => toFrame(b.frame, img, 'doc'));
  const chars = (blocks || []).reduce((n, b) => n + String(b?.text || '').replace(/\s/g, '').length, 0);
  if (boxes.length < 2 || chars < 12) return 'none';
  const u = {
    x1: Math.min(...boxes.map((b) => b.x)), y1: Math.min(...boxes.map((b) => b.y)),
    x2: Math.max(...boxes.map((b) => b.x + b.w)), y2: Math.max(...boxes.map((b) => b.y + b.h)),
  };
  const tol = 0.03;
  if (u.x1 < g.x - tol || u.y1 < g.y - tol || u.x2 > g.x + g.w + tol || u.y2 > g.y + g.h + tol) return 'outside';
  if (u.x2 - u.x1 < g.w * 0.5 && u.y2 - u.y1 < g.h * 0.5) return 'far';
  return 'ok';
}

/**
 * Selfie: revisa la cara frente a la silueta (vista de espejo, como la ve la persona).
 * Resultado: 'ok' | 'none' | 'many' | 'left' | 'right' | 'up' | 'down' | 'closer' | 'farther'
 * ('left' = muévete a la izquierda, etc.).
 */
export function checkFace(faces, img) {
  const list = (faces || []).filter((f) => f && f.frame);
  if (list.length === 0) return 'none';
  if (list.length > 1) return 'many';
  const g = guideRect('face');
  const f = toFrame(list[0].frame, img, 'face', true);
  const dx = (f.x + f.w / 2 - (g.x + g.w / 2)) / g.w;
  const dy = (f.y + f.h / 2 - (g.y + g.h / 2)) / g.h;
  if (Math.abs(dx) > 0.18) return dx < 0 ? 'right' : 'left';
  if (Math.abs(dy) > 0.15) return dy < 0 ? 'down' : 'up';
  const r = f.w / g.w;
  if (r < 0.45) return 'closer';
  if (r > 1.05) return 'farther';
  return 'ok';
}
