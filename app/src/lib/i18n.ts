import { getLocales } from 'expo-localization';
import { hi } from './hi';
import { getState, useStore } from './store';
let guest: 'en' | 'hi' = getLocales()[0]?.languageCode === 'hi' ? 'hi' : 'en';
export const setGuestLanguage = (l: 'en' | 'hi') => { guest = l; };
export const lang = (): 'en' | 'hi' => getState().me?.language ?? guest;
/** English text is the key. A sentence missing from the Hindi list shows in English, and fails a test. */
export function t(text: string, v: Record<string, string | number> = {}): string {
  const s = lang() === 'hi' ? hi[text] ?? text : text;
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));
}
export const useLang = () => { useStore((s) => s.me?.language); return lang(); };
const ERR: Record<string, string> = {
  offline: 'You are offline. Connect to the internet and try again.', not_signed_in: 'Please sign in again.', forbidden: 'You do not have permission to do this. Ask the person who runs this home or group.', not_found: 'This is private, or it is no longer here.',
  conflict: 'This was already saved or belongs somewhere else.', bad_request: 'Something is missing or not right. Check what you typed.', too_many: 'Too many tries. Wait a few minutes.', unavailable: 'That service is not answering. Try again later.',
  code_wrong: 'That code is not right.', code_expired: 'That code has expired. Ask for a new one.', adult_needed: 'Please confirm that you are 18 or older.', consent_needed: 'Please agree to storing this information first.',
  goal_outside_range: 'That goal is outside a healthy range for your height. Please talk to a doctor about the right goal for you.', goal_paused: 'Weight-loss goals are paused during pregnancy and recovery after birth.', unsafe_food: 'This meal contains a food that someone eating it avoids.',
  not_a_member: 'That person is not in this home or group.', owner_must_transfer: 'You run a home or group. Choose a new owner or delete it first.', invitation_not_found: 'This invitation has ended. Ask for a new one.', invitation_closed: 'This invitation has ended. Ask for a new one.', exchange_closed: 'This swap was already answered.', file_type: 'Please choose a photo or a PDF.',
};
export const why = (code: string) => t(ERR[code] ?? 'Something went wrong. Please try again.');
