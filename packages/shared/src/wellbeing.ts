/**
 * Sleep, screen time and scores. Everything here is plain arithmetic on what the person entered or allowed the phone to count.
 * Scores are for encouragement. They are not a medical measure, and the app says so wherever it shows one.
 */
export const SCREEN_LIMIT = 180, STEP_GOAL = 7000;
const MIN = 60_000, HOUR = 60 * MIN;
export interface ScreenSpan { from: string; to: string }              // the phone was unlocked and in use
export interface Waking { at: string; minutes: number; awake: boolean | null }
export interface Night { asleepAt: string; wokeAt: string; wakings: Waking[] }

/**
 * Finds the main sleep from when the phone was in use: the longest stretch with it put down.
 * Picking it up for a short time does not end the night; it becomes a waking the person can confirm. Works for day sleepers too.
 */
export function guessNight(used: ScreenSpan[], from: Date, to: Date): Night | null {
  const spans = used.map((s) => [Math.max(+new Date(s.from), +from), Math.min(+new Date(s.to), +to)] as [number, number]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const s of spans) { const last = merged.at(-1); if (last && s[0] - last[1] < 5 * MIN) last[1] = Math.max(last[1], s[1]); else merged.push([...s]); }
  if (merged.length < 2) return null;                                  // without use before and after, there is nothing to measure from
  const gaps = merged.slice(1).map((s, i) => ({ from: merged[i]![1], to: s[0], i }));
  let best = gaps.reduce((a, b) => b.to - b.from > a.to - a.from ? b : a), first = best.i, last = best.i;
  if (best.to - best.from < 1.5 * HOUR) return null;
  const joins = (use: [number, number], gap?: { from: number; to: number }) => gap && use[1] - use[0] <= 30 * MIN && gap.to - gap.from >= 45 * MIN;
  // A short pick-up is part of the night only while the night is still short; after six hours it is the morning.
  while (first > 0 && gaps[last]!.to - gaps[first]!.from < 6 * HOUR && gaps[last]!.to - gaps[first - 1]!.from <= 10 * HOUR && joins(merged[first]!, gaps[first - 1])) first--;
  while (last < gaps.length - 1 && gaps[last]!.to - gaps[first]!.from < 6 * HOUR && gaps[last + 1]!.to - gaps[first]!.from <= 10 * HOUR && joins(merged[last + 1]!, gaps[last + 1])) last++;
  const start = gaps[first]!.from, end = gaps[last]!.to;
  if (end - start < 3 * HOUR || end - start > 16 * HOUR) return null;
  return { asleepAt: new Date(start).toISOString(), wokeAt: new Date(end).toISOString(), wakings: merged.slice(first + 1, last + 1).map(([a, b]) => ({ at: new Date(a).toISOString(), minutes: Math.max(1, Math.round((b - a) / MIN)), awake: null })) };
}
export const sleptMinutes = (n: Night) => Math.max(0, Math.round((+new Date(n.wokeAt) - +new Date(n.asleepAt)) / MIN) - n.wakings.filter((w) => w.awake !== false).reduce((s, w) => s + w.minutes, 0));

export interface WorkLoad { mental: number; physical: number; drives?: boolean; wakeBy?: string }
/** Usual sleep for each age, from public guidance: a floor and a ceiling in minutes. A demanding day moves the aim up inside that range, never outside it. */
export function sleepAim(age: number, load?: { mental: number; physical: number } | null): { from: number; to: number; aim: number } {
  const [from, to] = age < 18 ? [480, 600] : age < 65 ? [420, 540] : [420, 480];
  const heavy = load ? Math.max(0, (Math.max(load.mental, load.physical) - 1) / 4 * 0.7 + (Math.min(load.mental, load.physical) - 1) / 4 * 0.3) : 0.5;
  return { from, to, aim: Math.round((from + (to - from) * heavy) / 15) * 15 };
}
/** Bedtime for a wake time, with 15 minutes to fall asleep. */
export function bedtime(wakeBy: string, aim: number): string {
  const [h, m] = wakeBy.split(':').map(Number), t = (((h! * 60 + m! - aim - 15) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
const cap = (n: number) => Math.round(Math.max(0, Math.min(100, n)));
export function sleepScore(n: Night & { quality?: number }, aim: { from: number; to: number }): number {
  const got = sleptMinutes(n), short = Math.max(0, aim.from - got), long = Math.max(0, got - aim.to - 60);
  const length = 100 - short / 2.4 - long / 4;                        // four hours short takes the whole length part
  const calm = 100 - n.wakings.filter((w) => w.awake !== false).reduce((s, w) => s + 8 + w.minutes / 2, 0);
  return cap(cap(length) * (n.quality ? 0.6 : 0.75) + cap(calm) * (n.quality ? 0.2 : 0.25) + (n.quality ? (n.quality - 1) * 25 * 0.2 : 0));
}

export interface DayFacts {
  tasks?: { done: number; planned: number }; chores?: { done: number; planned: number }; meals?: { done: number; planned: number };
  steps?: { count: number; goal: number }; activeMinutes?: number; sleep?: number; screen?: { minutes: number; limit: number }; water?: { ml: number; goal: number };
}
export type Area = 'getting_done' | 'home' | 'food' | 'moving' | 'sleep' | 'screen' | 'water';
export interface Score { total: number | null; areas: { area: Area; score: number }[] }
const part = (x: { done: number; planned: number }) => cap(x.done / x.planned * 100);
/** Averages only the areas the person used that day, so not using a part of the app never lowers the score. */
export function dayScore(f: DayFacts): Score {
  const areas: { area: Area; score: number }[] = [];
  if (f.tasks?.planned) areas.push({ area: 'getting_done', score: part(f.tasks) });
  if (f.chores?.planned) areas.push({ area: 'home', score: part(f.chores) });
  if (f.meals?.planned) areas.push({ area: 'food', score: part(f.meals) });
  if (f.steps || f.activeMinutes) areas.push({ area: 'moving', score: cap(Math.max(f.steps ? f.steps.count / f.steps.goal * 100 : 0, (f.activeMinutes ?? 0) / 30 * 100)) });
  if (f.sleep !== undefined) areas.push({ area: 'sleep', score: cap(f.sleep) });
  if (f.screen) areas.push({ area: 'screen', score: f.screen.minutes <= f.screen.limit ? 100 : cap(100 - (f.screen.minutes - f.screen.limit) / f.screen.limit * 100) });
  if (f.water) areas.push({ area: 'water', score: cap(f.water.ml / f.water.goal * 100) });
  return { total: areas.length ? Math.round(areas.reduce((s, a) => s + a.score, 0) / areas.length) : null, areas };
}
