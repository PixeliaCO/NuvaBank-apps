// =============================================================
// GlobitiFib · screens/ProfileScreen.tsx  (pestaña "/mi-perfil", Paso 6)
// Datos básicos del cliente (nombre, usuario, tipo de registro), idioma,
// enlaces a términos y accesibilidad, y "Cerrar sesión" con confirmación
// (diálogo nativo). El nombre lo cambia solo el administrador (V2.5.0 · 25,
// A1); se muestra esa nota. V2.15.0 (35): "Mis datos" (/mis-datos) para el
// contacto, el perfil financiero y la empresa; V2.12.0 (32): "Cambiar de país".
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import AppScreen from '../components/AppScreen';
import LanguageSwitch from '../components/LanguageSwitch';
import LogoutButton from '../components/LogoutButton';
import { ErrorState, LoadingState } from '../components/StateViews';
import { useBank } from '../lib/bank/BankProvider';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { useKyc } from '../lib/kyc/useKyc';
import { colors, font, fonts, radius, spacing, TOUCH_MIN, shadow } from '../theme';
import { GoldFill } from '../components/Gold';
import Icon, { type IconName } from '../components/Icon';

export default function ProfileScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  // Migración 51: verificación de identidad (estado al lado del enlace)
  const { kyc } = useKyc(true);
  const { status, profile } = bank;

  const profileTypeLabel = profile?.profileType === 'business'
    ? t('profileTypes.business.label')
    : profile?.profileType === 'both' ? t('profileTypes.both.label') : t('profileTypes.personal.label');

  return (
    <AppScreen
      inTabs
      title={t('profile.title')}
      heroExtra={profile ? (
        <View style={styles.who}>
          <View style={styles.avatar}>
            <GoldFill arc={false} />
            <Text style={styles.avatarText}>{initials(profile.fullName)}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.whoName} numberOfLines={2}>{profile.fullName}</Text>
            <Text style={styles.whoMeta} numberOfLines={1}>
              {[profile.username ? `@${profile.username}` : '', profileTypeLabel].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
      ) : undefined}
      refreshing={bank.refreshing} onRefresh={() => { bank.refresh().catch(() => {}); }}>
      {status === 'ready' && profile ? (
        <>
          <View style={styles.box}>
            <Row label={t('profile.name')} value={profile.fullName} />
            <Row label={t('profile.username')} value={profile.username || t('profile.usernameMissing')} />
            <Row label={t('profile.profileType')} value={profileTypeLabel} last />
          </View>
          {/* A1: el nombre solo lo cambia el administrador */}
          <Text style={styles.nameNote}>{t('profile.nameNote')}</Text>

          <View style={[styles.box, styles.langBox]}>
            <Text style={styles.boxTitle} accessibilityRole="header">{t('profile.language')}</Text>
            <LanguageSwitch />
          </View>

          <View style={styles.box}>
            {/* Migración 51: verificación de identidad (fotos del documento y selfie) */}
            {kyc ? (
              <LinkRow icon="shield" tone="gold" label={`${t('kyc.title')} · ${t(`kyc.status.${kyc.status}`)}`} onPress={() => router.push('/verificar-identidad')} />
            ) : null}
            {/* V2.7.0: reclamos radicados desde los comprobantes */}
            <LinkRow icon="chat" tone="red" label={t('claims.myClaims')} onPress={() => router.push('/reclamos')} />
            {/* V2.15.0 (35): el cliente actualiza su contacto y perfil financiero */}
            <LinkRow icon="user" tone="navy" label={t('details.open')} onPress={() => router.push('/mis-datos')} />
            {/* Migración 61: cambiar la contraseña (pide la actual) */}
            <LinkRow icon="lock" tone="gold" label={t('changePassword.open')} onPress={() => router.push('/cambiar-contrasena')} />
            {/* V2.12.0 (32): cambio de país (lo revisa el banco) */}
            <LinkRow icon="globe" tone="green" label={t('country.open')} onPress={() => router.push('/cambiar-pais')} />
            <LinkRow icon="doc" tone="gold" label={t('entry.termsOfUse')} onPress={() => router.push('/terminos')} />
            <LinkRow icon="access" tone="navy" label={t('entry.accessibility')} onPress={() => router.push('/accesibilidad')} />
            {/* Migración 69: eliminar la cuenta (lo exigen Google Play y el App Store) */}
            <LinkRow icon="trash" tone="red" label={t('deleteAccount.open')} onPress={() => router.push('/eliminar-cuenta')} last />
          </View>

          <LogoutButton />
          <Text style={styles.note}>{t('home.autoLogout')}</Text>
        </>
      ) : status === 'error' ? (
        <>
          <ErrorState message={errorText(bank.error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />
          {/* Aunque no carguen los datos, siempre se puede cerrar la sesión */}
          <LogoutButton />
        </>
      ) : (
        <>
          <LoadingState />
          <LogoutButton />
        </>
      )}
    </AppScreen>
  );
}

function Row({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, last && styles.rowLast]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const TONES = {
  gold: { backgroundColor: colors.goldBg, fg: colors.goldText },
  red: { backgroundColor: colors.outBg, fg: colors.outText },
  navy: { backgroundColor: colors.primary50, fg: colors.text },
  green: { backgroundColor: colors.inBg, fg: colors.inText },
} as const;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function LinkRow({ label, onPress, last = false, icon, tone = 'navy' }: {
  label: string; onPress: () => void; last?: boolean; icon: IconName; tone?: keyof typeof TONES;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.link, last && styles.rowLast, pressed && styles.pressed]}
    >
      <View style={[styles.linkIcon, { backgroundColor: TONES[tone].backgroundColor }]}>
        <Icon name={icon} color={TONES[tone].fg} size={22} />
      </View>
      <Text style={styles.linkText}>{label}</Text>
      <Icon name="chevron" color={colors.muted} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  who: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  avatar: { width: 76, height: 76, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 28, fontFamily: fonts.heavy, color: colors.primary },
  whoName: { fontSize: 24, fontFamily: fonts.heavy, color: colors.onNavy, letterSpacing: -0.4 },
  whoMeta: { fontSize: 15, fontFamily: fonts.regular, color: colors.onNavyMuted, marginTop: 2 },
  box: {
    backgroundColor: colors.surface, borderRadius: radius.xl,
    paddingHorizontal: 20, paddingVertical: spacing.sm, marginBottom: spacing.lg, ...shadow,
  },
  langBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md },
  boxTitle: { fontSize: 18, fontFamily: fonts.bold, color: colors.text, paddingVertical: spacing.sm },
  row: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowLast: { borderBottomWidth: 0 },
  rowLabel: { fontSize: 15, fontFamily: fonts.regular, color: colors.muted },
  rowValue: { fontSize: 18, fontFamily: fonts.medium, color: colors.text, marginTop: 2 },
  link: {
    minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: spacing.lg,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  linkText: { flex: 1, fontSize: 17, fontFamily: fonts.semibold, color: colors.text },
  linkIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 24, color: colors.muted },
  pressed: { opacity: 0.6 },
  nameNote: {
    fontSize: font.small, fontFamily: fonts.regular, color: colors.muted,
    marginTop: -spacing.sm, marginBottom: spacing.lg, paddingHorizontal: spacing.xs,
  },
  note: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, textAlign: 'center', marginTop: spacing.md },
});
