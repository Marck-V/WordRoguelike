import { describe, expect, it } from "vitest";
import {
  bossForRound,
  computeDeckReward,
  createDeckRun,
  createDeckShop,
  DEFAULT_DECK_RUN,
  deckLevelKind,
  deckRunReducer,
  deckSellPrice,
  deckTarget,
  DECK_CONSUMABLES,
  edgeFragmentFrequency,
  enumerateWords,
  getPack,
  openTilePack,
  tileSpecPoints,
  getRelic,
  PACKS,
  STARTER_DECKS,
  type DeckRunAction,
  type DeckRunState,
} from "../src";
import { loadData } from "./load-data";

const ctx = loadData();
const act = (run: DeckRunState, ...actions: DeckRunAction[]) => actions.reduce((r, a) => deckRunReducer(r, a, ctx), run);

/** Plays the first word found in the hand, as tile ids. */
function playAnyWord(run: DeckRunState): DeckRunState {
  const hand = run.level.hand;
  const words = enumerateWords(hand.map((id) => run.level.tiles[id]!.text), ctx.dict, 4);
  const path = [...words.values()][0]?.[0];
  if (!path) throw new Error("no word in hand");
  return act(
    run,
    ...path.map((i): DeckRunAction => ({ type: "level", action: { type: "select", tileId: hand[i]! } })),
    { type: "level", action: { type: "play" } },
  );
}

/** Clears the current level by lowering its target, then plays one word. */
const clearLevel = (run: DeckRunState) => playAnyWord({ ...run, level: { ...run.level, targetScore: 1 } });

/** A run sitting in the shop with plenty of coins. */
const inShop = (seed: string) => ({ ...act(clearLevel(createDeckRun(ctx, seed, "classic")), { type: "continue" }), currency: 100 });

describe("starter decks", () => {
  it.each(STARTER_DECKS.map((d) => d.id))("%s builds a 40-tile deck with distinct ids", (id) => {
    const run = createDeckRun(ctx, "starter", id);
    expect(run.deck).toHaveLength(40);
    expect(new Set(run.deck.map((t) => t.id)).size).toBe(40);
    for (const t of run.deck) expect(t.text).toMatch(/^[a-z]{2,4}$/);
  });

  it("applies each deck's perk", () => {
    expect(createDeckRun(ctx, "p", "gerund").relics).toEqual(["gerund"]);
    expect(createDeckRun(ctx, "p", "latinate").level.discardsLeft).toBe(4);
    expect(createDeckRun(ctx, "p", "prefixer").level.hand).toHaveLength(9);
    expect(createDeckRun(ctx, "p", "grab-bag").currency).toBe(4);
    const classic = createDeckRun(ctx, "p", "classic");
    expect(classic.level.hand).toHaveLength(8);
    expect(classic.level.discardsLeft).toBe(3);
  });

  it("themed decks lean toward their theme", () => {
    const ing = createDeckRun(ctx, "theme", "gerund").deck.filter((t) => t.text === "ing").length;
    expect(ing).toBeGreaterThanOrEqual(5);
  });

  it("is deterministic for the same seed", () => {
    expect(createDeckRun(ctx, "det", "classic")).toEqual(createDeckRun(ctx, "det", "classic"));
  });
});

describe("targets", () => {
  it("rise by level kind and round, and bosses scale them", () => {
    const c = DEFAULT_DECK_RUN;
    expect(deckTarget(c, 0, "small", null)).toBe(60);
    expect(deckTarget(c, 0, "big", null)).toBe(80);
    expect(deckTarget(c, 0, "boss", null)).toBe(100);
    expect(deckTarget(c, 1, "small", null)).toBe(85);
    expect(deckTarget(c, 0, "boss", "single-use")).toBeLessThan(deckTarget(c, 0, "boss", null));
  });
});

describe("deck run", () => {
  it("advances small, big, boss, then the next round, through the shop", () => {
    let run = createDeckRun(ctx, "progress", "classic");
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(`${run.round}:${deckLevelKind(run)}:${run.level.targetScore}`);
      run = clearLevel(run);
      expect(run.phase).toBe("cleared");
      run = act(run, { type: "continue" });
      expect(run.phase).toBe("shop");
      run = act(run, { type: "leave-shop" });
    }
    expect(seen.map((s) => s.split(":").slice(0, 2).join(":"))).toEqual(["0:small", "0:big", "0:boss", "1:small"]);
    expect(run.history).toHaveLength(4);
    expect(run.currency).toBe(run.history.reduce((n, r) => n + r.reward!.total, 0));
  });

  it("boss levels use the round's boss", () => {
    let run = createDeckRun(ctx, "boss", "classic");
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    run = act(clearLevel(run), { type: "continue" }, { type: "leave-shop" });
    expect(run.level.boss).toBe(bossForRound("boss", 0));
  });

  it("loses the run when plays run out short of the target", () => {
    let run = createDeckRun(ctx, "lose", "classic");
    run = { ...run, level: { ...run.level, playsLeft: 1 } };
    run = playAnyWord(run);
    expect(run.phase).toBe("lost");
    expect(run.history.at(-1)!.reward).toBeNull();
  });

  it("removes broken glass tiles from the deck after the level", () => {
    let run = createDeckRun(ctx, "glass", "classic");
    const glassId = run.level.hand[0]!;
    const tiles = { ...run.level.tiles, [glassId]: { ...run.level.tiles[glassId]!, mod: "glass" as const } };
    run = { ...run, level: { ...run.level, tiles, destroyed: [glassId], targetScore: 1 } };
    run = playAnyWord(run);
    expect(run.deck.some((t) => t.id === glassId)).toBe(false);
    expect(run.deck).toHaveLength(39);
  });
});

describe("deck shop", () => {
  it("offers 2 deck-mode relics, 3 tiles, a pack and a consumable", () => {
    const offers = inShop("shop").shop!.offers;
    expect(offers.map((o) => o!.kind).sort()).toEqual(["consumable", "pack", "relic", "relic", "tile", "tile", "tile"]);
    for (const o of offers) if (o!.kind === "relic") expect(getRelic(o!.id).modes ?? ["deck"]).toContain("deck");
    const texts = offers.filter((o) => o!.kind === "tile").map((o) => o!.kind === "tile" && o!.text);
    expect(new Set(texts).size).toBe(3);
  });

  it("buying a tile adds it, upgrade and all, with a new id", () => {
    let run = inShop("buy-tile");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "tile");
    const offer = run.shop!.offers[index]!;
    if (offer.kind !== "tile") throw new Error("expected a tile offer");
    run = act(run, { type: "buy", index });
    expect(run.deck).toHaveLength(41);
    const { kind: _k, price: _p, ...spec } = offer;
    expect(run.deck.at(-1)).toEqual({ id: 40, ...spec });
    expect(run.currency).toBe(100 - offer.price);
  });

  it("upgraded tiles cost more than plain ones", () => {
    const priced = Array.from({ length: 30 }, (_, i) => inShop(`price-${i}`).shop!.offers).flat();
    const tiles = priced.filter((o) => o?.kind === "tile");
    const plain = tiles.filter((o) => o?.kind === "tile" && !o.mod);
    const upgraded = tiles.filter((o) => o?.kind === "tile" && o.mod);
    expect(upgraded.length).toBeGreaterThan(0);
    for (const o of plain) expect(o!.price).toBe(DEFAULT_DECK_RUN.shop.tilePrice);
    for (const o of upgraded) expect(o!.price).toBeGreaterThan(DEFAULT_DECK_RUN.shop.tilePrice);
  });

  it("a pack opens to a choice of tiles; you keep one", () => {
    let run = inShop("pack");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "pack");
    const offer = run.shop!.offers[index]!;
    run = act(run, { type: "buy", index });
    const pack = run.shop!.openPack!;
    expect(pack).toHaveLength(getPack(offer.kind === "pack" ? offer.id : undefined).size);
    expect(new Set(pack.map((t) => t.text)).size).toBe(pack.length);
    expect(run.currency).toBe(100 - offer.price);
    expect(run.shop!.openPackId).toBe(offer.kind === "pack" ? offer.id : null);

    // Nothing else can happen until the pack is resolved.
    expect(act(run, { type: "reroll-shop" })).toBe(run);
    expect(act(run, { type: "buy", index: 0 })).toBe(run);

    const picked = act(run, { type: "pick-pack-tile", index: 2 });
    expect(picked.deck.at(-1)).toEqual({ id: 40, ...pack[2] });
    expect(picked.shop!.openPack).toBeNull();
    expect(picked.shop!.openPackId).toBeNull();
  });

  it("a pack can be skipped, and the same save opens the same pack", () => {
    const run = inShop("pack-skip");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "pack");
    const opened = act(run, { type: "buy", index });
    expect(act(inShop("pack-skip"), { type: "buy", index }).shop!.openPack).toEqual(opened.shop!.openPack);
    const skipped = act(opened, { type: "skip-pack" });
    expect(skipped.deck).toHaveLength(40);
    expect(skipped.shop!.openPack).toBeNull();
  });

  it("rerolls cost more each time and change the offers", () => {
    let run = inShop("reroll");
    const before = run.shop!.offers;
    run = act(run, { type: "reroll-shop" });
    expect(run.currency).toBe(98);
    expect(run.shop!.offers).not.toEqual(before);
    expect(run.shop!.rerollCost).toBe(3);
    run = act(run, { type: "reroll-shop" });
    expect(run.currency).toBe(95);
    expect(run.shop!.rerollCost).toBe(4);
  });

  it("sells relics for half price", () => {
    let run = { ...inShop("sell"), relics: ["hoarder"] };
    run = act(run, { type: "sell-relic", index: 0 });
    expect(run.currency).toBe(100 + deckSellPrice("hoarder"));
  });
});

describe("overkill", () => {
  const level = createDeckRun(ctx, "overkill", "classic").level;
  const reward = (score: number) =>
    computeDeckReward(DEFAULT_DECK_RUN, "small", { ...level, score, targetScore: 60, playsLeft: 0 });

  it("pays 1 coin per full 10 points over the target, with no cap", () => {
    expect(reward(60).overkill).toBe(0);
    expect(reward(69).overkill).toBe(0);
    expect(reward(70).overkill).toBe(1);
    expect(reward(195).overkill).toBe(13);
  });

  it("falls back to the default for runs saved before the setting existed", () => {
    const { overkillPointsPerCoin: _, ...old } = DEFAULT_DECK_RUN;
    const r = computeDeckReward(old as typeof DEFAULT_DECK_RUN, "small", { ...level, score: 90, targetScore: 60, playsLeft: 0 });
    expect(r.overkill).toBe(3);
  });
});

describe("deck consumables", () => {
  const withItem = (id: DeckRunState["consumables"][number]) => ({ ...createDeckRun(ctx, "items", "classic"), consumables: [id] });

  it("extra play and extra discard add to the level", () => {
    expect(act(withItem("extra-play"), { type: "use-consumable", index: 0 }).level.playsLeft).toBe(5);
    expect(act(withItem("extra-discard"), { type: "use-consumable", index: 0 }).level.discardsLeft).toBe(4);
  });

  it("mulligan swaps the whole hand without using a discard", () => {
    const run = withItem("mulligan");
    const after = act(run, { type: "use-consumable", index: 0 });
    expect(after.level.hand).toHaveLength(8);
    for (const id of after.level.hand) expect(run.level.hand).not.toContain(id);
    expect(after.level.discardsLeft).toBe(run.level.discardsLeft);
    expect(after.consumables).toEqual([]);
  });
});

describe("older saves", () => {
  it("runs saved with the pre-pack shop config get the current shop layout", () => {
    const old = { ...DEFAULT_DECK_RUN.shop, tileOffers: 2, upgradeOffers: 1 };
    let run = createDeckRun(ctx, "old-shop", "classic");
    run = { ...run, config: { ...run.config, shop: old } };
    run = act(clearLevel(run), { type: "continue" });
    expect(run.shop!.offers.filter((o) => o?.kind === "tile")).toHaveLength(3);
    expect(run.shop!.offers.some((o) => o?.kind === "pack")).toBe(true);
  });
});

describe("no word left to play, in a run", () => {
  const junk = ["zzq", "xqj", "vkz", "jjw", "qxz", "wzv", "kqj", "zxq"].map((text, i) => ({ id: 100 + i, text }));
  const tiles = (level: DeckRunState["level"]) => ({ ...level.tiles, ...Object.fromEntries(junk.map((t) => [t.id, t])) });

  it("a dead hand with no discards ends the run as a loss", () => {
    const run0 = createDeckRun(ctx, "stuck-run", "classic");
    const run = { ...run0, level: { ...run0.level, discardsLeft: 0, hand: junk.map((t) => t.id), tiles: tiles(run0.level) } };
    const after = act(run, { type: "level", action: { type: "clear" } });
    expect(after.phase).toBe("lost");
    expect(after.level.stuck).toBe(true);
    expect(after.history.at(-1)!.reward).toBeNull();
  });

  it("a mulligan into a dead hand with no discards ends the level", () => {
    const run0 = createDeckRun(ctx, "stuck-mulligan", "classic");
    const run: DeckRunState = {
      ...run0,
      consumables: ["mulligan"],
      level: { ...run0.level, discardsLeft: 0, drawPile: junk.map((t) => t.id), tiles: tiles(run0.level) },
    };
    const after = act(run, { type: "use-consumable", index: 0 });
    expect(after.phase).toBe("lost");
    expect(after.level.stuck).toBe(true);
  });

  it("a held extra discard or mulligan keeps a dead hand alive until used", () => {
    const run0 = createDeckRun(ctx, "stuck-rescue", "classic");
    const dead: DeckRunState = {
      ...run0,
      level: { ...run0.level, discardsLeft: 0, hand: junk.map((t) => t.id), tiles: tiles(run0.level) },
    };
    for (const item of ["extra-discard", "mulligan"] as const) {
      const held = act({ ...dead, consumables: [item] }, { type: "level", action: { type: "clear" } });
      expect(held.phase).toBe("level");
    }
    // Spending the only rescue on a hand it can't fix ends the level.
    const spent = act(
      { ...dead, consumables: ["mulligan"], level: { ...dead.level, drawPile: [] } },
      { type: "use-consumable", index: 0 },
    );
    expect(spent.phase).toBe("lost");
    // An extra discard does fix it.
    const saved = act({ ...dead, consumables: ["extra-discard"] }, { type: "use-consumable", index: 0 });
    expect(saved.phase).toBe("level");
    expect(saved.level.discardsLeft).toBe(1);
  });
});

describe("packs and consumables change every visit", () => {
  const visits = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      createDeckShop({ seed: "variety", round: Math.floor(i / 3), kindIndex: i % 3, rerolls: 0, ownedRelics: [], targets: ctx.targets }),
    );
  const packsOf = (shop: ReturnType<typeof createDeckShop>) => shop.offers.flatMap((o) => (o?.kind === "pack" ? [o] : []));
  const consumablesOf = (shop: ReturnType<typeof createDeckShop>) => shop.offers.flatMap((o) => (o?.kind === "consumable" ? [o] : []));

  it("offers one pack and one consumable from wide pools", () => {
    const shops = visits(60);
    for (const shop of shops) {
      expect(packsOf(shop)).toHaveLength(1);
      expect(consumablesOf(shop)).toHaveLength(1);
    }
    const packTypes = new Set(shops.flatMap(packsOf).map((p) => p.id));
    const consumableTypes = new Set(shops.flatMap(consumablesOf).map((c) => c.id));
    expect(packTypes.size).toBe(PACKS.length);
    expect(consumableTypes.size).toBe(DECK_CONSUMABLES.length);
  });

  it("rarely repeats the same pack and consumable pairing back to back", () => {
    const shops = visits(60);
    const key = (shop: (typeof shops)[number]) => `${packsOf(shop)[0]!.id}+${consumablesOf(shop)[0]!.id}`;
    const repeats = shops.slice(1).filter((s, i) => key(s) === key(shops[i]!)).length;
    expect(repeats).toBeLessThan(8);
  });

  it("a reroll changes them too", () => {
    const base = { seed: "variety-reroll", round: 0, kindIndex: 0, ownedRelics: [], targets: ctx.targets };
    const seen = new Set<string>();
    for (let rerolls = 0; rerolls < 12; rerolls++) {
      const shop = createDeckShop({ ...base, rerolls });
      seen.add(`${packsOf(shop)[0]!.id}+${consumablesOf(shop)[0]!.id}`);
    }
    expect(seen.size).toBeGreaterThan(4);
  });

  it("each pack type draws the kind of tile it promises", () => {
    const open = (packId: (typeof PACKS)[number]["id"], offerIndex: number) =>
      openTilePack({ seed: "pack-kinds", round: 0, kindIndex: 0, rerolls: 0, offerIndex, packId, targets: ctx.targets });
    const starts = new Set(edgeFragmentFrequency(ctx.targets, "start").map(([t]) => t));
    const ends = new Set(edgeFragmentFrequency(ctx.targets, "end").map(([t]) => t));
    for (let i = 0; i < 20; i++) {
      for (const t of open("beginnings", i)) expect(starts.has(t.text)).toBe(true);
      for (const t of open("endings", i)) expect(ends.has(t.text)).toBe(true);
      for (const t of open("heavy", i)) expect(tileSpecPoints(t)).toBeGreaterThanOrEqual(6);
      for (const t of open("upgraded", i)) expect(t.mod).toBeDefined();
      for (const id of ["standard", "beginnings", "endings", "upgraded", "heavy"] as const) {
        const tiles = open(id, i);
        expect(tiles).toHaveLength(getPack(id).size);
        expect(new Set(tiles.map((t) => t.text)).size).toBe(tiles.length);
      }
    }
  });

  it("an offer saved before pack types existed still opens, as a standard pack", () => {
    const run = inShop("old-pack");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "pack");
    const old = { ...run, shop: { ...run.shop!, offers: run.shop!.offers.map((o) => (o?.kind === "pack" ? ({ kind: "pack", size: 4, price: 4 } as never) : o)) } };
    const opened = act(old, { type: "buy", index });
    expect(opened.shop!.openPack).toHaveLength(4);
    expect(opened.shop!.openPackId).toBe("standard");
  });
});

describe("new consumables", () => {
  const withItem = (id: DeckRunState["consumables"][number]) => ({ ...createDeckRun(ctx, "new-items", "classic"), consumables: [id] });

  it("wider hand adds 2 tiles now and keeps the bigger hand for the whole level", () => {
    const run = withItem("wider-hand");
    const after = act(run, { type: "use-consumable", index: 0 });
    expect(after.level.hand).toHaveLength(run.level.hand.length + 2);
    expect(after.level.config.handSize).toBe(run.level.config.handSize + 2);
    expect(after.level.drawPile).toHaveLength(run.level.drawPile.length - 2);
    // Playing a word refills to the new size.
    const word = [...enumerateWords(after.level.hand.map((id) => after.level.tiles[id]!.text), ctx.dict, 4).values()][0]![0]!;
    const played = act(
      after,
      ...word.map((i): DeckRunAction => ({ type: "level", action: { type: "select", tileId: after.level.hand[i]! } })),
      { type: "level", action: { type: "play" } },
    );
    expect(played.level.hand).toHaveLength(after.level.config.handSize);
  });

  it("second wind adds a play and a discard", () => {
    const run = withItem("second-wind");
    const after = act(run, { type: "use-consumable", index: 0 });
    expect(after.level.playsLeft).toBe(run.level.playsLeft + 1);
    expect(after.level.discardsLeft).toBe(run.level.discardsLeft + 1);
    expect(after.consumables).toEqual([]);
  });
});
