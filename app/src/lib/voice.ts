import { ExpoSpeechRecognitionModule as Mic, useSpeechRecognitionEvent as onMic } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { ASSISTANT_CHARS, heyHeard, SPEAK_SECONDS } from '@lifeora/shared';
import { useStore } from './store';

/** Only one part of the app holds the microphone. Lifeora never records or stores sound: the phone or browser turns it into words. */
let holder: 'talk' | 'hey' | null = null;
export const canHear = () => { try { return Mic.isRecognitionAvailable(); } catch { return false; } };
const begin = (lang: string) => Mic.start({ lang, interimResults: true, continuous: true, addsPunctuation: true, requiresOnDeviceRecognition: false });
const quiet = () => { try { Mic.abort(); } catch { /* already off */ } };
/** Adds a new piece of speech. Some phones repeat everything said so far, others send only the new part. */
const joined = (old: string, now: string) => (!old || now.toLowerCase().startsWith(old.toLowerCase()) ? now : `${old} ${now}`).trim();

/** Listens for one message. It stops by itself after a pause, or after 30 seconds, and hands over the words. */
export function useTalk(o: { lang: string; pause: number; autoSend: boolean; onWords: (s: string) => void; onDone: (s: string, send: boolean) => void }) {
  const [on, setOn] = useState(false), [problem, setProblem] = useState<'denied' | 'failed' | null>(null), [left, setLeft] = useState(SPEAK_SECONDS), now = useRef({ kept: '', words: '', from: 0, last: 0 }), opts = useRef(o);
  useEffect(() => { opts.current = o; });
  const end = (send: boolean) => { if (holder !== 'talk') return; holder = null; setOn(false); quiet(); const w = now.current.words.slice(0, ASSISTANT_CHARS).trim(); if (w) opts.current.onDone(w, send); };
  const start = async () => {
    if (holder === 'talk') return; setProblem(null);
    if (!canHear()) { setProblem('failed'); return; }
    if (!(await Mic.requestPermissionsAsync()).granted) { setProblem('denied'); return; }
    quiet(); holder = 'talk'; now.current = { kept: '', words: '', from: Date.now(), last: Date.now() }; setLeft(SPEAK_SECONDS); setOn(true);
    setTimeout(() => { if (holder === 'talk') try { begin(opts.current.lang); } catch { holder = null; setOn(false); setProblem('failed'); } }, 250);
  };
  onMic('result', (e) => { if (holder !== 'talk') return; const said = e.results[0]?.transcript?.trim() ?? '', n = now.current; if (!said) return; n.words = joined(n.kept, said); n.last = Date.now(); if (e.isFinal) n.kept = n.words; opts.current.onWords(n.words.slice(0, ASSISTANT_CHARS)); if (n.words.length >= ASSISTANT_CHARS) end(true); });
  onMic('end', () => { if (holder === 'talk' && Date.now() - now.current.from > 600) end(opts.current.autoSend); });
  onMic('error', (e) => { if (holder !== 'talk' || e.error === 'aborted') return; if (e.error === 'no-speech') { end(false); return; } holder = null; setOn(false); setProblem(e.error === 'not-allowed' ? 'denied' : 'failed'); });
  useEffect(() => {
    if (!on) return;
    const x = setInterval(() => { const n = now.current, gone = (Date.now() - n.from) / 1000; setLeft(Math.max(0, Math.ceil(SPEAK_SECONDS - gone))); if (gone >= SPEAK_SECONDS) end(true); else if (n.words && opts.current.autoSend && Date.now() - n.last > opts.current.pause * 1000) end(true); }, 250);
    return () => clearInterval(x);
  }, [on]);
  useEffect(() => { const s = AppState.addEventListener('change', (v) => { if (v === 'background' && holder === 'talk') { holder = null; setOn(false); quiet(); } }); return () => { s.remove(); if (holder === 'talk') { holder = null; quiet(); } }; }, []);
  return { on, left, problem, start, stop: () => end(false), off: () => { if (holder === 'talk') { holder = null; quiet(); setOn(false); } } };
}

/** While Lifeora is open and the person turned it on, waits for "Hey" and the chosen name. Other words are dropped at once. */
export function useHey(active: boolean, lang: string, onHeard: (rest: string) => void) {
  const name = useStore((s) => s.me?.assistantName ?? 'Lifeora'), [on, setOn] = useState(false), heard = useRef(onHeard), again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), fails = useRef(0);
  useEffect(() => { heard.current = onHeard; });
  const listen = useRef(() => {});
  useEffect(() => {
    let live = active;
    const off = () => { clearTimeout(again.current); if (holder === 'hey') { holder = null; quiet(); } setOn(false); };
    listen.current = () => { clearTimeout(again.current); again.current = setTimeout(async () => { if (!live || holder || (Platform.OS === 'web' ? document.hidden : AppState.currentState !== 'active')) return; if (!canHear() || !(await Mic.getPermissionsAsync()).granted || !live || holder) return; holder = 'hey'; try { begin(lang); setOn(true); } catch { off(); } }, 700); };
    if (active) listen.current();
    const s = AppState.addEventListener('change', (v) => { if (v === 'active') { fails.current = 0; listen.current(); } else off(); });
    return () => { live = false; s.remove(); off(); };
  }, [active, lang]);
  onMic('result', (e) => { if (holder !== 'hey') return; fails.current = 0; const h = heyHeard(e.results[0]?.transcript ?? '', name); if (!h.heard) return; if (!e.isFinal && !h.rest) return void setTimeout(() => { if (holder === 'hey') { holder = null; quiet(); setOn(false); heard.current(''); } }, 900); if (!e.isFinal) return; holder = null; quiet(); setOn(false); heard.current(h.rest); });
  onMic('end', () => { if (holder !== 'hey') return; holder = null; setOn(false); if (fails.current < 5) listen.current(); });
  onMic('error', (e) => { if (holder !== 'hey' || e.error === 'aborted') return; if (e.error !== 'no-speech') fails.current++; });
  return { on };
}
