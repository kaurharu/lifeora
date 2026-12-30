import { DateTime } from 'luxon';
import type { Repeat } from './schemas.js';

/** Weekdays are 1 (Monday) to 7 (Sunday). */
export interface Occurrence { startsAt: Date; endsAt: Date | null; day: string }
export interface Repeating { startsAt: Date; endsAt?: Date | null; timeZone: string; repeat?: Repeat | null }

const LIMIT = 5000;

/**
 * Every occurrence that touches [from, to). Times keep their local clock time, so "7 am" stays 7 am when the clocks change.
 * A monthly item on the 31st, or a yearly item on 29 February, uses the last day of shorter months.
 */
export function occurrences(item: Repeating, from: Date, to: Date): Occurrence[] {
  const first = DateTime.fromJSDate(item.startsAt, { zone: item.timeZone });
  const length = item.endsAt ? item.endsAt.getTime() - item.startsAt.getTime() : 0;
  const make = (d: DateTime): Occurrence => ({
    startsAt: d.toJSDate(), endsAt: item.endsAt ? new Date(d.toMillis() + length) : null, day: d.toISODate()!,
  });
  const touches = (d: DateTime) => d.toMillis() < to.getTime() && (length > 0 ? d.toMillis() + length > from.getTime() : d.toMillis() >= from.getTime());
  const rule = item.repeat;
  if (!rule) return touches(first) ? [make(first)] : [];

  const every = rule.every ?? 1;
  const last = rule.until ? DateTime.fromISO(rule.until, { zone: item.timeZone }).endOf('day') : null;
  const out: Occurrence[] = [];
  const add = (d: DateTime): boolean => {
    if (d.toMillis() >= to.getTime() || (last && d > last)) return false;
    if (d >= first && touches(d)) out.push(make(d));
    return true;
  };
  const start = DateTime.fromMillis(from.getTime() - length, { zone: item.timeZone });

  if (rule.freq === 'week') {
    const days = rule.days?.length ? [...new Set(rule.days)].sort((a, b) => a - b) : [first.weekday];
    const monday = first.startOf('week');
    const skip = Math.max(0, Math.floor(start.diff(monday, 'weeks').weeks / every) - 1);
    for (let n = skip; n < skip + LIMIT; n++) {
      const week = monday.plus({ weeks: n * every });
      for (const day of days) {
        const d = week.plus({ days: day - 1 }).set({ hour: first.hour, minute: first.minute, second: first.second });
        if (!add(d)) return out;
      }
    }
    return out;
  }
  const unit = ({ day: 'days', month: 'months', year: 'years' } as const)[rule.freq];
  const skip = Math.max(0, Math.floor(start.diff(first, unit).get(unit) / every) - 1);
  for (let n = skip; n < skip + LIMIT; n++) if (!add(first.plus({ [unit]: n * every }))) break;
  return out;
}
