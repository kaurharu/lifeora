import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { compareToPantry, type Diet, fromBase, type Ingredient, ListInput, ListItemInput, MealInput, PantryInput, PurchaseInput, RecipeInput, splitFor, suitsDiet, toBase, unitPrice, unsafeFor, usualGap } from '@lifeora/shared';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { signal } from './signals.js';

export const Where = z.object({ household: z.uuid().optional() });
/** Rows of the chosen household, or the person's private ones. */
export const OURS = "(case when $1::uuid is null then household_id is null and owner_id = app.uid() else household_id = $1 end) and deleted_at is null";
export async function put(t: Tx, table: string, id: string, row: Row, me: string, keep: string[] = ['householdId']) {
  const old = await t.one(`select * from ${table} where id = $1`, id);
  if (!old) return void (await t.insert(table, { ...row, id, ownerId: me }));
  for (const k of keep) if (k in row && old[k] !== row[k]) throw new Fail('conflict');
  if (!(await t.update(table, id, { ...row, deletedAt: null }))) throw new Fail('forbidden');
}
export async function drop(t: Tx, table: string, id: string, back = false): Promise<Row> {
  const row = await t.one(`select * from ${table} where id = $1`, id);
  if (!row) throw new Fail('not_found');
  if (!(await t.run(`update ${table} set deleted_at = $2 where id = $1`, id, back ? null : new Date()))) throw new Fail('forbidden');
  return row;
}

/** Records a purchase and its expense together, so nothing is typed twice. */
export async function savePurchase(t: Tx, me: string, p: z.infer<typeof PurchaseInput>) {
  const { toPantry, ...row } = p;
  await put(t, 'purchase', p.id, row, me);
  const e = { householdId: p.householdId, amount: p.price, currency: p.currency, category: p.category, spentOn: p.boughtOn, note: p.name };
  const old = await t.one('select id from expense where purchase_id = $1', p.id);
  if (old) await t.update('expense', old.id, { ...e, deletedAt: null });
  else await t.insert('expense', { ...e, id: crypto.randomUUID(), ownerId: me, paidBy: me, purchaseId: p.id });
  if (toPantry) await addToPantry(t, me, p);
  await autoSplit(t, (await t.one('select id from expense where purchase_id = $1', p.id))!.id);
}
/** Splits an expense the way its group chose. `force` splits or leaves it whole whatever the choice says. */
export async function autoSplit(t: Tx, expenseId: string, force?: boolean) {
  const e = await t.one('select e.household_id, e.category, e.amount, h.split from expense e left join household h on h.id = e.household_id where e.id = $1', expenseId);
  if (!e?.householdId) return;
  const members = (await t.all('select person_id from app.co_members($1)', e.householdId)).map((m) => m.personId);
  const parts = force === false ? null : splitFor(force ? { ...e.split, on: true, for: [e.category] } : e.split, e.category, e.amount, members);
  await t.run('delete from expense_share where expense_id = $1', expenseId);
  for (const [personId, amount] of Object.entries(parts ?? {})) if (amount) await t.insert('expense_share', { expenseId, personId, amount });
}
async function addToPantry(t: Tx, me: string, p: Row) {
  const same = await t.one(`select id, quantity, unit from pantry_item where ${OURS} and lower(name) = lower($2) and expires_on is not distinct from $3`, p.householdId ?? null, p.name, p.expiresOn ?? null);
  const add = toBase(p.quantity, p.unit);
  if (same && toBase(1, same.unit).unit === add.unit) await t.run('update pantry_item set quantity = quantity + $2 where id = $1', same.id, fromBase(add.quantity, same.unit));
  else await t.insert('pantry_item', { id: crypto.randomUUID(), ownerId: me, householdId: p.householdId ?? null, name: p.name, quantity: p.quantity, unit: p.unit, category: p.category === 'groceries' ? 'other' : p.category, expiresOn: p.expiresOn ?? null });
}

@Controller()
export class FoodController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('pantry') @Needs('food:see')
  pantry(@Me() me: Me, @Query() q: unknown) {
    const { household } = parse(Where, q);
    return this.db.as(me.id, (t) => t.all(`select * from pantry_item where ${OURS} order by expires_on nulls last, name`, household ?? null));
  }
  @Put('pantry/:id') @Needs('food:write')
  savePantry(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const p = parse(PantryInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await put(t, 'pantry_item', id, p, me.id); await signal(t, p.householdId, 'food', me.id); return { ok: true }; });
  }
  @Delete('pantry/:id') @Needs('food:write')
  dropPantry(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'pantry_item', id)).householdId, 'food', me.id); return { ok: true }; }); }

  /**
   * Recipes everyone eating can have, best match first. A recipe with an avoided food is never returned,
   * including when the person asks for everything.
   */
  @Get('recipes') @Needs('food:see')
  recipes(@Me() me: Me, @Query() q: unknown) {
    const f = parse(z.object({ household: z.uuid().optional(), eaters: z.string().optional(), diet: z.enum(['vegetarian', 'egg', 'non_vegetarian', 'vegan']).optional(), meal: z.string().optional(), minutes: z.coerce.number().optional(), q: z.string().optional() }), q);
    return this.db.as(me.id, async (t) => {
      const rules = await this.rules(t, me.id, f.eaters?.split(',').filter(Boolean));
      const pantry = await t.all(`select * from pantry_item where ${OURS} and quantity > 0`, f.household ?? null);
      const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
      const all = await t.all('select r.*, exists (select 1 from recipe_favourite v where v.recipe_id = r.id) as favourite from recipe r where deleted_at is null');
      let hidden = 0;
      const out = all.flatMap((r) => {
        if (f.diet && !suitsDiet(r.diet, f.diet) || f.meal && !r.meals.includes(f.meal) || f.minutes && r.minutes > f.minutes || f.q && !`${r.title} ${r.titleHi ?? ''} ${r.ingredients.map((i: Ingredient) => i.name)}`.toLowerCase().includes(f.q.toLowerCase())) return [];
        if (this.problem(r, rules)) { hidden++; return []; }
        const { have, missing } = compareToPantry(r.ingredients, 1, pantry as any);
        const saves = have.filter((h) => h.item.expiresOn && h.item.expiresOn <= soon).map((h) => h.item.name);
        return [{ id: r.id, title: r.title, titleHi: r.titleHi, diet: r.diet, minutes: r.minutes, meals: r.meals, favourite: r.favourite, healthyReason: r.healthyReason, mine: r.ownerId === me.id, have: have.length, total: have.length + missing.length, usesSoon: saves }];
      }).sort((a, b) => b.usesSoon.length - a.usesSoon.length || b.have / b.total - a.have / a.total || a.minutes - b.minutes);
      return { hidden, recipes: out };
    });
  }
  private async rules(t: Tx, me: string, eaters?: string[]) { return t.all<{ diet: Diet | null; avoidFoods: string[] }>('select * from app.food_rules($1)', eaters?.length ? eaters : [me]); }
  private problem(r: Row, rules: { diet: Diet | null; avoidFoods: string[] }[]): string | null {
    const names = [r.title, ...r.ingredients.map((i: Ingredient) => i.name)];
    for (const p of rules) { if (!suitsDiet(r.diet, p.diet)) return 'diet'; for (const n of names) if (unsafeFor(n, p.avoidFoods)) return 'avoid'; }
    return null;
  }
  @Get('recipes/:id') @Needs('food:see')
  recipe(@Me() me: Me, @Param('id') id: string, @Query() q: unknown) {
    const f = parse(z.object({ household: z.uuid().optional(), servings: z.coerce.number().positive().max(200).optional(), eaters: z.string().optional() }), q);
    return this.db.as(me.id, async (t) => {
      const r = await t.one('select r.*, exists (select 1 from recipe_favourite v where v.recipe_id = r.id) as favourite from recipe r where id = $1 and deleted_at is null', id);
      if (!r) throw new Fail('not_found');
      const servings = f.servings ?? r.servings;
      const c = compareToPantry(r.ingredients, servings / r.servings, (await t.all(`select * from pantry_item where ${OURS} and quantity > 0`, f.household ?? null)) as any);
      return { ...r, servings, baseServings: r.servings, have: c.have.map((h) => ({ ...h.ingredient, itemId: h.item.id })), missing: c.missing, warning: this.problem(r, await this.rules(t, me.id, f.eaters?.split(',').filter(Boolean))) };
    });
  }
  @Put('recipes/:id') @Needs('food:write')
  saveRecipe(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const r = parse(RecipeInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await put(t, 'recipe', id, { ...r, ingredients: JSON.stringify(r.ingredients) }, me.id, []); return { ok: true }; });
  }
  @Delete('recipes/:id') @Needs('food:write')
  dropRecipe(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await drop(t, 'recipe', id); return { ok: true }; }); }
  @Put('recipes/:id/favourite') @Needs('food:write')
  favourite(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { on } = parse(z.strictObject({ on: z.boolean() }), body);
    return this.db.as(me.id, async (t) => { if (on) await t.insert('recipe_favourite', { personId: me.id, recipeId: id }, 'on conflict do nothing'); else await t.run('delete from recipe_favourite where recipe_id = $1', id); return { ok: true }; });
  }

  @Get('meals') @Needs('food:see')
  meals(@Me() me: Me, @Query() q: unknown) {
    const f = parse(z.object({ household: z.uuid().optional(), from: z.iso.date(), to: z.iso.date() }), q);
    return this.db.as(me.id, (t) => t.all(`select * from meal where ${OURS} and day between $2 and $3 order by day, array_position(array['breakfast','lunch','snack','dinner'], meal)`, f.household ?? null, f.from, f.to));
  }
  @Put('meals/:id') @Needs('food:write')
  saveMeal(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const m = parse(MealInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => {
      if (m.recipeId) {
        const r = await t.one('select * from recipe where id = $1', m.recipeId);
        if (!r) throw new Fail('not_found');
        if (this.problem(r, await this.rules(t, me.id, m.eaters)) === 'avoid') throw new Fail('unsafe_food');
      }
      await put(t, 'meal', id, m, me.id); await signal(t, m.householdId, 'food', me.id); return { ok: true };
    });
  }
  @Delete('meals/:id') @Needs('food:write')
  dropMeal(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'meal', id)).householdId, 'food', me.id); return { ok: true }; }); }
  /** Marks a meal cooked. The pantry goes down only when the person agrees. */
  @Post('meals/:id/cooked') @Needs('food:write')
  cooked(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { usePantry } = parse(z.strictObject({ usePantry: z.boolean() }), body);
    return this.db.as(me.id, async (t) => {
      const m = await t.one('select m.*, r.ingredients, r.servings as base from meal m left join recipe r on r.id = m.recipe_id where m.id = $1 and m.deleted_at is null', id);
      if (!m) throw new Fail('not_found');
      if (m.cookedAt) return { used: [] };
      await t.run('update meal set cooked_at = now() where id = $1', id);
      const used: string[] = [];
      if (usePantry && m.ingredients) {
        const pantry = await t.all(`select * from pantry_item where ${OURS} and quantity > 0 order by expires_on nulls last`, m.householdId);
        for (const h of compareToPantry(m.ingredients, m.servings / m.base, pantry as any).have) {
          let left = toBase(h.ingredient.quantity, h.ingredient.unit).quantity;
          for (const p of pantry.filter((x) => x.name.toLowerCase() === h.item.name.toLowerCase() && toBase(1, x.unit).unit === toBase(1, h.ingredient.unit).unit)) {
            const take = Math.min(left, toBase(p.quantity, p.unit).quantity);
            if (take <= 0) continue;
            await t.run('update pantry_item set quantity = greatest(0, quantity - $2) where id = $1', p.id, fromBase(take, p.unit)); left -= take; used.push(p.name);
          }
        }
      }
      await signal(t, m.householdId, 'food', me.id);
      return { used: [...new Set(used)] };
    });
  }

  @Get('lists') @Needs('food:see')
  lists(@Me() me: Me, @Query() q: unknown) {
    const { household } = parse(Where, q);
    return this.db.as(me.id, async (t) => {
      const lists = await t.all(`select * from shopping_list where ${OURS} order by created_at`, household ?? null);
      const items = await t.all('select * from list_item where list_id = any($1) and deleted_at is null order by ticked_at nulls first, updated_at', lists.map((l) => l.id));
      const names = [...new Set(items.map((i) => i.name.toLowerCase()))];
      const past = await t.all(`select distinct on (lower(name), lower(shop)) lower(name) as key, shop, price, quantity, unit, currency, bought_on from purchase where lower(name) = any($1) and deleted_at is null order by lower(name), lower(shop), bought_on desc`, names);
      return lists.map((l) => {
        const mine = items.filter((i) => i.listId === l.id).map((i): Row => {
          const seen = past.filter((p) => p.key === i.name.toLowerCase() && p.currency === l.currency && toBase(1, p.unit).unit === toBase(1, i.unit).unit)
            .map((p) => ({ shop: p.shop, boughtOn: p.boughtOn, price: Math.round(unitPrice(p.price, p.quantity, p.unit).price * toBase(i.quantity, i.unit).quantity) }));
          const last = [...seen].sort((a, b) => b.boughtOn.localeCompare(a.boughtOn))[0], best = [...seen].sort((a, b) => a.price - b.price)[0];
          return { ...i, expected: i.price ?? last?.price ?? null, cheaper: best && best.shop && best.price < (i.price ?? last?.price ?? 0) ? best : null };
        });
        return { ...l, items: mine, paid: mine.filter((i) => i.tickedAt).reduce((s, i) => s + (i.price ?? 0), 0), estimated: mine.reduce((s, i) => s + (i.expected ?? 0), 0) };
      });
    });
  }
  @Put('lists/:id') @Needs('food:write')
  saveList(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const l = parse(ListInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await put(t, 'shopping_list', id, l, me.id); await signal(t, l.householdId, 'food', me.id); return { ok: true }; });
  }
  @Delete('lists/:id') @Needs('food:write')
  dropList(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'shopping_list', id)).householdId, 'food', me.id); return { ok: true }; }); }
  /** Gives a private list to a group, so everyone in it can add to it and tick things off. */
  @Post('lists/:id/share') @Needs('food:write')
  shareList(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { householdId } = parse(z.strictObject({ householdId: z.uuid() }), body);
    return this.db.as(me.id, async (t) => {
      const l = await t.one('select household_id from shopping_list where id = $1 and deleted_at is null', id);
      if (!l) throw new Fail('not_found');
      if (l.householdId && l.householdId !== householdId) throw new Fail('conflict');
      await t.run('update shopping_list set household_id = $2 where id = $1', id, householdId);
      await signal(t, householdId, 'food', me.id);
      return { ok: true };
    });
  }
  @Put('list-items/:id') @Needs('food:write')
  saveItem(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { ticked, ...i } = parse(ListItemInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => {
      const list = await t.one('select household_id from shopping_list where id = $1 and deleted_at is null', i.listId);
      if (!list) throw new Fail('not_found');
      const old = await t.one('select ticked_at, ticked_by, list_id from list_item where id = $1', id);
      const tick = { tickedAt: ticked ? (old?.tickedAt ?? new Date()) : null, tickedBy: ticked ? (old?.tickedBy ?? me.id) : null };
      if (!old) await t.insert('list_item', { ...i, ...tick, addedBy: me.id });
      else { if (old.listId !== i.listId) throw new Fail('conflict'); await t.update('list_item', id, { ...i, ...tick, updatedAt: new Date(), deletedAt: null }); }
      await signal(t, list.householdId, 'food', me.id);
      return { ok: true };
    });
  }
  @Delete('list-items/:id') @Needs('food:write')
  dropItem(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { const i = await drop(t, 'list_item', id); await signal(t, (await t.one('select household_id from shopping_list where id = $1', i.listId))?.householdId, 'food', me.id); return { ok: true }; });
  }
  /** Finishes a shop: ticked items become purchases, one expense each, and pantry items if wanted. */
  @Post('lists/:id/finish') @Needs('food:write')
  finish(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const f = parse(z.strictObject({ boughtOn: z.iso.date(), toPantry: z.boolean() }), body);
    return this.db.as(me.id, async (t) => {
      const l = await t.one('select *, (household_id is null or app.can_spend(household_id)) as may from shopping_list where id = $1 and deleted_at is null', id);
      if (!l) throw new Fail('not_found');
      const items = await t.all('select * from list_item where list_id = $1 and ticked_at is not null and deleted_at is null', id);
      let spent = 0;
      for (const i of items) {
        const p = { householdId: l.householdId, name: i.name, quantity: i.quantity || 1, unit: i.unit, expiresOn: null, category: 'groceries' };
        if (i.price !== null && l.may) {
          await savePurchase(t, me.id, { ...p, id: crypto.randomUUID(), price: i.price, currency: l.currency, shop: i.shop, brand: i.brand, boughtOn: f.boughtOn, listItemId: i.id, toPantry: false });
          spent += i.price;
        }
        if (f.toPantry) await addToPantry(t, me.id, { ...p, category: i.category });
        await t.run('update list_item set deleted_at = now() where id = $1', i.id);
      }
      await signal(t, l.householdId, 'food', me.id);
      return { items: items.length, spent, expenseSaved: l.may };
    });
  }

  @Put('purchases/:id') @Needs('money:write')
  purchase(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const p = parse(PurchaseInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await savePurchase(t, me.id, p); await signal(t, p.householdId, 'money', me.id); return { ok: true }; });
  }
  @Delete('purchases/:id') @Needs('money:write')
  dropPurchase(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { const p = await drop(t, 'purchase', id); await t.run('update expense set deleted_at = now() where purchase_id = $1', id); await signal(t, p.householdId, 'money', me.id); return { ok: true }; });
  }
  /** Prices this person and their homes have recorded, cheapest for each kg, litre or piece first. */
  @Get('prices') @Needs('money:see')
  prices(@Me() me: Me, @Query('q') q = '') {
    if (q.trim().length < 2) return [];
    return this.db.as(me.id, async (t) => (await t.all("select * from purchase where deleted_at is null and strpos(lower(name || ' ' || brand), lower($1)) > 0 order by bought_on desc limit 200", q.trim()))
      .map((p) => ({ ...p, each: unitPrice(p.price, p.quantity, p.unit) })).sort((a, b) => a.each.unit.localeCompare(b.each.unit) || a.each.price - b.each.price));
  }
  /** Often bought, and probably running out. */
  @Get('restock') @Needs('food:see')
  restock(@Me() me: Me, @Query() q: unknown) {
    const { household } = parse(Where, q);
    return this.db.as(me.id, async (t) => {
      const rows = await t.all(`select min(name) as name, count(*) as times, array_agg(distinct bought_on::text) as days, max(bought_on)::text as last from purchase where ${OURS} and bought_on > current_date - 400 group by lower(name) having count(*) >= 2 order by count(*) desc limit 40`, household ?? null);
      return rows.map((r) => { const gap = usualGap(r.days), dueOn = gap && new Date(Date.parse(r.last) + gap * 864e5).toISOString().slice(0, 10); return { name: r.name, times: r.times, last: r.last, everyDays: gap, dueOn, due: !!dueOn && dueOn <= new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10) }; });
    });
  }
}
