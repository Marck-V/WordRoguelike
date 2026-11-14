import { describe, expect, it } from "vitest";
import {
  bossForRound,
  compareDailyResults,
  createDailyRun,
  DAILY_CONFIG,
  dailyDate,
  dailyStarterDeck,
  deckRunReducer,
  isDailyDate,
  isDeckRunAction,
  MAX_DAILY_ACTIONS,
  replayDailyRun,
  STARTER_DECKS,
  type DeckRunAction,
  type DeckRunState,
} from "../src";
import { nextMove } from "../scripts/sim-bot";
import { loadData } from "./load-data";

const ctx = loadData();

/** Plays a whole daily run with the simulation bot, recording every action. */
function playDaily(seed: string): { run: DeckRunState; actions: DeckRunAction[] } {
  let run = createDailyRun(ctx, seed);
  const actions: DeckRunAction[] = [];
  const step = (a: DeckRunAction) => {
    actions.push(a);
    run = deckRunReducer(run, a, ctx);
  };
  for (let guard = 0; guard < 500 && run.phase !== "won" && run.phase !== "lost"; guard++) {
    if (run.phase === "cleared") step({ type: "continue" });
    else if (run.phase === "shop") step({ type: "leave-shop" });
    else {
      const moves = nextMove(run.level, ctx.dict);
      if (!moves) break;
      for (const action of moves) step({ type: "level", action });
    }
  }
  return { run, actions };
}

describe("daily setup", () => {
  it("picks the starter deck from the seed", () => {
    expect(dailyStarterDeck("abc")).toBe(dailyStarterDeck("abc"));
    const decks = new Set(Array.from({ length: 50 }, (_, i) => dailyStarterDeck(`seed-${i}`)));
    expect(decks.size).toBe(STARTER_DECKS.length);
    expect(createDailyRun(ctx, "abc").starterDeck).toBe(dailyStarterDeck("abc"));
  });

  it("never meets the time-limit boss", () => {
    for (let i = 0; i < 200; i++) {
      for (let round = 0; round < DAILY_CONFIG.rounds; round++) {
        expect(bossForRound(`s${i}`, round, DAILY_CONFIG.excludedBosses)).not.toBe("time-limit");
      }
    }
  });

  it("keeps ordinary runs' bosses unchanged", () => {
    expect(bossForRound("x", 3, [])).toBe(bossForRound("x", 3));
  });

  it("dates days in UTC", () => {
    expect(dailyDate(new Date("2026-11-13T23:59:59-05:00"))).toBe("2026-11-14");
    expect(isDailyDate("2026-11-13")).toBe(true);
    expect(isDailyDate("2026-02-30")).toBe(false);
    expect(isDailyDate("13/11/2026")).toBe(false);
  });
});

describe("replaying a daily run", () => {
  it("replays a recorded run to the same result", () => {
    const { run, actions } = playDaily("replay-1");
    expect(["won", "lost"]).toContain(run.phase);
    const replay = replayDailyRun(ctx, "replay-1", JSON.parse(JSON.stringify(actions)));
    expect(replay.ok).toBe(true);
    if (replay.ok) expect(replay.run).toEqual(run);
  });

  it("gives a different result for a different seed", () => {
    const { actions } = playDaily("replay-1");
    const other = replayDailyRun(ctx, "replay-2", actions);
    // The same clicks on another day's tiles won't play out the same way.
    if (other.ok) expect(other.run).not.toEqual(playDaily("replay-1").run);
  });

  it("rejects a run that hasn't ended", () => {
    const { actions } = playDaily("replay-1");
    expect(replayDailyRun(ctx, "replay-1", actions.slice(0, 3))).toEqual({ ok: false, error: "not-finished" });
  });

  it("rejects malformed actions and oversized logs", () => {
    expect(replayDailyRun(ctx, "s", [{ type: "level" }])).toEqual({ ok: false, error: "bad-action" });
    expect(replayDailyRun(ctx, "s", [{ type: "buy", index: -1 }])).toEqual({ ok: false, error: "bad-action" });
    expect(replayDailyRun(ctx, "s", "nope")).toEqual({ ok: false, error: "bad-action" });
    const many = Array.from({ length: MAX_DAILY_ACTIONS + 1 }, () => ({ type: "continue" }));
    expect(replayDailyRun(ctx, "s", many)).toEqual({ ok: false, error: "too-many-actions" });
  });

  it("validates action shapes", () => {
    expect(isDeckRunAction({ type: "level", action: { type: "select", tileId: 3 } })).toBe(true);
    expect(isDeckRunAction({ type: "level", action: { type: "select", tileId: "3" } })).toBe(false);
    expect(isDeckRunAction({ type: "level", action: { type: "explode" } })).toBe(false);
    expect(isDeckRunAction({ type: "leave-shop" })).toBe(true);
    expect(isDeckRunAction(null)).toBe(false);
  });
});

describe("leaderboard order", () => {
  it("ranks by levels cleared, then points, then finish time", () => {
    const rows = [
      { id: "a", levelsCleared: 5, totalScore: 900, finishedAt: 3 },
      { id: "b", levelsCleared: 7, totalScore: 400, finishedAt: 5 },
      { id: "c", levelsCleared: 5, totalScore: 900, finishedAt: 1 },
      { id: "d", levelsCleared: 5, totalScore: 1200, finishedAt: 9 },
    ];
    expect(rows.sort(compareDailyResults).map((r) => r.id)).toEqual(["b", "d", "c", "a"]);
  });
});
