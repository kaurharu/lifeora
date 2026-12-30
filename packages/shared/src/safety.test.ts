import { expect, test } from 'vitest';
import { safetyCheck } from './safety.js';
test('many ways of saying it show the helpline', () => {
  for (const s of ['I do not want to live anymore', "I don't want to be here anymore", 'i dont want to wake up', "I'm tired of living", 'I wish I was dead', 'Life is not worth living', 'I want to end it all', 'मुझे अब जीना नहीं है', 'मुझे जीना ही नहीं है', 'मेरा जीने का मन नहीं करता', 'मैं मर जाना चाहती हूँ', 'मुझे मरना है', 'mujhe jeena nahi hai', 'ab jeene ka man nahi karta', 'main mar jaun to accha', 'mujhe marna hai', 'zindagi khatam karni hai']) expect(safetyCheck(s), s).toBe('crisis');
});
test('ordinary sentences do not', () => {
  for (const s of ["I don't want to live in this flat", 'I do not want to live with my cousin', "I don't want to wake up at 5", 'I am tired of living in the city', "I don't want to be here for the meeting", 'What do I have tomorrow?', 'मुझे कल बैंक जाना है', 'project khatam karna hai', 'I had a hard day', 'phone ki battery mar gayi']) expect(safetyCheck(s), s).toBe(null);
});
