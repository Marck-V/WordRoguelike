// The daily run: one deck-mode run per UTC day, the same for everyone. The
// server hands out the day's seed and replays each player's actions with this
// engine to get the official result, so nothing the client reports is trusted.
import type { BossId } from "../bosses";
import { createRng } from "../rng";
import type { RunSummary } from "../run";
import { STARTER_DECKS, type StarterDeckId } from "./deck";
import {
  createDeckRun,
  DEFAULT_DECK_RUN,
  deckRunReducer,
  summarizeDeckRun,
  type DeckRunAction,
  type DeckRunConfig,
  type DeckRunContext,
  type DeckRunState,
} from "./run";

/**
 * Bump whenever a change alters how a run plays out: scoring, targets, shop
 * pools, relics, tiles. A day's results only rank against the version the day
 * started on, so ship rule changes just after 00:00 UTC.
 */
export const RULES_VERSION = 2;

/** The time-limit boss is left out: the server can't check a player's clock. */
export const DAILY_EXCLUDED_BOSSES: readonly BossId[] = ["time-limit"];

export const DAILY_CONFIG: DeckRunConfig = { ...DEFAULT_DECK_RUN, excludedBosses: [...DAILY_EXCLUDED_BOSSES] };

/** Most actions a submitted daily run may contain. */
export const MAX_DAILY_ACTIONS = 5000;

/** The UTC calendar date, "YYYY-MM-DD", that a daily run belongs to. */
export const dailyDate = (now: Date = new Date()) => now.toISOString().slice(0, 10);

export const isDailyDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && dailyDate(new Date(`${s}T00:00:00Z`)) === s;

/** The day's starter deck, picked by its seed so everyone plays the same one. */
export const dailyStarterDeck = (seed: string): StarterDeckId => createRng(seed, "daily-deck").pick(STARTER_DECKS).id;

export function createDailyRun(ctx: DeckRunContext, seed: string): DeckRunState {
  return createDeckRun(ctx, seed, dailyStarterDeck(seed), DAILY_CONFIG);
}

const isIndex = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < 1000;

/** True for a well-formed deck run action; anything else from the network is rejected before replay. */
export function isDeckRunAction(a: unknown): a is DeckRunAction {
  if (typeof a !== "object" || a === null) return false;
  const action = a as Record<string, unknown>;
  switch (action.type) {
    case "continue":
    case "skip-pack":
    case "reroll-shop":
    case "leave-shop":
      return true;
    case "use-consumable":
    case "buy":
    case "pick-pack-tile":
    case "sell-relic":
      return isIndex(action.index);
    case "remove-tile":
      return isIndex(action.tileId);
    case "level": {
      const inner = action.action as Record<string, unknown> | null;
      if (typeof inner !== "object" || inner === null) return false;
      switch (inner.type) {
        case "select":
        case "deselect":
        case "peek":
          return isIndex(inner.tileId);
        case "deselect-last":
        case "clear":
        case "play":
        case "discard":
        case "timeout":
          return true;
        default:
          return false;
      }
    }
    default:
      return false;
  }
}

export type ReplayResult =
  | { ok: true; run: DeckRunState; summary: RunSummary; won: boolean }
  | { ok: false; error: "too-many-actions" | "bad-action" | "not-finished" };

/** Plays `actions` from the start of the day's run. Only a finished run (won or lost) counts. */
export function replayDailyRun(ctx: DeckRunContext, seed: string, actions: unknown): ReplayResult {
  if (!Array.isArray(actions)) return { ok: false, error: "bad-action" };
  if (actions.length > MAX_DAILY_ACTIONS) return { ok: false, error: "too-many-actions" };
  let run = createDailyRun(ctx, seed);
  for (const action of actions) {
    if (!isDeckRunAction(action)) return { ok: false, error: "bad-action" };
    run = deckRunReducer(run, action, ctx);
  }
  if (run.phase !== "won" && run.phase !== "lost") return { ok: false, error: "not-finished" };
  return { ok: true, run, summary: summarizeDeckRun(run), won: run.phase === "won" };
}

export interface DailyResult {
  levelsCleared: number;
  totalScore: number;
  /** ms since epoch. */
  finishedAt: number;
}

/** Leaderboard order: most levels cleared, then most points, then whoever finished first. */
export const compareDailyResults = (a: DailyResult, b: DailyResult) =>
  b.levelsCleared - a.levelsCleared || b.totalScore - a.totalScore || a.finishedAt - b.finishedAt;
