// Tipos mínimos de la librería "qrcode" (no trae los suyos). Solo lo que usa qrMatrix.ts.
declare module 'qrcode' {
  type Modules = { size: number; get(row: number, col: number): number | boolean };
  const QRCode: { create(text: string, opts?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }): { modules: Modules } };
  export default QRCode;
}
