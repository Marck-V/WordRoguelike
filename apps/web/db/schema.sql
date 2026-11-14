-- Daily leaderboard schema. Safe to run more than once (npm run db:migrate).

create table if not exists players (
  id uuid primary key,
  name text not null,
  -- SHA-256 of the player's secret token; the token itself is never stored.
  token_hash text not null,
  created_at timestamptz not null default now()
);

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
