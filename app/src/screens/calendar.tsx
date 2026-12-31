import { router, useLocalSearchParams } from 'expo-router';
import { DateTime } from 'luxon';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { CALENDAR_KINDS, type CalendarEntry, type CalendarKind, showMoney } from '@lifeora/shared';
import { clock, date, DAY_NAMES, dayMonth, full, month, plus, today } from '@/lib/dates';
import { lang, t } from '@/lib/i18n';
import { api, patchMe, save, useGet, useShownDay, useStore } from '@/lib/store';
import { Btn, Card, Chips, Field, go, H, P, Row, Screen, Small, Two, useAct, Wait } from '@/ui/kit';
import { C } from '@/ui/theme';
import { TimeField } from '@/ui/when';
import { usePrivateLock } from './profile';

const COLOUR: Record<CalendarKind, string> = { schedule: C.accent, roster: C.mint, bill: C.gold, chore: C.lilac, event: C.pink };
const kindName = (k: CalendarKind) => ({ schedule: t('My schedule'), roster: t('Work roster'), bill: t('Bills'), chore: t('House chores'), event: t('Birthdays and events') })[k];
const steps = (s?: string) => (s ? `: ${({ wash: t('Wash'), dry: t('Dry'), iron: t('Iron'), fold: t('Fold and put away') } as Record<string, string>)[s] ?? s}` : '');
const monday = (day: string) => plus(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
const Turn = ({ label, back, onPress }: { label: string; back?: boolean; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><P size={24} w={600} c={C.accent}>{back ? '‹' : '›'}</P></Pressable>;

/** One month with everything that has a date. Daily tasks are left out, so that the days stay easy to read. */
export function Calendar() {
  const [day, setDay] = useShownDay(), [only, setOnly] = useState<'all' | CalendarKind>('all'), mods = useStore((s) => s.me.modules) as string[], lock = usePrivateLock();
  const ym = day.slice(0, 7), first = monday(`${ym}-01`), end = plus(monday(DateTime.fromISO(`${ym}-01`).endOf('month').toISODate()!), 6), g = useGet<{ entries: CalendarEntry[] }>(`/calendar?from=${first}&to=${end}`);
  const kinds = CALENDAR_KINDS.filter((k) => k === 'bill' ? mods.includes('money') || mods.includes('split') : k === 'chore' ? mods.includes('chores') : k === 'event' ? ['people', 'pregnancy', 'children'].some((m) => mods.includes(m)) : true);
  const all = g.data?.entries ?? [], open = lock.locked ? all.filter((e) => !e.sensitive) : all, shown = only === 'all' ? open : open.filter((e) => e.kind === only), list = shown.filter((e) => e.day === day), hidden = all.length - open.length;
  const cells = Array.from({ length: DateTime.fromISO(end).diff(DateTime.fromISO(first), 'days').days + 1 }, (_, n) => plus(first, n));
  const turn = (n: number) => { const to = DateTime.fromISO(`${ym}-01`).plus({ months: n }).toISODate()!; setDay(to.slice(0, 7) === today().slice(0, 7) ? today() : to); };
  return <><Chips options={[{ v: 'all', l: t('All') }, ...kinds.map((k) => ({ v: k, l: kindName(k), dot: COLOUR[k] }))]} value={only} onChange={setOnly} />
    <Card style={{ padding: 6 }}><View><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Turn back label={t('Month before')} onPress={() => turn(-1)} /><P size={17} w={700} heading>{month(ym)}</P><Turn label={t('Next month')} onPress={() => turn(1)} /></View>
      <View style={{ flexDirection: 'row' }}>{DAY_NAMES().map((d) => <View key={d} style={{ flex: 1 }}><P size={12} w={600} c={C.muted} center numberOfLines={1}>{d}</P></View>)}</View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{cells.map((d) => {
        const here = shown.filter((e) => e.day === d && !e.off), dots = CALENDAR_KINDS.filter((k) => here.some((e) => e.kind === k)), on = d === day, out = d.slice(0, 7) !== ym;
        return <Pressable key={d} accessibilityRole="button" accessibilityLabel={here.length ? t('{date}, {n} things', { date: full(d), n: here.length }) : full(d)} accessibilityState={{ selected: on }} aria-current={d === today() ? 'date' : undefined} onPress={() => setDay(d)}
          style={{ width: `${100 / 7}%`, height: 50, alignItems: 'center', paddingTop: 6, borderRadius: 12, borderWidth: 2, borderColor: d === today() ? C.accent : 'transparent', backgroundColor: on ? C.accent : 'transparent' }}>
          <P size={15} w={out ? 400 : 600} c={on ? C.white : out ? C.muted : C.ink}>{String(Number(d.slice(8)))}</P><View style={{ flexDirection: 'row', gap: 2 }}>{dots.map((k) => <View key={k} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: COLOUR[k], borderWidth: on ? 1 : 0, borderColor: C.white }} />)}</View></Pressable>;
      })}</View></View></Card><Wait of={g} />
    <H>{full(day)}</H>{list.length > 0 ? <Card>{list.map((e) => <Entry key={e.key} e={e} />)}</Card> : g.data ? <P c={C.muted}>{t('Nothing on this day.')}</P> : null}
    {hidden > 0 && <Card><Row icon="lock" title={t('Some private dates are hidden')} sub={t('Unlock to see check-ups and children’s dates')} onPress={lock.ask} /></Card>}
    <Btn icon="plus" onPress={() => go(`/task/edit?calendar=1&on=${day}`)}>{t('Add to calendar')}</Btn><Btn kind="line" icon="briefcase" onPress={() => go(`/roster?on=${day}`)}>{t('My work roster')}</Btn><Small>{t('Bills, chores, birthdays and appointments come from their own pages. Daily tasks are not shown here.')}</Small></>;
}
function Entry({ e }: { e: CalendarEntry }) {
  const title = e.kind === 'roster' ? (e.off ? t('Day off') : e.title || t('Work')) : e.title + steps(e.step), times = e.from ? (e.to ? `${clock(e.from)} – ${clock(e.to)}` : clock(e.from)) : e.to ? t('Until {time}', { time: clock(e.to) }) : null;
  const sub = [times, e.place || null, e.kind === 'bill' ? (e.done ? t('Paid') : t('Due')) : e.kind === 'chore' ? (e.done ? t('Done') : t('Your turn')) : null].filter(Boolean).join(', '), right = e.amount ? showMoney(e.amount, e.currency!, lang()) : e.kind === 'schedule' ? e.household ?? t('Only me') : null;
  return <Pressable accessibilityRole="button" accessibilityLabel={[kindName(e.kind), title, sub, right].filter(Boolean).join(', ')} onPress={() => go(e.link)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 54, paddingVertical: 9, paddingHorizontal: 12, opacity: pressed ? 0.6 : 1 })}>
    <View style={{ width: 9, alignSelf: 'stretch', borderRadius: 5, backgroundColor: COLOUR[e.kind] }} /><View style={{ flex: 1, minWidth: 0 }}><P w={600}>{title}</P>{sub ? <P size={13} c={C.muted}>{sub}</P> : null}</View>{right ? <P size={13} w={600} c={C.muted}>{right}</P> : null}</Pressable>;
}

interface Shift { name: string; start: string; end: string }
interface Day { day: string; name: string | null; start: string | null; end: string | null; off: boolean; usual: boolean }
/** Which shift on which day. Only the person sees it. */
export function Roster() {
  const { on } = useLocalSearchParams<{ on?: string }>(), work = useStore((s) => s.me.work) as any, [start, setStart] = useState(monday(on ?? today())), [changed, setChanged] = useState<Record<string, Shift | 'off' | null>>({}), [times, setTimes] = useState(false), [name, setName] = useState(''), a = useAct();
  const shifts: Shift[] = work?.shifts?.length ? work.shifts : work?.hours === 'permanent' && work.start && work.end ? [{ name: t('Work'), start: work.start, end: work.end }] : [{ name: t('Morning'), start: '06:00', end: '14:00' }, { name: t('Evening'), start: '14:00', end: '22:00' }, { name: t('Night'), start: '22:00', end: '06:00' }];
  const range = (from: string) => `/roster?from=${from}&to=${plus(from, 6)}`, g = useGet<Day[]>(range(start)), days = [0, 1, 2, 3, 4, 5, 6].map((n) => plus(start, n));
  const saved = (rows: Day[] | undefined, d: string): Shift | 'off' | null => { const r = rows?.find((x) => x.day === d); return !r ? null : r.off ? 'off' : { name: r.usual ? shifts[0]!.name : r.name!, start: r.start!, end: r.end! }; }, at = (d: string) => (d in changed ? changed[d]! : saved(g.data, d));
  const put = (d: string, v: string) => { const old = at(d), was = old === 'off' ? ' off' : old?.name; setChanged((c) => ({ ...c, [d]: v === was ? null : v === ' off' ? 'off' : shifts.find((s) => s.name === v) ?? (old as Shift) })); };
  const setShifts = (next: Shift[]) => a.run(() => patchMe({ work: { ...work, shifts: next } }));
  const copy = () => a.run(async () => { const rows = await api<Day[]>('GET', range(plus(start, -7))); setChanged((c) => ({ ...c, ...Object.fromEntries(days.map((d) => { const was = plus(d, -7); return [d, was in changed ? changed[was]! : saved(rows, was)]; })) })); });
  return <Screen title={t('My work roster')} backTo="/plan" foot={<Btn busy={a.busy} disabled={!Object.keys(changed).length} onPress={() => a.run(async () => { await save('PUT', '/roster', { days: Object.entries(changed).map(([day, shift]) => ({ day, shift })) }); if (router.canGoBack()) router.back(); else router.replace('/plan' as any); })}>{t('Save my roster')}</Btn>}>{a.note}
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Turn back label={t('Week before')} onPress={() => setStart(plus(start, -7))} /><P size={17} w={700} heading>{`${dayMonth(Number(start.slice(5, 7)), Number(start.slice(8)))} – ${dayMonth(Number(days[6]!.slice(5, 7)), Number(days[6]!.slice(8)))}`}</P><Turn label={t('Next week')} onPress={() => setStart(plus(start, 7))} /></View><Wait of={g} />
    {g.data && <Card>{days.map((d) => { const v = at(d), names = [...new Set([...shifts.map((s) => s.name), ...(v && v !== 'off' ? [v.name] : [])])]; return <View key={d} style={{ padding: 12, gap: 6 }}><P size={14} w={600}>{date(d)}</P><Chips label={date(d)} options={[...names.map((x) => ({ v: x, l: x })), { v: ' off', l: t('Off') }]} value={v === 'off' ? ' off' : v?.name ?? null} onChange={(x) => put(d, x)} /></View>; })}</Card>}
    <Btn kind="line" icon="copy" busy={a.busy} onPress={copy}>{t('Copy last week')}</Btn><Small>{t('Tap a chosen shift again to clear it. Only you can see your roster.')}</Small>
    <H>{t('Shift times')}</H><Card>{shifts.map((s) => <Row key={s.name} title={s.name} right={`${clock(s.start)} – ${clock(s.end)}`} />)}</Card><Btn kind="line" onPress={() => setTimes(!times)}>{times ? t('Close') : t('Change shift times')}</Btn>
    {times && <>{shifts.map((s, n) => <View key={s.name} style={{ gap: 8 }}><P w={600}>{s.name}</P><Two><TimeField label={t('{name} starts', { name: s.name })} value={s.start} onChange={(v) => v && setShifts(shifts.map((x, i) => (i === n ? { ...x, start: v } : x)))} /><TimeField label={t('{name} ends', { name: s.name })} value={s.end} onChange={(v) => v && setShifts(shifts.map((x, i) => (i === n ? { ...x, end: v } : x)))} /></Two>{shifts.length > 1 && <Btn kind="line" icon="x" onPress={() => setShifts(shifts.filter((_, i) => i !== n))}>{t('Remove {name}', { name: s.name })}</Btn>}</View>)}
      <Field label={t('New shift name')} value={name} onChange={setName} maxLength={40} /><Btn kind="line" icon="plus" busy={a.busy} disabled={!name.trim() || shifts.length >= 10 || shifts.some((s) => s.name === name.trim())} onPress={() => { void setShifts([...shifts, { name: name.trim(), start: '09:00', end: '17:00' }]); setName(''); }}>{t('Add shift')}</Btn></>}
  </Screen>;
}
