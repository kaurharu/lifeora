import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { countryOf, DIAL, type DialCountry, needsCountry, readContact } from '@lifeora/shared';
import { DAY_NAMES } from '@/lib/dates';
import { setGuestLanguage, t, useLang } from '@/lib/i18n';
import { agree, api, patchMe, signIn, signOut, useStore } from '@/lib/store';
import { Btn, Card, Chips, Field, H, Label, Logo, Note, P, Row, Screen, Small, Toggle, Two, useAct } from '@/ui/kit';
import { TimeField } from '@/ui/when';
import { Platform } from 'react-native';
import { Facts } from './facts';
import { HowYouSignIn, PasswordField, phoneOf } from './account';

export const Credit = () => <P size={13} w={600} center>{t('Designed by Harinder Kaur')}</P>;

export function Welcome() {
  const lang = useLang(), [typed, setTyped] = useState(''), [land, setLand] = useState<DialCountry>(() => countryOf(deviceZone())), [wrong, setWrong] = useState(false), to = readContact(typed, land), [code, setCode] = useState(''), [sent, setSent] = useState(false), [adult, setAdult] = useState(false), [facts, setFacts] = useState(false), [byPassword, setByPassword] = useState(false), [password, setPassword] = useState(''), a = useAct(), [, again] = useState(0);
  const device = Platform.select({ ios: 'iPhone', android: 'Android phone', default: 'Web browser' });
  const ask = () => { if (!to) { setWrong(true); return; } void a.run(async () => { await api('POST', '/auth/code', { to }); setCode(''); setSent(true); }); };
  const enter = () => a.run(async () => { const r = await api('POST', '/auth/password', { to, password, device }); await signIn(r.token); });
  if (facts) return <Facts onBack={() => setFacts(false)} />;
  if (sent) return <Screen title={t('Enter your code')} action={{ label: t('Change'), onPress: () => setSent(false) }} foot={<Btn busy={a.busy} disabled={code.length < 6 || !adult} onPress={() => a.run(async () => { const r = await api('POST', '/auth/verify', { to, code, adult, device }); await signIn(r.token); })}>{t('Continue')}</Btn>}>
    <P>{t('We sent a 6-digit code to {to}.', { to: to ?? '' })}</P>{a.note}
    <Field label={t('Code')} value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" autoFocus />
    <Card><Row title={t('I am 18 or older')} sub={t('Lifeora accounts are for adults. Children can be added as profiles later.')} done={adult} onDone={setAdult} /></Card>
    <Btn kind="line" onPress={() => a.run(() => api('POST', '/auth/code', { to }))}>{t('Send a new code')}</Btn>
  </Screen>;
  if (byPassword) return <Screen title={t('Sign in')} action={{ label: t('Change'), onPress: () => { setByPassword(false); setPassword(''); } }} foot={<Btn busy={a.busy} disabled={!password} onPress={enter}>{t('Sign in')}</Btn>}>{a.note}
    <P>{t('You sign in as {to}.', { to: to ?? '' })}</P><PasswordField label={t('Password')} value={password} onChange={setPassword} onSubmit={() => { if (password) void enter(); }} />
    <Small>{t('No password yet, or forgot it? A code always works. Then set a new password in About you.')}</Small><Btn kind="line" busy={a.busy} onPress={ask}>{t('Send me a code')}</Btn>
  </Screen>;
  return <Screen title={t('Welcome to Lifeora')}>
    <Logo size={96} /><P size={20} w={600}>{t('One place for your day, your home and the people you look after.')}</P>
    <Chips options={[{ v: 'en', l: 'English' }, { v: 'hi', l: 'हिन्दी' }]} value={lang} onChange={(v) => { setGuestLanguage(v); again((n) => n + 1); }} />{a.note}
    <Field label={t('Phone number or email')} value={typed} onChange={(v) => { setTyped(v); setWrong(false); }} autoCapitalize="none" autoCorrect={false} autoComplete="username" keyboardType="email-address" onSubmitEditing={ask} />
    {needsCountry(typed) && <><Label>{t('Which country is this number from?')}</Label><Chips options={COUNTRIES().map((c) => ({ v: c.v, l: `${c.l} +${DIAL[c.v as DialCountry]}` }))} value={land} onChange={(v) => { setLand(v); setWrong(false); }} />{to && <Small>{t('We will send the code to {to}.', { to })}</Small>}</>}
    {wrong && <Note bad title={t('Please check this')}>{typed.includes('@') ? t('This email is not complete. It should look like name@example.com.') : t('This does not look like a full phone number or email. Check the digits and the country. For a country not listed, start with + and its code.')}</Note>}
    <Btn busy={a.busy} disabled={!typed.trim()} onPress={ask}>{t('Send me a code')}</Btn><Btn kind="line" disabled={!typed.trim()} onPress={() => (to ? setByPassword(true) : setWrong(true))}>{t('Use my password')}</Btn>
    <Small>{t('By continuing you agree to how Lifeora uses your information.')}</Small><Btn kind="line" onPress={() => setFacts(true)}>{t('How Lifeora uses your information')}</Btn>
    <View style={{ paddingTop: 12 }}><Credit /></View>
  </Screen>;
}

export const CURRENCIES = [{ v: 'INR', l: '₹ INR' }, { v: 'AUD', l: 'A$ AUD' }, { v: 'USD', l: '$ USD' }, { v: 'GBP', l: '£ GBP' }, { v: 'EUR', l: '€ EUR' }, { v: 'CAD', l: 'C$ CAD' }, { v: 'NZD', l: 'NZ$ NZD' }, { v: 'AED', l: 'AED' }];
export const COUNTRIES = () => [{ v: 'IN', l: t('India') }, { v: 'AU', l: t('Australia') }, { v: 'US', l: t('United States') }, { v: 'GB', l: t('United Kingdom') }, { v: 'CA', l: t('Canada') }, { v: 'NZ', l: t('New Zealand') }, { v: 'AE', l: t('UAE') }];
export const DIETS = () => [{ v: 'vegetarian', l: t('Vegetarian') }, { v: 'egg', l: t('Egg') }, { v: 'non_vegetarian', l: t('Non-vegetarian') }, { v: 'vegan', l: t('Vegan') }];
export const MODULE_ROWS = () => [['plan', t('Tasks and calendar'), ''], ['chores', t('Chores and shared home'), ''], ['food', t('Meals, pantry and groceries'), ''], ['money', t('Bills and spending'), ''], ['split', t('Split shared expenses'), t('Optional. Track who paid and who owes whom.')], ['health', t('Health and wellness'), t('Sleep, steps, screen time and more')], ['pregnancy', t('Pregnancy and motherhood'), t('Private. Never suggested from your other data.')], ['children', t('Children'), t('School, health, baby care')], ['people', t('Family, goals and hobbies'), ''], ['journal', t('Journal'), t('A private page and a picture each day')]] as [string, string, string][];
const KINDS = () => [{ v: 'job', l: t('Job') }, { v: 'business', l: t('Business') }, { v: 'homemaker', l: t('Homemaker') }, { v: 'student', l: t('Student') }, { v: 'retired', l: t('Retired') }, { v: 'not_working', l: t('Not working now') }];
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const STEPS = ['language', 'modules', 'you', 'work', 'family'] as const;

const MONEY: Record<string, string> = { IN: 'INR', AU: 'AUD', US: 'USD', GB: 'GBP', CA: 'CAD', NZ: 'NZD', AE: 'AED' };
/** A new person starts with the country this device is in, so emergency numbers and money fit from the first day. */
const place = (me: any, one: boolean) => { const country = one || me.setupDoneAt ? me.country : countryOf(deviceZone()); return { country, currency: country === me.country ? me.currency : MONEY[country] ?? me.currency }; };
/** One question screen at a time, all of them optional after language and country. Also used from Profile to change one part. */
export function Setup() {
  const { step = 'language', one } = useLocalSearchParams<{ step: (typeof STEPS)[number]; one?: string }>(), me = useStore((s) => s.me), a = useAct();
  const [f, setF] = useState<any>({ language: me.language, ...place(me, !!one), modules: me.modules, name: me.name ?? '', style: me.style, diet: me.diet, avoid: me.avoidFoods.join(', '), wakeAt: me.wakeAt, sleepAt: me.sleepAt, work: me.work ?? {}, family: me.family ?? {}, phone: me.ownPhone ?? '' });
  const phone = f.phone.trim() ? phoneOf(f.phone, f.country) : null, badPhone = !!f.phone.trim() && !phone;
  const put = (p: object) => setF((o: any) => ({ ...o, ...p })), work = (p: object) => put({ work: { ...f.work, ...p } }), family = (p: object) => put({ family: { ...f.family, ...p } });
  const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean), i = STEPS.indexOf(step), kinds: string[] = f.work.kinds ?? [];
  const next = () => (one ? router.back() : i < STEPS.length - 1 ? router.push(`/setup/${STEPS[i + 1]}` as any) : router.replace('/setup/split' as any));
  const send = (p: object) => a.run(async () => { await patchMe(!one && i === STEPS.length - 1 ? { ...p, setupDone: true } : p); next(); });
  const part = { language: { language: f.language, country: f.country, currency: f.currency, ...(!one && { timeZone: deviceZone() }) }, modules: { modules: f.modules }, you: { ...(f.name.trim() && { name: f.name }), style: f.style, diet: f.diet ?? null, avoidFoods: list(f.avoid), ...(!me.phone && { ownPhone: phone }), wakeAt: f.wakeAt, sleepAt: f.sleepAt }, work: { work: Object.fromEntries(Object.entries(f.work).filter(([, v]) => v !== '')) }, family: { family: f.family, ...(f.family.children === 'yes' && !f.modules.includes('children') && { modules: [...f.modules, 'children'] }) } }[step];
  const foot = <><Btn busy={a.busy} disabled={step === 'you' && badPhone} onPress={() => send(part)}>{one ? t('Save') : t('Continue')}</Btn>{!one && i > 1 && <Btn kind="line" onPress={() => send(i === STEPS.length - 1 ? {} : { modules: f.modules })}>{t('Skip for now')}</Btn>}</>;
  const title = { language: t('Language and currency'), modules: t('What should Lifeora help with?'), you: t('About you'), work: t('Your work'), family: t('Your home and family') }[step];
  return <Screen title={title} backTo={one ? '/profile' : i > 0 ? `/setup/${STEPS[i - 1]}` : undefined} foot={foot}>{a.note}
    {step === 'language' && !one && !me.setupDoneAt && <><Note title={t('This is a new account')}>{t('You are signed in as {to}. If you already use Lifeora, tap below and sign in with the email or phone number you used before. This empty account is then removed.', { to: me.email ?? me.phone ?? '' })}</Note><Btn kind="line" busy={a.busy} onPress={() => a.run(async () => { await api('DELETE', '/me', undefined, { 'x-confirm': 'delete' }); await signOut(); })}>{t('I already have an account')}</Btn></>}
    {step === 'language' && <><H>{t('App language')}</H><Chips options={[{ v: 'en', l: 'English' }, { v: 'hi', l: 'हिन्दी' }]} value={f.language} onChange={(v) => { put({ language: v }); void patchMe({ language: v }).catch(() => {}); }} />
      <H>{t('Country and currency')}</H><Label>{t('Country')}</Label><Chips options={COUNTRIES()} value={f.country} onChange={(v) => put({ country: v, currency: MONEY[v] })} />
      <Small>{t('Used for emergency numbers and dates.')}</Small><Label>{t('Currency')}</Label><Chips options={CURRENCIES} value={f.currency} onChange={(v) => put({ currency: v })} /><Small>{t('Used for prices, bills, budgets and shared expenses.')}</Small><Note>{t('You can change all of these later in Profile.')}</Note></>}
    {step === 'modules' && <><P>{t('Pick what you need now. You can change this at any time.')}</P><Card>{MODULE_ROWS().map(([k, l, d]) => <Toggle key={k} title={l} sub={d} on={f.modules.includes(k)} onChange={(v) => put({ modules: v ? [...f.modules, k] : f.modules.filter((x: string) => x !== k) })} />)}</Card></>}
    {step === 'you' && <><Field label={t('Name')} value={f.name} onChange={(v) => put({ name: v })} autoComplete="name" /><HowYouSignIn one={!!one} phone={f.phone} onPhone={(v) => put({ phone: v })} bad={badPhone} /><Label>{t('How should Lifeora talk to you?')}</Label><Chips options={[{ v: 'friendly', l: t('Friendly') }, { v: 'formal', l: t('Formal') }, { v: 'brief', l: t('Brief') }]} value={f.style} onChange={(v) => put({ style: v })} />
      <Label>{t('Food you eat')}</Label><Chips options={DIETS()} value={f.diet} onChange={(v) => put({ diet: v })} /><Field label={t('Allergies or foods to avoid, with commas')} value={f.avoid} onChange={(v) => put({ avoid: v })} />
      <Two><TimeField label={t('Usually up at')} value={f.wakeAt} onChange={(v) => put({ wakeAt: v })} /><TimeField label={t('Asleep by')} value={f.sleepAt} onChange={(v) => put({ sleepAt: v })} /></Two></>}
    {step === 'work' && <><P>{t('This helps Lifeora plan around your day. Every question is optional.')}</P><Label>{t('What do you do? Pick all that apply.')}</Label><Chips many options={KINDS()} value={kinds} onChange={(v) => work({ kinds: v })} />
      {(kinds.includes('job') || kinds.includes('student')) && <><Label>{t('How are your work hours?')}</Label><Chips options={[{ v: 'permanent', l: t('Permanent shift') }, { v: 'rotating', l: t('Rotating shifts') }, { v: 'flexible', l: t('Flexible') }]} value={f.work.hours} onChange={(v) => work({ hours: v, ...(v === 'rotating' && !f.work.shifts && { shifts: [{ name: t('Morning'), start: '06:00', end: '14:00' }, { name: t('Evening'), start: '14:00', end: '22:00' }, { name: t('Night'), start: '22:00', end: '06:00' }], thisWeek: t('Morning') }) })} />
        {f.work.hours === 'rotating' && <><Label>{t('Your shift this week')}</Label><Chips options={(f.work.shifts ?? []).map((s: any) => s.name)} value={f.work.thisWeek} onChange={(v) => { const s = f.work.shifts.find((x: any) => x.name === v); work({ thisWeek: v, start: s.start, end: s.end }); }} /><Small>{t('Change the times below if yours are different.')}</Small></>}
        <Two><TimeField optional label={t('Start')} value={f.work.start ?? ''} onChange={(v) => work({ start: v })} /><TimeField optional label={t('End')} value={f.work.end ?? ''} onChange={(v) => work({ end: v })} /></Two>
        <Label>{t('Work days')}</Label><Chips many options={DAY_NAMES().map((l, n) => ({ v: String(n + 1), l }))} value={(f.work.days ?? []).map(String)} onChange={(v) => work({ days: v.map(Number).sort() })} /><Label>{t('Where do you work?')}</Label><Chips options={[{ v: 'outside', l: t('Outside home') }, { v: 'home', l: t('From home') }, { v: 'both', l: t('Both') }]} value={f.work.place} onChange={(v) => work({ place: v })} /></>}
      {kinds.includes('homemaker') && <><H>{t('Your day at home')}</H><Label>{t('What takes most of your time?')}</Label><Chips many options={[t('Cooking'), t('Cleaning'), t('Laundry'), t('Shopping'), t('Children'), t('Caring for elders')]} value={f.work.home?.tasks ?? []} onChange={(v) => work({ home: { ...f.work.home, tasks: v } })} /><Field label={t('Time you want for yourself')} value={f.work.home?.ownTime ?? ''} onChange={(v) => work({ home: { ...f.work.home, ownTime: v } })} /></>}
      {kinds.includes('business') && <><H>{t('Your business')}</H><Field label={t('What kind of business?')} value={f.work.business?.kind ?? ''} onChange={(v) => work({ business: { ...f.work.business, kind: v } })} /><Small>{t('Lifeora keeps these as tasks and reminders. It is not accounting software.')}</Small></>}
      <Note title={t('How demanding is your work?')}>{t('Turn on Health to tell Lifeora how much mind and body your work takes. It uses this to suggest how much sleep to aim for.')}</Note></>}
    {step === 'family' && <><Label>{t('Who do you live with?')}</Label><Chips many options={[{ v: 'alone', l: t('Alone') }, { v: 'partner', l: t('Partner') }, { v: 'children', l: t('Children') }, { v: 'parents', l: t('Parents') }, { v: 'housemates', l: t('Housemates') }]} value={f.family.livesWith ?? []} onChange={(v) => family({ livesWith: v })} />
      <Label>{t('Do you have children?')}</Label><Chips options={[{ v: 'yes', l: t('Yes') }, { v: 'no', l: t('No') }, { v: 'private', l: t('Prefer not to say') }]} value={f.family.children} onChange={(v) => family({ children: v })} />
      <Label>{t('Do you care for anyone else?')}</Label><Chips many options={[{ v: 'elder', l: t('Parent or elder') }, { v: 'unwell', l: t('Someone unwell') }, { v: 'pet', l: t('Pet') }, { v: 'no', l: t('No') }]} value={f.family.caresFor ?? []} onChange={(v) => family({ caresFor: v })} /><Note>{t('Your answers are private. Adding children turns on the Children section.')}</Note></>}
  </Screen>;
}
/** Asked once at the end of setup, before anything is split. */
export function SetupHome() {
  const me = useStore((s) => s.me);
  return <Screen title={t('Do you share a home?')} foot={<Btn kind="line" onPress={() => router.replace('/')}>{t('Not now')}</Btn>}>
    <P>{t('Create a home or a group to share chores, grocery lists, bills and a chat. Lifeora asks how you want to split costs, and splits nothing until you choose.')}</P>
    <Btn onPress={() => router.replace('/homes/new' as any)}>{t('Create a home or group')}</Btn>
    <Note title={t('Got an invitation?')}>{t('Open the link you were sent. It brings you straight in.')}</Note>{me.households.length > 0 && <Btn kind="line" onPress={() => router.replace('/')}>{t('Go to Today')}</Btn>}
  </Screen>;
}
/** Shown before a private section is used for the first time. */
export function AgreeFirst({ category, title, backTo, children }: { category: string; title: string; backTo: string; children?: string }) {
  const a = useAct();
  return <Screen title={title} backTo={backTo} foot={<Btn busy={a.busy} onPress={() => a.run(() => agree(category))}>{t('I agree')}</Btn>}>{a.note}
    <P>{children ?? t('Lifeora needs your agreement before it stores anything here.')}</P>
    <Card><Row icon="lock" title={t('Private to you')} sub={t('Nobody in your home or groups sees it unless you choose to share it.')} /><Row icon="shield" title={t('Encrypted')} sub={t('Details are locked before they are stored.')} /><Row icon="rotate-ccw" title={t('You can change your mind')} sub={t('Withdraw this, download it or delete it at any time in Privacy and data.')} /></Card>
    <Small>{t('Lifeora does not diagnose or treat. For any medical concern, talk to a doctor.')}</Small>
  </Screen>;
}
