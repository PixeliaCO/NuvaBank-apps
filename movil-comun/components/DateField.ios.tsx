// =============================================================
// Global Bank · components/DateField.ios.tsx  (solo iPhone)
// En iOS el selector de fecha nativo (ruedas) se muestra en una hoja
// inferior con "Cancelar" y "Listo"; la fecha solo se guarda con "Listo".
// =============================================================

import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '../lib/i18n';
import { colors, font, radius, spacing, fonts } from '../theme';
import Button from './Button';
import DateFieldButton from './DateFieldButton';
import { dateToIso, isoToDate, pickerLocale, type DateFieldProps } from './dateUtils';

export default function DateField(props: DateFieldProps) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(() => new Date());

  const show = () => {
    setDraft(isoToDate(props.value) ?? props.defaultDate ?? new Date());
    setOpen(true);
  };

  return (
    <>
      <DateFieldButton label={props.label} value={props.value} error={props.error} hint={props.hint} tone={props.tone} onOpen={show} />
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={styles.backdrop}
          onPress={() => setOpen(false)}
          accessibilityRole="button"
          accessibilityLabel={t('common.cancel')}
        />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <View style={styles.header}>
            <Button label={t('common.cancel')} variant="link" onPress={() => setOpen(false)} />
            <Text style={styles.title} accessibilityRole="header">{props.label}</Text>
            <Button
              label={t('common.done')}
              variant="link"
              onPress={() => { props.onChange(dateToIso(draft)); setOpen(false); }}
            />
          </View>
          <DateTimePicker
            mode="date"
            display="spinner"
            value={draft}
            locale={pickerLocale(lang)}
            maximumDate={props.maximumDate}
            minimumDate={props.minimumDate}
            onValueChange={(_event, date) => setDraft(date)}
            textColor={colors.text}
            style={styles.picker}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,36,51,0.4)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  title: { flex: 1, textAlign: 'center', fontSize: font.body, fontFamily: fonts.bold, color: colors.text },
  picker: { alignSelf: 'stretch' },
});
