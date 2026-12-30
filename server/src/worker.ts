import { Db } from './db.js';
import { deliver, expoPush, refill } from './delivery.js';
/** Sends due alerts every 15 seconds and refills the queue every 10 minutes. */
const db = new Db();
let refilled = 0, stopping = false;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { stopping = true; });
while (!stopping) {
  try {
    if (Date.now() - refilled > 600_000) { await refill(db); refilled = Date.now(); }
    await deliver(db, expoPush);
  } catch (e) { console.error('worker', e); }
  await new Promise((r) => setTimeout(r, 15_000));
}
await db.pool.end();
