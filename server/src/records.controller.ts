import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { Child, DAILY, GROUP_CONSENT, healthyRange, helpFor, RECORD_KINDS, type RecordKind, RECORDS, safetyCheck, SCREEN_LIMIT } from '@lifeora/shared';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { queueOnce, unqueue } from './reminders.js';
import { open, seal } from './seal.js';

const Envelope = z.strictObject({ day: z.iso.date(), at: z.iso.datetime({ offset: true }).nullable().default(null), childId: z.uuid().nullable().default(null), data: z.unknown() });
const kindOf = (k: string): RecordKind => { if (!RECORD_KINDS.includes(k as RecordKind)) throw new Fail('not_found'); return k as RecordKind; };
export const unseal = (r: Row) => { const { sealed, ...rest } = r; return { ...rest, data: open(sealed, r.ownerId) } as Row; };
const consent = async (t: Tx, me: string, group: keyof typeof GROUP_CONSENT) => {
  const c = GROUP_CONSENT[group];
  if (c && !(await t.one('select granted from consent where person_id = $1 and category = $2 order by id desc limit 1', me, c))?.granted) throw new Fail('consent_needed', c);
};
const words = (v: unknown): string => typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join(' . ') : v && typeof v === 'object' ? Object.values(v).map(words).join(' . ') : '';

@Controller()
export class RecordsController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get('records') @Needs('records:see')
  list(@Me() me: Me, @Query() q: unknown) {
    const f = parse(z.object({ kinds: z.string().max(400), from: z.iso.date().optional(), to: z.iso.date().optional(), child: z.uuid().optional(), of: z.uuid().optional() }), q);
    const kinds = f.kinds.split(',').map(kindOf);
    return this.db.as(me.id, async (t) => (await t.all(`select r.*, r.owner_id = $1 as mine from record r where kind = any($2) and deleted_at is null and day >= coalesce($3, '-infinity'::date) and day <= coalesce($4, 'infinity'::date)
      and (case when $5::uuid is null then owner_id = coalesce($6::uuid, $1) and ($6::uuid is not null or child_id is null) else child_id = $5 end) order by day desc, at desc nulls last, created_at desc limit 2000`,
      me.id, kinds, f.from ?? null, f.to ?? null, f.child ?? null, f.of ?? null)).map(unseal));
  }

  /** Saves a record. If the words suggest danger, the answer carries fixed help to show at once. */
  @Put('records/:kind/:id') @Needs('records:write')
  save(@Me() me: Me, @Param('kind') k: string, @Param('id') id: string, @Body() body: unknown) {
    const kind = kindOf(k), def = RECORDS[kind], e = parse(Envelope, body), data = parse(def.schema as z.ZodType<any>, e.data);
    if (!!('child' in def && def.child) !== !!e.childId) throw new Fail('bad_request');
    return this.db.as(me.id, async (t) => {
      await consent(t, me.id, def.group);
      if (kind === 'weightGoal') await this.checkWeightGoal(t, me.id, data);
      const old = await t.one('select owner_id, kind, child_id from record where id = $1', id);
      if (old && (old.kind !== kind || old.childId !== e.childId)) throw new Fail('conflict');
      const row = { kind, day: e.day, at: e.at, childId: e.childId, sealed: seal(data, old?.ownerId ?? me.id) };
      if (old) { if (!(await t.update('record', id, { ...row, updatedAt: new Date(), deletedAt: null }))) throw new Fail('forbidden'); }
      else await t.insert('record', { ...row, id, ownerId: me.id, addedBy: me.id });
      await unqueue(t, me.id, `rec:${id}:`);
      const help = safetyCheck(words(data));
      return { ok: true, help: help && { kind: help, ...helpFor((await t.one('select country from person where id = $1', me.id))!.country) } };
    });
  }
  /** One value for each day, such as steps. Two phones sending the same day update one record. */
  @Put('daily/:kind/:day') @Needs('records:write')
  async daily(@Me() me: Me, @Param('kind') k: string, @Param('day') day: string, @Body() body: unknown) {
    const kind = kindOf(k);
    if (!(DAILY as readonly string[]).includes(kind)) throw new Fail('not_found');
    const on = parse(z.iso.date(), day), data = parse(RECORDS[kind].schema as z.ZodType<any>, body);
    return this.db.as(me.id, async (t) => {
      await consent(t, me.id, 'health');
      await t.run('select pg_advisory_xact_lock(hashtextextended($1, 0))', `${me.id}:${kind}:${on}`);
      const old = await t.one('select * from record where owner_id = $1 and kind = $2 and day = $3 and child_id is null and deleted_at is null order by created_at limit 1', me.id, kind, on);
      // What the person typed is never replaced by what the phone counted.
      if (old && data.source && data.source !== 'mine' && open(old.sealed, me.id).source === 'mine') return { ok: true, kept: true };
      if (old) await t.update('record', old.id, { sealed: seal(data, me.id), updatedAt: new Date() });
      else await t.insert('record', { id: crypto.randomUUID(), kind, day: on, ownerId: me.id, addedBy: me.id, sealed: seal(data, me.id) });
      if (kind === 'screenTime') await this.screenAlert(t, me.id, on, data.minutes);
      const help = safetyCheck(words(data));
      return { ok: true, help: help && { kind: help, ...helpFor((await t.one('select country from person where id = $1', me.id))!.country) } };
    });
  }
  /** A friendly nudge, once a day, when counted screen time passes the person's own limit. */
  private async screenAlert(t: Tx, me: string, day: string, minutes: number) {
    const g = await t.one("select * from record where owner_id = $1 and kind = 'screenGoal' and deleted_at is null order by created_at desc limit 1", me), goal = g ? unseal(g).data : { on: true, minutes: SCREEN_LIMIT };
    if (goal.on && minutes >= goal.minutes && day >= new Date(Date.now() - 864e5).toISOString().slice(0, 10))
      await queueOnce(t, { personId: me, type: 'wellness', title: 'Lifeora', body: 'screen_over', link: '/health/screen', key: `screen:${day}`, at: new Date(), timed: true });
  }
  private async checkWeightGoal(t: Tx, me: string, g: { aim: string; targetKg?: number; heightCm: number }) {
    if (g.aim === 'lose') for (const p of (await t.all("select * from record where owner_id = $1 and kind = 'pregnancy' and deleted_at is null", me)).map(unseal))
      if (p.data.stage === 'pregnant' || p.data.stage === 'after_birth') throw new Fail('goal_paused');
    if (g.aim === 'lose' && g.targetKg === undefined) throw new Fail('bad_request');
    if (g.targetKg !== undefined && g.aim !== 'record') { const r = healthyRange(g.heightCm); if (g.aim === 'gain' ? g.targetKg > r.to : g.targetKg < r.from) throw new Fail('goal_outside_range', r); }
  }
  @Delete('records/:id') @Needs('records:write')
  remove(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { if (!(await t.run('update record set deleted_at = now() where id = $1', id))) throw new Fail('not_found'); await unqueue(t, me.id, `rec:${id}:`); return { ok: true }; });
  }

  /** Ends pregnancy tracking in one step. No reason is asked for, and every related reminder stops now. */
  @Post('pregnancy/end') @Needs('records:write')
  end(@Me() me: Me, @Body() body: unknown) {
    const { records } = parse(z.strictObject({ records: z.enum(['keep', 'delete']) }), body);
    return this.db.as(me.id, async (t) => {
      const kinds = RECORD_KINDS.filter((k) => RECORDS[k].group === 'pregnancy');
      await t.run("delete from alert where type = 'pregnancy' and state = 'waiting'");
      await t.run('delete from record_share where owner_id = $1 and (kind = any($2) or record_id in (select id from record where owner_id = $1 and kind = any($2)))', me.id, kinds);
      if (records === 'delete') await t.run('delete from record where owner_id = $1 and kind = any($2)', me.id, kinds);
      else for (const p of (await t.all("select * from record where owner_id = $1 and kind = 'pregnancy' and deleted_at is null", me.id)).map(unseal))
        await t.run('update record set sealed = $2 where id = $1', p.id, seal({ ...p.data, stage: 'ended', endedOn: new Date().toISOString().slice(0, 10) }, me.id));
      await t.run("update person set modules = array_remove(modules, 'pregnancy') where id = $1", me.id);
      return { ok: true };
    });
  }

  @Get('children') @Needs('records:see')
  children(@Me() me: Me) {
    return this.db.as(me.id, async (t) => {
      const access = await t.all('select a.child_id, a.person_id from child_access a');
      return (await t.all('select * from child where deleted_at is null order by created_at')).map((c) => ({ ...unseal(c), mine: c.ownerId === me.id, caregivers: access.filter((a) => a.childId === c.id).map((a) => a.personId) }));
    });
  }
  @Put('children/:id') @Needs('records:write')
  saveChild(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const c = parse(Child, body);
    return this.db.as(me.id, async (t) => {
      await consent(t, me.id, 'children');
      const old = await t.one('select owner_id from child where id = $1', id);
      if (old && old.ownerId !== me.id) throw new Fail('forbidden');
      if (old) await t.update('child', id, { sealed: seal(c, me.id), deletedAt: null }); else await t.insert('child', { id, ownerId: me.id, sealed: seal(c, me.id) });
      await t.run("update person set modules = array_append(modules, 'children') where id = $1 and not 'children' = any(modules)", me.id);
      return { ok: true };
    });
  }
  @Delete('children/:id') @Needs('records:write')
  dropChild(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { if (!(await t.run('update child set deleted_at = now() where id = $1', id))) throw new Fail('forbidden'); await t.run('delete from child_access where child_id = $1', id); return { ok: true }; }); }
  @Put('children/:id/caregivers/:person') @Needs('records:share')
  care(@Me() me: Me, @Param('id') childId: string, @Param('person') personId: string, @Body() body: unknown) {
    const { on } = parse(z.strictObject({ on: z.boolean() }), body);
    return this.db.as(me.id, async (t) => {
      if (on) await t.insert('child_access', { childId, personId }, 'on conflict do nothing'); else if (!(await t.run('delete from child_access where child_id = $1 and person_id = $2', childId, personId))) throw new Fail('not_found');
      return { ok: true };
    });
  }

  @Get('shares') @Needs('records:see')
  shares(@Me() me: Me) { return this.db.as(me.id, (t) => t.all('select *, owner_id = $1 as mine from record_share order by created_at', me.id)); }
  @Post('shares') @Needs('records:share')
  share(@Me() me: Me, @Body() body: unknown) {
    const s = parse(z.strictObject({ id: z.uuid(), personId: z.uuid(), kind: z.enum(RECORD_KINDS as [RecordKind, ...RecordKind[]]).nullable().default(null), recordId: z.uuid().nullable().default(null) }).refine((x) => !!x.kind !== !!x.recordId), body);
    return this.db.as(me.id, async (t) => { await t.insert('record_share', { ...s, ownerId: me.id }); return { ok: true }; });
  }
  @Delete('shares/:id') @Needs('records:share')
  unshare(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { if (!(await t.run('delete from record_share where id = $1', id))) throw new Fail('not_found'); return { ok: true }; }); }
}
