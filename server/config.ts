import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Works from both server/ (tsx) and dist/server/ (compiled).
function findRoot(dir: string): string {
  return fs.existsSync(path.join(dir, 'package.json')) ? dir : findRoot(path.dirname(dir));
}

export const root = findRoot(__dirname);
dotenv.config({ path: path.join(root, '.env') });

const env = process.env;

export const config = {
  port: env.PORT || '4610',
  trustProxy: Number(env.TRUST_PROXY || 0),
  secret: env.APP_SECRET || '',
  db: env.DATABASE_URL ? { connectionString: env.DATABASE_URL } : {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 5432),
    user: env.DB_USER || 'postgres',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'voting',
  },
};

export function requireSecret() {
  if (config.secret.length < 32) {
    throw new Error('APP_SECRET is missing or shorter than 32 characters. Run `npm run setup` first.');
  }
}
