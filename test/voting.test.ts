// Runs the real API against a throwaway database named <DB_NAME>_test.
import 'dotenv/config';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL = ''; // never run against a hosted database
process.env.DB_NAME = `${process.env.DB_NAME || 'voting'}_test`;
process.env.APP_SECRET ||= 'test-secret-test-secret-test-secret';

type Db = typeof import('../server/db');
let db: Db;
let server: Server;
let base = '';
let cookie = '';

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() as any, headers: res.headers };
}
async function ok(method: string, url: string, body?: unknown) {
  const res = await call(method, url, body);
  assert.ok(res.status < 300, `${method} ${url} gave ${res.status}: ${res.body.error}`);
  return res.body;
}

const hour = 3600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

/** President: Ada v Bola. Secretary: Chidi unopposed. */
async function makeElection(names: string[], opensIn = -hour) {
  const { id } = await ok('POST', '/admin/elections', { title: 'Test', opensAt: at(opensIn), closesAt: at(opensIn + 3 * hour) });
  const e = `/admin/elections/${id}`;
  await ok('POST', `${e}/positions`, { title: 'President' });
  await ok('POST', `${e}/positions`, { title: 'Secretary' });
  let detail = await ok('GET', e);
  const [president, secretary] = detail.positions;
  for (const name of ['Ada', 'Bola']) await ok('POST', `${e}/positions/${president.id}/candidates`, { name });
  await ok('POST', `${e}/positions/${secretary.id}/candidates`, { name: 'Chidi' });
  await ok('POST', `${e}/voters`, { members: names.map((name) => ({ name })) });
  await ok('POST', `${e}/codes`);
  detail = await ok('GET', e);
  const codes: string[] = detail.voterList.map((v: any) => v.code);
  const [ada, bola] = detail.positions[0].candidates;
  const [chidi] = detail.positions[1].candidates;
  const ballot = (pres: any, sec: 'for' | 'against' | 'abstain') => [
    pres ? { positionId: president.id, choice: 'for', candidateId: pres.id } : { positionId: president.id, choice: 'abstain', candidateId: null },
    { positionId: secretary.id, choice: sec, candidateId: sec === 'abstain' ? null : chidi.id },
  ];
  return { id, e, codes, detail, ada, bola, chidi, president, secretary, ballot };
}

before(async () => {
  const { createTables } = await import('../server/scripts/setup');
  await createTables();
  db = await import('../server/db');
  const { hashPassword } = await import('../server/security');
  const [{ name }] = await db.rows<{ name: string }>('SELECT current_database() AS name');
  assert.match(name, /_test$/, 'refusing to clear a database that is not for tests');
  await db.run('TRUNCATE tallies, voters, candidates, positions, elections, audit_log, admins');
  await db.run('INSERT INTO admins (username, password_hash) VALUES ($1, $2)', ['tester', await hashPassword('correct horse')]);
  const { createApp } = await import('../server/app');
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const login = await call('POST', '/admin/login', { username: 'tester', password: 'correct horse' });
  cookie = login.headers.get('set-cookie')!.split(';')[0];
});
after(async () => { server.close(); await db.pool.end(); });

test('admin routes need a valid session', async () => {
  const good = cookie;
  cookie = '';
  assert.equal((await call('GET', '/admin/elections')).status, 401);
  cookie = good.replace(/.$/, (c) => (c === '0' ? '1' : '0'));
  assert.equal((await call('GET', '/admin/elections')).status, 401);
  cookie = good;
  assert.equal((await call('POST', '/admin/login', { username: 'tester', password: 'wrong' })).status, 401);
});

test('20 simultaneous submissions with one code count once', async () => {
  const x = await makeElection(['Voter']);
  await ok('POST', `${x.e}/lock`);
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    call('POST', '/vote/cast', { code: x.codes[0], choices: x.ballot(x.ada, 'for') })));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 19);
  await ok('POST', `${x.e}/close`);
  const r = await ok('GET', `${x.e}/results`);
  assert.deepEqual(r.positions[0].candidates.map((c: any) => c.votes), [1, 0]);
});

test('a whole group voting at once is all counted, with the right outcomes', async () => {
  const x = await makeElection(Array.from({ length: 30 }, (_, i) => `Member ${i}`));
  await ok('POST', `${x.e}/lock`);
  await Promise.all(x.codes.slice(0, 28).map((code, i) => ok('POST', '/vote/cast', {
    code, choices: x.ballot(i < 12 ? x.ada : i < 24 ? x.bola : null, i < 10 ? 'for' : i < 25 ? 'against' : 'abstain'),
  })));
  assert.equal((await call('GET', `${x.e}/results`)).status, 403, 'results stay hidden while open');
  await ok('POST', `${x.e}/close`);
  const r = await ok('GET', `${x.e}/results`);
  assert.equal(r.voted, 28);
  assert.equal(r.voters, 30);
  const [p, s] = r.positions;
  assert.equal(p.outcome, 'tie');
  assert.deepEqual([p.candidates[0].votes, p.candidates[1].votes, p.abstained], [12, 12, 4]);
  assert.equal(s.outcome, 'rejected');
  assert.deepEqual([s.candidates[0].votes, s.against, s.abstained], [10, 15, 3]);
  assert.equal((await ok('POST', '/vote/open', { code: x.codes[29] })).results.voted, 28);
  assert.equal((await call('POST', '/vote/cast', { code: x.codes[29], choices: x.ballot(x.ada, 'for') })).status, 409);
});

test('invalid ballots are refused and do not use up the code', async () => {
  const x = await makeElection(['Voter']);
  const other = await makeElection(['Other']);
  await ok('POST', `${x.e}/lock`);
  const good = x.ballot(x.ada, 'for');
  const bad = [
    [], [good[0]], [...good, good[0]],
    [{ ...good[0], candidateId: other.ada.id }, good[1]],
    [{ ...good[0], choice: 'against' }, good[1]],
    [{ ...good[0], choice: 'abstain' }, good[1]],
    [...good, other.ballot(other.ada, 'for')[0]],
  ];
  for (const choices of bad) assert.equal((await call('POST', '/vote/cast', { code: x.codes[0], choices })).status, 400);
  await ok('POST', '/vote/cast', { code: x.codes[0].toLowerCase().replace('-', ' '), choices: good });
});

test('the ballot locks, and unlocks only before voting opens', async () => {
  const x = await makeElection(['Voter'], hour);
  await ok('POST', `${x.e}/lock`);
  const edits: [string, string, unknown?][] = [
    ['POST', `${x.e}/positions`, { title: 'New' }],
    ['DELETE', `${x.e}/positions/${x.president.id}`],
    ['PUT', `${x.e}/candidates/${x.ada.id}`, { name: 'Changed' }],
    ['DELETE', `${x.e}/candidates/${x.ada.id}`],
    ['DELETE', `${x.e}/voters/${x.detail.voterList[0].id}`],
    ['DELETE', x.e],
  ];
  for (const [m, url, body] of edits) assert.equal((await call(m, url, body)).status, 409, `${m} ${url}`);
  assert.equal((await call('POST', '/vote/cast', { code: x.codes[0], choices: x.ballot(x.ada, 'for') })).status, 409, 'too early');
  await ok('POST', `${x.e}/unlock`);
  await ok('PUT', `${x.e}/candidates/${x.ada.id}`, { name: 'Changed' });

  const open = await makeElection(['Voter']);
  await ok('POST', `${open.e}/lock`);
  assert.equal((await call('POST', `${open.e}/unlock`)).status, 409);
});

test('reissuing replaces the old code, is logged, and is refused after voting', async () => {
  const x = await makeElection(['Voter']);
  await ok('POST', `${x.e}/lock`);
  const reissue = `${x.e}/voters/${x.detail.voterList[0].id}/reissue`;
  await ok('POST', reissue);
  const { code } = (await ok('GET', x.e)).voterList[0];
  assert.notEqual(code, x.codes[0]);
  assert.equal((await call('POST', '/vote/open', { code: x.codes[0] })).status, 404);
  await ok('POST', '/vote/cast', { code, choices: x.ballot(null, 'abstain') });
  assert.equal((await call('POST', reissue)).status, 409);
  await ok('POST', `${x.e}/close`);
  const r = await ok('GET', `${x.e}/results`);
  assert.equal(r.codesReissued, 1);
  assert.equal(r.positions[0].outcome, 'none');
  assert.equal((await ok('GET', `${x.e}/audit`))[1].action, 'Code reissued');
});

test('nothing stored links a vote to a voter, and codes are not stored readable', async () => {
  const x = await makeElection(['First', 'Second']);
  await ok('POST', `${x.e}/lock`);
  const stamps = () => db.rows<{ stamp: string; votes: number }>(
    'SELECT xmin::text AS stamp, votes FROM tallies WHERE position_id IN ($1, $2)', [x.president.id, x.secretary.id]);
  for (const [code, pick] of [[x.codes[0], x.ada], [x.codes[1], x.bola]] as const) {
    await ok('POST', '/vote/cast', { code, choices: x.ballot(pick, 'for') });
    const seen = await stamps();
    assert.equal(seen.length, 6); // Ada, Bola, abstain; Yes, No, abstain
    assert.equal(new Set(seen.map((s) => s.stamp)).size, 1, 'the last ballot must not stand out');
  }
  const columns = (table: string) => db.rows<{ name: string }>(
    'SELECT column_name AS name FROM information_schema.columns WHERE table_name = $1', [table]);
  assert.ok(!(await columns('voters')).some((c) => c.name.endsWith('_at')), 'no voting time is recorded');
  const [{ hash }] = await db.rows<{ hash: string }>('SELECT code_hash AS hash FROM voters WHERE code_hash IS NOT NULL LIMIT 1');
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('members already on the list are skipped, whatever the capitals', async () => {
  const x = await makeElection(['Amina']);
  const again = await ok('POST', `${x.e}/voters`, { members: [{ name: 'AMINA' }, { name: 'New' }, { name: 'new' }] });
  assert.deepEqual(again, { added: 1, skipped: 2 });
});

test('a ballot that arrives while voting is being closed is either counted or refused', async () => {
  const x = await makeElection(Array.from({ length: 15 }, (_, i) => `Member ${i}`));
  await ok('POST', `${x.e}/lock`);
  const casts = x.codes.map((code) => call('POST', '/vote/cast', { code, choices: x.ballot(x.ada, 'for') }));
  await ok('POST', `${x.e}/close`);
  const first = await ok('GET', `${x.e}/results`);
  const accepted = (await Promise.all(casts)).filter((r) => r.status === 200).length;
  assert.equal(first.positions[0].candidates[0].votes, accepted);
  assert.deepEqual(await ok('GET', `${x.e}/results`), first);
});

test('every admin can create, see, send and replace codes', async () => {
  const first = cookie;
  const { hashPassword } = await import('../server/security');
  await db.run('INSERT INTO admins (username, password_hash) VALUES ($1, $2)', ['second', await hashPassword('battery staple')]);
  const login = await call('POST', '/admin/login', { username: 'Second', password: 'battery staple' });
  const second = login.headers.get('set-cookie')!.split(';')[0];
  const member = async () => (await ok('GET', x.e)).voterList[0];

  const x = await makeElection(['Voter']);
  const sent = `${x.e}/voters/${x.detail.voterList[0].id}/sent`;
  cookie = second;
  assert.equal((await member()).code, x.codes[0], 'the other admin sees the same code');
  await ok('POST', sent, { code: x.codes[0] });
  cookie = first;
  assert.equal((await member()).sentBy, 'second');

  await ok('POST', `${x.e}/lock`);
  cookie = second;
  await ok('POST', `${x.e}/voters/${x.detail.voterList[0].id}/reissue`);
  await ok('POST', sent, { code: x.codes[0] });
  cookie = first;
  const { code, sentBy } = await member();
  assert.equal(sentBy, null, 'sending a replaced code does not count');

  const stored = () => db.rows<{ c: string | null }>('SELECT code_encrypted AS c FROM voters WHERE election_id = $1', [x.id]);
  assert.ok(!Buffer.from((await stored())[0].c!, 'base64').toString('latin1').includes(code), 'stored encrypted');
  await ok('POST', '/vote/cast', { code, choices: x.ballot(x.ada, 'for') });
  assert.equal((await stored())[0].c, null, 'erased after voting');
  assert.equal((await member()).code, null);
  assert.equal((await ok('POST', '/vote/open', { code })).hasVoted, true, 'the link still opens the results later');
});

test('members can join while voting is open, without disturbing votes or codes', async () => {
  const x = await makeElection(['Ada Voter', 'Ben Voter', 'Cy Voter']);
  await ok('POST', `${x.e}/lock`);
  await ok('POST', '/vote/cast', { code: x.codes[0], choices: x.ballot(x.ada, 'for') });
  const before = (await ok('GET', x.e)).voterList;
  const totals = () => db.rows('SELECT id, votes FROM tallies WHERE position_id IN ($1, $2) ORDER BY id', [x.president.id, x.secretary.id]);
  const tallies = await totals();

  // Added at the same moment as another member votes.
  const [added] = await Promise.all([
    ok('POST', `${x.e}/voters`, { members: [{ name: 'Late One' }, { name: 'Late Two' }, { name: 'ben voter' }] }),
    ok('POST', '/vote/cast', { code: x.codes[1], choices: x.ballot(x.ada, 'for') }),
  ]);
  assert.deepEqual(added, { added: 2, skipped: 1 });
  const after = (await ok('GET', x.e)).voterList;
  assert.deepEqual(after.find((v: any) => v.name === 'Cy Voter'), before.find((v: any) => v.name === 'Cy Voter'));
  assert.equal((await totals()).length, tallies.length);

  const late = after.find((v: any) => v.name === 'Late One');
  await ok('POST', '/vote/cast', { code: late.code, choices: x.ballot(x.bola, 'against') });
  assert.equal((await call('POST', '/vote/cast', { code: late.code, choices: x.ballot(x.bola, 'against') })).status, 409);
  assert.equal((await call('DELETE', `${x.e}/voters/${late.id}`)).status, 409, 'nobody can be removed mid-vote');

  await ok('POST', `${x.e}/close`);
  assert.equal((await call('POST', `${x.e}/voters`, { members: [{ name: 'Too Late' }] })).status, 409);
  const r = await ok('GET', `${x.e}/results`);
  assert.deepEqual([r.voters, r.voted, r.membersAdded, r.codesReissued], [5, 3, 2, 0]);
  assert.deepEqual(r.positions[0].candidates.map((c: any) => c.votes), [2, 1]);
  const log = (await ok('GET', `${x.e}/audit`)).filter((a: any) => a.action === 'Member added').map((a: any) => a.detail);
  assert.deepEqual(log.sort(), ['Late One', 'Late Two']);
});
