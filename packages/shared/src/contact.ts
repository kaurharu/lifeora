/** Country codes offered at sign-in, and the shape of a mobile or home number without its leading zero. */
export const DIAL = { AU: '61', IN: '91', US: '1', GB: '44', CA: '1', NZ: '64', AE: '971' } as const;
export type DialCountry = keyof typeof DIAL;
const LOCAL: Record<DialCountry, RegExp> = { AU: /^[2-478]\d{8}$/, IN: /^[1-9]\d{9}$/, US: /^[2-9]\d{9}$/, GB: /^[1-9]\d{8,9}$/, CA: /^[2-9]\d{9}$/, NZ: /^[2-9]\d{7,9}$/, AE: /^[2-9]\d{7,8}$/ };
const DIGITS = /^[\d\s().\-\u2010-\u2015\u00a0]+$/;
/** True when the person is typing a phone number that still needs a country. */
export const needsCountry = (typed: string) => { const s = typed.trim(); return DIGITS.test(s) && !s.startsWith('00'); };
/**
 * Turns an email or phone number, written the way people write them, into the one form Lifeora stores.
 * "0412 345 678" in Australia becomes "+61412345678". Null means it cannot be an address.
 */
export function readContact(typed: string, country: DialCountry): string | null {
  const s = typed.trim();
  if (s.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.toLowerCase() : null;
  const plus = s.startsWith('+'), rest = plus ? s.slice(1) : s;
  if (!DIGITS.test(rest)) return null;
  let n = rest.replace(/\(0\)/, '').replace(/\D/g, '');
  if (plus || n.startsWith('00')) {
    if (!plus) n = n.slice(2);
    const code = Object.values(DIAL).filter((c) => n.startsWith(c)).sort((a, b) => b.length - a.length)[0];
    if (code) n = code + n.slice(code.length).replace(/^0/, '');      // "+61 0412…" is a common slip
    return /^[1-9]\d{7,14}$/.test(n) ? `+${n}` : null;
  }
  const local = n.replace(/^0/, ''), code = DIAL[country];
  if (LOCAL[country].test(local)) return `+${code}${local}`;
  return n.startsWith(code) && LOCAL[country].test(n.slice(code.length)) ? `+${n}` : null;   // the code was typed without its plus
}
/** The inbox behind an address. Gmail ignores dots and capitals, so two spellings can be one inbox. */
export function contactKey(to: string): string {
  const [name, host] = to.toLowerCase().split('@');
  return host === 'gmail.com' || host === 'googlemail.com' ? `${name!.replaceAll('.', '')}@gmail.com` : to.toLowerCase();
}
export const PASSWORD_MIN = 10;
const COMMON = /^(password|passw0rd|qwerty|lifeora|welcome|letmein|iloveyou|abc|admin|1234|0123)[\W\d_a-z]{0,8}$/i;
/** What is wrong with a new password, or null when it is fine. Length matters most, so no odd symbols are asked for. */
export function weakPassword(password: string, contacts: (string | null | undefined)[] = []): 'short' | 'easy' | null {
  if ([...password].length < PASSWORD_MIN) return 'short';
  const p = password.toLowerCase(), names = contacts.flatMap((c) => (c ? [c.toLowerCase(), c.toLowerCase().split('@')[0]!] : []));
  return new Set(p).size < 4 || COMMON.test(p) || names.some((n) => n.length >= 5 && p.startsWith(n) && p.length - n.length < 5) ? 'easy' : null;
}
/** A first guess from the device's time zone. The person can change it. */
export function countryOf(zone: string): DialCountry {
  if (zone.startsWith('Australia/')) return 'AU';
  if (zone === 'Pacific/Auckland' || zone === 'Pacific/Chatham') return 'NZ';
  if (zone === 'Europe/London') return 'GB';
  if (zone === 'Asia/Dubai') return 'AE';
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Montreal|Moncton)$/.test(zone)) return 'CA';
  if (zone.startsWith('America/') || zone === 'Pacific/Honolulu') return 'US';
  return 'IN';
}
