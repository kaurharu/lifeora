import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { after, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { mailCode } from '../src/mail.js';

// Runs the real script file with stand-ins for Google's services, behind the same kind of redirect Google uses.
const sent: any[] = [], store: Record<string, string> = {}, log: string[] = []; let quota = 100;
const box: any = { console: { log: (s: string) => log.push(s), error: () => {} }, PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => store[k] ?? null, setProperty: (k: string, v: string) => { store[k] = v; } }) }, Utilities: { getUuid: () => crypto.randomUUID() }, MailApp: { getRemainingDailyQuota: () => quota, sendEmail: (m: any) => { sent.push(m); } }, ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s: string) => ({ setMimeType: () => s }) } };
runInNewContext(readFileSync(new URL('../../../scripts/gmail-code-sender.gs', import.meta.url), 'utf8'), box); box.setUp();
const key = log.join('\n').match(/MAIL_SCRIPT_KEY=(\w{64})/)![1]!; let html = false, last = '';
const s = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { if (q.method === 'POST') { last = html ? '<html>Sign in</html>' : box.doPost({ postData: { contents: b } }); r.writeHead(302, { location: '/answer' }); r.end(); } else r.end(last); }); });
await new Promise<void>((d) => s.listen(0, '127.0.0.1', d)); const url = `http://127.0.0.1:${(s.address() as any).port}/exec`; after(() => s.close());
const refused = (p: Promise<void>) => assert.rejects(p, (e: any) => e.code === 'unavailable');

test('a code goes out in one fixed email, and only with the key', async () => {
  await mailCode('asha@example.com', '012345', url, key); assert.equal(sent.length, 1); assert.equal(sent[0].to, 'asha@example.com'); assert.match(sent[0].body, /012345/);
  await refused(mailCode('asha@example.com', '012345', url, 'wrong')); await refused(mailCode('a@example.com,b@example.com', '012345', url, key)); await refused(mailCode('asha@example.com', 'Buy now', url, key)); assert.equal(sent.length, 1);
});
test('a used-up limit, a closed script or no answer is a plain refusal', async () => {
  quota = 0; await refused(mailCode('asha@example.com', '012345', url, key)); quota = 100; html = true; await refused(mailCode('asha@example.com', '012345', url, key)); await refused(mailCode('asha@example.com', '012345', 'http://127.0.0.1:1/', key)); assert.equal(sent.length, 1);
});
test('running setUp again keeps the same key', () => { box.setUp(); assert.ok(log.at(-1)!.endsWith(key)); });
