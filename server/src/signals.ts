import type { Tx } from './db.js';
/** Tells other members that something changed, without saying what it contains. */
export const signal = (t: Tx, householdId: string | null | undefined, area: string, actorId: string) =>
  householdId ? t.insert('change_signal', { householdId, area, actorId }) : Promise.resolve(0);
