-- PostgreSQL 12 or later. Safe to run more than once.

CREATE TABLE IF NOT EXISTS admins (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,   -- always lower case
  password_hash TEXT NOT NULL
);

-- There is no status column: draft / scheduled / open / closed is worked out
-- from locked_at, opens_at and closes_at, so it can never be out of date.
CREATE TABLE IF NOT EXISTS elections (
  id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title     TEXT        NOT NULL,
  opens_at  TIMESTAMPTZ NOT NULL,
  closes_at TIMESTAMPTZ NOT NULL,
  locked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS positions (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  election_id INTEGER NOT NULL REFERENCES elections(id) ON DELETE CASCADE,
  title       TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS positions_election ON positions (election_id);

CREATE TABLE IF NOT EXISTS candidates (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  manifesto   TEXT    NOT NULL DEFAULT '',
  photo       BYTEA
);
CREATE INDEX IF NOT EXISTS candidates_position ON candidates (position_id);

-- Records THAT someone voted, never when or how.
CREATE TABLE IF NOT EXISTS voters (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  election_id INTEGER NOT NULL REFERENCES elections(id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  phone       TEXT    NOT NULL DEFAULT '',
  code_hash   TEXT    UNIQUE,
  has_voted   BOOLEAN NOT NULL DEFAULT FALSE
);
-- The code itself, encrypted with APP_SECRET so every admin can send it. Erased
-- when the member votes. sent_by is the admin who last sent the current code.
ALTER TABLE voters ADD COLUMN IF NOT EXISTS code_encrypted TEXT;
ALTER TABLE voters ADD COLUMN IF NOT EXISTS sent_by TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS voters_one_entry ON voters (election_id, lower(name), phone);

-- Running totals, not individual votes. Postgres stamps every row with the
-- transaction that wrote it, so a row per vote could be matched to the voter
-- marked in the same transaction. Rows are created when the ballot is locked,
-- and every ballot rewrites all of an election's rows, including those it adds
-- nothing to, so the stamps do not show which options were chosen.
CREATE TABLE IF NOT EXISTS tallies (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  position_id  INTEGER NOT NULL REFERENCES positions(id)  ON DELETE RESTRICT,
  candidate_id INTEGER          REFERENCES candidates(id) ON DELETE RESTRICT,
  choice       TEXT    NOT NULL CHECK (choice IN ('for', 'against', 'abstain')),
  votes        INTEGER NOT NULL DEFAULT 0 CHECK (votes >= 0),
  CHECK ((choice = 'abstain') = (candidate_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS tallies_option ON tallies (position_id, choice, COALESCE(candidate_id, 0));

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  election_id INTEGER,
  admin       TEXT        NOT NULL,
  action      TEXT        NOT NULL,
  detail      TEXT        NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS audit_log_election ON audit_log (election_id);

-- The app connects as the table owner, so this does not affect it. On hosts
-- such as Supabase it stops the public data API from reaching these tables.
ALTER TABLE admins     ENABLE ROW LEVEL SECURITY;
ALTER TABLE elections  ENABLE ROW LEVEL SECURITY;
ALTER TABLE positions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE voters     ENABLE ROW LEVEL SECURITY;
ALTER TABLE tallies    ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log  ENABLE ROW LEVEL SECURITY;
