import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { DateTime } from 'luxon';
import { IN, inMinutes, range, start, uid } from './kit.js';

let k: Awaited<ReturnType<typeof start>>;
const files = new Map<string, Buffer>();
before(async () => { k = await start({ files: { async put(a: string, b: Buffer) { files.set(a, b); }, async get(a: string) { return files.get(a)!; }, async remove(a: string) { files.delete(a); } } }); });
after(() => k.stop());
const today = DateTime.now().setZone(IN).toISODate()!, plus = (n: number) => DateTime.fromISO(today).plus({ days: n }).toISODate()!, month = today.slice(0, 7);
const agree = async (p: any, ...c: string[]) => { for (const category of c) await p.go('POST', '/me/consents', { category, granted: true, wordingVersion: '1' }); };
const paneer = { title: 'Paneer curry', diet: 'vegetarian', minutes: 30, servings: 2, ingredients: [{ name: 'Paneer', quantity: 200, unit: 'g' }, { name: 'Tomato', quantity: 3, unit: 'piece' }] };
const refill = async (now = new Date()) => (await import('../src/delivery.js')).refill(k.db, now);

test('recipes never include a food someone eating avoids, and never say who or why', async () => {
  const [a, b] = [await k.person('A'), await k.person('B')], h = await k.home(a, b);
  const id = uid(); await a.go('PUT', `/recipes/${id}`, { ...paneer, householdId: h });
  await b.go('PATCH', '/me', { avoidFoods: ['dairy'], sharing: { food: 'household' } });
  const all = (await a.go('GET', `/recipes?household=${h}`)).recipes; assert.ok(all.some((r: any) => r.id === id));
  const both = await a.go('GET', `/recipes?household=${h}&eaters=${a.id},${b.id}`);
  assert.ok(!both.recipes.some((r: any) => ['Paneer curry', 'Palak paneer', 'Curd rice'].includes(r.title))); assert.equal(both.hidden, 3);
  assert.equal((await a.go('GET', `/recipes/${id}?eaters=${a.id},${b.id}`)).warning, 'avoid');
  await a.go('PUT', `/meals/${uid()}`, { householdId: h, day: today, meal: 'dinner', recipeId: id, title: 'x', eaters: [a.id, b.id] }, 409);
});
test('cooking uses the pantry only when agreed, and asking twice uses it once', async () => {
  const a = await k.person('Cook'), r = uid(), m = uid(), p = uid();
  await a.go('PUT', `/recipes/${r}`, paneer); await a.go('PUT', `/pantry/${p}`, { name: 'Paneer', quantity: 0.5, unit: 'kg', expiresOn: plus(1) });
  const found = (await a.go('GET', '/recipes')).recipes[0]; assert.deepEqual([found.have, found.total, found.usesSoon], [1, 2, ['Paneer']]);
  await a.go('PUT', `/meals/${m}`, { day: today, meal: 'dinner', recipeId: r, title: 'Paneer', servings: 2 });
  await a.go('POST', `/meals/${m}/cooked`, { usePantry: true }); await a.go('POST', `/meals/${m}/cooked`, { usePantry: true });
  assert.equal((await a.go('GET', '/pantry'))[0].quantity, 0.3);
});
test('a finished shop becomes purchases, split expenses and pantry items; prices are remembered', async () => {
  const [a, b, c] = [await k.person('Asha'), await k.person('Bo'), await k.person('Outsider')], h = await k.home(a, b), l = uid(), milk = uid(), rice = uid();
  await a.go('PATCH', `/households/${h}`, { split: { on: true, for: ['groceries'], shares: { [a.id]: 60, [b.id]: 40 } } });
  await a.go('PATCH', `/households/${h}`, { split: { on: true, for: ['groceries'], shares: { [a.id]: 60, [b.id]: 50 } } }, 400);
  await a.go('PUT', `/lists/${l}`, { name: 'Weekly', currency: 'INR' });
  await b.go('PUT', `/list-items/${milk}`, { listId: l, name: 'Milk' }, 404);
  await a.go('POST', `/lists/${l}/share`, { householdId: h });
  await b.go('PUT', `/list-items/${milk}`, { listId: l, name: 'Milk', quantity: 1, unit: 'litre', price: 6000, shop: 'Corner', ticked: true });
  await b.go('PUT', `/list-items/${rice}`, { listId: l, name: 'Rice', quantity: 1, unit: 'kg', price: 9000 });
  await c.go('PUT', `/list-items/${uid()}`, { listId: l, name: 'Spy' }, 404);
  const list = (await a.go('GET', `/lists?household=${h}`))[0]; assert.deepEqual([list.paid, list.estimated], [6000, 15000]);
  assert.deepEqual(await a.go('POST', `/lists/${l}/finish`, { boughtOn: today, toPantry: true }), { items: 1, spent: 6000, expenseSaved: true });
  const e = await b.go('GET', `/expenses?household=${h}&month=${month}`);
  assert.equal(e.length, 1); assert.deepEqual(Object.fromEntries(e[0].shares.map((s: any) => [s.personId, s.amount])), { [a.id]: 3600, [b.id]: 2400 });
  assert.equal((await a.go('GET', `/pantry?household=${h}`))[0].name, 'Milk'); assert.equal((await b.go('GET', '/prices?q=milk'))[0].each.price, 6000); assert.equal((await c.go('GET', '/prices?q=milk')).length, 0);
  const bal = (await b.go('GET', `/households/${h}/balances`)).balances[0]; assert.deepEqual(bal.payments, [{ fromId: b.id, toId: a.id, amount: 2400 }]);
  const s = uid(); await b.go('POST', `/households/${h}/settlements`, { id: s, toId: a.id, amount: 2400, currency: 'INR' });
  assert.equal((await b.go('GET', `/households/${h}/balances`)).balances[0].payments.length, 1);
  await b.go('POST', `/settlements/${s}/answer`, { received: true }, 403); await a.go('POST', `/settlements/${s}/answer`, { received: true });
  assert.equal((await b.go('GET', `/households/${h}/balances`)).balances[0].payments.length, 0);
});
test('money: members need permission, others see nothing, and a paid bill is recorded once', async () => {
  const [a, b, c] = [await k.person('Owner'), await k.person('Member'), await k.person('Other')], h = await k.home(a, b), e = uid(), bill = uid();
  const x = { householdId: h, amount: 50000, currency: 'INR', category: 'rent', spentOn: today };
  await b.go('PUT', `/expenses/${uid()}`, x, 403); await a.go('PUT', `/expenses/${e}`, x); await c.go('PUT', `/expenses/${uid()}`, x, 403);
  assert.equal((await b.go('GET', `/expenses?household=${h}&month=${month}`)).length, 1); assert.equal((await c.go('GET', `/expenses?household=${h}&month=${month}`)).length, 0);
  await a.go('PUT', `/expenses/${uid()}`, { ...x, householdId: null, note: 'gift' }); assert.equal((await b.go('GET', `/expenses?month=${month}`)).length, 0);
  await a.go('PATCH', `/households/${h}`, { membersCanSpend: true }); await b.go('PUT', `/expenses/${uid()}`, x); await b.go('DELETE', `/expenses/${e}`, undefined, 403);
  await a.go('PUT', `/bills/${bill}`, { title: 'Internet', amount: 80000, currency: 'INR', dueOn: today, repeat: { freq: 'month' } });
  for (const paid of [true, true, false, true]) await a.go('PUT', `/bills/${bill}/paid`, { dueOn: today, paid });
  assert.equal((await a.go('GET', `/expenses?month=${month}`)).filter((r: any) => r.note === 'Internet').length, 1);
  await a.go('PUT', `/bills/${bill}/paid`, { dueOn: plus(1), paid: true }, 400);
  await a.go('PUT', `/budgets/${uid()}`, { category: 'bills', amount: 90000, currency: 'INR' });
  const s = await a.go('GET', `/money/summary?month=${month}&currency=INR`); assert.deepEqual([s.total, s.budgets[0].spent], [130000, 80000]);
});
test('receipts keep only real pictures or PDFs, and only for their owner', async () => {
  const [a, b] = [await k.person('R'), await k.person('S')], png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
  const up = (p: any, body: Buffer) => k.app.inject({ method: 'POST', url: `/receipts?boughtOn=${today}&shop=Store`, payload: body, headers: { authorization: `Bearer ${p.token}`, 'content-type': 'image/png' } });
  assert.equal((await up(a, Buffer.from('<script>'))).statusCode, 409);
  const id = JSON.parse((await up(a, png)).body).id, get = (p: any) => k.app.inject({ url: `/receipts/${id}/file`, headers: { authorization: `Bearer ${p.token}` } });
  assert.ok((await get(a)).rawPayload.equals(png)); assert.equal((await get(b)).statusCode, 404);
});
test('health needs consent, is encrypted, private, and shared only by choice', async () => {
  const [a, b] = [await k.person('H'), await k.person('P')]; await k.home(a, b);
  const id = uid(), mood = { day: today, data: { mood: 2, note: 'quiet-secret' } };
  await a.go('PUT', `/records/mood/${id}`, mood, 403); await agree(a, 'health'); await a.go('PUT', `/records/mood/${id}`, mood);
  const raw = (await k.raw.query('select sealed from record where id = $1', [id])).rows[0].sealed; assert.ok(!raw.toString('utf8').includes('quiet-secret'));
  assert.equal((await b.go('GET', `/records?kinds=mood&of=${a.id}`)).length, 0); await b.go('PUT', `/records/mood/${id}`, mood, 403);
  const s = uid(); await a.go('POST', '/shares', { id: s, personId: b.id, kind: 'mood' });
  assert.equal((await b.go('GET', `/records?kinds=mood&of=${a.id}`))[0].data.note, 'quiet-secret'); assert.equal((await b.go('GET', '/records?kinds=mood')).length, 0);
  await a.go('DELETE', `/shares/${s}`); assert.equal((await b.go('GET', `/records?kinds=mood&of=${a.id}`)).length, 0);
});
test('words about danger bring fixed help, and unsafe weight goals are refused', async () => {
  const a = await k.person('Safe'); await agree(a, 'health', 'pregnancy');
  assert.deepEqual((await a.go('PUT', `/records/mood/${uid()}`, { day: today, data: { mood: 1, note: 'I want to die' } })).help.crisis, { name: 'Tele-MANAS', number: '14416' });
  assert.equal((await a.go('PUT', `/records/symptom/${uid()}`, { day: today, data: { text: 'chest pain' } })).help.kind, 'urgent');
  const goal = (targetKg: number, want?: number) => a.go('PUT', `/records/weightGoal/${uid()}`, { day: today, data: { aim: 'lose', heightCm: 162, targetKg } }, want);
  await goal(40, 409); await goal(60); await a.go('PUT', `/records/pregnancy/${uid()}`, { day: today, data: { dueOn: plus(100), from: 'doctor' } }); await goal(60, 409);
});
test('ending pregnancy tracking stops its reminders and sharing at once', async () => {
  const [a, b] = [await k.person('Preg'), await k.person('Partner')]; await k.home(a, b); await agree(a, 'pregnancy');
  await a.go('PUT', `/records/pregnancy/${uid()}`, { day: today, data: { dueOn: plus(100), from: 'doctor' } }); await a.go('PUT', `/records/checkup/${uid()}`, { day: plus(3), data: { title: 'Scan', questions: [] } });
  await a.go('POST', '/shares', { id: uid(), personId: b.id, kind: 'checkup' }); await refill();
  const waiting = async () => (await k.raw.query("select * from alert where person_id = $1 and type = 'pregnancy' and state = 'waiting'", [a.id])).rows;
  assert.ok((await waiting()).length && (await waiting()).every((r) => r.sensitive));
  await a.go('POST', '/pregnancy/end', { records: 'keep' }); assert.equal((await waiting()).length, 0); assert.equal((await b.go('GET', `/records?kinds=checkup&of=${a.id}`)).length, 0);
  await refill(); assert.equal((await waiting()).length, 0);
});
test('children: only chosen caregivers see and add; removing them ends it', async () => {
  const [a, b, c] = [await k.person('Mum'), await k.person('Dad'), await k.person('Flatmate')]; await k.home(a, b, c); await agree(a, 'children'); await agree(b, 'children');
  const child = uid(), feed = { day: today, childId: child, data: { type: 'bottle', ml: 90 } };
  await a.go('PUT', `/children/${child}`, { name: 'Mia', bornOn: plus(-40) }); await b.go('PUT', `/records/feed/${uid()}`, feed, 403);
  await a.go('PUT', `/children/${child}/caregivers/${b.id}`, { on: true }); await b.go('PUT', `/records/feed/${uid()}`, feed);
  assert.equal((await a.go('GET', `/records?kinds=feed&child=${child}`)).length, 1); assert.equal((await c.go('GET', '/children')).length, 0); assert.equal((await c.go('GET', `/records?kinds=feed&child=${child}`)).length, 0);
  await a.go('PUT', `/children/${child}/caregivers/${b.id}`, { on: false }); assert.equal((await b.go('GET', '/children')).length, 0);
});
test('steps, sleep and screen time: one value a day, typed values win, and a friendly nudge once', async () => {
  const a = await k.person('Phone'); await agree(a, 'health');
  await a.go('PUT', `/daily/steps/${today}`, { count: 3000, source: 'phone' }); await a.go('PUT', `/daily/steps/${today}`, { count: 3500, source: 'phone' });
  // Steps cannot be typed. A number typed before this rule stays as it is.
  await a.go('PUT', `/daily/steps/${today}`, { count: 7000, source: 'mine' }, 400); await a.go('PUT', `/records/steps/${crypto.randomUUID()}`, { day: today, data: { count: 7000, source: 'mine' } }, 400);
  { const { seal } = await import('../src/seal.js'); await k.raw.query("update record set sealed = $2 where owner_id = $1 and kind = 'steps' and day = $3", [a.id, seal({ count: 7000, source: 'mine' }, a.id), today]); }
  assert.equal((await a.go('PUT', `/daily/steps/${today}`, { count: 10, source: 'phone' })).kept, true); assert.equal((await a.go('GET', `/records?kinds=steps&from=${today}&to=${today}`))[0].data.count, 7000);
  const r = await a.go('GET', '/records?kinds=steps'); assert.deepEqual([r.length, r[0].data.count], [1, 7000]);
  const nudges = async () => (await k.raw.query("select body from alert where person_id = $1 and body = 'screen_over'", [a.id])).rows.length;
  await a.go('PUT', `/daily/screenTime/${today}`, { minutes: 170, source: 'phone' }); assert.equal(await nudges(), 0);
  await a.go('PUT', `/daily/screenTime/${today}`, { minutes: 200, source: 'phone' }); await a.go('PUT', `/daily/screenTime/${today}`, { minutes: 230, source: 'phone' }); assert.equal(await nudges(), 1);
  await a.go('PUT', `/records/work/${uid()}`, { day: today, data: { title: 'Truck driver', mental: 5, physical: 2, drives: true } });
  const plan = await a.go('GET', `/sleep-plan?day=${today}`); assert.deepEqual([plan.aim, plan.basedOn, plan.drives], [510, 'work', true]);
  await a.go('PUT', `/daily/dayCheck/${today}`, { worked: true, mental: 1, physical: 1 }); assert.deepEqual((await a.go('GET', `/sleep-plan?day=${today}`)).aim, 420);
  const s = await a.go('GET', `/score?from=${today}&to=${today}`); assert.deepEqual(s.days[0].areas.map((x: any) => x.area), ['moving', 'screen']);
});
test('Lifeora score: up one for on time, down one for missed, never below zero, and private', async () => {
  const [a, b] = [await k.person('Pts'), await k.person('Peer')], h = await k.home(a, b), t1 = uid(), base = { kind: 'task', timeZone: IN, startsAt: inMinutes(1), householdId: h };
  const score = async () => (await a.go('GET', '/points')).score;
  await a.go('PUT', `/tasks/${t1}`, { ...base, title: 'Dishes' });
  await a.go('PUT', `/tasks/${t1}/done`, { done: true }); await a.go('PUT', `/tasks/${t1}/done`, { done: true }); assert.equal(await score(), 1);
  await a.go('PUT', `/tasks/${t1}/done`, { done: false }); assert.equal(await score(), 0);
  await refill(new Date(Date.now() + 864e5)); await refill(new Date(Date.now() + 864e5)); assert.equal(await score(), 0);
  assert.equal((await a.go('GET', '/points')).recent.filter((p: any) => p.amount === -1).length, 1);
  const t2 = uid(); await k.raw.query("update point set at = now() - interval '1 hour' where person_id = $1", [a.id]);
  await a.go('PUT', `/tasks/${t2}`, { ...base, title: 'Bins' }); await a.go('PUT', `/tasks/${t2}/done`, { done: true }); assert.equal(await score(), 1);
  assert.equal((await b.go('GET', '/points')).recent.length, 0); assert.equal(JSON.stringify(await b.go('GET', `/households/${h}`)).includes('score'), false);
});
test('group chat: members only, cards must belong to the group, one alert for a batch, delete leaves nothing', async () => {
  const [a, b, c] = [await k.person('Ann'), await k.person('Ben'), await k.person('Cat')], h = await k.home(a, b), id = uid(), l = uid(), chat = `/households/${h}/chat`;
  await a.go('POST', chat, { id, body: 'Dinner at 8?' }); await a.go('POST', chat, { id, body: 'Dinner at 8?' }); await a.go('POST', chat, { id: uid(), body: 'secret plan' });
  assert.equal((await b.go('GET', chat)).messages.length, 2); await c.go('GET', chat, undefined, 404); await c.go('POST', chat, { id: uid(), body: 'hi' }, 404);
  const alerts = (await k.raw.query("select title, body from alert where person_id = $1 and type = 'chat'", [b.id])).rows; assert.deepEqual(alerts, [{ title: 'Ann · Test home', body: 'chat_new' }]);
  await a.go('PUT', `/lists/${l}`, { name: 'Mine', currency: 'INR' }); const card = { id: uid(), card: { type: 'list', id: l, title: 'Mine' } };
  await a.go('POST', chat, card, 404); await a.go('POST', `/lists/${l}/share`, { householdId: h }); await a.go('POST', chat, card);
  await b.go('DELETE', `/chat/${id}`, undefined, 403); await a.go('DELETE', `/chat/${id}`); assert.equal((await k.raw.query('select body from chat_message where id = $1', [id])).rows[0].body, '');
  await b.go('PUT', `${chat}/state`, { read: true }); await b.go('PUT', `${chat}/state`, { muted: true }); await a.go('POST', chat, { id: uid(), body: 'x' });
  assert.equal((await k.raw.query("select 1 from alert where person_id = $1 and type = 'chat'", [b.id])).rows.length, 1);
});
test('reminders for medicine, bills and birthdays are neutral where they should be, and never doubled', async () => {
  const a = await k.person('Rem'); await agree(a, 'health'); const med = uid();
  await a.go('PUT', `/records/medicine/${med}`, { day: today, data: { name: 'Iron', times: ['23:59'] } }); await a.go('PUT', `/bills/${uid()}`, { title: 'Power', currency: 'INR', dueOn: plus(5) });
  await refill(); await refill();
  const rows = (await k.raw.query("select type, title, sensitive, count(*) over ()::int as n from alert where person_id = $1 and state = 'waiting' and type <> 'summary'", [a.id])).rows;
  assert.equal(rows.filter((r) => r.title === 'Power').length, 2); const iron = rows.filter((r) => r.title === 'Iron'); assert.ok(iron.length >= 13 && iron.length <= 14 && iron.every((r) => r.sensitive));
  await a.go('DELETE', `/records/${med}`); assert.equal((await k.raw.query("select 1 from alert where person_id = $1 and title = 'Iron'", [a.id])).rows.length, 0);
});
test('an export holds every part, readable', async () => {
  const a = await k.person('Exp'); await agree(a, 'health'); await a.go('PUT', `/records/water/${uid()}`, { day: today, data: { ml: 250 } });
  const x = await a.go('GET', '/me/export'); for (const part of ['recipe', 'expense', 'bill', 'records', 'children', 'points', 'chat']) assert.ok(part in x.data, part); assert.equal(x.data.records[0].data.ml, 250);
});
void range;
