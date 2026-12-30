import 'reflect-metadata';
import { createApp } from './app.module.js';
import { config } from './config.js';
import { Db } from './db.js';
import { expoPush } from './delivery.js';
import { FILES, type FileStore } from './files.js';
import { startSending } from './sending.js';

let sending: ReturnType<typeof startSending> | undefined;
const app = await createApp({ changed: () => sending?.nudge() }), files = app.get<FileStore>(FILES);
await files.ready?.();
if (config.sendHere) {
  sending = startSending(app.get(Db), expoPush, files);
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => void sending?.stop());
}
await app.listen(config.port, '0.0.0.0');
console.log(`Lifeora server on port ${config.port}`);
