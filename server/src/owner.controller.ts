import { Body, Controller, Get, Inject, Param, Put } from '@nestjs/common';
import { limitsFrom, OwnerInput, PersonLimitsInput } from '@lifeora/shared';
import { config } from './config.js';
import { Db, type Tx } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { limitsOf } from './limits.js';

/** The page where the owner of this Lifeora sets how much AI people may use. It never shows what anyone wrote. */
@Controller()
export class OwnerController {
  constructor(@Inject(Db) private readonly db: Db) {}
  private async mine(t: Tx) { if (!(await t.one('select app.is_owner($1) as ok', config.owner))!.ok) throw new Fail('forbidden'); }

  @Get('owner/me') @Needs('own')
  am(@Me() me: Me) { return this.db.as(me.id, async (t) => ({ owner: !!(await t.one('select app.is_owner($1) as ok', config.owner))!.ok })); }
  @Get('owner') @Needs('own')
  see(@Me() me: Me) {
    return this.db.as(me.id, async (t) => {
      await this.mine(t); const all = (await t.one('select app.my_limits() as x'))!.x, now = await limitsOf(t);
      return { limits: limitsFrom(all.everyone, {}), monthly: now.monthly, contact: now.owner.contact, spent: Number((await t.one('select app.assistant_cost(0) as n'))!.n) / 1e6, people: await t.all('select * from app.owner_people($1)', config.owner) };
    });
  }
  @Put('owner') @Needs('own')
  save(@Me() me: Me, @Body() body: unknown) {
    const { limits, ...rest } = parse(OwnerInput, body);
    return this.db.as(me.id, async (t) => { await this.mine(t); await t.one('select app.owner_save($1, null, $2, $3)', config.owner, 'limits', JSON.stringify(limits)); await t.one('select app.owner_save($1, null, $2, $3)', config.owner, 'owner', JSON.stringify(rest)); return { ok: true }; });
  }
  /** An empty body puts this person back on the numbers for everyone. */
  @Put('owner/people/:id') @Needs('own')
  person(@Me() me: Me, @Param('id') id: string, @Body() body: unknown) { const q = parse(PersonLimitsInput, body); return this.db.as(me.id, async (t) => { await this.mine(t); await t.one('select app.owner_save($1, $2, $3, $4)', config.owner, id, 'limits', JSON.stringify(q)); return { ok: true }; }); }
}
