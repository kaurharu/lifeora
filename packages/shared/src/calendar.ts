import { z } from 'zod';
import type { Repeat } from './schemas.js';
import { Shift } from './schemas.js';
/** What a calendar can show. Daily tasks, medicines, meals and workouts are left out on purpose. */
export const CALENDAR_KINDS = ['schedule', 'roster', 'bill', 'chore', 'event'] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];
export interface CalendarEntry {
  key: string; kind: CalendarKind; day: string; title: string; from: string | null; to: string | null; place: string;
  /** Where a tap leads. */ link: string;
  done?: boolean; off?: boolean; step?: string; amount?: number | null; currency?: string; household?: string | null;
  /** Check-ups and children's dates, which stay hidden while the phone's private sections are locked. */ sensitive?: boolean;
}
const days = (x: { from: string; to: string }) => (Date.parse(x.to) - Date.parse(x.from)) / 86_400_000;
export const DaysQuery = z.object({ from: z.iso.date(), to: z.iso.date() }).refine((x) => days(x) >= 0 && days(x) <= 62, 'range_too_long');
/** Each day is a shift, "off", or null for "not set". */
export const RosterInput = z.strictObject({ days: z.array(z.strictObject({ day: z.iso.date(), shift: z.union([Shift, z.literal('off')]).nullable() })).min(1).max(62) });
/** Things that come every single day would hide everything else. */
export const everyDay = (r: Repeat | null | undefined) => !!r && (r.freq === 'day' && (r.every ?? 1) === 1 || r.freq === 'week' && (r.every ?? 1) === 1 && r.days?.length === 7);
