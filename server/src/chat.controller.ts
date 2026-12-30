import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ChatInput } from '@lifeora/shared';
import { z } from 'zod';
import { Db } from './db.js';
import { member } from './households.controller.js';
import { Fail, Me, Needs, parse } from './http.js';
import { signal } from './signals.js';

@Controller()
export class ChatController {
  constructor(@Inject(Db) private readonly db: Db) {}

  /** A home or group's messages, newest first. */
  @Get('households/:id/chat') @Needs('household:see')
  list(@Me() me: Me, @Param('id') id: string, @Query() q: unknown) {
    const { before } = parse(z.object({ before: z.iso.datetime({ offset: true }).optional() }), q);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      const s = await t.one('select read_at, muted from chat_state where household_id = $1 and person_id = $2', id, me.id);
      return { muted: s?.muted ?? false, readAt: s?.readAt ?? null, messages: await t.all('select id, author_id, body, card, created_at, deleted_at is not null as deleted from chat_message where household_id = $1 and created_at < coalesce($2, now() + interval \'1 minute\') order by created_at desc, id limit 50', id, before ?? null) };
    });
  }
  @Post('households/:id/chat') @Needs('household:see')
  send(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const m = parse(ChatInput, body);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      if ((await t.one("select count(*) as n from chat_message where household_id = $1 and author_id = $2 and created_at > now() - interval '1 minute'", id, me.id))!.n >= 30) throw new Fail('too_many');
      // A card may only point to something this group can already see.
      if (m.card) {
        const table = { list: 'shopping_list', chore: 'chore', expense: 'expense', bill: 'bill', recipe: 'recipe' }[m.card.type];
        if (!(await t.one(`select 1 from ${table} where id = $1 and deleted_at is null and (household_id = $2 ${m.card.type === 'recipe' ? 'or owner_id is null' : ''})`, m.card.id, id))) throw new Fail('not_found');
      }
      if (await t.insert('chat_message', { ...m, card: m.card && JSON.stringify(m.card), householdId: id, authorId: me.id }, 'on conflict (id) do nothing')) { await t.run('select app.tell_chat($1)', id); await signal(t, id, 'chat', me.id); }
      return { ok: true };
    });
  }
  @Delete('chat/:id') @Needs('household:see')
  remove(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      const m = await t.one("update chat_message set deleted_at = now(), body = '', card = null where id = $1 returning household_id", id);
      if (!m) throw new Fail('forbidden');
      await signal(t, m.householdId, 'chat', me.id);
      return { ok: true };
    });
  }
  @Put('households/:id/chat/state') @Needs('household:see')
  state(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const s = parse(z.strictObject({ read: z.literal(true).optional(), muted: z.boolean().optional() }), body);
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      await t.run('insert into chat_state (household_id, person_id, read_at, muted) values ($1, $2, coalesce($3, \'epoch\'::timestamptz), coalesce($4, false)) on conflict (household_id, person_id) do update set read_at = coalesce($3, chat_state.read_at), muted = coalesce($4, chat_state.muted)', id, me.id, s.read ? new Date() : null, s.muted ?? null);
      return { ok: true };
    });
  }
}
