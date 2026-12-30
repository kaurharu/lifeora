import { z } from 'zod';
import { suitsDiet, unsafeFor, type Diet } from './food.js';
/**
 * Weekly meal and workout plans made by fixed rules. No AI is used and nothing leaves Lifeora.
 * They are general ideas for healthy adults, not treatment. A qualified reviewer must approve the exercises before launch.
 */
export const PLANS_A_WEEK = 2;
export type MealTime = 'breakfast' | 'lunch' | 'snack' | 'dinner';
export interface MealIdea { id?: string; title: string; titleHi: string; diet: Diet; meals: MealTime[]; foods: string[]; protein?: boolean; veg?: boolean; match?: number; fresh?: boolean }
const m = (title: string, titleHi: string, diet: Diet, meals: string, foods: string, tags = ''): MealIdea => ({ title, titleHi, diet, meals: [...meals].map((x) => ({ b: 'breakfast', l: 'lunch', s: 'snack', d: 'dinner' })[x] as MealTime), foods: foods.split(','), protein: tags.includes('p'), veg: tags.includes('v') });
/** `foods` lists everything that a person might avoid, including what is hidden inside, such as wheat in bread. */
export const MEAL_IDEAS: MealIdea[] = [
  m('Oats with banana', 'केले के साथ ओट्स', 'vegan', 'b', 'oats,banana'), m('Moong dal chilla with chutney', 'मूंग दाल चीला और चटनी', 'vegan', 'bd', 'moong dal,coriander,oil', 'pv'), m('Vegetable upma', 'सब्ज़ी उपमा', 'vegan', 'b', 'semolina,wheat,carrot,peas,oil', 'v'),
  m('Idli with sambar', 'इडली सांभर', 'vegan', 'bd', 'rice,urad dal,toor dal,vegetables', 'pv'), m('Boiled eggs and toast', 'उबले अंडे और टोस्ट', 'egg', 'b', 'egg,bread,wheat', 'p'), m('Curd with fruit', 'फलों के साथ दही', 'vegetarian', 'bs', 'curd,milk,apple,banana', 'p'),
  m('Besan chilla with tomato', 'टमाटर बेसन चीला', 'vegan', 'bs', 'gram flour,chickpea,tomato,oil', 'pv'), m('Stuffed vegetable roti', 'सब्ज़ी भरी रोटी', 'vegan', 'b', 'wheat,potato,cauliflower,oil', 'v'), m('Fruit bowl', 'फलों का कटोरा', 'vegan', 'bs', 'apple,banana,orange,papaya'),
  m('Rajma with rice and salad', 'राजमा चावल और सलाद', 'vegan', 'ld', 'kidney beans,rice,tomato,onion,cucumber', 'pv'), m('Chole with roti and salad', 'छोले रोटी और सलाद', 'vegan', 'ld', 'chickpea,wheat,tomato,onion,cucumber', 'pv'), m('Mixed vegetables, dal and roti', 'मिक्स सब्ज़ी, दाल और रोटी', 'vegan', 'ld', 'vegetables,toor dal,wheat,oil', 'pv'),
  m('Vegetable khichdi', 'सब्ज़ी खिचड़ी', 'vegan', 'ld', 'rice,moong dal,vegetables,oil', 'pv'), m('Paneer bhurji with roti', 'पनीर भुर्जी और रोटी', 'vegetarian', 'ld', 'paneer,milk,wheat,tomato,onion', 'pv'), m('Vegetable pulao with raita', 'सब्ज़ी पुलाव और रायता', 'vegetarian', 'ld', 'rice,peas,carrot,curd,milk', 'v'),
  m('Tofu and vegetable stir-fry with rice', 'टोफू सब्ज़ी और चावल', 'vegan', 'ld', 'tofu,soy,capsicum,carrot,rice,oil', 'pv'), m('Egg curry with rice', 'अंडा करी और चावल', 'egg', 'ld', 'egg,onion,tomato,rice', 'p'), m('Grilled chicken with vegetables', 'ग्रिल्ड चिकन और सब्ज़ियाँ', 'non_vegetarian', 'ld', 'chicken,capsicum,carrot,oil', 'pv'),
  m('Fish curry with rice and greens', 'मछली करी, चावल और साग', 'non_vegetarian', 'ld', 'fish,rice,spinach,tomato', 'pv'), m('Chicken and vegetable wrap', 'चिकन सब्ज़ी रैप', 'non_vegetarian', 'l', 'chicken,wheat,lettuce,tomato,cucumber', 'pv'), m('Lentil soup with toast', 'दाल का सूप और टोस्ट', 'vegan', 'd', 'masoor dal,carrot,tomato,bread,wheat', 'pv'),
  m('Baked potato with beans and salad', 'बेक्ड आलू, बीन्स और सलाद', 'vegan', 'ld', 'potato,beans,tomato,cucumber,lettuce', 'pv'), m('Millet roti with greens', 'बाजरा रोटी और साग', 'vegan', 'ld', 'millet,spinach,mustard greens,oil', 'v'), m('Rice noodles with vegetables', 'सब्ज़ी वाले राइस नूडल', 'vegan', 'ld', 'rice noodles,carrot,capsicum,cabbage,oil', 'v'),
  m('Roasted chana', 'भुना चना', 'vegan', 's', 'chickpea', 'p'), m('Cucumber and carrot sticks', 'खीरा और गाजर', 'vegan', 's', 'cucumber,carrot', 'v'), m('Sprouts salad', 'अंकुरित सलाद', 'vegan', 's', 'moong,tomato,onion,lemon', 'pv'), m('Buttermilk', 'छाछ', 'vegetarian', 's', 'curd,milk'), m('Popcorn without butter', 'बिना मक्खन पॉपकॉर्न', 'vegan', 's', 'corn'),
];
export const MealPlanInput = z.strictObject({ household: z.uuid().nullable().default(null), from: z.iso.date(), days: z.number().int().min(1).max(7), meals: z.array(z.enum(['breakfast', 'lunch', 'snack', 'dinner'])).min(1).max(4), ai: z.boolean().default(false), fresh: z.boolean().default(false) });
export interface Planned { day: string; meal: MealTime; title: string; titleHi: string; recipeId: string | null }
/**
 * Chooses safe meals for everyone eating: pantry first, a source of protein and vegetables each day, and no repeats while there is a choice.
 * A meal with an avoided food is never chosen. A meal that cannot be filled safely is left out.
 */
export function planWeek(o: { from: string; days: number; meals: MealTime[]; ideas: MealIdea[]; rules: { diet: Diet | null; avoidFoods: string[] }[]; taken?: Set<string>; seed?: number }): Planned[] {
  const ok = o.ideas.filter((i) => o.rules.every((r) => suitsDiet(i.diet, r.diet) && ![i.title, ...i.foods].some((f) => unsafeFor(f, r.avoidFoods)))), used = new Map<string, number>(), out: Planned[] = [];
  let n = o.seed ?? 0;
  for (let d = 0; d < o.days; d++) {
    const day = new Date(Date.parse(o.from) + d * 864e5).toISOString().slice(0, 10); let protein = false, veg = false;
    for (const meal of o.meals) {
      if (o.taken?.has(`${day}:${meal}`)) continue;
      const main = meal === 'lunch' || meal === 'dinner', score = (i: MealIdea, k: number) => { const last = used.get(i.title); return (last === undefined ? 0 : -60 / (d - last + 1) - 6) + (i.match ?? 0) * 8 + (i.id ? 2 : 0) + (i.fresh ? 9 : 0) + (i.protein && !protein ? 3 : 0) + (i.veg && !veg ? 3 : 0) + (main && i.protein && i.veg ? 2 : 0) + ((k * 7919 + n * 104729) % 101) / 25; };
      const best = ok.map((i, k) => ({ i, s: score(i, k) })).filter((x) => x.i.meals.includes(meal)).sort((a, b) => b.s - a.s)[0]?.i; n++;
      if (!best) continue;
      used.set(best.title, d); protein ||= !!best.protein; veg ||= !!best.veg;
      out.push({ day, meal, title: best.title, titleHi: best.titleHi, recipeId: best.id ?? null });
    }
  }
  return out;
}

type Part = 'knees' | 'back' | 'shoulders';
export const WorkoutInput = z.strictObject({ level: z.enum(['new', 'some', 'fit']), place: z.enum(['home', 'outside', 'gym']), days: z.number().int().min(2).max(5), minutes: z.union([z.literal(15), z.literal(30), z.literal(45)]), aim: z.enum(['active', 'strong', 'bendy']), sore: z.array(z.enum(['knees', 'back', 'shoulders'])).max(3).default([]), unwell: z.boolean(), ai: z.boolean().default(false), fresh: z.boolean().default(false) });
export type WorkoutInput = z.infer<typeof WorkoutInput>;
interface Move { en: string; hi: string; does: 'cardio' | 'strength' | 'stretch'; places: string; hard?: 1 | 2; not?: Part[] }
const MOVES: Move[] = [
  { en: 'Easy walk', hi: 'आराम से चलना', does: 'cardio', places: 'hog' }, { en: 'Brisk walk', hi: 'तेज़ चलना', does: 'cardio', places: 'og', hard: 1 }, { en: 'March on the spot', hi: 'एक जगह कदमताल', does: 'cardio', places: 'h' }, { en: 'Gentle cycling', hi: 'हल्की साइकिल', does: 'cardio', places: 'og', hard: 1, not: ['knees'] }, { en: 'Slow jog with walking breaks', hi: 'बीच-बीच में चलते हुए धीमी दौड़', does: 'cardio', places: 'og', hard: 2, not: ['knees', 'back'] }, { en: 'Step touches to music', hi: 'संगीत पर कदम', does: 'cardio', places: 'h', hard: 1 },
  { en: 'Sit to stand from a chair', hi: 'कुर्सी से उठना-बैठना', does: 'strength', places: 'hg', not: ['knees'] }, { en: 'Wall push-ups', hi: 'दीवार पुश-अप', does: 'strength', places: 'hog', not: ['shoulders'] }, { en: 'Heel raises holding a wall', hi: 'दीवार पकड़कर एड़ी उठाना', does: 'strength', places: 'hog' }, { en: 'Lying bridges', hi: 'लेटकर ब्रिज', does: 'strength', places: 'hg', not: ['back'] }, { en: 'Seated leg raises', hi: 'बैठकर पैर उठाना', does: 'strength', places: 'hg' },
  { en: 'Half squats', hi: 'आधे स्क्वाट', does: 'strength', places: 'hog', hard: 1, not: ['knees', 'back'] }, { en: 'Knee push-ups', hi: 'घुटनों पर पुश-अप', does: 'strength', places: 'hg', hard: 1, not: ['shoulders', 'knees'] }, { en: 'Light dumbbell rows', hi: 'हल्के डंबल रो', does: 'strength', places: 'g', hard: 1, not: ['back', 'shoulders'] }, { en: 'Lunges', hi: 'लंज', does: 'strength', places: 'hog', hard: 2, not: ['knees'] },
  { en: 'Calf stretch at a wall', hi: 'दीवार पर पिंडली का खिंचाव', does: 'stretch', places: 'hog' }, { en: 'Seated side bends', hi: 'बैठकर बगल झुकाव', does: 'stretch', places: 'hog', not: ['back'] }, { en: 'Chest opening stretch', hi: 'छाती खोलने का खिंचाव', does: 'stretch', places: 'hog', not: ['shoulders'] }, { en: 'Cat and cow, slowly', hi: 'मार्जरी आसन, धीरे-धीरे', does: 'stretch', places: 'hg', not: ['knees'] }, { en: 'Ankle and wrist circles', hi: 'टखने और कलाई घुमाना', does: 'stretch', places: 'hog' }, { en: 'Slow neck turns', hi: 'गर्दन धीरे घुमाना', does: 'stretch', places: 'hog' }, { en: 'Child’s pose', hi: 'बालासन', does: 'stretch', places: 'hg', hard: 1, not: ['knees'] },
];
/** Up to three rest days apart where possible. Working days are used last when the job is physically hard. */
export function workoutDays(count: number, workDays: number[], hardJob: boolean): number[] {
  const sets: Record<number, number[][]> = { 2: [[1, 4], [2, 5], [3, 6], [3, 7], [4, 7]], 3: [[1, 3, 5], [2, 4, 6], [2, 4, 7], [3, 5, 7], [1, 3, 6], [1, 4, 6]], 4: [[1, 2, 4, 6], [1, 3, 5, 7], [2, 4, 6, 7], [1, 3, 5, 6]], 5: [[1, 2, 3, 5, 6], [1, 2, 4, 5, 6], [2, 3, 5, 6, 7]] };
  const work = (s: number[]) => s.filter((d) => workDays.includes(d)).length;
  return hardJob ? [...sets[count]!].sort((a, b) => work(a) - work(b))[0]! : sets[count]![0]!;
}
/** The minutes left for exercise, and how hard it may be, once the person's work is counted. */
export const roomFor = (o: WorkoutInput, physical: number) => { const hardJob = physical >= 4, minutes = hardJob ? Math.min(o.minutes, 30) : o.minutes; return { minutes: minutes - 2 * (minutes === 15 ? 3 : 5), level: hardJob ? 'new' as const : o.level }; };
export function planWorkout(o: WorkoutInput, who: { wakeAt: string; workDays: number[]; mental: number; physical: number; drives: boolean }, hi: boolean, own?: { title: string; steps: { text: string; minutes: number }[] }) {
  const hardJob = who.physical >= 4, top = hardJob || o.level === 'new' ? 0 : o.level === 'some' ? 1 : 2, p = o.place[0]!;
  const fits = (does: Move['does'], n: number) => MOVES.filter((x) => x.does === does && x.places.includes(p) && (x.hard ?? 0) <= top && !x.not?.some((y) => o.sore.includes(y))).sort((a, b) => (b.hard ?? 0) - (a.hard ?? 0)).slice(0, n), name = (x: Move) => (hi ? x.hi : x.en);
  const count = hardJob ? Math.min(o.days, 3) : o.level === 'new' ? Math.min(o.days, 4) : o.days, minutes = hardJob ? Math.min(o.minutes, 30) : o.minutes, warm = minutes === 15 ? 3 : 5, main = minutes - 2 * warm;
  const mix = o.aim === 'active' ? [0.65, 0.35, 0] : o.aim === 'strong' ? [0.25, 0.75, 0] : [0.3, 0, 0.7], steps = [{ text: hi ? 'धीमी शुरुआत: आराम से चलें और बाँहें घुमाएँ' : 'Warm up: walk slowly and swing your arms', minutes: warm }];
  if (own) steps.push(...own.steps); else (['cardio', 'strength', 'stretch'] as const).forEach((k, i) => { const t = Math.round(main * mix[i]!); if (!t) return; const list = fits(k, Math.max(1, Math.min(4, Math.floor(t / (k === 'cardio' ? 8 : 3))))); list.forEach((x, j) => steps.push({ text: name(x), minutes: Math.max(1, Math.floor(t / list.length) + (j < t % list.length ? 1 : 0)) })); });
  steps.push({ text: hi ? 'धीरे-धीरे रुकें, हल्का खिंचाव और गहरी साँस' : 'Cool down: stretch gently and breathe slowly', minutes: warm });
  const [h, min] = who.wakeAt.split(':').map(Number), at = ((h! * 60 + min! + 30) % 1440), title = { active: hi ? 'चुस्त रहने की योजना' : 'Keep active', strong: hi ? 'ताकत की योजना' : 'Build strength', bendy: hi ? 'लचीलेपन की योजना' : 'Stretch and move' }[o.aim];
  return { title: own?.title ?? title, days: workoutDays(count, who.workDays, hardJob), at: `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`, steps, because: [...(hardJob ? ['hard_job' as const] : []), ...(who.drives ? ['drives' as const] : []), ...(who.mental >= 4 && !hardJob ? ['mental_job' as const] : []), ...(o.level === 'new' ? ['new' as const] : []), ...(o.sore.length ? ['sore' as const] : [])] };
}
