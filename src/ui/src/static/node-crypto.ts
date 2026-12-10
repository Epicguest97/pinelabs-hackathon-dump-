// Browser stand-in for the parts of Node's `crypto` module the backend uses.
// Aliased in place of `crypto` by vite.config.ts for the static (no-server) build,
// so the backend's own modules run unchanged in the browser.

import { Buffer } from 'buffer';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { randomBytes as nobleRandom, utf8ToBytes } from '@noble/hashes/utils.js';

type Data = string | Uint8Array;
const bytes = (d: Data) => (typeof d === 'string' ? utf8ToBytes(d) : Uint8Array.from(d));

export function randomBytes(n: number): Buffer {
  return Buffer.from(nobleRandom(n));
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export function createHmac(algorithm: string, key: Data) {
  if (algorithm !== 'sha256') throw new Error(`Unsupported HMAC algorithm: ${algorithm}`);
  const h = hmac.create(sha256, bytes(key));
  const api = {
    update(data: Data) {
      h.update(bytes(data));
      return api;
    },
    digest(encoding?: 'hex') {
      const out = Buffer.from(h.digest());
      return encoding === 'hex' ? out.toString('hex') : out;
    },
  };
  return api;
}

/** Same contract as Node: throws when lengths differ, otherwise compares in constant time. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError('Input buffers must have the same byte length');
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** Lower cost factor than Node's default so seeding stays instant in the browser. */
export function scryptSync(password: Data, salt: Data, keylen: number): Buffer {
  return Buffer.from(scrypt(bytes(password), bytes(salt), { N: 2 ** 12, r: 8, p: 1, dkLen: keylen }));
}

export default { randomBytes, randomUUID, createHmac, timingSafeEqual, scryptSync };
