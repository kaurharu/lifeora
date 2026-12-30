import type { Db } from './db.js';
import { deliver, type PushSender, refill } from './delivery.js';
import type { FileStore } from './files.js';

const TEN_MINUTES = 600_000, HOUR = 3_600_000;
/** Deletes files that no row points to any more. One that fails is tried again next time. */
export async function sweepFiles(db: Db, files: FileStore) {
  for (const { key } of await db.worker((t) => t.all('select key from file_drop order by at limit 200')))
    try { await files.remove(key); await db.worker((t) => t.run('delete from file_drop where key = $1', key)); } catch (e) { console.error('files', (e as Error).message); }
}
/**
 * Sends due alerts and keeps the queue filled. It sleeps until the next alert is due, so that a database that
 * pauses when idle can pause. `nudge` tells it that someone changed something. A worker in its own process
 * is never nudged, so it looks every 15 seconds.
 */
export function startSending(db: Db, push: PushSender, files: FileStore, alone = false) {
  let changed = false, again = false, refilled = 0, stopped = false, wake: (() => void) | null = null, soon: NodeJS.Timeout | null = null;
  const rest = (ms: number) => new Promise<void>((done) => { const x = setTimeout(done, ms); wake = () => { clearTimeout(x); done(); }; });
  const run = (async () => {
    while (!stopped) {
      let wait = 15_000;
      try {
        if (Date.now() - refilled >= (alone || changed ? TEN_MINUTES : HOUR)) { changed = false; await refill(db); await db.worker((t) => t.run('select app.sweep_assistant()')); await sweepFiles(db, files); refilled = Date.now(); }
        await deliver(db, push);
        if (!alone) {
          const next = (await db.worker((t) => t.one("select min(fire_at) as at from alert where state = 'waiting'")))?.at as Date | null;
          wait = Math.max(15_000, Math.min(next ? +next - Date.now() : Infinity, refilled + (changed ? TEN_MINUTES : HOUR) - Date.now()));
        }
      } catch (e) { console.error('sending', (e as Error).message); wait = 60_000; }
      if (!stopped && !again) await rest(wait);
      wake = null; again = false;
    }
  })();
  return {
    nudge() { changed = true; soon ??= setTimeout(() => { soon = null; again = true; wake?.(); }, 2000); },
    async stop() { stopped = true; if (soon) clearTimeout(soon); wake?.(); await run; },
  };
}
