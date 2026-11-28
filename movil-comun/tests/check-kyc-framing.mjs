// =============================================================
// GlobitiFib · movil-comun/tests/check-kyc-framing.mjs
// Prueba de lib/kyc/framing.js (guía de encuadre de la verificación de identidad):
// documento dentro/fuera del recuadro y cara centrada o no en la silueta, con
// fotos de tamaños reales (retrato 3:4 de la cámara trasera y frontal).
// Correr desde android/ o ios/: node ../movil-comun/tests/check-kyc-framing.mjs
// =============================================================
import { checkDocument, checkFace, guideRect, toFrame } from '../lib/kyc/framing.js';

let pass = 0, fail = 0;
const ok = (c, name) => { if (c) { pass++; console.log('  ✔ ' + name); } else { fail++; console.log('  ✘ ' + name); } };

const IMG = { width: 3000, height: 4000 }; // retrato 3:4
// Inversa de toFrame (sin espejo): rectángulo del recuadro → píxeles de la foto
const toImg = (r, kind, img = IMG) => {
  const fh = 1 / (kind === 'doc' ? 1.4 : 0.85);
  const s = Math.max(1 / img.width, fh / img.height);
  const ox = (1 - img.width * s) / 2, oy = (fh - img.height * s) / 2;
  return { left: (r.x - ox) / s, top: (r.y - oy) / s, width: r.w / s, height: r.h / s };
};
const mirrorX = (r) => ({ ...r, x: 1 - (r.x + r.w) });

// --- Geometría ---
const gd = guideRect('doc');
ok(Math.abs(gd.w - 0.86) < 1e-9 && Math.abs(gd.x - 0.07) < 1e-9, 'guía del documento: 86 % del ancho, centrada');
const back = toFrame(toImg({ x: 0.2, y: 0.1, w: 0.3, h: 0.2 }, 'doc'), IMG, 'doc');
ok(Math.abs(back.x - 0.2) < 1e-9 && Math.abs(back.h - 0.2) < 1e-9, 'toFrame invierte el recorte "cover" de la foto');

// --- Documento ---
const blocksIn = (rects) => rects.map((r, i) => ({ text: 'REPUBLICA DE COLOMBIA ' + i, frame: toImg(r, 'doc') }));
const inside = [{ x: 0.12, y: gd.y + 0.03, w: 0.6, h: 0.05 }, { x: 0.12, y: gd.y + 0.2, w: 0.7, h: 0.05 }, { x: 0.15, y: gd.y + gd.h - 0.08, w: 0.5, h: 0.05 }];
ok(checkDocument(blocksIn(inside), IMG) === 'ok', 'documento con texto dentro del recuadro → ok (verde)');
ok(checkDocument([], IMG) === 'none' && checkDocument(null, IMG) === 'none', 'sin texto → none (rojo: no vemos el documento)');
ok(checkDocument([{ text: 'A1', frame: toImg(inside[0], 'doc') }], IMG) === 'none', 'una palabra suelta no cuenta como documento');
ok(checkDocument(blocksIn([...inside, { x: 0.01, y: gd.y + 0.1, w: 0.3, h: 0.05 }]), IMG) === 'outside', 'texto que se sale por la izquierda → outside (rojo)');
ok(checkDocument(blocksIn([...inside, { x: 0.3, y: gd.y + gd.h + 0.06, w: 0.3, h: 0.05 }]), IMG) === 'outside', 'texto que se sale por abajo → outside (rojo)');
const small = [{ x: 0.4, y: gd.y + 0.2, w: 0.15, h: 0.03 }, { x: 0.4, y: gd.y + 0.25, w: 0.18, h: 0.03 }];
ok(checkDocument(blocksIn(small), IMG) === 'far', 'documento muy pequeño (lejos) → far (rojo: acércalo)');

// --- Cara (vista de espejo) ---
const gf = guideRect('face');
const faceAt = (r) => [{ frame: toImg(mirrorX(r), 'face') }];
const center = { x: gf.x + gf.w * 0.15, y: gf.y + gf.h * 0.15, w: gf.w * 0.7, h: gf.h * 0.7 };
ok(checkFace(faceAt(center), IMG) === 'ok', 'cara centrada en la silueta → ok (verde)');
ok(checkFace([], IMG) === 'none', 'sin cara → none');
ok(checkFace([...faceAt(center), ...faceAt(center)], IMG) === 'many', 'dos caras → many');
ok(checkFace(faceAt({ ...center, x: center.x - gf.w * 0.3 }), IMG) === 'right', 'cara corrida a la izquierda (como se ve) → muévete a la derecha');
ok(checkFace(faceAt({ ...center, x: center.x + gf.w * 0.3 }), IMG) === 'left', 'cara corrida a la derecha (como se ve) → muévete a la izquierda');
ok(checkFace(faceAt({ ...center, y: center.y - gf.h * 0.25 }), IMG) === 'down', 'cara muy arriba → baja la cara');
ok(checkFace(faceAt({ ...center, y: center.y + gf.h * 0.25 }), IMG) === 'up', 'cara muy abajo → sube la cara');
const tiny = { x: gf.x + gf.w * 0.35, y: gf.y + gf.h * 0.35, w: gf.w * 0.3, h: gf.h * 0.3 };
ok(checkFace(faceAt(tiny), IMG) === 'closer', 'cara pequeña → acércate');
const big = { x: gf.x - gf.w * 0.1, y: gf.y - gf.h * 0.1, w: gf.w * 1.2, h: gf.h * 1.2 };
ok(checkFace(faceAt(big), IMG) === 'farther', 'cara muy grande → aléjate');
// Foto horizontal (otro celular): la geometría también funciona
const LAND = { width: 4000, height: 3000 };
ok(checkFace([{ frame: toImg(mirrorX(center), 'face', LAND) }], LAND) === 'ok', 'foto horizontal: cara centrada → ok');

console.log(`\n${pass} pasaron, ${fail} fallaron`);
process.exit(fail ? 1 : 0);
