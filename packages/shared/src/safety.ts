/**
 * Fixed safety rules. These word lists and helpline numbers are a first draft:
 * a qualified medical reviewer must approve them before release (SAF-03 to SAF-05).
 */
export const SAFETY_REVIEWED = false;
const CRISIS = ['suicide', 'suicidal', 'kill myself', 'end my life', 'ending my life', 'want to die', 'wanna die', 'hurt myself', 'harm myself', 'self harm', 'self-harm', 'cut myself', 'no reason to live', 'better off without me', 'hurt my baby', 'harm my baby',
  'आत्महत्या', 'खुदकुशी', 'मरना चाहती', 'मरना चाहता', 'जीना नहीं चाहत', 'जान देना', 'khudkushi', 'aatmahatya', 'atmahatya', 'marna chahti', 'marna chahta', 'marne ka man', 'jeena nahi chaht', 'jina nahi chaht', 'jaan dena', 'jaan de du'];
/** Other ways people say it. "I don't want to live in this flat" is not one of them. */
const CRISIS_SAID = [/\b(do not|don't|dont|didn't|never) (want|wanna|wish)( to)? (live|be alive|exist|wake up|be here|go on)(?! (in|with|at|near|on|under|like|far|so|there|for)\b)/, /\b(tired|sick) of (living|being alive|life)\b(?! (in|with|at|near)\b)/, /\b(end it all|take my (own )?life|taking my (own )?life|wish i (was|were) (dead|never born)|better off dead|can't go on|cannot go on|cant go on|kms|unalive)\b/, /\blife (is|isn't|is not) (not )?worth living\b/,
  /(जीना|जीने का मन) (ही |अब |और )?(नहीं|नही)/, /(मुझे|मैं|मै|मन).*(मरना है|मर जाना|मर जाऊँ|मर जाऊं|मर जाऊ|मरने का)/, /(ज़िंदगी|जिंदगी|ज़िन्दगी|जिन्दगी|जीवन) (को )?(खत्म|ख़त्म)/, /जान दे (दूँ|दूं|दू)/,
  /\b(jeena|jina|jeene ka man|jine ka man) (hi |ab |aur )?(nahi|nahin|nhi|nai)\b/, /\b(mujhe|main|mai|mein|man)\b.*\b(marna hai|mar jana|mar jaana|mar jaun|mar jaaun|mar jau|marne ka)\b/, /\b(zindagi|jindagi) (ko )?(khatam|khatm)\b/];
const URGENT = ['chest pain', 'cannot breathe', "can't breathe", 'cant breathe', 'trouble breathing', 'difficulty breathing', 'short of breath', 'heavy bleeding', 'bleeding a lot', 'fainted', 'passed out', 'unconscious', 'seizure', 'convulsion', 'fits', 'face drooping', 'slurred speech', 'severe headache', 'blurred vision', 'blurry vision', 'baby not moving', 'baby is not moving', 'baby moving less', 'reduced movement', 'waters broke', 'water broke', 'severe stomach pain', 'severe abdominal pain', 'overdose', 'poison',
  'सीने में दर्द', 'साँस नहीं', 'सांस नहीं', 'बहुत खून', 'बेहोश', 'दौरा', 'बच्चा हिल नहीं', 'seene mein dard', 'seene me dard', 'chhati mein dard', 'saans nahi', 'sans nahi', 'bahut khoon', 'bahut bleeding', 'behosh', 'daura pad', 'baby hil nahi', 'bachcha hil nahi'];
const clean = (s: string) => ` ${s.toLowerCase().normalize('NFC').replace(/[’]/g, "'").replace(/[.,!?;:()"\n]+/g, ' ').replace(/\s+/g, ' ')} `;
const found = (s: string, words: string[]) => words.some((w) => /^[a-z' -]+$/.test(w) && w.length < 6 ? s.includes(` ${w} `) : s.includes(w));
export function safetyCheck(text: string): 'crisis' | 'urgent' | null {
  const s = clean(text);
  return found(s, CRISIS) || CRISIS_SAID.some((r) => r.test(s)) ? 'crisis' : found(s, URGENT) ? 'urgent' : null;
}
/** Emergency number and crisis line. A country not listed shows 112 and general advice. */
export const HELP: Record<string, { emergency: string; crisis?: { name: string; number: string } }> = {
  IN: { emergency: '112', crisis: { name: 'Tele-MANAS', number: '14416' } }, AU: { emergency: '000', crisis: { name: 'Lifeline', number: '13 11 14' } },
  US: { emergency: '911', crisis: { name: '988 Lifeline', number: '988' } }, CA: { emergency: '911', crisis: { name: '9-8-8', number: '988' } },
  GB: { emergency: '999', crisis: { name: 'Samaritans', number: '116 123' } }, NZ: { emergency: '111', crisis: { name: '1737', number: '1737' } },
};
export const helpFor = (country: string) => HELP[country] ?? { emergency: '112' };

/** A healthy weight range for adults, from a BMI of 18.5 to 24.9. General information, not advice. */
export const healthyRange = (heightCm: number) => { const m = heightCm / 100; return { from: Math.ceil(18.5 * m * m * 10) / 10, to: Math.floor(24.9 * m * m * 10) / 10 }; };
/** Pregnancy week and day from the due date: 40 weeks end on the due date. */
export function pregnancyWeek(dueOn: string, today: string): { week: number; day: number; daysLeft: number } {
  const left = Math.round((Date.parse(dueOn) - Date.parse(today)) / 86_400_000), gone = 280 - left;
  return { week: Math.max(0, Math.floor(gone / 7)), day: ((gone % 7) + 7) % 7, daysLeft: left };
}
export const dueFromLastPeriod = (first: string) => new Date(Date.parse(first) + 280 * 86_400_000).toISOString().slice(0, 10);
