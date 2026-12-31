import { secretIn, SCREENS, unsafeFor } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ChoresController } from '../chores.controller.js';
import type { Db, Row, Tx } from '../db.js';
import { FoodController } from '../food.controller.js';
import { Fail, type Me } from '../http.js';
import { MoneyController } from '../money.controller.js';
import { freeFor, PlanController, planItems } from '../plan.controller.js';
import { needsCare } from '../care.js';
import { RecordsController, unseal } from '../records.controller.js';
import { seal } from '../seal.js';
import type { ToolSpec } from './brain.js';

export type Op = 'task' | 'taskDone' | 'taskRemove' | 'chore' | 'jobDone' | 'jobAssign' | 'list' | 'listItem' | 'recipe' | 'meal' | 'purchase' | 'workout' | 'memory';
export interface Step { op: Op; id: string; body?: unknown }
/** A change that waits for a yes. `items` is what the person sees; `steps` is exactly what will be saved. */
export interface Action { id: string; kind: string; items: { title: string; date?: string; time?: string; note?: string }[]; steps: Step[] }
export interface Link { title: string; to: string }
interface Ref { type: 'task' | 'job' | 'list' | 'recipe'; id: string; title: string; to: string; row: Row; day?: string }
export interface Ask { me: Me; db: Db; zone: string; today: string; currency: string; homes: { id: string; name: string }[]; parts: Set<string>; allow: { health: boolean; money: boolean; memory: boolean }; refs: Map<string, Ref>; actions: Action[]; seen: string[] }
interface Tool extends ToolSpec { part?: string; needs?: 'health' | 'money' | 'memory'; run(a: Ask, input: any): Promise<unknown> }

const day = z.iso.date(), clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), words = (n: number) => z.string().trim().min(1).max(n), area = z.enum(['work', 'home', 'personal']);
const repeat = z.strictObject({ freq: z.enum(['day', 'week', 'month', 'year']), every: z.number().int().min(1).max(99).optional(), days: z.array(z.number().int().min(1).max(7)).max(7).optional().describe('1 is Monday, 7 is Sunday') });
const home = z.string().max(80).optional().describe('Name of the home or group. Leave out for private.');
class Sorry extends Error {}                                     // told to the AI, so it can correct itself or explain
const at = (a: Ask, d: string, c = '00:00') => { const x = DateTime.fromISO(`${d}T${c}`, { zone: a.zone }); if (!x.isValid) throw new Sorry('That date or time does not exist.'); return x; };
const local = (a: Ask, d: Date) => DateTime.fromJSDate(d, { zone: a.zone });
const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
const homeOf = (a: Ask, name?: string) => { if (!name) return null; const h = a.homes.find((x) => same(x.name, name)); if (!h) throw new Sorry(`No home or group has that name. They have: ${a.homes.map((x) => x.name).join(', ') || 'none'}.`); return h; };
const mark = (a: Ask, r: Ref) => { for (const [k, x] of a.refs) if (x.type === r.type && x.id === r.id && x.day === r.day) return k; const k = `${r.type[0]}${a.refs.size + 1}`; a.refs.set(k, r); return k; };
const pick = (a: Ask, ref: string, ...types: Ref['type'][]) => { const r = a.refs.get(ref.replace(/[[\]]/g, '')); if (!r || !types.includes(r.type)) throw new Sorry('That ref is not known. Read the items first, then use a ref from the result.'); return r; };
const suggest = (a: Ask, x: Omit<Action, 'id'>) => { if (a.actions.length >= 8) throw new Sorry('That is enough suggestions for one answer.'); a.actions.push({ ...x, id: randomUUID() }); return { status: 'shown to the person with a Yes button', saved: false }; };
const taskLine = (a: Ask, i: Row, mates = false) => {
  const s = i.startsAt ? local(a, i.startsAt) : null, e = i.endsAt ? local(a, i.endsAt) : null;
  return { ref: mark(a, { type: 'task', id: i.id, title: i.title, to: `/task/${i.id}`, row: i, day: i.repeat ? i.day : undefined }), kind: i.kind, title: i.title, ...(s && { date: s.toISODate(), weekday: s.toFormat('cccc') }), ...(s && !i.allDay && { time: s.toFormat('HH:mm') }), ...(e && { until: e.toFormat('HH:mm') }),
    ...(i.place && { place: i.place }), area: i.area, done: !!i.done, ...(i.repeat && { repeats: true }), ...(i.householdName && { sharedWith: i.householdName }), ...(mates && i.ownerId !== a.me.id && { belongsTo: 'someone else in that home' }) };
};
const jobLine = (a: Ask, j: Row, names?: Map<string, string>) => ({ ref: mark(a, { type: 'job', id: j.id, title: j.title, to: '/chores', row: j }), chore: j.title, ...(j.room && { room: j.room }), ...(j.stepName && { step: j.stepName }), date: local(a, j.dueAt).toISODate(), time: local(a, j.dueAt).toFormat('HH:mm'), done: !!j.doneAt, who: j.assigneeId === a.me.id ? 'this person' : names?.get(j.assigneeId) ?? (j.assigneeId ? 'someone else' : 'nobody yet') });
const cut = <T>(rows: T[], n: number) => (rows.length > n ? { items: rows.slice(0, n), more: rows.length - n } : { items: rows });
const members = (t: Tx, h: string) => t.all<{ personId: string; name: string }>('select person_id, name from app.co_members($1)', h);
const money = (n: number, c: string) => { const d = new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits ?? 2; return `${(n / 10 ** d).toFixed(d)} ${c}`; };
export const toMinor = (n: number, c: string) => Math.round(n * 10 ** (new Intl.NumberFormat('en', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits ?? 2));
const mean = (n: number[]) => (n.length ? Math.round((n.reduce((s, x) => s + x, 0) / n.length) * 10) / 10 : null);

function taskBody(a: Ask, i: { title: string; kind: string; date?: string; time?: string; until?: string; area?: string; place?: string; repeat?: unknown; remind?: number; home?: string }) {
  if (i.time && !i.date) throw new Sorry('A time needs a date.');
  let kind = i.kind; const start = i.date ? at(a, i.date, i.time) : null, allDay = !!start && !i.time;
  if (kind === 'event' && !i.time) kind = 'task';
  if (kind === 'reminder' && !start) throw new Sorry('A reminder needs a date and time. Ask the person when.');
  let end = i.until && i.date ? at(a, i.date, i.until) : kind === 'event' && start ? start.plus({ hours: 1 }) : null;
  if (end && start && end <= start) end = end.plus({ days: 1 });
  if (i.repeat && !start) throw new Sorry('Something that repeats needs a first date.');
  const remind = i.remind ?? (kind === 'reminder' ? 0 : undefined);
  return { kind, title: i.title, place: i.place ?? '', area: i.area ?? 'personal', startsAt: start?.toUTC().toISO() ?? null, endsAt: allDay ? null : end?.toUTC().toISO() ?? null, allDay, timeZone: a.zone, repeat: i.repeat ?? null, householdId: homeOf(a, i.home)?.id ?? null,
    reminders: remind !== undefined && start && !allDay ? [{ id: randomUUID(), minutesBefore: remind }] : [] };
}

export const TOOLS: Tool[] = [
  { name: 'read_plan', about: 'Tasks, events and reminders from one date to another (at most 31 days), plus the chores this person has to do. Also gives overdue tasks and tasks with no date. Use it for any question about what is on, what is left or when something is.',
    input: z.strictObject({ from: day, to: day }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const from = at(a, i.from), to = at(a, i.to).plus({ days: 1 });
      if (to <= from || to.diff(from, 'days').days > 32) throw new Sorry('Ask for 1 to 31 days, first date first.');
      const items = await planItems(t, from.toJSDate(), to.toJSDate()), open = "and not exists (select 1 from task_done d where d.task_id = t.id)";
      const late = await t.all(`select t.* from task t where t.owner_id = $1 and t.deleted_at is null and t.kind = 'task' and t.repeat is null and t.starts_at < $2 ${open} order by t.starts_at desc limit 15`, a.me.id, at(a, a.today).toJSDate());
      const loose = await t.all(`select t.* from task t where t.deleted_at is null and t.starts_at is null ${open} order by t.created_at limit 25`);
      const jobs = await t.all('select j.*, c.title, c.room from chore_job j join chore c on c.id = j.chore_id where (j.assignee_id = $1 or j.owner_id = $1) and j.due_at >= $2 and j.due_at < $3 and c.deleted_at is null order by j.due_at limit 60', a.me.id, from.toJSDate(), to.toJSDate());
      return { plan: cut(items.map((x) => taskLine(a, x, true)), 80), chores: jobs.map((j) => jobLine(a, j)), overdue: late.map((x) => taskLine(a, x)), withoutDate: loose.map((x) => taskLine(a, x, true)) };
    }) },
  { name: 'find_items', about: 'Looks for tasks, events and reminders by a word in the title or place, past or future. Use it when the person names something but not its date. One word is best. If nothing has that word, you get what is coming up instead: look there for the same thing in another language or in other words, such as \"गाड़ी\" for \"car\".',
    input: z.strictObject({ word: words(60) }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const rows = await t.all("select t.*, h.name as household_name, exists (select 1 from task_done d where d.task_id = t.id and t.repeat is null) as done from task t left join household h on h.id = t.household_id where t.deleted_at is null and strpos(lower(t.title || ' ' || t.place), lower($1)) > 0 order by abs(extract(epoch from coalesce(t.starts_at, now()) - now())) limit 15", i.word);
      if (!rows.length) {
        // The word may be in another language, or not the one in the title. The AI reads what there is and matches the meaning.
        const soon = await planItems(t, new Date(), new Date(Date.now() + 40 * 864e5)), one = [...new Map(soon.map((r) => [r.id, r])).values()], loose = await t.all("select t.* from task t where t.deleted_at is null and t.starts_at is null and not exists (select 1 from task_done d where d.task_id = t.id) order by t.created_at limit 25");
        return { items: [], noTitleHasThatWord: true, whatIsComingUp: one.slice(0, 60).map((r) => taskLine(a, r, true)), withoutDate: loose.map((r) => taskLine(a, r, true)), note: 'If one of these is what they mean, in any language, answer with it. Otherwise say you could not find it. Do not ask them to search with another word.' };
      }
      const next = rows.some((r) => r.repeat) ? await planItems(t, new Date(), new Date(Date.now() + 40 * 864e5)) : [];
      return { items: rows.map((r) => taskLine(a, r.repeat ? next.find((n) => n.id === r.id) ?? r : r, true)) };
    }) },
  { name: 'read_chores', about: 'All chores of a home or group for the next 7 days and any overdue: who does each, and how the work was shared over the last 28 days. Use it for who does what, and to share chores fairly.',
    input: z.strictObject({ home: z.string().max(80).describe('Name of the home or group') }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const h = homeOf(a, i.home)!, m = await members(t, h.id), names = new Map(m.map((x) => [x.personId, x.name]));
      const jobs = await t.all("select j.*, c.title, c.room from chore_job j join chore c on c.id = j.chore_id where j.household_id = $1 and c.deleted_at is null and ((j.done_at is null and j.due_at > now() - interval '14 days') or j.due_at > now()) and j.due_at < now() + interval '7 days' order by j.due_at limit 60", h.id);
      const load = await t.all("select done_by, count(*)::int as chores, sum(effort)::int as effort from chore_job where household_id = $1 and done_at > now() - interval '28 days' group by 1", h.id);
      return { chores: jobs.map((j) => jobLine(a, j, names)), people: m.map((x) => ({ name: x.name, ...(x.personId === a.me.id && { thisPerson: true }), doneIn28Days: load.find((l) => l.doneBy === x.personId)?.chores ?? 0, effortIn28Days: load.find((l) => l.doneBy === x.personId)?.effort ?? 0 })) };
    }) },
  { name: 'read_lists', about: 'Shopping lists with their items: private ones and those of each home or group.', input: z.strictObject({}),
    run: (a) => a.db.as(a.me.id, async (t) => {
      const lists = await t.all('select * from shopping_list where deleted_at is null order by created_at desc limit 20'), items = await t.all('select list_id, name, quantity, unit, ticked_at from list_item where list_id = any($1) and deleted_at is null order by name limit 300', lists.map((l) => l.id));
      return { lists: lists.map((l) => ({ ref: mark(a, { type: 'list', id: l.id, title: l.name, to: `/food/lists?id=${l.id}`, row: l }), name: l.name, sharedWith: a.homes.find((h) => h.id === l.householdId)?.name ?? null, toBuy: items.filter((x) => x.listId === l.id && !x.tickedAt).map((x) => `${x.name}, ${x.quantity} ${x.unit}`), ticked: items.filter((x) => x.listId === l.id && x.tickedAt).map((x) => x.name) })) };
    }) },
  { name: 'find_free_time', about: 'Free times in the next days that fit around plans, work and sleep. Can look for someone in a shared home: it gives only their free times, never their plans.',
    input: z.strictObject({ minutes: z.number().int().min(5).max(720), from: day.optional(), person: z.string().max(80).optional() }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      let who = a.me.id;
      if (i.person) { for (const h of a.homes) for (const m of await members(t, h.id)) if (same(m.name, i.person)) who = m.personId; if (who === a.me.id) throw new Sorry('Nobody in their homes has that name.'); }
      const from = i.from && i.from > a.today ? at(a, i.from).toJSDate() : new Date();
      return { free: (await freeFor(t, who, i.minutes, from, 7, 8)).map((s: any) => { const x = local(a, new Date(s.from)); return { date: x.toISODate(), weekday: x.toFormat('cccc'), time: x.toFormat('HH:mm') }; }) };
    }) },
  { name: 'read_food', about: 'What is in the pantry, what expires soon, meals already planned for the next 7 days, and what the people of the home cannot eat. Use it before suggesting meals or recipes.', input: z.strictObject({ home }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const h = homeOf(a, i.home), ours = '(case when $1::uuid is null then household_id is null and owner_id = app.uid() else household_id = $1 end) and deleted_at is null', people = h ? (await members(t, h.id)).map((m) => m.personId) : [a.me.id];
      const rules = await t.all('select * from app.food_rules($1)', people);
      return { pantry: (await t.all(`select name, quantity, unit, expires_on from pantry_item where ${ours} and quantity > 0 order by expires_on nulls last limit 80`, h?.id ?? null)).map((p) => ({ name: p.name, amount: `${p.quantity} ${p.unit}`, ...(p.expiresOn && { expires: p.expiresOn }) })),
        meals: await t.all(`select day::text, meal, title from meal where ${ours} and day between $2 and $2::date + 7 order by day`, h?.id ?? null, a.today), diets: [...new Set(rules.map((r) => r.diet).filter(Boolean))], neverUse: [...new Set(rules.flatMap((r) => r.avoidFoods))] };
    }) },
  { name: 'find_recipes', about: 'Recipes saved in Lifeora that everyone eating can have, best use of the pantry first.', input: z.strictObject({ home, meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).optional(), minutes: z.number().int().min(5).max(600).optional().describe('Longest cooking time'), word: z.string().max(60).optional() }),
    run: async (a, i) => {
      const h = homeOf(a, i.home), eaters = h ? (await a.db.as(a.me.id, (t) => members(t, h.id))).map((m) => m.personId).join(',') : undefined;
      const r = await new FoodController(a.db).recipes(a.me, { ...(h && { household: h.id }), ...(eaters && { eaters }), ...(i.meal && { meal: i.meal }), ...(i.minutes && { minutes: i.minutes }), ...(i.word && { q: i.word }) });
      return { recipes: r.recipes.slice(0, 15).map((x) => ({ ref: mark(a, { type: 'recipe', id: x.id, title: x.title, to: `/food/recipe?id=${x.id}`, row: x }), title: x.title, diet: x.diet, minutes: x.minutes, meals: x.meals, haveIngredients: `${x.have} of ${x.total}`, usesSoon: x.usesSoon })) };
    } },
  { name: 'read_health', about: 'A summary of the last 14 days of this person’s own health: sleep, steps, activity, screen time, water, mood, weight, work demands, goals and workout plans. Use it before any diet, workout, sleep or routine suggestion.', needs: 'health', input: z.strictObject({}),
    run: (a) => a.db.as(a.me.id, async (t) => {
      const since = at(a, a.today).minus({ days: 14 }).toISODate(), kinds = ['sleep', 'steps', 'activity', 'workoutDone', 'water', 'screenTime', 'dayCheck', 'mood', 'weight'], fixed = ['work', 'stepGoal', 'waterGoal', 'screenGoal', 'weightGoal', 'healthGoal', 'workoutPlan', 'routine'];
      const rows = (await t.all('select * from record where owner_id = $1 and child_id is null and deleted_at is null and ((kind = any($2) and day >= $3) or kind = any($4)) order by day, created_at', a.me.id, kinds, since, fixed)).map(unseal);
      const of = (k: string) => rows.filter((r) => r.kind === k).map((r) => r.data), last = (k: string) => of(k).at(-1), days = new Set(rows.filter((r) => r.kind === 'water').map((r) => r.day)).size, goal = last('weightGoal'), w = of('weight'), hide = goal?.hideNumbers;
      const sum = (k: string, f: string) => of(k).reduce((s, x) => s + x[f], 0), care = await needsCare(t, a.me.id);
      return { ...(care && { important: 'Do not suggest exercise, diet, fasting or weight goals. Say that a doctor or midwife should guide those, and offer to help write questions for the next visit.' }),
        sleepHoursAverage: mean(of('sleep').map((s) => (Date.parse(s.wokeAt) - Date.parse(s.asleepAt)) / 36e5)), stepsAverage: mean(of('steps').map((s) => s.count)), stepGoal: last('stepGoal')?.steps ?? null, screenHoursAverage: mean(of('screenTime').map((s) => s.minutes / 60)), activeMinutesIn14Days: sum('activity', 'minutes') + sum('workoutDone', 'minutes'), activities: [...new Set(of('activity').map((x) => x.type))],
        waterMlAverage: days ? Math.round(sum('water', 'ml') / days) : null, waterGoalMl: last('waterGoal')?.ml ?? null, moodAverageOf5: mean(of('mood').map((m) => m.mood)), work: last('work') ? { title: last('work').title, mentalOf5: last('work').mental, physicalOf5: last('work').physical, drives: last('work').drives } : null, lastDays: of('dayCheck').slice(-5).map((d) => ({ worked: d.worked, mentalOf5: d.mental, physicalOf5: d.physical })),
        weight: hide || care ? 'The person does not want weight numbers used.' : w.length ? { firstKg: w[0].kg, lastKg: w.at(-1).kg, aim: goal?.aim ?? 'none', heightCm: goal?.heightCm ?? null, goalKg: goal?.targetKg ?? null } : null, goals: of('healthGoal').map((g) => ({ title: g.title, now: g.now, target: g.target, unit: g.unit })), workoutPlans: of('workoutPlan').map((p) => ({ title: p.title, weekdays: p.days, at: p.at })), routines: of('routine').map((r) => r.title), notShared: 'Medicines, symptoms and notes are never sent to you.' };
    }) },
  { name: 'read_money', about: 'This month’s spending by category, budgets, the months before, bills due in the next 30 days and subscriptions, for the person or one home. Use it for any question or suggestion about money.', needs: 'money', input: z.strictObject({ home }),
    run: async (a, i) => {
      const h = homeOf(a, i.home), q = h ? { household: h.id } : {}, m = new MoneyController(a.db, null as any), s = await m.summary(a.me, { ...q, month: a.today.slice(0, 7), currency: a.currency }), bills = await m.bills(a.me, { ...q, from: a.today, to: at(a, a.today).plus({ days: 30 }).toISODate() }), c = a.currency;
      return { spentThisMonth: money(s.total, c), byCategory: s.byCategory.map((x) => ({ category: x.category, amount: money(x.amount, c) })), budgets: s.budgets.map((b) => ({ category: b.category || 'everything', budget: money(b.amount, c), spent: money(b.spent, c), left: money(b.amount - b.spent, c) })), months: s.months.map((x) => ({ month: x.month, total: money(x.total, c) })),
        bills: bills.flatMap((b: Row) => b.dates.map((d: Row) => ({ title: b.title, due: d.dueOn, paid: !!d.paid, amount: b.amount === null ? 'not set' : money(b.amount, b.currency) }))), subscriptions: bills.filter((b: Row) => b.kind === 'subscription').map((b: Row) => ({ title: b.title, rarelyUsed: b.rarelyUsed, aYear: b.yearly === null ? null : money(b.yearly, b.currency) })) };
    } },

  { name: 'suggest_task', about: 'Suggests a new task, event or reminder. Call it once for each new item when the person asks to add something or to be reminded. The person sees it with a Yes button.', part: 'act',
    input: z.strictObject({ kind: z.enum(['task', 'event', 'reminder']), title: words(200), date: day.optional(), time: clock.optional(), until: clock.optional(), area: area.optional(), place: z.string().max(200).optional(), repeat: repeat.optional(), remind: z.number().int().min(0).max(43200).optional().describe('Minutes before, if they want an alert'), home }),
    run: async (a, i) => { const body = taskBody(a, i); return suggest(a, { kind: `add_${body.kind}`, items: [{ title: i.title, date: i.date, time: i.time, note: i.home }], steps: [{ op: 'task', id: randomUUID(), body }] }); } },
  { name: 'suggest_change', about: 'Suggests a new title, date, time or place for one existing task, event or reminder. For something that repeats, it changes every time.', part: 'act',
    input: z.strictObject({ ref: words(12), title: words(200).optional(), date: day.optional(), time: clock.optional(), until: clock.optional(), place: z.string().max(200).optional() }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const r = pick(a, i.ref, 'task'), old = await t.one('select * from task where id = $1 and deleted_at is null', r.id);
      if (!old) throw new Sorry('It is no longer there.'); if (old.ownerId !== a.me.id) throw new Sorry('It belongs to someone else, so only they can change it.');
      const s = old.startsAt ? local(a, old.startsAt) : null, date = i.date ?? s?.toISODate() ?? (i.time ? a.today : undefined), time = i.time ?? (s && !old.allDay ? s.toFormat('HH:mm') : undefined), start = date ? at(a, date, time) : null;
      let end = i.until && date ? at(a, date, i.until) : old.endsAt && old.startsAt && start ? start.plus({ milliseconds: +old.endsAt - +old.startsAt }) : null; if (end && start && end <= start) end = end.plus({ days: 1 });
      const reminders = await t.all('select id, minutes_before, style, critical from reminder where task_id = $1 and person_id = $2', r.id, a.me.id), keep = Object.fromEntries(['kind', 'notes', 'area', 'priority', 'repeat', 'isProtected', 'outdoor', 'householdId'].map((k) => [k, old[k]]));
      return suggest(a, { kind: 'change_task', items: [{ title: i.title ?? old.title, date, time, note: i.place }], steps: [{ op: 'task', id: r.id, body: { ...keep, title: i.title ?? old.title, place: i.place ?? old.place, startsAt: start?.toUTC().toISO() ?? null, endsAt: end?.toUTC().toISO() ?? null, allDay: !!start && !time, timeZone: old.timeZone, reminders } }] });
    }) },
  { name: 'suggest_done', about: 'Suggests marking a task or this person’s chore as done.', part: 'act', input: z.strictObject({ refs: z.array(words(12)).min(1).max(15) }),
    run: async (a, i) => { const all: Ref[] = i.refs.map((x: string) => pick(a, x, 'task', 'job')); return suggest(a, { kind: 'mark_done', items: all.map((r) => ({ title: r.title })), steps: all.map((r) => (r.type === 'job' ? { op: 'jobDone', id: r.id, body: { done: true } } : { op: 'taskDone', id: r.id, body: { done: true, day: r.row.repeat ? r.day : null } })) }); } },
  { name: 'suggest_remove', about: 'Suggests removing one task, event or reminder. Only when the person clearly asks to delete or cancel it.', part: 'act', input: z.strictObject({ ref: words(12) }),
    run: async (a, i) => { const r = pick(a, i.ref, 'task'); if (r.row.ownerId !== a.me.id) throw new Sorry('It belongs to someone else, so only they can remove it.'); return suggest(a, { kind: 'remove_task', items: [{ title: r.title, note: r.row.repeat ? 'every' : undefined }], steps: [{ op: 'taskRemove', id: r.id }] }); } },
  { name: 'suggest_list_items', about: 'Suggests items for a shopping list. Leave out ref to use their newest list, or a new one if they have none.', part: 'act',
    input: z.strictObject({ ref: z.string().max(12).optional(), items: z.array(z.strictObject({ name: words(120), quantity: z.number().positive().max(100000).optional(), unit: z.enum(['piece', 'g', 'kg', 'ml', 'litre', 'dozen', 'bunch', 'pack']).optional() })).min(1).max(40) }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const l = i.ref ? pick(a, i.ref, 'list').row : await t.one('select * from shopping_list where deleted_at is null order by created_at desc limit 1'), id = l?.id ?? randomUUID(), name = l?.name ?? 'Shopping';
      return suggest(a, { kind: 'add_to_list', items: [{ title: name, note: i.items.map((x: any) => (x.quantity ? `${x.name}, ${x.quantity} ${x.unit ?? 'piece'}` : x.name)).join(' · ') }], steps: [...(l ? [] : [{ op: 'list' as const, id, body: { name, currency: a.currency } }]), ...i.items.map((x: any) => ({ op: 'listItem' as const, id: randomUUID(), body: { listId: id, name: x.name, quantity: x.quantity ?? 1, unit: x.unit ?? 'piece' } }))] });
    }) },
  { name: 'suggest_chore', about: 'Suggests a new chore for a home, or for this person alone. Several people take turns.', part: 'act',
    input: z.strictObject({ title: words(120), date: day, time: clock.optional(), home, people: z.array(z.string().max(80)).max(20).optional(), repeat: repeat.optional(), room: z.string().max(60).optional(), kind: z.enum(['cleaning', 'kitchen', 'bathroom', 'laundry', 'garbage', 'maintenance', 'other']).optional(), effort: z.number().int().min(1).max(5).optional() }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const h = homeOf(a, i.home), m = h ? await members(t, h.id) : [], who = (i.people ?? []).map((n: string) => { const x = m.find((p) => same(p.name, n)); if (!x) throw new Sorry(`${n} is not in that home. People: ${m.map((p) => p.name).join(', ') || 'only this person'}.`); return x.personId; });
      return suggest(a, { kind: 'add_chore', items: [{ title: i.title, date: i.date, time: i.time, note: [h?.name, ...(i.people ?? [])].filter(Boolean).join(' · ') || undefined }], steps: [{ op: 'chore', id: randomUUID(), body: { householdId: h?.id ?? null, title: i.title, room: i.room ?? '', kind: i.kind ?? 'other', effort: i.effort ?? 2, startsAt: at(a, i.date, i.time ?? '10:00').toUTC().toISO(), timeZone: a.zone, repeat: i.repeat ?? null, assignees: h ? who : [] } }] });
    }) },
  { name: 'suggest_chore_person', about: 'Suggests giving chores to people of the home. Read the chores first, and share the effort fairly.', part: 'ideas', input: z.strictObject({ home: z.string().max(80), changes: z.array(z.strictObject({ ref: words(12), person: words(80) })).min(1).max(20) }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      const m = await members(t, homeOf(a, i.home)!.id), all = i.changes.map((c: any) => { const p = m.find((x) => same(x.name, c.person)), r = pick(a, c.ref, 'job'); if (!p) throw new Sorry(`${c.person} is not in that home.`); return { p, r }; });
      return suggest(a, { kind: 'share_chores', items: all.map((x: any) => ({ title: x.r.title, date: local(a, x.r.row.dueAt).toISODate()!, note: x.p.name })), steps: all.map((x: any) => ({ op: 'jobAssign', id: x.r.id, body: { personId: x.p.personId } })) });
    }) },
  { name: 'suggest_recipe', about: 'Suggests saving a new recipe. Read the food rules first. Never use a food someone avoids.', part: 'ideas',
    input: z.strictObject({ title: words(120), home, diet: z.enum(['vegetarian', 'egg', 'non_vegetarian', 'vegan']), meals: z.array(z.enum(['breakfast', 'lunch', 'dinner', 'snack'])).max(4), minutes: z.number().int().min(1).max(1440), servings: z.number().int().min(1).max(50), ingredients: z.array(z.strictObject({ name: words(80), quantity: z.number().positive().max(100000), unit: words(20) })).min(1).max(40), steps: z.array(words(1000)).min(1).max(30) }),
    run: async (a, i) => { const { home: h, ...r } = i; await safeFood(a, h, [r.title, ...r.ingredients.map((x: any) => x.name)]); return suggest(a, { kind: 'save_recipe', items: [{ title: r.title, note: r.ingredients.map((x: any) => x.name).join(', ') }], steps: [{ op: 'recipe', id: randomUUID(), body: r }] }); } },
  { name: 'suggest_meals', about: 'Suggests meals for one or more days, as one plan. Read the food rules first. Use a recipe ref when there is one.', part: 'ideas',
    input: z.strictObject({ home, meals: z.array(z.strictObject({ date: day, meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']), title: words(120), recipe: z.string().max(12).optional() })).min(1).max(28) }),
    run: async (a, i) => {
      const h = homeOf(a, i.home), rules = await safeFood(a, i.home, i.meals.map((m: any) => m.title));
      return suggest(a, { kind: 'plan_meals', items: i.meals.map((m: any) => ({ title: m.title, date: m.date, note: m.meal })), steps: i.meals.map((m: any) => ({ op: 'meal', id: randomUUID(), body: { householdId: h?.id ?? null, day: m.date, meal: m.meal, title: m.title, recipeId: m.recipe ? pick(a, m.recipe, 'recipe').id : null, servings: rules.people.length, eaters: rules.people } })) });
    } },
  { name: 'suggest_workout', about: 'Suggests a weekly workout plan. Read the health summary first. Keep it gentle for a beginner, include warm-up and rest days, and never aim at fast weight loss.', part: 'ideas', needs: 'health',
    input: z.strictObject({ title: words(120), weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(6).describe('1 is Monday'), time: clock, steps: z.array(z.strictObject({ text: words(200), minutes: z.number().int().min(1).max(90) })).min(1).max(15) }),
    run: (a, i) => a.db.as(a.me.id, async (t) => {
      if (await needsCare(t, a.me.id)) throw new Sorry('Lifeora does not make exercise plans for this person. Say that a doctor or midwife should guide exercise for them now.');
      const total = i.steps.reduce((s: number, x: any) => s + x.minutes, 0); if (total > 90) throw new Sorry('Keep one session to 90 minutes or less.');
      return suggest(a, { kind: 'add_workout', items: [{ title: i.title, time: i.time, note: i.steps.map((s: any) => `${s.text}, ${s.minutes} min`).join(' · ') }], steps: [{ op: 'workout', id: randomUUID(), body: { day: a.today, data: { title: i.title, days: [...new Set(i.weekdays as number[])].sort(), at: i.time, steps: i.steps } } }] });
    }) },
  { name: 'suggest_memory', about: 'Suggests remembering one lasting fact or preference, such as "Likes short answers" or "Gym is on Tuesdays". Only when the person asks you to remember it. Never health, passwords or facts about other people’s private lives.', part: 'memory', needs: 'memory', input: z.strictObject({ text: words(200) }),
    run: async (a, i) => { if (secretIn(i.text)) throw new Sorry('Passwords, codes and card numbers must not be remembered. Say so.'); return suggest(a, { kind: 'remember', items: [{ title: i.text }], steps: [{ op: 'memory', id: randomUUID(), body: { text: i.text } }] }); } },
];
async function safeFood(a: Ask, home: string | undefined, foods: string[]) {
  return a.db.as(a.me.id, async (t) => {
    const h = homeOf(a, home), people = h ? (await members(t, h.id)).map((m) => m.personId) : [a.me.id], avoid = (await t.all('select * from app.food_rules($1)', people)).flatMap((r) => r.avoidFoods as string[]);
    for (const f of foods) { const bad = unsafeFor(f, avoid); if (bad) throw new Sorry(`${f} contains ${bad}, which someone eating must avoid. Choose something else.`); }
    return { people };
  });
}
/** The tools this person's assistant has, after what is switched on and what they allowed. */
export const toolsFor = (a: Ask) => TOOLS.filter((t) => (!t.part || a.parts.has(t.part)) && (!t.needs || a.allow[t.needs]));
export async function runTool(a: Ask, tools: Tool[], name: string, input: unknown): Promise<{ data: unknown; failed?: boolean }> {
  const tool = tools.find((t) => t.name === name); if (!tool) return { data: 'There is no such tool.', failed: true };
  const ok = tool.input.safeParse(input); if (!ok.success) return { data: `Not valid: ${ok.error.issues.slice(0, 4).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`, failed: true };
  try { const data = await tool.run(a, ok.data); if (!name.startsWith('suggest_')) a.seen.push(JSON.stringify(data)); return { data }; }
  catch (e) { if (e instanceof Sorry) return { data: e.message, failed: true }; if (e instanceof Fail) return { data: `Lifeora refused: ${e.code}`, failed: true }; throw e; }
}
/** Links under an answer: only items that were really read, and Lifeora's own screens. */
export function linksIn(a: Ask, text: string): Link[] {
  const out = new Map<string, Link>();
  for (const m of text.matchAll(/\[\[([^\]]*)\]\]/g)) for (const k of m[1]!.split(/[,\s]+/)) { const r = a.refs.get(k), s = k.startsWith('open:') ? k.slice(5) as keyof typeof SCREENS : null; if (r) out.set(r.to, { title: r.title, to: r.to }); else if (s && SCREENS[s]) out.set(SCREENS[s], { title: `open:${s}`, to: SCREENS[s] }); }
  return [...out.values()].slice(0, 6);
}
/** Saves one approved step through the same code, checks and permissions as a tap in the app. */
export async function doStep(db: Db, me: Me, s: Step) {
  const plan = new PlanController(db), chores = new ChoresController(db), food = new FoodController(db);
  switch (s.op) {
    case 'task': return plan.save(me, s.id, s.body);
    case 'taskDone': return plan.done(me, s.id, s.body);
    case 'taskRemove': return plan.remove(me, s.id);
    case 'chore': return chores.save(me, s.id, s.body);
    case 'jobDone': return chores.done(me, s.id, s.body);
    case 'jobAssign': return chores.assign(me, s.id, s.body);
    case 'list': return food.saveList(me, s.id, s.body);
    case 'listItem': return food.saveItem(me, s.id, s.body);
    case 'recipe': return food.saveRecipe(me, s.id, s.body);
    case 'meal': return food.saveMeal(me, s.id, s.body);
    case 'purchase': return food.purchase(me, s.id, s.body);
    case 'workout': return new RecordsController(db).save(me, 'workoutPlan', s.id, s.body);
    case 'memory': return db.as(me.id, async (t) => { if ((await t.one('select count(*) as n from memory'))!.n >= 100) throw new Fail('memory_full'); await t.insert('memory', { id: s.id, personId: me.id, sealed: seal((s.body as any).text, me.id) }, 'on conflict (id) do nothing'); });
  }
}
