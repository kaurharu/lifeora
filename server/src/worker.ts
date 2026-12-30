import { Db } from './db.js';
import { expoPush } from './delivery.js';
import './life.js';
import { fileStore } from './files.js';
import { startSending } from './sending.js';
/** Sends alerts from a process of its own. Only needed when the server is started with WORKER=separate. */
const db = new Db(), sending = startSending(db, expoPush, fileStore(), true);
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => void sending.stop().then(() => db.pool.end()));
