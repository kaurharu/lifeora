import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { ChooseInput, compareToPantry, type Diet, HaveInput, IdeasInput, LIMIT_DAYS, type LimitKind, PLANS_A_WEEK, suitsDiet, unsafeFor } from '@lifeora/shared';
import { randomUUID } from 'node:crypto';
import { AssistantController, BRAIN } from './assistant/assistant.controller.js';
import type { Brain } from './assistant/brain.js';
import { COOK, goodRecipes, GROW, type NewRecipe, notLearning, Recipes, Suggestions } from './assistant/ideas.js';
import { Db, type Row, type Tx } from './db.js';
import { member } from './households.controller.js';
import { limitsOf } from './limits.js';
import { Fail, Me, Needs, parse } from './http.js';

export type Rule = { diet: Diet | null; avoidFoods: string[] };
/** Where each AI limit is counted. */
export const KEPT = { meals: 'mealsAi', workout: 'workoutAi', certificates: 'certsAi', ideas: 'ideasAi' } as const;
export const takeAi = async (t: Tx, me: string, kind: keyof typeof KEPT) => take(t, me, KEPT[kind], (await limitsOf(t)).limits[kind], LIMIT_DAYS[kind]);
const made = (p: Row, kind: string, days: number) => ((p.plansMade[kind] ?? []) as number[]).filter((x) => x > Date.now() - days * 864e5);
/** Takes one use of a limit, or says when the next one is free. */
export async function take(t: Tx, me: string, kind: string, most: number, days: number) {
  const p = (await t.one('select plans_made, time_zone, wake_at, language, country, interests, work from person where id = $1 for update', me))!, old = made(p, kind, days), now = Date.now();
  if (old.length >= most) throw new Fail('plans_used', { next: old.length ? new Date(old[0]! + days * 864e5).toISOString() : null, most, ai: kind.endsWith('Ai') });
  await t.run('update person set plans_made = $2 where id = $1', me, JSON.stringify({ ...p.plansMade, [kind]: [...old, now] })); return { p, at: now };
}
export const giveBack = (db: Db, me: string, kind: string, at: number) => db.as(me, async (t) => { const p = (await t.one('select plans_made from person where id = $1 for update', me))!; await t.run('update person set plans_made = $2 where id = $1', me, JSON.stringify({ ...p.plansMade, [kind]: ((p.plansMade[kind] ?? []) as number[]).filter((x) => x !== at) })); });
/** Everyone eating, and what each of them shared about food. */
export async function eatersOf(t: Tx, me: string, household: string | null) {
  if (household) await member(t, household);
  const eaters = household ? (await t.all('select person_id from app.co_members($1)', household)).map((m) => m.personId as string) : [me];
  return { eaters, rules: await t.all<Rule>('select * from app.food_rules($1)', eaters) };
}
export const safeFor = (r: Row | NewRecipe, rules: Rule[]) => { const x = r as Row, names = [x.title, x.titleHi ?? '', ...x.ingredients.map((i: any) => i.name)]; return rules.every((p) => suitsDiet(x.diet, p.diet) && !names.some((n) => unsafeFor(n, p.avoidFoods))); };
/** The strictest diet and every avoided food together, without saying whose they are. */
export const foodFacts = (rules: Rule[]) => ({ diet: (['vegan', 'vegetarian', 'egg'] as Diet[]).find((d) => rules.some((r) => r.diet === d)) ?? 'any', neverUse: [...new Set(rules.flatMap((r) => r.avoidFoods.map((f) => f.toLowerCase().slice(0, 40))))].slice(0, 40) });
export const draft = async (t: Tx, me: string, kind: 'recipe' | 'workout', data: object) => { const id = randomUUID(); await t.insert('idea_draft', { id, personId: me, kind, data: JSON.stringify(data) }); return id; };
export const drafts = async (t: Tx, me: string, list: NewRecipe[]) => { const out: (NewRecipe & { id: string })[] = []; for (const x of list) out.push({ ...x, id: await draft(t, me, 'recipe', x) }); return out; };
export const FOODS = 'Common cooking: Indian home food and everyday world food.';

/** Recipes and ideas. The library is always looked at first; the AI is asked only when nothing there fits, or the person asks for something new. */
@Controller()
export class LibraryController {
  private readonly ai: AssistantController;
  constructor(@Inject(Db) private readonly db: Db, @Inject(BRAIN) brain: Brain | null) { this.ai = new AssistantController(db, brain); this.brain = brain; }
  private readonly brain: Brain | null;

  @Get('library') @Needs('own')
  see(@Me() me: Me) {
    return this.db.as(me.id, async (t) => {
      const p = (await t.one('select plans_made from person where id = $1', me.id))!, on = !!this.brain && this.ai.parts.includes('plans'), who = await this.ai.person(t, me.id), ready = on && !this.ai.blocked(who) && await this.ai.agreed(t, me.id);
      const lim = await limitsOf(t), left = (k: keyof typeof KEPT) => { const days = LIMIT_DAYS[k as LimitKind], most = lim.limits[k], old = made(p, KEPT[k], days); return { most, days, left: Math.max(0, most - old.length), next: old.length && old.length >= most ? new Date(old[0]! + days * 864e5).toISOString() : null }; };
      const used = (await t.one("select messages from assistant_use where person_id = $1 and day = (now() at time zone $2)::date", me.id, who.timeZone))?.messages ?? 0;
      return { on, ready, chat: { most: lim.limits.chat, left: Math.max(0, lim.limits.chat - used) }, free: on && this.ai.plan === 'free', meals: left('meals'), workout: left('workout'), certificates: left('certificates'), ideas: left('ideas'), owner: lim.owner, rules: PLANS_A_WEEK };
    });
  }
  /** What can I cook with these? Library answers are free. An AI answer uses one of the day's messages. */
  @Post('library/recipes') @Needs('food:see')
  async recipes(@Me() me: Me, @Body() body: unknown) {
    const q = parse(HaveInput, body), pantry = q.have.map((name) => ({ name, quantity: 1e6, unit: 'g' }));
    const first = await this.db.as(me.id, async (t) => {
      const { rules, eaters } = await eatersOf(t, me.id, q.household);
      const found = (await t.all('select * from recipe where deleted_at is null')).flatMap((r) => {
        if (q.meal && r.meals.length && !r.meals.includes(q.meal) || !safeFor(r, rules)) return [];
        // Staples do not decide whether a recipe fits. What the person named does.
        const main = r.ingredients.filter((i: any) => !/^(salt|water|oil|.*\boil|pepper|turmeric|cumin.*|chilli.*|chili.*|garam masala|coriander powder|sugar|hing)$/i.test(i.name)), c = compareToPantry(main.map((i: any) => ({ ...i, unit: 'g' })), 1, pantry as any), used = q.have.filter((h) => c.have.some((x) => x.item.name === h)).length;
        return used >= Math.min(2, q.have.length) && c.have.length / Math.max(1, main.length) >= 0.5 ? [{ id: r.id, title: r.title, titleHi: r.titleHi, minutes: r.minutes, diet: r.diet, missing: c.missing.map((i) => i.name), score: used + c.have.length / main.length }] : [];
      }).sort((a, b) => b.score - a.score).slice(0, 6);
      return { rules, unknown: eaters.length - rules.length, found };
    });
    if (first.found.length && !q.ai) return { from: 'library', unknown: first.unknown, recipes: first.found };
    if (!q.ai) return { from: 'none', unknown: first.unknown, recipes: [] };
    if (!this.brain || !this.ai.parts.includes('plans')) throw new Fail('assistant_off');
    await this.db.as(me.id, (t) => this.ai.allowed(t, me.id));
    const r = await this.ai.form(me, { system: COOK, shape: Recipes, text: `${FOODS} Write 2 different recipes. ${JSON.stringify({ useMostly: q.have, ...foodFacts(first.rules), meal: q.meal ?? 'any', servings: 2 })}` }), good = goodRecipes(r.recipes, first.rules).slice(0, 2);
    if (!good.length) { await this.ai.refund(me.id); throw new Fail('ideas_none'); }
    return this.db.as(me.id, async (t) => ({ from: 'ai', unknown: first.unknown, recipes: (await drafts(t, me.id, good)).map((x) => ({ ...x, missing: [] })) }));
  }
  /** The person chose these. Shared ones hold only the recipe or workout, never who asked. */
  @Post('library/choose') @Needs('own')
  choose(@Me() me: Me, @Body() body: unknown) { const q = parse(ChooseInput, body); return this.db.as(me.id, async (t) => { for (const id of q.ids) if (!(await t.one('select app.choose_idea($1, $2) as ok', id, q.share))!.ok) throw new Fail('not_found'); return { ok: true }; }); }
  @Post('library/report/:id') @Needs('own')
  report(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await t.one('select app.report_recipe($1)', id); return { ok: true }; }); }

  /** Three ideas for a hobby, skill, course or certificate. They fit one person, so they are not shared. */
  @Post('library/ideas') @Needs('own')
  async ideas(@Me() me: Me, @Body() body: unknown) {
    const q = parse(IdeasInput, body); if (!this.brain || !this.ai.parts.includes('plans')) throw new Fail('assistant_off');
    const kind = q.kind === 'certificate' ? 'certificates' as const : 'ideas' as const, { p, at } = await this.db.as(me.id, async (t) => { await this.ai.allowed(t, me.id, 'cost'); return takeAi(t, me.id, kind); });
    try {
      const r = await this.ai.form(me, { system: GROW, shape: Suggestions, text: `Write in ${p.language === 'hi' ? 'simple Hindi in Devanagari' : 'English'}. ${JSON.stringify({ kind: q.kind, country: p.country, likes: (p.interests ?? []).slice(0, 10).map((x: string) => x.slice(0, 40)), dayIsSpentAs: p.work?.kinds ?? [], minutesAWeek: q.minutes, mustBeFree: q.free })}` }, false);
      const ideas = r.ideas.filter((x) => x.title.trim() && !notLearning(q.kind, x.title) && !/https?:|www\./i.test(x.title + x.why + x.firstStep)).slice(0, 3).map((x) => ({ title: x.title.trim().slice(0, 80), why: x.why.trim().slice(0, 240), firstStep: x.firstStep.trim().slice(0, 240) }));
      if (!ideas.length) throw new Fail('ideas_none'); return { ideas };
    } catch (e) { await giveBack(this.db, me.id, KEPT[kind], at); throw e; }
  }
}
