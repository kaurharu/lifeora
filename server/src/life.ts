import { bedtime, occurrences, sleepAim } from '@lifeora/shared';
import { DateTime } from 'luxon';
import type { Row, Tx } from './db.js';
import { REFILLS } from './delivery.js';
import { EXPORTERS } from './export.js';
import { queueOnce } from './reminders.js';
import { unseal } from './records.controller.js';

const owned = (table: string) => (t: Tx, me: string) => t.all(`select * from ${table} where owner_id = $1`, me);
for (const x of ['recipe', 'meal', 'pantry_item', 'shopping_list', 'purchase', 'expense', 'budget', 'bill', 'receipt']) EXPORTERS[x] = owned(x);
EXPORTERS.settlements = (t, me) => t.all('select * from settlement where $1 in (from_id, to_id)', me);
EXPORTERS.records = async (t, me) => (await t.all('select * from record where owner_id = $1', me)).map(unseal);
EXPORTERS.children = async (t, me) => (await t.all('select * from child where owner_id = $1', me)).map(unseal);
EXPORTERS.points = (t, me) => t.all('select title, amount, at from point where person_id = $1 order by at', me);
EXPORTERS.chat = (t, me) => t.all('select household_id, body, card, created_at from chat_message where author_id = $1 and deleted_at is null', me);
EXPORTERS.shares = (t, me) => t.all('select * from record_share where owner_id = $1', me);

const zoned = (day: string, time: string, zone: string) => DateTime.fromISO(`${day}T${time}`, { zone }).toJSDate();
const DAYS = 14;

/** Bills and food that is about to expire. */
REFILLS.push(async (t, now) => {
  const people = new Map((await t.all('select id, time_zone from person where closed_at is null')).map((p) => [p.id, p.timeZone as string]));
  const today = now.toISOString().slice(0, 10), far = new Date(+now + 75 * 864e5);
  const paid = new Set((await t.all('select bill_id, due_on from bill_paid where due_on >= $1', new Date(+now - 90 * 864e5))).map((p) => `${p.billId}:${p.dueOn}`));
  const live = new Set<string>();
  for (const b of await t.all('select * from bill where deleted_at is null and owner_id is not null')) {
    const zone = people.get(b.ownerId); if (!zone) continue;
    for (const o of occurrences({ startsAt: new Date(`${b.dueOn}T00:00:00Z`), timeZone: 'UTC', repeat: b.repeat }, new Date(`${today}T00:00:00Z`), far)) {
      if (paid.has(`${b.id}:${o.day}`)) continue;
      for (const n of new Set([b.remindDays, 0])) {
        const at = zoned(DateTime.fromISO(o.day).minus({ days: n }).toISODate()!, '09:00', zone), key = `bill:${b.id}:${o.day}:${n}`;
        if (at <= now || +at > +now + DAYS * 864e5) continue;
        live.add(key); await queueOnce(t, { personId: b.ownerId, type: 'bills', title: b.title, body: n ? 'bill_due' : 'bill_today', link: '/money/bills', key, at });
      }
    }
  }
  for (const p of await t.all('select * from pantry_item where deleted_at is null and quantity > 0 and owner_id is not null and expires_on >= $1', today)) {
    const zone = people.get(p.ownerId); if (!zone) continue;
    for (const n of new Set([p.remindDays, 0])) {
      const at = zoned(DateTime.fromISO(p.expiresOn).minus({ days: n }).toISODate()!, '09:00', zone), key = `food:${p.id}:${p.expiresOn}:${n}`;
      if (at <= now || +at > +now + DAYS * 864e5) continue;
      live.add(key); await queueOnce(t, { personId: p.ownerId, type: 'groceries', title: p.name, body: n ? 'expiring' : 'expired', link: '/food/pantry', key, at });
    }
  }
  await t.run("delete from alert where state = 'waiting' and (starts_with(dedupe_key, 'bill:') or starts_with(dedupe_key, 'food:')) and not dedupe_key = any($1)", [...live]);
});

/** Medicines, workouts, birthdays, appointments and children's activities. Wording on a locked screen stays neutral. */
REFILLS.push(async (t, now) => {
  const kinds = ['medicine', 'workoutPlan', 'occasion', 'followUp', 'invitation', 'checkup', 'vaccination', 'childActivity', 'providerReminder', 'pregnancy', 'work', 'dayCheck', 'dose', 'certificate'];
  const rows = (await t.all('select r.*, p.time_zone, p.wake_at, p.closed_at from record r join person p on p.id = r.owner_id where r.deleted_at is null and p.closed_at is null and r.kind = any($1) and (r.kind not in (\'dose\', \'dayCheck\') or r.day >= $2)', kinds, new Date(+now - 2 * 864e5))).map(unseal);
  const carers = await t.all('select child_id, person_id from child_access');
  const live = new Set<string>(), until = new Date(+now + DAYS * 864e5);
  const add = async (r: Row, personId: string, key: string, at: Date, a: { type: any; title: string; body?: string; link: string; sensitive?: boolean; critical?: boolean; style?: string }) => {
    if (at <= now || at > until) return;
    const k = `rec:${r.id}:${key}`; live.add(k); await queueOnce(t, { personId, key: k, at, timed: true, body: 'reminder', ...a });
  };
  for (const r of rows) {
    const d = r.data, zone = r.timeZone, first = DateTime.fromJSDate(now, { zone });
    const taken = new Set(rows.filter((x) => x.kind === 'dose' && x.data.medicineId === r.id).map((x) => `${x.day}:${x.data.time}`));
    const ended = rows.some((x) => x.ownerId === r.ownerId && x.kind === 'pregnancy' && x.data.stage === 'ended') && !rows.some((x) => x.ownerId === r.ownerId && x.kind === 'pregnancy' && x.data.stage !== 'ended');
    if (['medicine', 'workoutPlan', 'providerReminder'].includes(r.kind)) {
      if (r.kind === 'providerReminder' && ended) continue;
      for (let n = 0; n < DAYS; n++) {
        const day = first.plus({ days: n }), iso = day.toISODate()!;
        if (iso < r.day || d.until && iso > d.until || d.days?.length && !d.days.includes(day.weekday)) continue;
        for (const time of d.times ?? [d.at]) if (!taken.has(`${iso}:${time}`))
          await add(r, r.ownerId, `${iso}:${time}`, zoned(iso, time, zone), { type: r.kind === 'providerReminder' ? 'pregnancy' : 'wellness', title: d.name ?? d.title ?? d.text, link: r.kind === 'workoutPlan' ? '/health/workouts' : r.kind === 'medicine' ? '/health/medicines' : '/pregnancy', sensitive: true, critical: r.kind === 'medicine' && d.critical, style: r.kind === 'workoutPlan' && d.alarm ? 'alarm' : undefined });
      }
    } else if (r.kind === 'occasion') {
      for (const year of [first.year, first.year + 1]) {
        const day = DateTime.fromObject({ year, month: d.month, day: Math.min(d.dayOfMonth, DateTime.fromObject({ year, month: d.month }).daysInMonth!) }, { zone });
        for (const n of new Set([d.leadDays, 0])) await add(r, r.ownerId, `${year}:${n}`, zoned(day.minus({ days: n }).toISODate()!, '09:00', zone), { type: 'people', title: d.title, body: 'occasion', link: '/people' });
      }
    } else if (r.kind === 'followUp' || r.kind === 'childActivity') {
      if (d.done) continue;
      for (const o of occurrences({ startsAt: zoned(r.day, d.time, zone), timeZone: zone, repeat: d.repeat ?? null }, now, until))
        for (const who of r.childId ? [r.ownerId, ...carers.filter((c) => c.childId === r.childId).map((c) => c.personId)] : [r.ownerId])
          await add(r, who, `${o.day}:${who}`, new Date(+o.startsAt - (r.childId ? 30 : 0) * 60_000), { type: r.childId ? 'children' : 'people', title: d.title, link: r.childId ? '/children' : '/people', sensitive: !!r.childId });
    } else if (r.kind === 'invitation' || r.kind === 'checkup' || r.kind === 'vaccination' && !d.given) {
      if (d.reply === 'no' || r.kind === 'checkup' && ended) continue;
      const type = r.kind === 'invitation' ? 'people' : r.kind === 'checkup' ? 'pregnancy' : 'children';
      const body = { type, title: d.title ?? d.name, link: r.kind === 'invitation' ? '/people' : r.kind === 'checkup' ? '/pregnancy' : '/children', sensitive: r.kind !== 'invitation' };
      await add(r, r.ownerId, 'before', DateTime.fromJSDate(zoned(r.day, '18:00', zone), { zone }).minus({ days: 1 }).toJSDate(), body);
      if (r.at) await add(r, r.ownerId, 'soon', new Date(+new Date(r.at) - 60 * 60_000), body);
    } else if (r.kind === 'certificate' && d.expiresOn) {
      for (const n of [30, 7]) await add(r, r.ownerId, `${d.expiresOn}:${n}`, zoned(DateTime.fromISO(d.expiresOn).minus({ days: n }).toISODate()!, '09:00', zone), { type: 'people', title: d.name, body: 'occasion', link: '/growth' });
    } else if (r.kind === 'work') {
      const check = rows.filter((x) => x.kind === 'dayCheck' && x.ownerId === r.ownerId).sort((a, b) => b.day.localeCompare(a.day))[0];
      for (const n of [0, 1]) {
        const day = first.plus({ days: n }).toISODate()!, load = check?.day === day ? check.data : d, bed = bedtime(r.wakeAt, sleepAim(d.age ?? 35, load).aim);
        await add(r, r.ownerId, `bed:${day}`, new Date(+zoned(day, bed, zone) - 30 * 60_000), { type: 'wellness', title: 'Lifeora', body: 'bedtime', link: '/health/sleep' });
        const [h, m] = bed.split(':').map(Number), ask = (h! * 60 + m! + 1440 - 120) % 1440;
        if (check?.day !== day) await add(r, r.ownerId, `check:${day}`, zoned(day, `${String(Math.floor(ask / 60)).padStart(2, '0')}:${String(ask % 60).padStart(2, '0')}`, zone), { type: 'wellness', title: 'Lifeora', body: 'day_check', link: '/health/day' });
      }
    }
  }
  await t.run("delete from alert where state = 'waiting' and starts_with(dedupe_key, 'rec:') and not dedupe_key = any($1)", [...live]);
});

/** Takes one off for each task or chore left undone on its day. Runs again safely, and looks back three days in case the server was off. */
REFILLS.push(async (t, now) => {
  for (const p of await t.all('select id, time_zone, created_at from person where closed_at is null')) {
    const start = DateTime.fromJSDate(now, { zone: p.timeZone }).startOf('day'), from = DateTime.max(start.minus({ days: 3 }), DateTime.fromJSDate(p.createdAt, { zone: p.timeZone })).toJSDate(), to = start.toJSDate();
    if (from >= to) continue;
    const miss = (key: string, title: string) => t.insert('point', { personId: p.id, key, title, amount: -1, at: now }, 'on conflict do nothing');
    const tasks = await t.all("select * from task where owner_id = $1 and deleted_at is null and kind <> 'event' and starts_at < $2", p.id, to);
    const done = new Set((await t.all('select task_id, occurs_on from task_done where task_id = any($1)', tasks.map((x) => x.id))).map((d) => `${d.taskId}:${d.occursOn}`));
    for (const x of tasks) for (const o of occurrences(x as any, from, to)) {
      const day = x.repeat ? o.day : '1970-01-01';
      if (o.startsAt >= x.createdAt && !done.has(`${x.id}:${day}`)) await miss(`task:${x.id}:${day}`, x.title);
    }
    for (const j of await t.all('select j.id, c.title from chore_job j join chore c on c.id = j.chore_id where j.assignee_id = $1 and j.done_at is null and j.due_at >= $2 and j.due_at < $3 and j.due_at >= c.created_at and c.deleted_at is null', p.id, from, to)) await miss(`job:${j.id}`, j.title);
  }
});
