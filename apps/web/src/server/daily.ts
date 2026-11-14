// The daily challenge's server logic, as plain functions the API routes call.
// Kept free of Next.js so tests can drive it with an in-memory store.
import { createHmac } from "node:crypto";
import { dailyDate, isDailyDate, replayDailyRun, RULES_VERSION } from "@wr/engine";
import { authenticate, newCredentials } from "./auth";
import { checkName } from "./names";
import type { AttemptResult, BoardRow, Challenge, LeaderboardStore, Player } from "./store";
import type { ServerWords } from "./words";

export interface Deps {
  store: LeaderboardStore;
  words: ServerWords;
  /** Signs each day's seed so nobody can work out tomorrow's run ahead of time. */
  secret: string;
  now(): number;
}

export interface ApiResult {
  status: number;
  body: unknown;
}

const ok = (body: unknown, status = 200): ApiResult => ({ status, body });
const fail = (status: number, error: string, extra: object = {}): ApiResult => ({ status, body: { error, ...extra } });

export const LEADERBOARD_SIZE = 100;

export const dailySeed = (secret: string, date: string) =>
  createHmac("sha256", secret).update(`daily:${date}`).digest("base64url").slice(0, 16);

/** The day's challenge, created on first use with the rules the server runs now. */
async function challengeFor(deps: Deps, date: string): Promise<Challenge> {
  return deps.store.ensureChallenge({
    date,
    seed: dailySeed(deps.secret, date),
    rulesVersion: RULES_VERSION,
    dictVersion: deps.words.dictVersion,
  });
}

/** Whether runs played on this server rank on that day's board. */
const sameRules = (deps: Deps, c: Challenge) => c.rulesVersion === RULES_VERSION && c.dictVersion === deps.words.dictVersion;

export async function createPlayer(deps: Deps, body: unknown): Promise<ApiResult> {
  const checked = checkName((body as { name?: unknown } | null)?.name, deps.words.blocklist);
  if (!checked.ok) return fail(400, checked.error);
  const { id, token, tokenHash } = newCredentials();
  await deps.store.createPlayer({ id, name: checked.name, tokenHash });
  return ok({ id, token, name: checked.name }, 201);
}

export async function renamePlayer(deps: Deps, player: Player, body: unknown): Promise<ApiResult> {
  const checked = checkName((body as { name?: unknown } | null)?.name, deps.words.blocklist);
  if (!checked.ok) return fail(400, checked.error);
  await deps.store.renamePlayer(player.id, checked.name);
  return ok({ name: checked.name });
}

/** Starts (or resumes) today's run: the seed, plus the result if the player already finished. */
export async function startDaily(deps: Deps, player: Player): Promise<ApiResult> {
  const date = dailyDate(new Date(deps.now()));
  const challenge = await challengeFor(deps, date);
  const attempt = await deps.store.startAttempt(date, player.id, deps.now());
  return ok({
    date,
    seed: challenge.seed,
    rulesVersion: RULES_VERSION,
    ranked: sameRules(deps, challenge),
    startedAt: attempt.startedAt,
    result: attempt.result,
  });
}

/** Today's status without starting a run, for the home screen. */
export async function dailyStatus(deps: Deps, player: Player | null): Promise<ApiResult> {
  const date = dailyDate(new Date(deps.now()));
  const attempt = player ? await deps.store.getAttempt(date, player.id) : null;
  const row = player && attempt?.result ? await deps.store.playerRow(date, player.id) : null;
  return ok({
    date,
    started: attempt !== null,
    result: attempt?.result ?? null,
    rank: row?.rank ?? null,
    rankedCount: await deps.store.rankedCount(date),
  });
}

/** Replays the submitted actions on the day's seed and records the result the server computes. */
export async function submitDaily(deps: Deps, player: Player, body: unknown): Promise<ApiResult> {
  const { date, actions } = (body ?? {}) as { date?: unknown; actions?: unknown };
  if (!isDailyDate(date)) return fail(400, "bad-date");
  const attempt = await deps.store.getAttempt(date, player.id);
  const challenge = await deps.store.getChallenge(date);
  if (!attempt || !challenge) return fail(404, "not-started");
  if (attempt.result) return fail(409, "already-finished", { result: attempt.result });

  const replay = replayDailyRun(deps.words.ctx, challenge.seed, actions);
  if (!replay.ok) return fail(422, replay.error);

  const result: AttemptResult = {
    finishedAt: deps.now(),
    levelsCleared: replay.summary.levelsCleared,
    totalScore: replay.summary.totalScore,
    won: replay.won,
    bestWord: replay.summary.bestWord,
    ranked: sameRules(deps, challenge),
    actions: actions as unknown[],
  };
  if (!(await deps.store.finishAttempt(date, player.id, result))) {
    const current = await deps.store.getAttempt(date, player.id);
    return fail(409, "already-finished", { result: current?.result ?? null });
  }
  const row = result.ranked ? await deps.store.playerRow(date, player.id) : null;
  const { actions: _actions, ...shown } = result;
  return ok({ result: shown, rank: row?.rank ?? null, rankedCount: await deps.store.rankedCount(date) });
}

export interface PublicRow extends Omit<BoardRow, "playerId"> {
  you: boolean;
}

export async function leaderboard(deps: Deps, player: Player | null, date: unknown): Promise<ApiResult> {
  const day = date === undefined || date === null ? dailyDate(new Date(deps.now())) : date;
  if (!isDailyDate(day)) return fail(400, "bad-date");
  // Never reveal a day that hasn't started yet anywhere on Earth's UTC clock.
  if (day > dailyDate(new Date(deps.now()))) return fail(400, "bad-date");
  const top = await deps.store.leaderboard(day, LEADERBOARD_SIZE);
  const mine = player ? await deps.store.playerRow(day, player.id) : null;
  const strip = ({ playerId, ...row }: BoardRow): PublicRow => ({ ...row, you: playerId === player?.id });
  return ok({
    date: day,
    rows: top.map(strip),
    you: mine && !top.some((r) => r.playerId === mine.playerId) ? strip(mine) : null,
    rankedCount: await deps.store.rankedCount(day),
  });
}

export { authenticate };
