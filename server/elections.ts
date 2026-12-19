import type { Candidate, ElectionSummary, Outcome, Phase, Position, PositionResult, Results } from '../shared/types';
import { rows, run, transaction, type Db } from './db';
import { AppError } from './errors';

// clock_timestamp() is the actual time. now() would be the time the transaction
// began, which may be before it finished waiting for a lock.
const PHASE = `CASE
  WHEN e.locked_at IS NULL THEN 'draft'
  WHEN clock_timestamp() < e.opens_at THEN 'scheduled'
  WHEN clock_timestamp() < e.closes_at THEN 'open'
  ELSE 'closed' END`;

const SUMMARY = `SELECT e.id, e.title, e.opens_at AS "opensAt", e.closes_at AS "closesAt", ${PHASE} AS phase,
  (SELECT COUNT(*)::int FROM voters v WHERE v.election_id = e.id) AS voters,
  (SELECT COUNT(*)::int FROM voters v WHERE v.election_id = e.id AND v.has_voted) AS voted
  FROM elections e`;

export const listElections = () => rows<ElectionSummary>(`${SUMMARY} ORDER BY e.id DESC`);

export async function getElection(id: number): Promise<ElectionSummary> {
  const [election] = await rows<ElectionSummary>(`${SUMMARY} WHERE e.id = $1`, [id]);
  if (!election) throw new AppError(404, 'That election does not exist.');
  return election;
}

/** Lock the election row until the transaction ends, and say what phase it is in. */
export async function lockPhase(db: Db, id: number): Promise<Phase> {
  const locked = await run('SELECT id FROM elections WHERE id = $1 FOR UPDATE', [id], db);
  if (!locked) throw new AppError(404, 'That election does not exist.');
  // A second statement, so it reads the row and the clock after any wait.
  const [row] = await rows<{ phase: Phase }>(`SELECT ${PHASE} AS phase FROM elections e WHERE e.id = $1`, [id], db);
  return row.phase;
}

/** Run a change that is only allowed before the ballot is locked. */
export function editDraft<T>(id: number, work: (db: Db) => Promise<T>): Promise<T> {
  return transaction(async (db) => {
    if ((await lockPhase(db, id)) !== 'draft') {
      throw new AppError(409, 'The ballot is locked, so this can no longer be changed.');
    }
    return work(db);
  });
}

export async function getPositions(electionId: number): Promise<Position[]> {
  const positions = await rows<{ id: number; title: string }>(
    'SELECT id, title FROM positions WHERE election_id = $1 ORDER BY id', [electionId]);
  const candidates = await rows<Candidate & { positionId: number }>(
    `SELECT c.id, c.position_id AS "positionId", c.name, c.manifesto, c.photo IS NOT NULL AS "hasPhoto"
     FROM candidates c JOIN positions p ON p.id = c.position_id WHERE p.election_id = $1 ORDER BY c.id`, [electionId]);
  return positions.map((p) => ({
    ...p,
    candidates: candidates
      .filter((c) => c.positionId === p.id)
      .map(({ id, name, manifesto, hasPhoto }) => ({ id, name, manifesto, hasPhoto })),
  }));
}

export function decide(candidates: { id: number; votes: number }[], against: number | null): { outcome: Outcome; winnerIds: number[] } {
  if (against !== null) {
    const [only] = candidates;
    if (only.votes === 0 && against === 0) return { outcome: 'none', winnerIds: [] };
    return only.votes > against ? { outcome: 'elected', winnerIds: [only.id] } : { outcome: 'rejected', winnerIds: [] };
  }
  const top = Math.max(...candidates.map((c) => c.votes));
  if (top === 0) return { outcome: 'none', winnerIds: [] };
  const winnerIds = candidates.filter((c) => c.votes === top).map((c) => c.id);
  return { outcome: winnerIds.length > 1 ? 'tie' : 'elected', winnerIds };
}

/** The only place votes are counted. Refuses to run until voting has closed. */
export async function getResults(electionId: number): Promise<Results> {
  const election = await getElection(electionId);
  if (election.phase !== 'closed') throw new AppError(403, 'Results are available once voting has closed.');

  const tallies = await rows<{ positionId: number; candidateId: number | null; choice: string; votes: number }>(
    `SELECT t.position_id AS "positionId", t.candidate_id AS "candidateId", t.choice, t.votes
     FROM tallies t JOIN positions p ON p.id = t.position_id WHERE p.election_id = $1`, [electionId]);
  const [afterLock] = await rows<{ codesReissued: number; membersAdded: number }>(
    `SELECT COUNT(*) FILTER (WHERE a.action = 'Code reissued')::int AS "codesReissued",
       COUNT(*) FILTER (WHERE a.action = 'Member added')::int AS "membersAdded"
     FROM audit_log a JOIN elections e ON e.id = a.election_id
     WHERE e.id = $1 AND a.created_at >= e.locked_at`, [electionId]);

  const positions = (await getPositions(electionId)).map((p): PositionResult => {
    const own = tallies.filter((t) => t.positionId === p.id);
    // Every ballot answers every position, so the two must agree.
    const total = own.reduce((sum, t) => sum + t.votes, 0);
    if (total !== election.voted) throw new Error(`Election ${electionId}, position ${p.id}: ${total} votes but ${election.voted} voters.`);

    const count = (choice: string, candidateId: number | null) =>
      own.find((t) => t.choice === choice && t.candidateId === candidateId)?.votes ?? 0;
    const candidates = p.candidates.map((c) => ({ ...c, votes: count('for', c.id) }));
    const against = candidates.length === 1 ? count('against', candidates[0].id) : null;
    return { id: p.id, title: p.title, candidates, against, abstained: count('abstain', null), ...decide(candidates, against) };
  });

  return { voters: election.voters, voted: election.voted, ...afterLock, positions };
}

export const audit = (admin: string, electionId: number | null, action: string, detail = '', db?: Db) =>
  run('INSERT INTO audit_log (admin, election_id, action, detail) VALUES ($1, $2, $3, $4)',
    [admin, electionId, action, detail.slice(0, 255)], db);
