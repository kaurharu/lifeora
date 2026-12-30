import { DateTime } from 'luxon';

export const ALERT_TYPES = ['tasks', 'chores', 'bills', 'groceries', 'wellness', 'pregnancy', 'children', 'people', 'chat', 'summary'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export interface AlertSettings {
  off: AlertType[]; email: AlertType[]; quietFrom: string | null; quietTo: string | null; criticalInQuiet: boolean;
  suggestionsPerDay: number; celebrate: boolean; dailyAt: string | null; weeklyDay: number | null;
}
export const DEFAULT_ALERTS: AlertSettings = {
  off: [], email: [], quietFrom: '22:00', quietTo: '07:00', criticalInQuiet: true, suggestionsPerDay: 3, celebrate: true, dailyAt: '07:00', weeklyDay: 7,
};
export const GROUP_MINUTES = 15;

/** When quiet hours end, if `at` falls inside them; otherwise null. Quiet hours may cross midnight. */
export function quietUntil(at: Date, s: Pick<AlertSettings, 'quietFrom' | 'quietTo'>, timeZone: string): Date | null {
  if (!s.quietFrom || !s.quietTo || s.quietFrom === s.quietTo) return null;
  const t = DateTime.fromJSDate(at, { zone: timeZone });
  const clock = t.toFormat('HH:mm');
  const crosses = s.quietFrom > s.quietTo;
  const inside = crosses ? clock >= s.quietFrom || clock < s.quietTo : clock >= s.quietFrom && clock < s.quietTo;
  if (!inside) return null;
  const [hour, minute] = s.quietTo.split(':').map(Number);
  const end = t.set({ hour: hour!, minute: minute!, second: 0, millisecond: 0 });
  return (end <= t ? end.plus({ days: 1 }) : end).toJSDate();
}
