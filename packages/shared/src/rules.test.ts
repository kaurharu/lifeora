import { expect, it } from 'vitest';
import { freeSlots, occurrences, planJobs, quietUntil } from './index.js';

const d = (s: string) => new Date(s);
const days = (r: ReturnType<typeof occurrences>) => r.map((o) => o.day);
const IN = 'Asia/Kolkata';

it('repeats weekly on the chosen days', () => {
  const item = { startsAt: d('2027-01-04T07:00:00+05:30'), timeZone: IN, repeat: { freq: 'week' as const, days: [4, 1] } };
  expect(days(occurrences(item, d('2027-01-01T00:00:00Z'), d('2027-01-15T00:00:00Z')))).toEqual(['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14']);
});
it('counts every second week from the first week, even years later', () => {
  const item = { startsAt: d('2027-01-04T07:00:00+05:30'), timeZone: IN, repeat: { freq: 'week' as const, every: 2 } };
  expect(days(occurrences(item, d('2029-01-01T00:00:00Z'), d('2029-01-31T00:00:00Z')))).toEqual(['2029-01-01', '2029-01-15', '2029-01-29']);
});
it('keeps the 31st in long months and uses the last day in short ones', () => {
  const item = { startsAt: d('2027-01-31T09:00:00+05:30'), timeZone: IN, repeat: { freq: 'month' as const } };
  expect(days(occurrences(item, d('2027-01-01T00:00:00Z'), d('2027-05-02T00:00:00Z')))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});
it('keeps the clock time when the clocks change', () => {
  const item = { startsAt: d('2027-03-27T07:00:00Z'), timeZone: 'Europe/London', repeat: { freq: 'day' as const } };
  expect(occurrences(item, d('2027-03-27T00:00:00Z'), d('2027-03-30T00:00:00Z')).map((o) => o.startsAt.toISOString().slice(11, 16))).toEqual(['07:00', '06:00', '06:00']);
});
it('stops after the last day, and includes that day', () => {
  const item = { startsAt: d('2027-01-01T20:00:00+05:30'), timeZone: IN, repeat: { freq: 'day' as const, until: '2027-01-03' } };
  expect(occurrences(item, d('2027-01-01T00:00:00Z'), d('2027-02-01T00:00:00Z'))).toHaveLength(3);
});
it('finds an event already under way', () => {
  const item = { startsAt: d('2027-01-01T22:00:00Z'), endsAt: d('2027-01-02T02:00:00Z'), timeZone: 'UTC', repeat: { freq: 'day' as const } };
  expect(occurrences(item, d('2027-01-05T01:00:00Z'), d('2027-01-05T01:30:00Z'))).toHaveLength(1);
});
it('offers free times outside sleep, work and plans', () => {
  const shape = { wakeAt: '06:30', sleepAt: '22:30', timeZone: IN, work: { start: '09:30', end: '18:00' } };
  const busy = [{ from: d('2027-01-05T06:30:00+05:30'), to: d('2027-01-05T09:30:00+05:30') }];
  const got = freeSlots(shape, busy, 60, d('2027-01-05T00:00:00+05:30'), 1);
  expect(got.map((s) => s.from.toISOString())).toEqual([d('2027-01-05T18:00:00+05:30').toISOString(), d('2027-01-05T21:00:00+05:30').toISOString()]);
});
it('handles night shifts and never offers a past time', () => {
  const shape = { wakeAt: '15:00', sleepAt: '07:00', timeZone: IN, work: { start: '22:00', end: '06:00' } };
  const now = d('2027-01-05T16:10:00+05:30');
  const got = freeSlots(shape, [], 60, now, 1);
  expect(got[0]!.from).toEqual(d('2027-01-05T16:30:00+05:30'));
  for (const s of got) expect(s.to <= d('2027-01-05T22:00:00+05:30') || s.from >= d('2027-01-06T06:00:00+05:30')).toBe(true);
});
it('ends quiet hours on the right morning', () => {
  const s = { quietFrom: '22:00', quietTo: '07:00' };
  expect(quietUntil(d('2027-01-05T23:30:00+05:30'), s, IN)).toEqual(d('2027-01-06T07:00:00+05:30'));
  expect(quietUntil(d('2027-01-06T03:00:00+05:30'), s, IN)).toEqual(d('2027-01-06T07:00:00+05:30'));
  expect(quietUntil(d('2027-01-06T07:00:00+05:30'), s, IN)).toBeNull();
});
it('rotates turns the same way whenever it is calculated', () => {
  const c = { startsAt: d('2027-01-04T19:00:00+05:30'), timeZone: IN, repeat: { freq: 'day' as const }, assignees: ['a', 'b', 'c'], steps: [], effort: 2 };
  const whole = planJobs(c, d('2027-01-04T00:00:00Z'), d('2027-01-12T00:00:00Z'));
  expect(whole.map((j) => j.assigneeId).join('')).toBe('abcabcab');
  expect(planJobs(c, d('2027-01-08T00:00:00Z'), d('2027-01-12T00:00:00Z'))).toEqual(whole.slice(4));
});
it('splits laundry into steps, each with its own person', () => {
  const c = { startsAt: d('2027-01-04T10:00:00+05:30'), timeZone: IN, repeat: null, assignees: ['a'], effort: 4, steps: [{ name: 'wash', afterMinutes: 0 }, { name: 'dry', afterMinutes: 60, assignee: 'b' }] };
  expect(planJobs(c, d('2027-01-01T00:00:00Z'), d('2027-02-01T00:00:00Z')).map((j) => [j.stepName, j.assigneeId, j.effort])).toEqual([['wash', 'a', 2], ['dry', 'b', 2]]);
});
