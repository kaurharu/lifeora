import { requireOptionalNativeModule } from 'expo';
import { Pedometer } from 'expo-sensors';
import { DateTime } from 'luxon';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { guessNight, type ScreenSpan } from '@lifeora/shared';
import { now, plus, today, zone } from './dates';
import { box } from './keep';
import { api, getState, hasAgreed, refresh, useStore } from './store';

interface Usage { hasAccess(): boolean; openSettings(): void; read(from: number, to: number): Promise<{ apps: { pkg: string; name: string; minutes: number }[]; spans: { from: number; to: number }[] }> }
const usage = Platform.OS === 'android' ? requireOptionalNativeModule<Usage>('LifeoraUsage') : null;
export interface Choices { steps: boolean; usage: boolean }
const KEY = 'lifeora:phone';
export const choices = async (): Promise<Choices> => (await box.get<Choices>(KEY)) ?? { steps: false, usage: false };
export const setChoices = async (p: Partial<Choices>) => { await box.set(KEY, { ...(await choices()), ...p }); };

/** Only an iPhone's motion chip and Android's Health Connect are read, and only after the person says yes. */
export const canCountSteps = Platform.OS !== 'web';
export const canReadUsage = !!usage;
export const usageAllowed = () => !!usage?.hasAccess();
export const openUsageSettings = () => usage?.openSettings();

const health = () => require('react-native-health-connect') as typeof import('react-native-health-connect');
/** Asks the phone for permission to read steps. Returns why not, if it cannot. */
export async function askSteps(): Promise<'ok' | 'denied' | 'missing'> {
  try {
    if (Platform.OS === 'ios') return !(await Pedometer.isAvailableAsync()) ? 'missing' : (await Pedometer.requestPermissionsAsync()).granted ? 'ok' : 'denied';
    if (Platform.OS !== 'android') return 'missing';
    const h = health();
    if ((await h.getSdkStatus()) !== h.SdkAvailabilityStatus.SDK_AVAILABLE || !(await h.initialize())) return 'missing';
    return (await h.requestPermission([{ accessType: 'read', recordType: 'Steps' }])).length ? 'ok' : 'denied';
  } catch { return 'missing'; }
}
async function stepsOn(day: string): Promise<number | null> {
  const a = DateTime.fromISO(day, { zone: zone() }).startOf('day'), b = DateTime.min(a.plus({ days: 1 }), now());
  if (Platform.OS === 'ios') return (await Pedometer.getStepCountAsync(a.toJSDate(), b.toJSDate())).steps;
  const h = health(); if (!(await h.initialize())) return null;
  return (await h.aggregateRecord({ recordType: 'Steps', timeRangeFilter: { operator: 'between', startTime: a.toUTC().toISO()!, endTime: b.toUTC().toISO()! } })).COUNT_TOTAL;
}

/** The same name for the three kinds of app that are not counted unless the person asks, whatever the phone's language. */
const known = (pkg: string, name: string) => /whatsapp/.test(pkg) ? 'WhatsApp' : /apps\.maps/.test(pkg) ? 'Google Maps' : /camera/i.test(pkg) ? 'Camera' : name;
export const NOT_COUNTED = ['WhatsApp', 'Google Maps', 'Camera'];
const quiet = (pkg: string) => /launcher|systemui|dialer|incallui|app\.lifeora/i.test(pkg);
async function usageOn(day: string, notCounted: string[]) {
  const a = DateTime.fromISO(day, { zone: zone() }).startOf('day'), r = await usage!.read(a.toMillis(), a.plus({ days: 1 }).toMillis());
  const apps = r.apps.filter((x) => !quiet(x.pkg)).map((x) => ({ name: known(x.pkg, x.name).slice(0, 80), minutes: Math.min(1440, Math.round(x.minutes)) })).sort((x, y) => y.minutes - x.minutes);
  return { minutes: Math.min(1440, apps.filter((x) => !notCounted.includes(x.name)).reduce((s, x) => s + x.minutes, 0)), apps: apps.slice(0, 20), source: 'phone' as const };
}
let last = 0;
/** Sends today's and yesterday's counts. A number the person typed is never replaced. */
export async function syncPhone(force = false) {
  const me = getState().me;
  if (Platform.OS === 'web' || !me || !getState().token || !hasAgreed(me, 'health') || (!force && Date.now() - last < 10 * 60_000)) return;
  last = Date.now();
  const c = await choices(), day = today(), days = [plus(day, -1), day];
  if (c.steps) for (const d of days) { const n = await stepsOn(d).catch(() => null); if (n) await api('PUT', `/daily/steps/${d}`, { count: n, source: 'phone' }).catch(() => {}); }
  if (c.usage && usageAllowed()) {
    const goal = (await api('GET', '/records?kinds=screenGoal').catch(() => []))[0]?.data;
    for (const d of days) { const x = await usageOn(d, goal?.notCounted ?? NOT_COUNTED).catch(() => null); if (x?.apps.length) await api('PUT', `/daily/screenTime/${d}`, x).catch(() => {}); }
    const from = now().minus({ hours: 30 }), had = await api('GET', `/records?kinds=sleep&from=${day}&to=${day}`).catch(() => null);
    if (had && !had.length) {                                          // once saved, the person's answers stay as they are
      const spans: ScreenSpan[] = (await usage!.read(from.toMillis(), now().toMillis()).catch(() => ({ spans: [] }))).spans.map((x) => ({ from: new Date(x.from).toISOString(), to: new Date(x.to).toISOString() }));
      const night = guessNight(spans, from.toJSDate(), now().toJSDate());
      if (night && DateTime.fromISO(night.wokeAt).setZone(zone()).toISODate() === day) await api('PUT', `/daily/sleep/${day}`, { ...night, source: 'phone' }).catch(() => {});
    }
  }
  if (c.steps || c.usage) refresh();
}
export function usePhone() {
  const id = useStore((s) => s.me?.id);
  useEffect(() => {
    if (!id || Platform.OS === 'web') return;
    void syncPhone().catch(() => {});
    const sub = AppState.addEventListener('change', (x) => { if (x === 'active') void syncPhone().catch(() => {}); });
    return () => sub.remove();
  }, [id]);
}

/** Times the person said they were awake in the night, kept until the morning's sleep is saved. */
export const awakeNow = async () => { const old = (await box.get<string[]>('lifeora:awake')) ?? []; await box.set('lifeora:awake', [...old, new Date().toISOString()].slice(-20)); };
export const awakeTimes = async () => (await box.get<string[]>('lifeora:awake')) ?? [];
export const clearAwake = () => box.set('lifeora:awake', []);
