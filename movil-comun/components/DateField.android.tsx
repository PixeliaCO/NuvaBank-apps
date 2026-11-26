// =============================================================
// Global Bank · components/DateField.android.tsx  (solo Android)
// En Android el selector de fecha es un diálogo nativo del sistema
// (DateTimePickerAndroid.open): no ocupa espacio en la pantalla.
// =============================================================

import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';

import { useI18n } from '../lib/i18n';
import DateFieldButton from './DateFieldButton';
import { dateToIso, isoToDate, type DateFieldProps } from './dateUtils';

export default function DateField(props: DateFieldProps) {
  const { t } = useI18n();
  const open = () => {
    DateTimePickerAndroid.open({
      mode: 'date',
      value: isoToDate(props.value) ?? props.defaultDate ?? new Date(),
      maximumDate: props.maximumDate,
      minimumDate: props.minimumDate,
      title: t('date.pickerTitle'),
      onValueChange: (_event, date) => props.onChange(dateToIso(date)),
    });
  };
  return <DateFieldButton label={props.label} value={props.value} error={props.error} hint={props.hint} tone={props.tone} onOpen={open} />;
}
