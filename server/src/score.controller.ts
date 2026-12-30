import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { bedtime, dayScore, type DayFacts, occurrences, SCREEN_LIMIT, sleepAim, sleepScore, sleptMinutes, STEP_GOAL } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { member } from './households.controller.js';
import { Fail, Me, Needs, parse } from './http.js';
import { unseal } from './records.controller.js';

const count = (rows: Row[], day: string) => { const r = rows.find((x) => x.day === day); return r ? { done: Number(r.done), planned: Number(r.planned) } : undefined; };
const chores = (where: string) => `select (due_at at time zone $2)::date::text as day, count(*)::int as planned, count(done_at)::int as done from chore_job where ${where} and (due_at at time zone $2)::date between $3 and $4 and due_at <= now() + interval '1 day' group by 1`;
const latest = (rows: Row[], kind: string, day?: string): any => rows.filter((r) => r.kind === kind && (!day || r.day === day)).sort((a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt)[0]?.data;

@Controller()
export class ScoreController {
  constructor(@Inject(Db) private readonly db: Db) {}

  /** Each day's score with what it was made from. Only the person can see it, because it includes health. */
  @Get('score') @Needs('records:see')
  score(@Me() me: Me, @Query() q: unknown) {
    const f = parse(z.object({ from: z.iso.date(), to: z.iso.date() }), q);
    if (Date.parse(f.to) < Date.parse(f.from) || Date.parse(f.to) - Date.parse(f.from) > 62 * 864e5) throw new Fail('bad_request');
    return this.db.as(me.id, async (t) => {
      const p = (await t.one('select time_zone from person where id = $1', me.id))!;
      const tasks = await this.tasks(t, me.id, p.timeZone, f.from, f.to);
      const jobs = await t.all(chores('assignee_id = $1'), me.id, p.timeZone, f.from, f.to);
      const meals = await t.all('select day::text, count(*)::int as planned, count(cooked_at)::int as done from meal where deleted_at is null and day between $2 and $3 and day <= current_date and (owner_id = $1 or $1 = any(eaters)) group by 1', me.id, f.from, f.to);
      const recs = (await t.all(`select * from record where owner_id = $1 and child_id is null and deleted_at is null and ((day between $2 and $3 and kind = any($4)) or kind = any($5))`, me.id, f.from, f.to,
        ['sleep', 'steps', 'activity', 'workoutDone', 'water', 'screenTime', 'dayCheck'], ['work', 'stepGoal', 'screenGoal', 'waterGoal'])).map(unseal);
      const work = latest(recs, 'work'), age = work?.age ?? 35;
      const days = [];
      for (let d = DateTime.fromISO(f.from, { zone: 'utc' }); d.toISODate()! <= f.to; d = d.plus({ days: 1 })) {
        const day = d.toISODate()!, before = d.minus({ days: 1 }).toISODate()!, mine = recs.filter((r) => r.day === day);
        const night = latest(mine, 'sleep'), steps = latest(mine, 'steps'), screen = latest(mine, 'screenTime'), water = mine.filter((r) => r.kind === 'water').reduce((s, r) => s + r.data.ml, 0);
        const load = latest(recs, 'dayCheck', before) ?? work ?? null, aim = sleepAim(age, load), goal = latest(recs, 'screenGoal'), waterGoal = latest(recs, 'waterGoal')?.ml;
        const active = mine.filter((r) => r.kind === 'activity' || r.kind === 'workoutDone').reduce((s, r) => s + r.data.minutes, 0);
        const facts: DayFacts = { tasks: count(tasks, day), chores: count(jobs, day), meals: count(meals, day), ...(steps && { steps: { count: steps.count, goal: latest(recs, 'stepGoal')?.steps ?? STEP_GOAL } }), ...(active && { activeMinutes: active }),
          ...(night && { sleep: sleepScore(night, aim) }), ...(screen && goal?.on !== false && { screen: { minutes: screen.minutes, limit: goal?.minutes ?? SCREEN_LIMIT } }), ...(water && waterGoal && { water: { ml: water, goal: waterGoal } }) };
        days.push({ day, ...dayScore(facts), facts, sleep: { ...aim, slept: night ? sleptMinutes(night) : null } });
      }
      const scored = days.filter((d) => d.total !== null);
      return { days, average: scored.length ? Math.round(scored.reduce((s, d) => s + d.total!, 0) / scored.length) : null };
    });
  }
  private async tasks(t: Tx, me: string, zone: string, from: string, to: string) {
    const a = DateTime.fromISO(from, { zone }).toJSDate(), b = DateTime.fromISO(to, { zone }).plus({ days: 1 }).toJSDate();
    const rows = await t.all("select * from task where owner_id = $1 and kind <> 'event' and deleted_at is null and starts_at is not null and starts_at < $2", me, b);
    const done = new Set((await t.all('select task_id, occurs_on from task_done where task_id = any($1)', rows.map((r) => r.id))).map((d) => `${d.taskId}:${d.occursOn}`));
    const by = new Map<string, Row>();
    for (const r of rows) for (const o of occurrences(r as any, a, b)) {
      const day = DateTime.fromJSDate(o.startsAt).setZone(zone).toISODate()!, x = by.get(day) ?? { day, done: 0, planned: 0 };
      x.planned++; if (done.has(`${r.id}:${r.repeat ? o.day : '1970-01-01'}`)) x.done++;
      by.set(day, x);
    }
    return [...by.values()];
  }

  /** The Lifeora score: one up for each thing finished on its day, one down for each missed, never below zero. Nobody else can see it. */
  @Get('points') @Needs('own')
  points(@Me() me: Me) {
    return this.db.as(me.id, async (t) => ({
      score: (await t.one('select coalesce(sum(amount), 0)::int - least(0, coalesce(min(run), 0))::int as score from (select amount, sum(amount) over (order by at, key) as run from point where person_id = $1) x', me.id))!.score,
      recent: await t.all('select amount, title, at from point where person_id = $1 order by at desc, key limit 50', me.id),
    }));
  }

  /** Tonight's sleep aim, from the person's job and how demanding today was. */
  @Get('sleep-plan') @Needs('records:see')
  plan(@Me() me: Me, @Query() q: unknown) {
    const { day } = parse(z.object({ day: z.iso.date() }), q);
    return this.db.as(me.id, async (t) => {
      const p = (await t.one('select wake_at from person where id = $1', me.id))!;
      const recs = (await t.all("select * from record where owner_id = $1 and deleted_at is null and (kind = 'work' or (kind = 'dayCheck' and day = $2))", me.id, day)).map(unseal);
      const work = latest(recs, 'work'), today = latest(recs, 'dayCheck'), aim = sleepAim(work?.age ?? 35, today ?? work);
      return { ...aim, basedOn: today ? 'today' : work ? 'work' : 'age', wakeBy: p.wakeAt, bedtime: bedtime(p.wakeAt, aim.aim), drives: work?.drives ?? false };
    });
  }

  /** A home's score uses only shared chores and meals. Nobody's health, sleep or screen time is in it. */
  @Get('households/:id/score') @Needs('household:see')
  home(@Me() me: Me, @Param('id') id: string, @Query() q: unknown) {
    const f = parse(z.object({ from: z.iso.date(), to: z.iso.date() }), q);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      const zone = (await t.one('select time_zone from person where id = $1', me.id))!.timeZone;
      const sum = (rows: Row[]) => rows.reduce<{ done: number; planned: number }>((s, r) => ({ done: s.done + r.done, planned: s.planned + r.planned }), { done: 0, planned: 0 });
      const c = sum(await t.all(chores('household_id = $1'), id, zone, f.from, f.to));
      const m = sum(await t.all('select count(*)::int as planned, count(cooked_at)::int as done from meal where household_id = $1 and deleted_at is null and day between $2 and $3 and day <= current_date', id, f.from, f.to));
      return { ...dayScore({ chores: c, meals: m }), chores: c, meals: m };
    });
  }
}
