// Starts all of Lifeora on this computer: the database, the server and the app. It asks no questions.
// It stops older copies of Lifeora first. If another program uses a port, Lifeora takes the next free one.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answers, free, isEnding, keepRunning, keys, LOG, prepare, quiet, ready, ROOT, say, stopOldCopies, stopWith } from './lib.mjs';

writeFileSync(LOG, ''); say('Starting Lifeora. This can take a minute.\n');
await stopOldCopies();
const url = await ready();
const api = await free(8080), web = await free(Math.max(8081, api + 1)), app = `http://localhost:${web}`, server = `http://localhost:${api}`;
const env = { ...keys(), NODE_ENV: 'development', DATABASE_URL: url, PORT: String(api), WEB_ORIGIN: app };
await prepare(env);
mkdirSync(join(ROOT, 'server/.data'), { recursive: true });
keepRunning('server', ['dist/src/main.js'], join(ROOT, 'server'), env, (l) => { const m = l.match(/^Sign-in code for (.+): (\d{6})/); if (m) say(`\n   Your sign-in code is ${m[2]}   (for ${m[1]})\n`); else if (/^(unexpected|sending|files|assistant)\b/.test(l)) say(`   Server: ${l}`); });
if (!(await answers(`${server}/health`, 60))) await stopWith('The server did not answer. Send the file lifeora.log to Claude.');
process.stdout.write('Preparing the app… ');
const expo = [join(ROOT, 'node_modules/expo/bin/cli'), join(ROOT, 'app/node_modules/expo/bin/cli')].find(existsSync);
keepRunning('app', [expo, 'start', '--port', String(web)], join(ROOT, 'app'), { EXPO_PUBLIC_API_URL: server, EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1', NODE_ENV: 'development' });
if (!(await answers(app, 120))) await stopWith('The app did not answer. Send the file lifeora.log to Claude.');
if (isEnding()) await new Promise(() => {});
say(`done\n\n   Lifeora is running. Open ${app}\n\n   Your sign-in code will appear here. No text message or email is sent.\n   Keep this window open. To stop Lifeora, press Ctrl and C.\n`);
if (process.platform === 'darwin' && !process.env.LIFEORA_NO_OPEN) quiet('open', [app]);
