import { Body, Controller, Delete, Get, Headers, Inject, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { z } from 'zod';
import { CodeRequest, CodeVerify, ConsentInput, ContactInput, PasswordInput, PasswordSignIn, ProfilePatch, PushInput, weakPassword } from '@lifeora/shared';
import { Auth } from './auth.js';
import { config } from './config.js';
import { Db, type Tx } from './db.js';
import { exportEverything } from './export.js';
import { Fail, Me, Needs, parse, Public } from './http.js';
import { hashPassword } from './password.js';
import { settingsOf } from './reminders.js';

const COLUMNS: Record<string, string> = { setupDone: 'setupDoneAt', sharing: 'fieldSharing', alerts: 'alertSettings' };
export async function loadMe(t: Tx, id: string) {
  const { fieldSharing, alertSettings, closedAt, assistant, plansMade, ...p } = (await t.one('select * from person where id = $1', id))!;
  const consents = await t.all('select distinct on (category) category, granted, wording_version, at from consent where person_id = $1 order by category, id desc', id);
  const households = await t.all('select h.*, m.role from household h join membership m on m.household_id = h.id where m.person_id = $1 order by m.joined_at', id);
  const { yes } = (await t.one('select app.has_password() as yes'))!;
  return { ...p, passwords: config.authMode === 'codes', hasPassword: yes, assistantName: assistant.name ?? null, hey: !!assistant.hey, sharing: fieldSharing, alerts: settingsOf({ alertSettings }), consents, households };
}

@Controller()
export class PeopleController {
  constructor(@Inject(Db) private readonly db: Db, @Inject(Auth) private readonly auth: Auth) {}

  @Get('health') @Public() health() { return { ok: true }; }

  @Post('auth/code') @Public()
  async code(@Body() body: unknown) {
    if (config.authMode !== 'codes') throw new Fail('not_found');
    const { to } = parse(CodeRequest, body); if (config.production && !to.includes('@')) throw new Fail('email_only');   // no text messages yet
    const r = await this.auth.sendCode(to); if (r !== 'ok') throw new Fail(r);
    return { sent: true };
  }
  @Post('auth/verify') @Public()
  async verify(@Body() body: unknown) {
    if (config.authMode !== 'codes') throw new Fail('not_found');
    const b = parse(CodeVerify, body);
    const r = await this.auth.verifyCode(b.to, b.code, b.adult, b.device);
    if (typeof r === 'string') throw new Fail(r === 'adult_needed' || r === 'full' ? r : `code_${r}`);
    return r;
  }
  @Post('auth/password') @Public()
  async password(@Body() body: unknown) {
    if (config.authMode !== 'codes') throw new Fail('not_found');
    const b = parse(PasswordSignIn, body); if (config.production && !b.to.includes('@')) throw new Fail('email_only');
    const r = await this.auth.verifyPassword(b.to, b.password, b.device);
    if (typeof r === 'string') throw new Fail(`password_${r}`);
    return r;
  }
  /** First visit after a Google, Apple or phone sign-in through Supabase: nothing exists until the age is confirmed. */
  @Post('auth/register') @Needs('register')
  async register(@Req() req: any, @Body() body: unknown) {
    parse(z.strictObject({ adult: z.literal(true) }), body);
    if (!req.me.contact) throw new Fail('bad_request');
    if ((await this.auth.open(req.me.id, req.me.contact)) !== req.me.id) throw new Fail('contact_taken');
    return { ok: true };
  }

  @Get('me') @Needs('own') me(@Me() me: Me) { return this.db.as(me.id, (t) => loadMe(t, me.id)); }

  @Patch('me') @Needs('own')
  patch(@Me() me: Me, @Body() body: unknown) {
    const p = parse(ProfilePatch, body);
    return this.db.as(me.id, async (t) => {
      const old = (await t.one('select alert_settings, field_sharing from person where id = $1', me.id))!;
      const v: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(p)) v[COLUMNS[k] ?? k] = x;
      if (p.setupDone) v.setupDoneAt = new Date();
      if (p.alerts) v.alertSettings = { ...old.alertSettings, ...p.alerts };
      if (p.sharing) v.fieldSharing = { ...old.fieldSharing, ...p.sharing };
      await t.update('person', me.id, v);
      return loadMe(t, me.id);
    });
  }

  /** Sets or changes the password. Every other device is signed out, in case someone else was using it. */
  @Put('me/password') @Needs('own')
  async setPassword(@Me() me: Me, @Body() body: unknown) {
    if (config.authMode !== 'codes') throw new Fail('not_found');
    const b = parse(PasswordInput, body), p = (await this.db.as(me.id, (t) => t.one('select email, phone from person where id = $1', me.id)))!, weak = weakPassword(b.password, [p.email, p.phone]);
    if (weak) throw new Fail('password_weak', weak);
    if (b.old !== undefined) { const r = await this.auth.tryPassword(me.id, b.old); if (r !== 'ok') throw new Fail(`password_${r}`); }
    else if (b.code) { const r = await this.auth.useCode(p.email ?? p.phone, b.code); if (r !== 'ok') throw new Fail(`code_${r}`); }
    else throw new Fail('bad_request');
    const hash = await hashPassword(b.password);
    return this.db.as(me.id, async (t) => {
      await t.run('select app.set_password($1)', hash); await t.run('update person_session set revoked_at = now(), push_token = null where id <> $1 and revoked_at is null', me.session);
      return loadMe(t, me.id);
    });
  }
  /** Adds the email or phone number that is missing, so the person has two ways into one account. */
  @Put('me/contact') @Needs('own')
  async addContact(@Me() me: Me, @Body() body: unknown) {
    if (config.authMode !== 'codes') throw new Fail('not_found');
    const b = parse(ContactInput, body), r = await this.auth.useCode(b.to, b.code); if (r !== 'ok') throw new Fail(`code_${r}`);
    return this.db.as(me.id, async (t) => { if (!(await t.one('select app.add_contact($1) as ok', b.to))!.ok) throw new Fail('contact_taken'); return loadMe(t, me.id); });
  }

  @Post('me/consents') @Needs('own')
  consent(@Me() me: Me, @Body() body: unknown) {
    const c = parse(ConsentInput, body);
    return this.db.as(me.id, async (t) => { await t.insert('consent', { ...c, personId: me.id }); return loadMe(t, me.id); });
  }

  @Get('me/devices') @Needs('own')
  devices(@Me() me: Me) {
    return this.db.as(me.id, async (t) => (await t.all('select id, label, last_seen_at from person_session where revoked_at is null order by last_seen_at desc')).map((s) => ({ ...s, current: s.id === me.session })));
  }
  @Delete('me/devices/:id') @Needs('own')
  signOut(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      const n = id === 'others' ? await t.run('update person_session set revoked_at = now(), push_token = null where id <> $1 and revoked_at is null', me.session)
        : await t.run('update person_session set revoked_at = now(), push_token = null where id = $1', id);
      if (!n && id !== 'others') throw new Fail('not_found');
      return { ok: true };
    });
  }
  @Put('me/push') @Needs('own')
  push(@Me() me: Me, @Body() body: unknown) {
    const { token } = parse(PushInput, body);
    return this.db.as(me.id, async (t) => { await t.run('update person_session set push_token = $2 where id = $1', me.session, token); return { ok: true }; });
  }

  @Get('me/export') @Needs('own') export(@Me() me: Me) { return this.db.as(me.id, (t) => exportEverything(t, me.id)); }

  /** Hides the account at once. A nightly job removes the data for good 7 days later. */
  @Delete('me') @Needs('own')
  close(@Me() me: Me, @Headers('x-confirm') confirm: string) {
    if (confirm !== 'delete') throw new Fail('bad_request');
    return this.db.as(me.id, async (t) => {
      if (await t.one("select 1 from membership where person_id = $1 and role = 'owner'", me.id)) throw new Fail('owner_must_transfer');
      for (const m of await t.all('select household_id from membership where person_id = $1', me.id)) await t.run('select app.end_membership($1, $2)', m.householdId, me.id);
      await t.run('update person_session set revoked_at = now(), push_token = null');
      await t.run('update person set closed_at = now() where id = $1', me.id);
      return { ok: true };
    });
  }
}
