import { z } from 'zod';
import { ALERT_TYPES } from './alerts.js';

const id = z.uuid();
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const zone = z.string().max(60).refine((v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }, 'unknown_time_zone');
const when = z.iso.datetime({ offset: true });
const text = (max: number) => z.string().trim().max(max);
const weekdays = z.array(z.number().int().min(1).max(7)).max(7);

export const Repeat = z.strictObject({
  freq: z.enum(['day', 'week', 'month', 'year']), every: z.number().int().min(1).max(99).optional(),
  days: weekdays.optional(), until: z.iso.date().optional(),
});
export type Repeat = z.infer<typeof Repeat>;

export const MODULES = ['plan', 'chores', 'food', 'money', 'split', 'health', 'pregnancy', 'children', 'people', 'journal'] as const;
export const CONSENTS = ['health', 'pregnancy', 'money', 'memory', 'email', 'children', 'assistant'] as const;
export const SHAREABLE = ['food', 'photo'] as const;

export const Shift = z.strictObject({ name: text(40).min(1), start: clock, end: clock });
export const Work = z.strictObject({
  kinds: z.array(z.enum(['job', 'business', 'homemaker', 'student', 'retired', 'not_working'])).optional(),
  hours: z.enum(['permanent', 'rotating', 'flexible']).optional(), start: clock.optional(), end: clock.optional(), days: weekdays.optional(),
  place: z.enum(['outside', 'home', 'both']).optional(), shifts: z.array(Shift).max(10).optional(),
  changes: z.enum(['weekly', 'fortnightly', 'none']).optional(), thisWeek: text(40).optional(), nextWeek: text(40).optional(),
  home: z.strictObject({ tasks: z.array(text(40)).max(20).optional(), busiest: text(20).optional(), help: text(20).optional(), ownTime: text(60).optional() }).optional(),
  business: z.strictObject({ kind: text(80).optional(), place: text(20).optional(), remind: z.array(text(40)).max(20).optional() }).optional(),
});
export const Family = z.strictObject({
  livesWith: z.array(z.enum(['alone', 'partner', 'children', 'parents', 'housemates'])).optional(),
  children: z.enum(['yes', 'no', 'private']).optional(), caresFor: z.array(z.enum(['elder', 'unwell', 'pet', 'no'])).optional(),
});
export const AlertSettingsPatch = z.strictObject({
  off: z.array(z.enum(ALERT_TYPES)), email: z.array(z.enum(ALERT_TYPES)), quietFrom: clock.nullable(), quietTo: clock.nullable(), criticalInQuiet: z.boolean(),
  suggestionsPerDay: z.number().int().min(0).max(10), celebrate: z.boolean(), dailyAt: clock.nullable(), weeklyDay: z.number().int().min(1).max(7).nullable(),
}).partial();

export const ProfilePatch = z.strictObject({
  ownPhone: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable(), name: text(80).min(1), language: z.enum(['en', 'hi']), chatLanguage: z.enum(['en', 'hi', 'hinglish']),
  country: z.string().regex(/^[A-Z]{2}$/), currency: z.string().regex(/^[A-Z]{3}$/), timeZone: zone, style: z.enum(['friendly', 'formal', 'brief']),
  wakeAt: clock, sleepAt: clock, diet: z.enum(['vegetarian', 'egg', 'non_vegetarian', 'vegan']).nullable(),
  avoidFoods: z.array(text(60).min(1)).max(50), interests: z.array(text(60).min(1)).max(50), work: Work, family: Family,
  place: z.strictObject({ name: text(120).min(1), lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
  modules: z.array(z.enum(MODULES)), sharing: z.partialRecord(z.enum(SHAREABLE), z.enum(['me', 'household'])), alerts: AlertSettingsPatch, setupDone: z.literal(true),
}).partial();
export type ProfilePatch = z.infer<typeof ProfilePatch>;

export const ReminderInput = z.strictObject({
  id, minutesBefore: z.number().int().min(0).max(43200), style: z.enum(['notification', 'alarm']).default('notification'), critical: z.boolean().default(false),
});
const taskFields = {
  kind: z.enum(['task', 'event', 'reminder']), title: text(200).min(1), notes: text(4000).default(''), place: text(200).default(''),
  area: z.enum(['work', 'home', 'personal']).default('personal'), priority: z.enum(['low', 'medium', 'high']).default('medium'),
  startsAt: when.nullable().default(null), endsAt: when.nullable().default(null), allDay: z.boolean().default(false), timeZone: zone,
  repeat: Repeat.nullable().default(null), isProtected: z.boolean().default(false), outdoor: z.boolean().default(false),
  householdId: id.nullable().default(null), reminders: z.array(ReminderInput).max(10).default([]),
};
export const TaskInput = z.strictObject({ id, ...taskFields }).superRefine((t, c) => {
  const bad = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message });
  if (t.kind === 'event' && !(t.startsAt && t.endsAt)) bad('endsAt', 'event_needs_times');
  if (t.kind === 'reminder' && !t.startsAt) bad('startsAt', 'reminder_needs_time');
  if (t.startsAt && t.endsAt && new Date(t.endsAt) <= new Date(t.startsAt)) bad('endsAt', 'ends_before_start');
  if ((t.repeat || t.reminders.length) && !t.startsAt) bad('startsAt', 'needs_date');
});
export type TaskInput = z.infer<typeof TaskInput>;
export const DoneInput = z.strictObject({ done: z.boolean(), day: z.iso.date().nullable().default(null) });
export const CheckInput = z.strictObject({
  ignoreId: id.optional(), startsAt: when, endsAt: when, timeZone: zone, repeat: Repeat.nullable().default(null), minutes: z.number().int().min(5).max(1440).optional(),
});

export const ChoreInput = z.strictObject({
  id, householdId: id.nullable(), title: text(120).min(1), room: text(60).default(''),
  kind: z.enum(['cleaning', 'kitchen', 'bathroom', 'laundry', 'garbage', 'maintenance', 'other']).default('other'), effort: z.number().int().min(1).max(5).default(2),
  startsAt: when, timeZone: zone, repeat: Repeat.nullable().default(null), assignees: z.array(id).max(20).default([]),
  steps: z.array(z.strictObject({ name: text(60).min(1), afterMinutes: z.number().int().min(0).max(10080), assignee: id.optional() })).max(10).default([]),
});
export type ChoreInput = z.infer<typeof ChoreInput>;
export const ExchangeInput = z.strictObject({ id, toId: id, inReturnJobId: id.nullable().default(null) });

export const HouseholdInput = z.strictObject({ id, name: text(80).min(1), area: text(120).default(''), rooms: z.array(text(60).min(1)).max(40).default([]), kind: z.enum(['home', 'group']).default('home') });
/** What a group splits, and how. `shares` are percentages; null means equal parts. */
export const SplitChoice = z.strictObject({ on: z.boolean(), asked: z.literal(true).default(true), for: z.array(text(40).min(1)).max(30), shares: z.record(id, z.number().min(0).max(100)).nullable() })
  .refine((s) => !s.shares || Math.abs(Object.values(s.shares).reduce((a, b) => a + b, 0) - 100) < 0.01, { path: ['shares'], message: 'shares_must_be_100' });
export type SplitChoice = z.infer<typeof SplitChoice>;
export const HouseholdPatch = z.strictObject({
  name: text(80).min(1), area: text(120), rooms: z.array(text(60).min(1)).max(40), membersCanAssign: z.boolean(), membersCanSpend: z.boolean(), split: SplitChoice,
}).partial();
export const InviteInput = z.strictObject({ id, sentTo: text(200).nullable().default(null) });
export const RoleInput = z.strictObject({ role: z.enum(['owner', 'admin', 'member']) });
export const NoteInput = z.strictObject({ id, body: text(500).min(1) });

const contact = z.union([z.string().trim().pipe(z.email()).transform((v) => v.toLowerCase()), z.string().transform((v) => v.replace(/[\s().-]/g, '')).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/))]);
export const CodeRequest = z.strictObject({ to: contact });
export const CodeVerify = z.strictObject({ to: contact, code: z.string().regex(/^\d{6}$/), adult: z.boolean().default(false), device: text(80).default('Unknown device') });
const password = z.string().min(1).max(200);
export const PasswordSignIn = z.strictObject({ to: contact, password, device: text(80).default('Unknown device') });
/** A new password needs proof: the old one, or a code sent to the person. */
export const PasswordInput = z.strictObject({ password, old: password.optional(), code: z.string().regex(/^\d{6}$/).optional() });
export const ContactInput = z.strictObject({ to: contact, code: z.string().regex(/^\d{6}$/) });
export const ConsentInput = z.strictObject({ category: z.enum(CONSENTS), granted: z.boolean(), wordingVersion: text(40).min(1) });
export const PushInput = z.strictObject({ token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/).nullable() });
export const SnoozeInput = z.strictObject({ minutes: z.number().int().min(5).max(10080) });
export const RangeQuery = z.object({ from: when, to: when }).refine((r) => {
  const ms = new Date(r.to).getTime() - new Date(r.from).getTime(); return ms > 0 && ms <= 62 * 86_400_000;
}, 'range_too_long');

const amount = z.number().int().min(0).max(1e14), money = z.string().regex(/^[A-Z]{3}$/), date = z.iso.date(), shared = { id, householdId: id.nullable().default(null) };
const quantity = z.number().min(0).max(1e8), unit = text(20).min(1).default('piece'), category = text(40).min(1);
export const IngredientInput = z.strictObject({ name: text(80).min(1), quantity: z.number().positive().max(1e6), unit, optional: z.boolean().optional() });
export const RecipeInput = z.strictObject({ ...shared, title: text(120).min(1), diet: z.enum(['vegetarian', 'egg', 'non_vegetarian', 'vegan']), meals: z.array(z.enum(['breakfast', 'lunch', 'dinner', 'snack'])).max(4).default([]), minutes: z.number().int().min(1).max(2880), servings: z.number().positive().max(200), ingredients: z.array(IngredientInput).min(1).max(80), steps: z.array(text(1000).min(1)).max(60).default([]) });
export const MealInput = z.strictObject({ ...shared, day: date, meal: z.enum(['breakfast', 'lunch', 'dinner', 'snack']), recipeId: id.nullable().default(null), title: text(120).min(1), servings: z.number().positive().max(200).default(1), eaters: z.array(id).max(30).default([]) });
export const PantryInput = z.strictObject({ ...shared, name: text(120).min(1), quantity: quantity.default(1), unit, category: category.default('other'), expiresOn: date.nullable().default(null), remindDays: z.number().int().min(0).max(60).default(3) });
export const ListInput = z.strictObject({ ...shared, name: text(80).min(1), budget: amount.nullable().default(null), currency: money });
export const ListItemInput = z.strictObject({ id, listId: id, name: text(120).min(1), quantity: quantity.default(1), unit, category: category.default('other'), price: amount.nullable().default(null), shop: text(80).default(''), brand: text(80).default(''), ticked: z.boolean().default(false) });
export const PurchaseInput = z.strictObject({ ...shared, name: text(120).min(1), quantity: z.number().positive().max(1e8), unit, price: amount, currency: money, shop: text(80).default(''), brand: text(80).default(''), category: category.default('groceries'), boughtOn: date, expiresOn: date.nullable().default(null), listItemId: id.nullable().default(null), toPantry: z.boolean().default(false) });
export const ExpenseInput = z.strictObject({ ...shared, amount, currency: money, category, spentOn: date, note: text(500).default(''), paidBy: id.optional(), shares: z.array(z.strictObject({ personId: id, amount })).max(30).optional() })
  .refine((e) => !e.shares?.length || (e.householdId && e.shares.reduce((s, x) => s + x.amount, 0) === e.amount), { path: ['shares'], message: 'shares_must_add_up' });
export const BudgetInput = z.strictObject({ ...shared, category: text(40).default(''), amount: amount.min(1), currency: money });
export const BillInput = z.strictObject({ ...shared, kind: z.enum(['bill', 'subscription']).default('bill'), title: text(120).min(1), amount: amount.nullable().default(null), currency: money, category: category.default('bills'), dueOn: date, repeat: Repeat.nullable().default(null), remindDays: z.number().int().min(0).max(60).default(3), rarelyUsed: z.boolean().default(false) });
export const BillPaidInput = z.strictObject({ dueOn: date, paid: z.boolean(), amount: amount.nullable().default(null), on: date.optional() });
export const SettlementInput = z.strictObject({ id, toId: id, amount: amount.min(1), currency: money });
export const EXPENSE_CATEGORIES = ['groceries', 'food', 'bills', 'rent', 'travel', 'health', 'children', 'home', 'clothes', 'fun', 'other'] as const;

export const ChatInput = z.strictObject({ id, body: text(2000).default(''), card: z.strictObject({ type: z.enum(['list', 'chore', 'expense', 'bill', 'recipe']), id, title: text(200).min(1) }).nullable().default(null) }).refine((m) => m.body || m.card);
