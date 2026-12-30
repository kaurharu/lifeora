import { toBase } from './money.js';
export interface Ingredient { name: string; quantity: number; unit: string; optional?: boolean }
export type Diet = 'vegetarian' | 'egg' | 'non_vegetarian' | 'vegan';
const EATS: Record<Diet, Diet[]> = { vegan: ['vegan'], vegetarian: ['vegan', 'vegetarian'], egg: ['vegan', 'vegetarian', 'egg'], non_vegetarian: ['vegan', 'vegetarian', 'egg', 'non_vegetarian'] };
export const suitsDiet = (recipe: Diet, person: Diet | null | undefined) => !person || EATS[person].includes(recipe);

/** Foods that contain, or are another name for, something a person avoids. A qualified reviewer must check this list before launch. */
const FAMILY: Record<string, string[]> = {
  peanut: ['peanut', 'groundnut', 'moongphali', 'mungfali', 'मूंगफली'],
  milk: ['milk', 'dairy', 'lactose', 'doodh', 'दूध', 'curd', 'yogurt', 'yoghurt', 'dahi', 'दही', 'paneer', 'पनीर', 'cheese', 'butter', 'makkhan', 'ghee', 'घी', 'cream', 'malai', 'khoya', 'whey', 'buttermilk', 'chaas', 'kheer'],
  egg: ['egg', 'anda', 'अंडा', 'अंडे', 'mayonnaise', 'omelette'],
  wheat: ['wheat', 'gluten', 'atta', 'आटा', 'maida', 'मैदा', 'sooji', 'suji', 'semolina', 'rava', 'bread', 'roti', 'chapati', 'paratha', 'pasta', 'noodle', 'naan', 'barley', 'rye', 'dalia', 'seviyan', 'vermicelli', 'biscuit', 'hing', 'asafoetida'],
  nut: ['nut', 'almond', 'badam', 'बादाम', 'cashew', 'kaju', 'काजू', 'walnut', 'akhrot', 'pistachio', 'pista', 'hazelnut', 'pecan'],
  soy: ['soy', 'soya', 'tofu', 'edamame'],
  fish: ['fish', 'machli', 'मछली', 'salmon', 'tuna', 'rohu', 'hilsa', 'pomfret', 'sardine', 'anchovy'],
  shellfish: ['shellfish', 'prawn', 'shrimp', 'jhinga', 'crab', 'lobster', 'oyster', 'mussel'],
  sesame: ['sesame', 'til', 'तिल', 'tahini'], mustard: ['mustard', 'sarson', 'rai', 'सरसों'],
};
/** Names that contain a word without containing the food. */
const MISLEADING: Record<string, string[]> = {
  nut: ['coconut', 'nutmeg', 'doughnut', 'peanut', 'groundnut', 'butternut'], egg: ['eggplant'], wheat: ['buckwheat'],
  milk: ['coconut milk', 'almond milk', 'soy milk', 'oat milk'], butter: ['peanut butter', 'almond butter', 'butternut'], cream: ['coconut cream'],
};
const norm = (s: string) => s.toLowerCase().normalize('NFC').trim();
const hit = (food: string, word: string) => {
  const f = norm(food), w = norm(word).replace(/(?<=[a-z]{3})s$/, '');
  if (!w) return false;
  const rest = (MISLEADING[w] ?? []).reduce((r, m) => r.replaceAll(m, ' '), f);
  return w.length <= 3 && /^[a-z]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}s?([^a-z]|$)`).test(rest) : rest.includes(w);
};
/** The avoided food found in this ingredient, or null. It matches broadly on purpose: hiding a safe recipe is better than showing an unsafe one. */
export function unsafeFor(food: string, avoid: string[]): string | null {
  for (const a of avoid) {
    if (hit(food, a)) return a;
    const families = Object.values(FAMILY).filter((f) => f.some((w) => hit(a, w) || norm(a) === w));
    if (families.some((f) => f.some((w) => hit(food, w)))) return a;
  }
  return null;
}
const same = (a: string, b: string) => { const x = norm(a).replace(/s$/, ''), y = norm(b).replace(/s$/, ''); return x === y || x.split(/[ ,]+/).includes(y) || y.split(/[ ,]+/).includes(x); };
export interface PantryLike { id?: string; name: string; quantity: number; unit: string; expiresOn?: string | null }

/** What a recipe still needs for this many servings, and what it would use up. */
export function compareToPantry(ingredients: Ingredient[], scale: number, pantry: PantryLike[]) {
  const have: { ingredient: Ingredient; item: PantryLike }[] = [], missing: Ingredient[] = [];
  for (const i of ingredients) {
    const need = { ...i, quantity: Math.round(i.quantity * scale * 1000) / 1000 }, n = toBase(need.quantity, i.unit);
    const items = pantry.filter((p) => same(p.name, i.name)).sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999'));
    const total = items.filter((p) => toBase(1, p.unit).unit === n.unit).reduce((s, p) => s + toBase(p.quantity, p.unit).quantity, 0);
    if (items.length && (total >= n.quantity || !items.some((p) => toBase(1, p.unit).unit === n.unit))) have.push({ ingredient: need, item: items[0]! });
    else if (!i.optional) missing.push(total > 0 ? { ...need, quantity: Math.round((n.quantity - total) * 1000) / 1000, unit: n.unit } : need);
  }
  return { have, missing };
}

const MEAT = ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'bacon', 'ham', 'turkey', 'duck', 'meat', 'keema', 'murgh', 'gosht', 'sausage', 'gelatin', 'gelatine', 'bone broth', 'chicken stock'], word = (text: string, w: string) => (/^[a-z ]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}(s|es)?([^a-z]|$)`).test(text) : text.includes(w));
const speaks = (text: string, family: string) => { const f = [...Object.keys(MISLEADING)].filter((k) => FAMILY[family]!.includes(k)).flatMap((k) => MISLEADING[k]!).reduce((r, m) => r.replaceAll(m, ' '), norm(text)); return FAMILY[family]!.some((w) => word(f, w)); };
/** The strictest diet a recipe really fits, whatever it calls itself. */
export function realDiet(said: Diet, foods: string[]): Diet {
  const all = norm(foods.join(' , ')), order: Diet[] = ['vegan', 'vegetarian', 'egg', 'non_vegetarian'];
  const found: Diet = MEAT.some((w) => word(all, w)) || speaks(all, 'fish') || speaks(all, 'shellfish') ? 'non_vegetarian' : speaks(all, 'egg') ? 'egg' : speaks(all, 'milk') || word(all, 'honey') ? 'vegetarian' : 'vegan';
  return order[Math.max(order.indexOf(said), order.indexOf(found))]!;
}
/** An allergy food that the steps use but the ingredients leave out, such as "fry in ghee". */
export const leftOut = (ingredients: string[], steps: string[]): string | null => Object.keys(FAMILY).find((f) => speaks(steps.join(' . '), f) && !ingredients.some((i) => unsafeFor(i, [f]))) ?? null;
