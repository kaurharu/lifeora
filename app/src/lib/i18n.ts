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
  email_only: 'Please use your email address. Text messages are not ready yet.',
  full: 'Lifeora is not taking new people right now.', password_wrong: 'That password is not right.', password_locked: 'Too many wrong passwords. Wait 15 minutes, or use a code.', password_weak: 'Choose a longer password that is hard to guess.', contact_taken: 'Another Lifeora account already uses this. Sign in with it to open that account.',
  code_wrong: 'That code is not right.', code_expired: 'That code has expired. Ask for a new one.', adult_needed: 'Please confirm that you are 18 or older.', consent_needed: 'Please agree to storing this information first.',
  goal_outside_range: 'That goal is outside a healthy range for your height. Please talk to a doctor about the right goal for you.', goal_paused: 'Weight-loss goals are paused during pregnancy and recovery after birth.', unsafe_food: 'This meal contains a food that someone eating it avoids.',
  not_a_member: 'That person is not in this home or group.', owner_must_transfer: 'You run a home or group. Choose a new owner or delete it first.', invitation_not_found: 'This invitation has ended. Ask for a new one.', invitation_closed: 'This invitation has ended. Ask for a new one.', exchange_closed: 'This swap was already answered.', file_type: 'Please choose a photo or a PDF.', picture_type: 'Please choose a picture.', file_big: 'That file is too big. Please choose a smaller one.', plan_doctor: 'Please ask your doctor or midwife which exercise is safe for you.', mic: 'The microphone is not working. Check your phone or browser settings.',
  ideas_none: 'The AI’s answer did not pass Lifeora’s safety checks, so nothing was used from your limit. Please try again.', plans_used: 'You have used all of this for now.', assistant_off: 'The assistant is switched off.', assistant_place: 'The assistant is not available in your country yet.', assistant_day: 'You have used all of today’s messages. More tomorrow.', assistant_month: 'The assistant is resting until next month, to keep its cost low. Everything else still works.', assistant_busy: 'The AI is busy. Wait a minute and try again.', assistant_down: 'The AI is not answering. Try again later. Everything else still works.', assistant_refused: 'The AI could not answer that. Try saying it another way.',
  memory_full: 'Its memory is full. Forget something first.', memory_secret: 'Please do not save passwords, codes or card numbers here.', receipt_empty: 'No items could be read. Try a clearer photo.', practice_used: 'You already have tasks, so the made-up day was not added.',
};
/** The names people see for the fields that the server can refuse. */
const FIELD: Record<string, string> = {
  to: 'Phone number or email', code: 'Code', ownPhone: 'Phone number', password: 'Password', name: 'Name', title: 'Name', wakeAt: 'Usually up at', sleepAt: 'Asleep by', avoidFoods: 'Allergies or foods to avoid, with commas', interests: 'Things you like, with commas', start: 'Start', end: 'End', startsAt: 'Time', endsAt: 'Until', at: 'Time', day: 'Date', time: 'Time', times: 'Times', days: 'Days', repeat: 'Repeat',
  notes: 'Notes', note: 'Note', place: 'Place', room: 'Room', amount: 'Amount', price: 'Price', quantity: 'Amount', shop: 'Shop', category: 'Category', dueOn: 'First due date', spentOn: 'Date', boughtOn: 'Bought on', expiresOn: 'Expires', bornOn: 'Date of birth', minutes: 'Minutes', servings: 'Servings', ingredients: 'Ingredients', steps: 'Steps', body: 'Message',
  allergies: 'Allergies, with commas', bloodGroup: 'Blood group', doctor: 'Doctor and phone', emergency: 'Who to call in an emergency', shares: 'How costs are split', asleepAt: 'Fell asleep', wokeAt: 'Woke up', count: 'Steps', kg: 'Weight, kg', heightCm: 'Height, cm', targetKg: 'Goal, kg', url: 'Link',
};
/** "Check this: Date of birth." Null when the server did not say, or the field has no name on screen. */
export function whyField(detail: unknown): string | null {
  const path = Array.isArray(detail) ? String(detail[0]?.field ?? '').split('.') : [], key = path.reverse().find((k) => FIELD[k]);
  return key ? t('Check this: {field}.', { field: t(FIELD[key]!) }) : null;
}
export const why = (code: string) => t(ERR[code] ?? 'Something went wrong. Please try again.');
