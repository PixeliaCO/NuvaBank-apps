// =============================================================
// Global Bank · components/dateUtils.ts
// Conversión entre la fecha del selector nativo (Date en hora local) y el
// texto 'AAAA-MM-DD' que espera el servidor (birth_date).
// =============================================================

import type { Lang } from '../lib/i18n';

const pad = (n: number) => String(n).padStart(2, '0');

/** Date (hora local del celular) → 'AAAA-MM-DD'. */
export function dateToIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'AAAA-MM-DD' → Date a mediodía local (evita saltos de día por zona horaria); null si no es válida. */
export function isoToDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Texto para mostrar: DD/MM/AAAA en español, MM/DD/YYYY en inglés. */
export function formatIso(iso: string, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  return lang === 'en' ? `${m[2]}/${m[3]}/${m[1]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

/** Locale del selector nativo según el idioma elegido. */
export const pickerLocale = (lang: Lang) => (lang === 'en' ? 'en-US' : 'es-CO');

/** Hace N años, a mediodía (fecha inicial razonable del selector). */
export function yearsAgo(n: number): Date {
  const d = new Date();
  return new Date(d.getFullYear() - n, d.getMonth(), d.getDate(), 12, 0, 0);
}

export type DateFieldProps = {
  label: string;
  /** 'AAAA-MM-DD' o '' */
  value: string;
  onChange: (iso: string) => void;
  error?: string;
  hint?: string;
  /** Fecha que se muestra al abrir si no hay valor */
  defaultDate?: Date;
  maximumDate?: Date;
  minimumDate?: Date;
  /** 'dark': campo subrayado de las pantallas oscuras del registro */
  tone?: 'light' | 'dark';
};
