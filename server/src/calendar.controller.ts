import { Body, Controller, Get, Inject, Put, Query } from '@nestjs/common';
import { type CalendarEntry, DaysQuery, everyDay, occurrences, planJobs, RosterInput } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { Db, type Row, type Tx } from './db.js';
import { EXPORTERS } from './export.js';
import { Me, Needs, parse } from './http.js';
import { billDates } from './money.controller.js';
import { planItems } from './plan.controller.js';
import { unseal } from './records.controller.js';
import { HORIZON_DAYS } from './reminders.js';

EXPORTERS.roster = (t, me) => t.all('select day, name, starts, ends from roster_day where owner_id = $1 order by day', me);
const DAY = 86_400_000;

/** One calendar made from what is already in Lifeora. Nothing is copied, so a change anywhere shows here at once. */
@Controller()
export class CalendarController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('calendar') @Needs('plan:see')
  calendar(@Me() me: Me, @Query() q: unknown) {
    const f = parse(DaysQuery, q);
    return this.db.as(me.id, async (t) => {
      const p = (await t.one('select time_zone, modules, work from person where id = $1', me.id))!, zone = p.timeZone as string, on = (m: string) => (p.modules as string[]).includes(m);
      const agreed = new Set((await t.all('select distinct on (category) category, granted from consent where person_id = $1 order by category, id desc', me.id)).filter((c) => c.granted).map((c) => c.category as string));
      const from = DateTime.fromISO(f.from, { zone }).startOf('day').toJSDate(), to = DateTime.fromISO(f.to, { zone }).plus({ days: 1 }).startOf('day').toJSDate();
      const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toISODate()!, clock = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat('HH:mm');
      const homes = new Map((await t.all('select id, name from household')).map((h) => [h.id as string, h.name as string]));
      const all: CalendarEntry[] = [], add = (e: Omit<CalendarEntry, 'from' | 'to' | 'place'> & Partial<CalendarEntry>) => { if (e.day >= f.from && e.day <= f.to) all.push({ from: null, to: null, place: '', ...e }); };

      for (const i of await planItems(t, from, to)) {
        if (i.kind === 'task' || everyDay(i.repeat)) continue;
        const first = i.allDay ? i.day as string : day(i.startsAt), last = i.endsAt ? day(new Date(+i.endsAt - 1)) : first;
        // Something that lasts more than one day shows on each of them.
        for (let d = first < f.from ? f.from : first; d <= last && d <= f.to; d = DateTime.fromISO(d).plus({ days: 1 }).toISODate()!)
          add({ key: `s:${i.id}:${i.day}:${d}`, kind: 'schedule', day: d, title: i.title, from: i.allDay || d !== first ? null : clock(i.startsAt), to: i.allDay || !i.endsAt || first !== last && d !== last ? null : clock(i.endsAt), place: i.place, household: homes.get(i.householdId) ?? null, link: `/task/${i.id}?day=${i.day}` });
      }
      for (const r of await this.roster(t, me.id, f.from, f.to, p)) add({ key: `r:${r.day}`, kind: 'roster', day: r.day, title: r.name ?? '', off: r.off, from: r.start, to: r.end, link: `/roster?on=${r.day}` });
      if (on('money') || on('split')) {
        const bills = await t.all('select * from bill where deleted_at is null'), paid = new Set((await t.all('select bill_id, due_on from bill_paid where bill_id = any($1)', bills.map((b) => b.id))).map((x) => `${x.billId}:${x.dueOn}`));
        for (const b of bills) if (!everyDay(b.repeat)) for (const d of billDates(b, paid, f.from, f.to)) add({ key: `b:${b.id}:${d.dueOn}`, kind: 'bill', day: d.dueOn, title: b.title, amount: b.amount, currency: b.currency, done: d.paid, household: homes.get(b.householdId) ?? null, link: '/money/bills' });
      }
      if (on('chores')) for (const j of await this.chores(t, me.id, from, to)) add({ key: `c:${j.choreId}:${+j.dueAt}:${j.step}`, kind: 'chore', day: day(j.dueAt), title: j.title, step: j.stepName, from: clock(j.dueAt), done: !!j.doneAt, household: homes.get(j.householdId) ?? null, link: j.householdId ? '/home/chores' : '/chores' });
      for (const r of await this.records(t, me.id, from, to, zone, agreed, on)) add(r);
      const at = (e: CalendarEntry) => `${e.day} ${e.from ?? '00:00'}`;
      return { entries: all.sort((a, b) => at(a).localeCompare(at(b)) || a.title.localeCompare(b.title)) };
    });
  }

  /** My own turns. The near ones are real jobs, with any swaps; later ones follow the plan of who comes next. */
  private async chores(t: Tx, me: string, from: Date, to: Date): Promise<Row[]> {
    const chores = (await t.all('select * from chore where deleted_at is null')).filter((c) => !everyDay(c.repeat)), of = new Map(chores.map((c) => [c.id, c]));
    const real = (await t.all('select * from chore_job where due_at >= $1 and due_at < $2', from, to)).filter((j) => of.has(j.choreId)).map((j) => ({ ...j, title: of.get(j.choreId)!.title } as Row));
    const known = new Set(real.map((j) => `${j.choreId}:${+j.dueAt}:${j.step}`)), later = new Date(Math.max(+from, Date.now() + (HORIZON_DAYS - 1) * DAY));
    const next = later < to ? chores.flatMap((c) => planJobs(c as any, later, to).map((j) => ({ ...j, choreId: c.id, householdId: c.householdId, title: c.title, assigneeId: j.assigneeId ?? (c.householdId ? null : c.ownerId) } as Row))).filter((j) => j.dueAt < to && !known.has(`${j.choreId}:${+j.dueAt}:${j.step}`)) : [];
    return [...real, ...next].filter((j) => j.assigneeId === me);
  }

  /** Birthdays, events and calls, check-ups, and the dates of children this person cares for. */
  private async records(t: Tx, me: string, from: Date, to: Date, zone: string, agreed: Set<string>, on: (m: string) => boolean) {
    const kinds = [...(on('people') ? ['occasion', 'invitation', 'followUp'] : []), ...(on('pregnancy') && agreed.has('pregnancy') ? ['checkup', 'pregnancy'] : []), ...(on('children') && agreed.has('children') ? ['vaccination', 'childActivity'] : [])], out: (Omit<CalendarEntry, 'from' | 'to' | 'place'> & Partial<CalendarEntry>)[] = [];
    if (!kinds.length) return out;
    const rows = (await t.all('select * from record where kind = any($1) and deleted_at is null and (owner_id = $2 or child_id is not null)', kinds, me)).map(unseal);
    const names = new Map(rows.some((r) => r.childId) ? (await t.all('select * from child')).map((c) => [c.id, unseal(c).data.name as string]) : []);
    const pregnancies = rows.filter((r) => r.kind === 'pregnancy' && r.ownerId === me), ended = pregnancies.length > 0 && pregnancies.every((r) => r.data.stage === 'ended');
    const clock = (d: Date) => DateTime.fromJSDate(new Date(d), { zone }).toFormat('HH:mm');
    for (const r of rows) {
      const d = r.data, base = { kind: 'event' as const, title: (d.title ?? d.name) as string, place: (d.place ?? '') as string, link: `/record?kind=${r.kind}&id=${r.id}${r.childId ? `&child=${r.childId}` : ''}` };
      if (r.kind === 'occasion') {
        for (let y = DateTime.fromJSDate(from, { zone }).year; y <= DateTime.fromJSDate(to, { zone }).year; y++) {
          const day = DateTime.fromObject({ year: y, month: d.month, day: Math.min(d.dayOfMonth, DateTime.fromObject({ year: y, month: d.month }).daysInMonth!) }).toISODate()!;
          out.push({ ...base, key: `o:${r.id}:${y}`, day });
        }
      } else if (r.kind === 'followUp' || r.kind === 'childActivity') {
        if (d.done || everyDay(d.repeat)) continue;
        for (const o of occurrences({ startsAt: DateTime.fromISO(`${r.day}T${d.time}`, { zone }).toJSDate(), timeZone: zone, repeat: d.repeat ?? null }, from, to))
          out.push({ ...base, key: `o:${r.id}:${o.day}`, day: o.day, from: d.time, to: d.pickup && d.pickup > d.time ? d.pickup : null, ...(r.childId && { title: `${names.get(r.childId) ?? ''}: ${base.title}`.replace(/^: /, ''), sensitive: true }) });
      } else if (r.kind === 'invitation' && d.reply !== 'no') out.push({ ...base, key: `o:${r.id}`, day: r.day, from: r.at ? clock(r.at) : d.time ?? null });
      else if (r.kind === 'checkup' && !ended) out.push({ ...base, key: `o:${r.id}`, day: r.day, from: r.at ? clock(r.at) : null, sensitive: true });
      else if (r.kind === 'vaccination' && !d.given) out.push({ ...base, title: `${names.get(r.childId) ?? ''}: ${base.title}`.replace(/^: /, ''), key: `o:${r.id}`, day: r.day, from: r.at ? clock(r.at) : null, sensitive: true });
    }
    return out;
  }

  /** The days the person set. Someone with permanent hours gets their usual days without typing them. */
  private async roster(t: Tx, me: string, from: string, to: string, p: Row) {
    const set = new Map((await t.all('select * from roster_day where owner_id = $1 and day between $2 and $3', me, from, to)).map((r) => [r.day as string, r])), w = p.work ?? {}, now = DateTime.now().setZone(p.timeZone).toISODate()!, out: { day: string; name: string | null; start: string | null; end: string | null; off: boolean; usual: boolean }[] = [];
    for (let d = DateTime.fromISO(from); d.toISODate()! <= to; d = d.plus({ days: 1 })) {
      const day = d.toISODate()!, r = set.get(day);
      // New shift times count from today. Days that have passed keep the times they had.
      const s = r?.name && day >= now ? w.shifts?.find((x: Row) => x.name === r.name) : null;
      if (r) out.push({ day, name: r.name, start: s?.start ?? r.starts, end: s?.end ?? r.ends, off: !r.name, usual: false });
      else if (w.hours === 'permanent' && w.start && w.end && w.days?.includes(d.weekday)) out.push({ day, name: null, start: w.start, end: w.end, off: false, usual: true });
    }
    return out;
  }
  @Get('roster') @Needs('plan:see')
  readRoster(@Me() me: Me, @Query() q: unknown) {
    const f = parse(DaysQuery, q);
    return this.db.as(me.id, async (t) => this.roster(t, me.id, f.from, f.to, (await t.one('select work, time_zone from person where id = $1', me.id))!));
  }
  @Put('roster') @Needs('plan:write')
  saveRoster(@Me() me: Me, @Body() body: unknown) {
    const { days } = parse(RosterInput, body);
    return this.db.as(me.id, async (t) => {
      for (const { day, shift } of days) {
        if (shift === null) await t.run('delete from roster_day where owner_id = $1 and day = $2', me.id, day);
        else { const s = shift === 'off' ? null : shift; await t.run('insert into roster_day (owner_id, day, name, starts, ends) values ($1, $2, $3, $4, $5) on conflict (owner_id, day) do update set name = $3, starts = $4, ends = $5', me.id, day, s?.name ?? null, s?.start ?? null, s?.end ?? null); }
      }
      return { ok: true };
    });
  }
}
