import { useState } from 'react';
import { View } from 'react-native';
import { today } from '@/lib/dates';
import { t, why } from '@/lib/i18n';
import { api, ApiError, newId, refresh, save, useGet } from '@/lib/store';
import { Btn, Card, Chips, Label, Note, P, Screen, Small, Toggle, useAct, Wait } from '@/ui/kit';
import { AiOff, LimitNote } from './limits';

const make = { skill: (n: string) => ({ name: n, have: false }), course: (n: string) => ({ title: n, done: 0, total: 1 }), certificate: (n: string) => ({ name: n, state: 'planned' }), hobby: (n: string) => ({ name: n, minutesPerWeek: 0 }) } as Record<string, (n: string) => object>;
/** Three ideas by the AI for a skill, course, certificate or hobby. */
export function Ideas() {
  const lib = useGet<any>('/library'), d = lib.data, a = useAct(), [kind, setKind] = useState('skill'), [minutes, setMinutes] = useState('60'), [free, setFree] = useState(true), [got, setGot] = useState<any>(null), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), [kept, setKept] = useState<string[]>([]);
  if (!d) return <Screen title={t('Ideas for me')} backTo="/growth"><Wait of={lib} /></Screen>;
  const name = kind === 'certificate' ? 'certificates' as const : 'ideas' as const, x = d[name];
  const ask = async () => { setBusy(true); setBad(''); try { const r = await api('POST', '/library/ideas', { kind, minutes: Number(minutes), free }); setGot({ kind, ideas: r.ideas }); setKept([]); } catch (e) { setBad(why((e as ApiError).code)); } finally { setBusy(false); refresh(); } };
  return <Screen title={t('Ideas for me')} backTo="/growth" foot={d.ready && x.left > 0 ? <Btn icon="zap" busy={busy} onPress={() => void ask()}>{t('Suggest three')}</Btn> : undefined}>{a.note}{bad ? <Note bad title={t('That did not work')}>{bad}</Note> : null}
    {!d.on && <Note title={t('The assistant is switched off')}>{t('You can still add your own goals, courses and hobbies.')}</Note>}<AiOff lib={d} />
    {d.on && <><Label>{t('What would you like?')}</Label><Chips options={[{ v: 'skill', l: t('A skill') }, { v: 'course', l: t('A course') }, { v: 'certificate', l: t('A certificate') }, { v: 'hobby', l: t('A hobby') }]} value={kind} onChange={setKind} /><Label>{t('Time you have each week')}</Label><Chips options={[{ v: '30', l: t('{m} min', { m: 30 }) }, { v: '60', l: t('{m} min', { m: 60 }) }, { v: '180', l: t('{n} hours', { n: 3 }) }, { v: '300', l: t('{n} hours', { n: 5 }) }]} value={minutes} onChange={setMinutes} /><Card><Toggle title={t('Free ones only')} on={free} onChange={setFree} /></Card></>}
    {got?.ideas.map((i: any) => <Card key={i.title}><View style={{ padding: 12, gap: 8 }}><P w={700}>{i.title}</P><P>{i.why}</P><P>{t('First step: {step}', { step: i.firstStep })}</P><Btn kind="line" busy={a.busy} disabled={kept.includes(i.title)} onPress={() => a.run(async () => { await save('PUT', `/records/${got.kind}/${newId()}`, { day: today(), data: make[got.kind]!(i.title) }); setKept([...kept, i.title]); })}>{kept.includes(i.title) ? t('Saved') : t('Keep this one')}</Btn></View></Card>)}
    {got && <Small>{t('These are ideas by AI. Check the price, dates and entry rules with the provider.')}</Small>}{d.ready && <LimitNote kind={name} x={x} owner={d.owner} />}{d.ready && <Small>{t('The AI gets your interests, your country and how you spend your days, but not your name.')}</Small>}</Screen>;
}
