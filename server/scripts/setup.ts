// Creates .env if it is missing, then creates the database and tables.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { config, root } from '../config';

async function connect(options: ConstructorParameters<typeof Client>[0]) {
  const client = new Client(options);
  await client.connect();
  return client;
}

export async function createTables() {
  const client = await connect(config.db).catch(async (err) => {
    // 3D000: the database does not exist yet. Create it, then try again.
    if (err.code !== '3D000' || !config.db.database) throw err;
    const server = await connect({ ...config.db, database: 'postgres' });
    await server.query(`CREATE DATABASE ${server.escapeIdentifier(config.db.database)}`);
    await server.end();
    return connect(config.db);
  });
  await client.query(fs.readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8'));
  await client.end();
}

async function main() {
  const envFile = path.join(root, '.env');
  if (!fs.existsSync(envFile)) {
    const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    fs.writeFileSync(envFile, example.replace('APP_SECRET=', `APP_SECRET=${randomBytes(32).toString('hex')}`));
    console.log('Created .env with a new APP_SECRET.\nPut your PostgreSQL password in it as DB_PASSWORD, then run this again.');
    return;
  }
  await createTables();
  console.log('Database is ready.');
}

if (require.main === module) {
  main().catch((err) => {
    const where = 'host' in config.db ? `${config.db.host}:${config.db.port}` : 'the DATABASE_URL address';
    const hints: Record<string, string> = {
      ECONNREFUSED: `Nothing is answering at ${where}. Start PostgreSQL, or correct DB_HOST and DB_PORT in .env.`,
      '28P01': 'PostgreSQL refused the login. Check DB_USER and DB_PASSWORD in .env.',
    };
    console.error(`Setup failed: ${hints[/password must be/.test(err.message) ? '28P01' : err.code] ?? (err.message || err.code)}`);
    process.exit(1);
  });
}
