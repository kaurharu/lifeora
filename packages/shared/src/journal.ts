import { z } from 'zod';
/** A journal page is short on purpose: one page a day, up to 150 words and one picture. */
export const JOURNAL_WORDS = 150;
export const countWords = (s: string) => s.trim().split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const JournalInput = z.strictObject({ text: z.string().trim().max(4000).refine((s) => countWords(s) <= JOURNAL_WORDS, 'too_many_words') });
