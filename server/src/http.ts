import { type ArgumentsHost, Catch, type CanActivate, createParamDecorator, type ExceptionFilter, type ExecutionContext, HttpException, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { z } from 'zod';
import { Auth } from './auth.js';

const STATUS: Record<string, number> = {
  bad_request: 400, not_signed_in: 401, forbidden: 403, consent_needed: 403, not_found: 404, invitation_not_found: 404, conflict: 409, too_many: 429, full: 403, password_locked: 429, password_wrong: 400, password_weak: 400, unavailable: 503,
};
/** Every error carries a short code. The app turns it into a sentence in the person's language. */
export class Fail extends HttpException {
  constructor(readonly code: string, readonly detail?: unknown) { super({ error: code, detail }, STATUS[code] ?? 409); }
}
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value ?? {});
  if (!r.success) throw new Fail('bad_request', r.error.issues.map((i) => ({ field: i.path.join('.'), problem: i.message })));
  return r.data;
}

@Catch()
export class Errors implements ExceptionFilter {
  catch(e: any, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse();
    let out = e;
    if (!(e instanceof HttpException)) {
      if (e?.code === 'P0001') out = new Fail(String(e.message));                      // raised on purpose by our database functions
      else if (e?.code === '42501') out = new Fail('forbidden');                       // stopped by a row-level rule
      else if (e?.code === '23505') out = new Fail('conflict');
      else if (['23503', '23514', '22P02', '22007', '23502'].includes(e?.code)) out = new Fail('bad_request');
      else { console.error('unexpected', e?.code ?? '', e?.stack ?? e); out = new HttpException({ error: 'unexpected' }, 500); }
    }
    const body = out instanceof Fail ? out.getResponse() : out.getStatus() === 500 ? { error: 'unexpected' } : { error: out.getStatus() === 404 ? 'not_found' : 'bad_request' };
    reply.status(out.getStatus()).send(body);
  }
}

export const NEEDS = 'needs';
/** Names the permission a route needs. A route without one is refused, and fails the tests. */
export const Needs = (permission: string) => SetMetadata(NEEDS, permission);
export const Public = () => Needs('public');
export interface Me { id: string; session: string }
export const Me = createParamDecorator((_: unknown, c: ExecutionContext): Me => c.switchToHttp().getRequest().me);

@Injectable()
export class Guard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector, @Inject(Auth) private readonly auth: Auth) {}
  async canActivate(c: ExecutionContext) {
    const needs = this.reflector.get<string | undefined>(NEEDS, c.getHandler());
    if (!needs) throw new Fail('forbidden');
    if (needs === 'public') return true;
    const req = c.switchToHttp().getRequest();
    const me = await this.auth.check(String(req.headers.authorization ?? '').replace(/^Bearer /, ''), needs !== 'register');
    if (!me) throw new Fail('not_signed_in');
    req.me = me;
    return true;
  }
}
