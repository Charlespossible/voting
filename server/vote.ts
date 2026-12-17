import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { VoterView } from '../shared/types';
import { rows, run, transaction } from './db';
import { getElection, getPositions, getResults, lockPhase } from './elections';
import { AppError } from './errors';
import { hashCode } from './security';

interface VoterRow { id: number; electionId: number; name: string; hasVoted: boolean }

const codeSchema = z.string().trim().min(1, 'Enter your voting code.').max(40);

async function findVoter(code: string) {
  const [voter] = await rows<VoterRow>(
    'SELECT id, election_id AS "electionId", name, has_voted AS "hasVoted" FROM voters WHERE code_hash = $1', [hashCode(code)]);
  if (!voter) throw new AppError(404, 'That code was not recognised. Check it, or ask your election admin for a new one.');
  return voter;
}

async function viewFor(code: string): Promise<VoterView> {
  const voter = await findVoter(code);
  const { voters, voted, ...election } = await getElection(voter.electionId);
  const view: VoterView = { voterName: voter.name, hasVoted: voter.hasVoted, election };
  if (election.phase === 'open' && !view.hasVoted) view.positions = await getPositions(election.id);
  if (election.phase === 'closed') view.results = await getResults(election.id);
  return view;
}

export const voteRouter = Router();

// Only failed attempts count, so a whole meeting can vote over one Wi-Fi network.
voteRouter.use(rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many incorrect codes from this network. Try again in 15 minutes.' },
}));

// POST, so codes stay out of URLs and server logs.
voteRouter.post('/open', async (req, res) => {
  const { code } = z.object({ code: codeSchema }).parse(req.body);
  res.json(await viewFor(code));
});

const castSchema = z.object({
  code: codeSchema,
  choices: z.array(z.object({
    positionId: z.number().int(),
    choice: z.enum(['for', 'against', 'abstain']),
    candidateId: z.number().int().nullable(),
  })).max(200),
});

voteRouter.post('/cast', async (req, res) => {
  const { code, choices } = castSchema.parse(req.body);
  const voter = await findVoter(code);
  const positions = await getPositions(voter.electionId);

  const ballot = positions.map((position) => {
    const answers = choices.filter((c) => c.positionId === position.id);
    if (answers.length !== 1) throw new AppError(400, `Make one choice for ${position.title}, or abstain.`);
    const { choice, candidateId } = answers[0];
    const onBallot = position.candidates.some((c) => c.id === candidateId);
    const valid = choice === 'abstain' ? candidateId === null
      : choice === 'for' ? onBallot
      : onBallot && position.candidates.length === 1; // Yes/No only when unopposed
    if (!valid) throw new AppError(400, `Your choice for ${position.title} is not on the ballot.`);
    return answers[0];
  });
  if (choices.length !== ballot.length) throw new AppError(400, 'This ballot includes a position that is not in this election.');

  await transaction(async (db) => {
    // Ballots take turns on this lock, and closing the vote waits for it too, so
    // no ballot can land after the count.
    if ((await lockPhase(db, voter.electionId)) !== 'open') {
      throw new AppError(409, 'Voting is not open, so your ballot was not counted.');
    }
    // Only one request can ever flip has_voted to true. Checking the code
    // again stops one that was reissued a moment ago.
    const claimed = await run(
      'UPDATE voters SET has_voted = TRUE, code_encrypted = NULL WHERE id = $1 AND NOT has_voted AND code_hash = $2', [voter.id, hashCode(code)], db);
    if (claimed !== 1) throw new AppError(409, 'This code has already been used to vote.');
    // Rewrites every total in the election, adding 0 to the options not chosen.
    // Touching only the chosen ones would show which they were (see schema.sql).
    await run(
      `UPDATE tallies t SET votes = t.votes + (EXISTS (
         SELECT 1 FROM unnest($2::int[], $3::int[], $4::text[]) AS b (position_id, candidate_id, choice)
         WHERE b.position_id = t.position_id AND b.choice = t.choice AND b.candidate_id IS NOT DISTINCT FROM t.candidate_id
       ))::int
       WHERE t.position_id IN (SELECT id FROM positions WHERE election_id = $1)`,
      [voter.electionId, ballot.map((b) => b.positionId), ballot.map((b) => b.candidateId), ballot.map((b) => b.choice)], db);
  });

  res.json(await viewFor(code));
});
