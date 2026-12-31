import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { start } from './kit.js';

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 65)]), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 66)]);
const kept = new Map<string, Buffer>();
const files = { async put(k: string, d: Buffer) { kept.set(k, d); }, async get(k: string) { return kept.get(k)!; }, async remove(k: string) { kept.delete(k); } };
let k: Awaited<ReturnType<typeof start>>;
before(async () => { k = await start({ files }); });
after(() => k.stop());
const today = new Date().toISOString().slice(0, 10), days = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const picture = (token: string, day: string, b: Buffer) => k.app.inject({ method: 'PUT', url: `/journal/${day}/photo`, payload: b, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' } });

test('a page a day: up to 150 words, today or earlier, and only for the writer', async () => {
  const a = await k.person('Asha'), b = await k.person('Ben'), home = await k.home(a, b);
  await a.go('PATCH', '/me', { timeZone: 'UTC' });
  assert.deepEqual(await a.go('GET', `/journal/${today}`), { page: null });
  await a.go('PUT', `/journal/${today}`, { text: 'A quiet day' });
  await a.go('PUT', `/journal/${today}`, { text: 'A quiet and happy day' });
  await a.go('PUT', `/journal/${days(-1)}`, { text: Array(150).fill('day').join(' ') });
  assert.equal((await a.go('PUT', `/journal/${today}`, { text: Array(151).fill('day').join(' ') }, 400)).error, 'bad_request');
  await a.go('PUT', `/journal/${days(2)}`, { text: 'Too soon' }, 400);
  assert.deepEqual((await a.go('GET', '/journal')).map((p: any) => [p.day, p.text.slice(0, 9), p.photo]), [[today, 'A quiet a', null], [days(-1), 'day day d', null]]);
  assert.equal((await a.go('GET', `/journal?before=${today}`)).length, 1);
  assert.deepEqual(await b.go('GET', '/journal'), []); assert.deepEqual(await b.go('GET', `/journal/${today}`), { page: null });
  await b.go('DELETE', `/journal/${today}`, undefined, 404);
  await b.go('POST', '/shares', { id: crypto.randomUUID(), personId: a.id, kind: 'journal' }, 400);
  // Not even the words are readable in the database itself, and the worker cannot open the table.
  const raw = await k.raw.query('select sealed from journal_page'); assert.ok(raw.rows.every((r) => !r.sealed.toString('latin1').includes('quiet')));
  await assert.rejects(k.db.worker((t) => t.all('select * from journal_page')), /permission denied/);
  assert.ok(home);
});
test('one picture a day, encrypted, and gone from the file store after it is replaced or deleted', async () => {
  const { sweepFiles } = await import('../src/sending.js');
  const a = await k.person('Chen'), b = await k.person('Dia'); kept.clear(); await a.go('PATCH', '/me', { timeZone: 'UTC' });
  assert.equal((await picture(a.token, today, Buffer.from('%PDF-1.4 nope'))).json().error, 'picture_type');
  assert.equal((await picture(a.token, days(2), JPG)).statusCode, 400); assert.equal(kept.size, 0);
  assert.equal((await picture(a.token, today, JPG)).statusCode, 200);
  assert.ok(![...kept.values()][0]!.includes(JPG.subarray(4, 40)), 'stored encrypted');
  const see = (t: string) => k.app.inject({ method: 'GET', url: `/journal/${today}/photo`, headers: { authorization: `Bearer ${t}` } });
  const r = await see(a.token); assert.equal(r.headers['content-type'], 'image/jpeg'); assert.ok(r.rawPayload.equals(JPG));
  assert.equal((await see(b.token)).statusCode, 404);
  assert.equal((await picture(a.token, today, PNG)).statusCode, 200);
  await sweepFiles(k.db, files); assert.equal(kept.size, 1);
  assert.ok((await see(a.token)).rawPayload.equals(PNG));
  await a.go('PUT', `/journal/${today}`, { text: 'With a picture' }); assert.ok((await a.go('GET', `/journal/${today}`)).page.photo);
  await a.go('DELETE', `/journal/${today}/photo`); await sweepFiles(k.db, files); assert.equal(kept.size, 0);
  assert.equal((await a.go('GET', `/journal/${today}`)).page.text, 'With a picture');
  await picture(a.token, today, JPG); await a.go('DELETE', `/journal/${today}`); await sweepFiles(k.db, files); assert.equal(kept.size, 0);
  // Closing an account takes the pictures too.
  await picture(a.token, today, JPG); await k.raw.query('delete from person where id = $1', [a.id]); await sweepFiles(k.db, files); assert.equal(kept.size, 0);
});
test('words of danger bring help, and an export holds the journal', async () => {
  const a = await k.person('Esha'); await a.go('PATCH', '/me', { timeZone: 'UTC', country: 'AU' });
  assert.equal((await a.go('PUT', `/journal/${today}`, { text: 'I want to die' })).help.kind, 'crisis');
  const { exportEverything } = await import('../src/export.js');
  assert.deepEqual((await k.db.as(a.id, (t) => exportEverything(t, a.id)) as any).data.journal, [{ day: today, text: 'I want to die', hasPicture: false }]);
});
test('Supabase: the bucket is made private, a public one is refused, and the new key is not sent as a token', async () => {
  const { supabaseFiles } = await import('../src/files.js');
  const store = new Map<string, Buffer>(), seen: any[] = []; let bucket: any = null;
  const s = createServer((q, r) => { const c: Buffer[] = []; q.on('data', (d) => c.push(d)).on('end', () => {
    const b = Buffer.concat(c), u = q.url!; seen.push([q.method, u, q.headers.apikey, q.headers.authorization]);
    const send = (n: number, x: any) => { r.statusCode = n; r.end(Buffer.isBuffer(x) ? x : JSON.stringify(x)); };
    if (u === '/storage/v1/bucket/lifeora') return bucket ? send(200, bucket) : send(400, { error: 'Bucket not found' });
    if (u === '/storage/v1/bucket') { bucket = JSON.parse(b.toString()); return send(200, {}); }
    const key = u.replace('/storage/v1/object/lifeora/', '');
    if (q.method === 'POST') { store.set(key, b); return send(200, {}); }
    if (!store.has(key)) return send(400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    if (q.method === 'DELETE') { store.delete(key); return send(200, {}); } return send(200, store.get(key));
  }); });
  await new Promise<void>((d) => s.listen(0, d));
  try {
    const f = supabaseFiles(`http://localhost:${(s.address() as AddressInfo).port}/`, 'sb_secret_x');
    await f.ready!(); assert.equal(bucket.public, false); await f.ready!();
    await f.put('a/b', JPG, 'image/jpeg'); assert.ok((await f.get('a/b')).equals(JPG)); await f.remove('a/b'); await f.remove('a/b'); await assert.rejects(f.get('a/b'));
    assert.ok(seen.every((x) => x[2] === 'sb_secret_x' && x[3] === undefined));
    bucket.public = true; await assert.rejects(f.ready!(), /public/);
  } finally { s.close(); }
});
test('sending wakes up for a new alert and then rests', async () => {
  const { startSending } = await import('../src/sending.js');
  const a = await k.person('Fern'), sent: any[] = [];
  await k.raw.query("update person_session set push_token = 'tok' where person_id = $1", [a.id]);
  let reads = 0; const db = { worker: (f: any) => { reads++; return k.db.worker(f); } } as any;
  const s = startSending(db, { async send(m) { sent.push(...m); } }, files);
  await new Promise((r) => setTimeout(r, 1500)); const before = reads;
  await new Promise((r) => setTimeout(r, 1500)); assert.equal(reads, before, 'the database is left alone');
  await k.raw.query("insert into alert (id, person_id, type, title, body, link, dedupe_key, fire_at, planned_for, timed) values (gen_random_uuid(), $1, 'tasks', 'Hello', '', '/', 'x', now(), now(), true)", [a.id]);
  s.nudge(); await new Promise((r) => setTimeout(r, 3500)); await s.stop();
  assert.deepEqual(sent.map((m) => m.title), ['Hello']);
});

test('the chosen days become a PDF, only for the writer, with every letter it can print', async () => {
  const { readFileSync } = await import('node:fs'), real = readFileSync(new URL('../../assets/journal/green.jpg', import.meta.url));
  const a = await k.person('Farah'), b = await k.person('Gita'); await a.go('PATCH', '/me', { timeZone: 'UTC' });
  await a.go('PUT', `/journal/${today}`, { text: 'A walk 🌅 ❤️\n\nआज अच्छा दिन था। ਸਤ ਸ੍ਰੀ ਅਕਾਲ' }); await picture(a.token, today, real);
  await a.go('PUT', `/journal/${days(-1)}`, { text: Array(150).fill('extraordinarilywonderful').join(' ') }); await picture(a.token, days(-1), JPG);   // this picture is broken
  await a.go('PUT', `/journal/${days(-9)}`, { text: 'Too early' });
  const get = (who: string, q: string) => k.app.inject({ method: 'GET', url: `/journal/print?${q}`, headers: { authorization: `Bearer ${who}` } }), span = `from=${days(-1)}&to=${today}`;
  assert.deepEqual(await a.go('GET', `/journal/print/count?${span}`), { days: 2, pictures: 2, lettersMissing: false });
  const count = (r: { rawPayload: Buffer }) => r.rawPayload.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
  for (const template of ['green', 'blue', 'pink']) { const r = await get(a.token, `${span}&template=${template}`); assert.equal(r.statusCode, 200); assert.equal(r.headers['content-type'], 'application/pdf'); assert.match(String(r.headers['cache-control']), /no-store/); assert.ok(r.rawPayload.subarray(0, 5).equals(Buffer.from('%PDF-')) && r.rawPayload.toString('latin1').trimEnd().endsWith('%%EOF')); assert.ok(count(r) > 2, 'a long day runs on to more pages'); }
  assert.equal(count(await get(a.token, `from=${today}&to=${today}&template=pink`)), 1);
  assert.ok((await get(a.token, `from=${today}&to=${today}&template=green&pictures=no`)).rawPayload.length < (await get(a.token, `from=${today}&to=${today}&template=green`)).rawPayload.length - 100_000);
  assert.equal((await get(b.token, `${span}&template=green`)).statusCode, 404); assert.equal((await b.go('GET', `/journal/print/count?${span}`)).days, 0);
  assert.equal((await get(a.token, `from=${today}&to=${days(-1)}&template=green`)).statusCode, 400); assert.equal((await get(a.token, `${span}&template=red`)).statusCode, 400); assert.equal((await get(a.token, `from=2024-01-01&to=${today}&template=green`)).statusCode, 400);
  await a.go('PUT', `/journal/${days(-2)}`, { text: 'தமிழ்' }); assert.equal((await a.go('GET', `/journal/print/count?from=${days(-2)}&to=${today}`)).lettersMissing, true);
});
