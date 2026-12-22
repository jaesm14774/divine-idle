-- Accounts are anonymous device accounts; only a hash of the access token is stored.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  rejects INTEGER NOT NULL DEFAULT 0,
  ranked_banned INTEGER NOT NULL DEFAULT 0
);

-- Cloud saves: whole SAVE_VERSION 11 JSON, optimistic concurrency by revision, last 5 kept.
CREATE TABLE saves (
  account_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, revision)
);

-- Ranked battles: issued with a server seed, then submitted and verified by the headless Godot verifier.
CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  rng INTEGER NOT NULL,
  day INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- open | pending | verifying | verified | rejected
  claimed_at INTEGER,
  record TEXT,
  score INTEGER,
  reason TEXT
);
CREATE INDEX matches_status ON matches (status, created_at);
CREATE INDEX matches_account ON matches (account_id, created_at);

CREATE TABLE ratings (
  account_id TEXT PRIMARY KEY,
  arena INTEGER NOT NULL DEFAULT 1000
);

CREATE TABLE leaderboard (
  mode TEXT NOT NULL,
  account_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (mode, account_id)
);
CREATE INDEX leaderboard_rank ON leaderboard (mode, score DESC);
