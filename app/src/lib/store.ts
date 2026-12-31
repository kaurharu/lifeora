import { randomUUID } from 'expo-crypto';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { box, secret } from './keep';

export const API = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === 'android' ? 'http://10.0.2.2:8080' : 'http://localhost:8080');
export const newId = () => randomUUID();
export class ApiError extends Error { constructor(readonly code: string, readonly detail?: any) { super(code); } }
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
interface Queued { id: string; method: Method; path: string; body?: unknown }
interface State { ready: boolean; token: string | null; me: any | null; home: string | null; online: boolean; queue: Queued[]; version: number; unlocked: number }
let s: State = { ready: false, token: null, me: null, home: null, online: true, queue: [], version: 0, unlocked: 0 };
const listeners = new Set<() => void>();
const set = (p: Partial<State>) => { s = { ...s, ...p }; listeners.forEach((f) => f()); };
export const getState = () => s;
export const useStore = <T,>(pick: (s: State) => T): T => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => pick(s), () => pick(s));

const cache = new Map<string, any>();
/** Private details are never written to the phone's ordinary storage. They are read from the server each time. */
const PRIVATE = /^\/(records|daily|children|shares|score|sleep-plan|pregnancy|receipts|chat|points|journal|assistant|memories|plans|library|owner|calendar|roster)|\/chat/;
const isPrivate = (p: string) => PRIVATE.test(p);

export async function api<T = any>(method: Method, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const raw = typeof Blob !== 'undefined' && body instanceof Blob;
  let r: Response;
  try {
    r = await fetch(API + path, { method, headers: { ...(s.token ? { authorization: `Bearer ${s.token}` } : {}), ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...extra }, body: body === undefined ? undefined : raw ? body as Blob : JSON.stringify(body) });
  } catch { if (s.online) set({ online: false }); throw new ApiError('offline'); }
  if (!s.online) { set({ online: true }); void flush(); }
  const text = await r.text(); let data: any = null; try { data = text ? JSON.parse(text) : null; } catch { /* not ours */ }
  if (!r.ok) {
    if (r.status === 401 && s.token) await forget();
    throw new ApiError(data?.error ?? 'unexpected', data?.detail);
  }
  return data as T;
}
/** Saves a change. Without a connection, changes that are safe to repeat wait here and are sent later. */
export async function save<T = any>(method: Method, path: string, body?: unknown): Promise<T | { queued: true }> {
  const canWait = (method === 'PUT' || method === 'DELETE') && !isPrivate(path);
  if (canWait && s.queue.length) { enqueue(method, path, body); await flush(); return { queued: true }; }   // keep the order
  try { const out = await api<T>(method, path, body); refresh(); return out; }
  catch (e) { if (!(e instanceof ApiError) || e.code !== 'offline' || !canWait) throw e; enqueue(method, path, body); return { queued: true }; }
}
function enqueue(method: Method, path: string, body?: unknown) {
  const queue = [...s.queue.filter((q) => !(q.path === path && q.method === method)), { id: newId(), method, path, body }];
  set({ queue }); void box.set('lifeora:queue', queue);
}
let flushing = false;
export async function flush() {
  if (flushing || !s.token) return;
  flushing = true;
  try {
    while (s.queue[0]) {
      const q = s.queue[0];
      try { await api(q.method, q.path, q.body); }
      catch (e) { if ((e as ApiError).code === 'offline' || ['unexpected', 'not_signed_in', 'unavailable'].includes((e as ApiError).code)) return; }   // a refused change is dropped; the server's version is shown again
      const queue = s.queue.filter((x) => x.id !== q.id); set({ queue }); await box.set('lifeora:queue', queue);
    }
    refresh();
  } finally { flushing = false; }
}
/** Everything on screen reads again. */
export const refresh = () => set({ version: s.version + 1 });
/** Changes what is on screen at once, before the server answers. */
export function show<T = any>(path: string, change: (old: T) => T) { if (cache.has(path)) { cache.set(path, change(cache.get(path))); listeners.forEach((f) => f()); set({}); } }

/** What is on screen now, including changes not yet sent. */
export const peek = <T = any>(path: string) => cache.get(path) as T | undefined;
export function useGet<T = any>(path: string | null) {
  const version = useStore((x) => x.version), token = useStore((x) => x.token);
  const [, tick] = useState(0), [error, setError] = useState<string | null>(null);
  useStore(() => (path ? cache.get(path) : undefined));
  useEffect(() => {
    if (!path || !token) return;
    let live = true;
    void (async () => {
      if (!cache.has(path) && !isPrivate(path)) { const old = await box.get<T>('lifeora:c:' + path); if (old && !cache.has(path)) { cache.set(path, old); if (live) tick((n) => n + 1); } }
      try {
        const d = await api<T>('GET', path);
        if (s.queue.length && cache.has(path)) return;                 // keep unsent changes on screen
        cache.set(path, d); if (!isPrivate(path)) void box.set('lifeora:c:' + path, d);
        if (live) { setError(null); tick((n) => n + 1); }
      } catch (e) { if (live) setError((e as ApiError).code); }
    })();
    return () => { live = false; };
  }, [path, token, version]);
  const data = path ? cache.get(path) as T | undefined : undefined;
  return { data, error, loading: !!path && data === undefined && !error };
}

/** The day being looked at. While it is today, it moves on by itself when a new day begins. */
export function useShownDay(): [string, (day: string) => void] { const now = new Intl.DateTimeFormat('en-CA', { timeZone: s.me?.timeZone }).format(new Date()), [day, set] = useState<string | null>(null); return [day ?? now, (d) => set(d === now ? null : d)]; }
export async function loadMe() { const me = await api('GET', '/me'); set({ me, home: me.households.some((h: any) => h.id === s.home) ? s.home : me.households[0]?.id ?? null }); void box.set('lifeora:me', me); return me; }
export async function patchMe(p: object) { const me = await api('PATCH', '/me', p); set({ me }); void box.set('lifeora:me', me); refresh(); return me; }
/** A change to how the person signs in. It gives back the whole profile, like the others. */
export async function changeMe(path: string, body: object) { const me = await api('PUT', path, body); set({ me }); void box.set('lifeora:me', me); return me; }
export async function agree(category: string, granted = true, wordingVersion = '2026-12') { const me = await api('POST', '/me/consents', { category, granted, wordingVersion }); set({ me }); refresh(); return me; }
export const hasAgreed = (me: any, c: string) => !!me?.consents.find((x: any) => x.category === c)?.granted;
export const pickHome = (home: string | null) => { set({ home }); void box.set('lifeora:home', home); };
export const unlock = () => set({ unlocked: Date.now() });

export async function start() {
  const [token, me, home, queue] = [await secret.get('lifeora.token').catch(() => null), await box.get<any>('lifeora:me'), await box.get<string>('lifeora:home'), await box.get<Queued[]>('lifeora:queue')];
  set({ token, me: token ? me : null, home, queue: token ? queue ?? [] : [] });
  // A server that was resting can need a minute. What was on screen last time shows at once.
  if (token) await Promise.race([loadMe().catch(() => {}), new Promise((r) => setTimeout(r, me?.setupDoneAt ? 0 : 8000))]); else void fetch(`${API}/health`).catch(() => {});
  set({ ready: true }); void flush();
}
export async function signIn(token: string) { await secret.set('lifeora.token', token); set({ token }); await loadMe(); }
async function forget() { cache.clear(); set({ token: null, me: null, home: null, queue: [], unlocked: 0 }); await secret.remove('lifeora.token').catch(() => {}); await box.clear().catch(() => {}); }
export async function signOut() { try { const d = (await api('GET', '/me/devices')).find((x: any) => x.current); if (d) await api('DELETE', `/me/devices/${d.id}`); } catch { /* signed out here in any case */ } await forget(); }

/** While the app is open, asks every few seconds whether someone at home changed something. */
export function useChanges() {
  const token = useStore((x) => x.token);
  useEffect(() => {
    if (!token) return;
    let seq: number | null = null, stop = false, day = new Date().toDateString();
    const look = async () => {
      if (Platform.OS === 'web' ? document.hidden : AppState.currentState !== 'active') return;
      if (day !== new Date().toDateString()) { day = new Date().toDateString(); refresh(); }   // a new day has begun while the app was open
      try {
        const r = await api('GET', `/changes${seq === null ? '' : `?since=${seq}`}`); if (stop) return;
        seq = r.seq; if (r.changes.length) { if (r.changes.some((c: any) => c.area === 'household')) await loadMe(); refresh(); }
      } catch { /* tries again */ }
    };
    void look(); const t = setInterval(() => void look(), 8000);
    return () => { stop = true; clearInterval(t); };
  }, [token]);
}
