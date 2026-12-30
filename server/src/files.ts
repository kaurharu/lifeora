import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { config } from './config.js';
export interface FileStore { put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<Buffer>; remove(key: string): Promise<void>; ready?(): Promise<void> }
export const FILES = 'FILES';
const root = resolve(process.env.FILE_DIR ?? '.data/files');
/** Keeps files in a folder, for local work. */
export const folder: FileStore = {
  async put(k, d) { const f = join(root, k); await mkdir(dirname(f), { recursive: true }); await writeFile(f, d, { mode: 0o600 }); },
  get: (k) => readFile(join(root, k)), remove: (k) => rm(join(root, k), { force: true }),
};
/** Supabase Storage, in one private bucket that is made on the first start. */
export const supabaseFiles = (url: string, key: string, bucket = 'lifeora'): FileStore => {
  // New secret keys (sb_secret_…) go in "apikey" only. The older service_role keys are also sent as a token.
  const headers: Record<string, string> = { apikey: key, ...(key.startsWith('eyJ') && { authorization: `Bearer ${key}` }) }, base = `${url.replace(/\/+$/, '')}/storage/v1`, at = (k: string) => `${base}/object/${bucket}/${k}`;
  const call = (to: string, init: RequestInit = {}) => fetch(to, { ...init, headers: { ...headers, ...(init.headers as object) }, signal: AbortSignal.timeout(20_000) });
  const ok = async (r: Promise<Response>) => { const x = await r; if (!x.ok) throw new Error(`files ${x.status}`); return x; };
  return {
    async put(k, d, mime) { await ok(call(at(k), { method: 'POST', headers: { 'content-type': mime }, body: new Uint8Array(d) })); },
    async get(k) { return Buffer.from(await (await ok(call(at(k)))).arrayBuffer()); },
    async remove(k) { const r = await call(at(k), { method: 'DELETE' }); if (!r.ok && r.status !== 404 && !(r.status === 400 && /not.?found/i.test(await r.text()))) throw new Error(`files ${r.status}`); },
    async ready() {
      const r = await call(`${base}/bucket/${bucket}`);
      if (r.ok) { if ((await r.json() as { public?: boolean }).public) throw new Error(`The Supabase bucket "${bucket}" is public. Make it private, then start again.`); return; }
      if (r.status === 401 || r.status === 403) throw new Error('Supabase refused SUPABASE_SECRET_KEY. Copy the secret key again.');
      await ok(call(`${base}/bucket`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: bucket, name: bucket, public: false }) }));
    },
  };
};
/** The file store for this server: Supabase when it is set up, otherwise a folder on this computer. */
export const fileStore = (): FileStore => {
  if (config.supabaseUrl && config.supabaseKey) return supabaseFiles(config.supabaseUrl, config.supabaseKey, process.env.SUPABASE_BUCKET || undefined);
  // A hosted server loses its own disk at every restart, so pictures must not be kept there by accident.
  if (config.production && !process.env.FILE_DIR) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY, so that pictures are kept');
  return folder;
};
/** Trusts the file's own first bytes, not its name. */
export function fileType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
}
