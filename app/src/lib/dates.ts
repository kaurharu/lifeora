import { DateTime } from 'luxon';
import { lang, t } from './i18n';
import { getState } from './store';
export const zone = () => getState().me?.timeZone ?? DateTime.local().zoneName ?? 'UTC';
export const now = () => DateTime.now().setZone(zone());
export const today = () => now().toISODate()!;
export const plus = (day: string, n: number) => DateTime.fromISO(day).plus({ days: n }).toISODate()!;
const L = () => (lang() === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN');
const at = (x: string) => (x.length === 10 ? DateTime.fromISO(x) : DateTime.fromISO(x, { zone: zone() })).setLocale(L());
export const time = (x: string) => at(x).toLocaleString({ hour: 'numeric', minute: '2-digit', hour12: true });
export const clock = (hm: string) => DateTime.fromISO(`2027-01-01T${hm}`).setLocale(L()).toLocaleString({ hour: 'numeric', minute: '2-digit', hour12: true });
export const date = (x: string) => {
  const d = at(x), n = Math.round(d.startOf('day').diff(now().startOf('day').setZone(d.zone, { keepLocalTime: true }), 'days').days);
  return n === 0 ? t('Today') : n === 1 ? t('Tomorrow') : n === -1 ? t('Yesterday') : d.toLocaleString({ weekday: 'short', day: 'numeric', month: 'short', ...(d.year !== now().year && { year: 'numeric' }) });
};
export const full = (x: string) => at(x).toLocaleString({ weekday: 'long', day: 'numeric', month: 'long' });
export const month = (ym: string) => at(ym + '-01').toLocaleString({ month: 'long', year: 'numeric' });
export const when = (x: string) => `${date(x)}, ${time(x)}`;
/** A day and a clock time in the person's time zone, as the server expects. */
export const moment = (day: string, hm: string) => DateTime.fromISO(`${day}T${hm}`, { zone: zone() }).toISO({ suppressMilliseconds: true })!;
export const range = (from: string, days: number) => { const a = DateTime.fromISO(from, { zone: zone() }).startOf('day'); return `from=${encodeURIComponent(a.toISO()!)}&to=${encodeURIComponent(a.plus({ days }).toISO()!)}`; };
export const hours = (m: number) => m < 60 ? t('{m} min', { m }) : m % 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{h} h', { h: m / 60 });
export const DAY_NAMES = () => [1, 2, 3, 4, 5, 6, 7].map((n) => DateTime.fromObject({ weekYear: 2027, weekNumber: 1, weekday: n as 1 }).setLocale(L()).toLocaleString({ weekday: 'short' }));
export const hm = (d: DateTime) => d.toFormat('HH:mm');
export const dayMonth = (m: number, d: number) => DateTime.fromObject({ year: 2028, month: m, day: Math.min(d, DateTime.fromObject({ year: 2028, month: m }).daysInMonth!) }).setLocale(L()).toLocaleString({ day: 'numeric', month: 'long' });
