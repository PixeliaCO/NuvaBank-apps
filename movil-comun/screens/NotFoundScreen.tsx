// =============================================================
// Global Bank · screens/NotFoundScreen.tsx  (ruta "+not-found")
// Cualquier ruta desconocida (p. ej. un enlace viejo) vuelve al inicio;
// las rutas protegidas deciden a qué pantalla corresponde.
// =============================================================

import { Redirect } from 'expo-router';

export default function NotFoundScreen() {
  return <Redirect href="/" />;
}
