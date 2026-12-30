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
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:8081',
};
