import { z } from 'zod';
import { Repeat } from './schemas.js';
const s = (n: number) => z.string().trim().max(n), clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), day = z.iso.date(), id = z.uuid();
const list = (n: number, m = 200) => z.array(s(m)).max(n), note = s(2000).optional(), num = (a: number, b: number) => z.number().min(a).max(b);
const step = z.strictObject({ text: s(200).min(1), done: z.boolean().default(false), minutes: num(0, 600).optional() });
const o = z.strictObject;
type Group = 'health' | 'pregnancy' | 'children' | 'people' | 'growth';
const kind = <S extends z.ZodType>(group: Group, schema: S, extra: { child?: boolean } = {}) => ({ group, schema, ...extra });

/** Every kind of private record: what it holds, which section it belongs to, and whether it is about a child. */
export const RECORDS = {
  /** One main sleep a day, on the day the person woke. `wakings` are times the phone was used in between. */
  sleep: kind('health', o({ asleepAt: z.iso.datetime({ offset: true }), wokeAt: z.iso.datetime({ offset: true }), quality: num(1, 5).optional(), source: z.enum(['mine', 'phone', 'health']).default('mine'),
    wakings: z.array(o({ at: z.iso.datetime({ offset: true }), minutes: num(0, 720), awake: z.boolean().nullable().default(null) })).max(40).default([]), note }).refine((x) => { const h = (Date.parse(x.wokeAt) - Date.parse(x.asleepAt)) / 36e5; return h > 0 && h <= 24; })),
  /** Only a phone counts steps. Records from before this rule can still say "mine", and they are kept. */
  steps: kind('health', o({ count: num(0, 200000), source: z.literal('phone') })),
  stepGoal: kind('health', o({ steps: num(500, 100000) })),
  work: kind('health', o({ title: s(80).min(1), mental: num(1, 5), physical: num(1, 5), drives: z.boolean().default(false), age: z.number().int().min(18).max(110).optional() })),
  dayCheck: kind('health', o({ worked: z.boolean(), mental: num(1, 5), physical: num(1, 5), note })),
  screenTime: kind('health', o({ minutes: num(0, 1440), apps: z.array(o({ name: s(80), minutes: num(0, 1440) })).max(20).default([]), source: z.enum(['mine', 'phone']) })),
  screenGoal: kind('health', o({ minutes: num(15, 1440), notCounted: z.array(s(200)).max(100).default([]), on: z.boolean().default(true) })),
  activity: kind('health', o({ type: s(60).min(1), minutes: num(1, 1440), intensity: z.enum(['light', 'moderate', 'hard']), note })),
  water: kind('health', o({ ml: num(1, 5000) })),
  weight: kind('health', o({ kg: num(1, 400), note })),
  mood: kind('health', o({ mood: num(1, 5), energy: num(1, 5).optional(), note })),
  symptom: kind('health', o({ text: s(500).min(1), level: num(1, 5).optional() })),
  medicine: kind('health', o({ name: s(120).min(1), dose: s(200).default(''), times: z.array(clock).min(1).max(12), days: z.array(z.number().int().min(1).max(7)).max(7).optional(), until: day.optional(), critical: z.boolean().default(true) })),
  dose: kind('health', o({ medicineId: id, time: clock, state: z.enum(['taken', 'skipped']) })),
  waterGoal: kind('health', o({ ml: num(250, 6000), remindEvery: num(1, 12).nullable().default(null) })),
  weightGoal: kind('health', o({ aim: z.enum(['lose', 'stay', 'gain', 'record']), heightCm: num(80, 250), targetKg: num(20, 300).optional(), hideNumbers: z.boolean().default(false) })),
  healthGoal: kind('health', o({ title: s(120).min(1), target: num(0, 1e6), unit: s(30).default(''), now: num(0, 1e6).default(0), by: day.optional() })),
  routine: kind('health', o({ title: s(120).min(1), steps: z.array(step).min(1).max(30) })),
  workoutPlan: kind('health', o({ title: s(120).min(1), days: z.array(z.number().int().min(1).max(7)).min(1), at: clock, steps: z.array(step).min(1).max(40), alarm: z.boolean().default(true) })),
  workoutDone: kind('health', o({ planId: id.optional(), title: s(120), minutes: num(1, 1440) })),

  pregnancy: kind('pregnancy', o({ dueOn: day, from: z.enum(['doctor', 'last_period', 'mine']), endedOn: day.optional(), stage: z.enum(['pregnant', 'after_birth', 'ended']).default('pregnant') })),
  pregnancyNote: kind('pregnancy', o({ text: s(2000).min(1), weightKg: num(20, 300).optional(), mood: num(1, 5).optional() })),
  checkup: kind('pregnancy', o({ title: s(120).min(1), place: s(200).optional(), questions: list(30), notes: note })),
  checklist: kind('pregnancy', o({ title: s(120).min(1), steps: z.array(step).max(100) })),
  checkin: kind('pregnancy', o({ mood: num(1, 5), text: note })),
  providerReminder: kind('pregnancy', o({ text: s(500).min(1), times: z.array(clock).min(1).max(12) })),

  feed: kind('children', o({ type: z.enum(['left', 'right', 'both', 'bottle', 'solid']), minutes: num(0, 240).optional(), ml: num(0, 1000).optional(), note }), { child: true }),
  diaper: kind('children', o({ type: z.enum(['wet', 'dirty', 'both']) }), { child: true }),
  babySleep: kind('children', o({ minutes: num(1, 1440) }), { child: true }),
  growth: kind('children', o({ kg: num(0.3, 200).optional(), cm: num(20, 220).optional() }), { child: true }),
  vaccination: kind('children', o({ name: s(120).min(1), given: z.boolean().default(false), place: s(200).optional() }), { child: true }),
  childHealth: kind('children', o({ text: s(1000).min(1), temperatureC: num(30, 45).optional() }), { child: true }),
  school: kind('children', o({ name: s(120).min(1), grade: s(60).optional(), contact: s(200).optional(), startsAt: clock.optional(), endsAt: clock.optional() }), { child: true }),
  childActivity: kind('children', o({ title: s(120).min(1), time: clock, pickup: clock.optional(), repeat: Repeat.optional(), who: s(80).optional() }), { child: true }),

  contact: kind('people', o({ name: s(120).min(1), relation: s(60).optional(), phone: s(40).optional(), email: s(200).optional(), likes: note, sizes: s(300).optional(), note })),
  occasion: kind('people', o({ contactId: id.optional(), title: s(120).min(1), type: z.enum(['birthday', 'anniversary', 'other']), month: num(1, 12), dayOfMonth: num(1, 31), year: num(1900, 2100).optional(), leadDays: num(0, 60).default(7) })),
  gift: kind('people', o({ contactId: id, title: s(200).min(1), budget: num(0, 1e12).optional(), currency: s(3).optional(), given: z.boolean().default(false) })),
  followUp: kind('people', o({ contactId: id.optional(), title: s(200).min(1), time: clock.default('19:00'), repeat: Repeat.optional(), done: z.boolean().default(false) })),
  invitation: kind('people', o({ title: s(200).min(1), place: s(200).optional(), time: clock.optional(), reply: z.enum(['open', 'yes', 'no', 'maybe']).default('open'), steps: z.array(step).max(40).default([]) })),

  goal: kind('growth', o({ title: s(200).min(1), area: z.enum(['career', 'personal', 'hobby', 'business']), by: day.optional(), steps: z.array(step).max(60).default([]) })),
  course: kind('growth', o({ title: s(200).min(1), goalId: id.optional(), url: z.url({ protocol: /^https$/ }).optional(), done: num(0, 1000).default(0), total: num(1, 1000).default(1) })),
  skill: kind('growth', o({ name: s(80).min(1), have: z.boolean() })),
  certificate: kind('growth', o({ name: s(200).min(1), from: s(120).optional(), state: z.enum(['have', 'planned']), expiresOn: day.optional() })),
  achievement: kind('growth', o({ title: s(200).min(1), note })),
  hobby: kind('growth', o({ name: s(80).min(1), minutesPerWeek: num(0, 10080).default(0) })),
  hobbyTime: kind('growth', o({ hobbyId: id, minutes: num(1, 1440) })),
} as const;
/** Kinds that hold one value for each day. Saving again on the same day replaces it. */
export const DAILY = ['sleep', 'steps', 'dayCheck', 'screenTime'] as const;
export type RecordKind = keyof typeof RECORDS;
export type RecordData<K extends RecordKind> = z.infer<(typeof RECORDS)[K]['schema']>;
export const RECORD_KINDS = Object.keys(RECORDS) as RecordKind[];
export const Child = o({ name: s(80).min(1), bornOn: day, allergies: list(50, 80).default([]), bloodGroup: s(20).optional(), doctor: s(200).optional(), emergency: s(200).optional(), note });
/** Pregnancy and children's details need their own agreement before anything is saved. */
export const GROUP_CONSENT: Partial<Record<Group, 'health' | 'pregnancy' | 'children'>> = { health: 'health', pregnancy: 'pregnancy', children: 'children' };
