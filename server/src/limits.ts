import { type Limits, limitsFrom } from '@lifeora/shared';
import { config } from './config.js';
import type { Tx } from './db.js';
/** This person's limits, the monthly spending limit for everyone, and who to ask for more. */
export async function limitsOf(t: Tx) {
  const { everyone, mine, owner } = (await t.one('select app.my_limits() as x'))!.x as { everyone: Partial<Limits>; mine: Partial<Limits>; owner: { monthly?: number; contact?: string } };
  return { limits: limitsFrom(everyone, mine), monthly: owner.monthly ?? config.assistant.monthly, owner: { name: config.ownerName, contact: owner.contact ?? config.ownerContact } };
}
