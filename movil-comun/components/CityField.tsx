// =============================================================
// Global Bank · components/CityField.tsx
// Ciudad del registro (pedido del cliente, 16 nov 2026): primero se elige el
// departamento/estado y aquí salen sus ciudades (shared/cities.js). Si la
// ciudad no está, "Otra ciudad" abre un campo para escribirla. El valor que se
// guarda es siempre el texto de la ciudad (el servidor la valida como texto).
// =============================================================

import { useEffect, useMemo, useState } from 'react';

import { citiesFor } from '../../shared/cities.js';
import { useI18n } from '../lib/i18n';
import ListSelectField, { type ListOption } from './ListSelectField';
import UnderlineField from './UnderlineField';

const OTHER = '__OTRA__';

type Props = {
  label: string;
  country: string;
  region: string;
  value: string;
  onChange: (city: string) => void;
  /** Error ya traducido ('' si no hay) */
  error?: string;
  /** Texto cuando aún no hay departamento/estado (ya traducido) */
  regionFirst: string;
};

export default function CityField({ label, country, region, value, onChange, error, regionFirst }: Props) {
  const { t } = useI18n();
  const cities: string[] = useMemo(() => citiesFor(country, region), [country, region]);
  // "Otra ciudad": la que ya venía escrita y no está en la lista, o la que se pide a mano
  const [other, setOther] = useState(() => value !== '' && !cities.includes(value));

  // Al cambiar de departamento/estado se vuelve a la lista
  useEffect(() => { if (value === '') setOther(false); }, [region]); // eslint-disable-line react-hooks/exhaustive-deps

  const options: ListOption[] = useMemo(
    () => (region ? [...cities.map((c) => ({ value: c, label: c })), { value: OTHER, label: t('register.city.other') }] : []),
    [cities, region, t],
  );

  return (
    <>
      <ListSelectField
        label={label}
        placeholder={region ? t('register.selectPlaceholder') : regionFirst}
        value={other ? OTHER : value}
        options={options}
        onChange={(v) => {
          if (v === OTHER) { setOther(true); onChange(''); } else { setOther(false); onChange(v); }
        }}
        error={other ? '' : error}
        searchable
      />
      {other ? (
        <UnderlineField
          label={t('register.city.otherLabel')}
          value={value}
          onChangeText={onChange}
          error={error}
          autoCapitalize="words"
          textContentType="addressCity"
          maxLength={60}
        />
      ) : null}
    </>
  );
}
