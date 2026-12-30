import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from './config.js';

const DIR = fileURLToPath(new URL('../../../db/migrations/', import.meta.url));

export async function migrate(url = config.databaseUrl): Promise<string[]> {
  // Changes to the tables need Neon's direct address, not the pooled one.
  const c = new pg.Client({ connectionString: url.replace('-pooler.', '.') });
  await c.connect();
  const ran: string[] = [];
  try {
    await c.query('select pg_advisory_lock(727272)');
    await c.query('create table if not exists migration (name text primary key, at timestamptz not null default now())');
    const done = new Set((await c.query('select name from migration')).rows.map((r) => r.name));
    for (const f of (await readdir(DIR)).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query('begin');
      try {
        await c.query(await readFile(DIR + f, 'utf8'));
        await c.query('insert into migration (name) values ($1)', [f]);
        await c.query('commit');
      } catch (e) { await c.query('rollback'); throw new Error(`${f}: ${(e as Error).message}`); }
      ran.push(f);
    }
    await c.query('grant lifeora_app, lifeora_worker to current_user');
  } finally { await c.end(); }
  return ran;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log('Applied:', (await migrate()).join(', ') || 'nothing new');
