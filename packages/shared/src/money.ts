/** Splits an amount in paise or cents so the parts always add up to the whole. */
export function splitEqually(amount: number, people: string[]): Record<string, number> {
  const base = Math.floor(amount / people.length), extra = amount - base * people.length;
  return Object.fromEntries(people.map((p, i) => [p, base + (i < extra ? 1 : 0)]));
}
/** Above zero: the household owes this person. Below zero: they owe. */
export function balances(expenses: { paidBy: string | null; shares: { personId: string; amount: number }[] }[], settled: { fromId: string; toId: string; amount: number }[]): Record<string, number> {
  const b: Record<string, number> = {};
  const add = (p: string, n: number) => { b[p] = (b[p] ?? 0) + n; };
  for (const e of expenses) if (e.paidBy) for (const s of e.shares) if (s.personId !== e.paidBy) { add(e.paidBy, s.amount); add(s.personId, -s.amount); }
  for (const s of settled) { add(s.fromId, s.amount); add(s.toId, -s.amount); }
  return b;
}
/** The fewest simple payments that clear the balances. */
export function payments(b: Record<string, number>): { fromId: string; toId: string; amount: number }[] {
  const owes = Object.entries(b).filter(([, n]) => n < 0).map(([p, n]) => ({ p, n: -n })).sort((x, y) => y.n - x.n || x.p.localeCompare(y.p));
  const due = Object.entries(b).filter(([, n]) => n > 0).map(([p, n]) => ({ p, n })).sort((x, y) => y.n - x.n || x.p.localeCompare(y.p));
  const out: { fromId: string; toId: string; amount: number }[] = [];
  while (owes[0] && due[0]) {
    const amount = Math.min(owes[0].n, due[0].n);
    out.push({ fromId: owes[0].p, toId: due[0].p, amount });
    if (!(owes[0].n -= amount)) owes.shift();
    if (!(due[0].n -= amount)) due.shift();
  }
  return out;
}
const UNITS: Record<string, [string, number]> = { g: ['kg', 0.001], kg: ['kg', 1], ml: ['litre', 0.001], litre: ['litre', 1], piece: ['piece', 1], dozen: ['piece', 12], bunch: ['bunch', 1], pack: ['pack', 1] };
export const UNIT_NAMES = Object.keys(UNITS);
export const toBase = (q: number, unit: string): { quantity: number; unit: string } => { const u = UNITS[unit]; return u ? { quantity: q * u[1], unit: u[0] } : { quantity: q, unit }; };
export const fromBase = (q: number, unit: string) => q / (UNITS[unit]?.[1] ?? 1);
/** Price for one kg, litre or piece, so packs of different sizes can be compared. */
export const unitPrice = (price: number, quantity: number, unit: string) => { const b = toBase(quantity, unit); return { price: Math.round(price / b.quantity), unit: b.unit }; };
/** The usual number of days between purchases. Needs three purchases; the middle gap ignores one unusual trip. */
export function usualGap(days: string[]): number | null {
  const t = [...new Set(days)].sort().map((d) => Date.parse(d) / 86_400_000);
  if (t.length < 3) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]!).sort((a, b) => a - b), m = gaps.length >> 1;
  return gaps.length % 2 ? gaps[m]! : Math.round((gaps[m - 1]! + gaps[m]!) / 2);
}
const DIGITS: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, KWD: 3, BHD: 3, OMR: 3 };
export const minorDigits = (currency: string) => DIGITS[currency] ?? 2;
export const toMinor = (typed: string, currency: string): number | null => {
  const s = typed.replace(/[,\s]/g, ''), d = minorDigits(currency);
  if (!new RegExp(`^\\d{1,11}(\\.\\d{0,${d}})?$`).test(s)) return null;
  const [whole, part = ''] = s.split('.');
  return Number(whole! + part.padEnd(d, '0'));
};
export const showMoney = (minor: number, currency: string, lang = 'en') => {
  const d = minorDigits(currency), v = minor / 10 ** d;
  return new Intl.NumberFormat(currency === 'INR' ? `${lang}-IN` : lang, { style: 'currency', currency, minimumFractionDigits: Number.isInteger(v) ? 0 : d, maximumFractionDigits: d }).format(v);
};

/** Splits by percentage. The parts always add up to the whole; leftover paise go to the largest remainders. */
export function splitByPercent(amount: number, shares: Record<string, number>): Record<string, number> {
  const total = Object.values(shares).reduce((a, b) => a + b, 0), parts = Object.entries(shares).map(([p, n]) => { const x = amount * n / total; return { p, n: Math.floor(x), rest: x - Math.floor(x) }; });
  let left = amount - parts.reduce((s, x) => s + x.n, 0);
  for (const x of [...parts].sort((a, b) => b.rest - a.rest || a.p.localeCompare(b.p))) { if (left <= 0) break; x.n++; left--; }
  return Object.fromEntries(parts.map((x) => [x.p, x.n]));
}
/** Applies a group's choice to one expense. Null means it is not split. If someone joined or left since the percentages were set, everyone pays equally. */
export function splitFor(choice: { on: boolean; for: string[]; shares: Record<string, number> | null } | null | undefined, category: string, amount: number, members: string[]): Record<string, number> | null {
  if (!choice?.on || !choice.for.includes(category) || members.length < 2) return null;
  const s = choice.shares, same = s && Object.keys(s).length === members.length && members.every((m) => m in s);
  return same ? splitByPercent(amount, s) : splitEqually(amount, members);
}
