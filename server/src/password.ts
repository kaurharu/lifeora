import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 2 ** 15, R = 8, P = 3;
const derive = (password: string, salt: Buffer, n: number, r: number, p: number) => new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? no(e) : ok(k))));
/** The password itself is never stored, only a slow one-way result with its own salt. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16); return ['scrypt', N, R, P, salt.toString('base64'), (await derive(password, salt, N, R, P)).toString('base64')].join('$');
}
/** With no stored password it does the same work, so the time taken does not show who has an account. */
export async function samePassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) { await derive(password, Buffer.alloc(16), N, R, P); return false; }
  const [, n, r, p, salt, key] = stored.split('$'), want = Buffer.from(key!, 'base64');
  return timingSafeEqual(await derive(password, Buffer.from(salt!, 'base64'), Number(n), Number(r), Number(p)), want);
}
