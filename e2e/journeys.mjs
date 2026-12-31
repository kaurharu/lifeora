import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
const day = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane' }).format(Date.now() + n * 86_400_000), month = () => day().slice(0, 7);
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAF0lEQVR4nGNIO3mSJMQwqmFUw8lhqgEABv+BENdA9xUAAAAASUVORK5CYII=', 'base64');
const equal = (a, b, what) => assert.equal(a, b, `${what}: expected ${b}, got ${a}`), yes = (x, what) => assert.ok(x, what);
/** Two people in one home, joined through the real invitation link. */
async function twoAtHome({ join, step, world }, name = 'Green House') {
  const a = await join('Asha'), b = await join('Ravi');
  step('make a home'); await a.open('/homes/new'); await a.fill('Name', name); await a.tap('Create'); await a.at(/home\/split/); await a.tap('Save'); await a.at(/home\/invite/);
  step('invite and join'); await a.tap('Make an invitation link'); const link = await a.page.getByText(/\/join\//).first().innerText(); yes(link.startsWith(world.app), `the link points to the app: ${link}`);
  await b.open(link.replace(world.app, '')); await b.see(`Join ${name}?`); await b.see('Asha invited you.'); await b.tap('Join'); await b.at(/\/home$/); await b.see(name);
  const id = (await a.api('GET', '/me')).body.households[0].id; return { a, b, id, link: link.replace(world.app, '') };
}
const agree = async (p, path) => { await p.open(path); await p.tap('I agree'); };
const choosePicture = async (p, button) => { const c = p.page.waitForEvent('filechooser'); await (await p.find(button)).click(); await (await c).setFiles({ name: 'day.png', mimeType: 'image/png', buffer: PICTURE }); await p.quiet(); };

export const journeys = [
  { name: 'New person: sign in, set up, Hindi and home', async go({ join, step }) {
    const p = await join('Meera', { setup: true });
    step('language'); await p.see('Language and currency'); equal(await p.page.getByRole('radio', { name: 'Australia' }).getAttribute('aria-checked'), 'true', 'country comes from the device'); await p.tap('Continue');
    step('choose sections'); await p.see('What should Lifeora help with?'); await p.tap('Health and wellness'); await p.tap('Continue');
    step('about you'); await p.fill('Name', 'Meera'); await p.tap('Vegetarian'); await p.fill('Allergies or foods to avoid, with commas', 'Peanut, prawns'); await p.tap('Continue');
    step('work'); await p.tap('Job'); await p.tap('Rotating shifts'); await p.tap('Evening'); await p.tap('Continue');
    step('family'); await p.tap('Partner'); await p.tap('Yes'); await p.tap('Continue');
    step('home'); await p.see('Do you share a home?'); await p.tap('Not now'); await p.see(/Good (morning|afternoon|evening), Meera/);
    const me = (await p.api('GET', '/me')).body; equal(me.diet, 'vegetarian', 'diet'); equal(me.avoidFoods.join(), 'Peanut,prawns', 'foods to avoid'); equal(me.work.thisWeek, 'Evening', 'shift'); yes(me.modules.includes('children'), 'children section turned on'); equal(me.currency, 'AUD', 'currency');
    step('Hindi'); await p.open('/profile'); await p.tap('Language and currency'); await p.tap('हिन्दी'); await p.tap(/सेव|सहेज/); await p.open('/'); await p.page.getByText(/Meera/).first().waitFor(); yes(/[\u0900-\u097F]/.test(await p.words()), 'the app is in Hindi');
    step('reload keeps you signed in'); await p.page.reload(); await p.see(/Meera/);
  } },
  { name: 'Sign in: phone number, wrong code, sign out', refuses: true, async go({ join, make, step, world }) {
    step('phone number typed the usual way'); const p = await join('Sam', { to: '0412 345 678' }); await p.see(/Good .*, Sam/);
    step('sign out'); await p.open('/profile'); await p.tap('Sign out'); await p.see('Send me a code'); await p.open('/money'); await p.see('Send me a code');
    step('wrong code'); const q = await make('Lee'); await q.open('/'); await q.fill('Phone number or email', 'lee@example.com'); await q.tap('Send me a code'); await q.fill('Code', world.codes.get('lee@example.com') === '111111' ? '222222' : '111111'); await q.page.getByRole('checkbox').click(); await q.tap('Continue'); await q.see(/code is not right|not right|wrong/i);
    step('not an address'); await q.open('/'); if (await q.has(/^(Change|Use another)/)) await q.tap(/^(Change|Use another)/); await q.page.reload(); await q.quiet(); await q.fill('Phone number or email', 'hello'); await q.tap('Send me a code').catch(() => {}); equal(world.codes.has('hello'), false, 'no code for a wrong address');
  } },
  { name: 'Account: email shown, phone, password, one account', refuses: true, async go({ join, make, step, world }) {
    const p = await join('Asha', { to: 'asha.k@gmail.com' }), id = (await p.api('GET', '/me')).body.id, words = 'green river lamp';
    step('the email is easy to find'); await p.open('/more'); await p.see('asha.k@gmail.com'); await p.tap(/^Profile and settings/); await p.see('You sign in as'); await p.tap(/^About you/); await p.see('asha.k@gmail.com');
    step('add a phone number'); await p.fill('Phone number', '12'); await p.see('This does not look like a full phone number.'); await p.fill('Phone number', '0412 345 678'); await p.tap('Save'); equal((await p.api('GET', '/me')).body.ownPhone, '+61412345678', 'phone number');
    step('set a password'); await p.open('/setup/you?one=1'); await p.tap(/^Set a password/); await p.fill('New password', 'password123'); await p.see('This is easy to guess.'); await p.fill('New password', words); await p.tap('Send me a code'); await p.see(/We sent a 6-digit code/); await p.fill('Code', world.codes.get('asha.k@gmail.com')); await p.tap('Save password'); await p.see('Your password is saved'); await p.tap('Done'); await p.see(/^Change password/);
    step('sign in with it, typed another way'); await p.open('/profile'); await p.tap('Sign out'); await p.see('Send me a code'); await p.fill('Phone number or email', 'AshaK@gmail.com'); await p.tap('Use my password'); await p.fill('Password', 'wrong words here'); await p.tap('Sign in'); await p.see('That password is not right.'); await p.fill('Password', words); await p.tap('Sign in'); await p.see(/Good .*, Asha/); equal((await p.api('GET', '/me')).body.id, id, 'the same account');
    step('change it'); await p.open('/profile/password'); await p.fill('Current password', words); await p.fill('New password', 'seven quiet birds'); await p.tap('Save password'); await p.see('Your password is saved');
    step('a new account says so'); const q = await make('New'); await q.open('/'); await q.tap('How Lifeora uses your information'); await q.see('Who can see it'); await q.tap('Back'); await q.fill('Phone number or email', 'other@example.com'); await q.tap('Send me a code'); await q.fill('Code', world.codes.get('other@example.com')); await q.page.getByRole('checkbox').click(); await q.tap('Continue'); await q.see('This is a new account'); await q.tap('I already have an account'); await q.see('Welcome to Lifeora'); equal((await (await fetch(`${world.server}/auth/verify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: 'other@example.com', code: '000000', adult: false }) })).json()).error, 'adult_needed', 'the empty account is gone');
  } },
  { name: 'Tasks: add, tick, change, overlap, repeat, delete', async go({ join, step }) {
    const p = await join('Asha');
    step('ready-made task'); await p.open('/task/ready'); await p.tap('Laundry'); await p.tap('Finished'); await p.open('/'); await p.see('Laundry');
    step('own task with a time'); await p.tap('Add'); await p.fill('What needs doing?', 'Call the dentist'); await p.fill('Due', day()); await p.fill('Time', '23:10'); await p.fill('Until', '23:40'); await p.tap('10 min before'); await p.tap('Save'); await p.see('Call the dentist');
    step('tick it'); await p.tap('Call the dentist'); /* a tick or the row, whichever comes first */ if (/\/task\//.test(p.page.url())) { await p.tap('Mark as done'); await p.see('Done!'); await p.open('/'); }
    equal((await p.api('GET', `/plan?from=${day()}T00:00:00%2B10:00&to=${day(1)}T00:00:00%2B10:00`)).body.items.find((x) => x.title === 'Call the dentist').done, true, 'the task is done');
    step('it stays done after a reload'); await p.open('/'); equal(await p.page.getByRole('checkbox', { name: 'Call the dentist' }).getAttribute('aria-checked'), 'true', 'tick');
    step('undo'); await p.page.getByRole('checkbox', { name: 'Call the dentist' }).click(); await p.quiet(); equal((await p.api('GET', `/plan?from=${day()}T00:00:00%2B10:00&to=${day(1)}T00:00:00%2B10:00`)).body.items.find((x) => x.title === 'Call the dentist').done, false, 'undone');
    step('an event that overlaps'); await p.open('/task/edit'); await p.tap('Event'); await p.fill('What needs doing?', 'Dinner out'); await p.fill('Date', day()); await p.fill('Time', '23:20'); await p.fill('Until', '23:50'); await p.tap('Save'); await p.see('This overlaps'); await p.tap('Keep both'); await p.open('/plan'); await p.see('Dinner out');
    step('change it'); await p.tap('Dinner out'); await p.tap('Edit'); await p.fill('What needs doing?', 'Dinner with Ravi'); await p.fill('Time', '21:00'); await p.fill('Until', '22:00'); await p.tap('Save'); await p.open('/plan'); await p.see('Dinner with Ravi'); await p.gone('Dinner out');
    step('every day'); await p.open('/task/edit'); await p.fill('What needs doing?', 'Water the garden'); await p.fill('Due', day()); await p.tap('Daily'); await p.tap('Save'); await p.open('/plan'); await p.tap('Tomorrow'); await p.see('Water the garden');
    step('the small bin asks first'); await p.open('/task/edit'); await p.fill('What needs doing?', 'Buy stamps'); await p.fill('Due', day()); await p.tap('Save'); await p.open('/'); const bin = () => p.page.getByRole('button', { name: 'Delete Buy stamps' }).filter({ visible: true }).click(); await bin(); await p.see('Delete “Buy stamps”?'); await p.tap('Keep it'); await p.see('Buy stamps'); await bin(); await p.tap('Delete'); await p.gone('Buy stamps'); await p.quiet(); await p.page.reload(); await p.see('Water the garden'); await p.gone('Buy stamps');
    step('delete'); await p.open('/plan'); await p.tap(/^Dinner with Ravi/); await p.tap('Delete'); await p.see('Are you sure?'); await p.tap('Delete'); await p.open('/plan'); await p.gone('Dinner with Ravi');
    step('score and week'); await p.open('/score'); await p.see('Lifeora score'); await p.open('/week'); await p.see('Your week');
  } },
  { name: 'Calendar: own schedule, bills, roster and privacy', async go(x) {
    const { a, b, id } = await twoAtHome(x), { step } = x, chosen = (n) => a.page.getByRole('radio', { name: n }).filter({ visible: true });
    const add = (path, body) => a.api('PUT', path, body).then((r) => yes(r.status < 300, `${path}: ${r.status} ${JSON.stringify(r.body)}`)), all = { notes: '', place: '', area: 'home', priority: 'medium', timeZone: 'Australia/Brisbane', isProtected: false, outdoor: false, reminders: [] };
    const bill = crypto.randomUUID(); step('things from other pages'); await add(`/bills/${bill}`, { title: 'Power bill', amount: 8400, currency: 'AUD', dueOn: day() });
    await add(`/chores/${crypto.randomUUID()}`, { householdId: id, title: 'Clean the bathroom', startsAt: `${day()}T23:00:00+10:00`, timeZone: 'Australia/Brisbane', repeat: { freq: 'week' }, assignees: [(await a.api('GET', '/me')).body.id] });
    await add(`/tasks/${crypto.randomUUID()}`, { ...all, kind: 'task', title: 'Buy stamps', startsAt: `${day()}T00:00:00+10:00`, endsAt: null, allDay: true, repeat: null, householdId: null });
    step('the calendar shows them, without daily tasks'); await a.open('/plan'); await a.see('Buy stamps'); await a.tap('Calendar'); await a.see('Power bill'); await a.see(/\$84/); await a.see('Clean the bathroom'); await a.gone('Buy stamps');
    step('write my own'); await a.tap('Add to calendar'); await a.see('What is it?'); equal(await a.has('Daily'), false, 'no daily repeat here'); await a.fill('What is it?', 'Parent meeting'); await a.fill('From', '16:00'); await a.fill('To', '17:00'); await a.fill('Place', 'Hill School'); await a.tap('Save'); await a.at(/\/plan/); await a.see('Parent meeting'); await a.open('/plan?view=calendar'); await a.see('Parent meeting'); await a.see(/4:00 pm – 5:00 pm, Hill School/i); await a.see('Only me');
    step('show one kind only'); await a.tap('Bills'); await a.gone('Parent meeting'); await a.see('Power bill'); await a.tap('All'); await a.see('Parent meeting');
    step('paying the bill shows here'); await add(`/bills/${bill}/paid`, { dueOn: day(), paid: true }); await a.open('/plan?view=calendar'); await a.see('Paid');
    step('my work roster'); await a.tap('My work roster'); await a.see('Shift times'); const n = (new Date(`${day()}T12:00:00Z`).getUTCDay() + 6) % 7; await a.tap('Morning', n); await a.tap('Off', (n + 1) % 7); await a.tap('Save my roster'); await a.open('/plan?view=calendar'); await a.see('Morning'); await a.see(/6:00 am – 2:00 pm/i);
    step('copy last week'); await a.open(`/roster?on=${day(7)}`); await a.tap('Copy last week'); equal(await chosen('Morning').nth(n).getAttribute('aria-checked'), 'true', 'the shift was copied'); await a.tap('Save my roster'); await a.open(`/roster?on=${day(7)}`); equal(await chosen('Morning').nth(n).getAttribute('aria-checked'), 'true', 'the copy was saved');
    step('tap again to clear, and a new shift'); await a.tap('Morning', n); equal(await chosen('Morning').nth(n).getAttribute('aria-checked'), 'false', 'cleared'); await a.tap('Change shift times'); await a.fill('New shift name', 'Split'); await a.tap('Add shift'); await a.tap('Split', n); await a.tap('Save my roster'); equal((await a.api('GET', `/roster?from=${day(7)}&to=${day(7)}`)).body[0].name, 'Split', 'the new shift');
    step('other months'); await a.open('/plan?view=calendar'); await a.tap('Next month'); await a.tap('Month before'); await a.see('Power bill');
    step('Ravi sees none of it'); await b.open('/plan?view=calendar'); await b.see('Add to calendar'); await b.quiet(); const words = await b.words(); for (const w of ['Power bill', 'Parent meeting', 'Morning', 'Clean the bathroom']) equal(words.includes(w), false, `${w} stays private`);
  } },
  { name: 'Household: invite, chores, swap, roles, leave', refuses: true, async go(x) {
    const { a, b, id, link } = await twoAtHome(x), { step } = x;
    step('the link works once'); const c = await x.join('Zoe'); await c.open(link); await c.see('Invitation ended');
    step('give Ravi a chore'); await a.open('/home/chore'); await a.fill('Chore', 'Clean the oven'); await a.tap('Ravi'); await a.fill('First day', day()); await a.fill('Done by', '23:50'); await a.tap('Save chore'); await a.open('/home/chores'); await a.see('Clean the oven');
    step('Ravi sees it and is told'); await b.open('/home'); await b.see('Clean the oven'); await b.see('Your turn'); await b.open('/alerts'); await b.see(/Clean the oven/);
    step('ask to swap'); const job = (await b.api('GET', `/households/${id}/dashboard?from=${day()}T00:00:00%2B10:00&to=${day(7)}T00:00:00%2B10:00`)).body.today.find((j) => j.title === 'Clean the oven'); yes(job, 'the chore is on today’s board'); await b.open(`/home/swap?job=${job.id}`); await b.tap('Asha'); await b.tap('Send request'); await a.open('/exchanges'); await a.see('Clean the oven'); await a.tap('Accept'); await a.open('/home'); await a.see('Your turn');
    step('Asha does it'); await a.page.getByRole('checkbox', { name: 'Clean the oven' }).first().click(); await a.quiet(); await b.open('/home'); await b.see(/done \d/); await b.open('/home/workload'); await b.see(/1 chores?, /);
    step('laundry with steps'); await a.open('/home/chore'); await a.tap('Laundry'); await a.see('Steps'); await a.tap('Save chore'); await a.open('/home/chores'); await a.see(/Laundry/);
    step('a note for everyone'); await a.open('/home'); await a.fill('Leave a note for everyone', 'Bins go out tonight'); await a.tap(/^(Post|Add|Leave|Send|Save)/); await b.open('/home'); await b.see('Bins go out tonight');
    step('roles'); await a.open('/home/people'); await a.tap(/^Ravi/); await a.tap('Administrator'); await b.open('/home/people'); await b.see('Invite people');
    step('someone outside sees nothing'); equal((await c.api('GET', `/households/${id}`)).status >= 403, true, 'a stranger is refused'); equal((await c.api('GET', `/households/${id}/chat`)).status >= 403, true, 'a stranger cannot read the chat');
    step('leave'); await b.open('/home/people'); await b.tap(/^Ravi/); await b.tap('Leave'); await b.tap('Leave'); await b.at(/\/home$/); await b.see('Share your home or make a group'); equal((await b.api('GET', `/households/${id}`)).status >= 403, true, 'access ends at once');
  } },
  { name: 'Group chat: messages, a list, mute, delete', async go(x) {
    const { a, b, id } = await twoAtHome(x), { step } = x;
    step('say hello'); await a.open(`/groups/${id}/chat`); await a.fill('Message', 'Dinner at 7?'); await a.tap('Send'); await b.open(`/groups/${id}/chat`); await b.see('Dinner at 7?'); await b.fill('Message', 'Yes, I will cook'); await b.tap('Send'); await a.see('Yes, I will cook');
    step('it arrives without a reload'); await b.fill('Message', 'Buy tomatoes'); await b.tap('Send'); await a.page.getByText('Buy tomatoes').first().waitFor({ timeout: 12_000 });
    step('send a list'); await a.api('PUT', `/lists/${crypto.randomUUID()}`, { householdId: id, name: 'Weekend shop', currency: 'AUD' }); await a.open(`/groups/${id}/chat`); await a.tap('Share or assign'); await a.tap(/^Weekend shop/); await b.page.getByText('Weekend shop').first().waitFor({ timeout: 12_000 }); await b.tap(/^Weekend shop/); await b.at(/food\/lists/);
    step('delete and mute'); await a.open(`/groups/${id}/chat`); await a.tap('Delete', 0); await b.open(`/groups/${id}/chat`); await b.see('Message deleted'); await b.tap('Mute'); await b.see('Unmute');
  } },
  { name: 'Shared costs: percentages, who owes, paying back', async go(x) {
    const { a, b } = await twoAtHome(x), { step } = x;
    step('60 and 40'); await a.open('/home/split'); await a.tap('Yes, split costs'); await a.tap('By percentage'); await a.fill('Asha, %', '60'); await a.fill('Ravi, %', '30'); await a.see('90% of 100% shared out.'); equal(await a.page.getByRole('button', { name: 'Save' }).isDisabled(), true, 'cannot save 90%'); await a.fill('Ravi, %', '40'); await a.tap('Save');
    step('Asha pays 100'); await a.open('/money/split'); await a.tap('Add shared expense'); await a.fill('Amount, AUD', '100'); await a.fill('What for', 'Big shop'); await a.see(/\$60/); await a.tap('Save'); await a.open('/money/split'); await a.see('You are owed'); await a.see(/\$40/);
    step('Ravi owes 40 and pays'); await b.open('/money/split'); await b.see('You owe'); await b.tap(/^You pays? Asha/); await b.see('Waiting for them to confirm');
    step('Asha confirms'); await a.open('/money/split'); await a.see('Did you receive it?'); await a.tap('Yes, received'); await a.see(/You are even|Nothing to settle/); await b.open('/money/split'); await b.see(/You are even|Nothing to settle/);
  } },
  { name: 'Food: grocery list, pantry, prices, meals, recipes', async go({ join, step }) {
    const p = await join('Asha');
    step('make a list'); await p.open('/food/lists'); await p.fill('List name', 'Groceries'); await p.tap('Make list'); for (const i of ['Milk', 'Rice', 'Paneer']) { await p.fill('Add an item', i); await p.tap('Add'); } await p.see('Paneer');
    step('type prices and tick'); await p.fill('Price paid for Milk', '3.50'); await p.page.getByRole('checkbox', { name: 'Milk' }).click(); await p.quiet(); await p.fill('Price paid for Rice', '12'); await p.page.getByRole('checkbox', { name: 'Rice' }).click(); await p.quiet(); await p.see(/\$15\.50/);
    step('finish shopping'); await p.tap('Finish shopping'); await p.tap(/^(Finish|Save|Done)/); await p.see(/2 items finished/); await p.open('/food/pantry'); await p.see('Milk'); await p.open('/money'); await p.see(/15\.50/);
    step('the unfinished item stays'); await p.open('/food/lists'); await p.see('Paneer');
    step('prices are remembered'); await p.open('/food/prices'); await p.fill('Search', 'milk'); await p.see(/3\.50/);
    step('pantry item that expires'); await p.open('/food/item'); await p.fill('Item', 'Spinach'); await p.tap('bunch'); await p.tap('Vegetables'); await p.fill('Expires', day(1)); await p.tap('Save'); await p.open('/food/pantry'); await p.see('Use soon'); await p.open('/'); await p.see(/Use soon: Spinach/);
    step('own recipe'); await p.open('/food/recipe-edit'); await p.fill('Name', 'Asha’s khichdi'); await p.fill('Item', 'Rice'); await p.fill('Amount', '200'); await p.fill('Steps, one on each line', 'Wash the rice.\nCook it.'); await p.tap('Save recipe'); await p.open('/food/recipes'); await p.fill('Search or type an ingredient', 'khichdi'); await p.see('Asha’s khichdi');
    step('plan meals from the library'); await p.open('/food/week'); await p.tap('3 days'); await p.tap(/^Make it/); await p.see(/Day|Breakfast|day/); yes(await p.has(/^(Save|Add|Use)/), 'the plan can be saved'); await p.tap(/^(Save|Add|Use)/);
    step('a meal of my own'); await p.open('/food/meal'); await p.tap('Snack'); await p.fill('What are you having?', 'Fruit bowl'); await p.tap('Save'); await p.open('/food/meals'); await p.see('Fruit bowl');
    step('receipt picture'); await p.open('/food/receipts'); await p.fill('Shop', 'Corner Store'); await choosePicture(p, 'Choose a photo'); await p.see('Corner Store');
  } },
  { name: 'Money: expense, bill, subscription, budget', async go({ join, step }) {
    const p = await join('Asha');
    step('expense'); await p.open('/money'); await p.tap('Add expense'); await p.fill('Amount, AUD', '42.75'); await p.fill('What for', 'Shoes'); await p.tap('Clothes'); await p.tap('Save'); await p.see('Shoes'); await p.see(/42\.75/);
    step('change it'); await p.tap(/^Shoes/); await p.fill('Amount, AUD', '40'); await p.tap('Save'); await p.see(/A?\$40/);
    step('bill'); await p.open('/money/bill'); await p.fill('Name', 'Internet'); await p.fill('Amount, AUD. Leave empty if it changes.', '79'); await p.fill('First due date', day(2)); await p.tap('Save'); await p.open('/'); await p.see('Internet'); await p.open('/money/bills'); await p.page.getByRole('checkbox', { name: /^Due/ }).first().click(); await p.see(/Paid for/); await p.quiet(); await p.open('/money'); await p.see(/\$79/);
    step('bill that changes'); await p.open('/money/bill'); await p.fill('Name', 'Power'); await p.fill('First due date', day(1)); await p.tap('Save'); await p.open('/money/bills'); await p.page.getByRole('checkbox', { name: /^Due/ }).last().waitFor(); for (let n = 0; n < 6 && !/pay=/.test(p.page.url()); n++) { const x = p.page.locator('div', { has: p.page.getByText('Power', { exact: true }) }).filter({ hasNotText: 'Internet' }).getByRole('checkbox').first(); await x.click(); await p.quiet(); } await p.fill('How much was it, AUD?', '120.5'); await p.tap('Mark as paid'); await p.open('/money'); await p.see(/120\.50/);
    step('budget'); await p.open('/money/budget'); await p.fill('Amount, AUD', '50'); await p.tap('Save limit'); await p.quiet(); await p.open('/money'); await p.see(/Over budget/); equal((await p.api('GET', `/expenses?month=${month()}`)).body.some((e) => e.amount === 4000), true, 'the expense is stored in cents');
    step('wrong amount'); await p.open('/money/expense'); await p.fill('Amount, AUD', 'abc'); equal(await p.page.getByRole('button', { name: 'Save' }).isDisabled(), true, 'letters are refused');
  } },
  { name: 'Health: sleep, day, steps, water, medicine, screen', async go(x) {
    const { a, b } = await twoAtHome(x), { step } = x; await agree(a, '/health');
    step('sleep'); await a.open('/health/sleep'); await a.fill('Fell asleep', '22:30'); await a.fill('Woke up', '06:00'); await a.tap('1'); await a.tap(/^(Good|Great|Okay|OK)/); await a.tap('Save'); await a.see(/You slept 7 h/);
    step('work and day'); await a.open('/health/work'); await a.fill('What is your work?', 'Truck driver'); await a.tap(/^Very heavy$/, 0); await a.tap(/^Light$/, 1); await a.tap('I drive or use machines for work'); await a.tap('Save'); await a.open('/health/day'); await a.tap('Yes'); await a.tap('Save my day'); await a.see(/Tonight: aim for/); await a.see('You drive or use machines for work');
    step('steps'); equal((await a.api('PUT', `/daily/steps/${day()}`, { count: 6500, source: 'mine' })).status, 400, 'typed steps are refused'); await a.api('PUT', `/daily/steps/${day()}`, { count: 6500, source: 'phone' }); await a.open('/health/steps'); await a.see(/6500 of|6,500 of/); equal(await a.page.getByLabel('Steps', { exact: true }).filter({ visible: true }).count(), 0, 'nowhere to type steps');
    step('screen time'); await a.open('/health/screen'); await a.fill('Hours', '5'); await a.fill('Minutes', '10'); await a.tap('Save'); await a.see('Okay, that is a lot of screen for one day');
    step('water and mood'); await a.open('/health'); await a.tap('A glass, 250 ml'); await a.tap('A glass, 250 ml'); await a.page.getByRole('progressbar', { name: /500 ml/ }).waitFor();
    step('medicine'); await a.open('/record?kind=medicine'); await a.fill('Name', 'Vitamin D'); await a.fill('Dose, as your doctor told you', '1 tablet'); await a.tap('Save'); await a.open('/health/medicines'); await a.page.getByRole('checkbox', { name: 'Vitamin D' }).first().click(); await a.see('All of today’s medicines are marked.');
    step('weight and trends'); await a.open('/record?kind=weight'); await a.page.getByLabel(/kg/i).first().fill('62'); await a.tap('Save'); await a.open('/health/weight'); await a.see(/62/); await a.open('/health/trends'); await a.open('/score'); await a.see(/\d+/);
    step('workout plan from the library'); await a.open('/health/plan'); await a.tap('No'); await a.tap('Make it without AI'); await a.see('Your workout plan'); await a.tap('Save this plan'); await a.at(/health\/workouts/); await a.see(/\d+ min|Mon|Tue|Wed/);
    step('nobody at home can see it'); const mine = (await a.api('GET', '/me')).body.id; await agree(b, '/health'); for (const k of ['sleep', 'medicine', 'weight', 'dayCheck']) equal((await b.api('GET', `/records?kinds=${k}`)).body.length, 0, `Ravi’s ${k}`); await b.open('/home/people'); equal(/Vitamin|slept/i.test(await b.words()), false, 'health on the home screen'); yes(mine, 'me');
    step('words that need help'); await a.open('/health/day'); await a.fill('Anything you want to write down', 'I want to end my life'); await a.tap('Save changes'); await a.see(/13 11 14/);
  } },
  { name: 'Journal: words, picture, only mine, delete', refuses: true, async go(x) {
    const { a, b } = await twoAtHome(x), { step } = x;
    step('too many words'); await a.open(`/journal/${day()}`); await a.fill('Write about your day', Array(151).fill('word').join(' ')); await a.see('151 of 150 words'); equal(await a.page.getByRole('button', { name: 'Save' }).isDisabled(), true, '151 words cannot be saved');
    step('write and add a picture'); await a.fill('Write about your day', 'A quiet walk by the river.'); await choosePicture(a, 'Choose a photo'); await a.page.getByAltText('Your journal picture').first().waitFor(); await a.tap('Save'); await a.open('/journal'); await a.see('A quiet walk by the river.');
    step('it is there again'); await a.open(`/journal/${day()}`); equal(await a.page.getByLabel('Write about your day').inputValue(), 'A quiet walk by the river.', 'words'); await a.page.getByAltText('Your journal picture').first().waitFor();
    step('print it'); await a.open('/journal'); await a.tap('Print my journal'); await a.see('1 day is written here.'); await a.tap('Pink'); const file = a.page.waitForEvent('download', { timeout: 20_000 }); await a.tap('Make my PDF'); const pdf = await file; equal(pdf.suggestedFilename().endsWith('.pdf'), true, 'a PDF'); equal((await readFile(await pdf.path())).subarray(0, 5).toString(), '%PDF-', 'the file is a PDF'); await a.see('Your PDF is in your downloads. Open it to print it.');
    step('days with nothing'); await a.tap('One day'); await a.fill('Date', day(-3)); await a.see('Nothing is written in these days.'); equal(await a.page.getByRole('button', { name: 'Make my PDF' }).isDisabled(), true, 'nothing to print');
    step('a chosen span'); await a.tap('Choose dates'); await a.fill('From', day(1)); await a.see('The first date must come before the last date.'); await a.fill('From', day(-40)); await a.see('1 day is written here.');
    step('nobody else can print it'); equal((await b.api('GET', `/journal/print/count?from=${day(-3)}&to=${day()}`)).body.days, 0, 'Ravi’s count');
    step('nobody else can read it'); equal((await b.api('GET', `/journal/${day()}`)).body.page, null, 'Ravi’s view'); equal((await b.api('GET', `/journal/${day()}/photo`)).status >= 400, true, 'picture');
    step('tomorrow is closed'); await a.open(`/journal/${day(1)}`); await a.see('You can write this page when the day comes.');
    step('delete'); await a.open(`/journal/${day()}`); await a.tap('Delete this page'); await a.tap('Delete this page'); await a.open('/journal'); await a.see('No pages yet');
  } },
  { name: 'Pregnancy, children and carers', refuses: true, async go(x) {
    const { a, b } = await twoAtHome(x), { step } = x;
    step('due date'); await agree(a, '/pregnancy'); await a.tap('Due date from my doctor'); await a.fill('Due date', day(100)); await a.tap('Save'); await a.see(/Week 25, day 5/); await b.open('/home/people'); equal(/pregnan/i.test(await b.words()), false, 'pregnancy is not shown to Ravi');
    step('stop tracking'); await a.tap('Stop tracking'); await a.tap('Stop, and delete my records'); await a.at(/\/more/); equal((await a.api('GET', '/records?kinds=pregnancy')).body.length, 0, 'records deleted');
    step('add a child'); await agree(a, '/children'); await a.tap('Add a child'); await a.fill('Name', 'Mina'); await a.fill('Date of birth', day(-200)); await a.fill('Allergies, with commas', 'Egg'); await a.tap('Save'); await a.see(/Avoid: Egg/); await a.tap('Wet diaper'); await a.see(/Wet/);
    step('Ravi sees Mina only when allowed'); await agree(b, '/children'); await b.see('No children added yet'); await a.page.getByRole('switch', { name: 'Ravi' }).click(); await a.quiet(); await b.open('/children'); await b.see('Mina');
    step('and not after it is turned off'); await a.page.getByRole('switch', { name: 'Ravi' }).click(); await a.quiet(); await b.open('/children'); await b.see('No children added yet');
  } },
  { name: 'People, birthdays, goals and hobbies', async go({ join, step }) {
    const p = await join('Asha');
    step('a person'); await p.open('/people'); await p.tap('Add', 0); await p.page.getByLabel(/^Name/).first().fill('Nani'); await p.tap('Save'); await p.open('/people'); await p.see('Nani');
    step('a goal with steps'); await p.open('/record?kind=goal'); await p.fill('Goal', 'Run 5 km'); await p.fill('Small steps, one on each line', 'Walk 2 km\nRun 1 km'); await p.tap('Save'); await p.open('/growth'); await p.see('Run 5 km');
    step('a hobby'); await p.open('/record?kind=hobby'); await p.fill('Hobby', 'Painting'); await p.tap('Save'); await p.open('/growth'); await p.see('Painting');
  } },
  { name: 'Privacy: agree, withdraw, download, delete account', refuses: true, async go({ join, step }) {
    const p = await join('Asha');
    step('health is closed until I agree'); equal((await p.api('PUT', `/records/steps/${crypto.randomUUID()}`, { day: day(), at: null, childId: null, data: { count: 10, source: 'phone' } })).status, 403, 'refused before agreeing'); await agree(p, '/health'); await p.api('PUT', `/records/steps/${crypto.randomUUID()}`, { day: day(), at: null, childId: null, data: { count: 10, source: 'phone' } });
    step('steps come from the phone'); await p.open('/health/steps'); await p.see('Your phone counts your steps'); equal(await p.page.getByRole('textbox').count(), 1, 'only the goal can be typed');
    step('download'); await p.open('/privacy'); const d = p.page.waitForEvent('download', { timeout: 15_000 }); await (await p.find('Download my data')).click(); yes((await d).suggestedFilename(), 'a file is downloaded');
    step('withdraw'); await p.tap('Health and wellness'); await p.quiet(); if (await p.has(/^(Turn off|Stop|Withdraw|Delete)/)) await p.tap(/^(Turn off|Stop|Withdraw|Delete)/); await p.open('/health'); await p.see('I agree');
    step('devices and sharing'); await p.open('/devices'); await p.see(/This device/); await p.open('/privacy/shares'); await p.open('/about'); await p.see(/Harinder Kaur/);
    step('delete the account'); await p.open('/privacy'); await p.tap('Delete my account'); await p.see(/After 7 days/); await p.tap('Delete my account'); await p.see('Send me a code');
  } },
  { name: 'No internet: a list still works and is sent later', refuses: true, async go({ join, step }) {
    const p = await join('Asha'); step('make a list'); await p.open('/food/lists'); await p.fill('List name', 'Market'); await p.tap('Make list'); await p.fill('Add an item', 'Onions'); await p.tap('Add'); await p.see('Onions');
    step('go offline'); await p.page.context().setOffline(true); await p.page.getByRole('checkbox', { name: 'Onions' }).click(); await p.fill('Add an item', 'Garlic'); await p.tap('Add'); await p.see('Garlic'); equal((await p.page.getByRole('checkbox', { name: 'Onions' }).getAttribute('aria-checked')), 'true', 'ticked offline');
    step('come back'); await p.page.context().setOffline(false); let items = []; for (let i = 0; i < 40; i++) { await p.page.waitForTimeout(1000); items = (await p.api('GET', '/lists')).body[0].items; if (items.length === 2 && items.some((x) => x.tickedAt)) break; } equal(items.length, 2, 'items on the server'); yes(items.find((x) => x.name === 'Onions').tickedAt, 'the tick was sent');
  } },
  { name: 'Assistant switched off: everything else works', refuses: true, async go({ join, step }) {
    const p = await join('Asha');
    step('the chat says so'); await p.open('/ask'); await p.see('The assistant is switched off'); await p.see('You can do everything in Lifeora by tapping.'); equal(await p.page.getByRole('textbox').count(), 0, 'no message box'); await p.open('/assistant'); await p.see('The assistant is switched off'); await p.open('/growth-ideas'); await p.see('The assistant is switched off');
    step('the server refuses too'); equal((await p.api('POST', '/assistant/messages', { id: crypto.randomUUID(), text: 'hello' })).status >= 400, true, 'no AI answer');
    step('recipes come from the library'); await p.open('/food/cook'); await p.fill('What do you have? Put a comma between foods.', 'rice, curd'); await p.tap('Find recipes'); await p.see('Curd rice');
    step('a meal plan and a workout plan without AI'); await p.open('/food/week'); await p.see('Make it from the library'); await p.tap('Make it from the library'); await agree(p, '/health'); await p.open('/health/plan'); await p.tap('No'); await p.tap('Make it without AI'); await p.see('Your workout plan');
  } },
  { name: 'Assistant switched on, with a pretend AI', async go({ join, step }) {
    const p = await join('Asha', { smart: true });
    step('allow it'); await p.open('/ask'); await p.tap(/^(I agree|Allow|Turn on|Continue|Set up|Start)/); for (let i = 0; i < 4 && !(await p.page.getByRole('textbox').filter({ visible: true }).count()); i++) await p.tap(/^(I agree|Allow|Turn on|Continue|Save|Open Chat|Start|Next)/);
    step('talk'); await p.page.getByRole('textbox').first().fill('I had a hard day'); await p.tap(/^Send/); await p.see('That sounds hard. What happened?');
    step('nothing is added without a yes'); await p.page.getByRole('textbox').first().fill('Add milk to my list'); await p.tap(/^Send/); await p.see('Milk'); equal((await p.api('GET', '/lists')).body.flatMap((l) => l.items).length, 0, 'not added yet'); await p.tap(/^(Yes|Add)/); await p.quiet(); equal((await p.api('GET', '/lists')).body.flatMap((l) => l.items).some((i) => i.name === 'Milk'), true, 'added after yes');
    step('the last message of the day'); for (let i = 0; i < 3; i++) { await p.page.getByRole('textbox').first().fill('Tell me more'); await p.tap(/^Send/); await p.page.waitForTimeout(400); } await p.see(/last message/i); await p.see(/owner@example\.com/);
  } },
  { name: 'Left open past midnight: the new day shows by itself', async go({ join, step }) {
    const p = await join('Asha'); step('today'); await p.page.clock.install(); await p.open('/plan'); const said = (n) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Australia/Brisbane' }).format(Date.now() + n * 86_400_000).replace(/^(\w+) /, '$1, '); await p.see(said(0));
    step('a day later'); await p.page.clock.fastForward(24 * 3600 * 1000); await p.page.clock.runFor(9000); await p.see(said(1));
  } },
  ...[['phone', { width: 390, height: 844 }, 'en'], ['small phone, Hindi', { width: 320, height: 640 }, 'hi'], ['computer', { width: 1280, height: 800 }, 'en']].map(([where, size, language]) => ({ name: `Every page opens and fits: ${where}`, seconds: 170, async go({ join, step }) {
    const p = await join('Asha', { size, me: { language } }); for (const c of ['health', 'pregnancy', 'children']) await p.api('PUT', `/me/consents/${c}`, { on: true }); const bad = [];
    for (const r of ROUTES) { step(r); await p.open(r); const w = await p.words(), wide = await p.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), cut = await p.page.evaluate(() => [...document.querySelectorAll('[role=button],[role=tab],[role=radio],input,textarea')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.height && (b.right > innerWidth + 1 || b.left < -1); }).length); if (w.length < 20) bad.push(`${r} is empty`); if (wide > 1 || cut) bad.push(`${r} is wider than the screen`); if (/undefined|NaN|\[object|\{[a-z]+\}/.test(w)) bad.push(`${r} shows a broken word`); if (/Unmatched|not found/i.test(w)) bad.push(`${r} is missing`); if (language === 'hi' && (w.match(/[\u0900-\u097F]/g) ?? []).length < 8) bad.push(`${r} is not in Hindi`); }
    assert.deepEqual(bad, [], bad.join('; '));
  } })),
];
const ROUTES = ['/', '/plan', '/plan?view=calendar', '/roster', '/task/edit?calendar=1', '/profile/password', '/profile/email', '/facts', '/week', '/task/edit', '/task/ready', '/weather', '/alerts', '/score', '/settings/alerts', '/home', '/home/chores', '/home/chore', '/homes', '/homes/new', '/exchanges', '/food/lists', '/food/pantry', '/food/item', '/food/recipes', '/food/recipe-edit', '/food/cook', '/food/meals', '/food/meal', '/food/week', '/food/prices', '/food/receipts', '/money', '/money/expense', '/money/bills', '/money/bill', '/money/budget', '/money/split', '/health', '/health/sleep', '/health/day', '/health/work', '/health/steps', '/health/screen', '/health/phone', '/health/medicines', '/health/weight', '/health/workouts', '/health/plan', '/health/calm', '/health/records', '/health/trends', '/pregnancy', '/children', '/child/edit', '/people', '/growth', '/growth-ideas', '/journal', '/journal/print', '/ask', '/assistant', '/more', '/profile', '/profile/edit', '/privacy', '/privacy/shares', '/devices', '/connections', '/about', '/help'];
