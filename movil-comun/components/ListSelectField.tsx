// =============================================================
// Global Bank · components/ListSelectField.tsx
// Selector "tipo lista" para las pantallas oscuras del registro: etiqueta
// arriba, línea subrayada con el valor elegido y la flecha ▾. Al tocarlo se
// abre una hoja nativa (Modal) a pantalla completa con la lista (y un
// buscador si la lista es larga: países, departamentos, ocupaciones...).
// Accesible: el campo cerrado es un botón con su valor; cada opción es un
// botón con estado "seleccionado"; el botón físico Atrás de Android cierra la
// hoja (onRequestClose). Colores de la paleta "entry" (contraste AA).
// =============================================================

import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '../lib/i18n';
import { touchActivity } from '../lib/session/inactivity';
import { entry, entryType, font, fonts, registerType, spacing, TOUCH_MIN } from '../theme';

export type ListOption = { value: string; label: string };

type Props = {
  label: string;
  value: string;
  options: readonly ListOption[];
  onChange: (value: string) => void;
  /** Texto cuando no hay nada elegido (ya traducido) */
  placeholder: string;
  /** Mensaje de error ya traducido ('' si no hay error) */
  error?: string;
  /** Ayudas en viñetas debajo del campo (ya traducidas) */
  hints?: string[];
  /** Muestra un buscador en la hoja (listas largas) */
  searchable?: boolean;
};

// Quita tildes y pasa a minúsculas para buscar ("Bogota" encuentra "Bogotá D.C.")
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function ListSelectField({
  label, value, options, onChange, placeholder, error, hints, searchable = false,
}: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((o) => o.value === value);
  const hasError = !!error;

  const filtered = useMemo(() => {
    const q = plain(query.trim());
    return q ? options.filter((o) => plain(o.label).includes(q)) : options;
  }, [options, query]);

  const close = () => { setOpen(false); setQuery(''); };
  const help = hints && hints.length > 0 ? hints.join(' ') : t('common.listHint');

  return (
    <View style={styles.wrap}>
      <Text style={styles.label} importantForAccessibility="no">{label}</Text>
      <Pressable
        onPress={() => { touchActivity(); setOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected ? selected.label : placeholder}`}
        accessibilityHint={hasError ? error : help}
        style={({ pressed }) => [styles.field, open && styles.fieldFocused, hasError && styles.fieldError, pressed && styles.pressed]}
      >
        <Text style={[styles.value, !selected && styles.placeholder]} numberOfLines={2}>
          {selected ? selected.label : placeholder}
        </Text>
        <Text style={styles.chevron} importantForAccessibility="no">{'▾'}</Text>
      </Pressable>
      {hints && hints.length > 0 ? (
        <View style={styles.hints} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {hints.map((h) => (
            <View key={h} style={styles.hintRow}>
              <Text style={styles.hintText}>{'•'}</Text>
              <Text style={[styles.hintText, styles.flex]}>{h}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {hasError ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>
      ) : null}

      <Modal visible={open} animationType="slide" onRequestClose={close} statusBarTranslucent>
        <SafeAreaView style={styles.sheet} edges={['top', 'bottom', 'left', 'right']}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} accessibilityRole="header" numberOfLines={2}>{label}</Text>
            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <Text style={styles.closeText}>{t('common.close')}</Text>
            </Pressable>
          </View>
          {searchable ? (
            <TextInput
              value={query}
              onChangeText={(q) => { touchActivity(); setQuery(q); }}
              placeholder={t('common.search')}
              placeholderTextColor={entry.info}
              accessibilityLabel={t('common.search')}
              selectionColor={entry.link}
              cursorColor={entry.link}
              style={styles.search}
              autoCorrect={false}
              autoCapitalize="none"
            />
          ) : null}
          <FlatList
            data={filtered as ListOption[]}
            keyExtractor={(item) => item.value}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            ListEmptyComponent={<Text style={styles.empty}>{t('common.noResults')}</Text>}
            renderItem={({ item }) => {
              const isSel = item.value === value;
              return (
                <Pressable
                  onPress={() => { touchActivity(); onChange(item.value); close(); }}
                  accessibilityRole="button"
                  accessibilityLabel={isSel ? `${item.label}. ${t('common.selectedA11y')}` : item.label}
                  accessibilityState={{ selected: isSel }}
                  style={({ pressed }) => [styles.item, isSel && styles.itemSelected, pressed && styles.pressed]}
                >
                  <Text style={[styles.itemText, isSel && styles.itemTextSelected]}>{item.label}</Text>
                  {isSel ? <Text style={styles.check} importantForAccessibility="no">{'✓'}</Text> : null}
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
  wrap: { marginBottom: spacing.md },
  flex: { flex: 1 },
  label: { fontFamily: fonts.regular, fontSize: entryType.guide, lineHeight: 22, color: entry.info, paddingBottom: spacing.xs },
  field: {
    minHeight: TOUCH_MIN, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    borderBottomWidth: 1, borderBottomColor: entry.line, paddingVertical: spacing.sm,
  },
  fieldFocused: { borderBottomWidth: 2, borderBottomColor: entry.link },
  fieldError: { borderBottomColor: entry.error },
  pressed: { opacity: 0.7 },
  value: { flex: 1, fontFamily: fonts.regular, fontSize: entryType.input, color: entry.white },
  placeholder: { color: entry.info },
  chevron: { fontSize: font.body + 2, color: entry.link },
  hints: { marginTop: spacing.xs, gap: 2 },
  hintRow: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.sm },
  hintText: { color: entry.info, fontFamily: fonts.regular, fontSize: registerType.bullet, lineHeight: 20 },
  error: { marginTop: spacing.xs, fontFamily: fonts.semibold, fontSize: font.tiny, color: entry.error },
  // Hoja de la lista (fondo oscuro de las pantallas de acceso)
  sheet: { flex: 1, backgroundColor: entry.bottomBg },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: entry.header,
    borderBottomWidth: 1, borderBottomColor: entry.panelBorder,
  },
  sheetTitle: { flex: 1, fontFamily: fonts.bold, fontSize: registerType.stepTitle, color: entry.white },
  closeBtn: { minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, justifyContent: 'center', alignItems: 'flex-end' },
  closeText: { fontFamily: fonts.regular, fontSize: registerType.cancel, color: entry.link, textDecorationLine: 'underline' },
  search: {
    marginHorizontal: spacing.lg, marginVertical: spacing.md, minHeight: TOUCH_MIN,
    borderBottomWidth: 1, borderBottomColor: entry.line,
    fontFamily: fonts.regular, fontSize: entryType.input, color: entry.white,
  },
  item: {
    minHeight: TOUCH_MIN + 4, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: entry.panelBorder,
  },
  itemSelected: { backgroundColor: entry.panel },
  itemText: { flex: 1, fontFamily: fonts.regular, fontSize: entryType.input, color: entry.option, lineHeight: 24 },
  itemTextSelected: { fontFamily: fonts.semibold, color: entry.white },
  check: { color: entry.link, fontSize: font.body + 2 },
  empty: { padding: spacing.lg, color: entry.info, fontFamily: fonts.regular, fontSize: font.body },
});
