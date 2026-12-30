import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, Inject, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { balances, BillInput, BillPaidInput, BudgetInput, ExpenseInput, occurrences, payments, SettlementInput } from '@lifeora/shared';
import { z } from 'zod';
import { Db, type Row, type Tx } from './db.js';
import { FILES, type FileStore, fileType } from './files.js';
import { autoSplit, drop, OURS, put, Where } from './food.controller.js';
import { member } from './households.controller.js';
import { Fail, Me, Needs, parse } from './http.js';
import { queueOnce } from './reminders.js';
import { signal } from './signals.js';

const Month = z.object({ household: z.uuid().optional(), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });
const at = (d: string) => new Date(`${d}T00:00:00Z`);
/** A bill's due dates in a period, with those already paid marked. */
export function billDates(b: Row, paid: Set<string>, from: string, to: string) {
  return occurrences({ startsAt: at(b.dueOn), timeZone: 'UTC', repeat: b.repeat }, at(from), new Date(at(to).getTime() + 864e5)).map((o) => ({ dueOn: o.day, paid: paid.has(`${b.id}:${o.day}`) }));
}
const TIMES: Record<string, number> = { day: 365, week: 52, month: 12, year: 1 };
export const yearly = (b: Row) => b.amount === null ? null : b.repeat ? Math.round(b.amount * TIMES[b.repeat.freq]! / (b.repeat.every ?? 1)) : b.amount;

@Controller()
export class MoneyController {
  constructor(@Inject(Db) private readonly db: Db, @Inject(FILES) private readonly files: FileStore) {}

  @Get('expenses') @Needs('money:see')
  expenses(@Me() me: Me, @Query() q: unknown) {
    const f = parse(Month, q);
    return this.db.as(me.id, async (t) => {
      const rows = await t.all(`select *, (owner_id = app.uid() or app.manages(household_id)) as may_change from expense where ${OURS} and to_char(spent_on, 'YYYY-MM') = $2 order by spent_on desc, created_at desc`, f.household ?? null, f.month);
      const shares = await t.all('select * from expense_share where expense_id = any($1)', rows.map((r) => r.id));
      return rows.map((r) => ({ ...r, shares: shares.filter((s) => s.expenseId === r.id).map(({ personId, amount }) => ({ personId, amount })) }));
    });
  }
  @Put('expenses/:id') @Needs('money:write')
  saveExpense(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { shares, ...e } = parse(ExpenseInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => {
      const people = [...new Set([...(e.paidBy ? [e.paidBy] : []), ...(shares ?? []).map((s) => s.personId)])];
      if (e.householdId) { const names = new Set((await t.all('select person_id from app.co_members($1)', e.householdId)).map((m) => m.personId)); if (people.some((p) => !names.has(p))) throw new Fail('not_a_member'); }
      else if (people.some((p) => p !== me.id)) throw new Fail('not_a_member');
      await put(t, 'expense', id, { ...e, paidBy: e.paidBy ?? me.id }, me.id);
      if (shares) {
        await t.run('delete from expense_share where expense_id = $1', id);
        for (const s of shares) if (s.amount) await t.insert('expense_share', { expenseId: id, ...s });
      }
      else if (!(await t.one('select 1 from expense_share where expense_id = $1', id))) await autoSplit(t, id);
      await this.budgetAlerts(t, me.id, e.householdId, e.category, e.spentOn, e.currency);
      await signal(t, e.householdId, 'money', me.id);
      return { ok: true };
    });
  }
  @Delete('expenses/:id') @Needs('money:write')
  dropExpense(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'expense', id)).householdId, 'money', me.id); return { ok: true }; }); }

  private async spent(t: Tx, household: string | null, month: string, currency: string) {
    return t.all<{ category: string; amount: number }>(`select category, sum(amount)::bigint as amount from expense where ${OURS} and to_char(spent_on, 'YYYY-MM') = $2 and currency = $3 group by category order by 2 desc`, household, month, currency);
  }
  private async budgetAlerts(t: Tx, me: string, household: string | null, category: string, day: string, currency: string) {
    const month = day.slice(0, 7), spent = await this.spent(t, household, month, currency), total = spent.reduce((s, x) => s + x.amount, 0);
    for (const b of await t.all(`select * from budget where ${OURS} and category in ('', $2) and currency = $3`, household, category, currency)) {
      const used = b.category ? spent.find((s) => s.category === b.category)?.amount ?? 0 : total, level = used >= b.amount ? 100 : used >= b.amount * 0.8 ? 80 : 0;
      if (level) await queueOnce(t, { personId: me, type: 'bills', title: b.category || 'budget', body: `budget_${level}`, link: '/money', key: `budget:${b.id}:${month}:${level}`, at: new Date(), timed: true });
    }
  }
  /** One month: spending by category, budgets, the month before, and ideas for saving. */
  @Get('money/summary') @Needs('money:see')
  summary(@Me() me: Me, @Query() q: unknown) {
    const f = parse(Month.extend({ currency: z.string().regex(/^[A-Z]{3}$/) }), q), h = f.household ?? null;
    return this.db.as(me.id, async (t) => {
      const back = (n: number) => { const [y, m] = f.month.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1 - n, 1)).toISOString().slice(0, 7); };
      const by = await this.spent(t, h, f.month, f.currency), total = by.reduce((s, x) => s + x.amount, 0), before = await this.spent(t, h, back(1), f.currency);
      const older = [await this.spent(t, h, back(2), f.currency), await this.spent(t, h, back(3), f.currency)];
      const budgets = (await t.all(`select * from budget where ${OURS} and currency = $2 order by category`, h, f.currency)).map((b): Row => ({ ...b, spent: b.category ? by.find((x) => x.category === b.category)?.amount ?? 0 : total }));
      const ideas = [
        ...budgets.filter((b) => b.category && [by, before, ...older].filter((m) => (m.find((x) => x.category === b.category)?.amount ?? 0) > b.amount).length >= 2).map((b) => ({ kind: 'often_over', name: b.category, id: b.id })),
        ...(await t.all(`select * from bill where ${OURS} and kind = 'subscription' and rarely_used and currency = $2`, h, f.currency)).map((b) => ({ kind: 'rarely_used', name: b.title, id: b.id, yearly: yearly(b) })),
      ];
      return { total, before: before.reduce((s, x) => s + x.amount, 0), byCategory: by, budgets, ideas, months: [...older.reverse().map((m, i) => ({ month: back(3 - i), total: m.reduce((s, x) => s + x.amount, 0) })), { month: back(1), total: before.reduce((s, x) => s + x.amount, 0) }, { month: f.month, total }] };
    });
  }
  @Put('budgets/:id') @Needs('money:write')
  saveBudget(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(BudgetInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await put(t, 'budget', id, b, me.id); await signal(t, b.householdId, 'money', me.id); return { ok: true }; });
  }
  @Delete('budgets/:id') @Needs('money:write')
  dropBudget(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'budget', id)).householdId, 'money', me.id); return { ok: true }; }); }

  @Get('bills') @Needs('money:see')
  bills(@Me() me: Me, @Query() q: unknown) {
    const f = parse(Where.extend({ from: z.iso.date(), to: z.iso.date() }), q);
    return this.db.as(me.id, async (t) => {
      const rows = await t.all(`select * from bill where ${OURS} order by due_on`, f.household ?? null);
      const paid = new Set((await t.all('select bill_id, due_on from bill_paid where bill_id = any($1)', rows.map((b) => b.id))).map((p) => `${p.billId}:${p.dueOn}`));
      return rows.map((b) => ({ ...b, yearly: yearly(b), dates: billDates(b, paid, f.from, f.to) }));
    });
  }
  @Put('bills/:id') @Needs('money:write')
  saveBill(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const b = parse(BillInput, { ...(body as object), id });
    return this.db.as(me.id, async (t) => { await put(t, 'bill', id, b, me.id); await signal(t, b.householdId, 'money', me.id); return { ok: true }; });
  }
  @Delete('bills/:id') @Needs('money:write')
  dropBill(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'bill', id)).householdId, 'money', me.id); return { ok: true }; }); }
  @Put('bills/:id/paid') @Needs('money:write')
  paid(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const p = parse(BillPaidInput, body);
    return this.db.as(me.id, async (t) => {
      const b = await t.one('select * from bill where id = $1 and deleted_at is null', id);
      if (!b) throw new Fail('not_found');
      if (!billDates(b, new Set(), p.dueOn, p.dueOn).length) throw new Fail('bad_request');
      const amount = p.amount ?? b.amount;
      if (p.paid) {
        // Paying a bill records the expense too, split the way the group chose.
        if (await t.insert('bill_paid', { billId: id, dueOn: p.dueOn, amount, paidBy: me.id }, 'on conflict do nothing') && amount) {
          const e = randomUUID();
          await t.insert('expense', { id: e, ownerId: me.id, householdId: b.householdId, amount, currency: b.currency, category: b.category, spentOn: p.on ?? p.dueOn, note: b.title, paidBy: me.id, billId: id, billDueOn: p.dueOn });
          await autoSplit(t, e);
        }
      }
      else if (!(await t.run('delete from bill_paid where bill_id = $1 and due_on = $2', id, p.dueOn))) throw new Fail('forbidden');
      if (!p.paid) await t.run('update expense set deleted_at = now(), bill_id = null where bill_id = $1 and bill_due_on = $2', id, p.dueOn);
      await signal(t, b.householdId, 'money', me.id);
      return { ok: true };
    });
  }

  /** Who owes whom, one set for each currency. */
  @Get('households/:id/balances') @Needs('money:see')
  balances(@Me() me: Me, @Param('id') id: string) {
    return this.db.as(me.id, async (t) => {
      await member(t, id);
      const rows = await t.all('select e.id, e.paid_by, e.currency, s.person_id, s.amount from expense e join expense_share s on s.expense_id = e.id where e.household_id = $1 and e.deleted_at is null', id);
      const done = await t.all('select * from settlement where household_id = $1 and declined_at is null order by created_at desc', id);
      const currencies = [...new Set(rows.map((r) => r.currency))];
      return { waiting: done.filter((s) => !s.confirmedAt), balances: currencies.map((c) => {
        const b = balances(rows.filter((r) => r.currency === c).map((r) => ({ paidBy: r.paidBy, shares: [{ personId: r.personId, amount: r.amount }] })), done.filter((s) => s.confirmedAt && s.currency === c) as any);
        return { currency: c, people: b, payments: payments(b) };
      }) };
    });
  }
  /** "I paid you back." It counts only after the other person confirms. */
  @Post('households/:id/settlements') @Needs('money:settle')
  settle(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const s = parse(SettlementInput, body);
    return this.db.as(me.id, async (t) => {
      if (!(await t.one('select 1 from app.co_members($1) where person_id = $2', id, s.toId))) throw new Fail('not_a_member');
      await t.insert('settlement', { ...s, householdId: id, fromId: me.id });
      await t.run('select app.tell($1, $2, $3, $4, $5, $6)', s.toId, 'bills', 'Lifeora', 'settle_asked', '/money/split', `settle:${s.id}`);
      await signal(t, id, 'money', me.id);
      return { ok: true };
    });
  }
  @Post('settlements/:id/answer') @Needs('money:settle')
  answer(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) {
    const { received } = parse(z.strictObject({ received: z.boolean() }), body);
    return this.db.as(me.id, async (t) => {
      const s = await t.one(`update settlement set ${received ? 'confirmed_at' : 'declined_at'} = now() where id = $1 returning household_id`, id);
      if (!s) throw new Fail('forbidden');
      await signal(t, s.householdId, 'money', me.id);
      return { ok: true };
    });
  }

  @Get('receipts') @Needs('money:see')
  receipts(@Me() me: Me, @Query() q: unknown) {
    const f = parse(Where.extend({ q: z.string().max(80).optional() }), q);
    return this.db.as(me.id, (t) => t.all(`select id, shop, bought_on, mime, bytes from receipt where ${OURS} and strpos(lower(shop || ' ' || bought_on), lower($2)) > 0 order by bought_on desc limit 200`, f.household ?? null, f.q ?? ''));
  }
  @Post('receipts') @Needs('money:write')
  async addReceipt(@Me() me: Me, @Req() req: any, @Query() q: unknown) {
    const f = parse(Where.extend({ shop: z.string().trim().max(80).default(''), boughtOn: z.iso.date() }), q), b: Buffer = req.body;
    const mime = Buffer.isBuffer(b) ? fileType(b) : null;
    if (!mime) throw new Fail('file_type');
    const id = randomUUID(), fileKey = `${me.id}/${id}`;
    await this.files.put(fileKey, b, mime);
    try { await this.db.as(me.id, async (t) => { await t.insert('receipt', { id, ownerId: me.id, householdId: f.household ?? null, shop: f.shop, boughtOn: f.boughtOn, fileKey, mime, bytes: b.length }); await signal(t, f.household, 'money', me.id); }); }
    catch (e) { await this.files.remove(fileKey); throw e; }
    return { id };
  }
  @Get('receipts/:id/file') @Needs('money:see')
  async file(@Me() me: Me, @Param('id') id: string, @Res() res: any) {
    const r = await this.db.as(me.id, (t) => t.one('select file_key, mime from receipt where id = $1 and deleted_at is null', id));
    if (!r) throw new Fail('not_found');
    res.header('content-type', r.mime).header('cache-control', 'private, no-store').header('x-content-type-options', 'nosniff').send(await this.files.get(r.fileKey));
  }
  @Delete('receipts/:id') @Needs('money:write')
  dropReceipt(@Me() me: Me, @Param('id') id: string) { return this.db.as(me.id, async (t) => { await signal(t, (await drop(t, 'receipt', id)).householdId, 'money', me.id); return { ok: true }; }); }
}
