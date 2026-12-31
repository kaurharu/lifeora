// Lists the Lifeora accounts on this computer. It only looks: nothing is changed, sent or deleted.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { database, quiet, ROOT, say, stopWith } from './lib.mjs';

const url = process.env.LIFEORA_DATABASE_URL ?? await database();
const pg = createRequire(join(ROOT, 'server/package.json'))('pg'), db = new pg.Client({ connectionString: url });
try { await db.connect(); } catch (e) { await stopWith(`The database did not answer (${e.code ?? e.message}). Run npm start first, leave it open, and run this again in a second window.`); }
await db.query('set default_transaction_read_only = on');
if (!(await db.query("select to_regclass('public.person') as t")).rows[0].t) await stopWith('There are no accounts yet. Run npm start first.');
const people = (await db.query('select id, name, email, phone, created_at, setup_done_at, closed_at from person order by created_at')).rows;
// Everything a person owns, counted table by table.
const tables = (await db.query("select c.table_name as t from information_schema.columns c join information_schema.tables b using (table_schema, table_name) where c.table_schema = 'public' and c.column_name = 'owner_id' and b.table_type = 'BASE TABLE'")).rows.map((r) => r.t);
const count = new Map(); for (const t of tables) for (const r of (await db.query(`select owner_id, count(*)::int as n from "${t}" group by 1`)).rows) count.set(r.owner_id, (count.get(r.owner_id) ?? 0) + r.n);
const seen = new Map((await db.query('select person_id, max(last_seen_at) as at from person_session group by 1')).rows.map((r) => [r.person_id, r.at]));
await db.end();

const when = (d) => (d ? new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short' }).format(d) : 'never');
const inbox = (e) => { const [n, h] = e.toLowerCase().split('@'); return /^(gmail|googlemail)\.com$/.test(h) ? `${n.replaceAll('.', '')}@gmail.com` : e.toLowerCase(); };
say(`\nAccounts in Lifeora on this computer: ${people.length}\n`);
people.forEach((p, i) => say(`${i + 1}. Signs in with: ${[p.email, p.phone].filter(Boolean).join(' and ')}\n   Name: ${p.name || '(none)'}\n   Made: ${when(p.created_at)}\n   Last used: ${when(seen.get(p.id))}\n   Things saved: ${count.get(p.id) ?? 0}${p.setup_done_at ? '' : '\n   Setup was not finished'}${p.closed_at ? '\n   Deleted by its owner, and removed for good after 7 days' : ''}\n`));

const live = people.filter((p) => !p.closed_at), boxes = live.filter((p) => p.email).map((p) => inbox(p.email)), found = [];
if (new Set(boxes).size < boxes.length) found.push('Two accounts use the same inbox, written in two ways.');
if (new Set(boxes).size > 1) found.push('There are accounts with different emails.');
if (live.filter((p) => !p.email).length > 1) found.push('There are accounts with different phone numbers.');
if (live.some((p) => p.email) && live.some((p) => !p.email)) found.push('One account was made with an email and another with a phone number.');
if (live.length === 1) found.push('There is only one account in this database.');
const others = (quiet('docker', ['volume', 'ls', '--format', '{{.Name}}']) ?? '').split('\n').filter((v) => /lifeora-data$/.test(v) && v !== 'lifeora_lifeora-data');
if (others.length) found.push(`Lifeora was also started from another folder, which made ${others.length} more database(s) with their own accounts: ${others.join(', ')}.`);
say(`What this shows:\n${(found.length ? found : ['Nothing unusual.']).map((f) => `- ${f}`).join('\n')}\n\nThe lines under "What this shows" hold no personal details, so you can copy them to Claude.`);
process.exit(0);
