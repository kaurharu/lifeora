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
/** What the screens are called, in English and Hindi. */
const SCREEN_NAMES: Record<keyof typeof SCREENS, [string, string]> = { today: ['Today', 'आज'], week: ['This week', 'यह हफ़्ता'], chores: ['Chores', 'घर के काम'], lists: ['Lists', 'सूचियाँ'], recipes: ['Recipes', 'रेसिपी'], money: ['Money', 'पैसे'], bills: ['Bills', 'बिल'], split: ['Shared costs', 'साझा खर्च'], health: ['Health', 'सेहत'], pregnancy: ['Pregnancy', 'गर्भावस्था'], children: ['Children', 'बच्चे'], journal: ['Journal', 'डायरी'], people: ['People', 'लोग'], growth: ['Growth', 'सीखना'], score: ['Score', 'स्कोर'], weather: ['Weather', 'मौसम'], alerts: ['Alert settings', 'सूचना सेटिंग'], groups: ['Homes and groups', 'घर और समूह'], mealplan: ['Plan my meals', 'भोजन की योजना'], workoutplan: ['Plan my workouts', 'व्यायाम की योजना'], cook: ['What can I cook?', 'क्या बनाऊँ?'], newideas: ['Ideas for me', 'मेरे लिए सुझाव'], help: ['Get help now', 'अभी मदद लें'] };
/** Takes the item marks, such as [[t1]], out of an answer while it is still arriving. A screen mark that the sentence needs becomes the screen's name, so no sentence stops half way. */
export const plain = (s: string) => neutral(s.replace(/(\s*)\[\[([^\]]*)\]\]/g, (_, gap: string, mark: string, at: number) => {
  const name = mark.startsWith('open:') ? SCREEN_NAMES[mark.slice(5) as keyof typeof SCREENS] : undefined, before = s.slice(0, at).replace(/\s*\[\[[^\]]*\]\]/g, '').trimEnd();
  if (!name || !before || /[.!?।)]$/.test(before) || /(screen|page|स्क्रीन|पेज)$/i.test(before)) return '';
  const shown = `“${name[/[\u0900-\u097f]/.test(before) ? 1 : 0]}”`; return before.toLowerCase().endsWith(name[0].toLowerCase()) ? '' : `${gap || ' '}${shown}`;
}).replace(/\s*\[{1,2}[^\]]*$/, ''));

const HI = '\\u0900-\\u0963\\u0970-\\u097f', word = (w: string) => `(?<![${HI}])(?:${w})(?![${HI}])`;
/** "main" up to its own verb, never across another subject or a new clause. */
const SELF = new RegExp(String.raw`\b(main)\b((?:(?!\b(?:aap|main)\b)[^.!?;।\n])*?)\b(sak|pa)(?:t|y)?[ai]\b(?! *(?:hoon|hun|hu|hai|hain|tha|thi|the)\b)`, 'gi');
const SELF_HI = new RegExp(`(${word('मैं')})((?:(?!${word('आप|कि|मैं')})[^.!?;।\\n])*?)(सकत|पात|पाय)[ाी](?![${HI}])(?! *(?:हूँ|हूं|है|हैं|था|थी|थे)(?![${HI}]))`, 'g');
/** "aap" as the one who does something, up to its verb and inside one clause. */
const YOU = String.raw`\b(aap(?! +(?:ka|ke|ki|ko|se|ne|par|mein)\b)\b(?:(?!\b(?:aap|main|ki)\b)[^.!?;,।\n])*?)`, YOU_HI = `(${word('आप')}(?! +(?:का|के|की|को|से|ने|पर|में)(?![${HI}]))(?:(?!${word('आप|मैं|कि')})[^.!?;,।\\n])*?)`;
const we = (m: string) => (m[0] === 'M' ? 'Hum' : 'hum');
/**
 * Hindi verbs about oneself show a man or a woman. The assistant is neither, so "main dekh sakta hoon" becomes
 * "hum dekh sakte hain", in Hindi and in Hindi typed with English letters. The person's gender is not guessed
 * either: "aap chahengi" becomes "aap chahenge". Quoted words, and words after a colon that
 * may be a message written for the person, stay as they are.
 */
export const neutral = (s: string) => s.split('\n').map((l) => { const c = l.search(/:(?!\d)/), end = c < 0 ? l.length : c; const kept: string[] = []; return clause(l.slice(0, end).replace(/[“"][^”"]*[”"]?/g, (q) => `\uE000${kept.push(q) - 1}\uE001`)).replace(/\uE000(\d+)\uE001/g, (_, n) => kept[Number(n)]!) + l.slice(end); }).join('\n');
const clause = (s: string) => s
  .replace(new RegExp(String.raw`${YOU}\b([a-z]*t|rah|gay|chuk|pay)i(?= +(?:hain|hai|ho)\b)`, 'gi'), '$1$2e')
  .replace(new RegExp(String.raw`${YOU}\b([a-z]+?)engi\b`, 'gi'), '$1$2enge')
  .replace(new RegExp(`${YOU_HI}(त|रह|गई|गय|चुक|पाय)(ी?)(?= +(?:हैं|हो)(?![${HI}]))`, 'g'), (x, a, v, i) => (v === 'गई' ? `${a}गए` : i ? `${a}${v}े` : x))
  .replace(new RegExp(`${YOU_HI}(ें|एँ|एं)गी(?![${HI}])`, 'g'), '$1$2गे')
  .replace(/\b(main)\b((?:(?!\b(?:aap|main)\b)[^.!?;।\n])*?)\b([a-z]+?)(t|rah|gay|chuk|pay)[ai] +(?:hoon|hun|hu)\b/gi, (_, m, mid, a, b) => `${we(m)}${mid}${a}${b}e hain`)
  .replace(/\b(main)\b((?:(?!\b(?:aap|main)\b)[^.!?;।\n])*?)\b(rah|gay|chuk|pay)[ai] +(?:hoon|hun|hu)\b/gi, (_, m, mid, b) => `${we(m)}${mid}${b}e hain`)
  .replace(/\b([a-z]+t|rah|gay|chuk|pay)[ai] +(?:hoon|hun)\b/gi, '$1e hain')
  .replace(SELF, (x, m, mid) => `${we(m)}${mid}${x.slice(m.length + mid.length, -1)}e`)
  .replace(/\b(main)\b((?:(?!\b(?:aap|main)\b)[^.!?;।\n])*?)\b([a-z]+?)(?:oo|u)ng[ai]\b/gi, (_, m, mid, v) => `${we(m)}${mid}${v}enge`)
  .replace(new RegExp(`(${word('मैं')})((?:(?!${word('आप|कि|मैं')})[^.!?;।\\n])*?[तहयक])[ाी] +(?:हूँ|हूं)(?![${HI}])`, 'g'), (_, m, mid) => `हम${mid}े हैं`)
  .replace(new RegExp(`(त|रह|गय|चुक|पाय)[ाी] +(?:हूँ|हूं)(?![${HI}])`, 'g'), '$1े हैं')
  .replace(SELF_HI, (_, m, mid, v) => `हम${mid}${v}े`)
  .replace(new RegExp(`(${word('मैं')})((?:(?!${word('आप|कि|मैं')})[^.!?;।\\n])*?)(ू|ऊ)[ँं]ग[ाी](?![${HI}])`, 'g'), (_, m, mid, v) => `हम${mid}${v === 'ऊ' ? 'एँगे' : 'ेंगे'}`);

const HINGLISH = new Set('hai hain hoon hun kya kyun kyu kaise kaun kahan kab mera meri mere mujhe mujhse main mein tum tumhara aap aapka aapki aapke aapko apna apni apne unse unka uska iska kal aaj parso subah shaam raat baje karo karna karne karke karein kar kiya ki ka ke ko nahi nahin mat batao bata dikhao dikha chahiye chahein bahut thoda zyada aur agar yaad rakhna laga gayi gaya raha rahi rahe hata jodo jodna pasand liye saath koi kitna kitne kitni bhej bheja bhejna bhejni din hafte ghar kaam accha acha achha theek thik lagta lagti loon doon poochhein poochna dawa bukhar yeh woh wala wali bola baad saare paanch asli insaan band pyaas akela bura sirf seedha behtar'.split(' '));
export type Spoken = 'en' | 'hi' | 'hinglish';
/** The language something is written in. Null when it is too short to tell, such as "ok" or "5 pm". */
export function languageOf(s: string): Spoken | null {
  const text = s.replace(/[“"][^”"]*[”"]/g, ' '), hindi = (text.match(/[\u0900-\u097f]/g) ?? []).length, latin = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (hindi && hindi >= latin.join('').length / 2) return 'hi';
  const said = latin.filter((w) => HINGLISH.has(w)).length;
  if (said >= 2 && said / latin.length >= 0.12 || said && latin.length <= 5) return 'hinglish';
  return latin.length > 2 ? 'en' : null;
}

const YES = new Set(['yes', 'yeah', 'yep', 'yes please', 'ok', 'okay', 'sure', 'haan', 'ha', 'han', 'haan ji', 'ji haan', 'theek hai', 'thik hai', 'हाँ', 'हां', 'जी हाँ', 'जी हां', 'ठीक है', 'हाँ जी', 'हां जी']), NO = new Set(['no', 'nope', 'no thanks', 'no thank you', 'cancel', 'nahi', 'nahin', 'nahi ji', 'na', 'नहीं', 'नही', 'जी नहीं', 'रहने दो']);
/** A bare yes or no answers a waiting suggestion without sending a message to the AI. Anything longer is a new message. */
export const yesNo = (s: string): boolean | null => { const x = sound(s); return YES.has(x) ? true : NO.has(x) ? false : null; };
