-- Daily leaderboard schema. Safe to run more than once (npm run db:migrate).

create table if not exists players (
  id uuid primary key,
  name text not null,
  -- SHA-256 of the player's secret token; the token itself is never stored.
  token_hash text not null,
  created_at timestamptz not null default now()
);

-- A private match snapshot. Concurrent writes are checked against revision.
create table if not exists duels (
  code text primary key,
  host uuid not null references players(id),
  guest uuid references players(id),
  previous text unique references duels(code),
  state jsonb not null,
  summary jsonb not null,
  revision integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists duel_host on duels(host,created_at desc);
create index if not exists duel_guest on duels(guest,created_at desc);

-- One row per UTC day, fixed when the first player starts it.
create table if not exists daily_challenges (
  date text primary key, -- YYYY-MM-DD
  seed text not null,
  rules_version integer not null,
  dict_version text not null
);

create table if not exists daily_attempts (
  date text not null references daily_challenges (date),
  player_id uuid not null references players (id),
  started_at timestamptz not null,
  finished_at timestamptz,
  levels_cleared integer,
  total_score integer,
  won boolean,
  best_word jsonb,
  -- False when the run was replayed under different rules than the day started on.
  ranked boolean not null default false,
  actions jsonb,
  primary key (date, player_id)
);

create index if not exists daily_attempts_board
  on daily_attempts (date, levels_cleared desc, total_score desc, finished_at asc)
  where ranked;
