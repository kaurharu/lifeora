import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ChoreInput, CHORE_TEMPLATES, DoneInput, ExchangeInput, planJobs, RangeQuery } from '@lifeora/shared';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { member } from './households.controller.js';
import { Fail, Me, Needs, parse } from './http.js';
import { freeFor } from './plan.controller.js';
import { HORIZON_DAYS, unqueue } from './reminders.js';
import { earn, localDay } from './points.js';
import { signal } from './signals.js';

const DAY = 86_400_000;
export async function makeJobs(t: Tx, c: Row, from: Date, now = new Date()) {
  for (const j of planJobs(c as any, from, new Date(now.getTime() + HORIZON_DAYS * DAY))) {
    await t.insert('chore_job', { ...j, choreId: c.id, householdId: c.householdId, ownerId: c.householdId ? null : c.ownerId, assigneeId: j.assigneeId ?? (c.householdId ? null : c.ownerId) }, 'on conflict (chore_id, due_at, step) do nothing');
  }
}

@Controller()
export class ChoresController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('chores/templates') @Needs('own') templates() { return CHORE_TEMPLATES; }

  @Get('chores') @Needs('chores:see')
  list(@Me() me: Me, @Query('household') h?: string) {
    return this.db.as(me.id, (t) => h ? t.all('select * from chore where household_id = $1 and deleted_at is null order by title', h)
      : t.all('select * from chore where household_id is null and deleted_at is null order by title'));
  }

  @Put('chores/:id') @Needs('chores:assign')
  save(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const c = parse(ChoreInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => {
      const people = new Set([...c.assignees, ...c.steps.flatMap((s) => s.assignee ?? [])]);
      if (c.householdId) {
        await member(t, c.householdId);
        const names = new Set((await t.all('select person_id from app.co_members($1)', c.householdId)).map((m) => m.personId));
        if ([...people].some((p) => !names.has(p))) throw new Fail('not_a_member');
      } else if ([...people].some((p) => p !== me.id)) throw new Fail('not_a_member');
      const old = await t.one('select household_id from chore where id = $1', id);
      if (old && old.householdId !== c.householdId) throw new Fail('conflict');
      const row = { ...c, steps: JSON.stringify(c.steps) };
      if (old) { if (!(await t.update('chore', id, { ...row, deletedAt: null }))) throw new Fail('forbidden'); }
      else await t.insert('chore', { ...row, ownerId: me.id });
      // Finished jobs are history and stay as they were.
      await t.run('delete from chore_job where chore_id = $1 and done_at is null and due_at >= now()', id);
      const from = old ? new Date() : new Date(c.startsAt);
      await makeJobs(t, { ...c, ownerId: me.id, startsAt: new Date(c.startsAt) }, from);
      if (c.householdId) for (const p of people) if (p !== me.id) await t.run('select app.tell($1, $2, $3, $4, $5, $6)', p, 'chores', c.title, 'chore_assigned', `/chores`, `assigned:${id}:${Date.now()}`);
      await signal(t, c.householdId, 'chores', me.id);
      return { ok: true };
    });
  }
  @Delete('chores/:id') @Needs('chores:assign')
  remove(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      const c = await t.one('select household_id from chore where id = $1', id);
      if (!c) throw new Fail('not_found');
      if (!(await t.run('update chore set deleted_at = now() where id = $1', id))) throw new Fail('forbidden');
      await t.run('delete from chore_job where chore_id = $1 and done_at is null', id);
      await signal(t, c.householdId, 'chores', me.id);
      return { ok: true };
    });
  }

  @Get('jobs') @Needs('chores:see')
  jobs(@Me() me: Me, @Query() q: any) {
    const r = parse(RangeQuery, q);
    return this.db.as(me.id, (t) => t.all(`select j.*, c.title, c.room, c.kind from chore_job j join chore c on c.id = j.chore_id
      where (($1::uuid is null and (j.assignee_id = $4 or j.owner_id = $4)) or j.household_id = $1)
        and ((j.due_at >= $2 and j.due_at < $3) or (j.done_at is null and j.due_at < $3 and j.due_at > now() - interval '30 days')) and (c.deleted_at is null or j.done_at is not null)
      order by j.due_at, j.step`, q.household || null, new Date(r.from), new Date(r.to), me.id));
  }
  @Put('jobs/:id/done') @Needs('chores:own')
  done(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const d = parse(DoneInput, body);
    return this.db.as(me.id, async (t) => {
      const j = await t.one('select j.household_id, j.due_at, c.title, c.time_zone from chore_job j join chore c on c.id = j.chore_id where j.id = $1', id);
      if (!j) throw new Fail('not_found');
      if (!(await t.run('update chore_job set done_at = $2, done_by = $3::uuid, assignee_id = coalesce(assignee_id, $3::uuid) where id = $1', id, d.done ? new Date() : null, d.done ? me.id : null))) throw new Fail('forbidden');
      await unqueue(t, me.id, `job:${id}`);
      await earn(t, me.id, `job:${id}`, j.title, d.done, localDay(j.dueAt, j.timeZone), j.timeZone);
      await signal(t, j.householdId, 'chores', me.id);
      return { ok: true };
    });
  }
  @Put('jobs/:id/assignee') @Needs('chores:assign')
  assign(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { personId } = parse(z.strictObject({ personId: z.uuid().nullable() }), body);
    return this.db.as(me.id, async (t) => {
      const j = await t.one('select household_id, app.can_assign(household_id) as may from chore_job where id = $1', id);
      if (!j) throw new Fail('not_found');
      if (!j.may) throw new Fail('forbidden');
      if (personId && !(await t.one('select 1 from app.co_members($1) where person_id = $2', j.householdId, personId))) throw new Fail('not_a_member');
      await t.run('update chore_job set assignee_id = $2 where id = $1 and done_at is null', id, personId);
      await signal(t, j.householdId, 'chores', me.id);
      return { ok: true };
    });
  }
  /** Free times for whoever does the chore. Says only when, never what else they have planned. */
  @Get('chores/times') @Needs('chores:see')
  times(@Me() me: Me, @Query('person') person: string, @Query('minutes') minutes: string) {
    return this.db.as(me.id, (t) => freeFor(t, person || me.id, Math.min(480, Math.max(10, Number(minutes) || 30)), new Date(), 7, 4));
  }

  @Post('jobs/:id/exchange') @Needs('chores:own')
  ask(@Me() me: Me, @Param('id') jobId: string, @Body() body: unknown) {
    const x = parse(ExchangeInput, body);
    return this.db.as(me.id, async (t) => {
      const j = await t.one('select j.household_id, c.title from chore_job j join chore c on c.id = j.chore_id where j.id = $1', jobId);
      if (!j?.householdId) throw new Fail('not_found');
      if (!(await t.one('select 1 from app.co_members($1) where person_id = $2', j.householdId, x.toId))) throw new Fail('not_a_member');
      if (x.inReturnJobId && !(await t.one('select 1 from chore_job where id = $1 and household_id = $2 and assignee_id = $3 and done_at is null', x.inReturnJobId, j.householdId, x.toId))) throw new Fail('bad_request');
      await t.insert('exchange', { ...x, jobId, householdId: j.householdId, fromId: me.id });
      await t.run('select app.tell($1, $2, $3, $4, $5, $6)', x.toId, 'chores', j.title, 'exchange_asked', '/exchanges', `exchange:${x.id}`);
      await signal(t, j.householdId, 'chores', me.id);
      return { ok: true };
    });
  }
  @Get('exchanges') @Needs('chores:see')
  exchanges(@Me() me: Me) {
    return this.db.as(me.id, (t) => t.all(`select x.*, c.title, j.due_at, rc.title as in_return_title, rj.due_at as in_return_due_at from exchange x
      join chore_job j on j.id = x.job_id join chore c on c.id = j.chore_id left join chore_job rj on rj.id = x.in_return_job_id left join chore rc on rc.id = rj.chore_id
      where x.state = 'open' and $1 in (x.from_id, x.to_id) order by x.created_at`, me.id));
  }
  @Post('exchanges/:id/answer') @Needs('chores:own')
  answer(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { accept } = parse(z.strictObject({ accept: z.boolean() }), body);
    return this.db.as(me.id, async (t) => {
      const x = await t.one('select x.*, c.title from exchange x join chore_job j on j.id = x.job_id join chore c on c.id = j.chore_id where x.id = $1', id);
      if (!x) throw new Fail('not_found');
      await t.run('select app.answer_exchange($1, $2)', id, accept);
      if (x.fromId !== me.id) await t.run('select app.tell($1, $2, $3, $4, $5, $6)', x.fromId, 'chores', x.title, accept ? 'exchange_accepted' : 'exchange_declined', '/chores', `answer:${id}`);
      await signal(t, x.householdId, 'chores', me.id);
      return { ok: true };
    });
  }

  @Get('households/:id/dashboard') @Needs('household:see')
  dashboard(@Me() me: Me, @Param('id') id: string, @Query() q: unknown) {
    const r = parse(RangeQuery, q);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      const jobs = await t.all(`select j.id, j.chore_id, j.due_at, j.step_name, j.assignee_id, j.done_at, j.done_by, j.effort, c.title, c.room from chore_job j join chore c on c.id = j.chore_id
        where j.household_id = $1 and j.due_at < $2 and j.due_at > now() - interval '30 days' and c.deleted_at is null order by j.due_at`, id, new Date(r.to));
      const from = new Date(r.from), day = new Date(from.getTime() + DAY);
      return { overdue: jobs.filter((j) => !j.doneAt && j.dueAt < from), today: jobs.filter((j) => j.dueAt >= from && j.dueAt < day), upcoming: jobs.filter((j) => j.dueAt >= day && !j.doneAt),
        recent: jobs.filter((j) => j.doneAt).sort((a, b) => b.doneAt - a.doneAt).slice(0, 10),
        members: await t.all('select * from app.co_members($1)', id), notes: await t.all('select * from household_note where household_id = $1 order by created_at desc limit 20', id) };
    });
  }
  /** Shares of the work by number and effort. Listed by name, never ranked. */
  @Get('households/:id/workload') @Needs('household:see')
  workload(@Me() me: Me, @Param('id') id: string, @Query() q: unknown) {
    const r = parse(RangeQuery, q);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      return t.all(`select m.person_id, m.name, count(j.id) filter (where j.assignee_id = m.person_id) as assigned, count(j.id) filter (where j.done_by = m.person_id) as done,
          coalesce(sum(j.effort) filter (where j.done_by = m.person_id), 0)::float8 as effort
        from app.co_members($1) m left join chore_job j on j.household_id = $1 and j.due_at >= $2 and j.due_at < $3 and m.person_id in (j.assignee_id, j.done_by)
        group by 1, 2 order by m.name`, id, new Date(r.from), new Date(r.to));
    });
  }
}
