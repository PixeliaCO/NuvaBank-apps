// =============================================================
// GlobitiFib · theme (apps de clientes)
// Identidad GlobitiFib (21 nov 2026, rediseño pedido por la clienta a partir
// de sus capturas): azul noche #0B1A2C, dorado (degradado #EED3A0 → #C9A26A)
// y fondo crema #F5F1EA, con tarjetas blancas de esquinas muy redondeadas.
// Los NOMBRES de los tokens se conservan (primary, action, in, out…) para que
// todas las pantallas tomen la nueva identidad sin reescribirlas.
//
// Contraste (WCAG AA, calculado): #0B1A2C sobre crema 16:1; dorado oscuro
// de texto #7A5A1E sobre blanco 6,4:1; verde #17694A 6,3:1; rojo #A3391F
// 6,2:1; muted #5C6573 5,6:1. Sobre el azul noche: crema #F5EEDF 15:1,
// dorado claro #E8CB93 10:1, gris #A9B3C2 7,9:1.
// =============================================================

// Tipografía Plus Jakarta Sans (Google Fonts, licencia libre SIL OFL),
// cargada en navigation/RootLayout. En React Native cada peso es una familia
// distinta: se usa fontFamily SIN fontWeight.
export const fonts = {
  light: 'PlusJakartaSans_400Regular',
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  heavy: 'PlusJakartaSans_800ExtraBold', // títulos grandes y saldos
} as const;

// Tamaños de las pantallas de acceso, en puntos.
export const entryType = {
  guide: 15,
  show: 15,
  option: 16,
  note: 13,
  input: 17,
  button: 17,
  forgot: 16,
  link: 16,
  dots: 20,
  legal: 13,
  brand: 22,
} as const;

// Paleta de las pantallas oscuras de acceso (entrada e inscripción): azul
// noche con detalles dorados.
export const entry = {
  topBg: '#0B1A2C',
  action: '#D9B77E',        // botón principal (texto azul noche encima: 9,6:1)
  actionPressed: '#C9A26A',
  panel: '#12243A',         // recuadro del formulario
  bottomBg: '#07121F',      // fondo inferior (un poco más oscuro que el encabezado)
  link: '#E8CB93',          // enlaces y "Mostrar"
  info: '#A9B3C2',          // textos informativos y pie
  option: '#F5EEDF',        // etiquetas de las casillas
  white: '#FFFFFF',
  line: '#4A5D78',          // líneas y bordes de casillas (3,1:1 sobre el panel)
  panelBorder: '#22374F',
  error: '#FFA08A',
  header: '#0B1A2C',
} as const;

// Tamaños del registro por pasos
export const registerType = {
  stepTitle: 18,
  cancel: 16,
  subtitle: 26,
  help: 15,
  bullet: 14,
} as const;

export const colors = {
  primary: '#0B1A2C',      // azul noche de la marca (encabezados, botón principal oscuro)
  primary700: '#0B1A2C',
  primary50: '#EEF1F5',
  navy2: '#16283E',        // azul noche un poco más claro (botones sobre el encabezado)
  action: '#0B1A2C',       // acciones (azul noche; blanco encima 17:1)
  action700: '#7A5A1E',    // texto de enlaces y acciones secundarias (dorado oscuro)
  logoAccent: '#E8CB93',
  gold: '#D9B77E',
  goldLight: '#EED3A0',
  goldDark: '#C9A26A',
  goldText: '#7A5A1E',
  goldBg: '#F6EBD6',
  onNavy: '#F5EEDF',       // texto claro sobre azul noche
  onNavyMuted: '#A9B3C2',
  in: '#1E8A5F',
  inText: '#17694A',
  inBg: '#E2F4EC',
  inBorder: '#BFE5D3',
  out: '#C4532F',
  outText: '#A3391F',
  outBg: '#FBE9E2',
  outBorder: '#F2C7B8',
  warnText: '#7A5A1E',
  warnBg: '#FBF1DD',
  warnBorder: '#E9CE96',
  bg: '#F5F1EA',           // fondo crema
  surface: '#FFFFFF',
  surface2: '#FAF7F2',     // casillas
  text: '#0B1A2C',
  muted: '#5C6573',
  border: '#EDE5D8',
  borderStrong: '#B9AC97', // borde de los campos (3:1 con el crema)
  white: '#FFFFFF',
} as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 22, xl: 28, pill: 999 } as const;

// Sombra suave de las tarjetas blancas
export const shadow = {
  shadowColor: '#0B1A2C',
  shadowOpacity: 0.06,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 2,
} as const;

// Tamaño táctil mínimo (Apple pide 44 pt; Android, 48 dp): se usa 48
export const TOUCH_MIN = 48;

export const font = {
  title: 26,
  subtitle: 18,
  body: 16,
  small: 14,
  tiny: 13,
} as const;
