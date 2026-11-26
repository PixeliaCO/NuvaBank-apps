// =============================================================
// Global Bank · components/StateViews.tsx  (Paso 6)
// Estados comunes de las pantallas internas: cargando, error (con
// reintentar) y vacío. Se anuncian al lector de pantalla.
// =============================================================

import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../theme';
import Button from './Button';
import Notice from './Notice';

/** Indicador de carga centrado. */
export function LoadingState({ label }: { label?: string }) {
  const { t } = useI18n();
  const text = label ?? t('common.loading');
  return (
    <View style={styles.center} accessible accessibilityLabel={text} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={colors.action} />
      <Text style={styles.muted}>{text}</Text>
    </View>
  );
}

/** Error con botón "Reintentar". */
export function ErrorState({ message, onRetry, busy = false }: { message: string; onRetry: () => void; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <View style={styles.block}>
      <Notice kind="error" text={message} />
      <Button label={t('common.retry')} loadingLabel={t('common.loading')} loading={busy} variant="secondary" onPress={onRetry} />
    </View>
  );
}

/** Estado vacío: título, texto y una acción opcional. */
export function EmptyState({
  title, body, actionLabel, onAction, actionDisabled = false,
}: { title: string; body?: string; actionLabel?: string; onAction?: () => void; actionDisabled?: boolean }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle} accessibilityRole="header">{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {actionLabel && onAction ? (
        <View style={styles.emptyAction}>
          <Button label={actionLabel} onPress={onAction} disabled={actionDisabled} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: spacing.xxl * 1.5, alignItems: 'center', gap: spacing.md },
  muted: { color: colors.muted, fontSize: font.small, fontFamily: fonts.regular },
  block: { paddingVertical: spacing.lg },
  empty: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.xl, alignItems: 'stretch',
  },
  emptyTitle: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' },
  emptyBody: {
    fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, textAlign: 'center',
    marginTop: spacing.sm, lineHeight: 20,
  },
  emptyAction: { marginTop: spacing.lg },
});
