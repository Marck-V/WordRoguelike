// Where players and daily results live. Postgres (Neon) when DATABASE_URL is
// set; otherwise an in-memory store for local development and tests.
import { neon } from "@neondatabase/serverless";

export interface Player {
  id: string;
  name: string;
  tokenHash: string;
}

export interface Challenge {
  date: string;
  seed: string;
  rulesVersion: number;
  dictVersion: string;
}

export interface AttemptResult {
  finishedAt: number;
  levelsCleared: number;
  totalScore: number;
  won: boolean;
  bestWord: { word: string; score: number } | null;
  /** False when the run was replayed under different rules than the day started on. */
  ranked: boolean;
  actions: unknown[];
}

export interface Attempt {
  date: string;
  playerId: string;
  startedAt: number;
  result: Omit<AttemptResult, "actions"> | null;
}

export interface BoardRow {
  rank: number;
  playerId: string;
  name: string;
  levelsCleared: number;
  totalScore: number;
  won: boolean;
  bestWord: { word: string; score: number } | null;
  finishedAt: number;
}

export interface LeaderboardStore {
  createPlayer(player: Player): Promise<void>;
  getPlayer(id: string): Promise<Player | null>;
  renamePlayer(id: string, name: string): Promise<void>;
  /** Stores `challenge` unless the day already has one; returns the day's challenge either way. */
  ensureChallenge(challenge: Challenge): Promise<Challenge>;
  getChallenge(date: string): Promise<Challenge | null>;
  /** Records a start unless the player already started that day; returns the attempt either way. */
  startAttempt(date: string, playerId: string, now: number): Promise<Attempt>;
  getAttempt(date: string, playerId: string): Promise<Attempt | null>;
  /** Saves the result if the attempt is still unfinished. False if it was already finished. */
  finishAttempt(date: string, playerId: string, result: AttemptResult): Promise<boolean>;
  /** Ranked, finished attempts, best first. */
  leaderboard(date: string, limit: number): Promise<BoardRow[]>;
  /** The player's row with its rank, if they have a ranked finish that day. */
  playerRow(date: string, playerId: string): Promise<BoardRow | null>;
  rankedCount(date: string): Promise<number>;
}

const better = (a: BoardRow | Omit<BoardRow, "rank">, b: Omit<BoardRow, "rank">) =>
  a.levelsCleared > b.levelsCleared ||
  (a.levelsCleared === b.levelsCleared &&
    (a.totalScore > b.totalScore || (a.totalScore === b.totalScore && a.finishedAt < b.finishedAt)));

export function createMemoryStore(): LeaderboardStore {
  const players = new Map<string, Player>();
  const challenges = new Map<string, Challenge>();
  const attempts = new Map<string, Attempt & { actions?: unknown[] }>();
  const key = (date: string, playerId: string) => `${date}|${playerId}`;

  const rows = (date: string): Omit<BoardRow, "rank">[] =>
    [...attempts.values()]
      .filter((a) => a.date === date && a.result?.ranked)
      .map((a) => ({
        playerId: a.playerId,
        name: players.get(a.playerId)?.name ?? "?",
        levelsCleared: a.result!.levelsCleared,
        totalScore: a.result!.totalScore,
        won: a.result!.won,
        bestWord: a.result!.bestWord,
        finishedAt: a.result!.finishedAt,
      }));
  const ranked = (date: string): BoardRow[] => {
    const list = rows(date);
    return list
      .map((r) => ({ ...r, rank: list.filter((o) => better(o, r)).length + 1 }))
      .sort((a, b) => a.rank - b.rank || a.finishedAt - b.finishedAt);
  };

  return {
    async createPlayer(player) {
      players.set(player.id, { ...player });
    },
    async getPlayer(id) {
      return players.get(id) ?? null;
    },
    async renamePlayer(id, name) {
      const p = players.get(id);
      if (p) p.name = name;
    },
    async ensureChallenge(challenge) {
      if (!challenges.has(challenge.date)) challenges.set(challenge.date, { ...challenge });
      return challenges.get(challenge.date)!;
    },
    async getChallenge(date) {
      return challenges.get(date) ?? null;
    },
    async startAttempt(date, playerId, now) {
      const k = key(date, playerId);
      if (!attempts.has(k)) attempts.set(k, { date, playerId, startedAt: now, result: null });
      const { actions: _actions, ...attempt } = attempts.get(k)!;
      return attempt;
    },
    async getAttempt(date, playerId) {
      const a = attempts.get(key(date, playerId));
      if (!a) return null;
      const { actions: _actions, ...attempt } = a;
      return attempt;
    },
    async finishAttempt(date, playerId, result) {
      const a = attempts.get(key(date, playerId));
      if (!a || a.result) return false;
      const { actions, ...rest } = result;
      a.result = rest;
      a.actions = actions;
      return true;
    },
    async leaderboard(date, limit) {
      return ranked(date).slice(0, limit);
    },
    async playerRow(date, playerId) {
      return ranked(date).find((r) => r.playerId === playerId) ?? null;
    },
    async rankedCount(date) {
      return rows(date).length;
    },
  };
}

type Row = Record<string, unknown>;
const ms = (v: unknown) => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());

function toAttempt(r: Row): Attempt {
  return {
    date: r.date as string,
    playerId: r.player_id as string,
    startedAt: ms(r.started_at),
    result:
      r.finished_at == null
        ? null
        : {
            finishedAt: ms(r.finished_at),
            levelsCleared: r.levels_cleared as number,
            totalScore: r.total_score as number,
            won: r.won as boolean,
            bestWord: (r.best_word as AttemptResult["bestWord"]) ?? null,
            ranked: r.ranked as boolean,
          },
  };
}

function toBoardRow(r: Row): BoardRow {
  return {
    rank: Number(r.rank),
    playerId: r.player_id as string,
    name: r.name as string,
    levelsCleared: r.levels_cleared as number,
    totalScore: r.total_score as number,
    won: r.won as boolean,
    bestWord: (r.best_word as BoardRow["bestWord"]) ?? null,
    finishedAt: ms(r.finished_at),
  };
}

/** Rank = 1 + attempts strictly better, so ties share a rank. */
const RANKED_SELECT = `
  select a.player_id, p.name, a.levels_cleared, a.total_score, a.won, a.best_word, a.finished_at,
    rank() over (order by a.levels_cleared desc, a.total_score desc, a.finished_at asc) as rank
  from daily_attempts a join players p on p.id = a.player_id
  where a.date = $1 and a.ranked`;

export function createPostgresStore(url: string): LeaderboardStore {
  const sql = neon(url);
  const q = (text: string, params: unknown[]) => sql.query(text, params) as Promise<Row[]>;

  return {
    async createPlayer({ id, name, tokenHash }) {
      await q("insert into players (id, name, token_hash) values ($1, $2, $3)", [id, name, tokenHash]);
    },
    async getPlayer(id) {
      const [r] = await q("select id, name, token_hash from players where id = $1", [id]);
      return r ? { id: r.id as string, name: r.name as string, tokenHash: r.token_hash as string } : null;
    },
    async renamePlayer(id, name) {
      await q("update players set name = $2 where id = $1", [id, name]);
    },
    async ensureChallenge(c) {
      await q(
        "insert into daily_challenges (date, seed, rules_version, dict_version) values ($1, $2, $3, $4) on conflict (date) do nothing",
        [c.date, c.seed, c.rulesVersion, c.dictVersion],
      );
      return (await this.getChallenge(c.date))!;
    },
    async getChallenge(date) {
      const [r] = await q("select date, seed, rules_version, dict_version from daily_challenges where date = $1", [date]);
      return r
        ? { date: r.date as string, seed: r.seed as string, rulesVersion: r.rules_version as number, dictVersion: r.dict_version as string }
        : null;
    },
    async startAttempt(date, playerId, now) {
      await q(
        "insert into daily_attempts (date, player_id, started_at) values ($1, $2, $3) on conflict (date, player_id) do nothing",
        [date, playerId, new Date(now)],
      );
      return (await this.getAttempt(date, playerId))!;
    },
    async getAttempt(date, playerId) {
      const [r] = await q(
        `select date, player_id, started_at, finished_at, levels_cleared, total_score, won, best_word, ranked
         from daily_attempts where date = $1 and player_id = $2`,
        [date, playerId],
      );
      return r ? toAttempt(r) : null;
    },
    async finishAttempt(date, playerId, res) {
      const updated = await q(
        `update daily_attempts set finished_at = $3, levels_cleared = $4, total_score = $5, won = $6,
           best_word = $7, ranked = $8, actions = $9
         where date = $1 and player_id = $2 and finished_at is null returning player_id`,
        [
          date,
          playerId,
          new Date(res.finishedAt),
          res.levelsCleared,
          res.totalScore,
          res.won,
          JSON.stringify(res.bestWord),
          res.ranked,
          JSON.stringify(res.actions),
        ],
      );
      return updated.length > 0;
    },
    async leaderboard(date, limit) {
      const rows = await q(`${RANKED_SELECT} order by rank, a.finished_at limit $2`, [date, limit]);
      return rows.map(toBoardRow);
    },
    async playerRow(date, playerId) {
      const [r] = await q(`select * from (${RANKED_SELECT}) ranked where player_id = $2`, [date, playerId]);
      return r ? toBoardRow(r) : null;
    },
    async rankedCount(date) {
      const [r] = await q("select count(*)::int as n from daily_attempts where date = $1 and ranked", [date]);
      return (r?.n as number) ?? 0;
    },
  };
}

const globalStore = globalThis as unknown as { __wrLeaderboard?: LeaderboardStore };

/** The app's store. Kept on globalThis so dev hot reloads don't wipe the in-memory one. */
export function getStore(): LeaderboardStore {
  if (!globalStore.__wrLeaderboard) {
    const url = process.env.DATABASE_URL;
    if (!url && process.env.NODE_ENV === "production") throw new Error("DATABASE_URL is not set");
    globalStore.__wrLeaderboard = url ? createPostgresStore(url) : createMemoryStore();
  }
  return globalStore.__wrLeaderboard;
}
