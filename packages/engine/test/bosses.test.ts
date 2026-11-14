import { describe, expect, it } from "vitest";
import {
  BOSS_PARAMS,
  BOSSES,
  bossForRound,
  createDeckRun,
  createHandLevel,
  createRng,
  deckLevelKind,
  deckRunReducer,
  deckTarget,
  getBoss,
  handLevelReducer,
  handWordPaths,
  type DeckRunAction,
  type DeckRunState,
  type Tile,
} from "../src";
import { loadData } from "./load-data";

const ctx = loadData();

describe("boss selection", () => {
  it("never repeats the previous round's rule and is seeded", () => {
    for (const seed of ["a", "b", "c", "d"]) {
      const picks = Array.from({ length: 8 }, (_, r) => bossForRound(seed, r));
      for (let r = 1; r < picks.length; r++) expect(picks[r]).not.toBe(picks[r - 1]);
      expect(picks).toEqual(Array.from({ length: 8 }, (_, r) => bossForRound(seed, r)));
    }
  });

  it("every boss has a definition", () => {
    for (const b of BOSSES) {
      expect(getBoss(b.id).name).toBeTruthy();
      expect(b.targetFactor).toBeGreaterThan(0);
    }
  });
});

describe("the Hourglass", () => {
  const tiles: Tile[] = ["ab", "cd", "ef", "gh", "ij", "kl", "mn", "op"].map((text, id) => ({ id, text }));
  const make = (boss: "time-limit" | null) =>
    createHandLevel({ deck: tiles, targetScore: 100, relics: [], boss, rng: createRng("hourglass") });

  it("sets a time limit and loses the level on timeout", () => {
    const s = make("time-limit");
    expect(s.timeLimitSeconds).toBe(BOSS_PARAMS.timeLimitSeconds);
    expect(handLevelReducer(s, { type: "timeout" }, ctx.dict).status).toBe("lost");
  });

  it("untimed levels ignore timeouts", () => {
    const plain = make(null);
    expect(handLevelReducer(plain, { type: "timeout" }, ctx.dict)).toBe(plain);
  });
});

describe("boss levels in a run", () => {
  const act = (run: DeckRunState, ...actions: DeckRunAction[]) => actions.reduce((r, a) => deckRunReducer(r, a, ctx), run);

  /** Clears the current level by lowering its target to 1 and playing any word. */
  function clearLevel(run: DeckRunState): DeckRunState {
    const level = { ...run.level, targetScore: 1 };
    const path = handWordPaths(level.tiles, level.hand, ctx.dict, 4, 1).find((p) => p.tileIds.length > 1)!;
    return act(
      { ...run, level },
      ...path.tileIds.map((tileId): DeckRunAction => ({ type: "level", action: { type: "select", tileId } })),
      { type: "level", action: { type: "play" } },
    );
  }

  it("the third level of each round has the round's boss and a scaled target", () => {
    let run = createDeckRun(ctx, "boss-run", "classic");
    expect(run.level.boss).toBeNull();
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    expect(deckLevelKind(run)).toBe("boss");
    const boss = bossForRound("boss-run", 0);
    expect(run.level.boss).toBe(boss);
    expect(run.level.targetScore).toBe(deckTarget(run.config, 0, "boss", boss));
  });
});
