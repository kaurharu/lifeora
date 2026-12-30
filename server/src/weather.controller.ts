import { Controller, Get, Inject, Query } from '@nestjs/common';
import { z } from 'zod';
import { Db } from './db.js';
import { Fail, Me, Needs, parse } from './http.js';
import { planItems } from './plan.controller.js';
import { dryingTimes, type Forecast, outdoorProblem, WEATHER, type WeatherSource } from './weather.js';

@Controller('weather')
export class WeatherController {
  private readonly cache = new Map<string, Omit<Forecast, 'place'>>();
  constructor(@Inject(WEATHER) private readonly source: WeatherSource, @Inject(Db) private readonly db: Db) {}

  @Get() @Needs('own')
  async get(@Me() me: Me, @Query() q: unknown) {
    const p = parse(z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180) }), q);
    const key = `${p.lat.toFixed(1)},${p.lon.toFixed(1)}`;
    let f = this.cache.get(key), stale = false;
    if (!f || Date.now() - Date.parse(f.updatedAt) > 30 * 60_000) {
      try { f = await this.source.forecast(p.lat, p.lon); if (this.cache.size > 2000) this.cache.clear(); this.cache.set(key, f); }
      catch { if (!f) throw new Fail('unavailable'); stale = true; }   // the last forecast, shown with its time
    }
    const plans = await this.db.as(me.id, (t) => planItems(t, new Date(), new Date(Date.now() + 3 * 86_400_000)));
    const warnings = plans.filter((i) => i.outdoor && !i.done && i.ownerId === me.id).flatMap((i) => {
      const problem = outdoorProblem(f!, i.startsAt, i.endsAt ?? new Date(i.startsAt.getTime() + 3_600_000));
      return problem ? [{ id: i.id, title: i.title, startsAt: i.startsAt, problem }] : [];
    });
    return { ...f, stale, drying: dryingTimes(f), warnings };
  }
  @Get('places') @Needs('own')
  async places(@Query('q') q: string) {
    if (!q || q.length < 2) return [];
    try { return await this.source.search(q.slice(0, 80)); } catch { throw new Fail('unavailable'); }
  }
}
