import { describe, expect, it } from "vitest";
import {
  bossForRound,
  createDeckRun,
  DEFAULT_DECK_RUN,
  deckLevelKind,
  deckRunReducer,
  deckSellPrice,
  deckTarget,
  enumerateWords,
  getRelic,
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
  it("offers deck-mode relics, tiles, an upgrade and a consumable", () => {
    const offers = inShop("shop").shop!.offers;
    expect(offers.map((o) => o!.kind).sort()).toEqual(["consumable", "relic", "relic", "tile", "tile", "upgrade"]);
    for (const o of offers) if (o!.kind === "relic") expect(getRelic(o!.id).modes ?? ["deck"]).toContain("deck");
  });

  it("buying a tile adds it to the deck with a new id", () => {
    let run = inShop("buy-tile");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "tile");
    const offer = run.shop!.offers[index]!;
    run = act(run, { type: "buy", index });
    expect(run.deck).toHaveLength(41);
    expect(run.deck.at(-1)).toEqual({ id: 40, text: offer.kind === "tile" && offer.text });
    expect(run.currency).toBe(100 - offer.price);
  });

  it("upgrades need a chosen tile and change only that tile", () => {
    let run = inShop("upgrade");
    const index = run.shop!.offers.findIndex((o) => o?.kind === "upgrade");
    expect(act(run, { type: "buy", index })).toBe(run);
    const target = run.deck[5]!;
    run = act(run, { type: "buy", index, tileId: target.id });
    const mod = run.deck.find((t) => t.id === target.id)!.mod;
    expect(mod).toBeDefined();
    expect(run.deck.filter((t) => t.mod)).toHaveLength(1);
  });

  it("removes tiles at a rising cost, down to the minimum deck size", () => {
    let run = inShop("remove");
    run = act(run, { type: "remove-tile", tileId: run.deck[0]!.id });
    expect(run.deck).toHaveLength(39);
    expect(run.currency).toBe(98);
    expect(run.shop!.removeCost).toBe(3);
    const small = { ...run, deck: run.deck.slice(0, DEFAULT_DECK_RUN.shop.minDeckSize) };
    expect(act(small, { type: "remove-tile", tileId: small.deck[0]!.id })).toBe(small);
  });

  it("rerolls cost more each time and keep the removal count", () => {
    let run = inShop("reroll");
    run = act(run, { type: "remove-tile", tileId: run.deck[0]!.id });
    const before = run.shop!.offers;
    run = act(run, { type: "reroll-shop" });
    expect(run.shop!.offers).not.toEqual(before);
    expect(run.shop!.rerollCost).toBe(3);
    expect(run.shop!.removeCost).toBe(3);
  });

  it("sells relics for half price", () => {
    let run = { ...inShop("sell"), relics: ["hoarder"] };
    run = act(run, { type: "sell-relic", index: 0 });
    expect(run.currency).toBe(100 + deckSellPrice("hoarder"));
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
