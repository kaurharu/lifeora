import { createHash, randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { HouseholdInput, HouseholdPatch, InviteInput, NoteInput, RoleInput } from '@lifeora/shared';
import { config } from './config.js';
import { Db, type Tx } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { signal } from './signals.js';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export const member = async (t: Tx, h: string) => { if (!(await t.one('select app.is_member($1) as ok', h))!.ok) throw new Fail('not_found'); };

@Controller()
export class HouseholdsController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Post('households') @Needs('own')
  create(@Me() me: Me, @Body() body: unknown) {
    const h = parse(HouseholdInput, body);
    return this.db.as(me.id, async (t) => { await t.run('select app.create_household($1, $2, $3, $4)', h.id, h.name, h.area, h.rooms); if (h.kind === 'group') await t.update('household', h.id, { kind: h.kind }); return this.load(t, h.id); });
  }
  @Get('households/:id') @Needs('household:see')
  get(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, (t) => this.load(t, id)); }
  private async load(t: Tx, id: string) {
    const h = await t.one('select *, app.role_in(id) as role, app.can_assign(id) as can_assign from household where id = $1', id);
    if (!h) throw new Fail('not_found');
    return { ...h, members: await t.all('select * from app.co_members($1)', id),
      invitations: await t.all('select id, sent_to, expires_at from invitation where household_id = $1 and accepted_at is null and cancelled_at is null order by expires_at', id) };
  }
  @Patch('households/:id') @Needs('household:manage')
  patch(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const p = parse(HouseholdPatch, body);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      if (p.split?.shares) { const m = new Set((await t.all('select person_id from app.co_members($1)', id)).map((x) => x.personId)); if (Object.keys(p.split.shares).some((x) => !m.has(x))) throw new Fail('not_a_member'); }
      if (!(await t.update('household', id, p))) throw new Fail('forbidden');
      await signal(t, id, 'household', me.id);
      return this.load(t, id);
    });
  }
  @Delete('households/:id') @Needs('household:own')
  remove(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { await member(t, id); if (!(await t.run('delete from household where id = $1', id))) throw new Fail('forbidden'); return { ok: true }; });
  }

  @Post('households/:id/invitations') @Needs('household:manage')
  invite(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const i = parse(InviteInput, body);
    const token = randomBytes(24).toString('base64url');
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      if ((await t.one("select count(*) as n from invitation where household_id = $1 and expires_at > now() + interval '6 days'", id))!.n >= 30) throw new Fail('too_many');
      await t.insert('invitation', { ...i, householdId: id, invitedBy: me.id, tokenHash: hash(token) });
      return { id: i.id, link: `${config.webOrigin}/join/${token}` };
    });
  }
  @Delete('invitations/:id') @Needs('household:manage')
  cancel(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { if (!(await t.run('update invitation set cancelled_at = now() where id = $1 and accepted_at is null', id))) throw new Fail('not_found'); return { ok: true }; });
  }
  @Get('join/:token') @Needs('own')
  preview(@Me() me: Me, @Param('token') token: string) {
    return this.db.as(me.id, async (t) => { const i = await t.one('select * from app.preview_invitation($1)', hash(token)); if (!i) throw new Fail('invitation_not_found'); return i; });
  }
  @Post('join/:token') @Needs('own')
  join(@Me() me: Me, @Param('token') token: string) {
    return this.db.as(me.id, async (t) => {
      const id = (await t.one('select app.accept_invitation($1) as id', hash(token)))!.id;
      await signal(t, id, 'household', me.id);
      return this.load(t, id);
    });
  }

  @Patch('households/:id/members/:person') @Needs('household:own')
  role(@Me() me: Me, @Param('id') id: string, @Param('person') person: string, @Body() body: unknown) {
    const { role } = parse(RoleInput, body);
    return this.db.as(me.id, async (t) => { await t.run('select app.set_role($1, $2, $3)', id, person, role); await signal(t, id, 'household', me.id); return this.load(t, id); });
  }
  @Delete('households/:id/members/:person') @Needs('household:leave_or_manage')
  end(@Me() me: Me, @Param('id') id: string, @Param('person') person: string) {
    return this.db.as(me.id, async (t) => { await signal(t, id, 'household', me.id); await t.run('select app.end_membership($1, $2)', id, person); return { ok: true }; });
  }

  @Post('households/:id/notes') @Needs('household:see')
  note(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const n = parse(NoteInput, body);
    return this.db.as(me.id, async (t) => { await t.insert('household_note', { ...n, householdId: id, authorId: me.id }, 'on conflict (id) do nothing'); await signal(t, id, 'notes', me.id); return { ok: true }; });
  }
  @Delete('notes/:id') @Needs('household:see')
  unnote(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => { if (!(await t.run('delete from household_note where id = $1', id))) throw new Fail('not_found'); return { ok: true }; });
  }

  /** Open apps ask this every few seconds, and only then fetch what changed. */
  @Get('changes') @Needs('own')
  changes(@Me() me: Me, @Query('since') since?: string) {
    return this.db.as(me.id, async (t) => {
      const n = Number(since);
      const last = (await t.one('select coalesce(max(seq), 0) as seq from change_signal'))!.seq;
      if (!since || !Number.isFinite(n)) return { seq: last, changes: [] };
      return { seq: last, changes: await t.all('select distinct household_id, area from change_signal where seq > $1 and actor_id is distinct from $2', n, me.id) };
    });
  }
}
