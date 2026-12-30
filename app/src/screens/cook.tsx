import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { t, lang } from '@/lib/i18n';
import { api, ApiError, refresh, useGet } from '@/lib/store';
import { Btn, Card, Chips, Field, go, H, Label, Note, P, Row, Screen, Small, Toggle, useAct } from '@/ui/kit';
import { useOwner } from './food';
import { AiOff, LimitNote } from './limits';
import { why } from '@/lib/i18n';

export const ShareToggle = ({ on, set, workout }: { on: boolean; set: (v: boolean) => void; workout?: boolean }) => <Card><Toggle title={workout ? t('Share this workout in the library') : t('Share new recipes in the library')} sub={t('So others can use it too. Your name and details are never included.')} on={on} onChange={set} /></Card>;
/** A recipe the AI just wrote. It is not saved yet. */
export function NewRecipe({ r, children }: { r: any; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false), hi = lang() === 'hi';
  return <Card><Row icon="zap" title={hi ? r.titleHi : r.title} strong sub={t('{m} min', { m: r.minutes })} right={open ? t('Close') : t('Look')} onPress={() => setOpen(!open)} />{open ? <View style={{ padding: 12, gap: 8 }}><P w={700}>{t('Ingredients')}</P><P>{r.ingredients.map((i: any) => `${i.name} (${i.quantity} ${t(i.unit)})`).join(', ')}</P><P w={700}>{t('Steps')}</P>{(hi && r.stepsHi.length ? r.stepsHi : r.steps).map((x: string, n: number) => <P key={n}>{`${n + 1}. ${x}`}</P>)}</View> : null}{children ? <View style={{ padding: 12 }}>{children}</View> : null}</Card>;
}
/** What can I cook with what I have? The library answers first. The AI is asked only if nothing there fits. */
export function Cook() {
  const [id, Owner, q] = useOwner(), pantry = useGet<any[]>(`/pantry?${q}`), lib = useGet<any>('/library'), ai = lib.data, a = useAct(), [text, setText] = useState(''), [meal, setMeal] = useState(''), [share, setShare] = useState(true), [got, setGot] = useState<any>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState<'' | 'library' | 'ai'>('');
  const foods = [...new Set(text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean))].slice(0, 15), okay = foods.length > 0 && foods.every((x) => /^[\p{L}\p{M}][\p{L}\p{M} '-]{1,29}$/u.test(x)), can = ai?.ready && ai.chat.left > 0, hi = lang() === 'hi';
  const find = async (force: boolean) => {
    if (busy) return; setBad(''); setBusy(force ? 'ai' : 'library'); if (!force) setGot(null); const body = { have: foods, household: id ?? null, ...(meal && { meal }) };
    try { let r = await api('POST', '/library/recipes', { ...body, ai: force }); if (r.from === 'none' && can) { setBusy('ai'); r = await api('POST', '/library/recipes', { ...body, ai: true }); } setGot(r); } catch (e) { setBad(why((e as ApiError).code)); if (!force) setGot({ from: 'none', recipes: [], unknown: 0 }); } finally { setBusy(''); refresh(); }
  };
  const choose = (r: any) => a.run(async () => { await api('POST', '/library/choose', { ids: [r.id], share }); refresh(); router.push(`/food/recipe?id=${r.id}&${q}` as any); });
  return <Screen title={t('What can I cook?')} backTo="/food/recipes" foot={<Btn icon="search" busy={!!busy} disabled={!okay} onPress={() => void find(false)}>{t('Find recipes')}</Btn>}>{a.note}{bad ? <Note bad title={t('That did not work')}>{bad}</Note> : null}{Owner()}
    <Field area label={t('What do you have? Put a comma between foods.')} value={text} onChange={setText} maxLength={400} />{foods.length > 0 && !okay && <Small>{t('Use only food names, without numbers.')}</Small>}
    {(pantry.data?.length ?? 0) > 0 && <Btn kind="line" icon="archive" onPress={() => setText([...new Set([...foods, ...pantry.data!.map((x) => x.name.replace(/[^\p{L}\p{M} '-]/gu, ' ').replace(/\s+/g, ' ').trim()).filter((x) => x.length > 1 && x.length < 31)])].slice(0, 15).join(', '))}>{t('Use my pantry')}</Btn>}
    <Label>{t('For which meal?')}</Label><Chips options={[{ v: '', l: t('Any') }, { v: 'breakfast', l: t('Breakfast') }, { v: 'lunch', l: t('Lunch') }, { v: 'snack', l: t('Snack') }, { v: 'dinner', l: t('Dinner') }]} value={meal} onChange={setMeal} />
    {busy === 'ai' && <Small>{t('Nothing more in the library, so Lifeora is asking the AI. This can take up to a minute.')}</Small>}
    {got?.unknown > 0 && <Note bad title={t('Check allergies first')}>{t('{n} people here have not shared the foods they avoid, so these may not be safe for them.', { n: got.unknown })}</Note>}
    {got?.from === 'library' && <><H>{t('From the library')}</H><Card>{got.recipes.map((r: any) => <Row key={r.id} icon="book-open" title={hi && r.titleHi ? r.titleHi : r.title} sub={r.missing.length ? t('Also needs {names}', { names: r.missing.join(', ') }) : t('You have the main ingredients')} right={t('{m} min', { m: r.minutes })} onPress={() => go(`/food/recipe?id=${r.id}&${q}`)} />)}</Card>{can && <Btn kind="line" icon="zap" busy={busy === 'ai'} onPress={() => void find(true)}>{t('Ask the AI for something new')}</Btn>}</>}
    {got?.from === 'ai' && <><H>{t('New recipes by AI')}</H><ShareToggle on={share} set={setShare} />{got.recipes.map((r: any) => <NewRecipe key={r.id} r={r}><Btn busy={a.busy} onPress={() => void choose(r)}>{t('Choose this recipe')}</Btn></NewRecipe>)}</>}
    {got?.from === 'none' && !bad && <Note title={t('No recipes match')}>{t('Try fewer or simpler food names.')}</Note>}
    {ai?.ready ? <>{ai.chat.left <= 1 && <LimitNote kind="chat" x={ai.chat} owner={ai.owner} />}<Small>{t('The library is free. Asking the AI uses one of your messages for today.')}</Small></> : <AiOff lib={ai} />}<Small>{t('Always check labels yourself if someone has an allergy.')}</Small></Screen>;
}
