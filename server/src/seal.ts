import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.js';
const key = Buffer.from(config.sealKey, 'base64');
if (key.length !== 32) throw new Error('SEAL_KEY must be 32 bytes in base64');
/** Encrypts details before they reach the database. `owner` is bound in, so a value moved to another person's row will not open. */
export function seal(value: unknown, owner: string): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(owner));
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), body]);   // the first byte is the key version
}
export function open<T = any>(b: Buffer, owner: string): T {
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(1, 13));
  d.setAAD(Buffer.from(owner)); d.setAuthTag(b.subarray(13, 29));
  return JSON.parse(Buffer.concat([d.update(b.subarray(29)), d.final()]).toString('utf8'));
}
