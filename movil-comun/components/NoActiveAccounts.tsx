// =============================================================
// GlobitiFib · components/NoActiveAccounts.tsx  (23 nov 2026)
// "No tienes cuentas activas" de Transferir, Enviar a bancos, Retirar y Consignar.
// Además de la acción de la pantalla, trae "Contactar a GlobitiFib": abre /contactar
// (PQR y reclamos) para que el cliente pida ayuda o el desbloqueo.
// =============================================================

import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { spacing } from '../theme';
import Button from './Button';
import { EmptyState } from './StateViews';

type Props = { title: string; body?: string; actionLabel: string; onAction: () => void };

export default function NoActiveAccounts({ title, body, actionLabel, onAction }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <View>
      <EmptyState title={title} body={body} actionLabel={actionLabel} onAction={onAction} />
      <View style={styles.contact}>
        <Button label={t('block.contact')} variant="secondary"
          onPress={() => { touchActivity(); router.push({ pathname: '/contactar', params: { tipo: 'pqr' } }); }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ contact: { marginTop: spacing.md } });
