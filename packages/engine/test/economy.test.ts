// Tile removal in the deck shop, and the relics that make or cost coins.
import { describe, expect, it } from "vitest";
import {
  computeDeckReward,
  createDeckRun,
  createHandLevel,
  createRng,
  DEFAULT_DECK_RUN,
  deckRemoveCost,
  deckRunReducer,
  deckSellPrice,
  enumerateWords,
  handLevelReducer,
  createDictionary,
  removeBlocked,
  tilePoints,
  type DeckRunAction,
  type DeckRunState,
  type HandLevelAction,
  type Tile,
} from "../src";
import { loadData } from "./load-data";

const ctx = loadData();
const act = (run: DeckRunState, ...actions: DeckRunAction[]) => actions.reduce((r, a) => deckRunReducer(r, a, ctx), run);

/** Clears the first level of a run by lowering its target, then enters the shop. */
function toShop(run: DeckRunState): DeckRunState {
  const level = { ...run.level, targetScore: 1 };
  const hand = level.hand;
  const path = [...enumerateWords(hand.map((id) => level.tiles[id]!.text), ctx.dict, 4).values()][0]![0]!;
  const cleared = act(
    { ...run, level },
    ...path.map((i): DeckRunAction => ({ type: "level", action: { type: "select", tileId: hand[i]! } })),
    { type: "level", action: { type: "play" } },
  );
  return act(cleared, { type: "continue" });
}

const inShop = (coins = 100, relics: string[] = []) => ({ ...toShop(createDeckRun(ctx, "economy", "classic")), currency: coins, relics });

describe("cutting tiles", () => {
  it("costs 4, then 4 more for every cut made this run", () => {
    let run = inShop(100);
    expect(deckRemoveCost(run)).toBe(4);
    const sizes = [run.deck.length];
    for (const cost of [4, 8, 12]) {
      const before = run.currency;
      run = act(run, { type: "remove-tile", tileId: run.deck[0]!.id });
      expect(before - run.currency).toBe(cost);
      sizes.push(run.deck.length);
    }
    expect(sizes).toEqual([sizes[0], sizes[0]! - 1, sizes[0]! - 2, sizes[0]! - 3]);
    expect(run.removals).toBe(3);
  });

  it("keeps its price across shop visits", () => {
    const run = act(inShop(100), { type: "remove-tile", tileId: inShop(100).deck[0]!.id });
    // Leave, and come back to a later shop with the same count.
    const later = { ...run, phase: "shop" as const, shop: run.shop, round: 1 };
    expect(deckRemoveCost(later)).toBe(8);
  });

  it("is refused without the coins, below the minimum deck, or while a pack is open", () => {
    const poor = inShop(3);
    expect(removeBlocked(poor)).toBe("too-expensive");
    expect(act(poor, { type: "remove-tile", tileId: poor.deck[0]!.id })).toBe(poor);

    const tiny = { ...inShop(100), deck: inShop(100).deck.slice(0, 20) };
    expect(removeBlocked(tiny)).toBe("deck-too-small");
    expect(act(tiny, { type: "remove-tile", tileId: tiny.deck[0]!.id })).toBe(tiny);

    const run = inShop(100);
    const packOpen = { ...run, shop: { ...run.shop!, openPack: [{ text: "ab" }] } };
    expect(act(packOpen, { type: "remove-tile", tileId: run.deck[0]!.id })).toBe(packOpen);

    expect(act(run, { type: "remove-tile", tileId: 9999 })).toBe(run);
  });

  it("only happens in the shop", () => {
    const run = createDeckRun(ctx, "economy", "classic");
    const rich = { ...run, currency: 100 };
    expect(act(rich, { type: "remove-tile", tileId: run.deck[0]!.id })).toBe(rich);
  });

  it("older runs without a cut count start at the base price", () => {
    const { removals: _r, ...old } = inShop(100);
    expect(deckRemoveCost(old as DeckRunState)).toBe(DEFAULT_DECK_RUN.shop.removeBaseCost);
  });
});

describe("coin relics", () => {
  it("Piggy Bank pays 1 per 5 coins held on reaching the shop, up to 5", () => {
    const run = createDeckRun(ctx, "economy", "classic");
    for (const coins of [0, 12, 200]) {
      // The interest is on what's held after the level's reward is paid.
      const held = toShop({ ...run, currency: coins }).currency;
      const piggy = toShop({ ...run, currency: coins, relics: ["piggy-bank"] });
      expect(piggy.shop!.arrivalCoins).toBe(Math.min(5, Math.floor(held / 5)));
      expect(piggy.currency).toBe(held + piggy.shop!.arrivalCoins!);
    }
  });

  it("Landlord pays rent for tiles above 40", () => {
    const run = createDeckRun(ctx, "economy", "classic");
    const big = { ...run.level, relics: ["landlord"], status: "won" as const };
    expect(computeDeckReward(DEFAULT_DECK_RUN, "small", big, 40).relics).toBe(0);
    expect(computeDeckReward(DEFAULT_DECK_RUN, "small", big, 47).relics).toBe(1);
    expect(computeDeckReward(DEFAULT_DECK_RUN, "small", big, 52).relics).toBe(3);
  });

  it("Scrap Dealer refunds an upgraded tile's upgrade price when it's cut", () => {
    const base = inShop(100, ["scrap-dealer"]);
    const deck: Tile[] = base.deck.map((t, i) => (i === 0 ? { ...t, mod: "wildcard" } : i === 1 ? { ...t, mod: "gold" } : t));
    const run = { ...base, deck };
    expect(run.currency - act(run, { type: "remove-tile", tileId: deck[0]!.id }).currency).toBe(4 - 4);
    expect(run.currency - act(run, { type: "remove-tile", tileId: deck[1]!.id }).currency).toBe(4 - 2);
    expect(run.currency - act(run, { type: "remove-tile", tileId: deck[2]!.id }).currency).toBe(4);
  });

  it("Loan Shark pays 12 up front, costs 3 a level, and costs 6 to get rid of", () => {
    const run = inShop(10);
    const index = run.shop!.offers.length;
    const withOffer = { ...run, shop: { ...run.shop!, offers: [...run.shop!.offers, { kind: "relic" as const, id: "loan-shark", price: 2 }] } };
    const bought = act(withOffer, { type: "buy", index });
    expect(bought.relics).toContain("loan-shark");
    expect(bought.currency).toBe(10 - 2 + 12);

    const level = { ...run.level, relics: ["loan-shark"], status: "won" as const };
    const plain = computeDeckReward(DEFAULT_DECK_RUN, "small", { ...level, relics: [] });
    expect(computeDeckReward(DEFAULT_DECK_RUN, "small", level).total).toBe(Math.max(0, plain.total - 3));

    expect(deckSellPrice("loan-shark")).toBe(-6);
    const slot = bought.relics.indexOf("loan-shark");
    const broke = { ...bought, currency: 5 };
    expect(act(broke, { type: "sell-relic", index: slot })).toBe(broke);
    const sold = act({ ...bought, currency: 6 }, { type: "sell-relic", index: slot });
    expect(sold.relics).not.toContain("loan-shark");
    expect(sold.currency).toBe(0);
  });

  it("a level's reward never goes below 0", () => {
    const run = createDeckRun(ctx, "economy", "classic");
    const level = { ...run.level, relics: ["loan-shark"], playsLeft: 0, score: run.level.targetScore, status: "won" as const };
    const reward = computeDeckReward({ ...DEFAULT_DECK_RUN, clearReward: { small: 1, big: 1, boss: 1 } }, "small", level);
    expect(reward.relics).toBe(-3);
    expect(reward.total).toBe(0);
  });
});

describe("coin relics during a level", () => {
  const dict = createDictionary({ accept: ["ab", "ba", "abba"], common: [], version: "t" });
  const deck = (mods: Tile["mod"][]): Tile[] => ["ab", "ba", "zz", "qq", "xx", "jj", "kk", "vv"].map((text, id) => ({ id, text, mod: mods[id] }));
  const play = (relics: string[], tiles: Tile[], ids: number[]) => {
    const level = createHandLevel({ deck: tiles, targetScore: 1e6, relics, boss: null, rng: createRng("econ") });
    const actions: HandLevelAction[] = [...ids.map((tileId): HandLevelAction => ({ type: "select", tileId })), { type: "play" }];
    return actions.reduce((s, a) => handLevelReducer(s, a, dict), level);
  };

  it("Insurance Policy pays 3 for each glass tile that breaks", () => {
    // Two glass tiles at a 50% break chance each; the roll is seeded, and this play breaks at least one.
    const tiles = deck(["glass", "glass", undefined, undefined]);
    const insured = play(["insurance-policy"], tiles, [0, 1]);
    expect(insured.destroyed.length).toBeGreaterThan(0);
    expect(insured.coinsEarned).toBe(3 * insured.destroyed.length);
    expect(play([], tiles, [0, 1]).coinsEarned).toBe(0);
  });

  it("Gold Standard earns a coin per gold tile but stops gold doubling points", () => {
    const tiles = deck(["gold", "gold"]);
    const points = tilePoints(tiles[0]!) + tilePoints(tiles[1]!);
    const normal = play([], tiles, [0, 1]);
    const standard = play(["gold-standard"], tiles, [0, 1]);
    expect(normal.played[0]!.score.total).toBe(points * 2 * 2);
    expect(standard.played[0]!.score.total).toBe(points * 2);
    expect(standard.coinsEarned).toBe(2);
    expect(normal.coinsEarned).toBe(0);
  });

  it("coins earned in a level are paid with its reward", () => {
    const run = createDeckRun(ctx, "economy", "classic");
    const level = { ...run.level, coinsEarned: 7, relics: [], status: "won" as const };
    const plain = computeDeckReward(DEFAULT_DECK_RUN, "small", { ...level, coinsEarned: 0 });
    const reward = computeDeckReward(DEFAULT_DECK_RUN, "small", level);
    expect(reward.relics).toBe(7);
    expect(reward.total).toBe(plain.total + 7);
  });
});
