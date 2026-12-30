import { z } from 'zod';
/** How much AI each person may use until the owner changes it. Answers from the library are free and do not count. */
export const START_LIMITS = { chat: 5, meals: 1, workout: 1, certificates: 2, ideas: 2 };
export type Limits = typeof START_LIMITS; export type LimitKind = keyof Limits;
/** Days after which one use is given back. Chat starts again every day. */
export const LIMIT_DAYS: Record<LimitKind, number> = { chat: 1, meals: 7, workout: 7, certificates: 30, ideas: 30 };
const most = z.number().int().min(0).max(100);
export const LimitsInput = z.strictObject({ chat: most, meals: most, workout: most, certificates: most, ideas: most });
export const PersonLimitsInput = LimitsInput.partial();
/** What the owner sets for the whole of Lifeora. "contact" is shown to people who reach a limit. */
export const OwnerInput = z.strictObject({ limits: LimitsInput, monthly: z.number().min(0).max(500), contact: z.string().trim().max(120) });
/** One person's own number wins, then the number for everyone, then the starting number. */
export const limitsFrom = (everyone: Partial<Limits>, mine: Partial<Limits>): Limits => ({ ...START_LIMITS, ...everyone, ...mine });
/** Only food words, so nothing personal reaches the AI or the shared library. */
export const HaveInput = z.strictObject({ have: z.array(z.string().trim().regex(/^[\p{L}\p{M}][\p{L}\p{M} '-]{1,29}$/u)).min(1).max(15), household: z.uuid().nullable().default(null), meal: z.enum(['breakfast', 'lunch', 'snack', 'dinner']).optional(), ai: z.boolean().default(false) });
export const ChooseInput = z.strictObject({ ids: z.array(z.uuid()).min(1).max(20), share: z.boolean() });
export const IDEA_KINDS = ['skill', 'course', 'certificate', 'hobby'] as const;
export const IdeasInput = z.strictObject({ kind: z.enum(IDEA_KINDS), minutes: z.number().int().min(15).max(1200), free: z.boolean() });
const NO: Record<string, RegExp> = {
  knees: /squat|lunge|jump|jog|run|sprint|skip|burpee|step[- ]?up|kneel|knee/i, back: /deadlift|sit[- ]?up|crunch|twist|row|swing|bend|squat|burpee|superman|jump/i, shoulders: /push[- ]?up|press|plank|overhead|pull|row|burpee|handstand|arm (circle|raise)/i,
  new: /sprint|burpee|jump|hiit|handstand|heavy|barbell|deadlift|max|pistol|plyo|headstand/i, some: /handstand|heavy|max|pistol|headstand|one[- ]rep/i, fit: /headstand|one[- ]rep|max(imum)? weight/i,
};
/** True if this exercise is fine for the level and the sore places. It is strict on purpose. */
export const moveFits = (text: string, level: string, sore: string[]) => ![level, ...sore].some((k) => NO[k]?.test(text));
/** Web addresses, emails and long numbers never belong in a shared recipe or workout. */
export const oddText = (s: string) => /https?:|www\.|@|\.(com|net|org|in|au)\b|(\d[ -]?){7,}/i.test(s);
