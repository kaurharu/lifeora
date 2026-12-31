import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { READY, type ReadyArea, showMoney } from '@lifeora/shared';
import { date, DAY_NAMES, full, hours, moment, now, plus, range, time, today, when, zone } from '@/lib/dates';
import { lang, t } from '@/lib/i18n';
import { api, hasAgreed, newId, patchMe, save, show, useGet, useShownDay, useStore } from '@/lib/store';
import { Bar, Btn, Card, Chips, DayProgress, Empty, Field, go, H, Label, Note, P, Row, Screen, Seg, Small, SureBtn, Toggle, Two, useAct, Wait } from '@/ui/kit';
import { DateField, TimeField } from '@/ui/when';
import { Calendar } from './calendar';
import { NightAsk } from './health';

export const hello = () => { const h = now().hour; return h < 12 ? 'Good morning, {name}' : h < 17 ? 'Good afternoon, {name}' : 'Good evening, {name}'; };
const planPath = (day: string, n = 1) => `/plan?${range(day, n)}`;
const itemSub = (i: any) => [i.allDay ? null : time(i.startsAt) + (i.endsAt ? ` – ${time(i.endsAt)}` : ''), i.place || null, i.isProtected ? t('Protected time') : null].filter(Boolean).join(', ');
export function markTask(i: any, done: boolean, path: string) {
  show(path, (d: any) => ({ ...d, items: d.items.map((x: any) => (x.id === i.id && x.day === i.day ? { ...x, done } : x)), undated: d.undated.map((x: any) => (x.id === i.id ? { ...x, done } : x)), overdue: done ? d.overdue.filter((x: any) => x.id !== i.id) : d.overdue }));
  return save('PUT', `/tasks/${i.id}/done`, { done, day: i.repeat ? i.day : null });
}
/** A task with a small bin beside it. It asks before it deletes, and only the person who made the task sees the bin. */
function TaskRow({ i, path, act, ...rest }: { i: any; path: string; act: ReturnType<typeof useAct>; sub?: string | null; right?: string | null; done?: boolean; onDone?: (v: boolean) => void; onPress: () => void }) {
  const my = useStore((s) => s.me.id), [ask, setAsk] = useState(false);
  const drop = () => act.add(() => { setAsk(false); show(path, (d: any) => { const keep = (x: any) => x.id !== i.id; return { ...d, items: d.items.filter(keep), undated: d.undated.filter(keep), overdue: d.overdue.filter(keep) }; }); return save('DELETE', `/tasks/${i.id}`); });
  if (!ask) return <Row title={i.title} {...rest} onDelete={i.ownerId === my ? () => setAsk(true) : undefined} />;
  return <View role="alert" style={{ backgroundColor: '#FCEDF0', padding: 12, gap: 10 }}><View><P w={600}>{t('Delete “{name}”?', { name: i.title })}</P><P size={13}>{i.repeat ? t('This removes every time it repeats.') : t('You can add it again later.')}</P></View><Two><Btn kind="line" onPress={() => setAsk(false)}>{t('Keep it')}</Btn><Btn kind="bad" onPress={drop}>{t('Delete')}</Btn></Two></View>;
}
export function markJob(j: any, done: boolean) { return save('PUT', `/jobs/${j.id}/done`, { done }); }
export const stepName = (s: string) => ({ wash: t('Wash'), dry: t('Dry'), iron: t('Iron'), fold: t('Fold and put away') } as any)[s] ?? s;

export function Today() {
  const me = useStore((s) => s.me), day = today(), path = planPath(day), plan = useGet(path), jobs = useGet<any[]>(`/jobs?${range(day, 1)}`), has = (m: string) => me.modules.includes(m), a = useAct();
  const bills = useGet<any[]>(has('money') ? `/bills?from=${day}&to=${plus(day, 3)}` : null), pantry = useGet<any[]>(has('food') ? `/pantry${me.households[0] ? `?household=${me.households[0].id}` : ''}` : null), place = useGet<any>(me.place ? `/weather?lat=${me.place.lat}&lon=${me.place.lon}` : null), points = useGet('/points');
  const items = plan.data?.items ?? [], mine = (jobs.data ?? []).filter((j) => j.assigneeId === me.id || !j.householdId), overdue = plan.data?.overdue ?? [], ticks = [...items.filter((i: any) => i.kind !== 'event'), ...mine];
  const done = ticks.filter((x: any) => x.done || x.doneAt).length, soon = (pantry.data ?? []).filter((p) => p.quantity > 0 && p.expiresOn && p.expiresOn >= day && p.expiresOn <= plus(day, 2)), due = (bills.data ?? []).flatMap((b) => b.dates.filter((d: any) => !d.paid).map((d: any) => ({ ...b, ...d })));
  const empty = plan.data && !items.length && !mine.length && !overdue.length;
  return <Screen title={t(hello(), { name: me.name ?? '' })} tab action={{ label: t('Alerts'), onPress: () => go('/alerts') }}>
    {has('health') && hasAgreed(me, 'health') && <NightAsk />}<Wait of={plan} />{a.note}{place.data && <WeatherRow w={place.data} />}
    <DayProgress done={done} total={ticks.length} label={t('Your day')} cheer={t('All done for today. Well done!')} />
    {empty && <><Empty title={t('Nothing planned yet.')}>{t('Add one thing you want to remember today.')}</Empty>{!me.households.length && <Btn kind="line" onPress={() => go('/homes/new')}>{t('Set up my home')}</Btn>}</>}
    {overdue.length > 0 && <><H>{t('Still open')}</H><Card>{overdue.slice(0, 5).map((i: any) => <TaskRow key={i.id} i={i} path={path} act={a} sub={date(i.startsAt)} done={false} onDone={() => a.add(() => markTask(i, true, path))} onPress={() => go(`/task/${i.id}`)} />)}</Card></>}
    {items.length > 0 && <><H>{t('Your day')}</H><Card>{items.map((i: any) => <TaskRow key={i.id + i.day} i={i} path={path} act={a} sub={itemSub(i)} right={i.priority === 'high' ? t('High') : null} done={i.done} onDone={i.kind === 'event' ? undefined : (v) => a.add(() => markTask(i, v, path))} onPress={() => go(`/task/${i.id}?day=${i.day}`)} />)}</Card></>}
    {mine.length > 0 && <><H>{t('At home')}</H><Card>{mine.map((j: any) => <Row key={j.id} title={j.title + (j.stepName ? `: ${stepName(j.stepName)}` : '')} sub={when(j.dueAt)} right={t('Your turn')} done={!!j.doneAt} onDone={(v) => a.add(() => markJob(j, v))} />)}</Card></>}
    {(due.length > 0 || soon.length > 0) && <Card>{due.map((b: any) => <Row key={b.id + b.dueOn} icon="credit-card" title={b.title} sub={t('Due {date}', { date: date(b.dueOn) })} right={b.amount ? showMoney(b.amount, b.currency, lang()) : null} onPress={() => go('/money/bills')} />)}{soon.length > 0 && <Row icon="clock" title={t('Use soon: {names}', { names: soon.slice(0, 3).map((p) => p.name).join(', ') })} sub={t('See recipes that use them')} onPress={() => go('/food/recipes')} />}</Card>}
    <Card><Row icon="award" title={t('Lifeora score')} sub={t('One up for each thing done on its day')} right={String(points.data?.score ?? 0)} strong onPress={() => go('/score')} />{has('journal') && <Row icon="book-open" title={t('Write in your journal')} sub={t('A private page and a picture each day')} onPress={() => go(`/journal/${day}`)} />}{has('health') && <Row icon="moon" title={t('How was your day?')} sub={t('Sleep, steps and screen time')} onPress={() => go('/health')} />}</Card>
    <Btn kind="line" icon="zap" onPress={() => go('/task/ready')}>{t('Ready-made tasks')}</Btn><Two><Btn icon="plus" onPress={() => go('/task/edit')}>{t('Add')}</Btn><Btn kind="line" onPress={() => go('/week')}>{t('Week summary')}</Btn></Two>
  </Screen>;
}
const WeatherRow = ({ w }: { w: any }) => { const d = w.drying?.[0], rain = w.hours?.find((h: any) => h.rainChance >= 50 && h.at >= now().toFormat("yyyy-MM-dd'T'HH") && h.at <= now().plus({ hours: 12 }).toFormat("yyyy-MM-dd'T'HH:mm")); return <Card><Row icon={rain ? 'cloud-rain' : 'sun'} title={rain ? t('Rain likely from {time}, {n}°', { time: time(rain.at), n: Math.round(w.now.temp) }) : t('Dry for now, {n}°', { n: Math.round(w.now.temp) })} sub={d ? t('Good time to dry laundry: {from} to {to}', { from: time(d.from), to: time(d.to) }) : null} onPress={() => go('/weather')} /></Card>; };

export function Weather() {
  const me = useStore((s) => s.me), [q, setQ] = useState(''), [found, setFound] = useState<any[]>([]), a = useAct(), w = useGet(me.place ? `/weather?lat=${me.place.lat}&lon=${me.place.lon}` : null);
  const days = w.data ? [...new Set<string>(w.data.hours.map((h: any) => h.at.slice(0, 10)))].map((d) => { const h = w.data.hours.filter((x: any) => x.at.startsWith(d)); return { d, hi: Math.max(...h.map((x: any) => x.temp)), rain: Math.max(...h.map((x: any) => x.rainChance)) }; }) : [];
  return <Screen title={t('Weather and plans')} backTo="/">{a.note}
    {me.place && <><Small>{t('{place}, updated {time}', { place: me.place.name, time: w.data ? time(w.data.updatedAt) : '…' })}</Small><Wait of={w} />{w.data?.stale && <Note title={t('Showing an older forecast')}>{t('We could not reach the weather service.')}</Note>}
      {w.data && <><Card>{days.slice(0, 4).map((d) => <Row key={d.d} title={date(d.d)} sub={d.rain >= 50 ? t('Rain likely, {n}%', { n: Math.round(d.rain) }) : t('Mostly dry')} right={`${Math.round(d.hi)}°`} />)}</Card>
        {(w.data.warnings.length > 0 || w.data.drying.length > 0) && <><H>{t('For your plans')}</H><Card>{w.data.drying.slice(0, 2).map((d: any, n: number) => <Row key={n} icon="wind" title={t('Dry laundry {from} to {to}', { from: when(d.from), to: time(d.to) })} />)}{w.data.warnings.map((x: any) => <Row key={x.id} icon="umbrella" title={t('{title} may be wet', { title: x.title })} sub={when(x.startsAt)} onPress={() => go(`/task/${x.id}`)} />)}</Card></>}</>}</>}
    <H>{me.place ? t('Change place') : t('Where do you live?')}</H><Field label={t('Town or area')} value={q} onChange={setQ} /><Btn kind="line" busy={a.busy} disabled={q.length < 2} onPress={() => a.run(async () => setFound(await api('GET', `/weather/places?q=${encodeURIComponent(q)}`)))}>{t('Search')}</Btn>
    {found.length > 0 && <Card>{found.map((p, n) => <Row key={n} title={p.name} onPress={() => a.run(async () => { await patchMe({ place: { name: p.name, lat: p.lat, lon: p.lon } }); setFound([]); setQ(''); })} />)}</Card>}<Small>{t('Lifeora uses the place you choose, not your phone’s location.')}</Small>
  </Screen>;
}

export function Plan() {
  const { view } = useLocalSearchParams<{ view?: string }>(), [mode, setMode] = useState(view ?? 'day'), [day, setDay] = useShownDay(), start = mode === 'week' ? plus(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7)) : day, path = planPath(start, mode === 'week' ? 7 : 1), plan = useGet(mode === 'calendar' ? null : path), a = useAct();
  const days = mode === 'week' ? [0, 1, 2, 3, 4, 5, 6].map((n) => plus(start, n)) : [day], undated = plan.data?.undated ?? [];
  const modes = <Seg options={[{ v: 'day', l: t('Day') }, { v: 'week', l: t('Week') }, { v: 'calendar', l: t('Calendar') }]} value={mode} onChange={setMode} />;
  if (mode === 'calendar') return <Screen title={t('Plan')} tab>{modes}<Calendar /></Screen>;
  return <Screen title={t('Plan')} tab>{modes}
    <Chips options={[-1, 0, 1, 2, 3, 4].map((n) => ({ v: plus(today(), n), l: date(plus(today(), n)) }))} value={day} onChange={setDay} /><DateField label={t('Go to date')} value={day} onChange={(v) => v && setDay(v)} /><Wait of={plan} />{a.note}
    {days.map((d) => { const list = (plan.data?.items ?? []).filter((i: any) => i.day === d || date(i.startsAt) === date(d)); return (mode === 'day' || list.length > 0) && <DayList key={d} day={d} list={list} path={path} act={a} />; })}
    {undated.length > 0 && <><H>{t('No time set')}</H><Card>{undated.map((i: any) => <TaskRow key={i.id} i={i} path={path} act={a} done={i.done} onDone={(v) => a.add(() => markTask(i, v, path))} onPress={() => go(`/task/${i.id}`)} />)}</Card></>}
    <Btn icon="plus" onPress={() => go(`/task/edit?on=${day}`)}>{t('Add to plan')}</Btn><Btn kind="line" icon="zap" onPress={() => go(`/task/ready?on=${day}`)}>{t('Ready-made tasks')}</Btn></Screen>;
}
const DayList = ({ day, list, path, act }: { day: string; list: any[]; path: string; act: ReturnType<typeof useAct> }) => <><H>{full(day)}</H>{list.length ? <Card>{list.map((i) => <TaskRow key={i.id + i.day} i={i} path={path} act={act} sub={itemSub(i)} done={i.done} onDone={i.kind === 'event' ? undefined : (v) => act.add(() => markTask(i, v, path))} onPress={() => go(`/task/${i.id}?day=${i.day}`)} />)}</Card> : <P c={C_MUTED}>{t('Nothing planned.')}</P>}</>;
const C_MUTED = '#5E5C75';

const REPEATS = () => [{ v: '', l: t('Never') }, { v: 'day', l: t('Daily') }, { v: 'week', l: t('Weekly') }, { v: 'month', l: t('Monthly') }, { v: 'year', l: t('Yearly') }];
/** How often something happens. Used by tasks, chores, bills and records. */
export function RepeatPick({ value, onChange, notDaily }: { value: any; onChange: (v: any) => void; notDaily?: boolean }) {
  return <><Label>{t('Repeat')}</Label><Chips options={REPEATS().filter((x) => !notDaily || x.v !== 'day')} value={value?.freq ?? ''} onChange={(v) => onChange(v ? { freq: v } : null)} />
    {value?.freq === 'week' && <><Label>{t('On these days')}</Label><Chips many options={DAY_NAMES().map((l, n) => ({ v: String(n + 1), l }))} value={(value.days ?? []).map(String)} onChange={(v) => onChange({ ...value, days: v.length ? v.map(Number).sort() : undefined })} /></>}
    {value && <Chips options={[1, 2, 3, 6].map((n) => ({ v: String(n), l: n === 1 ? t('Every time') : t('Every {n}', { n }) }))} value={String(value.every ?? 1)} onChange={(v) => onChange({ ...value, every: Number(v) })} />}</>;
}
const readyName = (x: string) => t(x);
/** One tap adds a common task to the day. A second tap takes it off again. */
export function ReadyTasks() {
  const my = useStore((s) => s.me.id), { on } = useLocalSearchParams<{ on?: string }>(), [day, setDay] = useState(on ?? today()), [area, setArea] = useState<ReadyArea>('home'), path = planPath(day), plan = useGet(path), a = useAct();
  const there = (name: string) => (plan.data?.items ?? []).find((i: any) => i.title === name && i.area === area && i.ownerId === my);
  const flip = (name: string, old: any) => a.run(async () => {
    if (old) { await save('DELETE', `/tasks/${old.id}`); return; }
    await save('PUT', `/tasks/${newId()}`, { kind: 'task', title: name, notes: '', place: '', area, priority: 'medium', startsAt: moment(day, '00:00'), endsAt: null, allDay: true, timeZone: zone(), repeat: null, isProtected: false, outdoor: false, householdId: null, reminders: [] });
  });
  return <Screen title={t('Ready-made tasks')} backTo="/plan" foot={<Btn onPress={() => router.back()}>{t('Finished')}</Btn>}><P>{t('Tap one to add it to your day. Tap again to take it off.')}</P>
    <Chips options={[0, 1, 2].map((n) => ({ v: plus(today(), n), l: date(plus(today(), n)) }))} value={day} onChange={setDay} /><Seg options={[{ v: 'work', l: t('Work') }, { v: 'home', l: t('Home') }, { v: 'personal', l: t('Personal') }]} value={area} onChange={(v) => setArea(v as ReadyArea)} />{a.note}<Wait of={plan} />
    {plan.data && <Card>{READY[area].map((x) => { const name = readyName(x), old = there(name); return <Row key={x} icon={old ? 'check-circle' : 'plus-circle'} title={name} strong={!!old} right={old ? (old.done ? t('Done') : t('Added')) : null} onPress={() => { if (old && (old.done || old.repeat || !old.allDay || old.notes)) go(`/task/${old.id}?day=${old.day}`); else if (!a.busy) flip(name, old); }} />; })}</Card>}
    <Btn kind="line" icon="edit-2" onPress={() => go(`/task/edit?on=${day}`)}>{t('Write my own task')}</Btn></Screen>;
}
export function TaskEdit() {
  const { id, on, calendar } = useLocalSearchParams<{ id?: string; on?: string; calendar?: string }>(), old = useGet(id ? `/tasks/${id}` : null);
  return id && !old.data ? <Screen title={t('Edit')} backTo="/plan"><Wait of={old} /></Screen> : <TaskForm key={id} old={old.data} on={on} calendar={!!calendar} />;
}
function TaskForm({ old, on, calendar }: { old?: any; on?: string; calendar?: boolean }) {
  const homes = useStore((s) => s.me.households) as any[], a = useAct(), [clash, setClash] = useState<any>(null), z = old?.timeZone ?? zone();
  const [f, setF] = useState<any>(() => { const s = old?.startsAt && !old.allDay ? new Date(old.startsAt) : null, hm = (d: Date) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: z }).format(d), dy = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: z }).format(d);
    return { kind: old?.kind ?? (calendar ? 'event' : 'task'), title: old?.title ?? '', notes: old?.notes ?? '', place: old?.place ?? '', area: old?.area ?? 'personal', priority: old?.priority ?? 'medium', day: old?.startsAt ? dy(new Date(old.startsAt)) : on ?? '', from: s ? hm(s) : '', to: old?.endsAt ? hm(new Date(old.endsAt)) : '', repeat: old?.repeat ?? null, isProtected: old?.isProtected ?? false, outdoor: old?.outdoor ?? false, householdId: old?.householdId ?? null, remind: old?.reminders?.map((r: any) => String(r.minutesBefore)) ?? [], alarm: old?.reminders?.some((r: any) => r.style === 'alarm') ?? false, critical: old?.reminders?.some((r: any) => r.critical) ?? false }; });
  const [id] = useState(old?.id ?? newId()), put = (p: object) => { setF((o: any) => ({ ...o, ...p })); setClash(null); };
  const body = () => { const startsAt = f.day ? moment(f.day, f.from || '00:00') : null, endDay = f.to && f.from && f.to <= f.from ? plus(f.day, 1) : f.day; return { kind: f.kind, title: f.title, notes: f.notes, place: f.place, area: f.area, priority: f.priority, startsAt, endsAt: f.day && f.from && f.to ? moment(endDay, f.to) : null, allDay: !!f.day && !f.from, timeZone: z, repeat: f.day ? f.repeat : null, isProtected: f.isProtected, outdoor: f.outdoor, householdId: f.householdId, reminders: f.day ? f.remind.map((m: string) => ({ id: old?.reminders?.find((r: any) => String(r.minutesBefore) === m)?.id ?? newId(), minutesBefore: Number(m), style: f.alarm ? 'alarm' : 'notification', critical: f.critical })) : [] }; };
  const store = (anyway = false) => a.run(async () => {
    const b = body();
    if (!anyway && b.startsAt && b.endsAt) { const c = await api('POST', '/plan/check', { ignoreId: id, startsAt: b.startsAt, endsAt: b.endsAt, timeZone: z, repeat: b.repeat }).catch(() => null); if (c?.clashes.length) { setClash(c); return; } }
    await save('PUT', `/tasks/${id}`, b); router.back();
  });
  const need = !f.title.trim() || (f.kind === 'event' && !(f.day && f.from && f.to)) || (f.kind === 'reminder' && !f.day);
  return <Screen title={old ? t('Edit') : calendar ? t('Add to calendar') : t('New item')} backTo="/plan" foot={clash ? <Two><Btn kind="line" busy={a.busy} onPress={() => store(true)}>{t('Keep both')}</Btn><Btn onPress={() => setClash(null)}>{t('Change the time')}</Btn></Two> : <Btn busy={a.busy} disabled={need} onPress={() => store()}>{t('Save')}</Btn>}>{a.note}
    {clash && <><Note bad title={t('This overlaps')}>{clash.clashes.map((c: any) => `${c.title}, ${when(c.startsAt)}`).join('\n')}</Note>{clash.free.length > 0 && <><H>{t('Free times that fit')}</H><Card>{clash.free.map((s: any, n: number) => { const x = s.from, y = s.to, p = (d: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: z }).format(new Date(d)); return <Row key={n} title={when(x)} onPress={() => { put({ day: new Intl.DateTimeFormat('en-CA', { timeZone: z }).format(new Date(x)), from: p(x), to: p(y) }); }} />; })}</Card></>}</>}
    {!calendar && <Seg options={[{ v: 'task', l: t('Task') }, { v: 'event', l: t('Event') }, { v: 'reminder', l: t('Reminder') }]} value={f.kind} onChange={(v) => put({ kind: v })} />}<Field label={calendar ? t('What is it?') : t('What needs doing?')} value={f.title} onChange={(v) => put({ title: v })} autoFocus={!old} />
    {!calendar && <Chips options={[{ v: 'work', l: t('Work') }, { v: 'home', l: t('Home') }, { v: 'personal', l: t('Personal') }]} value={f.area} onChange={(v) => put({ area: v })} />}
    {!old && f.kind === 'task' && <><Label>{t('Or pick one')}</Label><Chips options={READY[f.area as ReadyArea].map((x) => ({ v: readyName(x), l: readyName(x) }))} value={f.title} onChange={(v) => put({ title: v })} /></>}
    <DateField optional label={f.kind === 'task' ? t('Due') : t('Date')} value={f.day} onChange={(v) => put({ day: v })} />{!!f.day && <Two><TimeField optional label={calendar ? t('From') : t('Time')} value={f.from} onChange={(v) => put({ from: v })} /><TimeField optional label={calendar ? t('To') : t('Until')} value={f.to} onChange={(v) => put({ to: v })} /></Two>}
    {f.kind === 'task' && <><Label>{t('Priority')}</Label><Chips options={[{ v: 'low', l: t('Low') }, { v: 'medium', l: t('Medium') }, { v: 'high', l: t('High') }]} value={f.priority} onChange={(v) => put({ priority: v })} /></>}
    {!!f.day && <><RepeatPick notDaily={calendar} value={f.repeat} onChange={(v) => put({ repeat: v })} /><Label>{t('Remind me')}</Label><Chips many options={[['0', t('At the time')], ['10', t('10 min before')], ['30', t('30 min before')], ['60', t('1 hour before')], ['1440', t('1 day before')]].map(([v, l]) => ({ v: v!, l: l! }))} value={f.remind} onChange={(v) => put({ remind: v })} />
      {f.remind.length > 0 && <Card><Toggle title={t('Ring like an alarm')} on={f.alarm} onChange={(v) => put({ alarm: v })} /><Toggle title={t('Critical')} sub={t('Allowed during quiet hours')} on={f.critical} onChange={(v) => put({ critical: v })} /></Card>}</>}
    {homes.length > 0 && <><Label>{t('Who can see it?')}</Label><Chips options={[{ v: '', l: t('Only me') }, ...homes.map((h) => ({ v: h.id, l: h.name }))]} value={f.householdId ?? ''} onChange={(v) => put({ householdId: v || null })} /></>}
    {!calendar && <Card><Toggle title={t('Outdoors')} sub={t('Warn me if rain is likely')} on={f.outdoor} onChange={(v) => put({ outdoor: v })} /><Toggle title={t('Protected time')} sub={t('Warn me before anything is planned over it')} on={f.isProtected} onChange={(v) => put({ isProtected: v })} /></Card>}<Field label={t('Place')} value={f.place} onChange={(v) => put({ place: v })} /><Field area label={t('Notes')} value={f.notes} onChange={(v) => put({ notes: v })} />
  </Screen>;
}
export function TaskView() {
  const { id, day } = useLocalSearchParams<{ id: string; day?: string }>(), g = useGet(`/tasks/${id}`), a = useAct(), x = g.data, homes = useStore((s) => s.me.households) as any[];
  if (!x) return <Screen title={t('Plan')} backTo="/plan"><Wait of={g} /></Screen>;
  const on = x.repeat ? day ?? today() : null, done = x.done.some((d: any) => !x.repeat || d.occursOn === on), start = x.repeat && day && x.startsAt ? `${full(day)}${x.allDay ? '' : `, ${time(x.startsAt)}`}` : x.startsAt ? (x.allDay ? full(x.startsAt) : `${full(x.startsAt)}, ${time(x.startsAt)}`) : t('No time set');
  return <Screen title={x.title} backTo="/plan" foot={<>{x.kind !== 'event' && <Btn busy={a.busy} kind={done ? 'line' : 'main'} icon={done ? 'rotate-ccw' : 'check'} onPress={() => a.run(async () => { await save('PUT', `/tasks/${id}/done`, { done: !done, day: on }); })}>{done ? t('Undo') : t('Mark as done')}</Btn>}{x.mine && <Two><Btn kind="line" onPress={() => go(`/task/edit?id=${id}`)}>{t('Edit')}</Btn><SureBtn sure={x.repeat ? t('This removes every time it repeats.') : t('You can add it again later.')} busy={a.busy} onPress={() => a.run(async () => { await save('DELETE', `/tasks/${id}`); router.back(); })}>{t('Delete')}</SureBtn></Two>}</>}>{a.note}
    {done && <Note title={t('Done!')}>{t('That is one more off your mind.')}</Note>}
    <Card><Row icon="clock" title={start} sub={x.endsAt && !x.allDay ? t('Until {time}', { time: time(x.endsAt) }) : null} />{x.place ? <Row icon="map-pin" title={x.place} /> : null}{x.repeat ? <Row icon="repeat" title={REPEATS().find((r) => r.v === x.repeat.freq)?.l ?? ''} sub={x.repeat.days?.map((d: number) => DAY_NAMES()[d - 1]).join(', ')} /> : null}<Row icon="eye" title={x.householdId ? t('{name} can see this', { name: homes.find((h) => h.id === x.householdId)?.name ?? t('Your group') }) : t('Only me')} />{x.reminders.length > 0 && <Row icon="bell" title={x.reminders.map((r: any) => (r.minutesBefore ? t('{time} before', { time: hours(r.minutesBefore) }) : t('At the time'))).join(', ')} />}</Card>{x.notes ? <><H>{t('Notes')}</H><P>{x.notes}</P></> : null}
  </Screen>;
}
export function Week() {
  const [back, setBack] = useState(0), s = plus(today(), -((now().weekday - 1) + back * 7)), g = useGet(`/plan/summary?${range(s, 7)}`), d = g.data, total = d ? Math.max(1, d.minutes.work + d.minutes.home + d.minutes.personal) : 1;
  return <Screen title={t('Your week')} backTo="/"><Seg options={[{ v: '0', l: t('This week') }, { v: '1', l: t('Last week') }]} value={String(back)} onChange={(v) => setBack(Number(v))} /><Wait of={g} />
    {d && <><Card><Bar good label={t('Tasks done')} right={t('{done} of {total} done', d.tasks)} value={d.tasks.total ? d.tasks.done / d.tasks.total * 100 : 0} /><Bar good label={t('Chores done')} right={t('{done} of {total} done', d.chores)} value={d.chores.total ? d.chores.done / d.chores.total * 100 : 0} /></Card>
      <H>{t('Where your time went')}</H><Card><Bar label={t('Work')} right={hours(Math.round(d.minutes.work))} value={d.minutes.work / total * 100} /><Bar label={t('Home')} right={hours(Math.round(d.minutes.home))} value={d.minutes.home / total * 100} /><Bar label={t('Personal')} right={hours(Math.round(d.minutes.personal))} value={d.minutes.personal / total * 100} /></Card><Small>{t('Only items with a start and end time are counted.')}</Small>
      {d.open.length > 0 && <><H>{t('Still open')}</H><Card>{d.open.slice(0, 12).map((o: any, n: number) => <Row key={n} title={o.title} sub={date(o.day)} onPress={() => go(`/task/${o.id}?day=${o.day}`)} />)}</Card></>}</>}
  </Screen>;
}
/** The words that alerts carry as short codes. */
export const ALERT_WORDS = (b: string) => ({ chore_assigned: t('This chore is now yours'), exchange_asked: t('Someone asked to swap this chore with you'), exchange_accepted: t('Your swap was accepted'), exchange_declined: t('Your swap was declined'), chore_due: t('Your turn'), daily: t('Your day is ready'), weekly: t('Your week is ready'), bill_due: t('Due soon'), bill_today: t('Due today'), expiring: t('Use soon'), expired: t('Expires today'), occasion: t('Coming up'), reminder: t('Reminder'), budget_80: t('You have used 80% of this budget'), budget_100: t('You have reached this budget'), settle_asked: t('Someone says they paid you back'), screen_over: t('That is a lot of screen today. How about putting the phone down for a bit?'), bedtime: t('Time to wind down for bed'), day_check: t('How was your day?'), chat_new: t('New message') } as Record<string, string>)[b] ?? b;
export function Alerts() {
  const g = useGet<any[]>('/alerts'), ex = useGet<any[]>('/exchanges'), me = useStore((s) => s.me), [f, setF] = useState('all'), a = useAct(), asked = (ex.data ?? []).filter((x) => x.toId === me.id), list = (g.data ?? []).filter((x) => f === 'all' || x.state === f);
  return <Screen title={t('Alerts')} backTo="/" action={{ label: t('Settings'), onPress: () => go('/settings/alerts') }}><Seg options={[{ v: 'all', l: t('All') }, { v: 'missed', l: t('Missed') }, { v: 'done', l: t('Done') }]} value={f} onChange={setF} /><Wait of={g} />{a.note}
    {asked.length > 0 && <Card>{asked.map((x) => <Row key={x.id} icon="repeat" title={t('Someone wants to swap: {title}', { title: x.title })} onPress={() => go('/exchanges')} />)}</Card>}
    {g.data && !list.length && <Empty title={t('No alerts')} />}<Card>{list.map((x) => <Row key={x.id} title={x.title} sub={[ALERT_WORDS(x.body), when(x.plannedFor)].filter(Boolean).join(' · ')} right={x.state === 'missed' ? t('Missed') : null} onPress={() => { void api('POST', `/alerts/${x.id}/done`).catch(() => {}); if (x.link) go(x.link); }} />)}</Card>
    {list.some((x) => x.state !== 'done') && <Btn kind="line" busy={a.busy} onPress={() => a.run(() => save('POST', '/alerts/read'))}>{t('Mark all as read')}</Btn>}<Small>{t('Alerts stay here for 30 days.')}</Small></Screen>;
}
export function AlertSettings() {
  const s = useStore((x) => x.me.alerts), a = useAct(), put = (p: object) => a.run(async () => { await patchMe({ alerts: p }); });
  const names: [string, string][] = [['tasks', t('Tasks and appointments')], ['chores', t('Chores')], ['bills', t('Bills')], ['groceries', t('Groceries and expiry')], ['wellness', t('Health, sleep and screen time')], ['pregnancy', t('Pregnancy')], ['children', t('Children')], ['people', t('People and goals')], ['chat', t('Group chat')], ['summary', t('Daily summary')]];
  return <Screen title={t('Alert settings')} backTo="/alerts">{a.note}{Platform.OS === 'web' && <Note>{t('Alerts arrive on your phone. In a browser you see them in this list.')}</Note>}<Card>{names.map(([k, l]) => <Toggle key={k} title={l} on={!s.off.includes(k)} onChange={(v) => put({ off: v ? s.off.filter((x: string) => x !== k) : [...s.off, k] })} />)}</Card>
    <Card><Toggle title={t('Celebrate finished tasks')} sub={t('A small animation and vibration')} on={s.celebrate} onChange={(v) => put({ celebrate: v })} /></Card><H>{t('Quiet hours')}</H><Two><TimeField optional label={t('From')} value={s.quietFrom ?? ''} onChange={(v) => put({ quietFrom: v || null })} /><TimeField optional label={t('To')} value={s.quietTo ?? ''} onChange={(v) => put({ quietTo: v || null })} /></Two>
    <Card><Toggle title={t('Let critical reminders through')} sub={t('Only ones you mark critical, such as medicine')} on={s.criticalInQuiet} onChange={(v) => put({ criticalInQuiet: v })} /></Card><H>{t('Daily summary')}</H><TimeField optional label={t('Time')} value={s.dailyAt ?? ''} onChange={(v) => put({ dailyAt: v || null })} /></Screen>;
}
export function ScoreView() {
  const g = useGet('/points'), me = useStore((s) => s.me), home = useStore((s) => s.home), health = me.modules.includes('health'), week = useGet(health ? `/score?from=${plus(today(), -6)}&to=${today()}` : null), ours = useGet(home ? `/households/${home}/score?from=${plus(today(), -6)}&to=${today()}` : null);
  const names: Record<string, string> = { getting_done: t('Getting things done'), home: t('Home'), food: t('Meals cooked as planned'), moving: t('Moving'), sleep: t('Sleep'), screen: t('Screen time'), water: t('Water') }, d = week.data?.days.at(-1);
  return <Screen title={t('Lifeora score')} backTo="/"><Wait of={g} />{g.data && <Card><Row title={t('Your score')} sub={t('Only you can see it')} right="" /><P size={56} w={700} center style={{ paddingVertical: 12 }} accessibilityLabel={t('Your score is {n}', { n: g.data.score })}>{g.data.score}</P></Card>}
    <Note>{t('It goes up by 1 when you finish a task or chore on its day, and down by 1 when one is missed. It never goes below 0.')}</Note>
    {d && d.areas.length > 0 && <><H>{t('Today’s healthy day')}</H><Card><Bar good label={t('Overall')} right={`${d.total} / 100`} value={d.total} />{d.areas.map((x: any) => <Bar key={x.area} good label={names[x.area]!} right={`${x.score}`} value={x.score} />)}</Card><Small>{t('This is for encouragement. It is not a medical measure. Parts you do not use never lower it.')}</Small></>}
    {ours.data?.total != null && <><H>{t('Your home this week')}</H><Card>{ours.data.chores.planned > 0 && <Bar good label={t('Chores')} right={t('{done} of {total} done', { done: ours.data.chores.done, total: ours.data.chores.planned })} value={ours.data.chores.done / ours.data.chores.planned * 100} />}{ours.data.meals.planned > 0 && <Bar good label={t('Meals')} right={t('{done} of {total} done', { done: ours.data.meals.done, total: ours.data.meals.planned })} value={ours.data.meals.done / ours.data.meals.planned * 100} />}</Card></>}
    {g.data?.recent.length > 0 && <><H>{t('Recent')}</H><Card>{g.data.recent.slice(0, 20).map((p: any, n: number) => <Row key={n} title={p.title} sub={when(p.at)} right={p.amount > 0 ? '+1' : '−1'} strong />)}</Card></>}</Screen>;
}
