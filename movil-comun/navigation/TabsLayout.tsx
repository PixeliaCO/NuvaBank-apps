// =============================================================
// GlobitiFib · navigation/TabsLayout.tsx  (Paso 6)
// Barra de pestañas inferior de la app con sesión: Inicio, Cuentas y
// Perfil. Cada app la re-exporta desde app/(tabs)/_layout.tsx. Las rutas
// de acceso (bienvenida, registro, recuperar, términos) siguen fuera, en
// el Stack de RootLayout, protegidas con Stack.Protected.
//
// Contraste (WCAG AA): pestaña activa #0950A8 (7,3:1 sobre blanco) e
// inactiva #556070 (6,4:1). Área táctil de 56 de alto.
// =============================================================

import { Tabs } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import TabIcon from '../components/TabIcon';
import { useBank } from '../lib/bank/BankProvider';
import BlockedScreen from '../screens/BlockedScreen';
import { useI18n } from '../lib/i18n';
import { colors, fonts } from '../theme';

// IMPORTANTE (corrección del "Maximum update depth exceeded"):
// - Inicio es la ruta "index" del grupo ((tabs)/index, dirección "/"): sin un
//   index, al iniciar sesión las pestañas no se dibujan.
// - expo-router ordena las rutas: primero index y luego por LARGO del nombre.
//   Los archivos son index → cuentas (7) → mi-perfil (9), el mismo orden de la
//   barra. Si se agrega o renombra una pestaña, mantener ese orden.
// - NO usar initialRouteName ni unstable_settings: no lo corrigen.
// Probado con expo-router/testing-library: sin sesión, arranque con sesión,
// iniciar sesión, cerrar sesión y volver a entrar.

export default function TabsLayout() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const bank = useBank();
  // Migración 52: usuario BLOQUEADO → solo su bloqueo, sus solicitudes y "Contactar a GlobitiFib"
  if (bank.status === 'blocked') return <BlockedScreen />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
        // Barra blanca con esquinas superiores redondeadas (estilo GlobitiFib)
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopWidth: 0,
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          height: 74 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 10,
          position: 'absolute',
          shadowColor: '#0B1A2C', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: -4 },
          elevation: 12,
        },
        tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: 12, marginTop: 4 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          tabBarAccessibilityLabel: t('tabs.home'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="home" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="cuentas"
        options={{
          title: t('tabs.accounts'),
          tabBarAccessibilityLabel: t('tabs.accounts'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="accounts" color={color} focused={focused} />,
        }}
      />
      {/* Paso 8.5: "Créditos" entre Cuentas y Perfil. El archivo "creditos" (8 letras)
          queda entre "cuentas" (7) y "mi-perfil" (9): mismo orden que la barra. */}
      <Tabs.Screen
        name="creditos"
        options={{
          title: t('tabs.loans'),
          tabBarAccessibilityLabel: t('tabs.loans'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="loans" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="mi-perfil"
        options={{
          title: t('tabs.profile'),
          tabBarAccessibilityLabel: t('tabs.profile'),
          tabBarIcon: ({ color, focused }) => <TabIcon name="profile" color={color} focused={focused} />,
        }}
      />
    </Tabs>
  );
}
