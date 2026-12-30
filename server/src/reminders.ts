import { type AlertSettings, type AlertType, DEFAULT_ALERTS, occurrences } from '@lifeora/shared';
import type { Row, Tx } from './db.js';

/** Alerts are queued this far ahead. The worker extends the queue every 10 minutes. */
export const HORIZON_DAYS = 14;
const DAY = 86_400_000;
export const settingsOf = (p: Row | undefined): AlertSettings => ({ ...DEFAULT_ALERTS, ...(p?.alertSettings ?? {}) });

/** Rebuilds the waiting alerts for one task. Alerts already sent are left alone. */
export async function queueTask(t: Tx, taskId: string, now = new Date()) {
  const task = await t.one('select * from task where id = $1', taskId);
  await t.run("delete from alert a using reminder r where a.reminder_id = r.id and r.task_id = $1 and a.state = 'waiting'", taskId);
  if (!task || task.deletedAt || !task.startsAt) return;
  const reminders = await t.all('select * from reminder where task_id = $1', taskId);
  if (!reminders.length) return;
  const done = new Set((await t.all<{ occursOn: string }>('select occurs_on from task_done where task_id = $1', taskId)).map((d) => d.occursOn));
  const furthest = Math.max(...reminders.map((r) => r.minutesBefore)) * 60_000;
  for (const o of occurrences(task as any, now, new Date(now.getTime() + HORIZON_DAYS * DAY + furthest))) {
    if (done.has(task.repeat ? o.day : '1970-01-01')) continue;
    for (const r of reminders) {
      const at = new Date(o.startsAt.getTime() - r.minutesBefore * 60_000);
      if (at < new Date(now.getTime() - 60_000)) continue;
      await t.insert('alert', {
        personId: r.personId, reminderId: r.id, type: r.type, title: task.title, body: '', link: `/task/${task.id}?day=${o.day}`,
        dedupeKey: `r:${r.id}:${o.startsAt.toISOString()}`, fireAt: at, plannedFor: at, timed: !task.allDay, critical: r.critical, style: r.style,
        sensitive: ['wellness', 'pregnancy', 'children'].includes(r.type),
      }, 'on conflict (person_id, dedupe_key) do nothing');
    }
  }
}

/** One alert for something with a due date, such as a bill. Calling it again moves the waiting alert. */
export async function queueOnce(t: Tx, a: { personId: string; type: AlertType; title: string; body?: string; link?: string; key: string; at: Date; timed?: boolean; sensitive?: boolean; critical?: boolean; style?: string }) {
  await t.run(`insert into alert (person_id, type, title, body, link, dedupe_key, fire_at, planned_for, timed, sensitive, critical, style)
    values ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10, $11)
    on conflict (person_id, dedupe_key) do update set title = $3, body = $4, link = $5, fire_at = $7, planned_for = $7, critical = $10, style = $11 where alert.state = 'waiting'`,
    a.personId, a.type, a.title, a.body ?? '', a.link ?? '', a.key, a.at, a.timed ?? false, a.sensitive ?? false, a.critical ?? false, a.style ?? 'notification');
}
export const unqueue = (t: Tx, personId: string, keyStart: string) =>
  t.run("delete from alert where person_id = $1 and state = 'waiting' and starts_with(dedupe_key, $2)", personId, keyStart);
