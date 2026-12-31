// Sends one test code by email, to check MAIL_SCRIPT_URL and MAIL_SCRIPT_KEY in .env: npm run test:mail -- you@example.com
import { keys } from './lib.mjs';
const to = process.argv[2] ?? '', env = keys(), url = env.MAIL_SCRIPT_URL ?? '', key = env.MAIL_SCRIPT_KEY ?? '', stop = (s) => { console.log(s); process.exit(1); };
if (!to.includes('@')) stop('Add the address to send to, like this: npm run test:mail -- you@example.com');
if (!url || !key) stop('MAIL_SCRIPT_URL and MAIL_SCRIPT_KEY are not both in the file .env yet. SETUP.md says how to get them.');
if (!process.env.LIFEORA_MAIL_ANYWHERE && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) stop('MAIL_SCRIPT_URL should start with https://script.google.com/macros/s/ and end with /exec.');
const HELP = { key: 'The key is not the same as in the script. Run setUp in the script again and copy the key it shows.', limit: 'Google’s limit for today is used up. Try again tomorrow.', request: 'That address does not look right.', failed: 'Google could not send the email. In the script, open Executions on the left to see why.' };
let text = '';
try { text = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key, to, code: '123456' }), signal: AbortSignal.timeout(30_000) })).text(); } catch { stop('Google did not answer. Check your internet connection and try again.'); }
let x; try { x = JSON.parse(text); } catch { stop('The script did not answer as expected. In Deploy > Manage deployments, check that “Who has access” is Anyone.'); }
if (!x.ok) stop(HELP[x.why] ?? 'The script refused.');
console.log(`Sent. Look for the code 123456 in the inbox of ${to}. If it is not there in a minute, look in spam.`);
