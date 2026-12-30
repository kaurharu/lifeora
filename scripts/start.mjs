// Starts all of Lifeora on this computer: the database, the server and the app. It asks no questions.
// It stops older copies of Lifeora first. If another program uses a port, Lifeora takes the next free one.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..')), LOG = join(ROOT, 'lifeora.log'), WIN = process.platform === 'win32';
const say = (s = '') => console.log(s), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const running = [];
let ending = false;
function end(code = 0, message) {
  if (ending) return; ending = true;
  if (message) say(`\n${message}`);
  for (const p of running) if (p.exitCode === null && p.signalCode === null) try { WIN ? p.kill() : process.kill(-p.pid, 'SIGTERM'); } catch { /* already gone */ }
  setTimeout(() => process.exit(code), 700);
}
const stopWith = (message) => { end(1, message); return new Promise(() => {}); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => end(0, 'Lifeora has stopped.'));
const quiet = (cmd, args, options = {}) => { try { return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: WIN, ...options }).trim(); } catch (e) { if (options.must) throw e; return null; } };

/** Runs one step and shows what it printed only if it fails. */
async function step(label, cmd, args, env = {}, mayWait = () => false) {
  if (label) process.stdout.write(`${label}… `);
  const out = [], p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN, shell: WIN }); running.push(p);
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out.push(d); appendFileSync(LOG, d); });
  const code = await new Promise((r) => { p.on('close', r); p.on('error', (e) => { out.push(Buffer.from(e.message)); r(1); }); });
  running.splice(running.indexOf(p), 1);
  if (ending) return new Promise(() => {});
  const text = Buffer.concat(out).toString();
  if (!code || !mayWait(text)) say(code ? 'did not work' : 'done');
  return { ok: !code, text };
}
/** The lines that name the error, then the last ones. */
const tail = (s) => { const l = s.split('\n').filter((x) => x.trim()), named = l.filter((x) => /error/i.test(x)).slice(0, 4); return [...new Set([...named, ...l.slice(-10)])].join('\n'); };
const must = async (...a) => { const r = await step(...a); if (!r.ok) await stopWith(`${tail(r.text)}\n\nLifeora could not start. Copy the lines above and send them to Claude.`); return r; };

// Ports
const listens = (port, host) => new Promise((r) => { const s = net.createServer(); s.once('error', (e) => r(e.code === 'EADDRINUSE' || e.code === 'EACCES')); s.listen({ port, host, exclusive: true }, () => s.close(() => r(false))); });
const busy = async (port) => (await listens(port, '127.0.0.1')) || (await listens(port, undefined));
const free = async (from) => { for (let p = from; p < from + 50; p++) if (!(await busy(p))) return p; return stopWith('No free port was found. Restart your computer and try again.'); };
/** True only for a program that runs from a Lifeora folder. Nothing else is ever stopped. */
function isOurs(pid) {
  const cwd = quiet('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'])?.split('\n').find((l) => l.startsWith('n'))?.slice(1);
  for (let d = cwd; d && d !== dirname(d); d = dirname(d)) try { if (JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name === 'lifeora') return true; } catch { /* look one folder up */ }
  return false;
}
async function stopOldCopies() {
  if (WIN) return;
  const found = quiet('lsof', ['-nP', '-t', '-iTCP:8080-8099', '-sTCP:LISTEN']), old = [...new Set((found ?? '').split('\n').filter(Boolean))].filter((p) => Number(p) !== process.pid && isOurs(p));
  if (!old.length) return;
  const send = (s) => { for (const p of old) try { process.kill(Number(p), s); } catch { /* already gone */ } }, alive = () => old.some((p) => { try { process.kill(Number(p), 0); return true; } catch { return false; } });
  send('SIGTERM'); for (let i = 0; i < 30 && alive(); i++) await wait(100); if (alive()) { send('SIGKILL'); await wait(300); }
  say('Stopped an older copy of Lifeora that was still running.');
}

/** Starts the database in Docker and gives its address. */
async function database() {
  if (quiet('docker', ['--version']) === null) await stopWith('Lifeora needs Docker Desktop for its database.\nInstall it from https://www.docker.com/products/docker-desktop/ and run npm start again.');
  if (quiet('docker', ['info']) === null) {
    say('Docker Desktop is not running. Opening it, which can take a minute…');
    if (process.platform === 'darwin') quiet('open', ['-a', 'Docker']);
    for (let i = 0; i < 60 && quiet('docker', ['info']) === null; i++) await wait(2000);
    if (quiet('docker', ['info']) === null) await stopWith('Docker Desktop did not start. Open it yourself, wait until it says it is running, and run npm start again.');
  }
  const where = () => quiet('docker', ['compose', 'port', 'database', '5432'])?.match(/:(\d+)$/)?.[1];
  let port = where();                                         // already running: keep it as it is
  if (!port || port === '0') {
    port = String(await free(55432));
    await must('Starting the database', 'docker', ['compose', 'up', '-d'], { LIFEORA_DB_PORT: port }); port = where() ?? port;
  }
  return `postgres://lifeora:lifeora@localhost:${port}/lifeora`;
}
/** Keys a person put in .env. The other lines there are for a hosted server and are not used here. */
function keys() {
  const out = {}, file = join(ROOT, '.env');
  if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) { const m = l.match(/^\s*(ANTHROPIC_API_KEY|SEAL_KEY|AUTH_SECRET|ASSISTANT)\s*=\s*(.*?)\s*$/), v = m?.[2].replace(/^(["'])(.*)\1$/, '$2'); if (v) out[m[1]] = v; }
  return out;
}
function keepRunning(name, args, cwd, env, onLine) {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !WIN }), recent = []; running.push(p);
  for (const s of [p.stdout, p.stderr]) { let rest = ''; s.on('data', (d) => { appendFileSync(LOG, d); const lines = (rest + d).split('\n'); rest = lines.pop(); for (const l of lines) { recent.push(l); if (recent.length > 40) recent.shift(); onLine?.(l); } }); }
  p.on('exit', (code, signal) => { if (ending) return; signal || code === 143 ? end(0, 'This copy of Lifeora was stopped, because it was started again in another window.') : end(1, `${tail(recent.join('\n'))}\n\nThe ${name} stopped. Copy the lines above and send them to Claude.`); });
}
const answers = async (url, tries) => { for (let i = 0; i < tries && !ending; i++) { try { if ((await fetch(url, { signal: AbortSignal.timeout(60_000) })).ok) return true; } catch { /* not yet */ } await wait(500); } return false; };

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 9)) await stopWith(`Lifeora needs Node.js 22.9 or newer. This computer has ${process.versions.node}. Install the newest from https://nodejs.org.`);
writeFileSync(LOG, ''); say('Starting Lifeora. This can take a minute.\n');
await stopOldCopies();
const lock = join(ROOT, 'package-lock.json'), had = join(ROOT, 'node_modules', '.package-lock.json');
if (!existsSync(had) || statSync(lock).mtimeMs > statSync(had).mtimeMs) await must('Installing what is new', 'npm', ['install', '--no-audit', '--no-fund']);
const url = process.env.LIFEORA_DATABASE_URL ?? await database();
await must('Preparing the server', 'npm', ['run', 'build']);
const api = await free(8080), web = await free(Math.max(8081, api + 1)), app = `http://localhost:${web}`, server = `http://localhost:${api}`;
const env = { ...keys(), NODE_ENV: 'development', DATABASE_URL: url, PORT: String(api), WEB_ORIGIN: app };
for (let i = 0; ; i++) {                                      // a new database needs a few seconds before it answers
  const notYet = (text) => i < 20 && /ECONNREFUSED|ECONNRESET|starting up|terminated unexpectedly/i.test(text);
  const r = await step(i ? '' : 'Preparing the database', process.execPath, [join(ROOT, 'server/dist/src/migrate.js')], env, notYet);
  if (r.ok) break;
  if (!notYet(r.text)) await stopWith(`${tail(r.text)}\n\nThe database could not be prepared. Copy the lines above and send them to Claude.`);
  await wait(2000);
}
mkdirSync(join(ROOT, 'server/.data'), { recursive: true });
keepRunning('server', ['dist/src/main.js'], join(ROOT, 'server'), env, (l) => { const m = l.match(/^Sign-in code for (.+): (\d{6})/); if (m) say(`\n   Your sign-in code is ${m[2]}   (for ${m[1]})\n`); else if (/^(unexpected|sending|files|assistant)\b/.test(l)) say(`   Server: ${l}`); });
if (!(await answers(`${server}/health`, 60))) await stopWith('The server did not answer. Send the file lifeora.log to Claude.');
process.stdout.write('Preparing the app… ');
const expo = [join(ROOT, 'node_modules/expo/bin/cli'), join(ROOT, 'app/node_modules/expo/bin/cli')].find(existsSync);
keepRunning('app', [expo, 'start', '--port', String(web)], join(ROOT, 'app'), { EXPO_PUBLIC_API_URL: server, EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1', NODE_ENV: 'development' });
if (!(await answers(app, 120))) await stopWith('The app did not answer. Send the file lifeora.log to Claude.');
if (ending) await new Promise(() => {});
say(`done\n\n   Lifeora is running. Open ${app}\n\n   Your sign-in code will appear here. No text message or email is sent.\n   Keep this window open. To stop Lifeora, press Ctrl and C.\n`);
if (process.platform === 'darwin' && !process.env.LIFEORA_NO_OPEN) quiet('open', [app]);
