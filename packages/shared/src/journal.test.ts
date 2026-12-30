import { expect, test } from 'vitest';
import { countWords, JournalInput } from './journal.js';
test('words are counted as people count them', () => {
  expect(countWords('')).toBe(0);
  expect(countWords('  Today was   good.\n\nWe went out — it’s fun! ')).toBe(8);
  expect(countWords('आज का दिन अच्छा था।')).toBe(5);
});
test('150 words fit and 151 do not', () => {
  expect(JournalInput.safeParse({ text: Array(150).fill('day').join(' ') }).success).toBe(true);
  expect(JournalInput.safeParse({ text: Array(151).fill('day').join(' ') }).success).toBe(false);
});
