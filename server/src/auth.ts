import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { config } from './config.js';
import { Db } from './db.js';

export interface CodeSender { send(to: string, code: string): Promise<void> }
export const CODE_SENDER = 'CODE_SENDER';
/** Prints codes for local work. A real SMS and email sender replaces this before launch. */
export const consoleSender: CodeSender = {
  async send(to, code) {
    if (config.production) throw new Error('No SMS or email provider is set up');
    console.log(`Sign-in code for ${to}: ${code}`);
  },
};

const secret = new TextEncoder().encode(config.authSecret);
const jwks = config.authMode === 'supabase' ? createRemoteJWKSet(new URL('/auth/v1/.well-known/jwks.json', config.supabaseUrl)) : null;

@Injectable()
export class Auth {
  private readonly fresh = new Map<string, number>();
  constructor(@Inject(Db) private readonly db: Db, @Inject(CODE_SENDER) private readonly sender: CodeSender) {}
  private hash(to: string, code: string) { return createHmac('sha256', config.authSecret).update(`${to}:${code}`).digest('hex'); }

  async sendCode(to: string): Promise<boolean> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (!(await this.db.nobody((t) => t.one('select app.keep_code($1, $2) as ok', to, this.hash(to, code))))!.ok) return false;
    await this.sender.send(to, code);
    return true;
  }

  async verifyCode(to: string, code: string, adult: boolean, device: string): Promise<{ token: string; isNew: boolean } | 'wrong' | 'expired' | 'adult_needed'> {
    // An unknown person must confirm their age first, and that must not use up the code.
    const known = await this.db.nobody((t) => t.one('select app.find_person($1) as id', to));
    if (!known!.id && !adult) return 'adult_needed';
    const state = (await this.db.nobody((t) => t.one('select app.use_code($1, $2) as state', to, this.hash(to, code))))!.state;
    if (state !== 'ok') return state;
    const id = known!.id ?? randomUUID();
    if (!known!.id) await this.register(id, to);
    const session = randomUUID();
    await this.db.as(id, (t) => t.insert('person_session', { id: session, personId: id, label: device }));
    const token = await new SignJWT({ session_id: session }).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer('lifeora').setIssuedAt().setExpirationTime('30d').sign(secret);
    return { token, isNew: !known!.id };
  }

  register(id: string, contact: string) {
    return this.db.as(id, (t) => t.insert('person', { id, [contact.includes('@') ? 'email' : 'phone']: contact, adultConfirmedAt: new Date() }));
  }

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
