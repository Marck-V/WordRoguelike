import { describe, expect, it } from "vitest";
import {
  createRun,
  DEFAULT_RUN_CONFIG,
  levelKind,
  runReducer,
  sellPrice,
  summarizeRun,
  type RunAction,
  type RunState,
} from "../src";
import { loadData } from "./load-data";

const ctx = loadData();
const easy = { ...DEFAULT_RUN_CONFIG, rounds: 2, baseTargetShare: 0.1, roundTargetGrowth: 0 };

const act = (run: RunState, ...actions: RunAction[]) => actions.reduce((r, a) => runReducer(r, a, ctx), run);

/** Submits hidden targets until the level ends. */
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

/** Clears the current level and walks through the shop without buying. */
const nextLevel = (run: RunState) => act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });

/** A run sitting in the shop with plenty of coins. */
const inShop = (seed: string) => ({ ...act(clearLevel(createRun(ctx, seed, easy)), { type: "continue" }), currency: 100 });

describe("runReducer", () => {
  it("advances small, big, boss, then the next round, paying currency for each clear", () => {
    let run = createRun(ctx, "run-progress", easy);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(`${run.round}:${levelKind(run)}`);
      run = clearLevel(run);
      expect(run.phase).toBe("cleared");
      run = act(run, { type: "continue" });
      expect(run.phase).toBe("shop");
      run = act(run, { type: "leave-shop" });
    }
    expect(seen).toEqual(["0:small", "0:big", "0:boss", "1:small"]);
    expect(run.history).toHaveLength(4);
    expect(run.currency).toBe(run.history.reduce((s, r) => s + r.reward!.total, 0));
    expect(run.history[0]!.reward!.clear).toBe(DEFAULT_RUN_CONFIG.clearReward.small);
  });

  it("raises the target share by round and level kind", () => {
    const run = createRun(ctx, "run-targets");
    const base = run.level.targetScore;
    expect(base).toBeGreaterThan(0);
    const later = { ...DEFAULT_RUN_CONFIG, baseTargetShare: DEFAULT_RUN_CONFIG.baseTargetShare + 0.3 };
    expect(createRun(ctx, "run-targets", later).level.targetScore).toBeGreaterThan(base);
  });

  it("builds the same boards and shops from the same seed", () => {
    expect(nextLevel(createRun(ctx, "run-det", easy)).level.board).toEqual(
      nextLevel(createRun(ctx, "run-det", easy)).level.board,
    );
    expect(inShop("run-det").shop).toEqual(inShop("run-det").shop);
  });

  it("ends the run when a target is missed", () => {
    let run = createRun(ctx, "run-lose");
    run = { ...run, level: { ...run.level, targetScore: 10_000 } };
    for (const word of run.level.board.words.filter((w) => !w.isTarget).slice(0, 8)) {
      run = act(
        run,
        ...word.paths[0]!.map((tileId): RunAction => ({ type: "level", action: { type: "select", tileId } })),
        { type: "level", action: { type: "submit" } },
      );
    }
    expect(run.phase).toBe("lost");
    expect(run.history.at(-1)!.reward).toBeNull();
    expect(act(run, { type: "continue" })).toBe(run);
  });

  it("wins after the final boss and summarizes the run", () => {
    let run = createRun(ctx, "run-win", easy);
    for (let i = 0; i < easy.rounds * 3 - 1; i++) run = nextLevel(run);
    run = act(clearLevel(run), { type: "continue" });
    expect(run.phase).toBe("won");
    const summary = summarizeRun(run);
    expect(summary.levelsCleared).toBe(6);
    expect(summary.roundReached).toBe(2);
    expect(summary.currencyEarned).toBe(run.currency);
  });
});

describe("shop", () => {
  it("offers relics the player doesn't own plus two items", () => {
    const run = inShop("shop-offers");
    const offers = run.shop!.offers;
    expect(offers.filter((o) => o?.kind === "relic")).toHaveLength(3);
    expect(offers.filter((o) => o?.kind !== "relic")).toHaveLength(2);
  });

  it("buys a relic, spends coins, empties the slot, and excludes it from later shops", () => {
    let run = inShop("shop-buy");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "relic");
    const offer = run.shop!.offers[index]!;
    run = act(run, { type: "buy", index });
    expect(run.relics).toEqual([offer.id]);
    expect(run.currency).toBe(100 - offer.price);
    expect(run.shop!.offers[index]).toBeNull();
    expect(act(run, { type: "buy", index })).toBe(run);

    run = act(run, { type: "leave-shop" });
    expect(run.level.relics).toEqual([offer.id]);
    run = act(clearLevel({ ...run, level: { ...run.level, targetScore: 1 } }), { type: "continue" });
    expect(run.shop!.offers.some((o) => o?.id === offer.id)).toBe(false);
  });

  it("refuses purchases the player can't afford", () => {
    const run = { ...inShop("shop-poor"), currency: 0 };
    expect(act(run, { type: "buy", index: 0 })).toBe(run);
    expect(act(run, { type: "reroll-shop" })).toBe(run);
  });

  it("rerolls cost more each time and change the offers", () => {
    let run = inShop("shop-reroll");
    const first = run.shop!.offers;
    run = act(run, { type: "reroll-shop" });
    expect(run.currency).toBe(100 - 2);
    expect(run.shop!.rerollCost).toBe(3);
    expect(run.shop!.offers).not.toEqual(first);
    run = act(run, { type: "reroll-shop" });
    expect(run.currency).toBe(100 - 2 - 3);
  });

  it("sells relics for half price", () => {
    let run = { ...inShop("shop-sell"), relics: ["deep-pockets"] };
    run = act(run, { type: "sell-relic", index: 0 });
    expect(run.relics).toEqual([]);
    expect(run.currency).toBe(100 + sellPrice("deep-pockets"));
  });

  it("tile upgrades show up on the next board", () => {
    let run = { ...inShop("shop-tiles"), tileUpgrades: { gold: 2, glass: 1, wildcard: 0 } };
    run = act(run, { type: "leave-shop" });
    const mods = run.level.board.tiles.map((t) => t.mod).filter(Boolean);
    expect(mods.sort()).toEqual(["glass", "gold", "gold"]);
  });
});

describe("consumables", () => {
  const withItems = (seed: string, ...items: RunState["consumables"]) => ({
    ...createRun(ctx, seed),
    consumables: items,
  });

  it("extra submission adds one and is used up", () => {
    const run = act(withItems("c-extra", "extra-submission"), { type: "use-consumable", index: 0 });
    expect(run.level.submissionsLeft).toBe(9);
    expect(run.consumables).toEqual([]);
  });

  it("reveal highlights the first tile of an unfound hidden word", () => {
    const run = act(withItems("c-reveal", "reveal", "reveal"), { type: "use-consumable", index: 0 }, {
      type: "use-consumable",
      index: 0,
    });
    const firstTiles = run.level.board.targets.map((t) => t.tileIds[0]);
    expect(run.level.revealed).toHaveLength(2);
    for (const id of run.level.revealed) expect(firstTiles).toContain(id);
  });

  it("board reroll swaps the board but keeps score and submissions", () => {
    let run = withItems("c-reroll", "reroll-board");
    const word = run.level.board.words.find((w) => !w.isTarget)!;
    run = act(
      run,
      ...word.paths[0]!.map((tileId): RunAction => ({ type: "level", action: { type: "select", tileId } })),
      { type: "level", action: { type: "submit" } },
    );
    const before = run.level;
    run = act(run, { type: "use-consumable", index: 0 });
    expect(run.level.board.tiles).not.toEqual(before.board.tiles);
    expect(run.level.score).toBe(before.score);
    expect(run.level.submissionsLeft).toBe(before.submissionsLeft);
    expect(run.level.found).toEqual(before.found);
  });
});
