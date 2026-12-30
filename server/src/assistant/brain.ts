import type { z } from 'zod';
/**
 * The one place where Lifeora meets an AI service. To use another service, write another Brain;
 * nothing else in the server or the app changes.
 */
export interface Call { id: string; name: string; input: unknown }
export interface ToolSpec { name: string; about: string; input: z.ZodType }
/** `raw` is a reply exactly as the service sent it. Services check that it comes back unchanged. */
export type Said = { who: 'person'; text: string } | { who: 'ai'; text: string; raw?: unknown } | { who: 'tools'; results: { call: Call; data: unknown; failed?: boolean }[] };
export interface Use { input: number; cached: number; output: number }
export interface Turn { text: string; calls: Call[]; raw: unknown; stop: 'done' | 'tools' | 'refused' | 'cut'; use: Use }
export interface Picture { mime: string; base64: string }
export interface Brain {
  service: string; model: string;
  turn(q: { system: string; said: Said[]; tools: ToolSpec[]; onText: (s: string) => void; signal?: AbortSignal }): Promise<Turn>;
  /** Fills in one fixed form from a text or picture. It has no tools, so nothing written there can make Lifeora act. */
  form<T extends z.ZodType>(q: { system: string; text: string; picture?: Picture; shape: T }): Promise<{ value: z.infer<T>; use: Use }>;
}
export class BrainError extends Error { constructor(readonly why: 'limit' | 'key' | 'down' | 'refused', message: string) { super(message); } }

/** US dollars for a million tokens in and out, read on 30 December 2026. An unknown model counts at the highest price. */
const PRICE: Record<string, [number, number]> = {
  'gemini-3.5-flash-lite': [0.3, 2.5], 'gemini-3.1-flash-lite': [0.25, 1.5], 'gemini-2.5-flash-lite': [0.1, 0.4], 'gemini-3.8-flash': [1.5, 7.5],
  'gpt-6-luna': [0.1, 0.5], 'gpt-5.6-luna': [0.2, 1.2],
  'claude-haiku-5-5': [0.1, 0.5], 'claude-sonnet-5-6': [2, 10], 'claude-opus-5-6': [4, 20],
};
/** In millionths of a dollar. Cached input counts in full, so the real bill is never higher. */
export const costOf = (model: string, u: Use) => { const [i, o] = PRICE[model] ?? [4, 20]; return Math.ceil((u.input + u.cached) * i + u.output * o); };
const DROP = new Set(['$schema', 'pattern', 'format', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'default']);
/** The plain part of JSON Schema that every service reads. Lifeora checks the full rules itself. */
export function simple(s: any): any {
  if (Array.isArray(s)) return s.map(simple);
  if (!s || typeof s !== 'object') return s;
  return Object.fromEntries(Object.entries(s).filter(([k]) => !DROP.has(k)).map(([k, v]) => [k, k === 'properties' ? Object.fromEntries(Object.entries(v as object).map(([n, x]) => [n, simple(x)])) : simple(v)]));
}
