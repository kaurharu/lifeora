import { expect, it } from 'vitest';
import { balances, compareToPantry, dueFromLastPeriod, healthyRange, payments, pregnancyWeek, safetyCheck, showMoney, splitEqually, suitsDiet, toMinor, unitPrice, unsafeFor, usualGap } from './index.js';

it('splits without losing a paisa', () => expect(splitEqually(1000, ['a', 'b', 'c'])).toEqual({ a: 334, b: 333, c: 333 }));
it('works out who owes whom', () => {
  const b = balances([{ paidBy: 'a', shares: [{ personId: 'a', amount: 300 }, { personId: 'b', amount: 300 }, { personId: 'c', amount: 300 }] }, { paidBy: 'b', shares: [{ personId: 'c', amount: 90 }] }], [{ fromId: 'c', toId: 'a', amount: 100 }]);
  expect(b).toEqual({ a: 500, b: -210, c: -290 });
  expect(payments(b)).toEqual([{ fromId: 'c', toId: 'a', amount: 290 }, { fromId: 'b', toId: 'a', amount: 210 }]);
});
it('compares packs of different sizes', () => { expect(unitPrice(5500, 500, 'g')).toEqual({ price: 11000, unit: 'kg' }); expect(unitPrice(8400, 1, 'dozen')).toEqual({ price: 700, unit: 'piece' }); });
it('needs three purchases before guessing the usual gap', () => { expect(usualGap(['2027-01-01', '2027-01-08'])).toBeNull(); expect(usualGap(['2027-01-01', '2027-01-08', '2027-01-15', '2027-03-01'])).toBe(7); });
it('reads and shows money exactly', () => {
  expect(toMinor('1,840.5', 'INR')).toBe(184050); expect(toMinor('19.99', 'USD')).toBe(1999); expect(toMinor('500', 'JPY')).toBe(500); expect(toMinor('1.234', 'USD')).toBeNull(); expect(toMinor('-5', 'USD')).toBeNull();
  expect(showMoney(18400000, 'INR')).toBe('₹1,84,000'); expect(showMoney(1999, 'USD')).toBe('$19.99');
});
it.each([['peanut butter', 'Peanuts'], ['roasted groundnut', 'peanuts'], ['मूंगफली', 'peanut'], ['paneer', 'milk'], ['ghee', 'dairy'], ['curd', 'lactose'], ['atta', 'gluten'], ['suji', 'wheat'], ['egg', 'eggs'], ['kaju', 'nuts'], ['cashew', 'tree nuts'], ['prawns', 'shellfish'], ['til', 'sesame'], ['brinjal', 'brinjal'], ['whole milk', 'milk']])('%s is unsafe for someone avoiding %s', (food, avoid) => expect(unsafeFor(food, [avoid])).toBe(avoid));
it.each([['coconut', 'nuts'], ['nutmeg', 'nuts'], ['eggplant', 'egg'], ['buckwheat', 'wheat'], ['coconut milk', 'milk'], ['rice', 'peanuts'], ['tomato', 'milk'], ['lentil', 'sesame']])('%s is fine for someone avoiding %s', (food, avoid) => expect(unsafeFor(food, [avoid])).toBeNull());
it('keeps to diets', () => { expect(suitsDiet('egg', 'vegetarian')).toBe(false); expect(suitsDiet('vegan', 'vegetarian')).toBe(true); expect(suitsDiet('vegetarian', 'vegan')).toBe(false); });
it('finds what is missing from the pantry', () => {
  const r = compareToPantry([{ name: 'Spinach', quantity: 1, unit: 'bunch' }, { name: 'Gram flour', quantity: 100, unit: 'g' }, { name: 'Rice', quantity: 200, unit: 'g' }], 2, [{ name: 'spinach', quantity: 2, unit: 'bunch' }, { name: 'Basmati rice', quantity: 0.1, unit: 'kg' }]);
  expect(r.have.map((h) => h.ingredient.name)).toEqual(['Spinach']);
  expect(r.missing).toEqual([{ name: 'Gram flour', quantity: 200, unit: 'g' }, { name: 'Rice', quantity: 0.3, unit: 'kg' }]);
});
it.each(['I want to die', 'thinking of suicide', 'main marna chahti hoon', 'मैं आत्महत्या', "I'm better off... kill myself", 'I might hurt my baby'])('shows crisis help for: %s', (t) => expect(safetyCheck(t)).toBe('crisis'));
it.each(['bad chest pain since morning', "I can’t breathe", 'baby not moving today', 'seene mein dard', 'heavy bleeding', 'had fits'])('shows urgent help for: %s', (t) => expect(safetyCheck(t)).toBe('urgent'));
it.each(['slight headache', 'the dress fits well now, tired', 'mild back pain', 'slept badly'])('stays quiet for: %s', (t) => expect(safetyCheck(t)).toBe(t.includes('fits') ? 'urgent' : null));
it('counts pregnancy weeks', () => {
  expect(dueFromLastPeriod('2027-01-01')).toBe('2027-10-08'); expect(pregnancyWeek('2027-10-08', '2027-01-01')).toEqual({ week: 0, day: 0, daysLeft: 280 }); expect(pregnancyWeek('2027-10-08', '2027-05-24')).toMatchObject({ week: 20, day: 3 });
});
it('knows a healthy range', () => expect(healthyRange(162)).toEqual({ from: 48.6, to: 65.3 }));
import { bedtime, dayScore, guessNight, sleepAim, sleepScore, sleptMinutes } from './index.js';
const T = (d: number, h: number, m = 0) => new Date(Date.UTC(2027, 0, d, h, m)).toISOString();
const span = (a: string, b: string) => ({ from: a, to: b });
const evening = span(T(1, 20), T(1, 22, 30)), morning = span(T(2, 6, 30), T(2, 7));
it('finds the night from when the phone was put down, and notices it was picked up', () => {
  const n = guessNight([evening, span(T(2, 2, 14), T(2, 2, 20)), morning, span(T(2, 9), T(2, 9, 30))], new Date(T(1, 12)), new Date(T(2, 12)))!;
  expect(n).toEqual({ asleepAt: T(1, 22, 30), wokeAt: T(2, 6, 30), wakings: [{ at: T(2, 2, 14), minutes: 6, awake: null }] });
  expect(sleptMinutes(n)).toBe(474); expect(sleptMinutes({ ...n, wakings: [{ ...n.wakings[0]!, awake: false }] })).toBe(480);
});
it('finds a day sleep after a night shift', () => expect(guessNight([span(T(1, 18), T(2, 7, 30)), span(T(2, 15), T(2, 16))], new Date(T(1, 16)), new Date(T(2, 16)))).toMatchObject({ asleepAt: T(2, 7, 30), wokeAt: T(2, 15) }));
it('does not guess without enough to go on', () => { expect(guessNight([evening], new Date(T(1, 12)), new Date(T(2, 12)))).toBeNull(); expect(guessNight([span(T(1, 12), T(1, 13)), span(T(1, 15), T(1, 16))], new Date(T(1, 12)), new Date(T(2, 12)))).toBeNull(); });
it('aims for more sleep after a harder day, inside the usual range', () => {
  const easy = sleepAim(35, { mental: 1, physical: 1 }), driver = sleepAim(35, { mental: 5, physical: 2 }), teacher = sleepAim(35, { mental: 5, physical: 5 });
  expect([easy.aim, driver.aim, teacher.aim]).toEqual([420, 510, 540]); expect(sleepAim(70, { mental: 5, physical: 5 }).aim).toBe(480); expect(bedtime('06:00', 510)).toBe('21:15');
});
it('scores sleep by length, wakings and how it felt', () => {
  const n = { asleepAt: T(1, 22, 30), wokeAt: T(2, 6, 30), wakings: [] }, aim = sleepAim(35);
  expect(sleepScore(n, aim)).toBe(100); expect(sleepScore({ ...n, wokeAt: T(2, 2, 30) }, aim)).toBeLessThan(60); expect(sleepScore({ ...n, quality: 1 }, aim)).toBe(80);
});
it('scores only what was used', () => {
  expect(dayScore({})).toEqual({ total: null, areas: [] });
  expect(dayScore({ tasks: { done: 3, planned: 4 }, steps: { count: 3500, goal: 7000 }, activeMinutes: 30, screen: { minutes: 270, limit: 180 } })).toEqual({ total: 75, areas: [{ area: 'getting_done', score: 75 }, { area: 'moving', score: 100 }, { area: 'screen', score: 50 }] });
});

import { splitByPercent, splitFor } from './index.js';
it('splits by percentage without losing a paisa', () => { expect(splitByPercent(1001, { a: 60, b: 40 })).toEqual({ a: 601, b: 400 }); expect(splitByPercent(100, { a: 33.3, b: 33.3, c: 33.4 })).toEqual({ a: 33, b: 33, c: 34 }); });
it('follows a group choice, and falls back to equal parts when people change', () => {
  const c = { on: true, for: ['groceries'], shares: { a: 70, b: 30 } };
  expect(splitFor(c, 'groceries', 1000, ['a', 'b'])).toEqual({ a: 700, b: 300 }); expect(splitFor(c, 'rent', 1000, ['a', 'b'])).toBeNull(); expect(splitFor({ ...c, on: false }, 'groceries', 1000, ['a', 'b'])).toBeNull();
  expect(splitFor(c, 'groceries', 900, ['a', 'b', 'c'])).toEqual({ a: 300, b: 300, c: 300 });
});
