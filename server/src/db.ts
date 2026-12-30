import pg from 'pg';
import { config } from './config.js';

pg.types.setTypeParser(1082, (v) => v);             // dates stay "YYYY-MM-DD"
pg.types.setTypeParser(1083, (v) => v.slice(0, 5)); // times stay "HH:MM"
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(20, Number);

export type Row = Record<string, any>;
const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
export const snake = (k: string) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

export class Tx {
  constructor(private readonly c: pg.PoolClient) {}
  async all<T = Row>(sql: string, ...args: unknown[]): Promise<T[]> {
    const r = await this.c.query(sql, args);
    return r.rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v]))) as T[];
  }
  async one<T = Row>(sql: string, ...args: unknown[]): Promise<T | undefined> { return (await this.all<T>(sql, ...args))[0]; }
  /** Runs a change and returns how many rows it touched. */
  async run(sql: string, ...args: unknown[]): Promise<number> { return (await this.c.query(sql, args)).rowCount ?? 0; }
  async insert(table: string, values: Row, onConflict = ''): Promise<number> {
    const k = Object.keys(values).filter((x) => values[x] !== undefined);
    return this.run(`insert into ${table} (${k.map(snake).join(', ')}) values (${k.map((_, i) => `$${i + 1}`).join(', ')}) ${onConflict}`, ...k.map((x) => values[x]));
  }
  async update(table: string, id: string, values: Row, extra = ''): Promise<number> {
    const k = Object.keys(values).filter((x) => values[x] !== undefined);
    if (!k.length) return (await this.one(`select 1 from ${table} where id = $1`, id)) ? 1 : 0;
    return this.run(`update ${table} set ${k.map((x, i) => `${snake(x)} = $${i + 2}`).join(', ')} where id = $1 ${extra}`, id, ...k.map((x) => values[x]));
  }
}

export class Db {
  readonly pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
  // A database that pauses closes idle connections. The next request opens a new one.
  constructor() { this.pool.on('error', (e) => console.error('database connection closed:', e.message)); }
  private async tx<T>(role: string, userId: string | null, fn: (t: Tx) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${role}`);
      await c.query("select set_config('app.user_id', $1, true)", [userId ?? '']);
      const out = await fn(new Tx(c));
      await c.query('commit');
      return out;
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  }
  /** Everything in here runs under the database's row-level rules for this person. */
  as<T>(personId: string, fn: (t: Tx) => Promise<T>) { return this.tx('lifeora_app', personId, fn); }
  /** Before anyone is signed in. Sees no private rows. */
  nobody<T>(fn: (t: Tx) => Promise<T>) { return this.tx('lifeora_app', null, fn); }
  worker<T>(fn: (t: Tx) => Promise<T>) { return this.tx('lifeora_worker', null, fn); }
  onModuleDestroy() { return this.pool.end(); }
}
