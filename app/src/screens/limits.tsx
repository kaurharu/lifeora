import { useState } from 'react';
import { Linking, View } from 'react-native';
import { date } from '@/lib/dates';
import { t } from '@/lib/i18n';
import { save, useGet } from '@/lib/store';
import { Btn, Card, Empty, Field, go, H, Note, Row, Screen, Small, useAct, Wait } from '@/ui/kit';

export type LimitName = 'chat' | 'meals' | 'workout' | 'certificates' | 'ideas';
const LAST = () => ({ chat: t('This is your last message for today'), meals: t('This is your last AI meal plan for now'), workout: t('This is your last AI workout plan for now'), certificates: t('This is your last AI certificate suggestion for now'), ideas: t('This is your last AI suggestion for now') }) as Record<LimitName, string>;
const NONE = () => ({ chat: t('That was your last message for today'), meals: t('You have used your AI meal plans for now'), workout: t('You have used your AI workout plans for now'), certificates: t('You have used your AI certificate suggestions for now'), ideas: t('You have used your AI suggestions for now') }) as Record<LimitName, string>;
/** Says when the last use of the AI has come, or is gone, and who to ask for more. */
export function LimitNote({ kind, x, owner }: { kind: LimitName; x: { left: number; most: number; next?: string | null }; owner: { name: string; contact: string } }) {
  if (x.left > 1) return kind === 'chat' ? null : <Small>{t('{n} left with AI', { n: x.left })}</Small>;
  const to = owner.contact, link = to.includes('@') ? `mailto:${to}?subject=${encodeURIComponent('Lifeora')}` : /^[+\d ()-]{6,}$/.test(to) ? `tel:${to.replace(/[^+\d]/g, '')}` : null;
  return <View style={{ gap: 8 }}><Note title={(x.left ? LAST() : NONE())[kind]}>{[x.left ? null : kind === 'chat' ? t('You can chat again tomorrow.') : x.next ? t('You can ask again on {date}.', { date: date(x.next) }) : null, t('To use the full version of Lifeora, contact {name}.', { name: owner.name })].filter(Boolean).join(' ')}</Note>
    {to ? <Card><Row icon={to.includes('@') ? 'mail' : 'phone'} title={t('Contact {name}', { name: owner.name })} sub={to} onPress={link ? () => void Linking.openURL(link).catch(() => {}) : undefined} /></Card> : null}</View>;
}
/** Why there is no AI button here, if the AI can be turned on. */
export const AiOff = ({ lib }: { lib: any }) => lib?.on && !lib.ready ? <Card><Row icon="zap" title={t('Turn on the AI')} sub={t('Agree in Chat first. Without it, Lifeora uses its library.')} onPress={() => go('/ask')} /></Card> : null;

const NAMES = () => ({ chat: t('Chat messages a day'), meals: t('AI meal plans a week'), workout: t('AI workout plans a week'), certificates: t('Certificate suggestions a month'), ideas: t('Course, skill and hobby suggestions a month') }) as Record<LimitName, string>;
const KEYS = ['chat', 'meals', 'workout', 'certificates', 'ideas'] as const, whole = (s: string) => /^\d{1,3}$/.test(s.trim()) && Number(s) <= 100;
/** Only for the person who runs this Lifeora: how much AI everyone, or one person, may use. */
export function Owner() {
  const g = useGet<any>('/owner'), a = useAct(), [f, setF] = useState<any>(null), [who, setWho] = useState<any>(null), [w, setW] = useState<any>({}), [msg, setMsg] = useState(''), d = g.data;
  if (!d) return <Screen title={t('Owner page')} backTo="/more"><Wait of={g} /></Screen>;
  const v = f ?? { ...Object.fromEntries(KEYS.map((k) => [k, String(d.limits[k])])), monthly: String(d.monthly), contact: d.contact }, put = (p: object) => { setMsg(''); setF({ ...v, ...p }); }, dollars = Number(v.monthly.replace(',', '.'));
  if (who) return <Screen title={who.name || who.reach} backTo="/owner" action={{ label: t('Back'), onPress: () => setWho(null) }} foot={<Btn busy={a.busy} disabled={!KEYS.every((k) => !w[k]?.trim() || whole(w[k]))} onPress={() => a.run(async () => { await save('PUT', `/owner/people/${who.id}`, Object.fromEntries(KEYS.filter((k) => w[k]?.trim()).map((k) => [k, Number(w[k])]))); setMsg(t('Saved')); setWho(null); })}>{t('Save')}</Btn>}>{a.note}
    <Small>{t('Leave a box empty to use the number for everyone.')}</Small>{KEYS.map((k) => <Field key={k} label={`${NAMES()[k]} (${d.limits[k]})`} keyboardType="number-pad" value={w[k] ?? ''} onChange={(x) => setW({ ...w, [k]: x })} maxLength={3} />)}</Screen>;
  return <Screen title={t('Owner page')} backTo="/more" foot={<Btn busy={a.busy} disabled={!KEYS.every((k) => whole(v[k])) || !(dollars >= 0 && dollars <= 500) || !v.monthly.trim()} onPress={() => a.run(async () => { await save('PUT', '/owner', { limits: Object.fromEntries(KEYS.map((k) => [k, Number(v[k])])), monthly: dollars, contact: v.contact.trim() }); setF(null); setMsg(t('Saved')); })}>{t('Save')}</Btn>}>{a.note}{msg ? <Note>{msg}</Note> : null}
    <Small>{t('Only you see this page.')}</Small><H>{t('Limits for each person')}</H>{KEYS.map((k) => <Field key={k} label={NAMES()[k]} keyboardType="number-pad" value={v[k]} onChange={(x) => put({ [k]: x })} maxLength={3} />)}
    <H>{t('Cost')}</H><Field label={t('Most to spend in a month, in US dollars')} keyboardType="decimal-pad" value={v.monthly} onChange={(x) => put({ monthly: x })} maxLength={6} /><Small>{t('About US${n} used this month. At the limit, the AI rests until next month.', { n: d.spent.toFixed(2) })}</Small>
    <H>{t('How people reach you')}</H><Field label={t('Email or phone')} value={v.contact} onChange={(x) => put({ contact: x })} maxLength={120} autoCapitalize="none" /><Small>{t('Shown to anyone who reaches a limit.')}</Small>
    <H>{t('People')}</H>{d.people.length ? <Card>{d.people.map((p: any) => <Row key={p.id} icon="user" title={p.name || p.reach} sub={`${p.reach} · ${t('{n} messages in 30 days', { n: p.messages })}`} right={Object.keys(p.limits).length ? t('Own limits') : ''} onPress={() => { setMsg(''); setW(Object.fromEntries(Object.entries(p.limits).map(([k, x]) => [k, String(x)]))); setWho(p); }} />)}</Card> : <Empty title={t('Nobody yet')} />}</Screen>;
}
