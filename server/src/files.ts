import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
export interface FileStore { put(key: string, data: Buffer, mime: string): Promise<void>; get(key: string): Promise<Buffer>; remove(key: string): Promise<void> }
export const FILES = 'FILES';
const root = resolve(process.env.FILE_DIR ?? '.data/files');
/** Keeps files in a folder, for local work. */
export const folder: FileStore = {
  async put(k, d) { const f = join(root, k); await mkdir(dirname(f), { recursive: true }); await writeFile(f, d, { mode: 0o600 }); },
  get: (k) => readFile(join(root, k)), remove: (k) => rm(join(root, k), { force: true }),
};
/** Supabase Storage, with a private bucket called "receipts". */
export const supabaseFiles = (url: string, serviceKey: string): FileStore => {
  const at = (k: string) => `${url}/storage/v1/object/receipts/${k}`, headers = { authorization: `Bearer ${serviceKey}` };
  const ok = async (r: Promise<Response>) => { const x = await r; if (!x.ok) throw new Error(`files ${x.status}`); return x; };
  return { async put(k, d, mime) { await ok(fetch(at(k), { method: 'POST', headers: { ...headers, 'content-type': mime }, body: new Uint8Array(d) })); },
    async get(k) { return Buffer.from(await (await ok(fetch(at(k), { headers }))).arrayBuffer()); }, async remove(k) { await ok(fetch(at(k), { method: 'DELETE', headers })); } };
};
/** Trusts the file's own first bytes, not its name. */
export function fileType(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
}
