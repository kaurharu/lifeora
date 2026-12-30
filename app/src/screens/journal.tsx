import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { countWords, JOURNAL_WORDS } from '@lifeora/shared';
import { date, full, today } from '@/lib/dates';
import { t } from '@/lib/i18n';
import { API, ApiError, refresh, save, useGet, useStore } from '@/lib/store';
import { Btn, Card, Empty, Field, go, H, Note, P, Row, Screen, Small, SureBtn, Two, useAct, Wait } from '@/ui/kit';
import { DateField } from '@/ui/when';
import { C } from '@/ui/theme';
import { afterSave } from './records';

interface Page { day: string; text: string; photo: string | null }
const frame = { width: '100%', aspectRatio: 4 / 3, borderRadius: 18, backgroundColor: C.track } as const;

export function Journal() {
  const [before, setBefore] = useState<string | null>(null), [to, setTo] = useState(''), g = useGet<Page[]>(`/journal${before ? `?before=${before}` : ''}`), day = today(), pages = g.data ?? [], written = !before && pages.some((p) => p.day === day);
  return <Screen title={t('Journal')} backTo="/more"><P>{t('Up to 150 words and one picture a day. Only you can read it.')}</P>
    <Btn icon="edit-3" onPress={() => go(`/journal/${day}`)}>{written ? t('Open today’s page') : t('Write today’s page')}</Btn><Wait of={g} />
    {pages.length > 0 && <><H>{t('Your pages')}</H><Card>{pages.map((p) => <Row key={p.day} icon={p.photo ? 'image' : 'book-open'} title={date(p.day)} sub={p.text ? (p.text.length > 90 ? `${p.text.slice(0, 90).trimEnd()}…` : p.text) : t('A picture')} onPress={() => go(`/journal/${p.day}`)} />)}</Card></>}
    {g.data && !pages.length && <Empty title={t('No pages yet')} />}
    {pages.length === 60 && <Btn kind="line" onPress={() => setBefore(pages.at(-1)!.day)}>{t('Older pages')}</Btn>}{before && <Btn kind="line" onPress={() => setBefore(null)}>{t('Newest pages')}</Btn>}
    <DateField optional label={t('Go to date')} value={to} onChange={setTo} />{!!to && <Btn kind="line" onPress={() => go(`/journal/${to}`)}>{t('Open that page')}</Btn>}</Screen>;
}
export function JournalDay() {
  const { day } = useLocalSearchParams<{ day: string }>(), g = useGet<{ page: Page | null }>(`/journal/${day}`);
  if (day > today()) return <Screen title={t('Journal')} backTo="/journal"><Empty title={full(day)}>{t('You can write this page when the day comes.')}</Empty></Screen>;
  return g.data ? <Writer key={day} day={day} old={g.data.page} /> : <Screen title={t('Journal')} backTo="/journal"><Wait of={g} /></Screen>;
}
/** A smaller copy loads faster, and leaves out the place that a phone hides inside a photo. */
async function smaller(uri: string, width: number, height: number) {
  const c = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > 1600) c.resize(width >= height ? { width: 1600 } : { height: 1600 });
  return (await (await c.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.75 })).uri;
}
function Writer({ day, old }: { day: string; old: Page | null }) {
  const [text, setText] = useState(old?.text ?? ''), [picked, setPicked] = useState<string | null>(null), [kept, setKept] = useState(!!old?.photo), a = useAct(), token = useStore((s) => s.token), n = countWords(text), over = n > JOURNAL_WORDS, has = !!picked || kept;
  const choose = (camera: boolean) => a.run(async () => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const r = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ['images'], quality: 1 }), f = r.assets?.[0]; if (!f) return;
    setPicked(await smaller(f.uri, f.width, f.height).catch(() => { throw new ApiError('picture_type'); }));
  });
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/journal' as any));
  const store = () => a.run(async () => {
    const r = await save('PUT', `/journal/${day}`, { text });
    if (picked) {
      const blob = await (await fetch(picked)).blob();
      const x = await fetch(`${API}/journal/${day}/photo`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: blob }).catch(() => { throw new ApiError('offline'); });
      if (!x.ok) throw new ApiError((await x.json().catch(() => null))?.error ?? 'unexpected');
    } else if (old?.photo && !kept) await save('DELETE', `/journal/${day}/photo`);
    refresh(); afterSave(r, leave);
  });
  return <Screen title={date(day)} backTo="/journal" foot={<Btn busy={a.busy} disabled={over || (!text.trim() && !has)} onPress={store}>{t('Save')}</Btn>}>{a.note}<Small>{full(day)}</Small>
    <Field area label={t('Write about your day')} value={text} onChange={setText} maxLength={4000} numberOfLines={8} />{over ? <Note bad title={t('{n} of {max} words', { n, max: JOURNAL_WORDS })}>{t('That is more than {max} words. Take out a few to save.', { max: JOURNAL_WORDS })}</Note> : <Small>{t('{n} of {max} words', { n, max: JOURNAL_WORDS })}</Small>}
    <H>{t('Picture of the day')}</H>{picked ? <Image source={{ uri: picked }} accessibilityLabel={t('Your journal picture')} contentFit="contain" style={frame} /> : kept && old?.photo ? <Photo day={day} v={old.photo} /> : <Small>{t('One picture for each day.')}</Small>}
    <Two>{Platform.OS !== 'web' && <Btn kind="line" icon="camera" busy={a.busy} onPress={() => choose(true)}>{t('Take a photo')}</Btn>}<Btn kind="line" icon="image" busy={a.busy} onPress={() => choose(false)}>{t('Choose a photo')}</Btn></Two>{has && <Btn kind="line" icon="x" onPress={() => { setPicked(null); setKept(false); }}>{t('Remove picture')}</Btn>}
    {old && <SureBtn busy={a.busy} sure={t('The words and the picture are deleted for good.')} onPress={() => a.run(async () => { await save('DELETE', `/journal/${day}`); leave(); })}>{t('Delete this page')}</SureBtn>}</Screen>;
}
/** The picture is only given to the person who wrote the page, so it is read with their sign-in. */
function Photo({ day, v }: { day: string; v: string }) {
  const token = useStore((s) => s.token), url = `${API}/journal/${day}/photo?v=${v}`, [local, setLocal] = useState<string | null>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let made: string | null = null, live = true;
    fetch(url, { headers: { authorization: `Bearer ${token}` } }).then(async (r) => { if (!r.ok) throw new Error(); const b = await r.blob(); if (live) { made = URL.createObjectURL(b); setLocal(made); } }).catch(() => live && setBad(true));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [url, token]);
  if (bad) return <Note bad>{t('We could not show the picture.')}</Note>;
  const source = Platform.OS === 'web' ? (local ? { uri: local } : null) : { uri: url, headers: { authorization: `Bearer ${token}` } };
  return <Image source={source} onError={() => setBad(true)} accessibilityLabel={t('Your journal picture')} contentFit="contain" cachePolicy="none" style={frame} />;
}
