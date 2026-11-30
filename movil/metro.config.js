// =============================================================
// GlobitiFib · metro.config.js (app de clientes: Android e iPhone)
// Metro (el empaquetador de Expo) debe ver, además de esta carpeta,
// el código común de las apps (../movil-comun) y las reglas puras
// (../shared):
//  - watchFolders: Metro vigila y empaqueta esas carpetas.
//  - nodeModulesPaths: sus dependencias (react, react-native, expo-*,
//    supabase-js…) se resuelven SIEMPRE desde el node_modules de esta app,
//    para que haya una sola copia de cada librería.
//  - Alias @comun/* y @shared/*: se resuelven aquí a mano. (En app.json está
//    "tsconfigPaths": false porque tsconfig.json tiene además un comodín "*"
//    que solo sirve para que TypeScript encuentre los tipos desde ../movil-comun.)
// =============================================================
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const comun = path.resolve(projectRoot, '../movil-comun');
const shared = path.resolve(projectRoot, '../shared');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [...new Set([...(config.watchFolders ?? []), comun, shared])];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

// Alias: "@comun/x" → ../movil-comun/x · "@shared/x" → ../shared/x
const ALIASES = { '@comun/': comun, '@shared/': shared };
const previousResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  for (const [prefix, dir] of Object.entries(ALIASES)) {
    if (moduleName.startsWith(prefix)) {
      const target = path.join(dir, moduleName.slice(prefix.length));
      return context.resolveRequest(context, target, platform);
    }
  }
  return previousResolve
    ? previousResolve(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
