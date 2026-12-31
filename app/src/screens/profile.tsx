import * as LocalAuthentication from 'expo-local-authentication';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { RECORDS, type RecordKind } from '@lifeora/shared';
import { date, when } from '@/lib/dates';
import { t } from '@/lib/i18n';
import { box } from '@/lib/keep';
import { agree, api, hasAgreed, newId, patchMe, save, signOut, unlock, useGet, useStore } from '@/lib/store';
import { Btn, Card, Chips, Empty, Field, go, H, Logo, Note, P, Row, Screen, Small, SureBtn, Tiles, Toggle, useAct, Wait } from '@/ui/kit';
import { C } from '@/ui/theme';
import { AgreeFirst, COUNTRIES, Credit, CURRENCIES, deviceZone } from './start';
import { FORMS } from './records';

export function More() {
  const on = useStore((s) => s.me.modules) as string[], contact = useStore((s) => s.me.email ?? s.me.phone ?? undefined), own = useGet<any>('/owner/me'), has = (m: string, x: any) => (on.includes(m) ? [x] : []);
  return <Screen title={t('More')} tab><Tiles items={[...has('food', { title: t('Food'), sub: t('Pantry, recipes, lists'), to: '/food/lists', icon: 'shopping-cart', color: C.mint }), ...has('money', { title: t('Money'), sub: t('Spending and bills'), to: '/money', icon: 'credit-card', color: C.gold }), ...has('split', { title: t('Shared expenses'), sub: t('Who owes whom'), to: '/money/split', icon: 'pie-chart', color: C.lilac }), ...has('health', { title: t('Health'), sub: t('Sleep, steps, screen time'), to: '/health', icon: 'heart', color: C.pink }), ...has('pregnancy', { title: t('Pregnancy'), sub: t('Private to you'), to: '/pregnancy', icon: 'sun', color: C.pink }), ...has('children', { title: t('Children'), sub: t('Care and school'), to: '/children', icon: 'smile', color: C.gold }), ...has('people', { title: t('Family and friends'), sub: t('Birthdays and calls'), to: '/people', icon: 'gift', color: C.lilac }), ...has('people', { title: t('Goals and hobbies'), sub: t('Learning and skills'), to: '/growth', icon: 'target', color: C.mint }), ...has('journal', { title: t('Journal'), sub: t('Private to you'), to: '/journal', icon: 'book-open', color: C.pink }), { title: t('Lifeora score'), sub: t('Only you can see it'), to: '/score', icon: 'award', color: C.gold }, { title: t('Weather'), sub: t('Rain and laundry'), to: '/weather', icon: 'cloud', color: C.mint }]} />
    <Card><Row icon="user" title={t('Profile and settings')} sub={contact} onPress={() => go('/profile')} /><Row icon="layers" title={t('Choose what you see here')} onPress={() => go('/setup/modules?one=1')} /><Row icon="phone" title={t('Urgent help')} onPress={() => go('/help?kind=urgent')} />{own.data?.owner ? <Row icon="sliders" title={t('Owner page')} sub={t('Set AI limits for everyone')} onPress={() => go('/owner')} /> : null}</Card></Screen>;
}
/** The middle tab. Until the assistant is approved and built, it holds the group chats. */
export function Profile() {
  const me = useStore((s) => s.me), a = useAct();
  return <Screen title={t('Profile')} backTo="/more" action={{ label: t('Edit'), onPress: () => go('/profile/edit') }}><P size={20} w={700}>{me.name || t('Your name')}</P><Card><Row icon={me.email ? 'mail' : 'phone'} title={t('You sign in as')} sub={me.email ?? me.phone ?? ''} onPress={() => go('/setup/you?one=1')} /></Card>
    <Card><Row icon="globe" title={t('Language and currency')} onPress={() => go('/setup/language?one=1')} /><Row icon="user" title={t('About you')} sub={t('Email, phone, password, food and sleep times')} onPress={() => go('/setup/you?one=1')} /><Row icon="briefcase" title={t('Your work')} onPress={() => go('/setup/work?one=1')} /><Row icon="home" title={t('Your home and family')} onPress={() => go('/setup/family?one=1')} /><Row icon="layers" title={t('What Lifeora helps with')} onPress={() => go('/setup/modules?one=1')} /></Card>
    <Card><Row icon="users" title={t('Homes and groups')} onPress={() => go('/homes')} /><Row icon="message-square" title={t('Assistant settings')} onPress={() => go('/assistant')} /><Row icon="bell" title={t('Alert settings')} onPress={() => go('/settings/alerts')} /><Row icon="smartphone" title={t('Phone counting')} sub={t('Steps and screen time')} onPress={() => go('/health/phone')} /><Row icon="link" title={t('Email, calendar and shops')} sub={t('Not connected')} onPress={() => go('/connections')} /></Card>
    <Card><Row icon="lock" title={t('Privacy and data')} onPress={() => go('/privacy')} /><Row icon="monitor" title={t('Signed-in devices')} onPress={() => go('/devices')} /><Row icon="info" title={t('About Lifeora')} onPress={() => go('/about')} /></Card><Btn kind="line" busy={a.busy} onPress={() => a.run(async () => { await signOut(); })}>{t('Sign out')}</Btn><Credit /></Screen>;
}
export function ProfileEdit() {
  const me = useStore((s) => s.me), a = useAct(), [f, setF] = useState({ name: me.name ?? '', country: me.country, currency: me.currency, interests: me.interests.join(', ') }), put = (p: object) => setF((o) => ({ ...o, ...p })), here = deviceZone();
  return <Screen title={t('Edit my profile')} backTo="/profile" action={{ label: t('More settings'), onPress: () => go('/profile') }} foot={<Btn busy={a.busy} disabled={!f.name.trim()} onPress={() => a.run(async () => { await patchMe({ name: f.name, country: f.country, currency: f.currency, interests: f.interests.split(',').map((x: string) => x.trim()).filter(Boolean) }); router.back(); })}>{t('Save')}</Btn>}>{a.note}<Field label={t('Name')} value={f.name} onChange={(v) => put({ name: v })} autoComplete="name" /><Field label={t('Things you like, with commas')} value={f.interests} onChange={(v) => put({ interests: v })} /><H>{t('Country')}</H><Chips options={COUNTRIES()} value={f.country} onChange={(v) => put({ country: v })} /><H>{t('Currency')}</H><Chips options={CURRENCIES} value={f.currency} onChange={(v) => put({ currency: v })} /><H>{t('Time zone')}</H><P>{me.timeZone}</P>{here && here !== me.timeZone && <Btn kind="line" busy={a.busy} onPress={() => a.run(() => patchMe({ timeZone: here }))}>{t('Use this phone’s time zone: {zone}', { zone: here })}</Btn>}</Screen>;
}
export function About() {
  return <Screen title={t('About Lifeora')} backTo="/profile"><Logo size={88} /><P size={20} w={700}>Lifeora</P><P>{t('One place for your day, your home and the people you look after.')}</P><Card><Row icon="pen-tool" title={t('Designed by Harinder Kaur')} /><Row icon="shield" title={t('How Lifeora uses your information')} onPress={() => go('/facts')} /><Row icon="info" title={t('Version')} right="1.0.0" /></Card><Note title={t('Not medical advice')}>{t('Lifeora does not diagnose or treat. For any medical concern, talk to a doctor.')}</Note><Small>{t('Weather by Open-Meteo.com')}</Small></Screen>;
}
export const Connections = () => <Screen title={t('Email, calendar and shops')} backTo="/profile"><Note title={t('Not available yet')}>{t('Lifeora is not connected to your email, calendar or any shop, and reads nothing from them. They will appear here when they are ready, and each one will ask you first.')}</Note></Screen>;

const LOCK = 'lifeora:lock';
export function Privacy() {
  const me = useStore((s) => s.me), a = useAct(), [lock, setLock] = useState(false), [msg, setMsg] = useState('');
  useEffect(() => { void box.get<boolean>(LOCK).then((v) => setLock(!!v)); }, []);
  const names: [string, string, string][] = [['health', t('Health and wellness'), t('Sleep, medicines, weight and more')], ['pregnancy', t('Pregnancy and motherhood'), ''], ['children', t('Children'), '']];
  const download = () => a.run(async () => {
    const text = JSON.stringify(await api('GET', '/me/export'), null, 2);
    if (Platform.OS === 'web') { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), x = document.createElement('a'); x.href = url; x.download = 'lifeora-my-data.json'; x.click(); URL.revokeObjectURL(url); }
    else { const f = new File(Paths.cache, 'lifeora-my-data.json'); f.create({ overwrite: true }); f.write(text); try { await Sharing.shareAsync(f.uri, { mimeType: 'application/json' }); } finally { f.delete(); } }
    setMsg(t('Your data is ready.'));
  });
  return <Screen title={t('Privacy and data')} backTo="/profile">{a.note}{msg ? <Note>{msg}</Note> : null}<H>{t('What Lifeora may store')}</H><Card>{names.map(([k, l, d]) => <Toggle key={k} title={l} sub={d} on={hasAgreed(me, k)} onChange={(v) => a.run(() => agree(k, v))} />)}</Card><Small>{t('Turning one off stops anything new being saved there. What is already saved stays until you delete it.')}</Small>
    <H>{t('What my home or group can see')}</H><Card><Toggle title={t('My diet and foods to avoid')} sub={t('So meals are safe for everyone')} on={me.sharing?.food === 'household'} onChange={(v) => a.run(() => patchMe({ sharing: { food: v ? 'household' : 'me' } }))} /><Row icon="share-2" title={t('Private records I share')} onPress={() => go('/privacy/shares')} /></Card>
    {Platform.OS !== 'web' && <><H>{t('Lock')}</H><Card><Toggle title={t('Lock private sections')} sub={t('Asks for your face, finger or phone code')} on={lock} onChange={(v) => a.run(async () => { if (!(await LocalAuthentication.getEnrolledLevelAsync())) { setMsg(t('Set a screen lock on your phone first.')); return; } if ((await LocalAuthentication.authenticateAsync({ promptMessage: t('Unlock Lifeora') })).success) { await box.set(LOCK, v); setLock(v); unlock(); } })} /></Card></>}
    <H>{t('Your data')}</H><Btn kind="line" icon="download" busy={a.busy} onPress={download}>{t('Download my data')}</Btn><SureBtn busy={a.busy} sure={t('Your account closes now. After 7 days everything is deleted for good and cannot be brought back.')} onPress={() => a.run(async () => { await api('DELETE', '/me', undefined, { 'x-confirm': 'delete' }); await signOut(); })}>{t('Delete my account')}</SureBtn></Screen>;
}
/** Agreement first, then the phone's own lock if the person turned it on. */
/** The phone lock on private sections. It opens for five minutes at a time. */
export function usePrivateLock() {
  const at = useStore((s) => s.unlocked), [lock, setLock] = useState<boolean | null>(Platform.OS === 'web' ? false : null), [tick, setTick] = useState(() => Date.now());
  useEffect(() => { if (Platform.OS !== 'web') void box.get<boolean>(LOCK).then((v) => setLock(!!v)); const x = setInterval(() => setTick(Date.now()), 30_000); return () => clearInterval(x); }, []);
  return { known: lock !== null, locked: lock === null || lock && Math.max(tick, at) - at > 5 * 60_000, ask: async () => { if ((await LocalAuthentication.authenticateAsync({ promptMessage: t('Unlock Lifeora') })).success) unlock(); } };
}
export function Gate({ category, title, backTo = '/more', children }: { category?: string; title: string; backTo?: string; children: ReactNode }) {
  const me = useStore((s) => s.me), lock = usePrivateLock(), a = useAct();
  if (category && !hasAgreed(me, category)) return <AgreeFirst category={category} title={title} backTo={backTo} />;
  if (!lock.known) return <Screen title={title} backTo={backTo}>{null}</Screen>;
  if (lock.locked) return <Screen title={title} backTo={backTo}><Empty title={t('This section is locked')}>{t('Unlock it to continue.')}</Empty><Btn icon="unlock" busy={a.busy} onPress={() => a.run(lock.ask)}>{t('Unlock')}</Btn></Screen>;
  return <>{children}</>;
}
const SHARE_KINDS: RecordKind[] = ['checkup', 'checklist', 'pregnancyNote', 'medicine', 'activity', 'symptom', 'weight', 'mood', 'healthGoal', 'routine'];
export function Shares() {
  const me = useStore((s) => s.me), g = useGet<any[]>('/shares'), homes = me.households as any[], [hid, setHid] = useState(homes[0]?.id ?? ''), home = useGet(hid ? `/households/${hid}` : null), others = (home.data?.members ?? []).filter((m: any) => m.personId !== me.id), [who, setWho] = useState(''), person = who || others[0]?.personId, a = useAct(), theirs = (g.data ?? []).filter((x) => !x.mine && x.kind), forms = FORMS();
  return <Screen title={t('Sharing')} backTo="/privacy"><Wait of={g} />{a.note}<P>{t('Nothing is shared unless you turn it on here. They can see it, not change it.')}</P>{!homes.length && <Empty title={t('You are not in a home or group yet')} />}{homes.length > 1 && <Chips options={homes.map((h) => ({ v: h.id, l: h.name }))} value={hid} onChange={(v) => { setHid(v); setWho(''); }} />}
    {others.length > 0 && g.data && <><Chips options={others.map((m: any) => ({ v: m.personId, l: m.name }))} value={person} onChange={setWho} /><Card>{SHARE_KINDS.map((k) => { const s = g.data!.find((x) => x.mine && x.personId === person && x.kind === k); return <Toggle key={k} title={forms[k]!.title} sub={RECORDS[k].group === 'pregnancy' ? t('Pregnancy') : t('Health')} on={!!s} onChange={(v) => a.run(() => (v ? save('POST', '/shares', { id: newId(), personId: person, kind: k }) : save('DELETE', `/shares/${s.id}`)))} />; })}</Card></>}{home.data && !others.length && <Small>{t('Invite someone to your home or group first.')}</Small>}
    {theirs.length > 0 && <><H>{t('Shared with you')}</H>{theirs.map((x) => <Theirs key={x.id} s={x} />)}</>}</Screen>;
}
function Theirs({ s }: { s: any }) { const f = FORMS()[s.kind as RecordKind], g = useGet<any[]>(`/records?kinds=${s.kind}&of=${s.ownerId}`); return f ? <Card><Row title={f.title} strong right="" />{(g.data ?? []).slice(0, 10).map((r) => { const [x, y] = f.show(r.data, r); return <Row key={r.id} title={x} sub={[y, date(r.day)].filter(Boolean).join(' · ')} />; })}</Card> : null; }
export function Devices() {
  const g = useGet<any[]>('/me/devices'), a = useAct();
  return <Screen title={t('Signed-in devices')} backTo="/profile"><Wait of={g} />{a.note}<Card>{(g.data ?? []).map((d) => <Row key={d.id} icon="smartphone" title={d.label || t('Unknown device')} sub={d.current ? t('This device') : t('Last used {when}', { when: when(d.lastSeenAt) })} onPress={d.current ? undefined : () => a.run(() => save('DELETE', `/me/devices/${d.id}`))} />)}</Card><Small>{t('Tap a device to sign it out.')}</Small>{(g.data?.length ?? 0) > 1 && <Btn kind="line" busy={a.busy} onPress={() => a.run(() => save('DELETE', '/me/devices/others'))}>{t('Sign out all other devices')}</Btn>}</Screen>;
}
