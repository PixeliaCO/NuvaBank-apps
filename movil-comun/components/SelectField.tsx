// =============================================================
// Global Bank · components/SelectField.tsx
// Selector de una lista larga (departamento / estado) en una ventana
// nativa (Modal) con buscador. Cada opción tiene rol "button" y estado
// "seleccionado"; el campo cerrado se comporta como un botón.
// Las opciones pueden ser textos (el valor es el mismo texto) o { value,
// label } (código y texto traducido: ocupaciones, actividades…).
// =============================================================

import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { colors, font, radius, spacing, TOUCH_MIN, fonts } from '../theme';
import Button from './Button';

export type SelectOption = string | { value: string; label: string };
type Props = {
  label: string;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  placeholder: string;
  error?: string;
};

// Quita tildes para buscar "Bogota" y encontrar "Bogotá D.C."
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function SelectField({ label, value, options, onChange, placeholder, error }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const items = useMemo(() => options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)), [options]);
  const shown = items.find((o) => o.value === value)?.label ?? value;
  const filtered = useMemo(() => {
    const q = plain(query.trim());
    return q ? items.filter((o) => plain(o.label).includes(q)) : items;
  }, [items, query]);

  const close = () => { setOpen(false); setQuery(''); };

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => { touchActivity(); setOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown || placeholder}`}
        accessibilityHint={error || undefined}
        style={[styles.field, !!error && styles.errorBorder]}
      >
        <Text style={[styles.value, !value && styles.placeholder]} numberOfLines={1}>{shown || placeholder}</Text>
        <Text style={styles.chevron} importantForAccessibility="no">{'▾'}</Text>
      </Pressable>
      {error ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={close}>
        <SafeAreaView style={styles.modal} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle} accessibilityRole="header">{label}</Text>
            <Button label={t('common.close')} variant="link" onPress={close} />
          </View>
          <TextInput
            value={query}
            onChangeText={(q) => { touchActivity(); setQuery(q); }}
            placeholder={t('common.search')}
            placeholderTextColor={colors.muted}
            accessibilityLabel={t('common.search')}
            style={styles.search}
            autoCorrect={false}
          />
          <FlatList
            data={filtered}
            keyExtractor={(item) => item.value}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<Text style={styles.empty}>{t('common.noResults')}</Text>}
            renderItem={({ item }) => {
              const selected = item.value === value;
              return (
                <Pressable
                  onPress={() => { touchActivity(); onChange(item.value); close(); }}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [styles.item, selected && styles.itemSelected, pressed && styles.pressed]}
                >
                  <Text style={[styles.itemText, selected && styles.itemTextSelected]}>{item.label}</Text>
                  {selected ? <Text style={styles.itemCheck} importantForAccessibility="no">{'✓'}</Text> : null}
                </Pressable>
              );
            }}
          />
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.lg },
  label: { fontSize: font.small, fontFamily: fonts.semibold, color: colors.text, marginBottom: spacing.xs },
  field: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md,
    borderWidth: 1.5, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface,
  },
  errorBorder: { borderColor: colors.out },
  value: { flex: 1, fontSize: font.body, color: colors.text },
  placeholder: { color: colors.muted },
  chevron: { fontSize: font.body, color: colors.muted, marginLeft: spacing.sm },
  error: { marginTop: spacing.xs, fontSize: font.tiny, color: colors.outText, fontFamily: fonts.semibold },
  modal: { flex: 1, backgroundColor: colors.bg },
  modalHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.surface,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  modalTitle: { fontSize: font.subtitle, fontFamily: fonts.bold, color: colors.text },
  search: {
    margin: spacing.lg, minHeight: TOUCH_MIN, paddingHorizontal: spacing.md, fontSize: font.body, color: colors.text,
    borderWidth: 1.5, borderColor: colors.borderStrong, borderRadius: radius.md, backgroundColor: colors.surface,
  },
  item: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg,
    borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface,
  },
  itemSelected: { backgroundColor: colors.primary50 },
  pressed: { opacity: 0.7 },
  itemText: { flex: 1, fontSize: font.body, color: colors.text },
  itemTextSelected: { fontFamily: fonts.bold, color: colors.primary700 },
  itemCheck: { color: colors.action, fontSize: font.body, fontFamily: fonts.heavy },
  empty: { padding: spacing.lg, color: colors.muted, fontSize: font.body },
});
