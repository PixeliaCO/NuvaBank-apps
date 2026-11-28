// =============================================================
// GlobitiFib · components/AppScreen.tsx
// Contenedor de las pantallas INTERNAS (con sesión), estilo GlobitiFib:
// encabezado azul noche con el arco decorativo y esquinas inferiores
// redondeadas; "Atrás" como botón cuadrado translúcido con el nombre de la
// sección al lado; título grande y subtítulo; fondo crema; "jalar para
// actualizar" opcional y zonas seguras.
//  - `hero` reemplaza todo el contenido del encabezado (Inicio).
//  - `heroExtra` se dibuja debajo del título dentro del encabezado.
//  - `overlap`: la primera tarjeta del contenido se monta sobre el encabezado.
// =============================================================

import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useI18n } from '../lib/i18n';
import { colors, fonts, spacing, TOUCH_MIN } from '../theme';
import { NavyArc } from './Gold';
import Icon from './Icon';

type Props = {
  children: ReactNode;
  /** Título visible de la pantalla (encabezado para el lector de pantalla) */
  title?: string;
  /** Texto bajo el título, dentro del encabezado */
  subtitle?: string;
  /** Nombre corto de la sección junto a "Atrás" (p. ej. "Transferir") */
  section?: string;
  /** Muestra "Atrás" (pantallas apiladas fuera de las pestañas) */
  onBack?: () => void;
  /** Elemento a la derecha de la barra superior */
  right?: ReactNode;
  /** Contenido propio del encabezado (reemplaza título y barra) */
  hero?: ReactNode;
  /** Contenido extra bajo el título, dentro del encabezado */
  heroExtra?: ReactNode;
  /** La primera tarjeta se sube sobre el encabezado */
  overlap?: boolean;
  /** "Jalar para actualizar" */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** true dentro de las pestañas (la barra de pestañas ocupa el borde inferior) */
  inTabs?: boolean;
};

export const OVERLAP = 64;

export default function AppScreen({
  children, title, subtitle, section, onBack, right, hero, heroExtra, overlap = false,
  refreshing = false, onRefresh, inTabs = false,
}: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  return (
    <SafeAreaView style={styles.safe} edges={inTabs ? ['left', 'right'] : ['bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[styles.scroll, inTabs && styles.scrollTabs]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          refreshControl={onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[colors.primary]}
              tintColor={colors.goldLight}
              progressViewOffset={insets.top}
              title={refreshing ? t('common.loading') : undefined}
              accessibilityLabel={t('home.pullToRefresh')}
            />
          ) : undefined}
        >
          <View style={[styles.hero, { paddingTop: insets.top + spacing.lg }, overlap && styles.heroOverlap]}>
            <NavyArc />
            {hero ?? (
              <>
                {onBack || right || section ? (
                  <View style={styles.bar}>
                    {onBack ? (
                      <Pressable
                        onPress={onBack}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.back')}
                        hitSlop={6}
                        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
                      >
                        <Icon name="back" color={colors.onNavy} size={22} strokeWidth={2.2} />
                      </Pressable>
                    ) : null}
                    <Text style={styles.section} numberOfLines={1}>{section ?? ''}</Text>
                    {right ?? null}
                  </View>
                ) : null}
                {title ? (
                  <Text style={[styles.title, !!onBack && styles.titleStacked]} accessibilityRole="header">
                    {title}
                  </Text>
                ) : null}
                {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
                {heroExtra ? <View style={styles.heroExtra}>{heroExtra}</View> : null}
              </>
            )}
          </View>
          <View style={[styles.content, overlap && styles.contentOverlap]}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: spacing.xxl * 2 },
  // La barra de pestañas flota encima del contenido
  scrollTabs: { paddingBottom: 130 },
  hero: {
    backgroundColor: colors.primary, paddingHorizontal: 20, paddingBottom: 28,
    borderBottomLeftRadius: 34, borderBottomRightRadius: 34, overflow: 'hidden',
  },
  heroOverlap: { paddingBottom: 28 + OVERLAP },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH_MIN, marginBottom: spacing.md },
  back: {
    width: TOUCH_MIN, height: TOUCH_MIN, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pressed: { opacity: 0.6 },
  section: { flex: 1, fontSize: 17, fontFamily: fonts.bold, color: colors.onNavyMuted },
  title: { fontSize: 34, lineHeight: 40, fontFamily: fonts.heavy, color: colors.onNavy, letterSpacing: -0.8, marginTop: spacing.sm },
  titleStacked: { fontSize: 28, lineHeight: 34, marginTop: 0 },
  subtitle: { fontSize: 15, lineHeight: 21, fontFamily: fonts.regular, color: colors.onNavyMuted, marginTop: spacing.sm },
  heroExtra: { marginTop: spacing.lg },
  content: { paddingHorizontal: 20, paddingTop: 20, flexGrow: 1 },
  contentOverlap: { marginTop: -OVERLAP, paddingTop: 0 },
});
