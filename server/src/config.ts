const need = (k: string, dev: string): string => {
  const v = process.env[k];
  if (v) return v;
  if (process.env.NODE_ENV === 'production') throw new Error(`${k} must be set`);
  return dev;
};
export const config = {
  production: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT ?? 8080),
  databaseUrl: need('DATABASE_URL', 'postgres://lifeora:lifeora@localhost:55432/lifeora'),
  /** "codes" signs people in with codes from this server; "supabase" accepts Supabase tokens. */
  authMode: (process.env.AUTH_MODE ?? 'codes') as 'codes' | 'supabase',
  authSecret: need('AUTH_SECRET', 'local-development-secret-not-for-real-use'),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseKey: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_KEY ?? '',
  /** Reminders are sent from the server itself, unless a separate worker does it. */
  sendHere: process.env.WORKER !== 'separate',
  /** 32 bytes in base64. Encrypts health, pregnancy and children's details before they reach the database. */
  sealKey: need('SEAL_KEY', Buffer.alloc(32, 7).toString('base64')),
  /** The email or phone number the owner of this Lifeora signs in with. Only that person sees the owner page. */
  owner: (process.env.OWNER_SIGN_IN ?? '').trim().replace(/^\+?[\d ()-]+$/, (x) => x.replace(/[ ()-]/g, '')), ownerName: process.env.OWNER_NAME || 'Harinder', /** Shown to people who reach a limit. The owner page can change it. */ ownerContact: process.env.OWNER_CONTACT ?? 'er.harinder.kaur.dhot@gmail.com',
  /** Sends sign-in codes from the owner's Gmail, through scripts/gmail-code-sender.gs. Both are secrets. */
  mailUrl: (process.env.MAIL_SCRIPT_URL ?? '').trim(), mailKey: (process.env.MAIL_SCRIPT_KEY ?? '').trim(),
  webOrigin: (process.env.WEB_ORIGIN ?? 'http://localhost:8081').split(',').map((x) => x.trim().replace(/\/+$/, '')).join(','),
  /** How many people may have an account here. 0 means no limit. */
  maxPeople: Number(process.env.MAX_PEOPLE ?? (process.env.NODE_ENV === 'production' ? 10 : 0)), /** Codes a day to addresses without an account. Gmail sends about 100 a day in all. */ newCodes: process.env.NODE_ENV === 'production' ? 30 : 0,
  /** The AI assistant is off unless ASSISTANT=on and there is a key for the chosen service. */
  assistant: {
    on: process.env.ASSISTANT === 'on', service: (['gemini', 'claude'].includes(process.env.ASSISTANT_SERVICE ?? '') ? process.env.ASSISTANT_SERVICE : 'openai') as 'gemini' | 'openai' | 'claude', model: process.env.ASSISTANT_MODEL ?? '',
    /** "free" is Google's free tier, which must not receive personal information. Set "paid" only when billing is on. */
    plan: (process.env.ASSISTANT_SERVICE !== 'gemini' || process.env.ASSISTANT_PLAN === 'paid' ? 'paid' : 'free') as 'free' | 'paid',
    geminiKey: process.env.GEMINI_API_KEY ?? '', claudeKey: process.env.ANTHROPIC_API_KEY ?? '', openaiKey: process.env.OPENAI_API_KEY ?? '',
    /** The most the AI may cost for everyone together in a month, in US dollars. */
    monthly: Number(process.env.ASSISTANT_MONTHLY_USD ?? 2.5), /** Parts not in use. "ideas" is off to save money, because meals, recipes and workouts have their own screens. */
    off: (process.env.ASSISTANT_OFF ?? 'ideas').split(',').map((x) => x.trim()).filter(Boolean),
  },
};
