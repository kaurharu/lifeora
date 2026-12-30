import { DateTime } from 'luxon';
import { occurrences, type Repeating } from './repeat.js';

export interface Span { from: Date; to: Date }
export interface DayShape { wakeAt: string; sleepAt: string; timeZone: string; work?: { start?: string; end?: string; days?: number[] } }

export const overlaps = (a: Span, b: Span) => a.from < b.to && b.from < a.to;

export function busySpans(items: Repeating[], from: Date, to: Date): Span[] {
  return items.flatMap((i) => occurrences(i, from, to)).flatMap((o) => (o.endsAt ? [{ from: o.startsAt, to: o.endsAt }] : []));
}

const at = (day: DateTime, clock: string) => {
  const [h, m] = clock.split(':').map(Number);
  return day.set({ hour: h ?? 0, minute: m ?? 0, second: 0, millisecond: 0 });
};

/** Free times inside waking hours that avoid work and everything already planned. Starts fall on the half hour. */
export function freeSlots(shape: DayShape, busy: Span[], minutes: number, from: Date, days: number, max = 5, perDay = 2): Span[] {
  const out: Span[] = [];
  const now = DateTime.fromJSDate(from, { zone: shape.timeZone });
  for (let i = 0; i < days && out.length < max; i++) {
    const day = now.startOf('day').plus({ days: i });
    const wake = at(day, shape.wakeAt);
    let end = at(day, shape.sleepAt);
    if (end <= wake) end = end.plus({ days: 1 });   // asleep after midnight
    const taken = [...busy];
    const w = shape.work;
    if (w?.start && w.end && (w.days ?? [1, 2, 3, 4, 5]).includes(day.weekday)) {
      let done = at(day, w.end);
      if (done <= at(day, w.start)) done = done.plus({ days: 1 });
      taken.push({ from: at(day, w.start).toJSDate(), to: done.toJSDate() });
    }
    let t = wake;
    let found = 0;
    while (t.plus({ minutes }) <= end && found < perDay && out.length < max) {
      const slot = { from: t.toJSDate(), to: t.plus({ minutes }).toJSDate() };
      if (t >= now && !taken.some((b) => overlaps(slot, b))) {
        out.push(slot); found++;
        t = t.plus({ minutes: Math.max(minutes, 180) });   // spread the choices across the day
      } else t = t.plus({ minutes: 30 });
    }
  }
  return out;
}
