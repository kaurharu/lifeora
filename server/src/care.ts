import type { Tx } from './db.js';
import { unseal } from './records.controller.js';
/** During pregnancy and after birth, exercise plans belong to a doctor or midwife. */
export const needsCare = async (t: Tx, me: string) => (await t.all("select * from record where owner_id = $1 and kind = 'pregnancy' and deleted_at is null order by created_at desc limit 1", me)).map(unseal).some((r) => r.data.stage !== 'ended');
