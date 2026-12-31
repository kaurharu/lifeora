// Uses Lifeora in a real browser, the way a person would, and says what works. Your own Lifeora data is not used.
// It needs Google Chrome (or Chromium in LIFEORA_BROWSER). Add a word to run only the journeys whose name has it: npm run test:web -- journal
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, sep } from 'node:path';
import { answers, end, free, keepRunning, LOG, must, prepare, ready, ROOT, say, stopWith } from './lib.mjs';

writeFileSync(LOG, ''); say('Testing Lifeora in a browser. This takes a few minutes.\n');
const main = await ready(), web = await free(8181), api = await free(web + 1), smart = await free(api + 1), brain = await free(smart + 1);
const app = `http://localhost:${web}`, server = `http://localhost:${api}`;
const pg = createRequire(join(ROOT, 'server/package.json'))('pg'), admin = new URL(main); admin.pathname = '/postgres';
const db = new pg.Client({ connectionString: admin.href }); await db.connect();
const name = `lifeora_web_${process.pid}_${Date.now()}`; await db.query(`create database ${name}`);
const mine = new URL(main); mine.pathname = `/${name}`;
const files = mkdtempSync(join(tmpdir(), 'lifeora-web-')), site = process.env.LIFEORA_WEB_SITE ?? join(files, 'site');
const env = { NODE_ENV: 'development', DATABASE_URL: mine.href, WEB_ORIGIN: app, ASSISTANT: '', MAIL_SCRIPT_URL: '', MAIL_SCRIPT_KEY: '', FILE_DIR: join(files, 'uploads') };
await prepare(env);
if (!existsSync(join(site, 'index.html'))) {
  const expo = [join(ROOT, 'node_modules/expo/bin/cli'), join(ROOT, 'app/node_modules/expo/bin/cli')].find(existsSync);
  await must('Building the app', process.execPath, [expo, 'export', '-p', 'web', '--clear', '--output-dir', site], { EXPO_PUBLIC_API_URL: server, EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1' }, undefined, join(ROOT, 'app'));
}
// The app must talk to the test server only, never to a Lifeora that a person really uses.
const code = readdirSync(site, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(site, f), 'utf8').replaceAll('http://localhost:8182', server)).join('\n');
if (!code.includes(server) || /localhost:8080/.test(code)) await stopWith('The test app was not built for the test server, so the test stopped before touching anything.');
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.json': 'application/json' };
createServer((q, r) => {
  let f = join(site, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(site + sep) || !existsSync(f) || statSync(f).isDirectory()) f = join(site, 'index.html');
  let body = readFileSync(f); if (extname(f) === '.js') body = body.toString().replaceAll('http://localhost:8182', server);
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }); r.end(body);
}).listen(web, 'localhost');
// Codes are read from the server's own output, as a person does while testing at home.
const codes = new Map(), faults = [], hear = (l) => { const m = l.match(/^Sign-in code for (.+): (\d{6})/); if (m) codes.set(m[1], m[2]); else if (/^unexpected\b/.test(l)) faults.push(l); };
keepRunning('server', ['dist/src/main.js'], join(ROOT, 'server'), { ...env, PORT: String(api) }, hear);
keepRunning('server', ['dist/src/main.js'], join(ROOT, 'server'), { ...env, PORT: String(smart), ASSISTANT: 'on', ASSISTANT_SERVICE: 'openai', ASSISTANT_MODEL: 'gpt-6-luna', OPENAI_API_KEY: 'pretend', OPENAI_BASE_URL: `http://127.0.0.1:${brain}`, NO_PROXY: '127.0.0.1,localhost', OWNER_CONTACT: 'owner@example.com', WORKER: 'separate' }, hear);
const { pretendAI } = await import('../e2e/pretend-ai.mjs'); pretendAI(brain);
if (!(await answers(`${server}/health`, 60)) || !(await answers(`http://localhost:${smart}/health`, 60))) await stopWith('The server did not answer. Send the file lifeora.log to Claude.');
const { run } = await import('../e2e/run.mjs');
let good = false;
try { good = await run({ app, server, smart: `http://localhost:${smart}`, codes, faults, only: process.argv.slice(2).filter((x) => !x.startsWith('--')).join(' ') }); } catch (e) { say(`\n${e.stack ?? e}`); }
rmSync(files, { recursive: true, force: true });               // the folder this test made for itself
await db.query(`drop database ${name} with (force)`).catch(() => {}); await db.end();
end(good ? 0 : 1);
