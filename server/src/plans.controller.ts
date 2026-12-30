import { Body, Controller, Inject, Post } from '@nestjs/common';
import { compareToPantry, MEAL_IDEAS, type MealIdea, MealPlanInput, planWeek, planWorkout, PLANS_A_WEEK, roomFor, WorkoutInput } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { AssistantController, BRAIN } from './assistant/assistant.controller.js';
import type { Brain } from './assistant/brain.js';
import { COOK, goodMoves, goodRecipes, MOVE, Recipes, Workout } from './assistant/ideas.js';
import { needsCare } from './care.js';
import { Db, type Row } from './db.js';
import { OURS } from './food.controller.js';
import { Fail, Me, Needs, parse } from './http.js';
import { draft, drafts, eatersOf, foodFacts, FOODS, giveBack, safeFor, take, takeAi } from './library.controller.js';
import { unseal } from './records.controller.js';

/**
 * Weekly plans. With the AI, new recipes or a new workout are written first; without it, fixed rules use the library.
 * Nothing is saved here: the person changes the plan and saves it.
 */
@Controller()
export class PlansController {
  private readonly ai: AssistantController;
  constructor(@Inject(Db) private readonly db: Db, @Inject(BRAIN) private readonly brain: Brain | null) { this.ai = new AssistantController(db, brain); }
  private useAi() { if (!this.brain || !this.ai.parts.includes('plans')) throw new Fail('assistant_off'); }

  @Post('plans/meals') @Needs('food:write')
  async meals(@Me() me: Me, @Body() body: unknown) {
    const q = parse(MealPlanInput, body); if (q.ai) this.useAi();
    const s = await this.db.as(me.id, async (t) => {
      const { eaters, rules } = await eatersOf(t, me.id, q.household), end = DateTime.fromISO(q.from).plus({ days: q.days - 1 }).toISODate();
      const taken = await t.all(`select day::text, meal from meal where ${OURS} and day between $2 and $3`, q.household, q.from, end), pantry = await t.all(`select * from pantry_item where ${OURS} and quantity > 0`, q.household), recipes = await t.all('select * from recipe where deleted_at is null');
      const eaten = new Set((await t.all(`select recipe_id from meal where ${OURS} and recipe_id is not null and day > current_date - 21`, q.household)).map((x) => x.recipeId));
      // Enough recipes by the AI that these people have not eaten lately: use those, free, and keep this week's AI plan.
      const waiting = recipes.filter((r) => r.ai && !eaten.has(r.id) && safeFor(r, rules) && (!r.meals.length || r.meals.some((m: string) => q.meals.includes(m as any)))), ask = q.ai && (q.fresh || waiting.length < 8);
      if (ask) await this.ai.allowed(t, me.id, 'cost');
      const got = ask ? await takeAi(t, me.id, 'meals') : await take(t, me.id, 'meals', PLANS_A_WEEK, 7);
      return { eaters, rules, taken, pantry, recipes, eaten, ask, got };
    });
    let fresh: (Row & { id: string })[] = [];
    if (s.ask) try {
      const r = await this.ai.form(me, { system: COOK, shape: Recipes, text: `${FOODS} Write 6 different recipes for one week, spread over these meals. ${JSON.stringify({ meals: q.meals, ...foodFacts(s.rules), useUpFirst: s.pantry.slice(0, 15).map((x) => x.name.slice(0, 40)), notTheseAgain: s.recipes.filter((x) => x.ai).slice(-25).map((x) => x.title), servings: 2 })}` }, false), good = goodRecipes(r.recipes, s.rules);
      if (!good.length) throw new Fail('ideas_none');
      fresh = await this.db.as(me.id, (t) => drafts(t, me.id, good));
    } catch (e) { await giveBack(this.db, me.id, 'mealsAi', s.got.at); throw e; }
    const idea = (r: Row, isNew: boolean): MealIdea => { const c = compareToPantry(r.ingredients, 1, s.pantry as any), all = c.have.length + c.missing.length; return { id: r.id, title: r.title, titleHi: r.titleHi ?? r.title, diet: r.diet, meals: r.meals.length ? r.meals : ['lunch', 'dinner'], foods: r.ingredients.map((i: any) => i.name), match: all ? c.have.length / all : 0, fresh: isNew || (q.ai && r.ai && !s.eaten.has(r.id)), veg: true, protein: r.ingredients.some((i: any) => /dal|paneer|egg|chicken|fish|bean|chickpea|tofu|curd|lentil|rajma|chole/i.test(i.name)) }; };
    const plan = planWeek({ from: q.from, days: q.days, meals: ['breakfast', 'lunch', 'snack', 'dinner'].filter((x) => q.meals.includes(x as any)) as any, ideas: [...fresh.map((r) => idea(r, true)), ...s.recipes.map((r) => idea(r, false)), ...MEAL_IDEAS], rules: s.rules, taken: new Set(s.taken.map((x) => `${x.day}:${x.meal}`)), seed: Math.floor(Date.now() / 1000) % 1000 });
    return { from: s.ask ? 'ai' : 'library', eaters: s.eaters, unknown: s.eaters.length - s.rules.length, drafts: fresh, meals: plan.map(({ titleHi, ...x }) => ({ ...x, title: s.got.p.language === 'hi' ? titleHi : x.title })) };
  }

  @Post('plans/workout') @Needs('records:write')
  async workout(@Me() me: Me, @Body() body: unknown) {
    const q = parse(WorkoutInput, body); if (q.ai) this.useAi();
    const s = await this.db.as(me.id, async (t) => {
      if (!(await t.one("select granted from consent where person_id = $1 and category = 'health' order by id desc limit 1", me.id))?.granted) throw new Fail('consent_needed', 'health');
      if (q.unwell || await needsCare(t, me.id)) throw new Fail('plan_doctor');
      const work = (await t.all("select * from record where owner_id = $1 and kind = 'work' and deleted_at is null order by created_at desc limit 1", me.id)).map(unseal)[0]?.data, shape = await t.one('select work from app.day_shape($1)', me.id), room = roomFor(q, work?.physical ?? 1), key = [room.level, q.place, room.minutes, q.aim].join('|');
      const seen: string[] = (await t.one('select plans_made from person where id = $1', me.id))!.plansMade.seen ?? [], old = q.ai && !q.fresh ? await t.one('select * from workout_idea where key = $1 and sore @> $2 and not (id = any($3)) order by created_at limit 1', key, q.sore, seen) : undefined, ask = q.ai && !old;
      if (ask) await this.ai.allowed(t, me.id, 'cost');
      const got = ask ? await takeAi(t, me.id, 'workout') : await take(t, me.id, 'workout', PLANS_A_WEEK, 7);
      if (old) await t.run("update person set plans_made = jsonb_set(plans_made, '{seen}', $2::jsonb) where id = $1", me.id, JSON.stringify([...seen, old.id].slice(-30)));
      return { work, shape, room, key, old, ask, got };
    });
    let own = s.old?.data as ReturnType<typeof goodMoves> | undefined, draftId: string | null = null;
    if (s.ask) try {
      own = goodMoves(await this.ai.form(me, { system: MOVE, shape: Workout, text: JSON.stringify({ level: { new: 'just starting', some: 'sometimes active', fit: 'often active' }[s.room.level], place: { home: 'at home, no equipment except a chair, wall and mat', outside: 'outside in a park or street', gym: 'at a gym, light weights and machines' }[q.place], aim: { active: 'keep active', strong: 'get stronger', bendy: 'stretch and relax' }[q.aim], minutes: s.room.minutes, soreSoLeaveOut: q.sore }) }, false), { level: s.room.level, sore: q.sore }, s.room.minutes);
      if (!own) throw new Fail('ideas_none'); draftId = await this.db.as(me.id, (t) => draft(t, me.id, 'workout', { key: s.key, sore: q.sore, plan: own }));
    } catch (e) { await giveBack(this.db, me.id, 'workoutAi', s.got.at); throw e; }
    const hi = s.got.p.language === 'hi', person = { wakeAt: s.got.p.wakeAt, workDays: s.shape?.work?.days ?? [1, 2, 3, 4, 5], mental: s.work?.mental ?? 1, physical: s.work?.physical ?? 1, drives: !!s.work?.drives };
    return { from: s.ask ? 'ai' : s.old ? 'library' : 'rules', draft: draftId, plan: planWorkout(q, person, hi, own ? { title: hi ? own.titleHi : own.title, steps: own.steps.map((x) => ({ text: hi ? x.textHi : x.text, minutes: x.minutes })) } : undefined) };
  }
}
