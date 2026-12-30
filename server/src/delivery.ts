import { type AlertType, GROUP_MINUTES, quietUntil } from '@lifeora/shared';
import { DateTime } from 'luxon';
import { makeJobs } from './chores.controller.js';
import type { Db, Row, Tx } from './db.js';
import { queueOnce, queueTask, settingsOf } from './reminders.js';

export interface PushMessage { to: string; title: string; body: string; data: Row; priority: 'high' | 'default'; channelId: string }
export interface PushSender { send(m: PushMessage[]): Promise<void> }
export const expoPush: PushSender = {
  async send(messages) {
    for (let i = 0; i < messages.length; i += 100) {
      const r = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(messages.slice(i, i + 100)), signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`push ${r.status}`);
    }
  },
};
const WORDS: Record<string, Record<string, string>> = {
  en: { neutral: 'You have a reminder', open: 'Open Lifeora to see it', several: '{n} reminders', chore_assigned: 'This chore is now yours', exchange_asked: 'Someone asked to swap this chore with you', exchange_accepted: 'Your swap was accepted', exchange_declined: 'Your swap was declined', chore_due: 'Your turn', daily: 'Your day', weekly: 'Your week', bill_due: 'Due soon', bill_today: 'Due today', expiring: 'Use soon', occasion: 'Coming up', reminder: 'Reminder', expired: 'Expires today', budget_80: 'You have used 80% of this budget', budget_100: 'You have reached this budget', settle_asked: 'Someone says they paid you back', screen_over: 'That is a lot of screen today. How about putting the phone down for a bit?', bedtime: 'Time to wind down for bed', day_check: 'How was your day?', chat_new: 'New message' },
  hi: { neutral: 'आपके लिए एक रिमाइंडर है', open: 'देखने के लिए Lifeora खोलें', several: '{n} रिमाइंडर', chore_assigned: 'यह काम अब आपका है', exchange_asked: 'कोई आपसे यह काम बदलना चाहता है', exchange_accepted: 'आपका बदलाव मान लिया गया', exchange_declined: 'आपका बदलाव नहीं माना गया', chore_due: 'आपकी बारी', daily: 'आपका दिन', weekly: 'आपका हफ़्ता', bill_due: 'जल्द देना है', bill_today: 'आज देना है', expiring: 'जल्द इस्तेमाल करें', occasion: 'आने वाला है', reminder: 'रिमाइंडर', expired: 'आज ख़त्म हो रहा है', budget_80: 'इस बजट का 80% ख़र्च हो गया', budget_100: 'यह बजट पूरा हो गया', settle_asked: 'किसी ने कहा कि आपको पैसे लौटा दिए', screen_over: 'आज फ़ोन काफ़ी चल गया। थोड़ी देर रख दें?', bedtime: 'सोने की तैयारी का समय', day_check: 'आज का दिन कैसा रहा?', chat_new: 'नया मैसेज' },
};
const say = (lang: string, key: string) => (WORDS[lang] ?? WORDS.en!)[key] ?? key;

/** One pass over everything due. Returns how many alerts were handled. */
export async function deliver(db: Db, push: PushSender, now = new Date()): Promise<number> {
  return db.worker(async (t) => {
    const due = await t.all("select * from alert where state = 'waiting' and fire_at <= $1 order by fire_at limit 500 for update skip locked", now);
    let handled = 0;
    for (const personId of new Set(due.map((a) => a.personId))) {
      const p = await t.one('select id, language, time_zone, alert_settings, closed_at from person where id = $1', personId);
      const s = settingsOf(p);
      const ready: Row[] = [];
      for (const a of due.filter((x) => x.personId === personId)) {
        if (!p || p.closedAt || s.off.includes(a.type as AlertType)) { await t.run("update alert set state = 'off' where id = $1", a.id); handled++; continue; }
        const until = a.critical && s.criticalInQuiet ? null : quietUntil(now, s, p.timeZone);
        if (until) { await t.run('update alert set fire_at = $2 where id = $1', a.id, until); continue; }
        if (now.getTime() - a.fireAt.getTime() > 60 * 60_000) { await t.run("update alert set state = 'missed' where id = $1", a.id); handled++; continue; }
        ready.push(a);
      }
      // Items without an exact time wait up to 15 minutes for others, then go out as one.
      const loose = ready.filter((a) => !a.timed);
      let hold = false;
      if (loose.length && now.getTime() - loose[0]!.fireAt.getTime() < GROUP_MINUTES * 60_000) {
        hold = !!(await t.one("select 1 from alert where person_id = $1 and state = 'waiting' and not timed and fire_at > $2 and fire_at <= $3 limit 1", personId, now, new Date(loose[0]!.fireAt.getTime() + GROUP_MINUTES * 60_000)));
      }
      const go = ready.filter((a) => a.timed || !hold);
      if (!go.length) continue;
      const tokens = await t.all('select push_token from person_session where person_id = $1 and revoked_at is null and push_token is not null', personId);
      const text = (a: Row) => a.sensitive ? { title: say(p!.language, 'neutral'), body: say(p!.language, 'open') } : { title: a.title, body: a.body ? say(p!.language, a.body) : '' };
      const group = go.filter((a) => !a.timed);
      const messages = [...go.filter((a) => a.timed).map((a) => ({ ...text(a), a })),
        ...(group.length > 1 ? [{ title: say(p!.language, 'several').replace('{n}', String(group.length)), body: group.filter((a) => !a.sensitive).map((a) => a.title).slice(0, 4).join(', '), a: { ...group[0]!, id: '', link: '/alerts' } as Row }] : group.map((a) => ({ ...text(a), a })))]
        .flatMap((m) => tokens.map((k) => ({ to: k.pushToken, title: m.title, body: m.body, data: { alertId: m.a.id, link: m.a.link }, priority: 'high' as const, channelId: m.a.style === 'alarm' ? 'alarm' : 'reminders' })));
      try {
        if (messages.length) await push.send(messages);
        await t.run("update alert set state = 'sent', sent_at = $2 where id = any($1)", go.map((a) => a.id), now);
      } catch {
        await t.run("update alert set attempts = attempts + 1, state = case when attempts >= 4 then 'missed' else 'waiting' end, fire_at = case when attempts >= 4 then fire_at else $2 end where id = any($1)", go.map((a) => a.id), new Date(now.getTime() + 30_000));
      }
      handled += go.length;
    }
    return handled;
  });
}

type Refill = (t: Tx, now: Date) => Promise<void>;
/** Modules add their own hourly work here, such as bill and expiry reminders. */
export const REFILLS: Refill[] = [];

/** Runs every 10 minutes: keeps two weeks of chores and alerts ready. Running it twice changes nothing. */
export async function refill(db: Db, now = new Date()) {
  await db.worker(async (t) => {
    for (const c of await t.all('select * from chore where deleted_at is null')) await makeJobs(t, c, now, now);
    for (const { id } of await t.all('select distinct task_id as id from reminder where task_id is not null')) await queueTask(t, id, now);
    for (const j of await t.all(`select j.id, j.due_at, j.assignee_id, j.step_name, c.title from chore_job j join chore c on c.id = j.chore_id
      where j.done_at is null and j.assignee_id is not null and j.due_at > $1 and j.due_at < $2`, now, new Date(now.getTime() + 2 * 86_400_000)))
      await queueOnce(t, { personId: j.assigneeId, type: 'chores', title: j.title, body: 'chore_due', link: '/chores', key: `job:${j.id}`, at: j.dueAt });
    await t.run("delete from alert a using chore_job j where a.state = 'waiting' and a.dedupe_key = 'job:' || j.id and (j.done_at is not null or j.assignee_id is distinct from a.person_id)");
    for (const p of await t.all('select id, time_zone, alert_settings from person where closed_at is null')) {
      const s = settingsOf(p);
      const at = (d: DateTime) => { const [hour, minute] = s.dailyAt!.split(':').map(Number); return d.set({ hour, minute, second: 0, millisecond: 0 }); };
      if (!s.dailyAt) continue;
      for (const n of [0, 1]) {
        const d = at(DateTime.fromJSDate(now, { zone: p.timeZone }).plus({ days: n }));
        if (d.toJSDate() <= now) continue;
        const weekly = s.weeklyDay === d.weekday;
        await queueOnce(t, { personId: p.id, type: 'summary', title: 'Lifeora', body: weekly ? 'weekly' : 'daily', link: weekly ? '/week' : '/', key: `daily:${d.toISODate()}`, at: d.toJSDate(), timed: true });
      }
    }
    await t.run('select app.purge_closed()');
    for (const f of REFILLS) await f(t, now);
    await t.run("delete from alert where state <> 'waiting' and planned_for < $1", new Date(now.getTime() - 90 * 86_400_000));
  });
}
