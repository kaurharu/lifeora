import type { CodeSender } from './auth.js';
import { config } from './config.js';
import { Fail } from './http.js';

/** Sends one code by email. Uses the web, not mail ports, because free hosting often blocks those. */
export async function mailCode(to: string, code: string, url = config.mailUrl, key = config.mailKey): Promise<void> {
  let why = 'no answer';
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key, to, code }), signal: AbortSignal.timeout(20_000) }), text = await r.text();
    try { const x = JSON.parse(text); if (x.ok === true) return; why = String(x.why ?? 'refused').slice(0, 20); } catch { why = `not the script's answer, status ${r.status}`; }
  } catch { /* the address is a secret, so the error itself is not written down */ }
  console.error(`sending a sign-in code failed: ${why}`); throw new Fail('unavailable');
}
/** Emails the code when that is set up. On a person's own computer it is also shown in the terminal, never on a live server. */
export const codeSender: CodeSender = {
  async send(to, code) {
    if (!config.production) console.log(`Sign-in code for ${to}: ${code}`);
    const mail = to.includes('@'), ready = config.mailUrl && config.mailKey;
    if (mail && ready) return mailCode(to, code);
    if (!config.production) return;
    if (!mail) throw new Fail('email_only');
    console.error('sending a sign-in code failed: MAIL_SCRIPT_URL and MAIL_SCRIPT_KEY are not set'); throw new Fail('unavailable');
  },
};
