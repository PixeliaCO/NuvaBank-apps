// =============================================================
// Global Bank · screens/money/MoneyParts.tsx  (Paso 7)
// Piezas comunes de Transferir, Consignar y Retirar:
//  - SourcePicker: elegir la cuenta de origen (solo cuentas propias ACTIVAS;
//    el servidor igual rechaza una bloqueada);
//  - AmountInput: monto en la moneda de la cuenta (V2.9.0 · 29): COP en pesos
//    enteros y USD con hasta dos decimales, con los separadores del idioma;
//    un monto PEGADO con centavos o con letras se rechaza (no se adivina);
//  - DescriptionInput: descripción opcional (máximo 160, como el servidor);
//  - Summary / SummaryRow: resumen de la confirmación;
//  - pickInitialSource: cuenta elegida al abrir la pantalla.
// =============================================================

import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import ChoiceGroup from '../../components/ChoiceGroup';
import TextField from '../../components/TextField';
import {
  amountInputChange, charCount, DESCRIPTION_MAX, formatAmountInput, formatMoney, maskNumber,
} from '../../lib/accounts/core.js';
import { accountName } from '../../lib/accounts/labels';
import type { Account } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { colors, font, fonts, radius, spacing } from '../../theme';

/** Cuentas desde las que se puede operar (propias y activas). */
export function activeAccounts(accounts: Account[]): Account[] {
  return accounts.filter((a) => a.status === 'activa');
}

/**
 * Cuenta elegida al abrir: la del parámetro "desde" SOLO si es una cuenta
 * propia activa de la lista (B-4: el parámetro de la URL solo preselecciona,
 * no se confía en él); si no, la principal; si no, la primera activa.
 */
export function pickInitialSource(accounts: Account[], fromParam: unknown): string {
  const list = activeAccounts(accounts);
  const wanted = typeof fromParam === 'string' ? list.find((a) => a.id === fromParam) : undefined;
  return (wanted ?? list.find((a) => a.isPrimary) ?? list[0])?.id ?? '';
}

/** Nombre corto de una cuenta para el resumen: "Ahorros viaje ••••1234". */
export function accountShort(a: Account, t: (k: string, p?: Record<string, unknown>) => string): string {
  return `${accountName(a, t)} ${maskNumber(a.number)}`;
}

export function SourcePicker({
  label, accounts, value, onChange, disabled, error,
}: { label: string; accounts: Account[]; value: string; onChange: (id: string) => void; disabled?: boolean; error?: string }) {
  const { t } = useI18n();
  return (
    <ChoiceGroup
      label={label}
      value={value}
      onChange={onChange}
      error={error}
      options={activeAccounts(accounts).map((a) => ({
        value: a.id,
        label: accountShort(a, t),
        description: t('money.availableBalance', { amount: formatMoney(a.balanceCents, a.currency) }),
        disabled,
      }))}
    />
  );
}

export function AmountInput({
  value, onChange, error, hint, editable, currency = 'COP', label,
}: {
  value: string; onChange: (digits: string) => void; error: string; hint?: string; editable: boolean;
  /** Moneda de la cuenta (V2.9.0 · 29): COP sin decimales, USD con dos */
  currency?: 'COP' | 'USD';
  label?: string;
}) {
  const { t, lang } = useI18n();
  // Aviso de un monto pegado que se rechazó (el monto anterior se conserva)
  const [pasteError, setPasteError] = useState('');
  const usd = currency === 'USD';
  return (
    <TextField
      label={label ?? t('money.amountLabelCurrency', { currency })}
      // El campo muestra "1.250.000" (COP) o "1.250,50" (USD en español); el
      // estado guarda el texto canónico (dígitos y, en USD, punto y decimales)
      value={formatAmountInput(value, currency, lang)}
      onChangeText={(v) => {
        const r = amountInputChange(value, v, currency, lang);
        setPasteError(r.error);
        if (r.digits !== value) onChange(r.digits);
      }}
      hint={hint}
      error={pasteError ? t(pasteError) : error}
      placeholder={usd ? (lang === 'en' ? '0.00' : '0,00') : '0'}
      // USD necesita la marca de decimales (coma o punto, según el teclado)
      keyboardType={usd ? 'decimal-pad' : 'number-pad'}
      inputMode={usd ? 'decimal' : 'numeric'}
      maxLength={20}
      autoCorrect={false}
      editable={editable}
    />
  );
}

export function DescriptionInput({
  value, onChange, error, editable,
}: { value: string; onChange: (v: string) => void; error: string; editable: boolean }) {
  const { t } = useI18n();
  return (
    <TextField
      label={t('money.descriptionLabel')}
      optional
      hint={t('money.descriptionHint', { max: DESCRIPTION_MAX, count: charCount(value.trim()) })}
      value={value}
      onChangeText={onChange}
      error={error}
      // Margen para que el aviso de "demasiado larga" se vea en vez de cortar en silencio
      maxLength={DESCRIPTION_MAX * 2}
      autoCapitalize="sentences"
      editable={editable}
    />
  );
}

/** Caja del resumen de la confirmación (monto grande arriba y filas debajo). */
export function Summary({ title, amount, amountLabel, children }: { title: string; amount: string; amountLabel?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <View style={styles.box}>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      <View accessible accessibilityLabel={t('money.amountA11y', { amount })}>
        <Text style={styles.amountLabel}>{amountLabel ?? t('money.amountLabelShort')}</Text>
        <Text style={styles.amount} adjustsFontSizeToFit numberOfLines={1}>{amount}</Text>
      </View>
      <View style={styles.rows}>{children}</View>
    </View>
  );
}

export function SummaryRow({ label, value, sub, last = false }: { label: string; value: string; sub?: string; last?: boolean }) {
  return (
    <View
      style={[styles.row, last && styles.rowLast]}
      accessible
      accessibilityLabel={[label, value, sub].filter(Boolean).join(': ')}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValues}>
        <Text style={styles.rowValue}>{value}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  title: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text, marginBottom: spacing.md },
  amountLabel: { fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted },
  amount: { fontSize: 34, fontFamily: fonts.bold, color: colors.text, marginTop: 2 },
  rows: { marginTop: spacing.md },
  row: {
    flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  rowLast: {},
  rowLabel: { fontSize: font.small, fontFamily: fonts.regular, color: colors.muted, flexShrink: 0, maxWidth: '40%' },
  rowValues: { flex: 1, alignItems: 'flex-end' },
  rowValue: { textAlign: 'right', fontSize: font.small, fontFamily: fonts.semibold, color: colors.text },
  rowSub: { textAlign: 'right', fontSize: font.tiny, fontFamily: fonts.regular, color: colors.muted, marginTop: 2 },
});
