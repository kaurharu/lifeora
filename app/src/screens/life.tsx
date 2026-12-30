import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';
import { dueFromLastPeriod, pregnancyWeek, showMoney, toMinor } from '@lifeora/shared';
import { date, plus, today } from '@/lib/dates';
import { lang, t } from '@/lib/i18n';
import { newId, save, useGet, useStore } from '@/lib/store';
import { Btn, Card, Chips, Empty, Field, go, H, Note, P, Row, Screen, Small, SureBtn, Toggle, Two, useAct, Wait } from '@/ui/kit';
import { DateField } from '@/ui/when';
import { RecordList, useRecords } from './records';

const record = (kind: string, data: object, id = newId(), day = today()) => save('PUT', `/records/${kind}/${id}`, { day, data });

export function Pregnancy() {
  const g = useRecords(['pregnancy']), r = g.data?.find((x) => x.data.stage !== 'ended'), a = useAct();
  if (!g.data) return <Screen title={t('Pregnancy and motherhood')} backTo="/more"><Wait of={g} /></Screen>;
  if (!r) return <PregnancyStart />;
  const born = r.data.stage === 'after_birth', w = pregnancyWeek(r.data.dueOn, today());
  return <Screen title={t('Pregnancy and motherhood')} backTo="/more" action={{ label: t('Sharing'), onPress: () => go('/privacy/shares') }}>{a.note}
    {born ? <Note title={t('After birth')}>{t('Be gentle with yourself. Rest when you can, and ask for help.')}</Note> : <Card><Row title={t('Week {w}, day {d}', { w: w.week, d: w.day })} sub={w.daysLeft >= 0 ? t('{n} days to {date}', { n: w.daysLeft, date: date(r.data.dueOn) }) : t('Past the due date. Your doctor will guide you.')} strong right={r.data.from === 'doctor' ? t('Doctor’s date') : t('Estimate')} /></Card>}
    <Btn kind="line" icon="phone" onPress={() => go('/help?kind=urgent')}>{t('Something feels wrong')}</Btn>
    <RecordList kind="pregnancyNote" limit={3} /><RecordList kind="checkup" /><RecordList kind="checklist" compact /><RecordList kind="providerReminder" compact />{born && <RecordList kind="checkin" />}{born && <Btn kind="line" onPress={() => go('/children')}>{t('Baby care')}</Btn>}
    {!born && <Btn busy={a.busy} onPress={() => a.run(() => record('pregnancy', { ...r.data, stage: 'after_birth' }, r.id, r.day))}>{t('My baby is here')}</Btn>}<Btn kind="line" onPress={() => go('/pregnancy/date')}>{t('Change the due date')}</Btn><Btn kind="line" onPress={() => go('/pregnancy/end')}>{t('Stop tracking')}</Btn>
    <Small>{t('Lifeora keeps records. It does not give medical advice. Your doctor or midwife comes first.')}</Small></Screen>;
}
export function PregnancyStart() {
  const g = useRecords(['pregnancy']), old = g.data?.find((x) => x.data.stage !== 'ended'), a = useAct(), [from, setFrom] = useState('doctor'), [day, setDay] = useState(''), due = from === 'last_period' && day ? dueFromLastPeriod(day) : day, good = !!due && due > plus(today(), -30) && due < plus(today(), 300);
  return <Screen title={old ? t('Change the due date') : t('Pregnancy and motherhood')} backTo={old ? '/pregnancy' : '/more'} foot={<Btn busy={a.busy} disabled={!good} onPress={() => a.run(async () => { await record('pregnancy', { dueOn: due, from, stage: old?.data.stage ?? 'pregnant' }, old?.id, old?.day); if (old) router.back(); })}>{t('Save')}</Btn>}>{a.note}<P>{t('How do you want to set the date?')}</P><Chips options={[{ v: 'doctor', l: t('Due date from my doctor') }, { v: 'mine', l: t('A due date I know') }, { v: 'last_period', l: t('First day of my last period') }]} value={from} onChange={setFrom} /><DateField label={from === 'last_period' ? t('First day of my last period') : t('Due date')} value={day} onChange={setDay} />{from === 'last_period' && good && <Note title={t('Due around {date}', { date: date(due) })}>{t('This is only an estimate. Your doctor’s date is better.')}</Note>}{!!day && !good && <Note bad>{t('Check this date.')}</Note>}
    {!old && <><Small>{t('Already had your baby? Save the date, then tap “My baby is here”.')}</Small></>}</Screen>;
}
/** No reason is asked for, and the words stay neutral. */
export function PregnancyEnd() {
  const a = useAct(), end = (records: 'keep' | 'delete') => a.run(async () => { await save('POST', '/pregnancy/end', { records }); router.replace('/more' as any); });
  return <Screen title={t('Stop tracking')} backTo="/pregnancy">{a.note}<P>{t('All reminders stop right away. You do not need to say why.')}</P><Btn busy={a.busy} onPress={() => end('keep')}>{t('Stop, and keep my records private')}</Btn><Btn kind="line" busy={a.busy} onPress={() => end('delete')}>{t('Stop, and delete my records')}</Btn><Btn kind="line" onPress={() => go('/help?kind=crisis')}>{t('I would like to talk to someone')}</Btn></Screen>;
}

const ageOf = (born: string) => { const [y, m, d] = born.split('-').map(Number), [Y, M, D] = today().split('-').map(Number), n = (Y! - y!) * 12 + (M! - m!) - (D! < d! ? 1 : 0); return { months: n, text: n < 24 ? t('{n} months', { n: Math.max(0, n) }) : t('{n} years', { n: Math.floor(n / 12) }) }; };
export function Children() {
  const g = useGet<any[]>('/children');
  return <Screen title={t('Children')} backTo="/more"><Wait of={g} />{g.data && !g.data.length && <Empty title={t('No children added yet')}>{t('Add a child to keep their health, school and activities together.')}</Empty>}<Card>{(g.data ?? []).map((c) => <Row key={c.id} title={c.data.name} sub={[ageOf(c.data.bornOn).text, c.mine ? null : t('Shared with you')].filter(Boolean).join(', ')} onPress={() => go(`/child?id=${c.id}`)} />)}</Card><Btn icon="plus" onPress={() => go('/child/edit')}>{t('Add a child')}</Btn><Small>{t('Children do not have their own accounts. Only you and the carers you choose see this.')}</Small></Screen>;
}
export function ChildView() {
  const { id } = useLocalSearchParams<{ id: string }>(), g = useGet<any[]>('/children'), c = g.data?.find((x) => x.id === id), a = useAct(), homes = useStore((s) => s.me.households) as any[], home = useGet(homes[0] ? `/households/${homes[0].id}` : null), me = useStore((s) => s.me.id);
  if (!c) return <Screen title={t('Child')} backTo="/children"><Wait of={g} />{g.data && <Note bad>{t('This is private, or it is no longer here.')}</Note>}</Screen>;
  const d = c.data, baby = ageOf(d.bornOn).months < 36, quick = (kind: string, data: object) => a.run(() => save('PUT', `/records/${kind}/${newId()}`, { day: today(), at: new Date().toISOString(), childId: id, data })), others = (home.data?.members ?? []).filter((m: any) => m.personId !== me);
  return <Screen title={d.name} backTo="/children" action={c.mine ? { label: t('Edit'), onPress: () => go(`/child/edit?id=${id}`) } : undefined}>{a.note}<Card><Row title={ageOf(d.bornOn).text} sub={[d.allergies.length ? t('Avoid: {list}', { list: d.allergies.join(', ') }) : null, d.bloodGroup && t('Blood group {b}', { b: d.bloodGroup })].filter(Boolean).join('. ') || null} />{d.doctor ? <Row icon="plus-square" title={t('Doctor')} sub={d.doctor} /> : null}{d.emergency ? <Row icon="phone" title={t('In an emergency')} sub={d.emergency} /> : null}</Card><Btn kind="line" icon="phone" onPress={() => go('/help?kind=urgent')}>{t('I need medical help for my child')}</Btn>
    {baby && <><H>{t('Add quickly')}</H><Two><Btn kind="line" busy={a.busy} onPress={() => quick('diaper', { type: 'wet' })}>{t('Wet diaper')}</Btn><Btn kind="line" busy={a.busy} onPress={() => quick('diaper', { type: 'dirty' })}>{t('Dirty diaper')}</Btn></Two><RecordList kind="feed" child={id} limit={3} /><RecordList kind="diaper" child={id} limit={3} /><RecordList kind="babySleep" child={id} limit={3} /></>}
    <RecordList kind="childActivity" child={id} compact /><RecordList kind="vaccination" child={id} /><RecordList kind="growth" child={id} limit={3} /><RecordList kind="childHealth" child={id} limit={3} />{!baby && <RecordList kind="school" child={id} compact />}
    {c.mine && others.length > 0 && <><H>{t('Who else cares for {name}?', { name: d.name })}</H><Card>{others.map((m: any) => <Toggle key={m.personId} title={m.name} sub={t('Can see and add to this profile')} on={c.caregivers.includes(m.personId)} onChange={(on) => a.run(() => save('PUT', `/children/${id}/caregivers/${m.personId}`, { on }))} />)}</Card></>}</Screen>;
}
export function ChildEdit() { const { id } = useLocalSearchParams<{ id?: string }>(), g = useGet<any[]>(id ? '/children' : null), old = g.data?.find((c) => c.id === id); return id && !old ? <Screen title={t('Child')} backTo="/children"><Wait of={g} /></Screen> : <ChildForm key={id} old={old} />; }
function ChildForm({ old }: { old?: any }) {
  const a = useAct(), d = old?.data, [f, setF] = useState({ name: d?.name ?? '', bornOn: d?.bornOn ?? '', allergies: (d?.allergies ?? []).join(', '), bloodGroup: d?.bloodGroup ?? '', doctor: d?.doctor ?? '', emergency: d?.emergency ?? '', note: d?.note ?? '' }), put = (p: object) => setF((o) => ({ ...o, ...p })), id = old?.id ?? newId(), some = (k: 'bloodGroup' | 'doctor' | 'emergency' | 'note') => (f[k].trim() ? { [k]: f[k].trim() } : {});
  return <Screen title={old ? t('Edit profile') : t('Add a child')} backTo="/children" foot={<Btn busy={a.busy} disabled={!f.name.trim() || !f.bornOn || f.bornOn > today()} onPress={() => a.run(async () => { await save('PUT', `/children/${id}`, { name: f.name, bornOn: f.bornOn, allergies: f.allergies.split(',').map((x: string) => x.trim()).filter(Boolean), ...some('bloodGroup'), ...some('doctor'), ...some('emergency'), ...some('note') }); if (old) router.back(); else router.replace(`/child?id=${id}` as any); })}>{t('Save')}</Btn>}>{a.note}<Field label={t('Name')} value={f.name} onChange={(v) => put({ name: v })} /><DateField label={t('Date of birth')} value={f.bornOn} onChange={(v) => put({ bornOn: v })} /><Field label={t('Allergies, with commas')} value={f.allergies} onChange={(v) => put({ allergies: v })} /><Field label={t('Blood group')} value={f.bloodGroup} onChange={(v) => put({ bloodGroup: v.slice(0, 20) })} /><Field label={t('Doctor and phone')} value={f.doctor} onChange={(v) => put({ doctor: v })} /><Field label={t('Who to call in an emergency')} value={f.emergency} onChange={(v) => put({ emergency: v })} /><Field area label={t('Note')} value={f.note} onChange={(v) => put({ note: v })} />{old && <SureBtn busy={a.busy} sure={t('The profile disappears for you and every carer.')} onPress={() => a.run(async () => { await save('DELETE', `/children/${old.id}`); router.replace('/children' as any); })}>{t('Delete')}</SureBtn>}</Screen>;
}

export function PeopleHub() {
  const g = useRecords(['occasion']), y = Number(today().slice(0, 4)), next = (g.data ?? []).map((r) => { const at = (n: number) => `${n}-${String(r.data.month).padStart(2, '0')}-${String(Math.min(r.data.dayOfMonth, new Date(n, r.data.month, 0).getDate())).padStart(2, '0')}`; return { r, on: at(y) >= today() ? at(y) : at(y + 1) }; }).sort((a, b) => a.on.localeCompare(b.on)).slice(0, 4);
  return <Screen title={t('Family and friends')} backTo="/more">{next.length > 0 && <><H>{t('Coming up')}</H><Card>{next.map(({ r, on }) => <Row key={r.id} icon="gift" title={r.data.title} sub={date(on)} onPress={() => go(`/record?kind=occasion&id=${r.id}`)} />)}</Card></>}<Contacts /><RecordList kind="occasion" compact limit={6} /><RecordList kind="followUp" /><RecordList kind="invitation" /><Btn kind="line" onPress={() => go('/growth')}>{t('Goals, learning and hobbies')}</Btn></Screen>;
}
function Contacts() {
  const g = useRecords(['contact']);
  return <><H>{t('People')}</H><Wait of={g} /><Card>{(g.data ?? []).map((r) => <Row key={r.id} title={r.data.name} sub={r.data.relation} onPress={() => go(`/person?id=${r.id}`)} />)}<Row icon="plus" title={t('Add')} onPress={() => go('/record?kind=contact')} /></Card></>;
}
export function Person() {
  const { id } = useLocalSearchParams<{ id: string }>(), g = useRecords(['contact', 'gift']), r = g.data?.find((x) => x.id === id), a = useAct(), cur = useStore((s) => s.me.currency), [f, setF] = useState({ title: '', budget: '' }), gifts = (g.data ?? []).filter((x) => x.kind === 'gift' && x.data.contactId === id), n = f.budget ? toMinor(f.budget, cur) : null;
  if (!r) return <Screen title={t('Person')} backTo="/people"><Wait of={g} /></Screen>;
  const d = r.data;
  return <Screen title={d.name} backTo="/people" action={{ label: t('Edit'), onPress: () => go(`/record?kind=contact&id=${id}`) }}>{a.note}<Card>{d.phone ? <Row icon="phone" title={t('Call')} sub={d.phone} onPress={() => void Linking.openURL(`tel:${d.phone.replace(/[^+\d]/g, '')}`).catch(() => {})} /> : null}{d.email ? <Row icon="mail" title={t('Email')} sub={d.email} onPress={() => void Linking.openURL(`mailto:${encodeURIComponent(d.email)}`).catch(() => {})} /> : null}{d.likes ? <Row icon="heart" title={t('What they like')} sub={d.likes} /> : null}{d.sizes ? <Row icon="tag" title={t('Sizes')} sub={d.sizes} /> : null}{d.note ? <Row title={t('Note')} sub={d.note} /> : null}</Card>
    <H>{t('Gift ideas')}</H><Card>{gifts.map((x) => <Row key={x.id} title={x.data.title} sub={x.data.budget ? showMoney(x.data.budget, x.data.currency ?? cur, lang()) : null} done={x.data.given} onDone={(v) => a.add(() => record('gift', { ...x.data, given: v }, x.id, x.day))} />)}</Card><Field label={t('Gift idea')} value={f.title} onChange={(v) => setF({ ...f, title: v })} /><Field label={t('Budget, {currency}', { currency: cur })} keyboardType="decimal-pad" value={f.budget} onChange={(v) => setF({ ...f, budget: v })} /><Btn kind="line" busy={a.busy} disabled={!f.title.trim() || (!!f.budget && n === null)} onPress={() => a.run(async () => { await record('gift', { contactId: id, title: f.title, ...(n && { budget: n, currency: cur }) }); setF({ title: '', budget: '' }); })}>{t('Add gift idea')}</Btn></Screen>;
}

export function Growth() {
  const g = useRecords(['hobby', 'course']), time = useGet<any[]>(`/records?kinds=hobbyTime&from=${plus(today(), -6)}&to=${today()}`), a = useAct(), hobbies = (g.data ?? []).filter((r) => r.kind === 'hobby'), courses = (g.data ?? []).filter((r) => r.kind === 'course' && r.data.done < r.data.total);
  const spent = (id: string) => (time.data ?? []).filter((x) => x.data.hobbyId === id).reduce((s, x) => s + x.data.minutes, 0);
  return <Screen title={t('Goals, learning and hobbies')} backTo="/more">{a.note}<Btn icon="zap" onPress={() => go('/growth-ideas')}>{t('Suggest something new for me')}</Btn><RecordList kind="goal" compact />
    {courses.length > 0 && <><H>{t('Keep learning')}</H><Card>{courses.map((r) => <Row key={r.id} title={r.data.title} sub={t('{done} of {total} done', r.data)} done={false} onDone={() => a.add(() => record('course', { ...r.data, done: r.data.done + 1 }, r.id, r.day))} onPress={r.data.url ? () => void Linking.openURL(r.data.url).catch(() => {}) : undefined} />)}</Card><Small>{t('Tick to mark one more lesson as done.')}</Small></>}<RecordList kind="course" compact />
    {hobbies.length > 0 && <><H>{t('Time for what you love')}</H><Card>{hobbies.map((r) => <Row key={r.id} icon="plus-circle" title={t('{name}: add 30 minutes', { name: r.data.name })} sub={t('{a} of {b} minutes this week', { a: spent(r.id), b: r.data.minutesPerWeek })} onPress={() => a.run(() => record('hobbyTime', { hobbyId: r.id, minutes: 30 }))} />)}</Card></>}<RecordList kind="hobby" compact /><RecordList kind="skill" compact /><RecordList kind="certificate" compact /><RecordList kind="achievement" /></Screen>;
}
