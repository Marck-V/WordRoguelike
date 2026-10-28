import { describe, expect, it } from "vitest";
import {
  BOSS_PARAMS,
  BOSSES,
  bossForRound,
  createRun,
  DEFAULT_RUN_CONFIG,
  getBoss,
  levelKind,
  levelReducer,
  runReducer,
  setupBoss,
  targetShare,
  type RunAction,
  type RunState,
} from "../src";
import { board, dict, lastTotal, level, submit } from "./fixtures";
import { loadData } from "./load-data";

describe("boss rules", () => {
  it("no-singles rejects 1-tile words without spending a submission", () => {
    const s = submit(level([], board(), "no-singles"), [4]);
    expect(s.lastRejection).toBe("boss-rule");
    expect(s.submissionsLeft).toBe(8);
    const ok = submit(levelReducer(s, { type: "clear" }, dict), [4, 5]);
    expect(ok.found.at(-1)!.word).toBe("abba");
  });

  it("face-down hides tiles until they are used in a word", () => {
    const s = level([], board(), "face-down");
    expect(s.hidden).toHaveLength(BOSS_PARAMS.faceDownTiles);
    const after = submit(s, [4, 5]);
    expect(after.hidden).toEqual(s.hidden.filter((id) => id !== 4 && id !== 5));
  });

  it("time-limit sets a limit and loses the level on timeout", () => {
    const s = level([], board(), "time-limit");
    expect(s.timeLimitSeconds).toBe(BOSS_PARAMS.timeLimitSeconds);
    expect(levelReducer(s, { type: "timeout" }, dict).status).toBe("lost");
    // Untimed levels ignore timeouts.
    const plain = level();
    expect(levelReducer(plain, { type: "timeout" }, dict)).toBe(plain);
  });

  it("mult-cap caps the multiplier after relics apply", () => {
    // Hidden word with Long Game (+2) and Treasure Hunter (+1): mult 4, capped to 2.
    const s = submit(level(["long-game", "treasure-hunter"], board(), "mult-cap"), [4, 5, 6, 7]);
    const score = s.found.at(-1)!.score;
    expect(score.multiplier).toBe(BOSS_PARAMS.multCap);
    expect(score.total).toBe((8 + 8) * BOSS_PARAMS.multCap);
    expect(score.steps.at(-1)).toEqual({ source: "boss", kind: "multCap", value: BOSS_PARAMS.multCap });
  });

  it("single-use uses up every tile in a word", () => {
    const s = submit(level([], board(), "single-use"), [4, 5]);
    expect(s.broken).toEqual([4, 5]);
    expect(levelReducer(s, { type: "select", tileId: 4 }, dict).selected).toEqual([]);
  });

  it("cursed tiles subtract points and never replace bought upgrades", () => {
    const b = board({ 0: "gold", 1: "glass" });
    const { board: cursed } = setupBoss(b, "cursed");
    const cursedIds = cursed.tiles.filter((t) => t.mod === "cursed").map((t) => t.id);
    expect(cursedIds).toHaveLength(BOSS_PARAMS.cursedTiles);
    expect(cursed.tiles[0]!.mod).toBe("gold");
    expect(cursed.tiles[1]!.mod).toBe("glass");

    const one = submit(level([], board({ 4: "cursed" })), [4]); // "ab"
    expect(lastTotal(one)).toBe(1 - BOSS_PARAMS.cursedPenalty);
  });
});

describe("boss selection", () => {
  it("never repeats the previous round's rule and is seeded", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const picks = Array.from({ length: 8 }, (_, r) => bossForRound(seed, r));
      for (let r = 1; r < picks.length; r++) expect(picks[r]).not.toBe(picks[r - 1]);
      expect(picks).toEqual(Array.from({ length: 8 }, (_, r) => bossForRound(seed, r)));
    }
  });

  it("every boss has a definition", () => {
    for (const b of BOSSES) expect(getBoss(b.id).name).toBeTruthy();
  });
});

describe("boss levels in a run", () => {
  const ctx = loadData();
  const easy = { ...DEFAULT_RUN_CONFIG, baseTargetShare: 0.1, roundTargetGrowth: 0 };
  const act = (run: RunState, ...actions: RunAction[]) => actions.reduce((r, a) => runReducer(r, a, ctx), run);

  function clearLevel(run: RunState): RunState {
    for (const target of run.level.board.targets) {
      if (run.phase !== "level") break;
      run = act(
        run,
        ...target.tileIds.map((tileId): RunAction => ({ type: "level", action: { type: "select", tileId } })),
        { type: "level", action: { type: "submit" } },
      );
    }
    return run;
  }

  it("the third level of each round has the round's boss and a scaled target", () => {
    let run = createRun(ctx, "boss-run", easy);
    expect(run.level.boss).toBeNull();
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    expect(levelKind(run)).toBe("boss");
    const boss = bossForRound("boss-run", 0);
    expect(run.level.boss).toBe(boss);
    expect(run.level.config.targetShare).toBeCloseTo(targetShare(easy, 0, "boss") * getBoss(boss).targetFactor);
  });

  it("a board reroll on a boss level keeps the boss setup", () => {
    // Find a seed whose first boss changes the board.
    const seed = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].find((s) =>
      ["face-down", "cursed"].includes(bossForRound(s, 0)),
    )!;
    let run = createRun(ctx, seed, easy);
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    run = act({ ...run, consumables: ["reroll-board"] }, { type: "use-consumable", index: 0 });
    if (run.level.boss === "face-down") expect(run.level.hidden).toHaveLength(BOSS_PARAMS.faceDownTiles);
    else expect(run.level.board.tiles.filter((t) => t.mod === "cursed")).toHaveLength(BOSS_PARAMS.cursedTiles);
  });
});
