import { describe, expect, it } from "vitest";
import {
  BOSS_PARAMS,
  createDictionary,
  createHandLevel,
  createRng,
  DEFAULT_HAND_LEVEL,
  handLevelReducer,
  hasPlayableWord,
  settleHandLevel,
  relicsFor,
  tilePoints,
  type BossId,
  type HandLevelAction,
  type HandLevelState,
  type Tile,
  type TileMod,
} from "../src";

// Tiles 0-7 are always the opening hand (8 tiles, hand size 8); 8-9 sit in the draw pile.
const TEXTS = ["end", "ing", "ab", "ba", "cd", "ef", "zy", "qo", "un", "do"];
const dict = createDictionary({
  accept: ["end", "ending", "ab", "abba", "abcd", "abcdef", "cdab", "efab", "undo", "zyqo"],
  common: [],
  version: "test",
});

function deck(mods: Partial<Record<number, TileMod>> = {}, count = 8): Tile[] {
  return TEXTS.slice(0, count).map((text, id) => ({ id, text, ...(mods[id] ? { mod: mods[id] } : {}) }));
}

function level(opts: { relics?: string[]; boss?: BossId | null; tiles?: Tile[]; target?: number } = {}): HandLevelState {
  return createHandLevel({
    deck: opts.tiles ?? deck(),
    targetScore: opts.target ?? 1_000_000,
    relics: opts.relics ?? [],
    boss: opts.boss ?? null,
    rng: createRng("deck-level-test"),
  });
}

function act(state: HandLevelState, ...actions: HandLevelAction[]) {
  return actions.reduce((s, a) => handLevelReducer(s, a, dict), state);
}
const select = (...ids: number[]): HandLevelAction[] => ids.map((tileId) => ({ type: "select", tileId }));
const play = (s: HandLevelState, ...ids: number[]) => act(s, ...select(...ids), { type: "play" });
const lastTotal = (s: HandLevelState) => s.played.at(-1)!.score.total;
const pointsOf = (...texts: string[]) => texts.reduce((n, t) => n + tilePoints({ id: 0, text: t }), 0);

describe("hand level setup", () => {
  it("deals a hand and keeps the rest as the draw pile", () => {
    const s = level({ tiles: deck({}, 10) });
    expect(s.hand).toHaveLength(DEFAULT_HAND_LEVEL.handSize);
    expect(s.drawPile).toHaveLength(2);
    expect(new Set([...s.hand, ...s.drawPile])).toEqual(new Set(TEXTS.map((_, i) => i)));
    expect(s.playsLeft).toBe(4);
    expect(s.discardsLeft).toBe(3);
  });

  it("is deterministic for the same rng seed", () => {
    expect(level({ tiles: deck({}, 10) }).hand).toEqual(level({ tiles: deck({}, 10) }).hand);
  });
});

describe("playing words", () => {
  it("scores letter points times the tile-count mult", () => {
    const s = play(level(), 0, 1); // "ending"
    expect(s.played[0]!.word).toBe("ending");
    expect(lastTotal(s)).toBe(pointsOf("end", "ing") * 2);
    expect(s.playsLeft).toBe(3);
  });

  it("uses up played tiles and refills the hand from the draw pile", () => {
    // Fix the deal so the test doesn't depend on the shuffle.
    const fresh = { ...level({ tiles: deck({}, 10) }), hand: [0, 1, 2, 3, 4, 5, 6, 7], drawPile: [8, 9] };
    const after = play(fresh, 0, 1); // "ending"
    // New tiles take the places the played ones left.
    expect(after.hand).toEqual([8, 9, 2, 3, 4, 5, 6, 7]);
    expect(after.drawPile).toEqual([]);
    expect(after.spent).toEqual([0, 1]);
    // Spent tiles can't be selected again.
    expect(act(after, { type: "select", tileId: 0 }).selected).toEqual([]);
  });

  it("allows the same word twice when the tiles allow it", () => {
    const tiles = [...deck(), { id: 8, text: "ab" }];
    let s = createHandLevel({ deck: tiles, targetScore: 1e6, relics: [], boss: null, rng: createRng("x"), config: { ...DEFAULT_HAND_LEVEL, handSize: 9 } });
    s = play(s, 2);
    s = play(s, 8);
    expect(s.played.map((p) => p.word)).toEqual(["ab", "ab"]);
  });

  it("rejects non-words without spending a play", () => {
    const s = play(level(), 6, 0); // "zyend"
    expect(s.lastRejection).toBe("not-a-word");
    expect(s.playsLeft).toBe(4);
    expect(s.selected).toEqual([6, 0]);
  });

  it("wins at the target and loses when plays run out", () => {
    expect(play(level({ target: 10 }), 0, 1).status).toBe("won");

    let s = level();
    s = play(s, 2); // ab
    s = play(s, 0); // end
    s = play(s, 6, 7); // zyqo
    expect(s.status).toBe("playing");
    expect(s.playsLeft).toBe(1);
    s = play(s, 4, 3); // "cdba" isn't a word: no play spent
    expect(s.playsLeft).toBe(1);
    s = play(act(s, { type: "clear" }), 5); // "ef" isn't a word either
    s = play(act(s, { type: "clear" }), 1, 3); // "ingba" no
    s = act(s, { type: "clear" });
    // Last play with a real word, short of the target.
    s = { ...s, hand: [...s.hand, 9], tiles: { ...s.tiles, 9: { id: 9, text: "ab" } } };
    s = play(s, 9);
    expect(s.status).toBe("lost");
  });
});

describe("discarding", () => {
  it("throws away selected tiles, draws replacements and uses a discard", () => {
    const fresh = level({ tiles: deck({}, 10) });
    const [a, b] = fresh.hand;
    const s = act(fresh, ...select(a!, b!), { type: "discard" });
    expect(s.discardsLeft).toBe(2);
    expect(s.discardsUsed).toBe(1);
    expect(s.hand).not.toContain(a);
    expect(s.hand).toHaveLength(8);
    expect(s.playsLeft).toBe(4);
  });

  it("refuses with no discards left or too many tiles", () => {
    const none = { ...level(), discardsLeft: 0 };
    expect(act(none, ...select(0), { type: "discard" }).lastRejection).toBe("no-discards");
    const big = { ...level(), config: { ...DEFAULT_HAND_LEVEL, discardSize: 2 } };
    expect(act(big, ...select(0, 1, 2), { type: "discard" }).lastRejection).toBe("too-many");
  });
});

describe("tile mods", () => {
  it("gold adds the tile's points again", () => {
    const s = play(level({ tiles: deck({ 0: "gold" }) }), 0); // "end"
    expect(lastTotal(s)).toBe(pointsOf("end") * 2 * 1);
  });

  it("glass always adds its bonus, but breaks only about half the time", () => {
    let broke = 0;
    const trials = 400;
    for (let target = 1; target <= trials; target++) {
      const s = play(level({ tiles: deck({ 2: "glass" }), target: 1_000_000 + target }), 2); // "ab"
      expect(lastTotal(s)).toBe(pointsOf("ab") + 6);
      if (s.destroyed.includes(2)) broke++;
    }
    expect(broke / trials).toBeGreaterThan(0.4);
    expect(broke / trials).toBeLessThan(0.6);
  });

  it("glass breaks the same way when a level is replayed", () => {
    const a = play(level({ tiles: deck({ 2: "glass" }) }), 2);
    const b = play(level({ tiles: deck({ 2: "glass" }) }), 2);
    expect(a.destroyed).toEqual(b.destroyed);
  });
});

describe("deck-mode relics", () => {
  it("only deck-compatible relics are offered in deck mode", () => {
    const ids = relicsFor("deck").map((r) => r.id);
    expect(ids).not.toContain("treasure-hunter");
    expect(ids).not.toContain("crossroads");
    expect(ids).toContain("hoarder");
  });

  it("hoarder and recycler change the level's hand size and discards", () => {
    const s = level({ relics: ["hoarder", "recycler"], tiles: deck({}, 10) });
    expect(s.hand).toHaveLength(9);
    expect(s.discardsLeft).toBe(4);
  });

  it("steady-hand adds +3 mult until the first discard", () => {
    let s = level({ relics: ["steady-hand"] });
    s = play(s, 2); // ab: points 4, mult 1 + 3
    expect(lastTotal(s)).toBe(pointsOf("ab") * 4);
    s = act(s, ...select(s.hand[0]!), { type: "discard" });
    s = play(s, 0); // end
    expect(lastTotal(s)).toBe(pointsOf("end") * 1);
  });

  it("last-word doubles the final play", () => {
    const s = play({ ...level({ relics: ["last-word"] }), playsLeft: 1 }, 2);
    expect(lastTotal(s)).toBe(pointsOf("ab") * 2);
  });

  it("scrabbler adds +6 per tile with a heavy letter", () => {
    const s = play(level({ relics: ["scrabbler"] }), 6, 7); // zy + qo: both heavy
    expect(lastTotal(s)).toBe((pointsOf("zy", "qo") + 12) * 2);
  });
});

describe("deck-mode bosses", () => {
  it("the Miser removes discards", () => {
    expect(level({ boss: "single-use" }).discardsLeft).toBe(0);
  });

  it("the Shroud hides tiles until they leave the hand", () => {
    const s = level({ boss: "face-down", tiles: deck({}, 10) });
    expect(s.hidden).toHaveLength(BOSS_PARAMS.faceDownTiles);
    const id = s.hidden.find((h) => s.hand.includes(h));
    if (id !== undefined) {
      const after = act(s, ...select(id), { type: "discard" });
      expect(after.hidden).not.toContain(id);
    }
  });

  it("the Hex curses tiles, which cost points", () => {
    const s = level({ boss: "cursed" });
    const cursed = Object.values(s.tiles).filter((t) => t.mod === "cursed");
    expect(cursed).toHaveLength(BOSS_PARAMS.cursedTiles);
  });

  it("the Ceiling caps mult at the deck cap", () => {
    // abcdef: 3 tiles, mult 3; long-game doesn't apply (not 4 tiles), so use opening-act ×2 -> 6, capped to 3.
    const s = play(level({ boss: "mult-cap", relics: ["opening-act"] }), 2, 4, 5);
    expect(s.played[0]!.score.multiplier).toBe(BOSS_PARAMS.deckMultCap);
  });

  it("the Gatekeeper rejects 1-tile words", () => {
    expect(play(level({ boss: "no-singles" }), 2).lastRejection).toBe("boss-rule");
  });
});

describe("selection", () => {
  it("deselect removes one tile and keeps the order of the rest", () => {
    const s = act(level(), ...select(2, 4, 5), { type: "deselect", tileId: 4 });
    expect(s.selected).toEqual([2, 5]);
  });
});

describe("no word left to play", () => {
  const settle = (s: HandLevelState, canRescue = false) => settleHandLevel(s, dict, canRescue);
  const junk = (texts: string[]): Tile[] => texts.map((text, id) => ({ id, text }));
  const JUNK = ["zz", "xx", "qq", "kk", "jj", "vv", "ww", "hh"];
  const make = (tiles: Tile[], opts: { boss?: BossId; discards?: number } = {}) =>
    createHandLevel({
      deck: tiles,
      targetScore: 1_000_000,
      relics: [],
      boss: opts.boss ?? null,
      rng: createRng("stuck-test"),
      config: { ...DEFAULT_HAND_LEVEL, discards: opts.discards ?? 0 },
    });

  it("ends the level as lost when no word can be formed and no discards remain", () => {
    expect(hasPlayableWord(make(junk(JUNK)), dict)).toBe(false);
    const s = settle(act(make(junk(JUNK)), { type: "clear" }));
    expect(s.status).toBe("lost");
    expect(s.stuck).toBe(true);
  });

  it("waits while a held consumable could still change the hand", () => {
    expect(settle(make(junk(JUNK)), true).status).toBe("playing");
  });

  it("does not end the level while discards remain", () => {
    const s = settle(act(make(junk(JUNK), { discards: 1 }), { type: "clear" }));
    expect(s.status).toBe("playing");
    expect(s.stuck).toBeUndefined();
  });

  it("does not end the level when a word is available", () => {
    const s = settle(act({ ...level(), discardsLeft: 0 }, { type: "clear" }));
    expect(s.status).toBe("playing");
    expect(hasPlayableWord({ ...level(), discardsLeft: 0 }, dict)).toBe(true);
  });

  it("ends the level when the last discard leaves a dead hand", () => {
    // Tiles 0-7 are a dead hand; 8-15 wait in the draw pile, also dead.
    const tiles = junk([...JUNK, "zzq", "xqj", "vkz", "jjw", "qxz", "wzv", "kqj", "zxq"]);
    const s = settle(act(make(tiles, { discards: 1 }), ...select(0, 1), { type: "discard" }));
    expect(s.discardsLeft).toBe(0);
    expect(s.status).toBe("lost");
    expect(s.stuck).toBe(true);
  });

  it("counts a wildcard as any letter", () => {
    // "cd" wild at index 1 reads "c?", which with "ab" spells "cdab".
    const rescued = junk(JUNK).map((t, i) => (i === 0 ? { ...t, text: "cd", mod: "wildcard" as const, wildIndex: 1 } : t));
    rescued[1] = { id: 1, text: "ab" };
    expect(hasPlayableWord(make(rescued), dict)).toBe(true);

    // "zz" wild at index 0 reads "?z", which still spells nothing here.
    const hopeless = junk(JUNK).map((t, i) => (i === 0 ? { ...t, mod: "wildcard" as const, wildIndex: 0 } : t));
    expect(hasPlayableWord(make(hopeless), dict)).toBe(false);
  });

  it("face-down tiles still count as playable", () => {
    const tiles = junk(JUNK).map((t, i) => (i === 0 ? { ...t, text: "ab" } : t));
    const s = { ...make(tiles), hidden: [0] };
    expect(hasPlayableWord(s, dict)).toBe(true);
  });

  it("the Gatekeeper's 1-tile ban counts: a lone valid word isn't enough", () => {
    const tiles = junk(JUNK).map((t, i) => (i === 0 ? { ...t, text: "ab" } : t));
    expect(hasPlayableWord(make(tiles), dict)).toBe(true);
    expect(hasPlayableWord(make(tiles, { boss: "no-singles" }), dict)).toBe(false);
    expect(settle(make(tiles, { boss: "no-singles" })).stuck).toBe(true);
  });
});
