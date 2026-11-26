// =============================================================
// Global Bank · lib/accounts/dates.ts
// Fechas en la zona horaria del celular, indicando la zona (CLAUDE.md:
// se guardan en UTC y se muestran en la hora local con su zona).
// =============================================================

import type { Lang } from '../i18n';

/** "11 de noviembre de 2026, 3:45 p. m. GMT-5" (o su equivalente en inglés). '' si no es válida. */
export function formatDateTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const locale = lang === 'en' ? 'en-US' : 'es-CO';
  try {
    return d.toLocaleString(locale, {
      year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    });
  } catch {
    // Motor sin Intl completo: fecha ISO local con el desfase de la zona
    const off = -d.getTimezoneOffset();
    const sign = off >= 0 ? '+' : '-';
    const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
    const mm = String(Math.abs(off) % 60).padStart(2, '0');
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())} (UTC${sign}${hh}:${mm})`;
  }
}
