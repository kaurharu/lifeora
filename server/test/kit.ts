import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const ADMIN = process.env.TEST_DATABASE_URL ?? 'postgres://lifeora:lifeora@localhost:55432/postgres';
/** A fresh database and server for one test file. */
export async function start(outside: Record<string, unknown> = {}) {
  const name = `lifeora_test_${randomUUID().slice(0, 8)}`;
  const admin = new pg.Client({ connectionString: ADMIN }); await admin.connect();
  await admin.query(`create database ${name}`);
  const url = new URL(ADMIN); url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.href;
  await (await import('../src/migrate.js')).migrate(url.href);
  const codes = new Map<string, string>();
  const { createApp } = await import('../src/app.module.js');
  const app = await createApp({ sender: { async send(to: string, code: string) { codes.set(to, code); } }, ...outside } as any);
  const { Db } = await import('../src/db.js');
  const db = app.get(Db);
  const raw = new pg.Client({ connectionString: url.href }); await raw.connect();

  const call = async (token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await app.inject({ method: method as any, url: path, payload: body as any, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
  };
  const person = async (label: string) => {
    const to = `${label.toLowerCase()}-${randomUUID().slice(0, 6)}@example.com`;
    await call(null, 'POST', '/auth/code', { to });
    const v = await call(null, 'POST', '/auth/verify', { to, code: codes.get(to), adult: true, device: 'Test phone' });
    assert.equal(v.status, 201, JSON.stringify(v.body));
    const token = v.body.token as string;
    const go = async (method: string, path: string, body?: unknown, want = method === 'POST' ? 201 : 200, headers = {}) => {
      const r = await call(token, method, path, body, headers);
      assert.equal(r.status, want, `${label} ${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const me = await go('PATCH', '/me', { name: label });
    return { id: me.id as string, to, token, go };
  };
  type Person = Awaited<ReturnType<typeof person>>;
  const home = async (owner: Person, ...others: Person[]) => {
    const id = randomUUID();
    await owner.go('POST', '/households', { id, name: 'Test home' });
    for (const o of others) {
      const { link } = await owner.go('POST', `/households/${id}/invitations`, { id: randomUUID() });
      await o.go('POST', `/join/${link.split('/').pop()}`);
    }
    return id;
  };
  const stop = async () => { await raw.end(); await app.close(); await admin.query(`drop database ${name} with (force)`); await admin.end(); };
  return { app, db, raw, call, person, home, codes, stop };
}
export const uid = randomUUID;
export const IN = 'Asia/Kolkata';
export const inMinutes = (n: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + n * 60_000).toISOString();
export const range = (fromDays = -1, toDays = 14) => `from=${encodeURIComponent(new Date(Date.now() + fromDays * 864e5).toISOString())}&to=${encodeURIComponent(new Date(Date.now() + toDays * 864e5).toISOString())}`;
