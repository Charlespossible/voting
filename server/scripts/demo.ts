// Loads two demo elections with known codes, so the voter screens can be tried.
// Running it again resets them. Real elections are not touched.
import { pool, rows, run, transaction, type Db } from '../db';
import { encryptCode, hashCode } from '../security';
import { requireSecret } from '../config';

const OPEN = 'Demo election';
const CLOSED = 'Demo election (closed)';
const openCodes = ['DEMO-0001', 'DEMO-0002', 'DEMO-0003', 'DEMO-0004', 'DEMO-0005'];
const closedCode = 'DEMO-DONE';
const names = ['Amina Bello', 'Tunde Okafor', 'Ngozi Eze', 'Ibrahim Musa', 'Funke Adeyemi'];

// [name, manifesto, votes in the closed election]
const ballot: { title: string; candidates: [string, string, number][]; against?: number; abstain: number }[] = [
  { title: 'President', abstain: 0, candidates: [
    ['Amina Bello', 'Open books and a meeting every month.', 3],
    ['Tunde Okafor', 'Grow the welfare fund and clear old dues.', 1],
    ['Ngozi Eze', '', 0]] },
  { title: 'General Secretary', abstain: 0, candidates: [
    ['Ibrahim Musa', 'Minutes sent out within two days.', 2],
    ['Funke Adeyemi', 'One shared calendar for every event.', 2]] },
  { title: 'Treasurer', abstain: 1, against: 1, candidates: [
    ['Chidi Nwosu', 'Quarterly accounts for every member.', 2]] },
];

async function addElection(db: Db, title: string, codes: string[], closed: boolean) {
  const [{ id }] = await rows<{ id: number }>(
    `INSERT INTO elections (title, opens_at, closes_at, locked_at)
     VALUES ($1, now() - interval '2 days', now() + $2::interval, now() - interval '2 days') RETURNING id`,
    [title, closed ? '-1 hour' : '7 days'], db);

  for (const p of ballot) {
    const [position] = await rows<{ id: number }>('INSERT INTO positions (election_id, title) VALUES ($1, $2) RETURNING id', [id, p.title], db);
    const tally = (candidateId: number | null, choice: string, votes: number) =>
      run('INSERT INTO tallies (position_id, candidate_id, choice, votes) VALUES ($1, $2, $3, $4)', [position.id, candidateId, choice, closed ? votes : 0], db);
    for (const [name, manifesto, votes] of p.candidates) {
      const [candidate] = await rows<{ id: number }>(
        'INSERT INTO candidates (position_id, name, manifesto) VALUES ($1, $2, $3) RETURNING id', [position.id, name, manifesto], db);
      await tally(candidate.id, 'for', votes);
      if (p.candidates.length === 1) await tally(candidate.id, 'against', p.against ?? 0);
    }
    await tally(null, 'abstain', p.abstain);
  }

  // In the closed election, four of the five members voted.
  for (const [i, name] of names.entries()) {
    await run('INSERT INTO voters (election_id, name, code_hash, code_encrypted, has_voted) VALUES ($1, $2, $3, $4, $5)',
      [id, name, codes[i] ? hashCode(codes[i]) : null, codes[i] && !closed ? encryptCode(codes[i]) : null, closed && i < 4], db);
  }
}

async function main() {
  requireSecret();
  await transaction(async (db) => {
    // Found by their codes, so a real election with the same title is safe.
    const old = (await rows<{ id: number }>('SELECT DISTINCT election_id AS id FROM voters WHERE code_hash = ANY($1)',
      [[...openCodes, closedCode].map(hashCode)], db)).map((e) => e.id);
    await run('DELETE FROM tallies WHERE position_id IN (SELECT id FROM positions WHERE election_id = ANY($1))', [old], db);
    await run('DELETE FROM elections WHERE id = ANY($1)', [old], db);
    await addElection(db, OPEN, openCodes, false);
    await addElection(db, CLOSED, [closedCode], true);
  });
  const url = 'http://localhost:5610/#';
  console.log(`Demo ready. With "npm run dev" running, open:\n\nVote:\n${openCodes.map((c) => `  ${url}${c}`).join('\n')}\n\nSee results:\n  ${url}${closedCode}`);
}

main()
  .catch((err) => {
    console.error(err.code === '42P01' || err.code === '3D000' ? 'The database is not set up yet. Run `npm run setup` first.' : err.message || err.code);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
