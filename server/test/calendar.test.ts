import assert from 'node:assert/strict';
import { randomUUID as uid } from 'node:crypto';
import { after, before, test } from 'node:test';
import { start } from './kit.js';

let k: Awaited<ReturnType<typeof start>>;
before(async () => { k = await start(); });
after(() => k.stop());
const zone = 'Australia/Brisbane', day = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(Date.now() + n * 864e5), at = (d: string, hm: string) => `${d}T${hm}:00+10:00`;
const base = { notes: '', place: '', area: 'personal', priority: 'medium', timeZone: zone, repeat: null, isProtected: false, outdoor: false, householdId: null, reminders: [], allDay: false };
type P = Awaited<ReturnType<typeof k.person>>;
const person = async (name: string) => { const p = await k.person(name); await p.go('PATCH', '/me', { timeZone: zone, modules: ['plan', 'chores', 'money', 'people', 'pregnancy', 'children', 'health'] }); for (const category of ['pregnancy', 'children', 'health']) await p.go('POST', '/me/consents', { category, granted: true, wordingVersion: 't' }); return p; };
const see = async (p: P, from = day(), to = day(40)) => (await p.go('GET', `/calendar?from=${from}&to=${to}`)).entries as any[], titles = (e: any[]) => e.map((x) => x.title);

test('the calendar gathers dated things, leaves daily tasks out, and follows every change', async () => {
  const a = await person('Asha'), event = uid(), bill = uid();
  await a.go('PUT', `/tasks/${event}`, { ...base, kind: 'event', title: 'Parent meeting', place: 'Hill School', startsAt: at(day(3), '16:00'), endsAt: at(day(3), '17:00') });
  await a.go('PUT', `/tasks/${uid()}`, { ...base, kind: 'event', title: 'Trip', startsAt: at(day(5), '09:00'), endsAt: at(day(7), '18:00') });
  await a.go('PUT', `/tasks/${uid()}`, { ...base, kind: 'event', title: 'Walk the dog', startsAt: at(day(), '07:00'), endsAt: at(day(), '07:30'), repeat: { freq: 'day' } });
  await a.go('PUT', `/tasks/${uid()}`, { ...base, kind: 'task', title: 'Buy stamps', startsAt: at(day(3), '00:00'), endsAt: null, allDay: true });
  await a.go('PUT', `/bills/${bill}`, { title: 'Power', amount: 8400, currency: 'AUD', dueOn: day(4), repeat: { freq: 'week' } });
  const [, m, d] = day(9).split('-').map(Number);
  await a.go('PUT', `/records/occasion/${uid()}`, { day: day(), data: { title: 'Nani’s birthday', type: 'birthday', month: m, dayOfMonth: d } });
  await a.go('PUT', `/records/invitation/${uid()}`, { day: day(10), data: { title: 'Wedding', time: '18:00' } }); await a.go('PUT', `/records/invitation/${uid()}`, { day: day(10), data: { title: 'Not this one', reply: 'no' } });
  await a.go('PUT', `/records/checkup/${uid()}`, { day: day(11), at: at(day(11), '10:30'), data: { title: 'Scan', questions: [] } });
  const e = await see(a, day(), day(12));
  assert.deepEqual(e.map((x) => [x.day, x.title, x.from, x.to]), [[day(3), 'Parent meeting', '16:00', '17:00'], [day(4), 'Power', null, null], [day(5), 'Trip', '09:00', null], [day(6), 'Trip', null, null], [day(7), 'Trip', null, '18:00'], [day(9), 'Nani’s birthday', null, null], [day(10), 'Wedding', '18:00', null], [day(11), 'Power', null, null], [day(11), 'Scan', '10:30', null]]);
  assert.equal(e.find((x) => x.title === 'Scan').sensitive, true); assert.equal(e[1].amount, 8400);
  // Changes elsewhere show here at once.
  await a.go('PUT', `/bills/${bill}/paid`, { dueOn: day(4), paid: true }); assert.equal((await see(a)).find((x) => x.day === day(4)).done, true);
  await a.go('PUT', `/bills/${bill}`, { title: 'Power', amount: 9000, currency: 'AUD', dueOn: day(5) }); assert.deepEqual((await see(a)).filter((x) => x.kind === 'bill').map((x) => [x.day, x.amount]), [[day(5), 9000]]);
  await a.go('DELETE', `/tasks/${event}`); assert.ok(!titles(await see(a)).includes('Parent meeting'));
  // Sections that are turned off, and permission that is taken back.
  await a.go('POST', '/me/consents', { category: 'pregnancy', granted: false, wordingVersion: 't' }); await a.go('PATCH', '/me', { modules: ['plan', 'pregnancy'] });
  assert.deepEqual([...new Set(titles(await see(a)))], ['Trip']);
  await a.go('GET', `/calendar?from=${day()}&to=${day(70)}`, undefined, 400); await a.go('GET', `/calendar?from=${day()}&to=${day(-1)}`, undefined, 400);
});
test('at home, each person sees shared events and only their own turns, for weeks ahead', async () => {
  const a = await person('Ann'), b = await person('Ben'), c = await person('Cat'), h = await k.home(a, b);
  await a.go('PUT', `/tasks/${uid()}`, { ...base, kind: 'event', title: 'Dinner together', startsAt: at(day(2), '19:00'), endsAt: at(day(2), '21:00'), householdId: h }); await a.go('PUT', `/tasks/${uid()}`, { ...base, kind: 'event', title: 'Surprise', startsAt: at(day(2), '12:00'), endsAt: at(day(2), '13:00') });
  await a.go('PUT', `/chores/${uid()}`, { householdId: h, title: 'Bathroom', startsAt: at(day(1), '10:00'), timeZone: zone, repeat: { freq: 'week' }, assignees: [a.id, b.id] }); await a.go('PUT', `/chores/${uid()}`, { householdId: h, title: 'Dishes', startsAt: at(day(1), '20:00'), timeZone: zone, repeat: { freq: 'day' }, assignees: [b.id] });
  await a.go('PUT', `/records/checkup/${uid()}`, { day: day(3), data: { title: 'Scan', questions: [] } });
  const turns = (e: any[]) => e.filter((x) => x.kind === 'chore').map((x) => x.day);
  assert.deepEqual(turns(await see(a)), [1, 15, 29].map((n) => day(n))); assert.deepEqual(turns(await see(b)), [8, 22, 36].map((n) => day(n)));
  const theirs = await see(b); assert.deepEqual([...new Set(titles(theirs))].sort(), ['Bathroom', 'Dinner together']); assert.equal(theirs[0].household, 'Test home');
  assert.deepEqual(await see(c), []);
});
test('children’s dates reach the people who care for them, and nobody else', async () => {
  const a = await person('Mia'), b = await person('Noa'); await k.home(a, b); const child = uid();
  await a.go('PUT', `/children/${child}`, { name: 'Mina', bornOn: day(-300) });
  await a.go('PUT', `/records/vaccination/${uid()}`, { day: day(6), childId: child, data: { name: 'MMR' } }); await a.go('PUT', `/records/childActivity/${uid()}`, { day: day(1), childId: child, data: { title: 'Swimming', time: '16:00', pickup: '17:00', repeat: { freq: 'week' } } });
  assert.deepEqual((await see(a, day(), day(8))).map((x) => [x.day, x.title, x.from, x.to]), [[day(1), 'Mina: Swimming', '16:00', '17:00'], [day(6), 'Mina: MMR', null, null], [day(8), 'Mina: Swimming', '16:00', '17:00']]);
  assert.deepEqual(await see(b), []);
});
test('the roster: shifts, days off, usual hours, and only for the person', async () => {
  const a = await person('Rosa'), b = await person('Raj'); await k.home(a, b); const night = { name: 'Night', start: '22:00', end: '06:00' };
  await a.go('PUT', '/roster', { days: [{ day: day(1), shift: night }, { day: day(2), shift: 'off' }, { day: day(3), shift: night }] }); await a.go('PUT', '/roster', { days: [{ day: day(3), shift: null }] });
  assert.deepEqual((await see(a, day(), day(5))).map((x) => [x.day, x.title, x.from, x.to, x.off]), [[day(1), 'Night', '22:00', '06:00', false], [day(2), '', null, null, true]]);
  assert.deepEqual(await b.go('GET', `/roster?from=${day()}&to=${day(5)}`), []); assert.deepEqual(await see(b), []);
  await a.go('PATCH', '/me', { work: { shifts: [{ name: 'Night', start: '21:00', end: '05:00' }] } }); assert.equal((await see(a, day(1), day(1)))[0].from, '21:00');
  // Permanent hours fill the usual days. A day set by hand comes first.
  await a.go('PATCH', '/me', { work: { kinds: ['job'], hours: 'permanent', start: '09:00', end: '17:00', days: [1, 2, 3, 4, 5, 6, 7] } });
  assert.deepEqual((await a.go('GET', `/roster?from=${day(1)}&to=${day(3)}`)).map((x: any) => [x.name, x.start, x.off, x.usual]), [['Night', '22:00', false, false], [null, null, true, false], [null, '09:00', false, true]]);
  await a.go('PUT', '/roster', { days: [{ day: day(1), shift: { name: 'Bad', start: '25:00', end: '06:00' } }] }, 400);
  assert.equal((await a.go('GET', '/me/export')).data.roster.length, 2);
  await assert.rejects(k.db.worker((t) => t.all('select * from roster_day')), /permission denied/);
});
