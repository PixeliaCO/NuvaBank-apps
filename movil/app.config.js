// =============================================================
// GlobitiFib · app.config.js — la ÚNICA app de clientes (Android e iPhone)
//
// Un solo código y una sola carpeta, pero DOS proyectos de Expo, uno por
// sistema (decisión de la usuaria, 28 nov 2026). Cada celular instalado recibe
// las actualizaciones automáticas (EAS Update) del proyecto con el que se
// compiló, así que cada sistema sigue publicando en el suyo:
//   android → proyecto globitifib-android (e1f4c57a-…)
//   ios     → proyecto globitifib-ios     (9f61a65f-…)
//
// El sistema sale de GB_PLATFORM (lo ponen los scripts de package.json) o de
// EAS_BUILD_PLATFORM (lo pone EAS Build). Sin ninguno de los dos (p. ej.
// "npx expo start") se usa el proyecto de Android con los dos sistemas, solo
// para desarrollar.
//
// NUNCA publiques ni compiles con "eas …" a mano: usa "npm run actualizar",
// "npm run build:android" o "npm run build:ios", que eligen el proyecto bien.
// =============================================================

const PROJECTS = {
  android: { slug: 'globitifib-android', projectId: 'e1f4c57a-7832-4740-9980-3b0c40dbac9d' },
  ios: { slug: 'globitifib-ios', projectId: '9f61a65f-a96e-4b23-a429-12f0e0ded695' },
};

const CAMERA_ES =
  'GlobitiFib usa la cámara para leer el código QR de un comprobante y para tomar las fotos de tu documento y tu selfie al verificar tu identidad (solo se envían al banco cuando tú lo confirmas).';
const CAMERA_EN =
  "GlobitiFib uses the camera to read a receipt's QR code and to take the photos of your ID and your selfie when you verify your identity (they're only sent to the bank when you confirm).";

function targetPlatform() {
  const p = (process.env.GB_PLATFORM || process.env.EAS_BUILD_PLATFORM || '').trim().toLowerCase();
  if (p && !PROJECTS[p]) throw new Error(`GB_PLATFORM debe ser "android" o "ios" (llegó "${p}").`);
  return p || null;
}

// Con un sistema elegido, la configuración lleva SOLO la sección de ese
// sistema: queda idéntica a la que tenían android/app.json e ios/app.json.
module.exports = () => {
  const target = targetPlatform();
  const project = PROJECTS[target || 'android'];

  return {
    name: 'GlobitiFib',
    slug: project.slug,
    version: '1.0.0',
    platforms: target ? [target] : ['android', 'ios'],
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: 'globitifib',
    userInterfaceStyle: 'light',
    ...(target !== "ios" ? { android: {
      package: 'com.globitifib.app',
      versionCode: 4,
      adaptiveIcon: {
        backgroundColor: '#0B1A2C',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      softwareKeyboardLayoutMode: 'resize',
      predictiveBackGestureEnabled: false,
      allowBackup: false,
      // SYSTEM_ALERT_WINDOW ("mostrar sobre otras apps") solo sirve en desarrollo;
      // en la versión de Play Store Google podría pedir justificarlo (1 dic 2026).
      blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.SYSTEM_ALERT_WINDOW'],
      permissions: ['android.permission.CAMERA'],
    } } : {}),
    ...(target !== "android" ? { ios: {
      bundleIdentifier: 'com.globitifib.app',
      supportsTablet: false,
      infoPlist: { CFBundleAllowMixedLocalizations: true },
    } } : {}),
    plugins: [
      'expo-router',
      ['expo-splash-screen', { backgroundColor: '#0B1A2C', image: './assets/images/splash-icon.png', imageWidth: 96 }],
      'expo-secure-store',
      'expo-localization',
      '@react-native-community/datetimepicker',
      'expo-font',
      'expo-sharing',
      [
        'expo-camera',
        {
          // Android no traduce este texto: va en los dos idiomas. iPhone lo
          // traduce con languages/*.json (locales, abajo).
          cameraPermission: target === 'ios' ? CAMERA_ES : `${CAMERA_ES} / ${CAMERA_EN}`,
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
    ],
    experiments: { typedRoutes: false, reactCompiler: true, tsconfigPaths: false },
    // Textos de los permisos de iPhone en español e inglés.
    ...(target === 'ios' ? { locales: { es: './languages/es.json', en: './languages/en.json' } } : {}),
    extra: {
      router: { asyncRoutes: { web: true } },
      eas: { projectId: project.projectId },
    },
    owner: 'alejandra18murcia',
    runtimeVersion: 'exposdk:58.0.0',
    updates: { url: `https://u.expo.dev/${project.projectId}` },
  };
};
