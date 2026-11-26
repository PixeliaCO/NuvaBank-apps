// =============================================================
// Global Bank · lib/i18n
// App bilingüe español / inglés con i18n-js + expo-localization.
//
// - TODOS los textos de la interfaz están en locales/es.json y en.json.
// - Idioma por defecto: el del dispositivo (inglés si está en inglés;
//   español en cualquier otro caso).
// - La elección del usuario se recuerda en AsyncStorage (no es un dato
//   sensible: solo 'es' o 'en').
// =============================================================

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { I18n } from 'i18n-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setMoneyLanguage } from '../accounts/core.js';
import en from '../../locales/en.json';
import es from '../../locales/es.json';

export type Lang = 'es' | 'en';
export const LANGS: readonly Lang[] = ['es', 'en'];

const LANG_KEY = 'gb_lang';

// Instancia única de i18n-js. Si faltara una clave en inglés se usa la
// española (las pruebas de tests/check-i18n.mjs evitan que pase).
const i18n = new I18n({ es, en });
i18n.defaultLocale = 'es';
i18n.enableFallback = true;
i18n.locale = 'es';

/** Idioma del dispositivo: 'en' si está en inglés; 'es' en cualquier otro caso. */
export function deviceLang(): Lang {
  try {
    return getLocales()[0]?.languageCode === 'en' ? 'en' : 'es';
  } catch {
    return 'es';
  }
}

type I18nValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** Traduce una clave; params reemplaza %{nombre} en el texto. */
  t: (key: string, params?: Record<string, unknown>) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(deviceLang);

  // Al abrir la app se recupera el idioma elegido antes (si lo hay)
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LANG_KEY)
      .then((saved) => {
        if (alive && (saved === 'es' || saved === 'en')) setLangState(saved);
      })
      .catch(() => { /* sin almacenamiento: se queda el del dispositivo */ });
    return () => { alive = false; };
  }, []);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    AsyncStorage.setItem(LANG_KEY, next).catch(() => { /* se ignora */ });
  }, []);

  // Los montos (formatMoney) usan los separadores del idioma elegido:
  // "USD 1.250,50" en español y "USD 1,250.50" en inglés. Se fija aquí, antes
  // de dibujar las pantallas, para que todas usen el idioma nuevo.
  setMoneyLanguage(lang);

  const t = useCallback(
    (key: string, params?: Record<string, unknown>) => i18n.t(key, { ...params, locale: lang }),
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Hook para traducir: const { t, lang, setLang } = useI18n(); */
export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n debe usarse dentro de I18nProvider');
  return ctx;
}
