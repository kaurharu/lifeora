import { expect, test } from 'vitest';
import { heyHeard, newDose, plain, secretIn, yesNo } from './assistant.js';
test('hears the chosen name, in English and Hindi', () => {
  expect(heyHeard('Hey Maya, add milk to my list', 'Maya')).toEqual({ heard: true, rest: 'add milk to my list' });
  expect(heyHeard('okay hey maya', 'Maya')).toEqual({ heard: true, rest: '' });
  expect(heyHeard('हे माया दूध जोड़ो', 'माया').heard).toBe(true);
  expect(heyHeard('I told Maya hey', 'Maya').heard).toBe(false);
  expect(heyHeard('hey mayaank', 'Maya').heard).toBe(false);
});
test('catches a dose the person never wrote, and allows their own', () => {
  expect(newDose('Take 500 mg twice a day.', '')).toBe('500 mg');
  expect(newDose('Your task says: take 1 tablet of iron.', 'Take 1 tablet of iron')).toBeNull();
  expect(newDose('दो गोली ले लो', '')).not.toBeNull();
  expect(newDose('Add 200 g rice and 5 ml oil. Two pillows.', '')).toBeNull();
});
test('memories cannot hold secrets', () => { expect(secretIn('my password is x')).toBe(true); expect(secretIn('card 4111 1111 1111 1111')).toBe(true); expect(secretIn('I like tea at 5')).toBe(false); });
test('item marks never show, even half arrived', () => { expect(plain('Dentist at 4 [[t1]].')).toBe('Dentist at 4.'); expect(plain('Dentist at 4 [[t')).toBe('Dentist at 4'); expect(plain('A [')).toBe('A'); });
test('only a bare yes or no answers a suggestion', () => {
  for (const s of ['Yes.', 'haan', 'हाँ', 'Theek hai!']) expect(yesNo(s)).toBe(true);
  for (const s of ['No', 'nahi', 'नहीं।']) expect(yesNo(s)).toBe(false);
  for (const s of ['yes but at 6', 'no change it to Monday', '', 'yesterday']) expect(yesNo(s)).toBe(null);
});
