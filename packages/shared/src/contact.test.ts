import { expect, test } from 'vitest';
import { contactKey, countryOf, needsCountry, readContact, weakPassword } from './contact.js';
test('phone numbers are read the way people write them', () => {
  for (const s of ['0412 345 678', '0412345678', '412345678', '(04) 1234 5678', '0412-345-678', '+61 412 345 678', '+61 0412 345 678', '+61 (0)412 345 678', '0061412345678', '61412345678', ' 0412 345 678 ']) expect(readContact(s, 'AU'), s).toBe('+61412345678');
  for (const s of ['98765 43210', '098765 43210', '+91 98765-43210', '919876543210']) expect(readContact(s, 'IN'), s).toBe('+919876543210');
  expect(readContact('9198765432', 'IN')).toBe('+919198765432');           // starts with 91, but is a full local number
  expect(readContact('07700 900123', 'GB')).toBe('+447700900123');
  expect(readContact('(415) 555-2671', 'US')).toBe('+14155552671');
  expect(readContact('+65 6123 4567', 'AU')).toBe('+6561234567');           // a country that is not in the list
});
test('emails are tidied, and mistakes are refused', () => {
  expect(readContact(' Asha@Example.com ', 'AU')).toBe('asha@example.com');
  for (const s of ['', 'asha', 'asha@', 'asha@example', '0412 345', '0412 345 678 99', '+', '98765 43210 1', '+61 12']) expect(readContact(s, 'AU'), s).toBeNull();
});
test('the country is asked only for a number without a code', () => {
  expect([needsCountry('0412'), needsCountry('+61 4'), needsCountry('0061'), needsCountry('asha@'), needsCountry('')]).toEqual([true, false, false, false, false]);
  expect([countryOf('Australia/Brisbane'), countryOf('Asia/Kolkata'), countryOf('America/Toronto'), countryOf('America/Chicago')]).toEqual(['AU', 'IN', 'CA', 'US']);
});

test('knows when two addresses are one inbox', () => {
    expect(contactKey('Jo.Lee@GoogleMail.com')).toBe('jolee@gmail.com'); expect(contactKey('Jo.Lee@example.com')).toBe('jo.lee@example.com'); expect(contactKey('+61412345678')).toBe('+61412345678');
  });
test('refuses passwords that are easy to guess', () => {
    for (const p of ['password123', 'qwertyuiop', '1234567890', 'aaaaaaaaaaaa', 'harjo.lee12', 'lifeora2026']) expect(weakPassword(p, ['harjo.lee@example.com']), p).toBe('easy');
    expect(weakPassword('short')).toBe('short'); for (const p of ['green river lamp', 'नदी किनारे पेड़', 'T7#kd9!vQzp']) expect(weakPassword(p, ['a@b.co']), p).toBe(null);
  });
