import Feather from '@expo/vector-icons/Feather';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, type ScrollViewInstance, type StyleProp, Switch, Text, TextInput, type TextInputProps, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t, useLang, why, whyField } from '@/lib/i18n';
import { type ApiError, refresh, useStore } from '@/lib/store';
import { C, font, shadow } from './theme';

type Kids = { children?: ReactNode };
export type Icon = ComponentProps<typeof Feather>['name'];
export const go = (to: string) => router.push(to as any);
export const back = (to: string) => (router.canGoBack() ? router.back() : router.replace(to as any));

export function P({ children, size = 15, w = 400, c = C.ink, center, style, heading, ...rest }: Kids & { size?: number; w?: 400 | 600 | 700; c?: string; center?: boolean; style?: any; heading?: boolean } & ComponentProps<typeof Text>) {
  const hi = useLang() === 'hi';
  return <Text {...rest} accessibilityRole={heading ? 'header' : rest.accessibilityRole} style={[{ fontFamily: font(w, hi), fontSize: size, lineHeight: Math.round(size * (hi ? 1.55 : 1.4)), color: c, textAlign: center ? 'center' : undefined }, style]}>{children}</Text>;
}
export const H = ({ children }: Kids) => <P size={17} w={700} heading>{children}</P>;
export const Small = ({ children, center }: Kids & { center?: boolean }) => <P size={13} c={C.muted} center={center}>{children}</P>;
export const Label = ({ children }: Kids) => <P size={14} w={600}>{children}</P>;

const TABS: { to: string; label: string; icon: Icon }[] = [{ to: '/', label: 'Today', icon: 'home' }, { to: '/plan', label: 'Plan', icon: 'calendar' }, { to: '/ask', label: 'Chat', icon: 'message-square' }, { to: '/home', label: 'Household', icon: 'users' }, { to: '/more', label: 'More', icon: 'grid' }];
function Tabs({ side }: { side?: boolean }) {
  const path = usePathname(), { bottom } = useSafeAreaInsets();
  return <View accessibilityRole="tablist" style={side ? { width: 208, padding: 16, gap: 6, borderRightWidth: 1, borderColor: C.line, backgroundColor: C.white } : { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 4, paddingBottom: Math.max(10, bottom), borderTopWidth: 1, borderColor: C.line, backgroundColor: C.white }}>
    {side && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 }}><Logo size={36} /><P size={18} w={700}>Lifeora</P></View>}
    {TABS.map((x) => {
      const on = x.to === '/' ? path === '/' : path.startsWith(x.to), mid = x.to === '/ask' && !side, color = on ? C.accent : C.muted;
      return <Pressable key={x.to} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t(x.label)} onPress={() => router.navigate(x.to as any)} style={side ? { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: on ? C.tint : 'transparent' } : { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
        {mid ? <View style={{ width: 54, height: 54, marginTop: -26, borderRadius: 27, backgroundColor: C.accent, borderWidth: 4, borderColor: C.white, alignItems: 'center', justifyContent: 'center' }}><Feather aria-hidden name={x.icon} size={22} color={C.white} /></View> : <Feather aria-hidden name={x.icon} size={22} color={color} />}
        <P size={side ? 15 : 12} w={on ? 700 : 600} c={color} maxFontSizeMultiplier={1.4}>{t(x.label)}</P>
      </Pressable>;
    })}
  </View>;
}
export const Logo = ({ size }: { size: number }) => <Image source={require('../../assets/logo.png')} accessibilityLabel="Lifeora" style={{ width: size, height: size, borderRadius: size * 0.23 }} />;

export function Screen({ title, tab, backTo, action, foot, scroller, children }: Kids & { scroller?: React.Ref<ScrollViewInstance>; title: string; tab?: boolean; backTo?: string; action?: { label: string; onPress: () => void }; foot?: ReactNode }) {
  const inset = useSafeAreaInsets(), wide = useWindowDimensions().width >= 900, online = useStore((s) => s.online), waiting = useStore((s) => s.queue.length), signedIn = useStore((s) => !!s.token && !!s.me?.setupDoneAt);
  return <View style={{ flex: 1, flexDirection: 'row', backgroundColor: C.bg }}>
    {wide && signedIn && <Tabs side />}
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View style={{ paddingTop: inset.top + 8, paddingHorizontal: 20, paddingBottom: 8, width: '100%', maxWidth: 760, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 + inset.top }}>
        {backTo ? <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={() => back(backTo)} style={{ width: 44, height: 44, marginLeft: -10, alignItems: 'center', justifyContent: 'center' }}><Feather aria-hidden name="chevron-left" size={26} color={C.ink} /></Pressable>
          : signedIn ? <Pressable accessibilityRole="button" accessibilityLabel={t('Edit my profile')} onPress={() => go('/profile/edit')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Logo size={36} /></Pressable> : null}
        <P size={22} w={700} heading style={{ flex: 1 }}>{title}</P>
        {action && <Pressable accessibilityRole="button" onPress={action.onPress} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}><P w={600} c={C.accent}>{action.label}</P></Pressable>}
      </View>
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 28, gap: 14, width: '100%', maxWidth: 760, alignSelf: 'center' }}>
        {signedIn && (!online || waiting > 0) && <Note title={online ? t('Sending your changes') : t('You are offline')}>{t('Changes are saved on this phone and will be sent when you reconnect.')}</Note>}
        {children}
      </ScrollView>
      {foot && <View style={{ padding: 16, paddingBottom: tab ? 12 : Math.max(16, inset.bottom), gap: 10, width: '100%', maxWidth: 760, alignSelf: 'center' }}>{foot}</View>}
      {tab && !wide && <Tabs />}
    </KeyboardAvoidingView>
  </View>;
}

export function Card({ children, style }: Kids & { style?: StyleProp<ViewStyle> }) {
  const list = (Array.isArray(children) ? children.flat(3) : [children]).filter(Boolean);
  if (!list.length) return null;
  return <View style={[{ borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.white, overflow: 'hidden' }, shadow, style]}>{list.map((x, i) => <View key={(x as any)?.key ?? i} style={{ borderTopWidth: i ? 1 : 0, borderColor: C.line }}>{x}</View>)}</View>;
}
export function Row({ title, sub, right, onPress, done, onDone, onDelete, icon, strong }: { title: string; sub?: string | null; right?: string | null; onPress?: () => void; done?: boolean; onDone?: (v: boolean) => void; onDelete?: () => void; icon?: Icon; strong?: boolean }) {
  const text = <View style={{ flex: 1, minWidth: 0 }}><P w={600} style={done && onDone ? { textDecorationLine: 'line-through', textDecorationColor: C.mint } : undefined}>{title}</P>{sub ? <P size={13} c={C.muted}>{sub}</P> : null}</View>;
  const end = right ? <P size={13} w={600} c={strong ? C.ink : C.muted}>{right}</P> : null;
  return <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 12, gap: 10, backgroundColor: done && onDone ? C.done : 'transparent' }}>
    {onDone && <Tick on={!!done} onChange={onDone} label={title} />}
    {icon && <Feather aria-hidden name={icon} size={20} color={C.accent} />}
    {onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>{text}{end}{!onDelete && <Feather aria-hidden name="chevron-right" size={18} color={C.muted} />}</Pressable>
      : <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>{text}{end}</View>}
    {onDelete && <Pressable accessibilityRole="button" accessibilityLabel={t('Delete {name}', { name: title })} onPress={onDelete} style={({ pressed }) => ({ width: 44, height: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}><Feather aria-hidden name="trash-2" size={18} color={C.muted} /></Pressable>}
  </View>;
}
export function Tick({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  const scale = useSharedValue(1), still = useReducedMotion(), cheer = useStore((s) => s.me?.alerts?.celebrate !== false);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={label} hitSlop={10} onPress={() => {
    if (!on && cheer) { if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); if (!still) scale.value = withSequence(withTiming(0.7, { duration: 90 }), withTiming(1.15, { duration: 140 }), withTiming(1, { duration: 120 })); }
    onChange(!on);
  }} style={{ width: 32, height: 44, alignItems: 'center', justifyContent: 'center' }}>
    <Animated.View style={[{ width: 26, height: 26, borderRadius: 9, borderWidth: 2, borderColor: on ? C.mint : C.edge, backgroundColor: on ? C.mint : C.white, alignItems: 'center', justifyContent: 'center' }, style]}>{on && <Feather aria-hidden name="check" size={18} color={C.ink} />}</Animated.View>
  </Pressable>;
}
export function Toggle({ title, sub, on, onChange, disabled }: { title: string; sub?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 8, paddingHorizontal: 12 }}><View style={{ flex: 1 }}><P w={600}>{title}</P>{sub ? <P size={13} c={C.muted}>{sub}</P> : null}</View>
    <Switch accessibilityLabel={title} value={on} disabled={disabled} onValueChange={onChange} trackColor={{ true: C.accent, false: C.edge }} thumbColor={C.white} {...(Platform.OS === 'web' ? { activeThumbColor: C.white } as object : {})} /></View>;
}
export function Btn({ children, onPress, kind = 'main', busy, disabled, icon }: Kids & { onPress: () => void; kind?: 'main' | 'line' | 'bad'; busy?: boolean; disabled?: boolean; icon?: Icon }) {
  const fg = kind === 'main' ? C.white : C.ink, off = busy || disabled;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!off, busy: !!busy }} disabled={off} onPress={onPress} style={({ pressed }) => ({ flexGrow: 1, flexDirection: 'row', gap: 8, minHeight: 48, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: kind === 'main' ? C.accent : kind === 'bad' ? C.pink : C.edge, backgroundColor: kind === 'main' ? C.accent : kind === 'bad' ? C.bad : C.white, opacity: off ? 0.55 : pressed ? 0.8 : 1 })}>
    {busy ? <ActivityIndicator color={fg} /> : <>{icon && <Feather aria-hidden name={icon} size={18} color={fg} />}<P w={600} c={fg} center style={{ flexShrink: 1 }}>{children}</P></>}
  </Pressable>;
}
/** A step that is hard to undo asks once more, in place. */
export function SureBtn({ children, sure, onPress, busy }: Kids & { sure: string; onPress: () => void; busy?: boolean }) {
  const [ask, setAsk] = useState(false);
  return ask ? <View style={{ gap: 10 }}><Note bad title={t('Are you sure?')}>{sure}</Note><Two><Btn kind="line" onPress={() => setAsk(false)}>{t('Keep it')}</Btn><Btn kind="bad" busy={busy} onPress={onPress}>{children}</Btn></Two></View> : <Btn kind="bad" onPress={() => setAsk(true)}>{children}</Btn>;
}
export const Two = ({ children }: Kids) => <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>{(Array.isArray(children) ? children.filter(Boolean) : [children]).map((c, i) => <View key={i} style={{ flex: 1 }}>{c}</View>)}</View>;
const input = { borderWidth: 1, borderColor: C.edge, borderRadius: 12, backgroundColor: C.white, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.ink, minHeight: 46 } as const;
export function Field({ label, value, onChange, area, ...rest }: { label: string; value: string; onChange: (v: string) => void; area?: boolean } & Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText'>) {
  const hi = useLang() === 'hi';
  return <View style={{ gap: 4 }}><P size={13} w={600} c={C.muted}>{label}</P><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} multiline={area} placeholderTextColor={C.muted} {...rest} style={[input, { fontFamily: font(400, hi) }, area && { minHeight: 84, textAlignVertical: 'top' }]} /></View>;
}
type Opt = string | { v: string; l: string; dot?: string };
const opt = (o: Opt) => (typeof o === 'string' ? { v: o, l: o, dot: undefined } : o);
export function Chips({ options, value, onChange, many, label }: { label?: string; options: Opt[]; value: string | string[] | null | undefined; onChange: (v: any) => void; many?: boolean }) {
  const has = (v: string) => (Array.isArray(value) ? value.includes(v) : value === v);
  return <View accessibilityRole={many ? undefined : 'radiogroup'} accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{options.map(opt).map((o) => {
    const on = has(o.v);
    return <Pressable key={o.v} accessibilityRole={many ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(many ? (on ? (value as string[]).filter((x) => x !== o.v) : [...((value as string[]) ?? []), o.v]) : o.v)}
      style={{ minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: on ? 2 : 1, borderColor: on ? C.accent : C.edge, backgroundColor: on ? C.tint : C.white }}>{o.dot ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: o.dot }} /> : null}<P size={14} w={600} style={{ flexShrink: 1 }}>{o.l}</P></Pressable>;
  })}</View>;
}
export function Seg({ options, value, onChange }: { options: Opt[]; value: string; onChange: (v: string) => void }) {
  return <View accessibilityRole="tablist" style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 15, backgroundColor: C.track }}>{options.map(opt).map((o) => <Pressable key={o.v} accessibilityRole="tab" accessibilityState={{ selected: o.v === value }} onPress={() => onChange(o.v)} style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: o.v === value ? C.white : 'transparent' }}><P size={14} w={600} center numberOfLines={1}>{o.l}</P></Pressable>)}</View>;
}
export function Bar({ label, right, value, good }: { label: string; right?: string; value: number; good?: boolean }) {
  const v = Math.max(0, Math.min(100, Math.round(value || 0)));
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={`${label}. ${right ?? ''}`} accessibilityValue={{ min: 0, max: 100, now: v }} style={{ gap: 6, padding: 12 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}><P size={14} w={600} style={{ flexShrink: 1 }}>{label}</P>{right ? <P size={14} c={C.muted}>{right}</P> : null}</View>
    <View style={{ height: 10, borderRadius: 5, backgroundColor: C.track, overflow: 'hidden' }}><View style={{ width: `${v}%`, height: 10, borderRadius: 5, backgroundColor: good ? C.mint : C.accent }} /></View></View>;
}
export function DayProgress({ done, total, label, cheer }: { done: number; total: number; label: string; cheer: string }) {
  if (!total) return null;
  return <Card><Bar good label={label} right={t('{done} of {total} done', { done, total })} value={done / total * 100} />{done === total && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}><View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' }}><Feather aria-hidden name="check" size={22} color={C.ink} /></View><P w={600} style={{ flex: 1 }}>{cheer}</P></View>}</Card>;
}
/** A small bar chart in one colour, with its numbers in the label for screen readers. */
export function Bars({ title, items, show = String }: { title: string; items: { label: string; value: number }[]; show?: (n: number) => string }) {
  const top = Math.max(1, ...items.map((i) => i.value));
  return <View accessible accessibilityRole="image" accessibilityLabel={`${title}. ${items.map((i) => `${i.label}: ${show(i.value)}`).join('. ')}`} style={[{ borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.white, padding: 12, gap: 8 }, shadow]}><P size={13} w={600}>{title}</P>
    <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end' }}>{items.map((i, n) => <View key={n} style={{ flex: 1, alignItems: 'center', gap: 4 }}><P size={11} c={C.muted} numberOfLines={1}>{i.value ? show(i.value) : ''}</P><View style={{ width: '100%', maxWidth: 48, height: Math.max(i.value ? 3 : 1, i.value / top * 88), backgroundColor: i.value ? C.accent : C.track, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} /><P size={12} c={C.muted} numberOfLines={1}>{i.label}</P></View>)}</View></View>;
}
export function Note({ title, bad, children }: Kids & { title?: string; bad?: boolean }) {
  return <View accessibilityLiveRegion={bad ? 'polite' : 'none'} role={bad ? 'alert' : undefined} style={{ borderWidth: 1, borderColor: bad ? C.pink : C.lilac, borderRadius: 16, backgroundColor: bad ? '#FCEDF0' : C.tint, padding: 12 }}>{title ? <P size={14} w={700}>{title}</P> : null}{children ? <P size={14}>{children}</P> : null}</View>;
}
export function Tiles({ items }: { items: { title: string; sub: string; to: string; icon: Icon; color: string }[] }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{items.map((x) => <Pressable key={x.to} accessibilityRole="link" onPress={() => go(x.to)} style={({ pressed }) => [{ flexBasis: '46%', flexGrow: 1, minHeight: 84, padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 18, backgroundColor: C.white, flexDirection: 'row', gap: 10, opacity: pressed ? 0.7 : 1 }, shadow]}><View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: x.color, alignItems: 'center', justifyContent: 'center' }}><Feather aria-hidden name={x.icon} size={19} color={C.ink} /></View><View style={{ flex: 1 }}><P size={14} w={700}>{x.title}</P><P size={13} c={C.muted}>{x.sub}</P></View></Pressable>)}</View>;
}
export const Empty = ({ title, children }: Kids & { title: string }) => <View style={{ gap: 6, paddingVertical: 8 }}><P size={19} w={700}>{title}</P>{children ? <P c={C.muted}>{children}</P> : null}</View>;
/** Shows a loading sign or the reason something could not be read. */
export const Wait = ({ of }: { of: { loading: boolean; error: string | null; data?: unknown } }) => of.loading ? <ActivityIndicator accessibilityLabel={t('Loading')} color={C.accent} style={{ padding: 24 }} /> : of.error && of.data === undefined ? <Note bad title={t('We could not open this')}>{why(of.error)}</Note> : null;
/** Runs a save. What was typed stays on screen if it fails. */
export function useAct() {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [detail, setDetail] = useState<unknown>(null), [slow, setSlow] = useState(false), live = useRef(true);
  useEffect(() => { setSlow(false); if (!busy) return; const x = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(x); }, [busy]);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const fail = (e: unknown) => { if (live.current) { setDetail((e as ApiError).detail); setError((e as ApiError).code ?? 'unexpected'); } };
  const run = async (f: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(null); try { await f(); } catch (e) { fail(e); } finally { if (live.current) setBusy(false); } };
  // Ticks are never dropped: a second one waits for the first, so they also reach the server in order.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const add = (f: () => Promise<unknown>) => { setError(null); line.current = line.current.then(f).catch((e) => { fail(e); refresh(); }); return line.current; };
  return { busy, run, add, error, note: error ? <Note bad title={/^(code|password|contact|email)_|^(too_many|full)$/.test(error) ? t('Please check this') : t('We could not save this')}>{(error === 'bad_request' && whyField(detail)) || why(error)}</Note> : slow ? <Note title={t('Still working')}>{t('After a quiet time, Lifeora can need a minute to wake up. Please wait.')}</Note> : null, clear: () => setError(null) };
}
