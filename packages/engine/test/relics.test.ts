import { describe, expect, it } from "vitest";
import {
  computeDeckReward,
  createDictionary,
  createHandLevel,
  createRng,
  DEFAULT_DECK_RUN,
  handLevelReducer,
  RELICS,
  tilePoints,
  type HandLevelAction,
  type HandLevelState,
  type Tile,
  type TileMod,
} from "../src";

// Tiles 0-7 make up the whole opening hand.
const TEXTS = ["end", "ing", "ab", "ba", "cd", "ef", "zy", "qo"];
const dict = createDictionary({
  accept: ["end", "ending", "ab", "abba", "abcdef", "abbacdef", "cdab"],
  common: [],
  version: "test",
});

const deck = (mods: Partial<Record<number, TileMod>> = {}): Tile[] =>
  TEXTS.map((text, id) => ({ id, text, ...(mods[id] ? { mod: mods[id] } : {}) }));

const level = (relics: string[] = [], tiles = deck()): HandLevelState =>
  createHandLevel({ deck: tiles, targetScore: 1e6, relics, boss: null, rng: createRng("relics") });

const play = (s: HandLevelState, ...ids: number[]) =>
  [...ids.map((tileId): HandLevelAction => ({ type: "select", tileId })), { type: "play" } as HandLevelAction].reduce(
    (state, a) => handLevelReducer(state, a, dict),
    s,
  );
const lastTotal = (s: HandLevelState) => s.played.at(-1)!.score.total;
const pts = (...ids: number[]) => ids.reduce((n, id) => n + tilePoints({ id, text: TEXTS[id]! }), 0);

describe("relics", () => {
  it("every relic has a unique id and a hook", () => {
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);
    for (const r of RELICS) {
      expect(r.onWordScored ?? r.onLevelStart ?? r.onLevelEnd ?? r.onWordPlayed ?? r.onShopEnter ?? r.onTileRemoved ?? r.onBuy).toBeDefined();
    }
  });

  // [relic, tiles to play, expected total]. A word scores its tiles' points × the tile count.
  const cases: [string, number[], number][] = [
    ["gerund", [0, 1], Math.round(pts(0, 1) * 2 * 1.5)], // "ending"
    ["open-vowel", [0], pts(0) * 3], // "end": triple base
    ["short-stack", [2], pts(2) + 4], // "ab"
    ["long-game", [2, 3, 4, 5], pts(2, 3, 4, 5) * (4 + 2)], // "abbacdef"
    ["doubles", [2, 3], (pts(2, 3) + 3) * 2], // "abba"
    ["opening-act", [4, 2], pts(4, 2) * 2 * 2], // "cdab", the level's first word
  ];
  it.each(cases)("%s scores tiles %j as %i", (relic, tiles, expected) => {
    expect(lastTotal(play(level([relic]), ...tiles))).toBe(expected);
  });

  it("does nothing when its condition is not met", () => {
    expect(lastTotal(play(level(["gerund"]), 0))).toBe(pts(0)); // "end"
    const second = play(play(level(["opening-act"]), 2), 4, 3); // "cdba" isn't a word...
    expect(second.lastRejection).toBe("not-a-word");
    const later = play(play(level(["opening-act"]), 0), 4, 2); // ..."cdab" after "end" is
    expect(lastTotal(later)).toBe(pts(4, 2) * 2);
  });

  it("rule-of-three adds +1 mult from the third 3-tile word on", () => {
    // Start with two 3-tile words already counted this level.
    const third = play({ ...level(["rule-of-three"]), relicMemory: { "rule-of-three": 2 } }, 2, 4, 5); // abcdef
    expect(lastTotal(third)).toBe(pts(2, 4, 5) * (3 + 1));
    expect(third.relicMemory["rule-of-three"]).toBe(3);
    const after = play(third, 0); // "end", 1 tile: the +1 stays for the rest of the level
    expect(lastTotal(after)).toBe(pts(0) * (1 + 1));
  });

  it("goldsmith adds +1 mult per gold tile", () => {
    const s = play(level(["goldsmith"], deck({ 2: "gold" })), 2); // gold "ab": points doubled, mult 1 + 1
    expect(lastTotal(s)).toBe(pts(2) * 2 * 2);
  });

  it("deep-pockets adds a play at level start", () => {
    expect(level(["deep-pockets"]).playsLeft).toBe(level().playsLeft + 1);
  });

  it("thrift pays a coin per play left over", () => {
    const s = { ...level(["thrift"]), status: "won" as const, playsLeft: 3 };
    expect(computeDeckReward(DEFAULT_DECK_RUN, "small", s).relics).toBe(3);
  });

  it("applies phases in order: base multipliers, bonus, then mult", () => {
    // "ab": base ×3 (open-vowel), +4 bonus (short-stack), mult 1 ×2 (opening-act)
    expect(lastTotal(play(level(["opening-act", "short-stack", "open-vowel"]), 2))).toBe((pts(2) * 3 + 4) * 2);
  });
});
