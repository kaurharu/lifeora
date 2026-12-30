import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { IN, inMinutes, range, start, uid } from './kit.js';

let k: Awaited<ReturnType<typeof start>>;
const hours: any[] = [];
before(async () => {
  for (let d = 0; d < 4; d++) for (let h = 0; h < 24; h++) hours.push({ at: `${new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:00`, temp: 27, humidity: 50, rainChance: h >= 16 ? 80 : 5, rainMm: h >= 16 ? 2 : 0 });
  k = await start({ weather: { async forecast() { return { timeZone: 'UTC', updatedAt: new Date().toISOString(), now: { temp: 27, code: 0 }, hours }; }, async search() { return []; } } });
});
after(() => k.stop());
const task = (o: object = {}) => ({ kind: 'task', title: 'Renew passport', timeZone: IN, ...o });

test('every route names the permission it needs', async () => {
  const { CONTROLLERS } = await import('../src/app.module.js');
  let n = 0;
  for (const c of CONTROLLERS) for (const m of Object.getOwnPropertyNames(c.prototype).filter((x) => x !== "constructor")) {
    const f = Object.getOwnPropertyDescriptor(c.prototype, m)?.value; if (typeof f !== 'function') continue;
    if (Reflect.getMetadata('path', f) !== undefined) { n++; assert.ok(Reflect.getMetadata('needs', f), `${c.name}.${m}`); }
  }
  assert.ok(n > 40);
});
test('every table with data has row-level rules', async () => {
  const r = await k.raw.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity and relname <> 'migration'");
  assert.deepEqual(r.rows, []);
});
test('sign-in needs an adult, a correct code, and stops guessing', async () => {
  const to = 'new@example.com';
  await k.call(null, 'POST', '/auth/code', { to });
  assert.equal((await k.call(null, 'POST', '/auth/verify', { to, code: k.codes.get(to) })).body.error, 'adult_needed');
  const wrong = k.codes.get(to) === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await k.call(null, 'POST', '/auth/verify', { to, code: wrong, adult: true })).body.error, 'code_wrong');
  assert.equal((await k.call(null, 'POST', '/auth/verify', { to, code: k.codes.get(to), adult: true })).body.error, 'code_expired');
  for (let i = 0; i < 4; i++) assert.equal((await k.call(null, 'POST', '/auth/code', { to })).status, 201);
  assert.equal((await k.call(null, 'POST', '/auth/code', { to })).status, 429);
  assert.equal((await k.call('nonsense', 'GET', '/me')).status, 401);
});
test('the same person signs in again to the same account', async () => {
  const a = await k.person('again');
  await k.call(null, 'POST', '/auth/code', { to: a.to });
  const v = await k.call(null, 'POST', '/auth/verify', { to: a.to, code: k.codes.get(a.to) });
  assert.equal(v.body.isNew, false);
  assert.equal((await k.call(v.body.token, 'GET', '/me')).body.id, a.id);
  const devices = await a.go('GET', '/me/devices');
  assert.equal(devices.length, 2);
  await a.go('DELETE', '/me/devices/others');
  assert.equal((await k.call(v.body.token, 'GET', '/me')).status, 401);
});
test('setup answers are saved, and bad ones are refused', async () => {
  const a = await k.person('asha');
  const me = await a.go('PATCH', '/me', { language: 'hi', currency: 'AUD', country: 'AU', work: { kinds: ['job'], hours: 'rotating', shifts: [{ name: 'Night', start: '22:00', end: '06:00' }] }, family: { children: 'yes' }, modules: ['plan', 'children'], alerts: { quietFrom: '21:00' }, setupDone: true });
  assert.equal(me.currency, 'AUD'); assert.equal(me.work.shifts[0].name, 'Night'); assert.equal(me.alerts.quietFrom, '21:00'); assert.equal(me.alerts.quietTo, '07:00'); assert.ok(me.setupDoneAt);
  await a.go('PATCH', '/me', { currency: 'rupees' }, 400);
  await a.go('PATCH', '/me', { role: 'admin' }, 400);
});
test('tasks: save twice, repeat, tick one day, undo, delete, restore', async () => {
  const a = await k.person('asha'), id = uid();
  const body = task({ startsAt: inMinutes(60), repeat: { freq: 'day' } });
  await a.go('PUT', `/tasks/${id}`, body); await a.go('PUT', `/tasks/${id}`, body);
  let p = await a.go('GET', `/plan?${range(0, 5)}`);
  assert.equal(p.items.length, 5);
  await a.go('PUT', `/tasks/${id}/done`, { done: true, day: p.items[1].day });
  p = await a.go('GET', `/plan?${range(0, 5)}`);
  assert.deepEqual(p.items.map((i: any) => i.done), [false, true, false, false, false]);
  await a.go('PUT', `/tasks/${id}/done`, { done: false, day: p.items[1].day });
  assert.ok((await a.go('GET', `/plan?${range(0, 5)}`)).items.every((i: any) => !i.done));
  await a.go('DELETE', `/tasks/${id}`); assert.equal((await a.go('GET', `/plan?${range(0, 5)}`)).items.length, 0);
  await a.go('POST', `/tasks/${id}/restore`); assert.equal((await a.go('GET', `/plan?${range(0, 5)}`)).items.length, 5);
  await a.go('PUT', `/tasks/${uid()}`, task({ kind: 'event', startsAt: inMinutes(5) }), 400);
});
test('private items stay private; shared ones can be seen but not changed', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), c = await k.person('stranger');
  const h = await k.home(a, b), secret = uid(), shared = uid();
  await a.go('PUT', `/tasks/${secret}`, task({ title: 'Doctor', startsAt: inMinutes(60) }));
  await a.go('PUT', `/tasks/${shared}`, task({ title: 'Dinner', startsAt: inMinutes(90), householdId: h }));
  assert.deepEqual((await b.go('GET', `/plan?${range()}`)).items.map((i: any) => i.title), ['Dinner']);
  assert.equal((await c.go('GET', `/plan?${range()}`)).items.length, 0);
  await b.go('GET', `/tasks/${secret}`, undefined, 404);
  await b.go('PUT', `/tasks/${secret}`, task(), 409);
  await b.go('PUT', `/tasks/${shared}`, task({ title: 'Hacked' }), 403);
  await b.go('DELETE', `/tasks/${shared}`, undefined, 403);
  await c.go('PUT', `/tasks/${uid()}`, task({ householdId: h }), 403);
  await b.go('PUT', `/tasks/${shared}/done`, { done: true });
  assert.equal((await a.go('GET', `/plan?${range()}`)).items.find((i: any) => i.id === shared).done, true);
});
test('warns about overlaps and offers free times', async () => {
  const a = await k.person('asha');
  const at = new Date(Date.now() + 2 * 864e5); at.setUTCHours(5, 0, 0, 0);
  const span = { startsAt: at.toISOString(), endsAt: new Date(at.getTime() + 36e5).toISOString(), timeZone: IN };
  await a.go('PUT', `/tasks/${uid()}`, task({ kind: 'event', title: 'Team meeting', ...span, isProtected: true }));
  const r = await a.go('POST', '/plan/check', span);
  assert.equal(r.clashes[0].title, 'Team meeting'); assert.equal(r.clashes[0].isProtected, true);
  assert.equal(r.free.length, 4);
  for (const f of r.free) assert.ok(new Date(f.to) <= at || new Date(f.from) >= new Date(span.endsAt));
});
test('household roles', async () => {
  const [own, adm, mem, out] = [await k.person('owner'), await k.person('admin'), await k.person('member'), await k.person('outsider')];
  const h = await k.home(own, adm, mem), H = `/households/${h}`;
  await own.go('PATCH', `${H}/members/${adm.id}`, { role: 'admin' });
  await adm.go('PATCH', H, { area: 'Baner' }); await mem.go('PATCH', H, { area: 'x' }, 403); await out.go('GET', H, undefined, 404); await out.go('PATCH', H, { area: 'x' }, 404);
  await mem.go('POST', `${H}/invitations`, { id: uid() }, 403); await adm.go('PATCH', `${H}/members/${mem.id}`, { role: 'admin' }, 403);
  await mem.go('DELETE', H, undefined, 403); await adm.go('DELETE', H, undefined, 403); await adm.go('DELETE', `${H}/members/${own.id}`, undefined, 409);
  await mem.go('DELETE', `${H}/members/${adm.id}`, undefined, 403);
  await own.go('DELETE', `${H}/members/${own.id}`, undefined, 409);
  await own.go('PATCH', `${H}/members/${adm.id}`, { role: 'owner' });
  await own.go('DELETE', `${H}/members/${own.id}`); await own.go('GET', H, undefined, 404);
  await adm.go('DELETE', H); await mem.go('GET', H, undefined, 404);
});
test('invitations work once, and can be cancelled', async () => {
  const a = await k.person('owner'), b = await k.person('b'), c = await k.person('c'), h = await k.home(a);
  const one = await a.go('POST', `/households/${h}/invitations`, { id: uid() }), t = one.link.split('/').pop();
  assert.equal((await b.go('GET', `/join/${t}`)).householdName, 'Test home');
  await b.go('POST', `/join/${t}`); await c.go('POST', `/join/${t}`, undefined, 409);
  const two = await a.go('POST', `/households/${h}/invitations`, { id: uid() });
  await a.go('DELETE', `/invitations/${two.id}`); await c.go('POST', `/join/${two.link.split('/').pop()}`, undefined, 409); await c.go('POST', '/join/nothing', undefined, 404);
});
const chore = (h: string | null, o: object = {}) => ({ householdId: h, title: 'Dishes', timeZone: IN, startsAt: inMinutes(60), repeat: { freq: 'day' }, ...o });
test('chores rotate, and only the person whose turn it is can finish one', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), h = await k.home(a, b), id = uid();
  await b.go('PUT', `/chores/${uid()}`, chore(h), 403);
  await a.go('PUT', `/chores/${id}`, chore(h, { assignees: [a.id, b.id] }));
  const jobs = await a.go('GET', `/jobs?household=${h}&${range()}`);
  assert.ok(jobs.length >= 13); assert.equal(jobs[0].assigneeId, a.id); assert.equal(jobs[1].assigneeId, b.id);
  await b.go('PUT', `/jobs/${jobs[0].id}/done`, { done: true }, 403); await b.go('PUT', `/jobs/${jobs[1].id}/done`, { done: true });
  await b.go('PUT', `/jobs/${jobs[1].id}/assignee`, { personId: a.id }, 403);
  const w = await a.go('GET', `/households/${h}/workload?${range()}`);
  assert.equal(w.find((x: any) => x.personId === b.id).done, 1);
  await a.go('PATCH', `/households/${h}`, { membersCanAssign: true }); await b.go('PUT', `/chores/${uid()}`, chore(h));
  assert.equal((await b.go('GET', '/alerts')).length, 0);
  assert.equal((await a.go('GET', `/households/${h}/dashboard?${range(0, 7)}`)).recent.length, 1);
});
test('a swap moves both chores only when the other person accepts', async () => {
  const [a, b, c] = [await k.person('asha'), await k.person('rohan'), await k.person('meera')], h = await k.home(a, b, c);
  await a.go('PUT', `/chores/${uid()}`, chore(h, { assignees: [a.id, b.id] }));
  const [j1, j2] = await a.go('GET', `/jobs?household=${h}&${range()}`), x = uid();
  await b.go('POST', `/jobs/${j1.id}/exchange`, { id: uid(), toId: c.id }, 403);
  await a.go('POST', `/jobs/${j1.id}/exchange`, { id: x, toId: b.id, inReturnJobId: j2.id });
  await c.go('POST', `/exchanges/${x}/answer`, { accept: true }, 403);
  const owner = async (i: string) => (await a.go('GET', `/jobs?household=${h}&${range()}`)).find((j: any) => j.id === i).assigneeId;
  assert.equal(await owner(j1.id), a.id);
  assert.equal((await b.go('GET', '/exchanges')).length, 1);
  await b.go('POST', `/exchanges/${x}/answer`, { accept: true });
  assert.equal(await owner(j1.id), b.id); assert.equal(await owner(j2.id), a.id);
  await b.go('POST', `/exchanges/${x}/answer`, { accept: true }, 409);
});
test('someone who leaves loses shared access and their chores become free to pick up', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), h = await k.home(a, b), shared = uid();
  await a.go('PUT', `/chores/${uid()}`, chore(h, { assignees: [b.id] }));
  await b.go('PUT', `/tasks/${shared}`, task({ startsAt: inMinutes(30), householdId: h }));
  await b.go('DELETE', `/households/${h}/members/${b.id}`);
  assert.equal((await b.go('GET', `/jobs?household=${h}&${range()}`)).length, 0);
  assert.equal((await b.go('GET', `/plan?${range()}`)).items.length, 1);
  assert.equal((await a.go('GET', `/plan?${range()}`)).items.length, 0);
  assert.ok((await a.go('GET', `/jobs?household=${h}&${range()}`)).every((j: any) => j.assigneeId === null));
});
test('living alone: chores without a household, with laundry steps', async () => {
  const a = await k.person('solo');
  await a.go('PUT', `/chores/${uid()}`, chore(null, { repeat: null, steps: [{ name: 'wash', afterMinutes: 0 }, { name: 'dry', afterMinutes: 60 }] }));
  const jobs = await a.go('GET', `/jobs?${range()}`);
  assert.deepEqual(jobs.map((j: any) => j.stepName), ['wash', 'dry']); await a.go('PUT', `/jobs/${jobs[0].id}/done`, { done: true });
});
test('chore times never reveal what someone is doing', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), c = await k.person('stranger'); await k.home(a, b);
  await b.go('PUT', `/tasks/${uid()}`, task({ kind: 'event', title: 'Therapy', startsAt: inMinutes(1500), endsAt: inMinutes(1560) }));
  const t = await a.go('GET', `/chores/times?person=${b.id}&minutes=30`);
  assert.ok(t.length); assert.ok(!JSON.stringify(t).includes('Therapy')); assert.deepEqual(Object.keys(t[0]).sort(), ['from', 'to']);
  assert.equal((await c.go('GET', `/chores/times?person=${b.id}&minutes=30`)).length, 0);
});
test('change signals reach other members only', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), c = await k.person('stranger'), h = await k.home(a, b);
  const s = async (p: typeof a) => (await p.go('GET', '/changes')).seq;
  const [sa, sb, sc] = [await s(a), await s(b), await s(c)];
  await a.go('POST', `/households/${h}/notes`, { id: uid(), body: 'Plumber at 5' });
  assert.equal((await b.go('GET', `/changes?since=${sb}`)).changes[0].area, 'notes');
  assert.equal((await a.go('GET', `/changes?since=${sa}`)).changes.length, 0); assert.equal((await c.go('GET', `/changes?since=${sc}`)).changes.length, 0);
});

test('reminders: on time, once, neutral, quiet hours, grouping, retries, snooze', async () => {
  const { deliver, refill } = await import('../src/delivery.js');
  const sent: any[] = []; let broken = false;
  const push = { async send(m: any[]) { if (broken) throw new Error('down'); sent.push(...m); } };
  const a = await k.person('asha');
  await a.go('PATCH', '/me', { alerts: { quietFrom: null, quietTo: null, dailyAt: null } });
  await a.go('PUT', '/me/push', { token: 'ExponentPushToken[abc]' });
  const save = (title: string, mins: number, o: any = {}) => { const id = uid(); return a.go('PUT', `/tasks/${id}`, task({ title, startsAt: inMinutes(mins), reminders: [{ id: uid(), minutesBefore: 10, ...o.r }], ...o.t })).then(() => id); };
  await save('Call Nani', 30);
  const at = (m: number) => new Date(Date.parse(inMinutes(m)) + 5000);
  await deliver(k.db, push, at(19)); assert.equal(sent.length, 0);
  await deliver(k.db, push, at(20)); await deliver(k.db, push, at(20)); assert.deepEqual(sent.map((m) => m.title), ['Call Nani']);
  await refill(k.db); await deliver(k.db, push, at(21)); assert.equal(sent.length, 1);

  broken = true; await save('Bank', 40); await deliver(k.db, push, at(30)); broken = false; await deliver(k.db, push, at(31)); assert.equal(sent.at(-1).title, 'Bank');

  sent.length = 0;
  await save('Milk', 60, { t: { allDay: true } }); await save('Curd', 65, { t: { allDay: true } });
  await deliver(k.db, push, at(50)); assert.equal(sent.length, 0); await deliver(k.db, push, at(55));
  assert.equal(sent.length, 1); assert.equal(sent[0].title, '2 reminders');

  const list = await a.go('GET', '/alerts'), nani = list.find((x: any) => x.title === 'Call Nani');
  await a.go('POST', `/alerts/${nani.id}/snooze`, { minutes: 10 }); sent.length = 0; await deliver(k.db, push, at(11)); assert.equal(sent[0].title, 'Call Nani');

  const now = new Date(at(200)), hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: IN, hour: '2-digit', minute: '2-digit' }).format(d);
  await a.go('PATCH', '/me', { alerts: { quietFrom: hm(new Date(now.getTime() - 36e5)), quietTo: hm(new Date(now.getTime() + 36e5)) } });
  await save('Normal', 210); await save('Medicine', 210, { r: { critical: true } }); sent.length = 0;
  await deliver(k.db, push, now); assert.deepEqual(sent.map((m) => m.title), ['Medicine']);
  await deliver(k.db, push, new Date(now.getTime() + 61 * 60_000)); assert.deepEqual(sent.map((m) => m.title), ['Medicine', 'Normal']);

  await k.raw.query("insert into alert (person_id, type, title, dedupe_key, fire_at, planned_for, sensitive) values ($1, 'pregnancy', 'Scan at clinic', 'x', $2, $2, true)", [a.id, new Date(now.getTime() + 62 * 60_000)]);
  await deliver(k.db, push, new Date(now.getTime() + 63 * 60_000)); assert.equal(sent.at(-1).title, 'You have a reminder'); assert.ok(!JSON.stringify(sent.at(-1)).includes('Scan'));
});
test('finishing or deleting an item cancels its reminder', async () => {
  const a = await k.person('asha'), id = uid();
  await a.go('PUT', `/tasks/${id}`, task({ startsAt: inMinutes(60), reminders: [{ id: uid(), minutesBefore: 5 }] }));
  assert.equal((await a.go('GET', '/alerts/upcoming')).length, 1);
  await a.go('PUT', `/tasks/${id}/done`, { done: true }); assert.equal((await a.go('GET', '/alerts/upcoming')).length, 0);
});
test('weather gives drying times and warns about outdoor plans', async () => {
  const a = await k.person('asha'), at = new Date(Date.now() + 864e5); at.setUTCHours(17, 0, 0, 0);
  await a.go('PUT', `/tasks/${uid()}`, task({ title: 'Evening walk', kind: 'event', outdoor: true, startsAt: at.toISOString(), endsAt: new Date(at.getTime() + 36e5).toISOString() }));
  const w = await a.go('GET', '/weather?lat=18.5&lon=73.8');
  assert.ok(w.drying.some((d: any) => d.from.endsWith('08:00') && d.to.endsWith('16:00'))); assert.equal(w.warnings[0].problem, 'rain');
});
test('export holds my data only; closing the account ends access', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'), h = await k.home(a, b);
  await a.go('PUT', `/tasks/${uid()}`, task({ title: 'Mine' })); await b.go('PUT', `/tasks/${uid()}`, task({ title: 'Theirs', householdId: h, startsAt: inMinutes(9) }));
  const e = JSON.stringify(await a.go('GET', '/me/export')); assert.ok(e.includes('Mine')); assert.ok(!e.includes('Theirs'));
  await a.go('DELETE', '/me', undefined, 409, { 'x-confirm': 'delete' }); await b.go('DELETE', '/me', undefined, 400);
  await b.go('DELETE', '/me', undefined, 200, { 'x-confirm': 'delete' }); await b.go('GET', '/me', undefined, 401);
  assert.equal((await a.go('GET', `/households/${h}`)).members.length, 1);
});
test('the database itself refuses another person\'s rows, even to a careless query', async () => {
  const a = await k.person('asha'), b = await k.person('rohan'); await k.home(a, b);
  await a.go('PUT', `/tasks/${uid()}`, task({ title: 'Secret' }));
  await k.db.as(b.id, async (t) => {
    assert.equal((await t.all('select * from task')).length, 0); assert.deepEqual((await t.all('select id from person')).map((p) => p.id), [b.id]);
    assert.equal(await t.run('update task set title = $1', 'x'), 0); assert.equal(await t.run('delete from alert'), 0);
  });
  await k.db.nobody(async (t) => assert.equal((await t.all('select * from person')).length, 0));
});
