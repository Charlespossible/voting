import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { AuditEntry, ElectionDetail, Phase, Voter } from '../shared/types';
import { rows, run, transaction, type Db } from './db';
import { audit, editDraft, getElection, getPositions, getResults, listElections, lockPhase } from './elections';
import { AppError } from './errors';
import { SESSION_HOURS, checkPassword, createCode, createSession, decryptCode, encryptCode, hashCode, hashPassword, readSession } from './security';

const COOKIE = 'admin_session';
interface AdminRow { id: number; username: string; password_hash: string }

const cookieOptions = (req: Request) =>
  ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/api/admin' }) as const;
const adminName = (res: Response): string => res.locals.admin;
export const idParam = (req: Request, name = 'id') =>
  z.coerce.number().int().positive().max(2 ** 31 - 1).parse(req.params[name]);
const id = idParam;

export const adminRouter = Router();

/* Sign in */

const decoyHash = hashPassword('decoy');

adminRouter.post('/login',
  rateLimit({
    windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many attempts. Try again in 15 minutes.' },
  }),
  async (req, res) => {
    const { username, password } = z.object({ username: z.string().max(60), password: z.string().max(200) }).parse(req.body);
    const [admin] = await rows<AdminRow>('SELECT * FROM admins WHERE username = $1', [username.trim().toLowerCase()]);
    // Always check a hash, so response time does not reveal which usernames exist.
    const ok = await checkPassword(password, admin?.password_hash ?? (await decoyHash));
    if (!admin || !ok) throw new AppError(401, 'Wrong username or password.');
    res.cookie(COOKIE, createSession(admin.id, admin.password_hash), { ...cookieOptions(req), maxAge: SESSION_HOURS * 3600_000 });
    res.json({ username: admin.username });
  });

adminRouter.post('/logout', (req, res) => {
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({});
});

adminRouter.use(async (req, res, next) => {
  const token = req.headers.cookie?.split('; ').find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const session = token ? readSession(token) : null;
  const [admin] = session ? await rows<AdminRow>('SELECT * FROM admins WHERE id = $1', [session.adminId]) : [];
  if (!admin || !session?.isValidFor(admin.password_hash)) throw new AppError(401, 'Sign in to continue.');
  res.locals.admin = admin.username;
  next();
});

adminRouter.get('/me', (_req, res) => { res.json({ username: adminName(res) }); });

/* Elections */

const electionSchema = z.object({
  title: z.string().trim().min(1, 'Give the election a title.').max(160),
  opensAt: z.coerce.date(),
  closesAt: z.coerce.date(),
}).refine((e) => e.closesAt > e.opensAt, 'Voting must close after it opens.');

adminRouter.get('/elections', async (_req, res) => { res.json(await listElections()); });

adminRouter.post('/elections', async (req, res) => {
  const e = electionSchema.parse(req.body);
  const [created] = await rows<{ id: number }>(
    'INSERT INTO elections (title, opens_at, closes_at) VALUES ($1, $2, $3) RETURNING id', [e.title, e.opensAt, e.closesAt]);
  await audit(adminName(res), created.id, 'Election created', e.title);
  res.status(201).json(created);
});

adminRouter.get('/elections/:id', async (req, res) => {
  const electionId = id(req);
  const election = await getElection(electionId);
  const voterList = await rows<Voter & { encrypted: string | null }>(
    `SELECT id, name, phone, code_hash IS NOT NULL AS "hasCode", has_voted AS "hasVoted",
       code_encrypted AS encrypted, sent_by AS "sentBy"
     FROM voters WHERE election_id = $1 ORDER BY lower(name), id`, [electionId]);
  const detail: ElectionDetail = {
    ...election,
    positions: await getPositions(electionId),
    voterList: voterList.map(({ encrypted, ...v }) => ({
      ...v, code: encrypted && !v.hasVoted && election.phase !== 'closed' ? decryptCode(encrypted) : null,
    })),
  };
  res.json(detail);
});

adminRouter.put('/elections/:id', async (req, res) => {
  const e = electionSchema.parse(req.body);
  await editDraft(id(req), (db) =>
    run('UPDATE elections SET title = $1, opens_at = $2, closes_at = $3 WHERE id = $4', [e.title, e.opensAt, e.closesAt, id(req)], db));
  res.json({});
});

adminRouter.delete('/elections/:id', async (req, res) => {
  const electionId = id(req);
  const { title } = await getElection(electionId);
  await editDraft(electionId, async (db) => {
    await run('DELETE FROM elections WHERE id = $1', [electionId], db);
    await audit(adminName(res), electionId, 'Draft deleted', title, db);
  });
  res.json({});
});

/* Phase changes */

adminRouter.post('/elections/:id/lock', async (req, res) => {
  const electionId = id(req);
  await editDraft(electionId, async (db) => {
    const positions = await rows<{ title: string; candidates: number }>(
      `SELECT p.title, COUNT(c.id)::int AS candidates FROM positions p LEFT JOIN candidates c ON c.position_id = p.id
       WHERE p.election_id = $1 GROUP BY p.id ORDER BY p.id`, [electionId], db);
    const [voters] = await rows<{ total: number; withoutCode: number }>(
      'SELECT COUNT(*)::int AS total, (COUNT(*) - COUNT(code_hash))::int AS "withoutCode" FROM voters WHERE election_id = $1', [electionId], db);
    const [{ ended }] = await rows<{ ended: boolean }>('SELECT closes_at <= clock_timestamp() AS ended FROM elections WHERE id = $1', [electionId], db);
    const empty = positions.find((p) => p.candidates === 0);

    if (!positions.length) throw new AppError(400, 'Add at least one position first.');
    if (empty) throw new AppError(400, `${empty.title} has no candidates yet.`);
    if (!voters.total) throw new AppError(400, 'Add your members first.');
    if (voters.withoutCode) throw new AppError(400, 'Some members have no voting code yet. Create codes first.');
    if (ended) throw new AppError(400, 'The closing time has already passed. Choose a later one.');

    // One running total per option: each candidate, abstain, and No if unopposed.
    await run(
      `INSERT INTO tallies (position_id, candidate_id, choice)
       SELECT c.position_id, c.id, 'for' FROM candidates c JOIN positions p ON p.id = c.position_id WHERE p.election_id = $1
       UNION ALL
       SELECT c.position_id, MIN(c.id), 'against' FROM candidates c JOIN positions p ON p.id = c.position_id
         WHERE p.election_id = $1 GROUP BY c.position_id HAVING COUNT(*) = 1
       UNION ALL
       SELECT id, NULL, 'abstain' FROM positions WHERE election_id = $1`, [electionId], db);
    await run('UPDATE elections SET locked_at = clock_timestamp() WHERE id = $1', [electionId], db);
    await audit(adminName(res), electionId, 'Ballot locked', `${positions.length} positions, ${voters.total} members`, db);
  });
  res.json({});
});

const changePhase = (req: Request, allowed: string[], refusal: string, work: (db: Db, electionId: number, phase: Phase) => Promise<unknown>) =>
  transaction(async (db) => {
    const electionId = id(req);
    const phase = await lockPhase(db, electionId);
    if (!allowed.includes(phase)) throw new AppError(409, refusal);
    await work(db, electionId, phase);
  });

adminRouter.post('/elections/:id/unlock', async (req, res) => {
  await changePhase(req, ['scheduled'], 'Voting has already opened, so the ballot cannot be unlocked.', async (db, electionId) => {
    await run('DELETE FROM tallies WHERE position_id IN (SELECT id FROM positions WHERE election_id = $1)', [electionId], db);
    await run('UPDATE elections SET locked_at = NULL WHERE id = $1', [electionId], db);
    await audit(adminName(res), electionId, 'Ballot unlocked', '', db);
  });
  res.json({});
});

adminRouter.post('/elections/:id/close', async (req, res) => {
  await changePhase(req, ['open'], 'Voting is not open.', async (db, electionId) => {
    await run('UPDATE elections SET closes_at = clock_timestamp() WHERE id = $1', [electionId], db);
    await audit(adminName(res), electionId, 'Voting closed early', '', db);
  });
  res.json({});
});

adminRouter.post('/elections/:id/extend', async (req, res) => {
  const { closesAt } = z.object({ closesAt: z.coerce.date() }).parse(req.body);
  await changePhase(req, ['scheduled', 'open'], 'Voting has closed, so it cannot be extended.', async (db, electionId) => {
    const moved = await run('UPDATE elections SET closes_at = $1 WHERE id = $2 AND closes_at < $1', [closesAt, electionId], db);
    if (!moved) throw new AppError(400, 'Choose a time later than the current closing time.');
    await audit(adminName(res), electionId, 'Closing time extended', `to ${closesAt.toISOString().slice(0, 16).replace('T', ' ')} UTC`, db);
  });
  res.json({});
});

/* Positions and candidates */

const positionSchema = z.object({ title: z.string().trim().min(1, 'Name the position.').max(120) });

adminRouter.post('/elections/:id/positions', async (req, res) => {
  const { title } = positionSchema.parse(req.body);
  await editDraft(id(req), (db) => run('INSERT INTO positions (election_id, title) VALUES ($1, $2)', [id(req), title], db));
  res.status(201).json({});
});

adminRouter.put('/elections/:id/positions/:positionId', async (req, res) => {
  const { title } = positionSchema.parse(req.body);
  await editDraft(id(req), (db) =>
    run('UPDATE positions SET title = $1 WHERE id = $2 AND election_id = $3', [title, id(req, 'positionId'), id(req)], db));
  res.json({});
});

adminRouter.delete('/elections/:id/positions/:positionId', async (req, res) => {
  await editDraft(id(req), (db) => run('DELETE FROM positions WHERE id = $1 AND election_id = $2', [id(req, 'positionId'), id(req)], db));
  res.json({});
});

// The browser shrinks photos to a small JPEG before sending them.
// photo: a string replaces it, null removes it, missing leaves it alone.
const candidateSchema = z.object({
  name: z.string().trim().min(1, 'Enter the candidate\u2019s name.').max(120),
  manifesto: z.string().trim().max(600, 'Keep the manifesto under 600 characters.').default(''),
  photo: z.string().max(400_000, 'That photo is too large.').nullable().optional(),
});

function decodePhoto(base64: string) {
  const photo = Buffer.from(base64, 'base64');
  if (photo.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new AppError(400, 'That photo could not be read. Try a JPG or PNG.');
  return photo;
}

adminRouter.post('/elections/:id/positions/:positionId/candidates', async (req, res) => {
  const c = candidateSchema.parse(req.body);
  await editDraft(id(req), async (db) => {
    const added = await run(
      'INSERT INTO candidates (position_id, name, manifesto, photo) SELECT id, $1, $2, $3 FROM positions WHERE id = $4 AND election_id = $5',
      [c.name, c.manifesto, c.photo ? decodePhoto(c.photo) : null, id(req, 'positionId'), id(req)], db);
    if (!added) throw new AppError(404, 'That position no longer exists.');
  });
  res.status(201).json({});
});

const OWN_CANDIDATE = 'id = $1 AND position_id IN (SELECT id FROM positions WHERE election_id = $2)';

adminRouter.put('/elections/:id/candidates/:candidateId', async (req, res) => {
  const c = candidateSchema.parse(req.body);
  const own = [id(req, 'candidateId'), id(req)];
  await editDraft(id(req), async (db) => {
    await run(`UPDATE candidates SET name = $3, manifesto = $4 WHERE ${OWN_CANDIDATE}`, [...own, c.name, c.manifesto], db);
    if (c.photo !== undefined) {
      await run(`UPDATE candidates SET photo = $3 WHERE ${OWN_CANDIDATE}`, [...own, c.photo ? decodePhoto(c.photo) : null], db);
    }
  });
  res.json({});
});

adminRouter.delete('/elections/:id/candidates/:candidateId', async (req, res) => {
  await editDraft(id(req), (db) => run(`DELETE FROM candidates WHERE ${OWN_CANDIDATE}`, [id(req, 'candidateId'), id(req)], db));
  res.json({});
});

/* Members and codes */

adminRouter.post('/elections/:id/voters', async (req, res) => {
  const { members } = z.object({
    members: z.array(z.object({
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().regex(/^\d{0,15}$/, 'Phone numbers can only contain digits.').default(''),
    })).min(1, 'Add at least one name.').max(1000),
  }).parse(req.body);
  let added = 0;
  await changePhase(req, ['draft', 'scheduled', 'open'], 'Voting has closed, so nobody can be added.', async (db, electionId, phase) => {
    // Once the ballot is locked, new members get their codes straight away.
    const codes = members.map(() => (phase === 'draft' ? null : createCode()));
    // Skips anyone already on the list with the same name and phone.
    const inserted = await rows<{ name: string }>(
      `INSERT INTO voters (election_id, name, phone, code_hash, code_encrypted)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) ON CONFLICT DO NOTHING RETURNING name`,
      [electionId, members.map((m) => m.name), members.map((m) => m.phone),
        codes.map((c) => c && hashCode(c)), codes.map((c) => c && encryptCode(c))], db);
    added = inserted.length;
    if (phase !== 'draft') {
      // One entry per person, because late additions are counted in the results.
      await run("INSERT INTO audit_log (admin, election_id, action, detail) SELECT $1, $2, 'Member added', name FROM unnest($3::text[]) AS n (name)",
        [adminName(res), electionId, inserted.map((v) => v.name)], db);
    }
  });
  res.status(201).json({ added, skipped: members.length - added });
});

adminRouter.delete('/elections/:id/voters/:voterId', async (req, res) => {
  await editDraft(id(req), (db) => run('DELETE FROM voters WHERE id = $1 AND election_id = $2', [id(req, 'voterId'), id(req)], db));
  res.json({});
});

async function setCode(db: Db, voterId: number) {
  const code = createCode();
  await run('UPDATE voters SET code_hash = $1, code_encrypted = $2, sent_by = NULL WHERE id = $3',
    [hashCode(code), encryptCode(code), voterId], db);
}

/** Create codes for every member who does not have one yet. */
adminRouter.post('/elections/:id/codes', async (req, res) => {
  const electionId = id(req);
  const created = await editDraft(electionId, async (db) => {
    const waiting = await rows<{ id: number }>('SELECT id FROM voters WHERE election_id = $1 AND code_hash IS NULL', [electionId], db);
    for (const voter of waiting) await setCode(db, voter.id);
    if (waiting.length) await audit(adminName(res), electionId, 'Codes created', `for ${waiting.length} members`, db);
    return waiting.length;
  });
  res.json({ created });
});

/** Replace one member's code. The old one stops working immediately. */
adminRouter.post('/elections/:id/voters/:voterId/reissue', async (req, res) => {
  await changePhase(req, ['draft', 'scheduled', 'open'], 'Voting has closed.', async (db, electionId) => {
    const [voter] = await rows<{ id: number; name: string; has_voted: boolean }>(
      'SELECT id, name, has_voted FROM voters WHERE id = $1 AND election_id = $2', [id(req, 'voterId'), electionId], db);
    if (!voter) throw new AppError(404, 'That member is not on this list.');
    if (voter.has_voted) throw new AppError(409, `${voter.name} has already voted, so a new code cannot be created.`);
    await setCode(db, voter.id);
    await audit(adminName(res), electionId, 'Code reissued', `for ${voter.name}`, db);
  });
  res.json({});
});

/** Note who sent a code, so two admins do not both message the same member. */
adminRouter.post('/elections/:id/voters/:voterId/sent', async (req, res) => {
  const { code } = z.object({ code: z.string().max(40) }).parse(req.body);
  // Matching the code means a link that was just replaced is not marked as sent.
  await run('UPDATE voters SET sent_by = $1 WHERE id = $2 AND election_id = $3 AND code_hash = $4',
    [adminName(res), id(req, 'voterId'), id(req), hashCode(code)]);
  res.json({});
});

/* Results and activity */

adminRouter.get('/elections/:id/results', async (req, res) => { res.json(await getResults(id(req))); });

adminRouter.get('/elections/:id/audit', async (req, res) => {
  res.json(await rows<AuditEntry>(
    'SELECT id, admin, action, detail, created_at AS "createdAt" FROM audit_log WHERE election_id = $1 ORDER BY id DESC', [id(req)]));
});
