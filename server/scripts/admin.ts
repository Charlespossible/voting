// Creates an admin, or resets the password of an existing one.
// Usage: npm run admin -- <username>
import readline from 'node:readline';
import { pool, run } from '../db';
import { hashPassword } from '../security';

function askHidden(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  return new Promise((resolve) => {
    rl.question(question, (answer) => { rl.close(); console.log(); resolve(answer); });
    // Stop readline echoing the password as it is typed.
    (rl as unknown as { _writeToOutput: () => void })._writeToOutput = () => {};
  });
}

async function main() {
  const username = process.argv[2]?.trim().toLowerCase();
  if (!username) throw new Error('Give a username, for example: npm run admin -- charles');
  const password = await askHidden(`Password for ${username} (10+ characters): `);
  if (password.length < 10) throw new Error('Use at least 10 characters.');
  await run('INSERT INTO admins (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash',
    [username, await hashPassword(password)]);
  console.log(`Admin "${username}" is ready.`);
}

main()
  .catch((err) => { console.error(err.message || err.code); process.exitCode = 1; })
  .finally(() => pool.end());
