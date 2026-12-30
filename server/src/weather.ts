import { DateTime } from 'luxon';
export interface Hour { at: string; temp: number; humidity: number; rainChance: number; rainMm: number }
export interface Forecast { place: string; timeZone: string; updatedAt: string; now: { temp: number; code: number }; hours: Hour[] }
export interface WeatherSource { forecast(lat: number, lon: number): Promise<Omit<Forecast, 'place'>>; search(q: string): Promise<{ name: string; lat: number; lon: number }[]> }
export const WEATHER = 'WEATHER';

/** Free for non-commercial use only. A paid plan is needed before launch. */
export const openMeteo: WeatherSource = {
  async forecast(lat, lon) {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&timezone=auto&forecast_days=4&current=temperature_2m,weather_code&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,precipitation`;
    const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`weather ${r.status}`);
    const d: any = await r.json(), h = d.hourly;
    return { timeZone: d.timezone, updatedAt: new Date().toISOString(), now: { temp: d.current.temperature_2m, code: d.current.weather_code },
      hours: h.time.map((at: string, i: number) => ({ at, temp: h.temperature_2m[i], humidity: h.relative_humidity_2m[i], rainChance: h.precipitation_probability[i] ?? 0, rainMm: h.precipitation[i] })) };
  },
  async search(q) {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=5&name=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`places ${r.status}`);
    return (((await r.json()) as any).results ?? []).map((p: any) => ({ name: [p.name, p.admin1].filter(Boolean).join(', '), lat: p.latitude, lon: p.longitude }));
  },
};

/** Daytime stretches of three hours or more that are dry enough for laundry. */
export function dryingTimes(f: Pick<Forecast, 'hours' | 'timeZone'>, now = new Date()): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let run: Hour[] = [];
  const close = () => { if (run.length >= 3) out.push({ from: run[0]!.at, to: DateTime.fromISO(run.at(-1)!.at).plus({ hours: 1 }).toFormat("yyyy-MM-dd'T'HH:mm") }); run = []; };
  const local = DateTime.fromJSDate(now, { zone: f.timeZone }).toFormat("yyyy-MM-dd'T'HH:mm");
  for (const h of f.hours) {
    const hour = Number(h.at.slice(11, 13));
    const good = h.at >= local && hour >= 8 && hour < 18 && h.rainChance <= 20 && h.rainMm < 0.1 && h.humidity <= 70;
    if (!good || (run.length && run[0]!.at.slice(0, 10) !== h.at.slice(0, 10))) close();
    if (good) run.push(h);
  }
  close();
  return out;
}
/** Why the weather may spoil an outdoor plan, or null. */
export function outdoorProblem(f: Pick<Forecast, 'hours' | 'timeZone'>, from: Date, to: Date): 'rain' | 'heat' | null {
  const a = DateTime.fromJSDate(from, { zone: f.timeZone }).startOf('hour').toFormat("yyyy-MM-dd'T'HH:mm"), b = DateTime.fromJSDate(to, { zone: f.timeZone }).toFormat("yyyy-MM-dd'T'HH:mm");
  const hs = f.hours.filter((h) => h.at >= a && h.at < b);
  if (hs.some((h) => h.rainChance >= 50 || h.rainMm >= 0.5)) return 'rain';
  return hs.some((h) => h.temp >= 38) ? 'heat' : null;
}
