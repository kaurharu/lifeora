import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { contactKey } from '@lifeora/shared';
import { config } from './config.js';
import { Db } from './db.js';
import { samePassword } from './password.js';

export interface CodeSender { send(to: string, code: string): Promise<void> }
export const CODE_SENDER = 'CODE_SENDER';

const secret = new TextEncoder().encode(config.authSecret);
const jwks = config.authMode === 'supabase' ? createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', config.supabaseUrl)) : null;

@Injectable()
export class Auth {
  private readonly fresh = new Map<string, number>();
  constructor(@Inject(Db) private readonly db: Db, @Inject(CODE_SENDER) private readonly sender: CodeSender) {}
  private hash(to: string, code: string) { return createHmac('sha256', config.authSecret).update(`${to}:${code}`).digest('hex'); }

  /** Codes are counted for each inbox, so other spellings of one address do not give more of them. */
  async sendCode(to: string): Promise<'ok' | 'full' | 'too_many'> {
    const room = await this.room(to); if (room !== 'ok') return room;
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), key = contactKey(to);
    if (!(await this.db.nobody((t) => t.one('select app.keep_code($1, $2) as ok', key, this.hash(key, code))))!.ok) return 'too_many';
    await this.sender.send(to, code);
    return 'ok';
  }
  private room(to: string, codes = config.newCodes): Promise<'ok' | 'full' | 'too_many'> { return this.db.nobody((t) => t.one('select app.room_for($1, $2, $3) as r', to, config.maxPeople, codes)).then((x) => x!.r); }
  async useCode(to: string, code: string): Promise<'ok' | 'wrong' | 'expired'> {
    const key = contactKey(to); return (await this.db.nobody((t) => t.one('select app.use_code($1, $2) as state', key, this.hash(key, code))))!.state;
  }
  private find(to: string): Promise<string | null> { return this.db.nobody((t) => t.one('select app.find_person($1) as id', to)).then((r) => r!.id); }

  async verifyCode(to: string, code: string, adult: boolean, device: string): Promise<{ token: string; isNew: boolean } | 'wrong' | 'expired' | 'adult_needed' | 'full'> {
    // An unknown person must confirm their age first, and that must not use up the code.
    if (!(await this.find(to)) && !adult) return 'adult_needed';
    if ((await this.room(to, 0)) !== 'ok') return 'full';
    const state = await this.useCode(to, code);
    if (state !== 'ok') return state;
    const fresh = randomUUID(), id = await this.open(fresh, to);
    return { token: await this.session(id, device), isNew: id === fresh };
  }

  /** Right email and wrong password, or an email nobody uses: the answer is the same. */
  async verifyPassword(to: string, password: string, device: string): Promise<{ token: string } | 'wrong' | 'locked'> {
    const id = await this.find(to), r = await this.tryPassword(id, password);
    return r === 'ok' ? { token: await this.session(id!, device) } : r;
  }
  async tryPassword(id: string | null, password: string): Promise<'ok' | 'wrong' | 'locked'> {
    const w = id ? await this.db.nobody((t) => t.one('select * from app.password_try($1)', id)) : null;
    if (w?.locked) return 'locked';
    if (!(await samePassword(password, w?.hash ?? null))) return 'wrong';
    await this.db.nobody((t) => t.run('select app.password_right($1)', id)); return 'ok';
  }

  private async session(id: string, device: string) {
    const session = randomUUID();
    await this.db.as(id, (t) => t.insert('person_session', { id: session, personId: id, label: device }));
    return new SignJWT({ session_id: session }).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer('lifeora').setIssuedAt().setExpirationTime('30d').sign(secret);
  }

  /** Gives the account that this address opens. It is a new one only when no account has the address. */
  open(id: string, contact: string): Promise<string> { return this.db.nobody((t) => t.one('select app.open_account($1, $2) as id', id, contact)).then((r) => r!.id); }

  async check(token: string, mustExist = true): Promise<{ id: string; session: string; contact?: string } | null> {
    if (!token) return null;
    try {
      const { payload } = jwks ? await jwtVerify(token, jwks, { issuer: `${config.supabaseUrl}/auth/v1`, audience: 'authenticated' })
        : await jwtVerify(token, secret, { issuer: 'lifeora', algorithms: ['HS256'] });
      const id = payload.sub!, session = String(payload.session_id ?? '');
      if (!session) return null;
      const contact = String(payload.email || (payload.phone ? `+${String(payload.phone).replace(/^\+/, '')}` : ''));
      if (!mustExist) return { id, session, contact };
      const alive = await this.db.as(id, async (t) => {
        const p = await t.one('select closed_at from person where id = $1', id);
        if (!p || p.closedAt) return false;
        const s = await t.one('select revoked_at from person_session where id = $1', session);
        if (s?.revokedAt) return false;
        if (!s) await t.insert('person_session', { id: session, personId: id }, 'on conflict do nothing');
        else if (Date.now() - (this.fresh.get(session) ?? 0) > 300_000) {
          await t.run('update person_session set last_seen_at = now() where id = $1', session);
          this.fresh.set(session, Date.now());
        }
        return true;
      });
      return alive ? { id, session } : null;
    } catch (e: any) {
      if (e?.code?.startsWith?.('ERR_J')) return null;
      throw e;
    }
  }
}
