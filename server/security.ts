import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const hmac = (purpose: string, value: string) =>
  createHmac('sha256', config.secret).update(`${purpose}:${value}`).digest('hex');

/* Admin passwords */

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await scryptAsync(password, salt, 64), key);
}

/* Admin sessions: `id.expiry.signature`. The password hash is part of the
   signature, so changing a password signs that admin out everywhere. */

export const SESSION_HOURS = 12;

export function createSession(adminId: number, passwordHash: string) {
  const body = `${adminId}.${Date.now() + SESSION_HOURS * 3600_000}`;
  return `${body}.${hmac('session', body + passwordHash)}`;
}

export function readSession(token: string) {
  const [id, expiry, signature] = token.split('.');
  if (!signature || !(Number(expiry) > Date.now())) return null;
  return {
    adminId: Number(id),
    isValidFor(passwordHash: string) {
      const expected = Buffer.from(hmac('session', `${id}.${expiry}${passwordHash}`));
      const actual = Buffer.from(signature);
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
  };
}

/* Voting codes: 8 characters, about a trillion combinations. No 0/O or 1/I/L
   because people read them aloud. Voters are looked up by the code's HMAC. The
   code is also kept encrypted until it is used, so any admin can send it. */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createCode() {
  const chars = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export function hashCode(code: string) {
  return hmac('code', code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
}

const codeKey = () => createHash('sha256').update(`code-encryption:${config.secret}`).digest();

export function encryptCode(code: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', codeKey(), iv);
  const body = Buffer.concat([cipher.update(code, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Null if it was encrypted with a different APP_SECRET, where the code would not work anyway. */
export function decryptCode(stored: string): string | null {
  try {
    const data = Buffer.from(stored, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', codeKey(), data.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(data.subarray(12, 28));
    return decipher.update(data.subarray(28), undefined, 'utf8') + decipher.final('utf8');
  } catch {
    return null;
  }
}
