// =============================================================
// Global Bank · screens/accounts/CloseAccountBox.tsx  (V2.13.0 · 33, A3)
// "Cerrar esta cuenta", como en un banco real:
//  - Si tiene saldo, pasa a OTRA cuenta propia ACTIVA de la MISMA moneda (la
//    elige el cliente); si era la principal, esa queda como principal.
//  - Se cancelan sus códigos de retiro y referencias vigentes.
//  - No se cierra la única cuenta abierta ni una con un crédito vigente o en
//    trámite (lo dice el servidor con su mensaje).
//  - Confirmación con diálogo nativo; el motivo es opcional (5 a 300).
// La cuenta cerrada se sigue viendo (con sus movimientos) pero ya no opera.
// =============================================================

import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import Button from '../../components/Button';
import ChoiceGroup from '../../components/ChoiceGroup';
import Notice from '../../components/Notice';
import TextField from '../../components/TextField';
import { formatMoney, maskNumber } from '../../lib/accounts/core.js';
import { accountName } from '../../lib/accounts/labels';
import * as api from '../../lib/api';
import { useBank } from '../../lib/bank/BankProvider';
import { errorText } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../../theme';

export default function CloseAccountBox({ account }: { account: api.Account }) {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const [open, setOpen] = useState(false);
  const [toId, setToId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [formError, setFormError] = useState('');
  const lock = useRef(false);

  const balance = account.balanceCents ?? 0;
  // Cuentas que pueden recibir el saldo: propias, activas, de la misma moneda
  const targets = bank.accounts.filter((a) => a.id !== account.id && a.status === 'activa' && a.currency === account.currency);
  const otherOpen = bank.accounts.filter((a) => a.id !== account.id && a.status === 'activa').length;

  const close = () => {
    if (lock.current) return;
    setError(null);
    setFormError('');
    if (balance > 0 && !targets.some((a) => a.id === toId)) { setFormError(t('accounts.closeChooseTarget')); return; }
    const r = reason.trim();
    if (r && ([...r].length < 5 || [...r].length > 300)) { setFormError(t('errors.reasonLength')); return; }
    const target = targets.find((a) => a.id === toId);
    Alert.alert(
      t('accounts.closeConfirmTitle'),
      balance > 0 && target
        ? t('accounts.closeConfirmBodyMove', { amount: formatMoney(balance, account.currency), to: `${accountName(target, t)} ${maskNumber(target.number)}` })
        : t('accounts.closeConfirmBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('accounts.closeConfirm'),
          style: 'destructive',
          onPress: () => {
            lock.current = true;
            setBusy(true);
            api.closeAccount({ accountId: account.id, toAccountId: balance > 0 ? toId : null, reason: r || null })
              .then((res) => {
                bank.refreshSilently().catch(() => {});
                setOpen(false);
                // Con saldo trasladado, se abre el comprobante del traslado
                if (res.receiptCode) router.push({ pathname: '/comprobante/[code]', params: { code: res.receiptCode, nuevo: '1' } });
              })
              .catch(async (err) => {
                if (await bank.handleError(err)) return;
                setError(err);
              })
              .finally(() => { lock.current = false; setBusy(false); });
          },
        },
      ],
    );
  };

  if (!open) {
    return (
      <View style={styles.box}>
        <Text style={styles.title} accessibilityRole="header">{t('accounts.closeTitle')}</Text>
        <Text style={styles.text}>{otherOpen === 0 ? t('accounts.closeOnlyAccount') : t('accounts.closeIntro')}</Text>
        {otherOpen > 0 ? <Button label={t('accounts.closeStart')} variant="secondary" onPress={() => setOpen(true)} /> : null}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title} accessibilityRole="header">{t('accounts.closeTitle')}</Text>
      {balance > 0 ? (
        targets.length > 0 ? (
          <ChoiceGroup
            label={t('accounts.closeTargetLabel', { amount: formatMoney(balance, account.currency) })}
            value={toId}
            onChange={(v) => { if (!busy) { setToId(v); setFormError(''); } }}
            options={targets.map((a) => ({
              value: a.id,
              label: `${accountName(a, t)} ${maskNumber(a.number)}`,
              description: t('money.availableBalance', { amount: formatMoney(a.balanceCents, a.currency) }),
              disabled: busy,
            }))}
          />
        ) : (
          <Notice kind="warn" text={t('accounts.closeNoTarget', { currency: account.currency })} />
        )
      ) : (
        <Text style={styles.text}>{t('accounts.closeNoBalance')}</Text>
      )}
      <TextField
        label={t('accounts.closeReason')}
        optional
        value={reason}
        onChangeText={setReason}
        maxLength={320}
        autoCapitalize="sentences"
        editable={!busy}
      />
      <Notice kind="info" text={t('accounts.closeNote')} />
      {formError ? <Notice kind="error" text={formError} /> : null}
      {error ? <Notice kind="error" text={errorText(error, t)} /> : null}
      <View style={styles.actions}>
        <Button
          label={t('accounts.closeSubmit')}
          loadingLabel={t('accounts.closing')}
          loading={busy}
          variant="primary"
          disabled={balance > 0 && targets.length === 0}
          onPress={close}
        />
        <Button label={t('common.cancel')} variant="secondary" disabled={busy} onPress={() => { setOpen(false); setError(null); setFormError(''); }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg, gap: spacing.sm,
  },
  title: { fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  text: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, lineHeight: 20 },
  actions: { gap: spacing.md, marginTop: spacing.sm },
});
