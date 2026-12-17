import { Pool, type PoolClient } from 'pg';
import { config } from './config';

export type Db = Pick<PoolClient, 'query'>;

export const pool = new Pool({ ...config.db, max: 10 });

// Without this, losing an idle connection (a database restart) would crash the app.
pool.on('error', (err) => console.error('Idle database connection lost:', err.message));

export async function rows<T>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}

/** Run a statement and return how many rows it affected. */
export async function run(sql: string, params: unknown[] = [], db: Db = pool): Promise<number> {
  return (await db.query(sql, params)).rowCount ?? 0;
}

export async function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch((rollbackError) => { broken = rollbackError; });
    throw err;
  } finally {
    client.release(broken);
  }
}
