import { NotoSansDevanagari_400Regular } from '@expo-google-fonts/noto-sans-devanagari/400Regular';
import { NotoSansDevanagari_600SemiBold } from '@expo-google-fonts/noto-sans-devanagari/600SemiBold';
import { NotoSansDevanagari_700Bold } from '@expo-google-fonts/noto-sans-devanagari/700Bold';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import Feather from '@expo/vector-icons/Feather';
import { useFonts } from 'expo-font';
import { router, Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { t, useLang } from '@/lib/i18n';
import { usePhone } from '@/lib/phone';
import { usePush } from '@/lib/push';
import { loadMe, signOut, start, useChanges, useStore } from '@/lib/store';
import { useHey } from '@/lib/voice';
import { Welcome } from '@/screens/start';
import { Btn, Empty, P, Screen, useAct } from '@/ui/kit';
import { C } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();

/** Signed in, but this phone has nothing saved and cannot reach the server. */
function Waiting() {
  const a = useAct();
  return <Screen title="Lifeora">{a.note}<Empty title={t('We could not reach Lifeora')}>{t('Check your internet connection and try again.')}</Empty><Btn busy={a.busy} onPress={() => a.run(loadMe)}>{t('Try again')}</Btn><Btn kind="line" onPress={() => void signOut()}>{t('Sign out')}</Btn></Screen>;
}

function Main() {
  const path = usePathname(), setUp = useStore((s) => !!s.me?.setupDoneAt), lang = useLang(), name = useStore((s) => s.me?.assistantName ?? 'Lifeora');
  useChanges(); usePush(); usePhone();
  const hey = useStore((s) => !!s.me?.hey && !!s.me?.setupDoneAt && s.me.consents.some((c: any) => c.category === 'assistant' && c.granted)), ear = useHey(hey && !/^\/(ask|assistant|setup|help)/.test(path), lang === 'hi' ? 'hi-IN' : 'en-IN', (say) => router.navigate(`/ask?hey=${Date.now()}${say ? `&say=${encodeURIComponent(say)}` : ''}` as any));
  const asks = !setUp && !/^\/(setup|join|homes)/.test(path);
  useEffect(() => { if (asks) router.replace('/setup/language' as any); }, [asks]);
  return <View style={{ flex: 1 }}><Stack key={lang} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />{ear.on && <Pressable accessibilityRole="button" onPress={() => router.navigate('/assistant' as any)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, backgroundColor: C.tint, borderTopWidth: 1, borderColor: C.line }}><Feather aria-hidden name="mic" size={16} color={C.accent} /><P size={13} w={600}>{t('Microphone on: waiting for “Hey {name}”', { name })}</P></Pressable>}</View>;
}

export default function Root() {
  const [fonts, failed] = useFonts({ Jakarta400: PlusJakartaSans_400Regular, Jakarta600: PlusJakartaSans_600SemiBold, Jakarta700: PlusJakartaSans_700Bold, Deva400: NotoSansDevanagari_400Regular, Deva600: NotoSansDevanagari_600SemiBold, Deva700: NotoSansDevanagari_700Bold });
  const ready = useStore((s) => s.ready), token = useStore((s) => s.token), me = useStore((s) => !!s.me), shown = ready && (fonts || !!failed);
  useEffect(() => { void start(); }, []);
  useEffect(() => { if (shown) SplashScreen.hide(); }, [shown]);
  if (!shown) return null;
  return <SafeAreaProvider><StatusBar style="dark" />{!token ? <Welcome /> : !me ? <Waiting /> : <Main />}</SafeAreaProvider>;
}
