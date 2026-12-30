import { z } from 'zod';
/** What the AI assistant may do. Each part can be switched off by itself. */
export const ASSISTANT_PARTS = ['act', 'memory', 'ideas', 'read', 'voice', 'plans'] as const;
export type AssistantPart = (typeof ASSISTANT_PARTS)[number];
export const ASSISTANT_CHARS = 400, SPEAK_SECONDS = 30;
export const AskInput = z.strictObject({ id: z.uuid(), text: z.string().trim().min(1).max(ASSISTANT_CHARS) });
export const EmailText = z.strictObject({ text: z.string().trim().min(20).max(12_000) });
export const MemoryInput = z.strictObject({ text: z.string().trim().min(2).max(200) });
export const AssistantSettings = z.strictObject({
  name: z.string().trim().regex(/^[\p{L}\p{M}][\p{L}\p{M} ]{1,19}$/u), listen: z.boolean(), autoSend: z.boolean(), pause: z.number().int().min(1).max(6), speak: z.boolean(), hey: z.boolean(),
}).partial();
export type AssistantSettings = z.infer<typeof AssistantSettings>;
export const ASSISTANT_START: Required<AssistantSettings> = { name: 'Lifeora', listen: false, autoSend: true, pause: 2, speak: false, hey: false };
/** Agreement is to one service on one kind of plan. Changing either asks everyone again. */
export const wordingFor = (service: string, plan: string) => `assistant-${service}-${plan}-1`;
/** Google allows only its paid service for people in these places: the EEA, Switzerland and the UK. */
export const PAID_ONLY = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'CH', 'GB'];
/** Screens the assistant can offer when a job is not its own. */
export const SCREENS = { today: '/', week: '/week', chores: '/chores', lists: '/food/lists', recipes: '/food/recipes', money: '/money', bills: '/money/bills', split: '/money/split', health: '/health', pregnancy: '/pregnancy', children: '/children', journal: '/journal', people: '/people', growth: '/growth', score: '/score', weather: '/weather', alerts: '/settings/alerts', groups: '/homes', mealplan: '/food/week', workoutplan: '/health/plan', cook: '/food/cook', newideas: '/growth-ideas', help: '/help?kind=urgent' } as const;

const DOSE = /(\d+([.,]\d+)?|one|two|half|ek|do|aadhi|एक|दो|आधी)\s*(mg|mcg|milligrams?|micrograms?|tablets?|pills?|capsules?|drops|goli|goliyan|गोली|गोलियाँ|गोलियां|मिलीग्राम|मि\.?ग्रा)(?![a-z])/giu;
/** Amounts of medicine in an answer that did not come from the person's own words or items. */
export function newDose(answer: string, known: string): string | null {
  const flat = (s: string) => s.toLowerCase().replace(/\s+/g, ''), k = flat(known);
  return answer.match(DOSE)?.find((d) => !k.includes(flat(d))) ?? null;
}
/** Things a memory must never hold: passwords, codes, and long card or account numbers. */
export const secretIn = (s: string) => /\b(password|passcode|pin|otp|cvv)\b|पासवर्ड/i.test(s) || /(\d[ -]?){9,}/.test(s);

const sound = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
/** True when "Hey" and the chosen name were said. `rest` is what followed them. */
export function heyHeard(said: string, name: string): { heard: boolean; rest: string } {
  const s = sound(said), n = sound(name);
  for (const w of ['hey', 'hay', 'hi', 'he', 'हे', 'हाय', 'अरे', 'sun', 'suno', 'सुनो']) { const at = ` ${s} `.indexOf(` ${w} ${n} `); if (at >= 0) return { heard: true, rest: s.slice(at + w.length + n.length + 1).trim() }; }
  return { heard: false, rest: '' };
}
/** Takes the item marks, such as [[t1]], out of an answer while it is still arriving. */
export const plain = (s: string) => s.replace(/\s*\[\[[^\]]*\]\]/g, '').replace(/\s*\[{1,2}[^\]]*$/, '');

const YES = new Set(['yes', 'yeah', 'yep', 'yes please', 'ok', 'okay', 'sure', 'haan', 'ha', 'han', 'haan ji', 'ji haan', 'theek hai', 'thik hai', 'हाँ', 'हां', 'जी हाँ', 'जी हां', 'ठीक है', 'हाँ जी', 'हां जी']), NO = new Set(['no', 'nope', 'no thanks', 'no thank you', 'cancel', 'nahi', 'nahin', 'nahi ji', 'na', 'नहीं', 'नही', 'जी नहीं', 'रहने दो']);
/** A bare yes or no answers a waiting suggestion without sending a message to the AI. Anything longer is a new message. */
export const yesNo = (s: string): boolean | null => { const x = sound(s); return YES.has(x) ? true : NO.has(x) ? false : null; };
