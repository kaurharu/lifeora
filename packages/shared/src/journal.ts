import { z } from 'zod';
/** A journal page is short on purpose: one page a day, up to 150 words and one picture. */
export const JOURNAL_WORDS = 150;
export const countWords = (s: string) => s.trim().split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const JournalInput = z.strictObject({ text: z.string().trim().max(4000).refine((s) => countWords(s) <= JOURNAL_WORDS, 'too_many_words') });
/** The page designs that a journal can be printed on. */
export const JOURNAL_TEMPLATES = ['green', 'blue', 'pink'] as const;
export type JournalTemplate = (typeof JOURNAL_TEMPLATES)[number];
/** The most days in one PDF: a full year. */
export const PRINT_DAYS = 366;
const span = z.object({ from: z.iso.date(), to: z.iso.date() });
const fits = (x: { from: string; to: string }) => { const n = (Date.parse(x.to) - Date.parse(x.from)) / 86_400_000; return n >= 0 && n < PRINT_DAYS; };
export const PrintSpan = span.refine(fits, 'days');
export const PrintInput = span.extend({ template: z.enum(JOURNAL_TEMPLATES), pictures: z.enum(['yes', 'no']).default('yes') }).refine(fits, 'days');
