// =============================================================
// GlobitiFib · components/AccountStateBanner.tsx  (seguridad y bloqueos, migración 55)
// Aviso de Inicio cuando la cuenta NO puede operar:
//  - restringida: ve saldo e historial, no opera (p. ej. crédito en mora);
//  - en revisión: identidad por verificar;
//  - bloqueo temporal: intentos fallidos (con la hora en que vence).
// 'bloqueada' no llega aquí: la app muestra la pantalla de bloqueo (BlockedScreen).
// El servidor es el que manda: este aviso solo explica por qué se rechazan las operaciones.
// =============================================================

import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import * as api from '../lib/api';
import { formatDateTime } from '../lib/accounts/dates';
import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, fonts, radius, spacing } from '../theme';
import Icon from './Icon';
import Button from './Button';

export default function AccountStateBanner({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [st, setSt] = useState<api.AccountState | null>(null);
  useEffect(() => {
    let alive = true;
    api.getMyAccountState().then((s) => { if (alive) setSt(s); }).catch(() => {});
    return () => { alive = false; };
  }, [refreshKey]);
  if (!st || st.state === 'activa' || st.state === 'bloqueada') return null;

  const reason = lang === 'en' ? st.reasonEn : st.reasonEs;
  const body = st.state === 'bloqueo_temporal' && st.lockedUntil
    ? t('security.tempBody', { time: formatDateTime(st.lockedUntil, lang) })
    : t(`security.${st.state === 'restringida' ? 'restrictedBody' : 'reviewBody'}`);
  return (
    <View style={styles.box} accessible accessibilityRole="text">
      <View style={styles.icon} importantForAccessibility="no-hide-descendants"><Icon name={st.state === 'en_revision' ? 'id' : 'alert'} color={colors.outText} size={24} /></View>
      <View style={styles.body}>
        <Text style={styles.title}>{t(`security.title.${st.state}`)}</Text>
        <Text style={styles.text}>{body}</Text>
        {reason ? <Text style={styles.reason}>{t('security.reason', { reason })}</Text> : null}
        {st.state === 'en_revision' ? (
          <Button label={t('security.verifyNow')} variant="secondary"
            onPress={() => { touchActivity(); router.push('/verificar-identidad'); }} />
        ) : st.state === 'restringida' ? (
          <Button label={t('security.contact')} variant="secondary"
            onPress={() => { touchActivity(); router.push({ pathname: '/contactar', params: { tipo: 'pqr' } }); }} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row', gap: spacing.md, backgroundColor: colors.outBg, borderColor: colors.outBorder, borderWidth: 1.5,
    borderLeftWidth: 6, borderRadius: radius.lg, padding: spacing.lg, marginBottom: spacing.lg,
  },
  icon: { paddingTop: 2 },
  body: { flex: 1, gap: spacing.xs },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.outText },
  text: { fontSize: font.small, fontFamily: fonts.regular, color: colors.text, lineHeight: 20 },
  reason: { fontSize: font.tiny, fontFamily: fonts.semibold, color: colors.muted, marginBottom: spacing.xs },
});
