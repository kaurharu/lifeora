import { DateTime } from 'luxon';
import type { Tx } from './db.js';
export const localDay = (at: Date, zone: string) => DateTime.fromJSDate(at, { zone }).toISODate()!;
/** Adds a point for something finished on or before its day. Finishing late adds nothing, and undoing takes the point back. */
export async function earn(t: Tx, me: string, key: string, title: string, done: boolean, day: string, zone: string) {
  if (!done) await t.run('delete from point where person_id = $1 and key = $2 and amount = 1', me, key);
  else if (localDay(new Date(), zone) <= day) await t.insert('point', { personId: me, key, title, amount: 1 }, 'on conflict do nothing');
}
