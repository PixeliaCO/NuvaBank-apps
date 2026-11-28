// =============================================================
// GlobitiFib · screens/AccountsScreen.tsx  (pestaña "/cuentas", Paso 6)
// Lista de cuentas del cliente, cuántas tiene frente al máximo permitido
// (settings.max_accounts_per_user) y botón para abrir una cuenta nueva.
// El límite lo exige el servidor (open_account); aquí solo se avisa y se
// deshabilita el botón.
// =============================================================

import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import AccountCard from '../components/AccountCard';
import AppScreen from '../components/AppScreen';
import MoneyActions from '../components/MoneyActions';
import Button from '../components/Button';
import CreditCardVisual from '../components/CreditCardVisual';
import Notice from '../components/Notice';
import { EmptyState, ErrorState, LoadingState } from '../components/StateViews';
import { canOpenMore } from '../lib/accounts/core.js';
import { useBank } from '../lib/bank/BankProvider';
import { errorText } from '../lib/errors';
import { useI18n } from '../lib/i18n';
import { colors, font, fonts, spacing } from '../theme';

export default function AccountsScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const bank = useBank();
  const { status, accounts, rules, error } = bank;

  const max = rules?.maxAccounts ?? null;
  const atLimit = !canOpenMore(accounts.length, max);
  const bankClosed = rules?.bankOpen === false;
  const openAccount = () => router.push('/abrir-cuenta');

  return (
    <AppScreen
      inTabs
      title={t('accounts.title')}
      subtitle={status === 'ready'
        ? (max !== null
          ? t('accounts.counter', { count: accounts.length, max })
          : t('accounts.counterNoMax', { count: accounts.length }))
        : undefined}
      overlap={status === 'ready' && accounts.length > 0}
      refreshing={bank.refreshing}
      onRefresh={() => { bank.refresh().catch(() => {}); }}
    >
      {status === 'ready' ? (
        <>
          {error ? <Notice kind="warn" text={t('home.updateError')} /> : null}
          {atLimit && max !== null ? <Notice kind="info" text={t('accounts.limitReached', { max })} /> : null}
          {bankClosed ? <Notice kind="warn" text={t('accounts.bankClosed')} /> : null}

          {accounts.length === 0 ? (
            <EmptyState
              title={t('home.emptyTitle')}
              body={t('home.emptyBody')}
              actionLabel={t('accounts.openAction')}
              actionDisabled={atLimit || bankClosed}
              onAction={openAccount}
            />
          ) : (
            <>
              {/* La primera cuenta (la principal) va en dorado, como en el diseño GlobitiFib */}
              {accounts.map((a, i) => (
                <View key={a.id}>
                  <AccountCard
                    account={a}
                    variant={i === 0 ? 'gold' : 'white'}
                    onPress={() => router.push({ pathname: '/cuenta/[id]', params: { id: a.id } })}
                  />
                  {i === 0 ? <MoneyActions /> : null}
                </View>
              ))}
              <View style={styles.action}>
                {/* V2.22.0 (42): la tarjeta de crédito no es una cuenta (no suma al saldo total) */}
                <CreditCardVisual compact />
              </View>
              {/* Abrir cuenta nueva: botón punteado */}
              <Pressable
                onPress={atLimit || bankClosed ? undefined : openAccount}
                accessibilityRole="button"
                accessibilityLabel={t('accounts.openAction')}
                accessibilityState={{ disabled: atLimit || bankClosed }}
                accessibilityHint={atLimit && max !== null ? t('accounts.limitReached', { max }) : undefined}
                style={({ pressed }) => [styles.dashed, (atLimit || bankClosed) && styles.dashedOff, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.dashedText}>+ {t('accounts.openAction')}</Text>
              </Pressable>
            </>
          )}
        </>
      ) : status === 'error' ? (
        <ErrorState message={errorText(error, t)} onRetry={() => { bank.reload().catch(() => {}); }} />
      ) : (
        <LoadingState />
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  dashed: {
    minHeight: 60, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong,
    alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg,
  },
  dashedOff: { opacity: 0.5 },
  dashedText: { fontSize: 18, fontFamily: fonts.bold, color: colors.muted },
  counter: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, marginBottom: spacing.md },
  action: { marginTop: spacing.sm, gap: spacing.md },
});
