import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { start, uid } from './kit.js';

let k: Awaited<ReturnType<typeof start>>;
before(async () => { k = await start(); });
after(() => k.stop());
const code = async (to: string) => { const r = await k.call(null, 'POST', '/auth/code', { to }); assert.equal(r.status, 201, JSON.stringify(r.body)); return k.codes.get(to.trim().toLowerCase())!; };
const enter = async (to: string) => { const r = await k.call(null, 'POST', '/auth/verify', { to, code: await code(to), adult: true, device: 't' }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body as { token: string; isNew: boolean }; };
const me = async (token: string) => (await k.call(token, 'GET', '/me')).body, pass = (to: string, password: string) => k.call(null, 'POST', '/auth/password', { to, password });

test('one inbox is one account, however it is typed', async () => {
  const a = await enter('Jo.Lee@Gmail.com'), id = (await me(a.token)).id; assert.equal(a.isNew, true);
  for (const to of [' jo.lee@gmail.com ', 'JOLEE@gmail.com', 'j.o.l.e.e@googlemail.com']) { const r = await enter(to); assert.equal(r.isNew, false, to); assert.equal((await me(r.token)).id, id, to); }
  // Dots and a plus sign can mean another person or another inbox elsewhere.
  for (const to of ['jo.lee@example.com', 'jolee@example.com', 'jolee+home@gmail.com']) assert.equal((await enter(to)).isNew, true, to);
  // The limit on codes counts the inbox, not the spelling.
  assert.equal((await k.call(null, 'POST', '/auth/code', { to: 'jol.ee@gmail.com' })).status, 201); assert.equal((await k.call(null, 'POST', '/auth/code', { to: 'jole.e@gmail.com' })).status, 429);
});
test('two sign-ins at the same moment still make one account', async () => {
  const { Auth } = await import('../src/auth.js'), auth = k.app.get(Auth), ids = await Promise.all(Array.from({ length: 8 }, (_, n) => auth.open(uid(), n % 2 ? 'twin@gmail.com' : 't.win@gmail.com')));
  assert.equal(new Set(ids).size, 1);
});
test('accounts made before the rule both stay open, each by its own spelling', async () => {
  const [x, y] = [uid(), uid()]; await k.raw.query("insert into person (id, email, adult_confirmed_at, created_at) values ($1, 'old.one@gmail.com', now(), now() - interval '2 days'), ($2, 'oldone@gmail.com', now(), now())", [x, y]);
  assert.equal((await me((await enter('old.one@gmail.com')).token)).id, x); assert.equal((await me((await enter('oldone@gmail.com')).token)).id, y); assert.equal((await me((await enter('o.ldone@gmail.com')).token)).id, x);
});
test('a deleted account frees its email for a new one', async () => {
  const a = await enter('again@example.com'), id = (await me(a.token)).id; assert.equal((await k.call(a.token, 'DELETE', '/me', undefined, { 'x-confirm': 'delete' })).status, 200);
  const b = await enter('again@example.com'); assert.equal(b.isNew, true); assert.notEqual((await me(b.token)).id, id);
});
test('a password: set with a code, sign in, change, forget', async () => {
  const to = 'pat@example.com', a = await enter(to), other = await enter(to), put = (body: object, token = a.token) => k.call(token, 'PUT', '/me/password', body);
  assert.equal((await me(a.token)).hasPassword, false); assert.equal((await pass(to, 'green river lamp')).body.error, 'password_wrong');
  assert.equal((await put({ password: 'green river lamp' })).status, 400, 'needs proof'); assert.equal((await put({ password: 'green river lamp', old: 'x' })).body.error, 'password_wrong');
  assert.equal((await put({ password: 'short', code: '123456' })).body.error, 'password_weak'); assert.equal((await put({ password: 'password123', code: '123456' })).body.error, 'password_weak'); assert.equal((await put({ password: 'green river lamp', code: '000000' })).body.error.startsWith('code_'), true);
  const set = await put({ password: 'green river lamp', code: await code(to) }); assert.equal(set.status, 200, JSON.stringify(set.body)); assert.equal(set.body.hasPassword, true); assert.ok(!JSON.stringify(set.body).includes('scrypt'));
  assert.equal((await k.call(other.token, 'GET', '/me')).status, 401, 'other devices are signed out'); assert.equal((await k.call(a.token, 'GET', '/me')).status, 200);
  const b = await pass('PAT@example.com', 'green river lamp'); assert.equal(b.status, 201); assert.equal((await me(b.body.token)).email, to);
  assert.equal((await pass(to, 'Green river lamp')).status, 400); assert.equal((await pass('nobody@example.com', 'green river lamp')).body.error, 'password_wrong');
  assert.equal((await put({ password: 'blue table seven', old: 'green river lamp' })).status, 200); assert.equal((await pass(to, 'green river lamp')).status, 400); assert.equal((await pass(to, 'blue table seven')).status, 201);
  // Never shown, never exported, never readable by the app's own database role.
  const all = JSON.stringify((await k.call(a.token, 'GET', '/me/export')).body); assert.ok(!all.includes('scrypt')); assert.ok(!(await k.raw.query('select hash from person_password')).rows.some((r) => r.hash.includes('blue')));
});
test('guessing is stopped, even many at once, and a code still works', async () => {
  const to = 'lock@example.com', a = await enter(to); await k.call(a.token, 'PUT', '/me/password', { password: 'seven quiet birds', code: await code(to) });
  const all = await Promise.all(Array.from({ length: 12 }, (_, n) => pass(to, `wrong guess ${n}`))); assert.equal(all.filter((r) => r.body.error === 'password_wrong').length, 5); assert.equal(all.filter((r) => r.status === 429).length, 7);
  assert.equal((await pass(to, 'seven quiet birds')).body.error, 'password_locked'); assert.equal((await enter(to)).isNew, false);
  await k.raw.query("update person_password set locked_until = now() - interval '1 second'"); assert.equal((await pass(to, 'seven quiet birds')).status, 201);
});
test('an email joins a phone account, but never takes one from someone else', async () => {
  const a = await enter('+61412345678'), put = async (to: string, c?: string) => k.call(a.token, 'PUT', '/me/contact', { to, code: c ?? await code(to) }); await enter('taken@example.com');
  assert.equal((await put('taken@example.com')).body.error, 'contact_taken'); assert.equal((await put('mine@example.com', '000000')).status, 409);
  const r = await put('mine@example.com'); assert.equal(r.body.email, 'mine@example.com', JSON.stringify(r.body)); assert.equal((await me((await enter('mine@example.com')).token)).id, r.body.id); assert.equal((await put('second@example.com')).body.error, 'contact_taken');
});
test('a phone number written in About you signs nobody in', async () => {
  const a = await enter('num@example.com'); assert.equal((await k.call(a.token, 'PATCH', '/me', { ownPhone: '+61498765432' })).body.ownPhone, '+61498765432'); assert.equal((await k.call(a.token, 'PATCH', '/me', { ownPhone: '0498' })).status, 400);
  assert.equal((await enter('+61498765432')).isNew, true);
});
test('a full Lifeora takes no new people, and strangers cannot use up the emails', async () => {
  const { config } = await import('../src/config.js'), old = { ...config }, ask = async (to: string) => (await k.call(null, 'POST', '/auth/code', { to })).body; await enter('inside@example.com');
  try {
    config.maxPeople = 1; assert.equal((await ask('outside@example.com')).error, 'full'); assert.equal((await ask('inside@example.com')).sent, true);
    config.maxPeople = 0; const c = await code('late@example.com'); config.maxPeople = 1; assert.equal((await k.call(null, 'POST', '/auth/verify', { to: 'late@example.com', code: c, adult: true })).body.error, 'full');
    config.maxPeople = 0; config.newCodes = 3; for (let n = 0; n < 5; n++) await ask(`stranger${n}@example.com`); assert.equal((await ask('stranger9@example.com')).error, 'too_many'); assert.equal((await ask('inside@example.com')).sent, true);
  } finally { Object.assign(config, old); }
});
