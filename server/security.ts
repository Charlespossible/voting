import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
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
   because people read them aloud. Only the HMAC is stored. */

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createCode() {
  const chars = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export function hashCode(code: string) {
  return hmac('code', code.toUpperCase().replace(/[^A-Z0-9]/g, ''));
}
