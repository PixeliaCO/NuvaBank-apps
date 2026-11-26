// =============================================================
// Global Bank · components/LogoutButton.tsx  (Paso 6)
// Botón "Cerrar sesión" con confirmación (diálogo nativo). Se usa en:
//  - Inicio, arriba a la derecha (compact): siempre visible, aunque los
//    datos estén cargando o haya error;
//  - Perfil, al final (botón grande).
// Al confirmar llama signOut() del SessionProvider: borra la sesión cifrada
// y Stack.Protected (RootLayout) lleva a la pantalla de entrada (/ingresar).
// =============================================================

import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text } from 'react-native';

import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session/SessionProvider';
import { colors, font, fonts, radius, spacing, TOUCH_MIN } from '../theme';
import Button from './Button';

export default function LogoutButton({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const { signOut, setNotice } = useSession();
  const [leaving, setLeaving] = useState(false);

  const confirmLogout = () => {
    if (leaving) return;
    Alert.alert(
      t('profile.logoutTitle'),
      t('profile.logoutBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('home.logout'),
          style: 'destructive',
          onPress: () => {
            setLeaving(true);
            setNotice(null);
            signOut().catch(() => {}).finally(() => setLeaving(false));
          },
        },
      ],
      { cancelable: true },
    );
  };

  if (!compact) {
    return (
      <Button
        label={t('home.logout')}
        loadingLabel={t('home.loggingOut')}
        loading={leaving}
        variant="danger"
        onPress={confirmLogout}
      />
    );
  }

  return (
    <Pressable
      onPress={confirmLogout}
      disabled={leaving}
      accessibilityRole="button"
      accessibilityLabel={leaving ? t('home.loggingOut') : t('home.logout')}
      accessibilityState={{ disabled: leaving, busy: leaving }}
      hitSlop={6}
      style={({ pressed }) => [styles.compact, pressed && styles.pressed]}
    >
      {leaving ? <ActivityIndicator size="small" color={colors.onNavy} /> : null}
      <Text style={styles.compactText}>{leaving ? t('home.loggingOut') : t('home.logoutShort')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Área táctil mínima (TOUCH_MIN) y texto #0950A8 sobre blanco (7,3:1)
  compact: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: spacing.lg, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.08)',
  },
  compactText: { fontSize: font.body, fontFamily: fonts.bold, color: colors.onNavy },
  pressed: { opacity: 0.6 },
});
