import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { busySpans, CheckInput, DoneInput, freeSlots, occurrences, overlaps, RangeQuery, SnoozeInput, type Span, TaskInput } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { Db, type Row, type Tx } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { queueTask } from './reminders.js';
import { earn, localDay } from './points.js';
import { signal } from './signals.js';

export const ONCE = '1970-01-01';
const DAY = 86_400_000;

/** Every visible item in a period, one row for each occurrence. */
export async function planItems(t: Tx, from: Date, to: Date) {
  const rows = await t.all(`select t.*, p.name as household_name from task t left join household p on p.id = t.household_id
    where t.deleted_at is null and t.starts_at < $2 and (t.repeat is not null or coalesce(t.ends_at, t.starts_at) >= $1)`, from, to);
  const done = await t.all<{ taskId: string; occursOn: string }>('select task_id, occurs_on from task_done where task_id = any($1)', rows.map((r) => r.id));
  const isDone = new Set(done.map((d) => `${d.taskId}:${d.occursOn}`));
  return rows.flatMap((r) => occurrences(r as any, from, to).map((o) => ({ ...r, startsAt: o.startsAt, endsAt: o.endsAt, day: o.day, done: isDone.has(`${r.id}:${r.repeat ? o.day : ONCE}`) } as Row)))
    .sort((a, b) => a.startsAt - b.startsAt);
}

async function busyOf(t: Tx, person: string, from: Date, to: Date, ignoreId?: string): Promise<Span[]> {
  if (ignoreId) return busySpans((await t.all('select * from task where owner_id = $1 and deleted_at is null and ends_at is not null and id <> $2', person, ignoreId)) as any, from, to);
  return busySpans((await t.all('select * from app.busy_items($1)', person)) as any, from, to);
}
export async function freeFor(t: Tx, person: string, minutes: number, from: Date, days: number, max = 5, ignoreId?: string) {
  const shape = await t.one('select * from app.day_shape($1)', person);
  if (!shape) return [];
  return freeSlots(shape as any, await busyOf(t, person, from, new Date(from.getTime() + (days + 1) * DAY), ignoreId), minutes, from, days, max);
}

@Controller()
export class PlanController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('plan') @Needs('plan:see')
  plan(@Me() me: Me, @Query() q: unknown) {
    const r = parse(RangeQuery, q);
    return this.db.as(me.id, async (t) => ({
      items: await planItems(t, new Date(r.from), new Date(r.to)),
      undated: await t.all(`select t.*, exists (select 1 from task_done d where d.task_id = t.id) as done from task t where t.deleted_at is null and t.starts_at is null
        and not exists (select 1 from task_done d where d.task_id = t.id and d.done_at < now() - interval '1 day') order by t.created_at`),
      overdue: await t.all(`select t.* from task t where t.owner_id = $1 and t.deleted_at is null and t.kind = 'task' and t.repeat is null and t.starts_at < $2 and t.starts_at < now() - (case when t.all_day then interval '1 day' else interval '0' end)
        and not exists (select 1 from task_done d where d.task_id = t.id) order by t.starts_at`, me.id, new Date(r.from)),
    }));
  }

  @Get('tasks/:id') @Needs('plan:see')
  get(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      const task = await t.one('select * from task where id = $1 and deleted_at is null', id);
      if (!task) throw new Fail('not_found');
      return { ...task, mine: task.ownerId === me.id, done: await t.all('select occurs_on, done_at from task_done where task_id = $1 order by occurs_on desc limit 60', id),
        reminders: await t.all('select id, minutes_before, style, critical from reminder where task_id = $1 order by minutes_before', id) };
    });
  }

  /** Creates or replaces. The app makes the ID, so sending the same change twice is safe. */
  @Put('tasks/:id') @Needs('plan:write')
  save(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { reminders, ...task } = parse(TaskInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => {
      const old = await t.one('select owner_id, household_id from task where id = $1', id);
      if (old && old.ownerId !== me.id) throw new Fail('forbidden');
      if (old) await t.update('task', id, { ...task, updatedAt: new Date(), deletedAt: null });
      else await t.insert('task', { ...task, ownerId: me.id });
      await t.run('delete from reminder where task_id = $1 and person_id = $2 and not (id = any($3))', id, me.id, reminders.map((r) => r.id));
      for (const r of reminders) {
        await t.run(`insert into reminder (id, person_id, task_id, minutes_before, style, critical) values ($1, $2, $3, $4, $5, $6)
          on conflict (id) do update set minutes_before = $4, style = $5, critical = $6`, r.id, me.id, id, r.minutesBefore, r.style, r.critical);
      }
      await queueTask(t, id);
      for (const h of new Set([old?.householdId, task.householdId])) await signal(t, h, 'plan', me.id);
      return { ok: true };
    });
  }

  @Delete('tasks/:id') @Needs('plan:write')
  remove(@Me() me: Me, @Param('id') id: string) { return this.setDeleted(me, id, new Date()); }
  @Post('tasks/:id/restore') @Needs('plan:write')
  restore(@Me() me: Me, @Param('id') id: string) { return this.setDeleted(me, id, null); }
  private setDeleted(me: Me, id: string, at: Date | null) {
    return this.db.as(me.id, async (t) => {
      const task = await t.one('select owner_id, household_id from task where id = $1', id);
      if (!task) throw new Fail('not_found');
      if (task.ownerId !== me.id) throw new Fail('forbidden');
      await t.run('update task set deleted_at = $2 where id = $1', id, at);
      await queueTask(t, id);
      await signal(t, task.householdId, 'plan', me.id);
      return { ok: true };
    });
  }

  @Put('tasks/:id/done') @Needs('plan:write')
  done(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(DoneInput, body);
    return this.db.as(me.id, async (t) => {
      const task = await t.one('select owner_id, household_id, repeat, starts_at, time_zone, kind, title from task where id = $1 and deleted_at is null', id);
      if (!task) throw new Fail('not_found');
      if (task.repeat && !d.day) throw new Fail('bad_request');
      const day = task.repeat ? d.day : ONCE;
      if (d.done) await t.insert('task_done', { taskId: id, occursOn: day, doneBy: me.id }, 'on conflict do nothing');
      else await t.run('delete from task_done where task_id = $1 and occurs_on = $2', id, day);
      if (task.ownerId === me.id) await queueTask(t, id);
      if (task.startsAt && task.kind !== 'event') await earn(t, me.id, `task:${id}:${day}`, task.title, d.done, task.repeat ? d.day! : localDay(task.startsAt, task.timeZone), task.timeZone);
      await signal(t, task.householdId, 'plan', me.id);
      return { ok: true };
    });
  }

  /** Clashes with a planned time, and free times that would suit instead. */
  @Post('plan/check') @Needs('plan:see')
  check(@Me() me: Me, @Body() body: unknown) {
    const c = parse(CheckInput, body);
    return this.db.as(me.id, async (t) => {
      const start = new Date(c.startsAt), end = new Date(c.endsAt);
      if (end <= start) throw new Fail('bad_request');
      const until = new Date(start.getTime() + (c.repeat ? 28 : 1) * DAY);
      const wanted = busySpans([{ startsAt: start, endsAt: end, timeZone: c.timeZone, repeat: c.repeat }], start, until);
      const mine = (await planItems(t, new Date(start.getTime() - DAY), until)).filter((i) => i.ownerId === me.id && i.id !== c.ignoreId && i.endsAt && !i.done);
      const seen = new Set<string>();
      const clashes = mine.filter((i) => wanted.some((w) => overlaps(w, { from: i.startsAt, to: i.endsAt })) && !seen.has(i.id) && seen.add(i.id))
        .map((i) => ({ id: i.id, title: i.title, startsAt: i.startsAt, endsAt: i.endsAt, isProtected: i.isProtected }));
      const from = new Date(Math.max(Date.now(), DateTime.fromJSDate(start, { zone: c.timeZone }).startOf('day').toMillis()));
      return { clashes, free: await freeFor(t, me.id, Math.round((end.getTime() - start.getTime()) / 60_000), from, 7, 4, c.ignoreId) };
    });
  }
  @Get('plan/free') @Needs('plan:see')
  free(@Me() me: Me, @Query('minutes') minutes: string, @Query('for') person?: string) {
    const m = Math.min(1440, Math.max(5, Number(minutes) || 60));
    return this.db.as(me.id, (t) => freeFor(t, person ?? me.id, m, new Date(), 7, 6));
  }

  @Get('plan/summary') @Needs('plan:see')
  summary(@Me() me: Me, @Query() q: unknown) {
    const r = parse(RangeQuery, q);
    return this.db.as(me.id, (t) => summarize(t, me.id, new Date(r.from), new Date(r.to)));
  }

  @Get('alerts') @Needs('own')
  alerts(@Me() me: Me) {
    return this.db.as(me.id, (t) => t.all("select id, type, title, body, link, state, planned_for, sent_at, read_at, style from alert where state in ('sent', 'missed', 'done') and planned_for > now() - interval '30 days' order by planned_for desc limit 300"));
  }
  /** What the phone should schedule by itself, so reminders still sound without a connection. */
  @Get('alerts/upcoming') @Needs('own')
  upcoming(@Me() me: Me) {
    return this.db.as(me.id, (t) => t.all("select id, title, body, link, fire_at, critical, sensitive, style from alert where state = 'waiting' order by fire_at limit 60"));
  }
  @Post('alerts/read') @Needs('own')
  read(@Me() me: Me) { return this.db.as(me.id, async (t) => { await t.run("update alert set read_at = now() where read_at is null and state <> 'waiting'"); return { ok: true }; }); }
  @Post('alerts/:id/snooze') @Needs('own')
  snooze(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { minutes } = parse(SnoozeInput, body);
    return this.db.as(me.id, async (t) => {
      if (!(await t.run("update alert set state = 'waiting', attempts = 0, sent_at = null, timed = true, fire_at = now() + make_interval(mins => $2) where id = $1", id, minutes))) throw new Fail('not_found');
      return { ok: true };
    });
  }
  @Post('alerts/:id/done') @Needs('own')
  alertDone(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      const a = await t.one("update alert set state = 'done', read_at = coalesce(read_at, now()) where id = $1 returning link", id);
      if (!a) throw new Fail('not_found');
      return { link: a.link };
    });
  }
}

export async function summarize(t: Tx, me: string, from: Date, to: Date) {
  const items = (await planItems(t, from, to)).filter((i) => i.ownerId === me);
  const tasks = items.filter((i) => i.kind !== 'event');
  const minutes = { work: 0, home: 0, personal: 0 };
  for (const i of items) if (i.endsAt) minutes[i.area as keyof typeof minutes] += (i.endsAt - i.startsAt) / 60_000;
  const jobs = await t.all('select done_at, effort from chore_job where assignee_id = $1 and due_at >= $2 and due_at < $3', me, from, to);
  return { tasks: { done: tasks.filter((i) => i.done).length, total: tasks.length }, chores: { done: jobs.filter((j) => j.doneAt).length, total: jobs.length }, minutes,
    open: tasks.filter((i) => !i.done).map((i) => ({ id: i.id, title: i.title, startsAt: i.startsAt, day: i.day })) };
}
